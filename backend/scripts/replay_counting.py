"""Replay the counting stage offline on a per-frame track log and score it against ground truth.

The track log is JSON lines, one per frame: {"f": frame_no, "v": [[track_id, raw_class, [x1,y1,x2,y2], conf], ...]}.
Detection and tracking are slow; counting is not. Logging tracks once and replaying them lets
counting changes be measured in seconds instead of re-running the whole pipeline.

Scoring matches each counted track to a ground-truth vehicle of the same class whose crossing
time is within --window seconds (greedy, closest first). Unmatched counts are false positives
(duplicates from ID switches, phantom tracks, wrong class); unmatched ground truth are misses.

Usage (from backend/):
    python scripts/replay_counting.py --log frames.jsonl --gt eval/L3_ground_truth.json
"""
from __future__ import annotations

import argparse
import contextlib
import io
import json
import os
import sys
from typing import Dict, Tuple

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from schemas import TrackedVehicle  # noqa: E402
from traffic_counter import TrafficCounter  # noqa: E402


def replay(log_path: str, width: int, height: int, **counter_kw) -> Tuple[TrafficCounter, Dict[int, int]]:
    """Run the counter over the log. Returns the counter and {track_id: frame it was counted}."""
    counter = TrafficCounter(**counter_kw)
    counted_at: Dict[int, int] = {}
    with open(log_path) as fh, contextlib.redirect_stdout(io.StringIO()):
        for line in fh:
            rec = json.loads(line)
            vehicles = [
                TrackedVehicle(track_id=int(t), bbox=tuple(b), confidence=float(c), vehicle_class=str(cls))
                for t, cls, b, c in rec.get("v", [])
            ]
            counter.update(vehicles, (height, width, 3))
            for tid in counter.counted_ids:
                counted_at.setdefault(tid, rec["f"])
    return counter, counted_at


def match(counter: TrafficCounter, counted_at: Dict[int, int], gt: dict, fps: float, window: float):
    preds = [(tid, counter.track_assigned_class[tid], counted_at[tid] / fps) for tid in counted_at]
    pairs = sorted(
        (abs(t - g["t"]), tid, g["id"])
        for tid, cls, t in preds
        for g in gt["vehicles"]
        if g["class"] == cls and abs(t - g["t"]) <= window
    )
    used_p, used_g, tp = set(), set(), []
    for _, tid, gid in pairs:
        if tid not in used_p and gid not in used_g:
            used_p.add(tid)
            used_g.add(gid)
            tp.append((tid, gid))
    fp = [(tid, cls, round(t, 1)) for tid, cls, t in preds if tid not in used_p]
    fn = [g["id"] for g in gt["vehicles"] if g["id"] not in used_g]
    return tp, fp, fn


def report(counter, counted_at, gt, fps=30.0, window=1.5) -> str:
    counts = counter.get_counts()
    rows = ["class               GT  pred  error"]
    for cls, n in gt["counts"].items():
        p = counts.get(cls, 0)
        rows.append(f"{cls:<18} {n:>3} {p:>5} {p - n:>+6}")
    tp, fp, fn = match(counter, counted_at, gt, fps, window)
    prec = len(tp) / max(1, len(tp) + len(fp))
    rec = len(tp) / max(1, len(tp) + len(fn))
    f1 = 2 * prec * rec / max(1e-9, prec + rec)
    rows.append(f"TP={len(tp)} FP={len(fp)} FN={len(fn)}  precision={prec:.3f} recall={rec:.3f} F1={f1:.3f}")
    rows.append(f"false positives (track, class, t): {fp}")
    rows.append(f"missed ground truth: {fn}")
    return "\n".join(rows)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--log", required=True)
    ap.add_argument("--gt", required=True)
    ap.add_argument("--size", default="3840x2160")
    ap.add_argument("--fps", type=float, default=30.0)
    ap.add_argument("--window", type=float, default=1.5, help="max |t_pred - t_gt| in seconds for a match")
    a = ap.parse_args()
    w, h = map(int, a.size.lower().split("x"))
    gt = json.load(open(a.gt))
    counter, counted_at = replay(a.log, w, h)
    print(report(counter, counted_at, gt, a.fps, a.window))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
