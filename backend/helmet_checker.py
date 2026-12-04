"""Helmet Checker — Handles legacy checkpoint aliasing and asynchronous helmet compliance classification."""

from __future__ import annotations

import sys
import threading
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple, Any

import cv2
from helmet_gate import gate as gate_heads, helmet_imgsz
import numpy as np

# --- Fix legacy Ultralytics namespace mappings for older checkpoints ---
try:
    import ultralytics
    import ultralytics.nn
    import ultralytics.models
    # Alias missing legacy module paths
    sys.modules.setdefault("ultralytics.yolo", ultralytics)
    sys.modules.setdefault("ultralytics.yolo.nn", ultralytics.nn)
    sys.modules.setdefault("ultralytics.yolo.models", ultralytics.models)
except Exception:
    pass

from ultralytics import YOLO
import config


class HelmetChecker:
    def __init__(self, device: str):
        self.device = device
        self._lock = threading.Lock()
        self.model = None

        helmet_path = Path(config.HELMET_MODEL)
        if not helmet_path.exists():
            alt = Path("backend") / config.HELMET_MODEL
            if alt.exists():
                helmet_path = alt
            else:
                alt2 = Path("..") / config.HELMET_MODEL
                if alt2.exists():
                    helmet_path = alt2

        if helmet_path.exists():
            try:
                self.model = YOLO(str(helmet_path))
                self.model.to(device)
                print(f"[HelmetChecker] Loaded helmet model from {helmet_path} on {device}")
            except Exception as exc:
                print(f"[HelmetChecker] WARNING: Failed to load helmet model: {exc}")
        else:
            print(f"[HelmetChecker] WARNING: Helmet model not found at {helmet_path}")

        self.executor = ThreadPoolExecutor(max_workers=4)
        
        # State tracking
        self.all_two_wheeler_statuses: Dict[int, Dict[str, Any]] = {}
        self.active_violations: Dict[int, Dict[str, Any]] = {}
        self.all_time_violations: Dict[int, List[Dict[str, Any]]] = {}
        self.violation_history: Set[int] = set()
        self.attempts: Dict[int, int] = {}
        self.pending_futures: Dict[int, Future] = {}
        # Per-track vote history: every completed check adds one vote per visible head
        self.votes: Dict[int, Dict[str, Any]] = {}

    def should_check(self, track_id: int, frame_idx: int) -> bool:
        if self.model is None:
            return False
        with self._lock:
            if track_id in self.pending_futures:
                return False
            if frame_idx % config.HELMET_CHECK_EVERY_N != 0:
                return False
            # Check up to 20 times across the trajectory for high confidence
            if self.attempts.get(track_id, 0) >= 20:
                return False
            return True

    def submit(
        self,
        track_id: int,
        vehicle_crop: np.ndarray,
        vehicle_class: str,
        plate: str,
        timestamp: str,
        bbox: Tuple[int, int, int, int],
    ) -> None:
        if self.model is None or vehicle_crop is None or vehicle_crop.size == 0:
            return

        with self._lock:
            self.attempts[track_id] = self.attempts.get(track_id, 0) + 1
            future = self.executor.submit(
                self._run_inference, track_id, vehicle_crop.copy(), vehicle_class, plate, timestamp, bbox
            )
            self.pending_futures[track_id] = future

    def _run_inference(
        self,
        track_id: int,
        vehicle_crop: np.ndarray,
        vehicle_class: str,
        plate: str,
        timestamp: str,
        bbox: Tuple[int, int, int, int],
    ) -> Optional[Dict[str, Any]]:
        try:
            results = self.model.predict(
                vehicle_crop,
                conf=config.HELMET_CONF_THRESHOLD,
                device=self.device,
                verbose=False,
            )
            
            heads = []
            if results and results[0].boxes is not None and len(results[0].boxes) > 0:
                boxes = results[0].boxes
                xyxy = boxes.xyxy.cpu().numpy()
                confs = boxes.conf.cpu().numpy()
                cls_ids = boxes.cls.cpu().numpy().astype(int)

                vx1, vy1 = bbox[0], bbox[1]

                for i in range(len(xyxy)):
                    hx1, hy1, hx2, hy2 = map(int, xyxy[i])
                    cid = cls_ids[i]
                    cname = self.model.names[cid].lower()
                    mapped = config.HELMET_CLASS_MAP.get(cname, cname)
                    is_no_helmet = ("no_helmet" in mapped or "without_helmet" in mapped or "head" in mapped)
                    
                    # Convert to absolute frame coordinates
                    abs_box = (vx1 + hx1, vy1 + hy1, vx1 + hx2, vy1 + hy2)
                    heads.append({
                        "crop_bbox": (hx1, hy1, hx2, hy2),
                        "abs_bbox": abs_box,
                        "status": "no_helmet" if is_no_helmet else "helmet",
                        "conf": float(confs[i]),
                        "center_x": (hx1 + hx2) / 2.0,
                        "center_y": (hy1 + hy2) / 2.0,
                    })

            # Sort heads along X-axis
            heads.sort(key=lambda h: h["center_x"])

            rider_status = "unknown"
            pillion_status = "none"
            violations = []

            if len(heads) == 1:
                rider_status = heads[0]["status"]
                pillion_status = "none"
                if rider_status == "no_helmet":
                    violations.append({
                        "track_id": track_id,
                        "type": "no_helmet_rider",
                        "role": "Rider",
                        "timestamp": timestamp,
                        "plate": plate,
                        "person_bbox": heads[0]["abs_bbox"],
                    })
            elif len(heads) >= 2:
                # First head is rider, second head is pillion
                rider_status = heads[0]["status"]
                pillion_status = heads[1]["status"]
                if rider_status == "no_helmet":
                    violations.append({
                        "track_id": track_id,
                        "type": "no_helmet_rider",
                        "role": "Rider",
                        "timestamp": timestamp,
                        "plate": plate,
                        "person_bbox": heads[0]["abs_bbox"],
                    })
                if pillion_status == "no_helmet":
                    violations.append({
                        "track_id": track_id,
                        "type": "no_helmet_pillion",
                        "role": "Pillion",
                        "timestamp": timestamp,
                        "plate": plate,
                        "person_bbox": heads[1]["abs_bbox"],
                    })

            return {
                "track_id": track_id,
                "rider_status": rider_status,
                "pillion_status": pillion_status,
                "rider_conf": heads[0]["conf"] if heads else 0.0,
                "pillion_conf": heads[1]["conf"] if len(heads) >= 2 else 0.0,
                "head_boxes": [h["abs_bbox"] for h in heads[:2]],
                "plate": plate,
                "timestamp": timestamp,
                "violations": violations,
            }

        except Exception:
            return {
                "track_id": track_id,
                "rider_status": "unknown",
                "pillion_status": "none",
                "plate": plate,
                "timestamp": timestamp,
                "violations": [],
            }

    def drain_completed(self) -> None:
        with self._lock:
            completed_ids = []
            for track_id, future in list(self.pending_futures.items()):
                if not future.done():
                    continue
                completed_ids.append(track_id)
                try:
                    res = future.result()
                except Exception as exc:
                    print(f"[HelmetChecker] Future error for track {track_id}: {exc}")
                    continue
                if res is not None:
                    self._record_vote(res)
            for track_id in completed_ids:
                self.pending_futures.pop(track_id, None)

    # ── Voting ─────────────────────────────────────────────────────────────
    def _record_vote(self, res: Dict[str, Any]) -> None:
        """Add one check to the track's history and recompute its verified verdict (caller holds the lock)."""
        tid = res["track_id"]
        v = self.votes.setdefault(tid, {
            "checks": 0, "pillion_seen": 0,
            "rider": {"helmet": 0, "no_helmet": 0},
            "pillion": {"helmet": 0, "no_helmet": 0},
            "last_box": {},
        })
        v["checks"] += 1
        min_conf = getattr(config, "HELMET_VOTE_MIN_CONF", 0.0)
        boxes = res.get("head_boxes") or []
        r, rc = res.get("rider_status"), res.get("rider_conf", 1.0)
        if r in ("helmet", "no_helmet") and rc >= min_conf:
            v["rider"][r] += 1
            if boxes:
                v["last_box"]["Rider"] = boxes[0]
        p, pc = res.get("pillion_status"), res.get("pillion_conf", 1.0)
        if p not in (None, "none", "unknown"):
            v["pillion_seen"] += 1
            if p in ("helmet", "no_helmet") and pc >= min_conf:
                v["pillion"][p] += 1
                if len(boxes) > 1:
                    v["last_box"]["Pillion"] = boxes[1]

        rider, pillion = self.decide(v)
        plate = res.get("plate")
        cur = self.all_two_wheeler_statuses.setdefault(tid, {
            "track_id": tid,
            "plate": "not detected",
            "vehicle_class": "Bike/Motorcycle",
            "timestamp": res.get("timestamp"),
        })
        if plate and plate not in ("UNKNOWN", "not detected"):
            cur["plate"] = plate
        cur["rider_helmet"] = rider
        cur["pillion_helmet"] = pillion
        cur["verification"] = self.verification(v, rider, pillion)

        viols = []
        for role, state in (("Rider", rider), ("Pillion", pillion)):
            if state == "no_helmet":
                viols.append({
                    "track_id": tid,
                    "type": f"no_helmet_{role.lower()}",
                    "role": role,
                    "timestamp": res.get("timestamp"),
                    "plate": cur["plate"],
                    "person_bbox": v["last_box"].get(role) or (boxes[0] if boxes else res.get("bbox")),
                    "votes": dict(v[role.lower()]),
                })
        cur["has_violation"] = bool(viols)
        cur["violations"] = viols
        if viols:
            self.active_violations[tid] = viols
            self.all_time_violations[tid] = viols
            self.violation_history.add(tid)
        else:
            self.active_violations.pop(tid, None)
            self.all_time_violations.pop(tid, None)

    @staticmethod
    def _role_verdict(counts: Dict[str, int]) -> str:
        n = counts["helmet"] + counts["no_helmet"]
        if n < config.HELMET_MIN_VOTES:
            return "unknown"
        no = counts["no_helmet"]
        if no >= config.HELMET_MIN_VIOLATION_VOTES and no / n >= config.HELMET_VIOLATION_RATIO:
            return "no_helmet"
        # Same bar both ways: a split vote (e.g. 3 helmet / 3 no-helmet) stays unverified
        if counts["helmet"] / n >= config.HELMET_VIOLATION_RATIO:
            return "helmet"
        return "unknown"

    def decide(self, v: Dict[str, Any]):
        rider = self._role_verdict(v["rider"])
        present = v["checks"] and v["pillion_seen"] / v["checks"] >= config.PILLION_MIN_PRESENCE and v["pillion_seen"] >= config.PILLION_MIN_SEEN
        pillion = self._role_verdict(v["pillion"]) if present else "none"
        return rider, pillion

    @staticmethod
    def verification(v: Dict[str, Any], rider: str, pillion: str) -> Dict[str, Any]:
        decided = rider != "unknown" and pillion != "unknown"
        return {
            "state": "verified" if decided else "checking",
            "checks": v["checks"],
            "rider_votes": dict(v["rider"]),
            "pillion_votes": dict(v["pillion"]),
            "pillion_seen": v["pillion_seen"],
        }

    def get_all_two_wheelers(self) -> Dict[int, Dict[str, Any]]:
        """Returns a snapshot of all two-wheeler states recorded during the session."""
        with self._lock:
            return {tid: dict(info) for tid, info in self.all_two_wheeler_statuses.items()}

    def get_two_wheeler_statuses(self) -> List[Dict[str, Any]]:
        """Returns a list of all two-wheeler status objects."""
        with self._lock:
            return list(self.all_two_wheeler_statuses.values())

    def get_active_violations(self) -> List[Dict[str, Any]]:
        with self._lock:
            all_v = []
            for item in self.active_violations.values():
                if isinstance(item, list):
                    all_v.extend(item)
                elif isinstance(item, dict):
                    all_v.append(item)
            return all_v

    def get_all_violations(self) -> List[Dict[str, Any]]:
        """Every violation seen this session, including vehicles that have left the frame."""
        with self._lock:
            out: List[Dict[str, Any]] = []
            for item in self.all_time_violations.values():
                out.extend(item if isinstance(item, list) else [item])
            return out

    def reset_session(self) -> None:
        with self._lock:
            self.active_violations.clear()
            self.all_time_violations.clear()
            self.violation_history.clear()
            self.all_two_wheeler_statuses.clear()
            self.attempts.clear()
            self.pending_futures.clear()
            self.votes.clear()

    def cleanup_stale(self, active_track_ids: Set[int]) -> None:
        with self._lock:
            for tid in list(self.active_violations.keys()):
                if tid not in active_track_ids:
                    self.active_violations.pop(tid, None)
            for tid in list(self.pending_futures.keys()):
                if tid not in active_track_ids:
                    self.pending_futures.pop(tid, None)

    def shutdown(self) -> None:
        self.executor.shutdown(wait=False)

# ---------------------------------------------------------------------------
# Snapshot-based helmet analysis (one high-quality image per vehicle)
# ---------------------------------------------------------------------------
def _iou(a, b) -> float:
    ix1, iy1, ix2, iy2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0.0


def _snapshot_persons(self: "HelmetChecker", img: np.ndarray):
    """Person boxes (snapshot coords) from the COCO person model; [] if it is unavailable."""
    if not hasattr(self, "_person_model"):
        self._person_model = None
        for cand in (config.PEDESTRIAN_MODEL, "backend/" + config.PEDESTRIAN_MODEL, "../" + config.PEDESTRIAN_MODEL):
            if Path(cand).exists():
                try:
                    self._person_model = YOLO(str(cand))
                    break
                except Exception as exc:
                    print(f"[HelmetChecker] person model unavailable: {exc}")
    if self._person_model is None or img is None or img.size == 0:
        return []
    try:
        r = self._person_model.predict(img, conf=0.25, classes=[0], imgsz=1280, device=self.device, verbose=False)
        return [tuple(float(v) for v in b) for b in r[0].boxes.xyxy.cpu().numpy()] if r else []
    except Exception:
        return []


def analyze_snapshot(self: "HelmetChecker", img: np.ndarray, vehicle_box=None, conf: float = 0.10) -> Dict[str, Any]:
    """Run the helmet model on ONE snapshot and return head clusters with a helmet/no-helmet score.

    - helmet and no_helmet boxes on the same head are merged into one cluster;
      p_no = best no_helmet conf / (best helmet conf + best no_helmet conf)
    - heads must lie horizontally inside the vehicle box (+20%) and in its upper part
    - at most 2 people; rider = largest head (closest to camera)
    """
    empty = {"n_heads": 0, "heads": []}
    if self.model is None or img is None or img.size == 0:
        return empty
    persons = _snapshot_persons(self, img)
    h, w = img.shape[:2]
    scale = 1.0
    if max(h, w) < 960:
        scale = 960.0 / max(h, w)
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    H, W = img.shape[:2]
    res = self.model.predict(img, conf=conf, imgsz=helmet_imgsz(self.model, H, W, getattr(config, "HELMET_IMGSZ", None)),
                             iou=0.5, device=self.device, verbose=False)
    dets = []
    if res and res[0].boxes is not None:
        b = res[0].boxes
        for xyxy, c, k in zip(b.xyxy.cpu().numpy(), b.conf.cpu().numpy(), b.cls.cpu().numpy().astype(int)):
            name = self.model.names[int(k)].lower()
            mapped = config.HELMET_CLASS_MAP.get(name, name)
            bad = ("no_helmet" in mapped or "without_helmet" in mapped or "head" in mapped)
            dets.append({"box": tuple(float(v) for v in xyxy), "conf": float(c), "no": bad})
    dets.sort(key=lambda d: d["conf"], reverse=True)
    clusters: List[Dict[str, Any]] = []
    for d in dets:
        for cl in clusters:
            if _iou(d["box"], cl["box"]) >= 0.35:
                cl["members"].append(d)
                break
        else:
            clusters.append({"box": d["box"], "members": [d]})
    # vehicle box + persons in snapshot coordinates (scaled)
    vb = tuple(v * scale for v in vehicle_box) if vehicle_box else None
    pers = [tuple(v * scale for v in pb) for pb in persons]
    for cl in clusters:
        cl["hc"] = max([m["conf"] for m in cl["members"] if not m["no"]], default=0.0)
        cl["nc"] = max([m["conf"] for m in cl["members"] if m["no"]], default=0.0)
        cl["conf"] = max(cl["hc"], cl["nc"])
    clusters = [cl for cl in clusters if cl["conf"] >= 0.12]
    clusters = gate_heads(clusters, W, H, pers, vb)
    heads: List[Dict[str, Any]] = []
    for cl in clusters:
        hc, nc = cl["hc"], cl["nc"]
        x1, y1, x2, y2 = cl["box"]
        area = (x2 - x1) * (y2 - y1)
        p_no = nc / (hc + nc) if (hc + nc) > 0 else 0.5
        heads.append({"box": tuple(v / scale for v in cl["box"]), "area": area / (scale * scale),
                      "conf": max(hc, nc), "p_no": p_no,
                      "status": "no_helmet" if p_no >= 0.5 else "helmet",
                      "helmet_conf": hc, "no_helmet_conf": nc, "clipped_top": cl.get("clipped_top", False)})
    heads.sort(key=lambda d: d["conf"], reverse=True)
    heads = heads[:2]
    heads.sort(key=lambda d: d["area"], reverse=True)
    return {"n_heads": len(heads), "heads": heads}


HelmetChecker.analyze_snapshot = analyze_snapshot