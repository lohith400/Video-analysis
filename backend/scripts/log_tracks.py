"""Run main.py unchanged and log every frame's vehicle tracks, plates and pedestrians.

Output is JSON lines, one per frame, which scripts/replay_counting.py can score against a
ground-truth file in eval/. Nothing in the pipeline changes: the logger wraps the tracker,
the plate engine and the pedestrian detector from the outside.

Usage (from backend/, same arguments as main.py):
    python scripts/log_tracks.py --source /path/L3.mp4 --headless --log runs_log/L3_frames.jsonl
    python scripts/replay_counting.py --log runs_log/L3_frames.jsonl --gt eval/L3_ground_truth.json
"""
from __future__ import annotations

import argparse
import json
import os
import runpy
import sys
import time

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND)
os.chdir(BACKEND)

import cv2  # noqa: E402

import ocr_engine  # noqa: E402
import pedestrian_detector  # noqa: E402
import tracker  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(add_help=False)
    ap.add_argument("--log", default="runs_log/frames.jsonl")
    args, rest = ap.parse_known_args()
    os.makedirs(os.path.dirname(args.log) or ".", exist_ok=True)
    out = open(args.log, "w")
    state = {"n": 0, "t0": time.time(), "rec": {}}

    orig_read = cv2.VideoCapture.read

    def read(self, *a, **k):
        r = orig_read(self, *a, **k)
        state["n"] += 1
        if state["n"] % 100 == 0:
            print(f"[log_tracks] frame {state['n']}  {time.time() - state['t0']:.0f}s", flush=True)
        return r

    cv2.VideoCapture.read = read

    orig_track = tracker.VehicleTracker.track

    def track(self, frame):
        vs = orig_track(self, frame)
        state["rec"] = {"f": state["n"], "v": [
            [int(v.track_id), str(v.vehicle_class), [int(x) for x in v.bbox], round(float(v.confidence or 0), 3)]
            for v in vs]}
        return vs

    tracker.VehicleTracker.track = track

    orig_plates = ocr_engine.OCREngine.detect_plates_sync

    def detect_plates_sync(self, frame, vehicles):
        r = orig_plates(self, frame, vehicles)
        state["rec"]["plates"] = {str(k): v for k, v in self.get_all_plates().items()}
        return r

    ocr_engine.OCREngine.detect_plates_sync = detect_plates_sync

    orig_peds = pedestrian_detector.PedestrianDetector.detect_and_track

    def detect_and_track(self, frame, vehicle_boxes, vehicle_classes=None):
        ps = orig_peds(self, frame, vehicle_boxes, vehicle_classes)
        state["rec"]["p"] = [[int(p.track_id), [int(x) for x in p.bbox]] for p in ps]
        out.write(json.dumps(state["rec"]) + "\n")
        out.flush()
        state["rec"] = {}
        return ps

    pedestrian_detector.PedestrianDetector.detect_and_track = detect_and_track

    sys.argv = ["main.py"] + rest
    try:
        runpy.run_path(os.path.join(BACKEND, "main.py"), run_name="__main__")
    finally:
        out.close()


if __name__ == "__main__":
    main()
