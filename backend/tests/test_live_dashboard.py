"""Live dashboard data: crossing events, evidence crops, frame overlays, server state."""

import ast
from pathlib import Path

import numpy as np

from annotator import draw_annotations
from evidence import EvidenceStore, crop_box, union_box
from schemas import TrackedVehicle
from traffic_counter import TrafficCounter

BACKEND = Path(__file__).resolve().parents[1]


def _vehicle(tid, y2, cls="car"):
    return TrackedVehicle(track_id=tid, vehicle_class=cls, confidence=0.9, bbox=(100, y2 - 80, 200, y2))


def _drive_across(counter, tid=1, cls="car"):
    for y in range(400, 900, 40):  # line sits at 65% of a 1000-px frame
        counter.update([_vehicle(tid, y, cls)], (1000, 1600, 3))


def test_crossing_is_logged_as_event():
    c = TrafficCounter(line_pct=(0.0, 0.65, 1.0, 0.65), min_track_age=1, min_pre_frames=1)
    _drive_across(c)
    events = c.recent_events()
    assert len(events) == 1
    assert events[0]["track_id"] == 1
    assert events[0]["direction"] in ("INBOUND", "OUTBOUND")
    assert events[0]["vehicle_class"] == c.track_assigned_class[1]


def test_merged_duplicate_disappears_from_events():
    c = TrafficCounter(line_pct=(0.0, 0.65, 1.0, 0.65), min_track_age=1, min_pre_frames=1)
    _drive_across(c, tid=1)
    _drive_across(c, tid=2)
    assert len(c.recent_events()) == 2
    c.merge_plate_duplicates({1: "KA05NF9274", 2: "KA05NF9274"})
    assert [e["track_id"] for e in c.recent_events()] == [1]


def test_reset_clears_events():
    c = TrafficCounter(line_pct=(0.0, 0.65, 1.0, 0.65), min_track_age=1, min_pre_frames=1)
    _drive_across(c)
    c.reset()
    assert c.recent_events() == []


def test_evidence_store_versions_and_tags():
    store = EvidenceStore()
    frame = np.full((200, 300, 3), 127, np.uint8)
    assert store.url("plate-1") is None
    assert store.put("plate-1", crop_box(frame, (10, 10, 60, 30), target_h=72), tag="KA01AB1234")
    assert store.has("plate-1", tag="KA01AB1234")
    assert not store.has("plate-1", tag="KA01AB1235")
    assert store.url("plate-1").endswith("?v=1")
    store.put("plate-1", crop_box(frame, (10, 10, 60, 30)), tag="KA01AB1235")
    assert store.url("plate-1").endswith("?v=2")
    assert store.get("plate-1")[:2] == b"\xff\xd8"  # JPEG
    store.clear()
    assert store.get("plate-1") is None


def test_crop_box_clamps_and_rejects_tiny_boxes():
    frame = np.zeros((100, 100, 3), np.uint8)
    assert crop_box(frame, (90, 90, 140, 140)) is not None  # partly outside: clamped
    assert crop_box(frame, (5, 5, 6, 6)) is None
    assert crop_box(frame, (0, 0, 50, 20), target_h=72).shape[0] == 72
    assert union_box((0, 5, 10, 20), (3, 0, 15, 12)) == (0, 0, 15, 20)


def test_overlay_draws_line_plate_and_helmet_tag():
    frame = np.zeros((720, 1280, 3), np.uint8)
    c = TrafficCounter(line_pct=(0.0, 0.65, 1.0, 0.65))
    c.update([_vehicle(7, 300, "motorcycle")], frame.shape)
    out = draw_annotations(
        frame,
        [_vehicle(7, 300, "motorcycle")],
        {7: "KA01KE6242"},
        {},
        10.0,
        1,
        counter=c,
        plate_boxes={7: (120, 260, 180, 280)},
        violations=[{"track_id": 7, "role": "Rider", "person_bbox": (110, 200, 150, 240)}],
        helmet_statuses={7: {"rider_helmet": "no_helmet", "has_violation": True}},
        show_hud=False,
    )
    line_y = int(0.65 * 720)
    assert out[line_y, 640].any(), "counting line is drawn"
    assert out[0:60, 0:300].sum() == 0, "HUD is off"
    red = (out[..., 2] > 200) & (out[..., 1] < 120) & (out[..., 0] < 120)
    assert red.any(), "violation drawn in red"


def test_analysis_thread_publishes_live_state():
    """Regression: these were assigned without `global`, so the dashboard only got them at the end."""
    tree = ast.parse((BACKEND / "server.py").read_text(encoding="utf-8"))
    fn = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == "_run_analysis")
    declared = {name for n in ast.walk(fn) if isinstance(n, ast.Global) for name in n.names}
    for name in ("_latest_plates", "_latest_violations", "_latest_two_wheeler_statuses", "_latest_pedestrians"):
        assert name in declared, name


def test_payload_json_handles_numpy_values():
    import json

    from evidence import json_default

    payload = {"active_violation_ids": [np.int64(5)], "box": np.array([1, 2]), "conf": np.float32(0.5)}
    assert json.loads(json.dumps(payload, default=json_default)) == {"active_violation_ids": [5], "box": [1, 2], "conf": 0.5}


# ── Helmet vote verification ──────────────────────────────────────────────

def _checker():
    from helmet_checker import HelmetChecker

    hc = HelmetChecker.__new__(HelmetChecker)  # skip model loading
    import threading

    hc._lock = threading.Lock()
    hc.all_two_wheeler_statuses, hc.active_violations, hc.all_time_violations = {}, {}, {}
    hc.violation_history, hc.attempts, hc.pending_futures, hc.votes = set(), {}, {}, {}
    return hc


def _res(tid, rider, pillion="none", conf=0.9):
    return {"track_id": tid, "rider_status": rider, "pillion_status": pillion, "rider_conf": conf,
            "pillion_conf": conf, "plate": "UNKNOWN", "timestamp": "t", "head_boxes": [(0, 0, 5, 5), (6, 0, 9, 5)]}


def test_single_no_helmet_frame_is_not_a_violation():
    hc = _checker()
    for r in ["helmet", "no_helmet", "helmet", "helmet"]:
        hc._record_vote(_res(1, r))
    st = hc.all_two_wheeler_statuses[1]
    assert st["rider_helmet"] == "helmet" and not st["has_violation"]
    assert st["verification"]["state"] == "verified"
    assert hc.get_all_violations() == []


def test_consistent_no_helmet_becomes_violation_with_votes():
    hc = _checker()
    for r in ["no_helmet", "no_helmet", "helmet", "no_helmet"]:
        hc._record_vote(_res(2, r))
    v = hc.get_all_violations()
    assert len(v) == 1 and v[0]["role"] == "Rider" and v[0]["votes"] == {"helmet": 1, "no_helmet": 3}


def test_too_few_checks_stay_unverified_and_low_conf_does_not_vote():
    hc = _checker()
    hc._record_vote(_res(3, "no_helmet"))
    hc._record_vote(_res(3, "no_helmet", conf=0.1))
    st = hc.all_two_wheeler_statuses[3]
    assert st["rider_helmet"] == "unknown" and st["verification"]["state"] == "checking"


def test_pillion_needs_repeated_presence():
    hc = _checker()
    hc._record_vote(_res(4, "helmet", "no_helmet"))
    for _ in range(9):
        hc._record_vote(_res(4, "helmet"))
    assert hc.all_two_wheeler_statuses[4]["pillion_helmet"] == "none"  # seen once in 10 checks


def test_split_vote_stays_unverified():
    hc = _checker()
    for r in ["helmet", "no_helmet"] * 3:
        hc._record_vote(_res(6, r))
    st = hc.all_two_wheeler_statuses[6]
    assert st["rider_helmet"] == "unknown" and not st["has_violation"]
