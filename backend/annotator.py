"""Frame annotation: vehicle boxes, track/plate labels, HUD overlay."""

from __future__ import annotations

from typing import TYPE_CHECKING, Dict, List, Optional

import cv2
import numpy as np

import config
from schemas import TrackedVehicle

if TYPE_CHECKING:
    from traffic_counter import TrafficCounter


def _ui_scale(frame: np.ndarray) -> float:
    """Text and line sizes grow with resolution so labels stay readable on 4K frames."""
    return max(1.0, frame.shape[1] / 1280.0)


SKY = (199, 132, 2)          # #0284C7 in BGR, the dashboard's accent colour
GREEN = (94, 197, 34)        # #22C55E
RED = (68, 68, 239)          # #EF4444
PLATE_GREEN = (0, 200, 0)


def draw_annotations(
    frame: np.ndarray,
    vehicles: List[TrackedVehicle],
    plate_texts: Dict[int, str],
    category_counts: Dict[str, int],
    fps: float,
    total_plates: int,
    counter: Optional["TrafficCounter"] = None,
    plate_boxes: Optional[Dict[int, tuple]] = None,
    violations: Optional[List[Dict]] = None,
    pedestrians: Optional[Dict] = None,
    helmet_statuses: Optional[Dict[int, Dict]] = None,
    show_hud: bool = True,
) -> np.ndarray:
    out = frame.copy()
    k = _ui_scale(out)
    thick = max(2, int(round(2 * k)))

    # 1. Counting line (flashes green for a moment after each crossing)
    if counter is not None and counter.line_coords is not None:
        _draw_counting_line(out, counter, k)

    # 2. Vehicle boxes, plate boxes and plate text
    violating_ids = {v.get("track_id") for v in (violations or [])}
    for v in vehicles:
        color = config.BOX_COLORS.get(v.vehicle_class, (200, 200, 200))
        x1, y1, x2, y2 = v.bbox
        cv2.rectangle(out, (x1, y1), (x2, y2), color, thick)

        label_class = counter.get_voted_class(v.track_id) if counter else v.vehicle_class
        counted = counter is not None and v.track_id in counter.counted_ids
        label_text = f"{label_class} #{v.track_id}" + ("  COUNTED" if counted else "")
        _draw_label(out, label_text, x1, y1, color, k)

        # Helmet verdict tag for two-wheelers the helmet model has already checked
        info = (helmet_statuses or {}).get(v.track_id)
        if info:
            rider = str(info.get("rider_helmet", "")).lower()
            pillion = str(info.get("pillion_helmet", "")).lower()
            if info.get("has_violation") or "no_helmet" in rider or "no_helmet" in pillion:
                _draw_label_below(out, "NO HELMET", x1, y2, RED, k)
            elif rider == "helmet":
                _draw_label_below(out, "HELMET OK", x1, y2, GREEN, k)

        plate = plate_texts.get(v.track_id)
        box = (plate_boxes or {}).get(v.track_id)
        # plate_boxes are ABSOLUTE frame coordinates (see ocr_engine.py) and are drawn as-is
        if box:
            px1, py1, px2, py2 = box
            cv2.rectangle(out, (px1, py1), (px2, py2), PLATE_GREEN, thick)
            if plate:
                _draw_plate_chip(out, plate, px1, py1, k)
        elif plate and v.track_id not in violating_ids:
            _draw_plate_chip(out, plate, x1, y1 + int(28 * k) + 4, k, above=False)

    # 3. Helmet violations: red box on the bare head with the role
    for viol in violations or []:
        if "person_bbox" in viol:
            px1, py1, px2, py2 = viol["person_bbox"]
            cv2.rectangle(out, (px1, py1), (px2, py2), RED, thick)
            role = viol.get("role", "")
            _draw_label(out, f"NO HELMET - {role}" if role else "NO HELMET", px1, py1, RED, k)

    # 4. Pedestrians
    if pedestrians:
        ped_items = pedestrians.get("details", []) if isinstance(pedestrians, dict) else (pedestrians if isinstance(pedestrians, list) else [])
        for p in ped_items:
            if "bbox" not in p:
                continue
            px1, py1, px2, py2 = p["bbox"]
            gender = str(p.get("gender", "unknown")).lower()
            tid = p.get("track_id", "")
            if any(w in gender for w in ["female", "woman", "girl"]):
                color, name = (200, 0, 200), "Female"
            elif any(w in gender for w in ["male", "man", "boy"]):
                color, name = (255, 140, 0), "Male"
            elif any(w in gender for w in ["child", "kid"]):
                color, name = (0, 220, 255), "Child"
            else:
                color, name = (235, 235, 235), "Pedestrian"
            cv2.rectangle(out, (px1, py1), (px2, py2), color, max(1, thick - 1))
            _draw_label(out, f"{name} #{tid}" if tid != "" else name, px1, py1, color, k)

    # 5. Text HUD (the web dashboard shows these numbers itself, so it can switch this off)
    if show_hud:
        _draw_hud(out, category_counts, fps, total_plates, counter, pedestrians=pedestrians)
    return out


def _draw_counting_line(frame: np.ndarray, counter: "TrafficCounter", k: float) -> None:
    (ax, ay), (bx, by) = counter.line_coords
    flash = counter.was_crossing_recent()
    color = GREEN if flash else SKY
    glow = frame.copy()
    cv2.line(glow, (ax, ay), (bx, by), color, max(6, int(14 * k)), cv2.LINE_AA)
    cv2.addWeighted(glow, 0.35, frame, 0.65, 0, dst=frame)
    cv2.line(frame, (ax, ay), (bx, by), color, max(2, int(3 * k)), cv2.LINE_AA)
    total = counter.get_counts().get("total", 0)
    text = f"COUNTING LINE  |  {total} counted"
    tx = min(ax, bx) + int(16 * k)
    ty = min(ay, by) - int(10 * k)
    _draw_label(frame, text, tx, ty + int(6 * k), color, k)


def _draw_plate_chip(frame: np.ndarray, text: str, x: int, y: int, k: float, above: bool = True) -> None:
    """White HSRP-style plate with black text, placed above (or at) the given point."""
    font = cv2.FONT_HERSHEY_DUPLEX
    scale = 0.6 * k
    thickness = max(1, int(round(1.4 * k)))
    (tw, th), base = cv2.getTextSize(text, font, scale, thickness)
    pad = int(6 * k)
    w, h = tw + 2 * pad, th + base + 2 * pad
    x = max(0, min(x, frame.shape[1] - w - 1))
    top = y - h - int(4 * k) if above else y
    top = max(0, min(top, frame.shape[0] - h - 1))
    cv2.rectangle(frame, (x, top), (x + w, top + h), (255, 255, 255), -1)
    cv2.rectangle(frame, (x, top), (x + w, top + h), (20, 20, 20), max(1, int(k)))
    cv2.putText(frame, text, (x + pad, top + pad + th), font, scale, (15, 15, 15), thickness, cv2.LINE_AA)


def _draw_label(
    frame: np.ndarray, text: str, x: int, y: int, color: tuple, k: float = 1.0
) -> None:
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.5 * k
    thickness = max(1, int(round(k)))
    (tw, th), baseline = cv2.getTextSize(text, font, scale, thickness)
    ty = max(y - int(6 * k), th + 4)
    _draw_text_bg(frame, text, x, ty, tw, th, baseline, font, scale, thickness, color, k)


def _draw_label_below(
    frame: np.ndarray, text: str, x: int, y: int, color: tuple, k: float = 1.0
) -> None:
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.5 * k
    thickness = max(1, int(round(k)))
    (tw, th), baseline = cv2.getTextSize(text, font, scale, thickness)
    ty = min(y + th + int(10 * k), frame.shape[0] - baseline - 2)
    _draw_text_bg(frame, text, x, ty, tw, th, baseline, font, scale, thickness, color, k)


def _draw_text_bg(
    frame, text, x, ty, tw, th, baseline, font, scale, thickness, color, k: float = 1.0
) -> None:
    """Filled label in the object's colour with white text (readable on any background)."""
    pad = int(4 * k)
    x = max(0, min(x, frame.shape[1] - tw - 2 * pad - 1))
    cv2.rectangle(frame, (x, ty - th - pad), (x + tw + 2 * pad, ty + baseline), color, -1)
    b, g, r = color[:3]
    ink = (20, 20, 20) if (0.114 * b + 0.587 * g + 0.299 * r) > 170 else (255, 255, 255)
    cv2.putText(frame, text, (x + pad, ty), font, scale, ink, thickness, cv2.LINE_AA)


def _draw_hud(
    frame: np.ndarray,
    counts: Dict[str, int],
    fps: float,
    total_plates: int,
    counter: Optional["TrafficCounter"] = None,
    pedestrians: Optional[Dict] = None,
) -> None:
    ped_str = ""
    if pedestrians and isinstance(pedestrians, dict):
        p_tot = pedestrians.get("total", 0)
        p_m = pedestrians.get("males", 0)
        p_f = pedestrians.get("females", 0)
        p_c = pedestrians.get("children", 0)
        ped_str = f"Pedestrians: {p_tot} (M:{p_m} F:{p_f} C:{p_c})"

    if counter:
        # Use cumulative high-precision universal counts
        cum_counts = counter.get_counts()
        lines = [
            f"FPS: {fps:.1f} | TRACKING: ACTIVE",
            f"Total Tracked: {cum_counts.get('total', 0)}",
            f"Cars: {cum_counts.get('Car', 0)} | Bikes: {cum_counts.get('Bike/Motorcycle', 0)} | Buses: {cum_counts.get('Bus', 0)}",
            f"Trucks: {cum_counts.get('Truck', 0)} | Rickshaws: {cum_counts.get('Auto Rickshaw', 0)}",
            f"Bicycles: {cum_counts.get('Bicycle', 0)} | Vans: {cum_counts.get('Van', 0)} | Others: {cum_counts.get('Others', 0)}",
            f"Plates detected (session): {total_plates}",
        ]
        if ped_str:
            lines.append(ped_str)
    else:
        # Fallback to legacy raw frame-by-frame counts
        lines = [
            f"FPS: {fps:.1f} | TRACKING: ACTIVE",
            f"Total Tracked: {counts.get('total', 0)}",
            f"Cars: {counts.get('car', 0)} | Trucks: {counts.get('truck', 0)} | Buses: {counts.get('bus', 0)}",
            f"Auto-rickshaw: {counts.get('auto-rickshaw', 0)} | Motorcycle: {counts.get('motorcycle', 0)}",
            f"Scooter: {counts.get('scooter', 0)} | Bicycle: {counts.get('bicycle', 0)}",
            f"Plates detected (session): {total_plates}",
        ]
        if ped_str:
            lines.append(ped_str)

    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.55
    thickness = 1
    x, y0 = 10, 24
    line_h = 22
    pad = 6
    max_w = 0
    for line in lines:
        (tw, _), _ = cv2.getTextSize(line, font, scale, thickness)
        max_w = max(max_w, tw)

    box_h = line_h * len(lines) + pad * 2
    cv2.rectangle(frame, (x - pad, y0 - 18), (x + max_w + pad * 2, y0 - 18 + box_h), (0, 0, 0), -1)

    for i, line in enumerate(lines):
        y = y0 + i * line_h
        cv2.putText(frame, line, (x, y), font, scale, (0, 255, 0), thickness, cv2.LINE_AA)


def count_by_category(vehicles: List[TrackedVehicle]) -> Dict[str, int]:
    counts = {c: 0 for c in config.ALL_VEHICLE_CLASSES}
    for v in vehicles:
        if v.vehicle_class in counts:
            counts[v.vehicle_class] += 1
    counts["total"] = len(vehicles)
    return counts