"""Unit tests for TrafficCounter class (line intersection and class voting)."""

from __future__ import annotations

import unittest
from traffic_counter import TrafficCounter
from schemas import TrackedVehicle


class TestTrafficCounter(unittest.TestCase):
    def setUp(self):
        # Initialize a basic counter with horizontal line at 50% of 100px height
        self.counter = TrafficCounter(
            line_pct=(0.0, 0.5, 1.0, 0.5),
            class_mapping={
                "car": "Car",
                "motorcycle": "Bike/Motorcycle",
                "scooter": "Bike/Motorcycle",
                "bus": "Bus",
            },
            min_track_age=2,
            min_pre_frames=1,
        )
        # Manually set frame shape as 100x100 so the line resolves to (0, 50) -> (100, 50)
        self.counter._resolve_line_coords(100, 100)

    def test_line_intersection_positive(self):
        """Verify that a path crossing the line from above to below returns True."""
        A = (0, 50)    # Line start
        B = (100, 50)  # Line end
        C = (50, 40)   # Vehicle prev bottom-center (above line)
        D = (50, 60)   # Vehicle curr bottom-center (below line)
        
        self.assertTrue(TrafficCounter.check_intersection(A, B, C, D))

    def test_line_intersection_negative(self):
        """Verify that a path that doesn't reach the line returns False."""
        A = (0, 50)
        B = (100, 50)
        C = (50, 10)
        D = (50, 45)
        
        self.assertFalse(TrafficCounter.check_intersection(A, B, C, D))

    def test_line_intersection_parallel(self):
        """Verify that moving parallel to the line returns False."""
        A = (0, 50)
        B = (100, 50)
        C = (10, 40)
        D = (90, 40)
        
        self.assertFalse(TrafficCounter.check_intersection(A, B, C, D))

    def test_class_voting(self):
        """Verify class smoothing majority vote filters out noisy single-frame predictions."""
        # Setup class history: 1 'bus', 3 'car'
        self.counter.track_classes[42] = ["car", "bus", "car", "car"]
        voted = self.counter.get_voted_class(42)
        
        self.assertEqual(voted, "Car")

    def test_track_age_filter_and_double_counting(self):
        """Verify vehicles must reach min track age before crossing is checked, and are counted exactly once."""
        # 1. Update with age 1 (below min_track_age=2)
        v1 = TrackedVehicle(track_id=1, bbox=(40, 20, 60, 40), confidence=0.9, vehicle_class="car")
        self.counter.update([v1], (100, 100))
        
        # Move vehicle so it crosses line (y2 goes from 40 to 60)
        # v2 still has age 2 (since it's the second update for track_id=1)
        v2 = TrackedVehicle(track_id=1, bbox=(40, 40, 60, 60), confidence=0.9, vehicle_class="car")
        self.counter.update([v2], (100, 100))
        
        # Verify vehicle was counted
        counts = self.counter.get_counts()
        self.assertEqual(counts["Car"], 1)
        self.assertEqual(counts["total"], 1)

        # 2. Try to cross the line again (should not double count)
        v3 = TrackedVehicle(track_id=1, bbox=(40, 30, 60, 45), confidence=0.9, vehicle_class="car")
        self.counter.update([v3], (100, 100))
        v4 = TrackedVehicle(track_id=1, bbox=(40, 45, 60, 65), confidence=0.9, vehicle_class="car")
        self.counter.update([v4], (100, 100))

        counts = self.counter.get_counts()
        self.assertEqual(counts["Car"], 1)  # Stays at 1!
        self.assertEqual(counts["total"], 1)

    def test_active_class_voting_correction(self):
        """Verify that when a track's voted class updates, counts are corrected in real-time."""
        # 1. Update vehicle with 'car' raw prediction to trigger initial count (crosses line at y=50)
        v1 = TrackedVehicle(track_id=2, bbox=(10, 40, 30, 40), confidence=0.8, vehicle_class="car")
        self.counter.update([v1], (100, 100))
        v2 = TrackedVehicle(track_id=2, bbox=(12, 40, 32, 60), confidence=0.8, vehicle_class="car")
        self.counter.update([v2], (100, 100))
        
        counts = self.counter.get_counts()
        self.assertEqual(counts["Car"], 1)
        self.assertEqual(counts["total"], 1)

        # 2. Update with multiple 'bus' predictions to swing the majority vote
        # Now track_classes contains: ['car', 'car', 'bus', 'bus', 'bus'] (majority 'bus')
        for _ in range(3):
            v_bus = TrackedVehicle(track_id=2, bbox=(15, 40, 35, 65), confidence=0.8, vehicle_class="bus")
            self.counter.update([v_bus], (100, 100))

        counts = self.counter.get_counts()
        self.assertEqual(counts["Car"], 0)   # Decremented to 0!
        self.assertEqual(counts["Bus"], 1)   # Incremented to 1!
        self.assertEqual(counts["total"], 1)  # Total remains 1!


class TestCountingGuards(unittest.TestCase):
    """Guards added after the L3 review: phantom tracks, clipped boxes, direction filter."""

    MAP = {"car": "Car", "motorcycle": "Bike/Motorcycle"}

    def _counter(self, **kw):
        c = TrafficCounter(line_pct=(0.0, 0.5, 1.0, 0.5), class_mapping=self.MAP, **kw)
        c._resolve_line_coords(100, 100)
        return c

    @staticmethod
    def _drive(c, tid, ys, x=(40, 60), cls="car"):
        for y in ys:
            c.update([TrackedVehicle(track_id=tid, bbox=(x[0], y - 10, x[1], y), confidence=0.9, vehicle_class=cls)], (100, 100))

    def test_young_track_is_not_counted(self):
        c = self._counter(min_track_age=5, min_pre_frames=1)
        self._drive(c, 1, [45, 55])  # crosses on its 2nd frame
        self.assertEqual(c.get_counts()["total"], 0)

    def test_old_track_is_counted_once(self):
        c = self._counter(min_track_age=5, min_pre_frames=3)
        self._drive(c, 1, [30, 34, 38, 42, 46, 54, 58, 62])
        self.assertEqual(c.get_counts()["total"], 1)
        self.assertEqual(c.get_counts()["Car"], 1)

    def test_track_born_at_line_is_not_counted(self):
        # ID switch / camera pan: a new ID appears just above the line and crosses at once.
        c = self._counter(min_track_age=1, min_pre_frames=3)
        self._drive(c, 7, [48, 52])
        self.assertEqual(c.get_counts()["total"], 0)

    def test_clipped_box_moving_up_is_not_counted(self):
        # Vehicle leaving through the bottom border: y2 stuck at the edge, box shrinks.
        c = self._counter(min_track_age=1, min_pre_frames=1)
        self._drive(c, 3, [100, 100, 100])
        c.update([TrackedVehicle(track_id=3, bbox=(40, 30, 60, 45), confidence=0.9, vehicle_class="car")], (100, 100))
        self.assertEqual(c.get_counts()["total"], 0)

    def test_vehicle_leaving_sideways_is_counted(self):
        c = self._counter(min_track_age=1, min_pre_frames=1)
        for y in (30, 40, 55):
            c.update([TrackedVehicle(track_id=8, bbox=(0, y - 10, 20, y), confidence=0.9, vehicle_class="car")], (100, 100))
        self.assertEqual(c.get_counts()["total"], 1)

    def test_plate_duplicates_are_merged(self):
        c = self._counter(min_track_age=1, min_pre_frames=1)
        self._drive(c, 10, [30, 40, 55])          # car counted
        self._drive(c, 11, [30, 40, 55])          # same car after an ID switch
        self._drive(c, 12, [30, 40, 55])          # a different car
        merged = c.merge_plate_duplicates({10: "KA09MF8899", 11: "KA09MF8899", 12: "KA05NF9274"})
        self.assertEqual(merged, [(10, 11)])
        self.assertEqual(c.get_counts()["total"], 2)
        self.assertEqual(c.get_counts()["Car"], 2)

    def test_same_plate_different_class_is_not_merged(self):
        # the plate-association bug could stamp a scooter's plate on an auto: keep both
        c = self._counter(min_track_age=1, min_pre_frames=1)
        self._drive(c, 20, [30, 40, 55], cls="motorcycle")
        self._drive(c, 21, [30, 40, 55], cls="car")
        self.assertEqual(c.merge_plate_duplicates({20: "KA01KE6242", 21: "KA01KE6242"}), [])
        self.assertEqual(c.get_counts()["total"], 2)

    def test_direction_filter(self):
        c = self._counter(min_track_age=1, min_pre_frames=1, count_directions=("INBOUND",))
        self._drive(c, 4, [70, 66, 62, 45])  # moving up = OUTBOUND
        self.assertEqual(c.get_counts()["total"], 0)
        self._drive(c, 5, [30, 34, 55])      # moving down = INBOUND
        self.assertEqual(c.get_counts()["total"], 1)


if __name__ == "__main__":
    unittest.main()
