"""In-memory evidence crops (plate close-ups, helmet-violation snapshots) for the dashboard.

Crops are small JPEGs kept per key for the current session and served by
``GET /evidence/{key}.jpg``. Nothing is written to disk.
"""

from __future__ import annotations

import threading
from typing import Dict, Optional, Sequence, Tuple

import cv2
import numpy as np


def crop_box(
    frame: np.ndarray,
    bbox: Sequence[int],
    pad: float = 0.12,
    target_h: Optional[int] = None,
    max_w: int = 360,
) -> Optional[np.ndarray]:
    """Padded crop of ``bbox`` from ``frame``, optionally resized to ``target_h`` pixels high."""
    h, w = frame.shape[:2]
    x1, y1, x2, y2 = (int(v) for v in bbox[:4])
    bw, bh = x2 - x1, y2 - y1
    if bw <= 2 or bh <= 2:
        return None
    px, py = int(bw * pad), int(bh * pad)
    x1, y1 = max(0, x1 - px), max(0, y1 - py)
    x2, y2 = min(w, x2 + px), min(h, y2 + py)
    if x2 - x1 <= 2 or y2 - y1 <= 2:
        return None
    crop = frame[y1:y2, x1:x2]
    ch, cw = crop.shape[:2]
    scale = 1.0
    if target_h:
        scale = target_h / ch
    if cw * scale > max_w:
        scale = max_w / cw
    if abs(scale - 1.0) > 0.01:
        interp = cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA
        crop = cv2.resize(crop, (max(1, int(cw * scale)), max(1, int(ch * scale))), interpolation=interp)
    return crop


def union_box(a: Sequence[int], b: Sequence[int]) -> Tuple[int, int, int, int]:
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))


class EvidenceStore:
    """Thread-safe key -> JPEG bytes map with a version counter per key."""

    def __init__(self, max_items: int = 400, quality: int = 85) -> None:
        self._lock = threading.Lock()
        self._jpeg: Dict[str, bytes] = {}
        self._tag: Dict[str, str] = {}
        self._version: Dict[str, int] = {}
        self.max_items = max_items
        self.quality = quality

    def put(self, key: str, image: Optional[np.ndarray], tag: str = "") -> bool:
        if image is None or image.size == 0:
            return False
        ok, buf = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), self.quality])
        if not ok:
            return False
        with self._lock:
            if key not in self._jpeg and len(self._jpeg) >= self.max_items:
                return False
            self._jpeg[key] = buf.tobytes()
            self._tag[key] = tag
            self._version[key] = self._version.get(key, 0) + 1
        return True

    def has(self, key: str, tag: Optional[str] = None) -> bool:
        with self._lock:
            if key not in self._jpeg:
                return False
            return tag is None or self._tag.get(key) == tag

    def get(self, key: str) -> Optional[bytes]:
        with self._lock:
            return self._jpeg.get(key)

    def url(self, key: str) -> Optional[str]:
        with self._lock:
            v = self._version.get(key)
        return f"/evidence/{key}.jpg?v={v}" if v else None

    def clear(self) -> None:
        with self._lock:
            self._jpeg.clear()
            self._tag.clear()
            self._version.clear()


def json_default(obj):
    """Let numpy scalars/arrays (track IDs, boxes) pass through json.dumps."""
    if isinstance(obj, np.generic):
        return obj.item()
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    if isinstance(obj, (set, tuple)):
        return list(obj)
    raise TypeError(f"Object of type {type(obj).__name__} is not JSON serializable")
