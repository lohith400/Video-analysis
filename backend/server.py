#!/usr/bin/env python3
"""
FastAPI backend for Indian Road Intelligence System.

Run:
    uvicorn server:app --host 0.0.0.0 --port 8000 --reload

If license_plate_detector.pt is missing, plate detection is skipped
automatically — the video feed will still stream normally.
"""

from __future__ import annotations

import asyncio
import base64
import csv
import json
import queue
import threading
import time
from pathlib import Path
from typing import Dict, List, Optional

import cv2
import numpy as np
from datetime import datetime

def current_timestamp() -> str:
    return datetime.now().isoformat()

try:
    from fastapi import Depends, FastAPI, File, HTTPException, Response, UploadFile, WebSocket, WebSocketDisconnect
    from fastapi.middleware.cors import CORSMiddleware
    from pydantic import BaseModel
except ImportError:
    raise SystemExit("Run: pip install fastapi uvicorn python-multipart")

import os
import secrets

try:
    from dotenv import load_dotenv
    load_dotenv()  # loads backend/.env if present; no-op otherwise
except ImportError:
    pass  # python-dotenv is optional — env vars can be set another way

import config
from annotator import draw_annotations
from evidence import EvidenceStore, crop_box, json_default as _json_default, union_box
from auth import API_KEY, require_api_key
from detector import VehicleModelLoader, crop_vehicle, get_device, crop_vehicle as crop_person
from tracker import VehicleTracker
from helmet_checker import HelmetChecker
from pedestrian_detector import PedestrianDetector

# ── FastAPI ────────────────────────────────────────────────────────────────
app = FastAPI(title="Indian Road Intelligence System")

# CORS origins come from env (comma-separated) so a deployed frontend isn't
# stuck behind a wildcard. Defaults to permissive for local dev only.
_cors_origins_env = os.getenv("IRIS_CORS_ORIGINS", "").strip()
_cors_origins = [o.strip() for o in _cors_origins_env.split(",") if o.strip()] or ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if not API_KEY:
    print(
        "[server] WARNING: IRIS_API_KEY is not set — all REST/WebSocket "
        "endpoints are UNAUTHENTICATED. Set IRIS_API_KEY before exposing "
        "this server beyond localhost."
    )

# ── Runtime state ──────────────────────────────────────────────────────────
_state_lock = threading.Lock()

# Target classes initialized for cumulative reporting
_target_classes = sorted(list(set(config.USER_CLASS_MAPPING.values())))
if "Others" not in _target_classes:
    _target_classes.append("Others")
_latest_counts:     Dict           = {cls: 0 for cls in _target_classes}
_latest_counts["total"] = 0
_latest_plates:     Dict[int, str] = {}
_latest_violations: List[Dict]     = []
_latest_two_wheeler_statuses: List[Dict] = []
_latest_pedestrians: Dict          = {"total": 0, "males": 0, "females": 0, "children": 0, "details": []}
_latest_fps:        float          = 0.0
_latest_active_violations: List[Dict] = []   # on screen now (drawn on the frame)
_latest_events:     List[Dict]     = []      # recent line crossings, newest first
_latest_progress:   Dict           = {}      # frame index / total frames for files
_evidence = EvidenceStore()                  # plate + violation crops for the dashboard
_source_type:       str            = "VIDEO"
_is_running:        bool           = False

# Overall-video summary (populated when a file finishes processing)
_video_done:    bool           = False
_video_summary: Optional[Dict] = None   # {"counts": {...}, "plates": [...]}

# Frames pushed from analysis thread → WebSocket (newest wins)
_frame_queue: "queue.Queue[str]" = queue.Queue(maxsize=2)

# ── Pipeline singletons ────────────────────────────────────────────────────
_device  = get_device()
_loader:  Optional[VehicleModelLoader] = None
_tracker: Optional[VehicleTracker]     = None
_ocr                                   = None
_helmet_checker: Optional[HelmetChecker] = None
_pedestrian_detector: Optional[PedestrianDetector] = None
_pipeline_lock = threading.Lock()

_analysis_thread: Optional[threading.Thread] = None
_stop_event = threading.Event()


# ── Helpers ────────────────────────────────────────────────────────────────

def _load_pipeline() -> None:
    global _loader, _tracker, _ocr, _helmet_checker, _pedestrian_detector
    with _pipeline_lock:
        if _loader is not None:
            return
        print(f"[server] Loading vehicle model on {_device} …")
        _loader  = VehicleModelLoader(_device)
        _tracker = VehicleTracker(_loader.yolo, _device, _loader.vehicle_class_ids)
        print("[server] Vehicle model ready ✓")
        try:
            from ocr_engine import OCREngine
            _ocr = OCREngine(_device)
            print("[server] OCR engine ready ✓")
        except FileNotFoundError as exc:
            print(f"[server] WARNING: {exc} — plate detection disabled.")
            _ocr = None
        except Exception as exc:
            print(f"[server] WARNING: OCR init failed ({exc}) — plate detection disabled.")
            _ocr = None

        # Initialize both at server startup alongside existing pipeline:
        try:
            _helmet_checker = HelmetChecker(device=_device)
            print("[server] Helmet checker ready ✓")
        except Exception as exc:
            print(f"[server] WARNING: HelmetChecker init failed ({exc}) — helmet detection disabled.")
            _helmet_checker = None

        try:
            _pedestrian_detector = PedestrianDetector(device=_device)
            print("[server] Pedestrian detector ready ✓")
        except Exception as exc:
            print(f"[server] WARNING: PedestrianDetector init failed ({exc}) — pedestrian detection disabled.")
            _pedestrian_detector = None


def _frame_to_b64(frame: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return base64.b64encode(buf.tobytes()).decode("utf-8") if ok else ""


def _push_frame(b64: str) -> None:
    if not b64:
        return
    if _frame_queue.full():
        try:
            _frame_queue.get_nowait()
        except queue.Empty:
            pass
    try:
        _frame_queue.put_nowait(b64)
    except queue.Full:
        pass


def _flush_queue() -> None:
    while not _frame_queue.empty():
        try:
            _frame_queue.get_nowait()
        except queue.Empty:
            break


def _stop_current(timeout: float = 3.0) -> None:
    global _analysis_thread
    _stop_event.set()
    if _analysis_thread and _analysis_thread.is_alive():
        _analysis_thread.join(timeout=timeout)
    _analysis_thread = None


def _reset_summary() -> None:
    """Clear previous video summary before starting a new source."""
    global _video_done, _video_summary, _latest_violations, _latest_pedestrians, _latest_two_wheeler_statuses, _latest_plates
    with _state_lock:
        _video_done    = False
        _video_summary = None
        _latest_violations = []
        _latest_two_wheeler_statuses = []
        _latest_plates = {}
        _latest_active_violations.clear()
        _latest_events.clear()
        _latest_progress.clear()
        _latest_pedestrians = {"total": 0, "males": 0, "females": 0, "children": 0, "details": []}
    # Also clear the OCR engine's accumulated results so plates from a previous
    # video session don't bleed into the new one
    if _ocr is not None:
        _ocr.reset()
    # Clear helmet checker session state
    if _helmet_checker is not None:
        _helmet_checker.reset_session()
    _evidence.clear()


# ── Dashboard helpers ──────────────────────────────────────────────────────

def _capture_evidence(frame, frame_idx, vehicles, plates_map, plate_boxes_map, active_violations) -> None:
    """Keep one plate close-up per track (refreshed when the read changes) and one snapshot per violation."""
    if plates_map and frame_idx % max(1, config.PLATE_DETECT_EVERY_N_FRAMES) == 0:
        visible = {v.track_id for v in vehicles}
        for tid, text in plates_map.items():
            box = plate_boxes_map.get(tid)
            key = f"plate-{tid}"
            if box is None or tid not in visible or _evidence.has(key, tag=text):
                continue
            _evidence.put(key, crop_box(frame, box, pad=0.15, target_h=72, max_w=320), tag=text)
    if active_violations:
        boxes = {v.track_id: v.bbox for v in vehicles}
        for viol in active_violations:
            tid = viol.get("track_id")
            role = str(viol.get("role", "rider")).lower()
            key = f"viol-{tid}-{role}"
            if _evidence.has(key) or tid not in boxes:
                continue
            region = boxes[tid]
            if "person_bbox" in viol:
                region = union_box(region, viol["person_bbox"])
            _evidence.put(key, crop_box(frame, region, pad=0.08, target_h=220, max_w=260))


def _is_logged_two_wheeler(counter, tid) -> bool:
    """A two-wheeler is logged once it is counted at the line with a majority-vote two-wheeler class."""
    if getattr(config, "TWO_WHEELER_LOG_COUNTED_ONLY", True) and tid not in counter.counted_ids:
        return False
    return config.is_two_wheeler(counter.track_assigned_class.get(tid) or counter.get_voted_class(tid))


def _logged_two_wheelers(counter) -> List[Dict]:
    """Verified two-wheeler log: counted two-wheelers only, with their helmet vote state."""
    statuses = _helmet_checker.get_all_two_wheelers() if _helmet_checker else {}
    out: List[Dict] = []
    for tid in sorted(counter.counted_ids, key=lambda t: counter.counted_frame.get(t, 0)):
        if not _is_logged_two_wheeler(counter, tid):
            continue
        info = dict(statuses.get(tid) or {
            "track_id": tid,
            "rider_helmet": "unknown",
            "pillion_helmet": "none",
            "has_violation": False,
            "violations": [],
            "verification": {"state": "checking", "checks": 0},
        })
        info.pop("violations", None)
        plate = _ocr.get_plate(tid) if _ocr else None
        if plate:
            info["plate"] = plate
        info.setdefault("plate", "not detected")
        info["vehicle_class"] = counter.track_assigned_class.get(tid, "Bike/Motorcycle")
        info["counted"] = True
        out.append(info)
    return out


def _session_violations(plates_map: Dict[int, str], counter=None) -> List[Dict]:
    """Verified violations on logged two-wheelers, in the shape the dashboard expects."""
    if _helmet_checker is None:
        return []
    out: List[Dict] = []
    for viol in _helmet_checker.get_all_violations():
        tid = viol.get("track_id")
        if counter is not None and not _is_logged_two_wheeler(counter, tid):
            continue
        role = viol.get("role") or ("Pillion" if "pillion" in str(viol.get("type", "")) else "Rider")
        plate = plates_map.get(tid) or viol.get("plate") or "not detected"
        out.append({
            "track_id": tid,
            "plate": "not detected" if plate == "UNKNOWN" else plate,
            "violation_type": viol.get("type") or viol.get("violation_type") or "no_helmet_rider",
            "role": role,
            "timestamp": viol.get("timestamp", ""),
            "crop": _evidence.url(f"viol-{tid}-{str(role).lower()}"),
            "votes": viol.get("votes"),
        })
    return out


def _events_payload(counter, plates_map: Dict[int, str], src_fps: float, limit: int = 25) -> List[Dict]:
    out = []
    for ev in counter.recent_events(limit):
        tid = ev["track_id"]
        out.append({
            "track_id": tid,
            "vehicle_class": ev["vehicle_class"],
            "direction": ev["direction"],
            "plate": plates_map.get(tid),
            "video_time": round(ev["frame"] / src_fps, 2) if src_fps else None,
            "timestamp": int(ev["wall_time"] * 1000),
        })
    return out


# ── Analysis thread ────────────────────────────────────────────────────────

def _run_analysis(source, source_type: str) -> None:
    global _latest_counts, _latest_fps, _source_type, _is_running
    global _video_done, _video_summary
    # Without these the per-frame assignments below would create locals, and the
    # WebSocket would only ever see plates/violations/two-wheelers after the video ended.
    global _latest_plates, _latest_violations, _latest_two_wheeler_statuses, _latest_pedestrians

    try:
        _load_pipeline()
    except Exception as exc:
        print(f"[server] FATAL: Could not load vehicle model: {exc}")
        return

    _source_type = source_type
    _stop_event.clear()
    _flush_queue()

    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        print(f"[server] ERROR: Cannot open source: {source!r}")
        return

    is_live_source = source_type in ("LIVE", "WEBCAM")
    is_rtsp        = isinstance(source, str) and source.lower().startswith("rtsp://")
    if is_rtsp:
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

    with _state_lock:
        _is_running = True

    csv_logger = None
    try:
        from csv_logger import CSVLogger
        csv_logger = CSVLogger(
            counts_getter=lambda: dict(_latest_counts),
            plates_getter=lambda: (dict(_latest_plates) if _ocr else {}),
            violations_getter=lambda: list(_latest_violations),
            pedestrians_getter=lambda: dict(_latest_pedestrians),
        )
        csv_logger.start()
    except Exception as exc:
        print(f"[server] CSV logger disabled: {exc}")

    fps       = 0.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) if not is_live_source else 0
    src_fps      = float(cap.get(cv2.CAP_PROP_FPS) or 0) or 30.0
    t_prev    = time.perf_counter()
    frame_idx = 0

    # Initialize high-precision line-crossing counter
    from traffic_counter import TrafficCounter
    counter = TrafficCounter()
    _all_pedestrians_seen: Dict[int, str] = {}

    print(f"[server] ▶ Analysis started — source={source!r}  type={source_type}")

    try:
        while not _stop_event.is_set():
            ret, frame = cap.read()

            if not ret or frame is None:
                if is_rtsp:
                    print("[server] RTSP lost — reconnecting…")
                    cap.release()
                    time.sleep(config.RTSP_RECONNECT_WAIT_SEC)
                    cap = cv2.VideoCapture(source)
                    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                    continue
                else:
                    print("[server] ■ End of video file.")
                    break

            # ── Vehicle tracking & Cumulative Line-Crossing ─────────────────
            try:
                vehicles = _tracker.track(frame)
                counter.update(vehicles, frame.shape)
            except Exception as exc:
                print(f"[server] Tracker error (frame {frame_idx}): {exc}")
                vehicles = []

            # Retrieve cumulative statistics
            counts = counter.get_counts()

            # ── Plate OCR (Synchronous batch detection matching main.py) ────
            plates_map: Dict[int, str] = {}
            plate_boxes_map: Dict[int, tuple] = {}
            if _ocr is not None:
                if frame_idx % config.PLATE_DETECT_EVERY_N_FRAMES == 0:
                    plate_vehicles = [
                        v for v in vehicles
                        if v.vehicle_class in config.PLATE_DETECTION_CLASSES
                        and v.vehicle_class not in config.NO_PLATE_CLASSES
                        and (v.bbox[3] - v.bbox[1]) >= config.MIN_VEHICLE_HEIGHT_FOR_OCR
                    ]
                    _ocr.detect_plates_sync(frame, plate_vehicles)
                plates_map = _ocr.get_all_plates()
                plate_boxes_map = _ocr.get_all_plate_boxes()

            # ── Helmet Checker (Module 1) ───────────────────────────────────
            all_violations = []
            two_wheeler_statuses = []
            if _helmet_checker is not None:
                try:
                    for v in vehicles:
                        v_cls = counter.get_voted_class(v.track_id)
                        raw_cls = v.vehicle_class
                        if config.is_two_wheeler(raw_cls) or config.is_two_wheeler(v_cls):
                            if _helmet_checker.should_check(v.track_id, frame_idx):
                                plate = (_ocr.get_plate(v.track_id) if _ocr else None) or "UNKNOWN"
                                crop = crop_vehicle(frame, v.bbox)
                                _helmet_checker.submit(v.track_id, crop, raw_cls, plate, current_timestamp(), v.bbox)

                    _helmet_checker.drain_completed()
                    all_violations = _helmet_checker.get_active_violations()
                    two_wheeler_statuses = _logged_two_wheelers(counter)
                except Exception as exc:
                    print(f"[server] Helmet checker error: {exc}")

            # ── Pedestrian & Gender/Child Detector (Module 2) ───────────────
            pedestrians = []
            pedestrian_summary = {"total": 0, "males": 0, "females": 0, "children": 0, "unknown": 0}
            pedestrian_details = []
            
            if _pedestrian_detector is not None:
                try:
                    vehicle_boxes = [v.bbox for v in vehicles]
                    vehicle_classes = [v.vehicle_class for v in vehicles]
                    pedestrians = _pedestrian_detector.detect_and_track(frame, vehicle_boxes, vehicle_classes)
                    
                    for p in pedestrians:
                        if _pedestrian_detector.should_check(p.track_id, frame_idx):
                            crop = crop_person(frame, p.bbox)
                            _pedestrian_detector.submit(
                                p.track_id,
                                crop,
                                current_timestamp(),
                                bbox=p.bbox,
                                frame_shape=frame.shape[:2],
                            )
                            
                    _pedestrian_detector.drain_completed()
                    _, pedestrian_details = _pedestrian_detector.get_current_pedestrians()

                    # Cumulative session pedestrian summary from unique stable tracks
                    pedestrian_summary = _pedestrian_detector.get_session_summary()
                except Exception as exc:
                    print(f"[server] Pedestrian detector error: {exc}")

            # ── Stale Teardown Cleanup ──────────────────────────────────────
            if frame_idx % 30 == 0:
                if _helmet_checker is not None:
                    active_ids = {v.track_id for v in vehicles}
                    _helmet_checker.cleanup_stale(active_ids)
                if _pedestrian_detector is not None:
                    active_person_ids = {p.track_id for p in pedestrians}
                    _pedestrian_detector.cleanup_stale(active_person_ids)

            # ── FPS ─────────────────────────────────────────────────────────
            t_now = time.perf_counter()
            dt    = t_now - t_prev
            if dt > 0:
                fps = 0.9 * fps + 0.1 / dt if fps > 0 else 1.0 / dt
            t_prev = t_now

            # ── Evidence crops for the dashboard (plate close-ups, violation snapshots) ──
            try:
                _capture_evidence(frame, frame_idx, vehicles, plates_map, plate_boxes_map, all_violations)
            except Exception as exc:
                print(f"[server] Evidence capture error: {exc}")

            # ── Shared state update ─────────────────────────────────────────
            current_plates = []
            for tid, p in plates_map.items():
                v_cls = counter.get_voted_class(tid)
                conf = _ocr.plate_confidences.get(tid, 0.92) if _ocr else 0.92
                conf_val = round(conf * 100) if conf <= 1.0 else round(conf)
                current_plates.append({
                    "track_id": tid,
                    "plate": p,
                    "vehicle_class": v_cls,
                    "confidence": conf_val,
                    "counted": tid in counter.counted_ids,
                    "crop": _evidence.url(f"plate-{tid}"),
                    "timestamp": int(time.time() * 1000)
                })
            session_violations = _session_violations(plates_map, counter)
            events = _events_payload(counter, plates_map, src_fps)

            with _state_lock:
                _latest_counts = counts
                _latest_plates = current_plates
                _latest_violations = session_violations
                _latest_active_violations[:] = all_violations
                _latest_events[:] = events
                _latest_progress.clear()
                _latest_progress.update({
                    "frame": frame_idx + 1,
                    "total_frames": total_frames,
                    "video_time": round((frame_idx + 1) / src_fps, 2),
                    "video_duration": round(total_frames / src_fps, 2) if total_frames else 0,
                })
                _latest_two_wheeler_statuses = two_wheeler_statuses
                _latest_pedestrians = {
                    "total": pedestrian_summary.get("total", 0),
                    "males": pedestrian_summary.get("males", 0),
                    "females": pedestrian_summary.get("females", 0),
                    "children": pedestrian_summary.get("children", 0),
                    "unknown": pedestrian_summary.get("unknown", 0),
                    "details": pedestrian_details
                }
                _latest_fps    = fps

            # ── Annotate + push frame ───────────────────────────────────────
            try:
                total_plates = _ocr.total_plates_detected if _ocr else 0
                annotated    = draw_annotations(
                    frame,
                    vehicles,
                    plates_map,
                    counts,
                    fps,
                    total_plates,
                    counter=counter,
                    plate_boxes=plate_boxes_map,
                    violations=all_violations,
                    helmet_statuses=(_helmet_checker.get_all_two_wheelers() if _helmet_checker else None),
                    show_hud=False,
                    pedestrians={
                        "total": pedestrian_summary.get("total", 0),
                        "males": pedestrian_summary.get("males", 0),
                        "females": pedestrian_summary.get("females", 0),
                        "children": pedestrian_summary.get("children", 0),
                        "details": pedestrian_details
                    }
                )
            except Exception as exc:
                print(f"[server] Annotation error: {exc}")
                annotated = frame

            _push_frame(_frame_to_b64(annotated))
            frame_idx += 1

    except Exception as exc:
        print(f"[server] Unexpected analysis error: {exc}")

    finally:
        cap.release()

        # ── Build overall-video summary when a FILE finishes naturally ──────
        # (not for live/RTSP, and not when manually stopped)
        if not is_live_source and not _stop_event.is_set():
            # Undo double counts from tracker ID switches: same class + same plate = same vehicle
            if _ocr is not None:
                for kept, removed in counter.merge_plate_duplicates(_ocr.get_all_plates()):
                    print(f"[server] Track {removed} merged into {kept} (same plate)")
            final_counts = counter.get_counts()

            # 1. Recognized Plates
            all_detected_plates = _ocr.get_all_plates() if _ocr else {}
            final_plates: List[Dict] = []
            recognized_plates_rows = []
            for tid in sorted(all_detected_plates.keys()):
                plate_str = all_detected_plates[tid]
                v_class = counter.get_voted_class(tid)
                conf = _ocr.plate_confidences.get(tid, 0.92) if _ocr else 0.92
                conf_val = round(conf * 100) if conf <= 1.0 else round(conf)
                p_obj = {
                    "track_id": tid,
                    "plate": plate_str,
                    "vehicle_class": v_class,
                    "confidence": conf_val,
                    "counted": tid in counter.counted_ids,
                    "crop": _evidence.url(f"plate-{tid}"),
                    "timestamp": int(time.time() * 1000)
                }
                final_plates.append(p_obj)
                recognized_plates_rows.append({
                    "track_id": tid,
                    "vehicle_class": v_class,
                    "plate": plate_str,
                    "confidence": f"{conf_val}%"
                })

            # 2. Two-wheelers & Helmet Compliance
            # Only verified two-wheelers: counted at the line with a two-wheeler majority class
            two_wheelers = {d["track_id"]: d for d in _logged_two_wheelers(counter)}
            final_two_wheeler_statuses = []
            two_wheeler_rows = []
            final_violations = []

            for tid, info in two_wheelers.items():
                v_cls = info.get("vehicle_class") or counter.get_voted_class(tid)
                r_h = str(info.get("rider_helmet", "unknown")).lower()
                p_h = str(info.get("pillion_helmet", "none")).lower()
                has_viol = info.get("has_violation", False) or "no_helmet" in r_h or "no_helmet" in p_h

                if "no_helmet" in r_h and "no_helmet" in p_h:
                    verdict_disp = "VIOLATION (Rider + Pillion No Helmet)"
                elif "no_helmet" in r_h:
                    verdict_disp = "VIOLATION (Rider No Helmet)"
                elif "no_helmet" in p_h:
                    verdict_disp = "VIOLATION (Pillion No Helmet)"
                elif has_viol:
                    verdict_disp = "VIOLATION"
                elif r_h == "helmet":
                    verdict_disp = "COMPLIANT"
                else:
                    verdict_disp = "NOT VERIFIED"

                tw_obj = {
                    "track_id": tid,
                    "vehicle_class": v_cls,
                    "plate": info.get("plate", "not detected"),
                    "rider_helmet": r_h,
                    "pillion_helmet": p_h,
                    "has_violation": has_viol,
                    "verdict": verdict_disp,
                    "verification": info.get("verification"),
                    "timestamp": info.get("timestamp", "")
                }
                final_two_wheeler_statuses.append(tw_obj)
                two_wheeler_rows.append({
                    "track_id": tid,
                    "vehicle_class": v_cls,
                    "plate": info.get("plate", "not detected"),
                    "rider_helmet": r_h.replace("_", " ").title(),
                    "pillion_helmet": p_h.replace("_", " ").title(),
                    "verdict": verdict_disp,
                })
                if has_viol:
                    role = "Rider" if "no_helmet" in r_h else "Pillion"
                    final_violations.append({
                        "track_id": tid,
                        "plate": (_ocr.get_plate(tid) if _ocr else None) or info.get("plate", "not detected"),
                        "violation_type": "no_helmet_rider" if role == "Rider" else "no_helmet_pillion",
                        "role": role,
                        "crop": _evidence.url(f"viol-{tid}-{role.lower()}"),
                        "timestamp": info.get("timestamp", "")
                    })

            # 3. Itemized Crossing line vehicles
            per_vehicle_rows = []
            for track_id in sorted(counter.counted_ids):
                v_cls = counter.track_assigned_class.get(track_id, "Unknown")
                plt = _ocr.get_plate(track_id) if _ocr else None
                h_stat = "N/A"
                if config.is_two_wheeler(v_cls):
                    if _helmet_checker and track_id in _helmet_checker.all_two_wheeler_statuses:
                        st = _helmet_checker.all_two_wheeler_statuses[track_id]
                        if st.get("has_violation") or "no_helmet" in str(st.get("rider_helmet", "")):
                            h_stat = "VIOLATION (No Helmet)"
                        else:
                            h_stat = "Compliant"
                per_vehicle_rows.append({
                    "track_id": track_id,
                    "vehicle_class": v_cls,
                    "plate": plt or "not detected",
                    "helmet_status": h_stat,
                })

            # 4. Pedestrian summary
            pedestrian_totals = {"total": 0, "males": 0, "females": 0, "children": 0, "unknown": 0}
            for gender in _all_pedestrians_seen.values():
                pedestrian_totals["total"] += 1
                if gender in ["male_adult", "male", "man", "boy"]:
                    pedestrian_totals["males"] += 1
                elif gender in ["female_adult", "female", "woman", "girl"]:
                    pedestrian_totals["females"] += 1
                elif gender in ["child", "kid"]:
                    pedestrian_totals["children"] += 1
                else:
                    pedestrian_totals["unknown"] += 1

            # 5. Write final report to CSV (Matching main.py)
            if csv_logger:
                try:
                    csv_logger.write_final_report(
                        vehicle_counts=final_counts,
                        per_vehicle_rows=per_vehicle_rows,
                        pedestrian_totals=pedestrian_totals,
                        two_wheeler_rows=two_wheeler_rows,
                        recognized_plates_rows=recognized_plates_rows,
                    )
                except Exception as exc:
                    print(f"[server] Error writing final report to CSV: {exc}")

            with _state_lock:
                _video_done    = True
                _video_summary = {
                    "counts": final_counts,
                    "plates": final_plates,
                    "violations": final_violations,
                    "two_wheeler_statuses": final_two_wheeler_statuses,
                    "pedestrians": pedestrian_totals,
                    "per_vehicle": per_vehicle_rows,
                    "crossings": _events_payload(counter, all_detected_plates, src_fps, limit=500),
                }

            print(
                f"[server] ✓ Video complete — "
                f"{final_counts.get('total', 0)} cumulative vehicles, "
                f"{len(final_plates)} plates, "
                f"{len(final_two_wheeler_statuses)} two-wheelers, "
                f"{pedestrian_totals.get('total', 0)} pedestrians."
            )

        if csv_logger:
            try:
                csv_logger.stop()
            except Exception:
                pass

        if _helmet_checker is not None:
            try:
                _helmet_checker.shutdown()
            except Exception:
                pass

        if _pedestrian_detector is not None:
            try:
                _pedestrian_detector.shutdown()
            except Exception:
                pass

        with _state_lock:
            _is_running = False

        print("[server] ■ Analysis thread exited.")


# ── REST endpoints ─────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    with _state_lock:
        running = _is_running
    return {
        "status":           "ok",
        "device":           _device,
        "models_loaded":    _loader is not None,
        "ocr_available":    _ocr is not None,
        "analysis_running": running,
    }


@app.get("/evidence/{key}.jpg")
async def evidence(key: str):
    data = _evidence.get(key)
    if data is None:
        raise HTTPException(status_code=404, detail="No evidence for this key")
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=3600"})


@app.post("/upload", dependencies=[Depends(require_api_key)])
async def upload(file: UploadFile = File(...)):
    global _analysis_thread

    dest_dir = Path("uploads")
    dest_dir.mkdir(exist_ok=True)
    safe_name = Path(file.filename).name
    dest = dest_dir / safe_name
    dest.write_bytes(await file.read())
    print(f"[server] Saved upload → {dest}  ({dest.stat().st_size:,} bytes)")

    mime        = (file.content_type or "").lower()
    source_type = "VIDEO" if "video" in mime else "IMAGE"

    _stop_current()
    _reset_summary()   # clear old summary before new file

    _analysis_thread = threading.Thread(
        target=_run_analysis,
        args=(str(dest), source_type),
        daemon=True,
        name="analysis",
    )
    _analysis_thread.start()

    return {"status": "started", "file": safe_name, "source_type": source_type}


class ConnectRequest(BaseModel):
    source: str


@app.post("/connect", dependencies=[Depends(require_api_key)])
async def connect(req: ConnectRequest):
    global _analysis_thread

    raw = req.source.strip()
    if raw.lower() == "webcam":
        source, source_type = 0, "WEBCAM"
    else:
        source, source_type = raw, "LIVE"

    _stop_current()
    _reset_summary()   # live streams never produce a video summary

    _analysis_thread = threading.Thread(
        target=_run_analysis,
        args=(source, source_type),
        daemon=True,
        name="analysis",
    )
    _analysis_thread.start()

    return {"status": "connecting", "source": req.source}


@app.post("/stop", dependencies=[Depends(require_api_key)])
async def stop():
    _stop_current()
    _reset_summary()
    return {"status": "stopped"}


@app.get("/analytics")
async def analytics():
    csv_path = Path(config.CSV_PATH)
    if not csv_path.exists():
        return {"rows": []}
    rows: List[Dict] = []
    try:
        with open(csv_path, "r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                rows.append(dict(row))
    except Exception as exc:
        print(f"[server] CSV read error: {exc}")
    return {"rows": rows}


# ── WebSocket ──────────────────────────────────────────────────────────────

@app.websocket("/video-feed")
async def video_feed(websocket: WebSocket):
    # WebSocket handshakes can't carry custom headers from a browser, so the
    # key is passed as a query param instead: /video-feed?api_key=...
    if API_KEY:
        supplied = websocket.query_params.get("api_key", "")
        if not secrets.compare_digest(supplied, API_KEY):
            await websocket.close(code=4401)  # custom code: unauthorized
            return

    await websocket.accept()
    print("[WS] Client connected")

    loop = asyncio.get_event_loop()

    try:
        while True:
            # 1. Pull latest annotated frame (non-blocking)
            b64_frame: Optional[str] = None
            try:
                b64_frame = await loop.run_in_executor(
                    None,
                    lambda: _frame_queue.get(timeout=0.12),
                )
            except queue.Empty:
                pass

            # 2. Snapshot of shared state
            with _state_lock:
                counts     = dict(_latest_counts)
                if isinstance(_latest_plates, list):
                    plates = list(_latest_plates)
                elif isinstance(_latest_plates, dict):
                    plates = [
                        {"track_id": tid, "plate": p, "timestamp": int(time.time() * 1000)}
                        for tid, p in _latest_plates.items()
                    ]
                else:
                    plates = []
                violations = list(_latest_violations)
                active_violations = list(_latest_active_violations)
                events     = list(_latest_events)
                progress   = dict(_latest_progress)
                two_wheeler_statuses = list(_latest_two_wheeler_statuses)
                pedestrians = dict(_latest_pedestrians)
                fps        = round(_latest_fps, 1)
                src        = _source_type
                running    = _is_running
                video_done = _video_done
                video_sum  = _video_summary

            is_live_src = src in ("LIVE", "WEBCAM")

            # 3. Payload
            payload: Dict = {
                "fps":        fps,
                "counts":     counts,       # per-frame (live progress while processing)
                "plates":     plates,       # all plates seen so far
                "violations": violations,               # every violation this session
                "active_violation_ids": sorted({v.get("track_id") for v in active_violations}),
                "two_wheeler_statuses": two_wheeler_statuses,
                "pedestrians": pedestrians,
                "crossings":  events,                   # recent line crossings, newest first
                "progress":   progress,
                "line":       list(config.COUNTING_LINE_PCT),
                "source":     src,
                "running":    running,
                "mode":       "live" if is_live_src else "video",
                "video_done": video_done,   # True only when file finishes
            }
            if b64_frame:
                payload["frame"] = b64_frame

            # Send overall summary only when video is complete
            if video_done and video_sum:
                payload["video_summary"] = video_sum

            await websocket.send_text(json.dumps(payload, default=_json_default))
            await asyncio.sleep(0.02)

    except WebSocketDisconnect:
        print("[WS] Client disconnected")
    except Exception as exc:
        print(f"[WS] Error: {exc}")


# ── Entry point ────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import uvicorn
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=False)