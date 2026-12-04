"""
TrafficCounter — 2D Vector Cross-Product Geometry Counting Line.
Counts a track once when its bottom-centre point crosses the line. A crossing only counts
when the track is old enough (MIN_TRACK_AGE), was seen on the approach side first
(COUNT_MIN_PRE_FRAMES), its box is not clipped by the frame border, and the direction is
allowed (COUNT_DIRECTIONS).
"""

from __future__ import annotations

import collections
import time
from typing import Dict, List, Optional, Sequence, Set, Tuple
import numpy as np

import config
from schemas import TrackedVehicle


class TrafficCounter:
    def __init__(
        self,
        line_pct: Tuple[float, float, float, float] = config.COUNTING_LINE_PCT,
        class_mapping: Dict[str, str] = config.USER_CLASS_MAPPING,
        min_track_age: int = config.MIN_TRACK_AGE,
        min_pre_frames: int = getattr(config, "COUNT_MIN_PRE_FRAMES", 2),
        edge_margin: float = getattr(config, "COUNT_EDGE_MARGIN", 0.01),
        count_directions: Sequence[str] = getattr(config, "COUNT_DIRECTIONS", ("INBOUND", "OUTBOUND")),
    ):
        self.line_pct = line_pct
        self.class_mapping = class_mapping
        self.min_track_age = min_track_age
        self.min_pre_frames = min_pre_frames
        self.edge_margin = edge_margin
        self.count_directions = tuple(count_directions)
        self.history_len = 10
        self.track_age: Dict[int, int] = {}
        self.frame_idx = 0
        self.counted_frame: Dict[int, int] = {}

        self.track_history: Dict[int, List[Tuple[int, int]]] = {}
        self.track_classes: Dict[int, List[str]] = {}
        self.counted_ids: Set[int] = set()
        self.track_assigned_class: Dict[int, str] = {}
        self.track_directions: Dict[int, str] = {}

        self.target_classes = sorted(list(set(class_mapping.values())))
        if "Others" not in self.target_classes:
            self.target_classes.append("Others")
        self.counts: Dict[str, int] = {cls: 0 for cls in self.target_classes}
        self.counts["total"] = 0

        self.frame_width: Optional[int] = None
        self.frame_height: Optional[int] = None
        self.A: Optional[np.ndarray] = None
        self.B: Optional[np.ndarray] = None
        self.line_coords: Optional[Tuple[Tuple[int, int], Tuple[int, int]]] = None
        self.last_crossing_time: float = 0.0
        # Ordered log of line crossings, used by the dashboard's live event feed.
        self.events: List[Dict[str, object]] = []

    def _resolve_line_coords(self, width: int, height: int) -> None:
        self.frame_width = width
        self.frame_height = height
        x1_pct, y1_pct, x2_pct, y2_pct = self.line_pct
        self.A = np.array([int(x1_pct * width), int(y1_pct * height)], dtype=np.float32)
        self.B = np.array([int(x2_pct * width), int(y2_pct * height)], dtype=np.float32)
        self.line_coords = ((int(self.A[0]), int(self.A[1])), (int(self.B[0]), int(self.B[1])))

    @staticmethod
    def _ccw(A: Sequence[float] | np.ndarray, B: Sequence[float] | np.ndarray, C: Sequence[float] | np.ndarray) -> float:
        """2D Cross-Product Vector Orientation."""
        return float((C[1] - A[1]) * (B[0] - A[0]) - (B[1] - A[1]) * (C[0] - A[0]))

    @classmethod
    def check_intersection(
        cls,
        A: Sequence[float] | np.ndarray,
        B: Sequence[float] | np.ndarray,
        C: Sequence[float] | np.ndarray,
        D: Sequence[float] | np.ndarray,
    ) -> bool:
        """Returns True if line segment AB intersects line segment CD."""
        ptA = np.asarray(A, dtype=np.float32)
        ptB = np.asarray(B, dtype=np.float32)
        ptC = np.asarray(C, dtype=np.float32)
        ptD = np.asarray(D, dtype=np.float32)
        ccw_A_B_C = cls._ccw(ptA, ptB, ptC)
        ccw_A_B_D = cls._ccw(ptA, ptB, ptD)
        ccw_C_D_A = cls._ccw(ptC, ptD, ptA)
        ccw_C_D_B = cls._ccw(ptC, ptD, ptB)
        straddle_line = (np.sign(ccw_A_B_C) != np.sign(ccw_A_B_D)) and (ccw_A_B_C != 0)
        straddle_trajectory = (np.sign(ccw_C_D_A) != np.sign(ccw_C_D_B))
        return bool(straddle_line and straddle_trajectory)

    def get_voted_class(self, track_id: int) -> str:
        raw_classes = self.track_classes.get(track_id)
        if not raw_classes:
            return "Others"
        counter = collections.Counter(raw_classes)
        most_common_raw, _ = counter.most_common(1)[0]
        return self.class_mapping.get(most_common_raw, "Others")

    def _is_clipped(self, bbox: Tuple[int, int, int, int]) -> bool:
        """True when the box touches the bottom frame border.

        A bottom-clipped box no longer shows the vehicle's real bottom edge: when a vehicle
        leaves through the bottom of the frame its box shrinks upward, so the bottom-centre
        point jumps back across the line and is counted a second time. Left/right clipping
        does not move the bottom edge, so vehicles leaving sideways are still counted.
        """
        if self.frame_height is None:
            return False
        return bbox[3] >= self.frame_height - self.edge_margin * self.frame_height

    def update(self, vehicles: List[TrackedVehicle], frame_shape: Tuple[int, ...]) -> None:
        self.frame_idx += 1
        if not vehicles:
            return

        height, width = frame_shape[:2]
        if self.frame_width != width or self.frame_height != height:
            self._resolve_line_coords(width, height)

        for v in vehicles:
            track_id = v.track_id

            if track_id not in self.track_classes:
                self.track_classes[track_id] = []
            self.track_classes[track_id].append(v.vehicle_class)
            self.track_age[track_id] = self.track_age.get(track_id, 0) + 1

            if track_id in self.counted_ids:
                self._correct_class(track_id)
                continue

            # Clipped boxes do not carry a trustworthy bottom edge: skip them for geometry.
            if self._is_clipped(v.bbox):
                continue

            x1, y1, x2, y2 = v.bbox
            bottom_center = ((x1 + x2) // 2, y2)
            hist = self.track_history.setdefault(track_id, [])
            hist.append(bottom_center)
            if len(hist) > self.history_len:
                hist.pop(0)

            if len(hist) < 2 or self.track_age[track_id] < self.min_track_age:
                continue

            P_prev = np.array(hist[-2], dtype=np.float32)
            P_curr = np.array(hist[-1], dtype=np.float32)
            side_prev = self._ccw(self.A, self.B, P_prev)
            side_curr = self._ccw(self.A, self.B, P_curr)
            straddle_line = (np.sign(side_prev) != np.sign(side_curr)) and side_prev != 0
            straddle_trajectory = np.sign(self._ccw(P_prev, P_curr, self.A)) != np.sign(
                self._ccw(P_prev, P_curr, self.B)
            )
            if not (straddle_line and straddle_trajectory):
                continue

            # The vehicle must have been seen on the approach side for a few frames.
            # A track that is born next to the line (ID switch, camera pan) cannot count.
            pre = [p for p in hist[:-1] if np.sign(self._ccw(self.A, self.B, p)) == np.sign(side_prev)]
            if len(pre) < self.min_pre_frames:
                continue

            direction = "INBOUND" if side_curr > 0 else "OUTBOUND"
            if direction not in self.count_directions:
                continue

            new_voted_class = self.get_voted_class(track_id)
            self.counted_ids.add(track_id)
            self.counted_frame[track_id] = self.frame_idx
            self.track_assigned_class[track_id] = new_voted_class
            self.track_directions[track_id] = direction
            self.counts[new_voted_class] = self.counts.get(new_voted_class, 0) + 1
            self.counts["total"] += 1
            self.last_crossing_time = time.time()
            self.events.append({
                "track_id": track_id,
                "direction": direction,
                "frame": self.frame_idx,
                "wall_time": self.last_crossing_time,
            })
            print(f"[TrafficCounter] Track {track_id} crossed ({direction})! Class={new_voted_class}. Total={self.counts['total']}")

    def _correct_class(self, track_id: int) -> None:
        """Keep counts in line with the track's majority-vote class after it was counted."""
        new_voted_class = self.get_voted_class(track_id)
        old_voted_class = self.track_assigned_class.get(track_id)
        if old_voted_class and old_voted_class != new_voted_class:
            self.counts[old_voted_class] = max(0, self.counts.get(old_voted_class, 0) - 1)
            self.counts[new_voted_class] = self.counts.get(new_voted_class, 0) + 1
            self.track_assigned_class[track_id] = new_voted_class
            print(f"[TrafficCounter] Track {track_id} class corrected: {old_voted_class} -> {new_voted_class}. Total={self.counts['total']}")

    def merge_plate_duplicates(self, plates: Dict[int, str], max_gap_frames: int = 300,
                               min_plate_len: int = 8) -> List[Tuple[int, int]]:
        """Undo double counts caused by tracker ID switches, using the plate as identity.

        Two counted tracks of the same class that carry the same plate within
        `max_gap_frames` are one vehicle; the later count is removed. On L3 this removed
        the second count of the i20 (KA09MF8899) and of the BYD (KA51AH9792).
        Returns [(kept_track, removed_track), ...].
        """
        merged: List[Tuple[int, int]] = []
        first_seen: Dict[Tuple[str, str], int] = {}
        for tid in sorted(self.counted_ids, key=lambda t: self.counted_frame.get(t, 0)):
            plate = plates.get(tid)
            if not plate or len(plate) < min_plate_len:
                continue
            key = (plate, self.track_assigned_class.get(tid, ""))
            keep = first_seen.get(key)
            if keep is None or self.counted_frame.get(tid, 0) - self.counted_frame.get(keep, 0) > max_gap_frames:
                first_seen[key] = tid
                continue
            cls = self.track_assigned_class[tid]
            self.counted_ids.discard(tid)
            self.counts[cls] = max(0, self.counts.get(cls, 0) - 1)
            self.counts["total"] = max(0, self.counts["total"] - 1)
            merged.append((keep, tid))
        return merged

    def recent_events(self, limit: int = 25) -> List[Dict[str, object]]:
        """Newest-first crossings that are still counted (merged duplicates are dropped)."""
        out: List[Dict[str, object]] = []
        for ev in reversed(self.events):
            tid = ev["track_id"]
            if tid not in self.counted_ids:
                continue
            out.append({**ev, "vehicle_class": self.track_assigned_class.get(tid, "Others")})
            if len(out) >= limit:
                break
        return out

    def was_crossing_recent(self) -> bool:
        return (time.time() - self.last_crossing_time) < 0.4

    def get_counts(self) -> Dict[str, int]:
        return dict(self.counts)

    def reset(self) -> None:
        self.track_history.clear()
        self.track_classes.clear()
        self.counted_ids.clear()
        self.track_assigned_class.clear()
        self.track_directions.clear()
        self.track_age.clear()
        self.counted_frame.clear()
        self.events.clear()
        self.frame_idx = 0
        self.counts = {cls: 0 for cls in self.target_classes}
        self.counts["total"] = 0