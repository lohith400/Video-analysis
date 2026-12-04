"""Configuration for real-time traffic video analysis and ANPR pipeline."""

# Model Paths
VEHICLE_MODEL = "models/v2.0/vehicle_detector.pt"
PLATE_MODEL = "models/v2.0/license_plate_detector.pt"
HELMET_MODEL = "models/v2.0/helmet_detector.pt"
GENDER_MODEL = "models/v2.1/gender_detector.pt"
PEDESTRIAN_MODEL = "models/yolov8n.pt"
TRACKER_CONFIG = "models/custom_bytetrack.yaml"

# Output Logging Settings
CSV_PATH = "traffic_log.csv"
CSV_UPDATE_INTERVAL = 1.0  # seconds

# Vehicle Detection & Tracking Thresholds
CONF_THRESHOLD = 0.35  # Balanced sensitivity for dense traffic flows
IOU_THRESHOLD = 0.45
USE_HALF = True  # FP16 acceleration for vehicle YOLO model
MIN_TRACK_AGE = 3  # A track must be seen this many frames before it can be counted (enforced in TrafficCounter)
COUNT_MIN_PRE_FRAMES = 2  # ...and seen on the approach side of the line for this many frames first
COUNT_EDGE_MARGIN = 0.01  # boxes within 1% of the bottom border are clipped -> ignored for counting
COUNT_DIRECTIONS = ("INBOUND", "OUTBOUND")  # restrict to ("INBOUND",) for one-way roads

# License Plate Detection & OCR Tuning
PLATE_CONF_THRESHOLD = 0.20  # Lowered to capture small, fast, or angled plates on two-wheelers
PLATE_USE_HALF = False  # Keep FP32 to avoid fused Conv+BN graph issues on older checkpoints
PLATE_DETECT_EVERY_N_FRAMES = 1  # Synchronous per-frame detection for maximum recall
MIN_VEHICLE_HEIGHT_FOR_OCR = 35  # Lowered from 100px: allows OCR attempts on incoming two-wheelers earlier
MIN_PLATE_CHARS = 4
# --- Second-pass plate detection on vehicle crops (two-wheelers / autos) ---
# Full-frame detection at imgsz=1280 shrinks a 4K frame ~3x, turning a 70px scooter
# plate into ~23px. The crop pass runs the plate model on the vehicle crop at near-native
# resolution for vehicles whose plate was not found by the full-frame pass.
PLATE_CROP_PASS_ENABLED = True
PLATE_CROP_PASS_CLASSES = [
    "motorcycle", "scooter", "auto-rickshaw", "bike/motorcycle", "bike",
]
PLATE_CROP_CONF = 0.15          # crops are tight, so a lower floor is safe
PLATE_CROP_PAD = 0.08           # fractional padding around vehicle bbox
PLATE_CROP_MIN_LONG_SIDE = 640  # upscale smaller crops to this long side
PLATE_CROP_MAX_IMGSZ = 960
PLATE_CROP_EVERY_N_FRAMES = 2   # retry cadence per frame for vehicles still without a plate
PLATE_OCR_MIN_HEIGHT = 96       # upscale plate crops to at least this height before OCR
PLATE_ACCEPT_SINGLE_CONF = 0.45 # a single valid-format read at/above this OCR conf is published
PLATE_MIN_ASPECT = 0.8          # reject implausible plate boxes (w/h)
PLATE_MAX_ASPECT = 6.5
MAX_PLATE_CHARS = 11
OCR_MAX_WORKERS = 4

# Virtual Counting Line Coordinates (start_x_pct, start_y_pct, end_x_pct, end_y_pct)
COUNTING_LINE_PCT = (0.0, 0.65, 1.0, 0.65)

# Target Vehicle Class Mappings
USER_CLASS_MAPPING = {
    "car": "Car",
    "motorcycle": "Bike/Motorcycle",
    "scooter": "Bike/Motorcycle",
    "bus": "Bus",
    "truck": "Truck",
    "auto-rickshaw": "Auto Rickshaw",
    "bicycle": "Bicycle",
    "van": "Van",
}

# Indian traffic class mapping for UVH-26 and specialized Indian vehicle models
INDIAN_VEHICLE_CLASS_MAP = {
    "three-wheeler": "auto-rickshaw",
    "two-wheeler": "motorcycle",
    "hatchback": "car",
    "sedan": "car",
    "suv": "car",
    "muv": "car",
    "bus": "bus",
    "mini-bus": "bus",
    "tempo-traveller": "bus",
    "truck": "truck",
    "lcv": "truck",
    "van": "van",
    "bicycle": "bicycle",
    "others": "car",
    "auto": "auto-rickshaw",
    "autorickshaw": "auto-rickshaw",
    "rickshaw": "auto-rickshaw",
    "bike": "motorcycle",
    "motorbike": "motorcycle",
}

PLATE_DETECTION_CLASSES = [
    "car",
    "truck",
    "bus",
    "auto-rickshaw",
    "motorcycle",
    "scooter",
]
NO_PLATE_CLASSES = ["bicycle"]
ALL_VEHICLE_CLASSES = [
    "car",
    "truck",
    "bus",
    "auto-rickshaw",
    "motorcycle",
    "scooter",
    "bicycle",
    "van",
]

BOX_COLORS = {
    "car": (255, 0, 0),
    "truck": (0, 165, 255),
    "bus": (0, 255, 0),
    "auto-rickshaw": (0, 255, 255),
    "motorcycle": (0, 0, 255),
    "scooter": (203, 192, 255),
    "bicycle": (255, 255, 255),
}

# Pretrained COCO ID mapping
COCO_VEHICLE_ID_MAP = {
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}

# Display & Runtime Settings
TARGET_MIN_FPS = 15
RTSP_RECONNECT_WAIT_SEC = 5
WINDOW_NAME = "Traffic Analysis"

# --- HELMET DETECTION CONFIGS ---
HELMET_CONF_THRESHOLD = 0.30
TWO_WHEELER_CLASSES = [
    "motorcycle",
    "scooter",
    "bike/motorcycle",
    "bike",
    "two-wheeler",
    "two_wheeler",
    "moped",
]


def is_two_wheeler(v_class: str) -> bool:
    """Bulletproof check for two-wheeler / bike / motorcycle / scooter classes."""
    if not v_class:
        return False
    v = str(v_class).lower().strip()
    return any(tw in v for tw in ["bike", "motorcycle", "scooter", "two-wheeler", "two_wheeler", "moped"])


# Helmet verdicts are voted over several checks of the same track instead of
# trusting a single frame. A rider is a violation only when enough checks agree.
HELMET_MIN_VOTES = 3              # checks with a visible head before any verdict
HELMET_VIOLATION_RATIO = 0.6      # share of no-helmet votes needed for a violation
HELMET_MIN_VIOLATION_VOTES = 2    # and at least this many no-helmet votes
HELMET_VOTE_MIN_CONF = 0.40       # head detections below this confidence do not vote
PILLION_MIN_PRESENCE = 0.15       # pillion must appear in this share of checks to exist
PILLION_MIN_SEEN = 3              # and in at least this many checks
# Only two-wheelers that are counted at the line (majority-vote class) are logged.
TWO_WHEELER_LOG_COUNTED_ONLY = True
HELMET_CHECK_EVERY_N = 3  # Check every 3 frames for faster violation convergence
HELMET_IMGSZ = None  # None = use the size the helmet model was trained at (read from the checkpoint)

HELMET_CLASS_MAP = {
    "with helmet": "helmet",
    "without helmet": "no_helmet",
    "with_helmet": "helmet",
    "without_helmet": "no_helmet",
    "helmet": "helmet",
    "no_helmet": "no_helmet",
    "head": "no_helmet",
    "Helmet": "helmet",
    "No_Helmet": "no_helmet",
    "With Helmet": "helmet",
    "Without Helmet": "no_helmet",
    "Bike_Rider": "helmet",
}

# --- PEDESTRIAN DETECTION, TRACKING & DEMOGRAPHIC CONFIGS ---
# Detection & Tracking Gates
PEDESTRIAN_CONF_THRESHOLD = 0.35  # Detection confidence floor for person tracking
MIN_PEDESTRIAN_TRACK_AGE = 8      # Minimum consecutive frames before track counts as stable pedestrian
MIN_PEDESTRIAN_HEIGHT = 60        # Minimum pixel height to filter distant ground noise

# Rider Exclusion Geometry
PEDESTRIAN_RIDER_OVERLAP = 0.50   # If intersection(person, vehicle) / person_area >= 0.50 -> rider
RIDER_BOX_UPWARD_EXPANSION = 0.40 # 40% vertical extension above two-wheelers/autos to cover rider torso/head
PEDESTRIAN_MAX_RIDER_RATIO = 0.5  # a person track on a vehicle in >= 50% of its frames is a rider, never a pedestrian
PEDESTRIAN_VEHICLE_IOU = 0.30     # Legacy fallback IoU

# Quality Filtering for Demographic Classification
MIN_CROP_HEIGHT = 80              # Minimum crop height in pixels for demographic classification
MIN_CROP_WIDTH = 30               # Minimum crop width in pixels
MIN_CROP_SHARPNESS = 20.0         # Laplacian variance threshold to reject blurry/motion-smeared crops
GENDER_CHECK_EVERY_N = 3          # Run demographic inference every 3 frames per active track

# Classification & Temporal Voting
GENDER_CONF_THRESHOLD = 0.50      # Confidence floor for demographic prediction; below this -> unknown
VOTE_WINDOW = 15                  # Number of recent classifications stored in track history
MIN_ACCEPTED_VOTES = 3            # Minimum valid predictions required before publishing demographic label
VOTE_WEIGHT_THRESHOLD = 0.60      # Winning class must hold >= 60% of confidence-weighted votes to prevent flip-flopping

# Child Heuristic Control
USE_HEIGHT_CHILD_HEURISTIC = False # Model prediction takes priority; height heuristic disabled by default
CHILD_HEIGHT_RATIO = 0.60          # Scene-relative child height ratio (only used if explicitly enabled)

# Reporting & Snapshot Smoothing
PEDESTRIAN_SMOOTHING_WINDOW_SEC = 2.0  # Rolling median window duration for instantaneous snapshot smoothing    