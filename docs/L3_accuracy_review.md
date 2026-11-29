# L3 accuracy review — what goes wrong and why

Test video: `L3.mp4` — 24.2 s, 3840×2160, 30 fps, HEVC, **handheld street-level camera that pans**.
Ground truth: `backend/eval/L3_ground_truth.json` (19 vehicles crossing the counting line:
9 two-wheelers, 7 cars, 3 autos; 2 riders without helmet). It matches the manual count in the
IRIS benchmark PDF (19 GT; 18 TP / 3 FP / 1 FN), which the scoring script reproduces exactly.

Method: ran `main.py` unchanged on CPU with the exact deployed weights, logged every frame's
tracks / plates / pedestrians, reproduced the reported output (21 counted: 9 cars, 8 bikes,
4 autos), then traced every counted vehicle, plate and pedestrian back to the video.

## 1. Which models are actually deployed (from checkpoint metadata)

| File in `models/v2.0/` | What the checkpoint says | Origin |
|---|---|---|
| `vehicle_detector.pt` (57 MB) | YOLOv11s, 14 UVH classes, trained at 640, `.../hackathon_blurred_1st_week/data.yaml`, Oct 2025 | IISc AIM **UVH-26** public model (not self-trained) |
| `license_plate_detector.pt` (6 MB) | YOLOv8n, 1 class, 640 px, 30 epochs, Ultralytics 8.0.112, **June 2023** | widely shared public ANPR tutorial weights (not self-trained) |
| `helmet_detector.pt` (6 MB) | YOLOv8n, `With Helmet / Without Helmet`, **224 px**, 25 epochs, `Helmet-Detection_YOLOv8-3/data.yaml` | Roboflow Universe public dataset |
| `models/yolov8n.pt` | COCO YOLOv8n | Ultralytics |
| `models/v2.1/gender_detector.pt` | not provided for this review | — |

`MODEL_CARD.md` and the benchmark PDF describe a 23.4 MB `plate_v1` (960 px, 99.37 % mAP) and a
210-image helmet fine-tune; **neither is the file being loaded**. Check this before publishing numbers.

## 2. Counting (21 reported vs 19 real)

Every counted track mapped to the video:

| Result | Tracks | Cause |
|---|---|---|
| 17 correct | 1, 2, 3, 9, 14, 15, 23, 40, 59, 73, 105, 108, 115, 122, 152, 167, 190 | |
| duplicate (same i20 / same BYD) | 80, 144 | tracker ID switch, then the new ID crosses the line again |
| same bike counted twice, once as "Auto" | 95 | ID switch + class flip |
| phantom | 47 | 4-frame sliver of an auto at the frame edge |
| missed | maroon scooter with pillion, one auto | vehicle model does not detect close-up scooters |

Code causes in `traffic_counter.py`:
- `MIN_TRACK_AGE` was stored but **never used** → a 2-frame track could be counted.
- A track born right at the line (ID switch, pan) could count on its first move.
- A box clipped by the **bottom** border shrinks upward, so its bottom point jumps back across the line.

Root causes outside the code:
- **Domain gap.** UVH-26 is high-mounted CCTV; L3 is close, street-level, handheld. In frames 26–45
  the model misses both close-up scooters and emits frame-sized "car"/"truck" boxes instead.
- **Handheld panning** moves the road under a fixed counting line and drives ID switches.
  BoT-SORT with camera-motion compensation (`sparseOptFlow`) was tested and was *worse* here
  (F1 0.85 vs 0.90), so ByteTrack stays.

## 3. Plates

| Track | True plate (crop) | Reported | Error |
|---|---|---|---|
| 14 | KA05NF9274 | KA05NF9274 | ✓ |
| 115 | KA32AB9987 | KA32AB9987 | ✓ |
| 122 | KA51AH9792 | KA51AH9792 | ✓ |
| 15 | KA05NM8088 | KA05NH8088 | OCR M→H |
| 59 / 80 | KA09MF8899 | KA09HF8899 | OCR M→H |
| 1 | KA05HY2091 (2-line) | KA05HI2091 | OCR Y→I |
| 23 | KA01KE6242 (2-line) | KA07KE6242 | OCR 1→7 |
| 2 | KA01KH4341 (2-line) | KA0KH1841 | 2-line plate garbled |
| 9 | KA01HR4656 | **KA05LN6085** | another vehicle's plate |
| 95 | (bike) | **KA01L5620** | an auto's plate |

Two separate problems:
1. **Association bug** (`ocr_engine.detect_plates_sync`): a plate lies fully inside several boxes
   (scooter in front of an auto); the first box in the list won the tie, so plates went to the
   vehicle *behind*. 
2. **EasyOCR** (general English model) systematically confuses the Indian plate font
   (M/H, Y/I, 1/7) and two-line plates. Post-correction cannot fix M↔H: both are letters in the
   same position. This needs a plate-specific recognizer (see §6).

## 4. Helmets

Both real violations (track 167 red scooter rider, track 190 purple-shirt rider) were reported
COMPLIANT. The helmet model was trained at **224 px** but `analyze_snapshot` ran it at up to
**1280 px**. On track 190: 224 px → `Without Helmet 0.75` (correct); 1280 px → `With Helmet 0.27`.
Track 167's rider is wrong at every size and pillions are mostly not found → model quality limit.

## 5. Pedestrians (16 reported)

Of 16 stable "pedestrians", **9 were riders or vehicle occupants** (scooter riders, an auto
passenger, a car driver). Rider exclusion only works when the vehicle model detects the vehicle
under the person, and it misses close-up scooters (§2). Real pedestrians on the footpath: 4 people
(7 track IDs).

## 6. Changes on branch `fix/l3-accuracy-counting-tracking`

| Change | File | Measured on L3 |
|---|---|---|
| Enforce `MIN_TRACK_AGE` (3), require 2 approach-side frames, ignore bottom-clipped boxes, optional direction filter | `traffic_counter.py`, `config.py` | removes phantom (47) |
| Merge counted tracks with the same class + same plate (ID-switch duplicates) | `traffic_counter.py`, `main.py`, `server.py` | removes 80/144 duplicates |
| **Counting total** (offline replay, time-window scorer) | | P 0.857 → **1.000**, R 0.947 → 0.947, F1 0.900 → **0.973** |
| Plate goes to the front-most vehicle on overlap ties, in both the full-frame and the vehicle-crop pass | `geometry_utils.py`, `ocr_engine.py` | frame 95: scooter's plate no longer given to the auto behind it |
| Helmet model runs at its training size (from checkpoint) | `helmet_gate.py`, `helmet_checker.py` | snapshots 5/8 → 6/8 exact; track 190 violation now caught |
| Rider exclusion also uses COCO motorcycle/bicycle boxes; rider = on a vehicle in ≥ 50 % of frames | `pedestrian_detector.py`, `config.py` | riders counted as pedestrians 9 → **0**; real pedestrian tracks kept 7/7 |
| `lap` added (tracking crashes without it) | `requirements.txt` | |
| Ground truth, offline replay + P/R/F1 scoring, per-frame track logger | `eval/`, `scripts/` | |

### End-to-end run of the fixed pipeline (every counted vehicle checked against the video)

| | before | after |
|---|---|---|
| counted | 21 (9 car / 8 bike / 4 auto) | 18 (7 car / 8 bike / 3 auto) |
| correct | 17 | 17 |
| wrong counts | 4 (2 ID-switch duplicates, 1 bike also counted as auto, 1 phantom) | 1 (bike also counted as auto, track 95) |
| missed | 2 (maroon scooter, 1 auto) | 2 (same — detector misses them) |
| precision / recall / F1 | 0.81 / 0.89 / 0.85 | **0.94 / 0.89 / 0.92** |
| helmet violations caught (2 real) | 0, no false alarms | **1** (track 190), no false alarms |
| pedestrians reported | 16 (9 were riders) | **7** tracks, 0 riders (4 real people) |

Plate *reading* is unchanged: the remaining wrong plates come from EasyOCR misreads and from
tracks whose box moved between vehicles (ID switches), not from the overlap tie.

Caveat: thresholds were chosen on L3 itself. Score the other recorded clips before trusting the
numbers — annotate each clip in the same JSON format and run `scripts/replay_counting.py`.

## 7. Training your own models (RTX 3050 6 GB)

The biggest remaining errors are model errors, not code. In order of impact:

1. **Plate OCR (largest error source).** Replace EasyOCR with a recognizer trained on Indian
   plates, including two-line plates. Data: *Indian Licence Plate Dataset in the wild*
   (16,192 images, 21,683 plates, character-level annotations; arXiv 2111.06054) plus your own plate
   crops from `results/run_*/plates/` labelled by hand. Report plate exact-match and character
   accuracy on held-out clips.
2. **Vehicle detector for street-level video.** Start from UVH-26 (26k images, 14 Indian classes,
   public on Hugging Face) and fine-tune on frames from your own clips (auto-label with the current
   model, correct in CVAT / Label Studio). Train at 960–1280 px since input is 4K.
3. **Helmet / no-helmet on rider heads.** Train at the size you infer at. Candidate data:
   IDD-based helmet annotations (arXiv 2204.08364), Dhaka traffic-violation set (Mendeley, 4.8k
   frames, rider / helmet / no-helmet), Indian helmet set (942 images), plus your own rider crops.
4. **Pedestrian demographics** are inherently sensitive (see LIMITATIONS.md); person detection
   alone is enough for counting.

Keep the test clips out of every training set and check each dataset's licence before use.
