"""
Hikvision CCTV Object Counter — multi-camera.

One process serves ALL cameras of a single weighbridge (e.g. WB1 side_a + side_b):
- Opens an RTSP stream per camera (TCP, low-latency)
- Detects people/cars with a single shared YOLO11 model (ultralytics)
- Serves a per-camera MJPEG stream at /stream/<label>.mjpg
- Exposes a combined /health with per-camera counts + detection logs

Cameras are passed as --cameras label=ip,label=ip (e.g. side_a=192.168.0.64,
side_b=192.168.0.65). The site API (cctv.service.ts) launches ONE streamer per WB usage
and reads /health to validate the ±window around the weigh instant per side.
"""

import argparse
import cv2
import fnmatch
import json
import numpy as np
import os
import signal
import sys
import threading
import time
from collections import deque
from datetime import datetime
from http import server
from socketserver import ThreadingMixIn
from typing import Optional
from ultralytics import YOLO

# ---------- CONFIG ----------
# The camera login comes from the site API (--rtsp-user/--rtsp-password) or these env vars.
DEFAULT_USER = os.environ.get("CCTV_RTSP_USER", "admin")
DEFAULT_PASSWORD = os.environ.get("CCTV_RTSP_PASSWORD", "")
RTSP_STREAM_ID = "101"

TARGET_FPS = 12
LOW_LATENCY_MODE = True
FRAME_DROP_GRABS = 4
# A stream that has not delivered a frame for this long is stale even if the
# MJPEG HTTP listener is still answering /health and /stream requests.
STREAM_STALE_AFTER_SECONDS = max(3.0, float(os.environ.get("CCTV_STALE_AFTER_SECONDS", "5")))

# Hard cap on StreamState.detection_log (see its own comment). At
# DETECTION_EVERY_N_FRAMES=3 / TARGET_FPS=12 that's ~4 detections/sec/camera,
# so 4800 covers a generous 20 minutes of history — validateWbWeighing() only
# ever needs a ±5s window around one past weigh instant, this is margin for
# how long that can realistically lag behind the actual weighing, not an
# estimate of how much history is "enough" to keep forever. Was an unbounded
# list before 2026-09-04 — grew to 18,000+ entries / 10MB+ per /health
# response after ~11h of always-on operation, which is what made /health
# itself slow (JSON-encoding megabytes on every single call) independent of
# any RTSP/GIL contention.
DETECTION_LOG_MAXLEN = 4800

ENABLE_PEOPLE_COUNT = True
DETECTION_EVERY_N_FRAMES = 3
YOLO_CONF_THRESHOLD = 0.5  # lowered from 0.75 2026-08-29 — front-angle trucks weren't
# clearing 0.75 on some cameras (see TRUCK_CLASS_IDS history below). Shared with the
# person-in-zone check too, not truck-only — expect somewhat more sensitive/noisier
# person detections as a side effect.
YOLO_NMS_THRESHOLD = 0.65
COUNT_STABLE_FRAMES = 2
SHOW_DIAGNOSTIC_OVERLAY = True

ENABLE_CENTER_ROI = True
ROI_WIDTH_RATIO = 0.70
ROI_HEIGHT_RATIO = 0.50

# Per-camera perimeter polygon, keyed "<WB_STATION>:<camera_label>" (lowercased).
# WB_STATION here is whatever the site API actually passes as
# --wb-station at runtime — 'wb_' + the controller usage slug (e.g. usage "WB1"
# -> "wb_wb1"), NOT the bare "wb1". Found 2026-08-29: every key in this dict was
# missing that "wb_" prefix, so _get_perimeter() never matched anything and every
# real session silently fell back to the centred ROI rectangle no matter what was
# calibrated here. Keys below are now "wb_wb1:side_a" etc. — keep it that way.
#
# Points are NORMALISED (0.0–1.0 of frame width/height) so they survive a
# resolution or sub-stream change; they are scaled to pixels per frame. Order
# matters — the points are joined in sequence, so list them going around the
# shape, not criss-cross. Minimum 3 points.
#
# An entry left as None (or missing) falls back to the centred ROI rectangle,
# which is the pre-perimeter behaviour.
#
# To obtain these numbers, run the calibration tool against a live camera:
#   python perimeter_tool.py --camera 192.168.1.64 --key wb_wb1:side_a
# then drag the points over the truck bay and paste the emitted line here.
CAMERA_PERIMETERS = {
    "wb_wb1:side_a": [
        (0.3304, 0.5123),
        (0.4527, 0.4847),
        (0.7936, 1.0000),
        (0.3816, 1.0000),
    ],
    "wb_wb1:side_b": [
        (0.4118, 0.5370),
        (0.5216, 0.5323),
        (0.7737, 1.0000),
        (0.4425, 1.0000),
    ],
    "wb_wb2:side_a": [
        (0.3714, 0.1886),
        (0.4829, 0.1601),
        (0.8162, 0.7645),
        (0.4527, 0.9349),
    ],
    "wb_wb2:side_b": [
        (0.3676, 0.3200),
        (0.4775, 0.3371),
        (0.7694, 1.0000),
        (0.3751, 0.9958),
    ],
    "wb_wb3:side_a": [
        (0.3795, 0.5542),
        (0.5130, 0.5323),
        (0.7904, 0.9958),
        (0.4188, 1.0000),
    ],
    "wb_wb3:side_b": [
        (0.3251, 0.5456),
        (0.4996, 0.5209),
        (0.7495, 0.9987),
        (0.3703, 1.0000),
    ],
}

# Resolved next to this file rather than by bare name, which ultralytics would
# look up against the *working directory* and then try to download. In Docker
# WORKDIR is /app, so the image's pre-downloaded weights are already here; run
# natively, this keeps the lookup independent of who spawned the process.
YOLO_MODEL = os.environ.get(
    "CCTV_YOLO_MODEL",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "yolo11s.pt"),
)
PERSON_CLASS_ID = 0  # COCO person

ENABLE_TRUCK_COUNT = True
# Diagnosed 2026-08-29: this model does NOT reliably call these tankers "truck".
# A raw all-class dump on a truck squarely on the WB1 deck classified it as
# "train" (conf 0.49) — meanwhile two actual "truck" hits at 0.81/0.77 confidence
# were OTHER trucks queued in the background, nowhere near the zone. Single-class
# ping-ponging (7 -> 2 -> 7) never fixed this because the real issue is the model
# splits its opinion across car/train/truck depending on angle — so all three are
# accepted as "truck-in-zone" now, unioned across detections (see _dedupe_boxes
# below, which merges the same physical object seen under multiple classes).
TRUCK_CLASS_IDS = [2, 6, 7]  # COCO car, train, truck

# ---------- JERRYCAN (dirijen) DETECTION ----------
# SOP: a fuel/gas jerrycan carried on the outside of the truck must be left at
# registration and never reach the weighbridge or the stations. This counts them
# so the WB IN validation can flag a truck that brought one in.
#
# COCO has NO jerrycan class, so the stock yolo11x.pt CANNOT do this. The class
# is resolved BY NAME, never by a hardcoded id, in this order:
#
#   1. the primary model, if it has been fine-tuned to include the class
#      (add `2: jerrycan` to dataset.yaml and retrain — nothing here changes)
#   2. a dedicated model at JERRYCAN_MODEL, if that file exists
#   3. otherwise the feature stays OFF
#
# When OFF the count is reported as None, NOT 0. That distinction matters: 0
# means "we looked and the truck was clean", None means "nobody looked". the site API
# must never read a missing detector as a pass.
JERRYCAN_MODEL = os.environ.get(
    "CCTV_JERRYCAN_MODEL",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "jerrycan.pt"),
)

# Matched case-insensitively against the model's class names. Spelling varies by
# whoever labels the data, so accept the obvious variants up front.
JERRYCAN_CLASS_NAMES = {
    "jerrycan", "jerry_can", "jerry can", "jerrican",
    "jerigen", "jerrigen", "dirijen", "derigen",
    "gas can", "gas_can", "fuel can", "fuel_can", "fuel container",
}

# The SOP gate: a detection at >= this confidence counts, anything below is
# ignored. One or more counted jerrycans makes the weighing invalid.
#
# Deliberately below YOLO_CONF_THRESHOLD (0.75) — a jerrycan strapped to a
# chassis rail is small and partly occluded, and at 0.75 it is invisible.
# This value is the single knob that trades false alarms against missed cans;
# re-measure precision/recall AT THIS EXACT VALUE after any retrain.
JERRYCAN_CONF_THRESHOLD = float(os.environ.get("CCTV_JERRYCAN_CONF", "0.5"))

# Inference resolution for the jerrycan pass ONLY. Unset = inherit ultralytics'
# default (640).
#
# This matters more than the model here. The cameras deliver 2688x1520; at 640
# the frame is downscaled ~4.2x, so a jerrycan roughly 100px tall in the original
# lands at ~24px — around the floor of what YOLO can hold on to. Expect to need
# 1280 (or 1536) before this class detects anything reliably.
#
# It is NOT raised by default on purpose: a bigger imgsz costs GPU per frame, and
# this box has a documented habit of falling over under sustained GPU load. Raise
# it deliberately during testing and watch temperatures:
#     setx CCTV_JERRYCAN_IMGSZ 1280
_jc_imgsz = os.environ.get("CCTV_JERRYCAN_IMGSZ", "").strip()
JERRYCAN_IMGSZ = int(_jc_imgsz) if _jc_imgsz.isdigit() else None

STREAM_JPEG_QUALITY = 85
STREAM_BOUNDARY = "frame"

# Cameras here deliver ~2688x1520 full-res frames (~1MB each at Q85). At
# TARGET_FPS that is ~11-12MB/s PER CAMERA — two cameras on one operator page
# is ~24MB/s sustained, which is what was showing up as multi-second frame
# jumps in the browser. Detection still runs on the full-res `frame`; only the
# copy handed to update_frame() (the live MJPEG preview) is downscaled. Saved
# evidence photos get their own, separate downscale — see SAVE_FRAME_MAX_WIDTH.
STREAM_MAX_WIDTH = 960

# Append a timestamped detection at least this often (seconds) even when the
# count is unchanged, so the ±window validation always has an in-window sample.
PERIODIC_LOG_SECONDS = 5.0

# ---------- SAVED EVIDENCE FRAMES ----------
# The six knobs below exist because of the 2026-09-06 disk-full incident: the
# always-on services (--idle-timeout 0 --max-runtime 0, 2 cameras each) saved a
# full-res ~1.5MB JPEG on every count change, and truck bbox flicker made that
# fire every 2-3s per camera — ~8GB/hour, and C: reached 0 bytes free.

# Floor between two evidence saves on ONE camera. The trigger itself is
# unchanged (the detection log still records every count change); only the
# imwrite is throttled, since that is what filled the disk on 2026-09-06.
SAVE_FRAME_MIN_INTERVAL_SECONDS = float(os.environ.get("CCTV_SAVE_FRAME_MIN_INTERVAL", "5"))

# Evidence frames used to be written at cv2's default JPEG quality (95), which
# is ~1.5MB per full-res frame. 80 is still plainly readable for a manager
# checking a truck at roughly a third of the bytes (2026-09-06 incident).
SAVE_FRAME_JPEG_QUALITY = int(os.environ.get("CCTV_SAVE_FRAME_JPEG_QUALITY", "80"))

# Evidence frames are downscaled to this width before saving — the cameras
# deliver 2688x1520, which is far more than the proof needs. Detection and the
# live MJPEG preview still see the full frame (2026-09-06 incident).
SAVE_FRAME_MAX_WIDTH = int(os.environ.get("CCTV_SAVE_FRAME_MAX_WIDTH", "1280"))

# How long a saved frame survives before reap_old_frames() removes it. Nothing
# ever deleted these before 2026-09-06, so they simply accumulated until the
# disk was full. the site API copies the ~6 frames a session actually needs under an
# `evidence` directory, which the reaper never touches.
SAVE_FRAME_RETENTION_HOURS = float(os.environ.get("CCTV_SAVE_FRAME_RETENTION_HOURS", "12"))

# The evidence copies the site API keeps for a manager (≤6 frames per camera) were
# never deleted — ~1.4 GB/day, so 90 days ≈ 125 GB steady state (decided
# 2026-09-06). They are copies: mtime is the COPY time, so the clock starts there.
EVIDENCE_RETENTION_DAYS = float(os.environ.get("CCTV_EVIDENCE_RETENTION_DAYS", "90"))

# How often the reaper thread wakes. Deliberately not env-overridable: 10
# minutes is far below any sane retention window and the walk is cheap, so
# there is nothing to tune per station.
SAVE_FRAME_REAP_EVERY_SECONDS = 600

# -----------------------------


def _log(message: str):
    print(message, file=sys.stderr, flush=True)


class CameraConfig:
    """One physical camera: its side label, RTSP target and where its frames save."""

    def __init__(self, label, ip, user, password, save_root, rel_tail, stream_id=RTSP_STREAM_ID,
                 perimeter_key=None):
        self.label = label
        self.ip = ip
        self.user = user
        self.password = password
        # Station root only (".../public/hasil_deteksi/<wb_station>"). The date
        # folder is NOT baked in here: it used to be resolved once at process
        # start, so an always-on service launched on 09-04 was still writing
        # into the 09-04 folder two days later.
        self.save_root = save_root
        # The part of the path below the date folder:
        # "<commodity>/<gate_pass>/<gate>/<label>".
        self.rel_tail = rel_tail
        self.stream_id = stream_id
        # "<wb_station>:<label>" — looks this camera's perimeter up in CAMERA_PERIMETERS.
        self.perimeter_key = perimeter_key or label

    def rtsp_url(self):
        return f"rtsp://{self.user}:{self.password}@{self.ip}:554/Streaming/Channels/{self.stream_id}"


def _open_rtsp(cfg: CameraConfig) -> Optional[cv2.VideoCapture]:
    """Try opening a camera's RTSP stream (15 attempts, 1s apart — cameras can be
    slow to accept a connection right after the container starts)."""
    url = cfg.rtsp_url()
    timeout_us = 8_000_000
    opts = (
        f"rtsp_transport;tcp|fflags;nobuffer+discardcorrupt|flags;low_delay|"
        f"reorder_queue_size;0|stimeout;{timeout_us}|rw_timeout;{timeout_us}"
        if LOW_LATENCY_MODE
        else f"rtsp_transport;tcp|fflags;discardcorrupt|stimeout;{timeout_us}|rw_timeout;{timeout_us}"
    )
    os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = opts

    for attempt in range(1, 16):
        _log(f"[{cfg.label}] Opening stream (attempt {attempt}/15): {url}")
        cap = cv2.VideoCapture(url, cv2.CAP_FFMPEG)
        cap.set(cv2.CAP_PROP_FPS, float(TARGET_FPS))
        if LOW_LATENCY_MODE:
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        if cap.isOpened():
            return cap
        cap.release()
        time.sleep(1.0)
    return None


def _read_frame(cap: cv2.VideoCapture):
    """Read frame with optional grab-skip for low latency."""
    if not LOW_LATENCY_MODE:
        return cap.read()
    grabbed = False
    for _ in range(max(1, FRAME_DROP_GRABS)):
        grabbed = cap.grab()
        if not grabbed:
            break
    return cap.retrieve() if grabbed else cap.read()


def _load_yolo():
    """Load YOLO model."""
    return YOLO(YOLO_MODEL)


def _class_ids_for_names(model, wanted_names: set):
    """Class ids in `model` whose name matches any of `wanted_names`.

    Resolved by name so a fine-tuned model can put the class at whatever index it
    likes — dataset.yaml ordering is not our business.
    """
    try:
        names = model.names or {}
    except Exception:
        return []

    wanted = {n.strip().lower() for n in wanted_names}
    found = []
    for cid, name in (names.items() if isinstance(names, dict) else enumerate(names)):
        if str(name).strip().lower() in wanted:
            found.append(int(cid))
    return sorted(found)


def _resolve_jerrycan_detector(primary_model, label: str):
    """(model, class_ids) to use for jerrycans, or (None, []) when unavailable.

    Prefers the primary model so a fine-tuned yolo11x costs no extra GPU memory;
    falls back to a dedicated weights file; otherwise the feature stays off.
    """
    ids = _class_ids_for_names(primary_model, JERRYCAN_CLASS_NAMES)
    if ids:
        _log(f"[{label}] jerrycan: using primary model, class ids {ids}")
        return primary_model, ids

    if not os.path.exists(JERRYCAN_MODEL):
        _log(
            f"[{label}] jerrycan: DISABLED — primary model has no jerrycan class and "
            f"{JERRYCAN_MODEL} does not exist. Counts report as null, not 0."
        )
        return None, []

    try:
        model = YOLO(JERRYCAN_MODEL)
    except Exception as e:
        _log(f"[{label}] jerrycan: failed to load {JERRYCAN_MODEL}: {e}")
        return None, []

    ids = _class_ids_for_names(model, JERRYCAN_CLASS_NAMES)
    if not ids:
        _log(
            f"[{label}] jerrycan: DISABLED — {JERRYCAN_MODEL} loaded but exposes no "
            f"matching class. Names seen: {getattr(model, 'names', None)}"
        )
        return None, []

    _log(f"[{label}] jerrycan: using {JERRYCAN_MODEL}, class ids {ids}")
    return model, ids


def _detect_yolo(frame, model, class_ids: list, conf: float = YOLO_CONF_THRESHOLD, imgsz=None):
    """Run YOLO on frame, return dict {class_id: [(x,y,w,h,conf), ...]}."""
    kwargs = {}
    if imgsz:
        kwargs["imgsz"] = imgsz

    results = model.predict(
        frame,
        conf=conf,
        iou=YOLO_NMS_THRESHOLD,
        classes=class_ids,
        verbose=False,
        **kwargs,
    )[0]

    output = {cid: [] for cid in class_ids}
    for box in results.boxes:
        cid = int(box.cls[0])
        conf = float(box.conf[0])
        x1, y1, x2, y2 = box.xyxy[0].cpu().numpy().astype(int)
        bw, bh = max(1, x2 - x1), max(1, y2 - y1)
        if cid in output:
            output[cid].append((int(x1), int(y1), bw, bh, conf))

    for cid in output:
        output[cid].sort(key=lambda b: b[4], reverse=True)
    return output


def _get_roi(fw, fh):
    """Compute center ROI rectangle."""
    rw = int(fw * max(0.1, min(1.0, ROI_WIDTH_RATIO)))
    rh = int(fh * max(0.1, min(1.0, ROI_HEIGHT_RATIO)))
    x1 = max(0, (fw - rw) // 2)
    y1 = max(0, (fh - rh) // 2)
    return x1, y1, min(fw - 1, x1 + rw), min(fh - 1, y1 + rh)


def _box_in_roi(x, y, w, h, roi):
    cx, cy = x + w // 2, y + h // 2
    return roi[0] <= cx <= roi[2] and roi[1] <= cy <= roi[3]


def _get_perimeter(perimeter_key: str, fw: int, fh: int):
    """Scale this camera's normalised perimeter to pixels, or None if unset."""
    points = CAMERA_PERIMETERS.get(str(perimeter_key).lower())
    if not points or len(points) < 3:
        return None
    return np.array([[int(px * fw), int(py * fh)] for px, py in points], dtype=np.int32)


def _box_in_perimeter(x, y, w, h, polygon) -> bool:
    """True when the box centre falls inside (or on) the perimeter polygon."""
    cx, cy = x + w // 2, y + h // 2
    return cv2.pointPolygonTest(polygon, (float(cx), float(cy)), False) >= 0


def _iou(a, b) -> float:
    ax, ay, aw, ah = a[:4]
    bx, by, bw, bh = b[:4]
    ix1, iy1 = max(ax, bx), max(ay, by)
    ix2, iy2 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
    inter = iw * ih
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0 else 0.0


def _dedupe_boxes(boxes, iou_thresh=0.4):
    """Merge overlapping boxes from a multi-class union (e.g. TRUCK_CLASS_IDS)
    down to one per physical object — the model can call the SAME tanker
    "truck" and "train" in the same frame at nearly the same bbox, and without
    this a single truck would count as two."""
    kept = []
    for box in sorted(boxes, key=lambda b: b[4], reverse=True):
        if not any(_iou(box, k) > iou_thresh for k in kept):
            kept.append(box)
    return kept


def _encode_jpeg(frame) -> Optional[bytes]:
    ok, encoded = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), STREAM_JPEG_QUALITY])
    if not ok:
        return None
    return encoded.tobytes()


class StreamState:
    """Per-camera shared state between its capture loop and the HTTP handlers."""

    def __init__(self, label: str):
        self.label = label
        self.lock = threading.Lock()
        self.frame_condition = threading.Condition(self.lock)
        self.latest_jpeg: Optional[bytes] = None
        self.frame_generation = 0
        self.people_count = 0
        self.truck_count = 0
        # Normalised (0-1) {x,y,w,h} of the debounced truck box, or None when
        # no truck currently holds the debounced count — the position-lock
        # baseline and the weigh-instant tolerance check both read this via
        # /health (see update_truck_bbox).
        self.truck_bbox: Optional[dict] = None
        # None until a jerrycan-capable model actually runs. Never default to 0 —
        # see the JERRYCAN config block: 0 is a clean truck, None is no detector.
        self.jerrycan_count: Optional[int] = None
        self.started_at = time.time()
        self.last_frame_at: Optional[float] = None
        # Fixed-size ring buffer, not a plain list — appending past maxlen
        # automatically evicts the oldest entry, so this structurally cannot
        # grow unbounded regardless of how long the process runs. See
        # DETECTION_LOG_MAXLEN.
        self.detection_log: deque = deque(maxlen=DETECTION_LOG_MAXLEN)
        self.error: Optional[str] = None

    def update_frame(self, frame):
        h, w = frame.shape[:2]
        if w > STREAM_MAX_WIDTH:
            scale = STREAM_MAX_WIDTH / w
            frame = cv2.resize(frame, (STREAM_MAX_WIDTH, int(h * scale)), interpolation=cv2.INTER_AREA)

        jpeg = _encode_jpeg(frame)
        if jpeg is None:
            return
        with self.frame_condition:
            self.latest_jpeg = jpeg
            self.last_frame_at = time.time()
            self.frame_generation += 1
            self.error = None
            self.frame_condition.notify_all()

    def update_people_count(self, count: int):
        with self.lock:
            self.people_count = count

    def update_truck_count(self, count: int):
        with self.lock:
            self.truck_count = count

    def update_truck_bbox(self, bbox: Optional[dict]):
        with self.lock:
            self.truck_bbox = bbox

    def update_jerrycan_count(self, count: Optional[int]):
        with self.lock:
            self.jerrycan_count = count

    def set_error(self, message: Optional[str]):
        with self.lock:
            self.error = message

    def append_detection(self, detection: dict):
        with self.lock:
            self.detection_log.append(detection)

    def snapshot(self):
        with self.lock:
            frame_age = None if self.last_frame_at is None else max(0.0, time.time() - self.last_frame_at)
            stream_healthy = frame_age is not None and frame_age <= STREAM_STALE_AFTER_SECONDS and self.error is None
            return {
                "ready": self.latest_jpeg is not None,
                "stream_healthy": stream_healthy,
                "stream_status": "live" if stream_healthy else ("reconnecting" if self.error or self.latest_jpeg else "starting"),
                "frame_age_seconds": frame_age,
                "person_count": self.people_count,
                "people_count": self.people_count,  # alias (the site API reads people_count)
                "truck_count": self.truck_count,
                "chair_count": self.truck_count,  # alias (the site API/DB column still named chair_count)
                "truck_bbox": self.truck_bbox,
                "jerrycan_count": self.jerrycan_count,
                "last_frame_at": self.last_frame_at,
                "detection_log": list(self.detection_log),
                "error": self.error,
            }

    def current_frame(self):
        with self.lock:
            if self.latest_jpeg is None or self.last_frame_at is None:
                return None
            if time.time() - self.last_frame_at > STREAM_STALE_AFTER_SECONDS:
                return None
            return self.latest_jpeg, self.frame_generation

    def current_generation(self) -> int:
        with self.lock:
            return self.frame_generation

    def wait_for_new_frame(self, after_generation: int, timeout: float = 1.0):
        with self.frame_condition:
            self.frame_condition.wait_for(
                lambda: self.frame_generation > after_generation,
                timeout=timeout,
            )
            if self.frame_generation <= after_generation:
                return None
            return self.latest_jpeg, self.frame_generation


class CameraStreamServer:
    """Owns every camera of one weighbridge: shared YOLO model, per-camera state,
    a single stop signal, and combined client-activity tracking."""

    def __init__(self, cameras: list):
        self.cameras = cameras
        self.states = {c.label: StreamState(c.label) for c in cameras}
        self.stop_event = threading.Event()
        self.started_at = time.time()
        self._lock = threading.Lock()
        self.last_client_activity_at = time.time()
        self.threads: list = []

    def touch_activity(self):
        with self._lock:
            self.last_client_activity_at = time.time()

    def activity_at(self):
        with self._lock:
            return self.last_client_activity_at

    def start(self):
        for cfg in self.cameras:
            t = threading.Thread(target=_camera_worker, args=(self, cfg), daemon=True)
            t.start()
            self.threads.append(t)

    def stop(self):
        self.stop_event.set()

    def snapshot(self):
        return {
            "cameras": {label: state.snapshot() for label, state in self.states.items()},
            "started_at": self.started_at,
            "uptime_seconds": round(time.time() - self.started_at, 2),
            "last_client_activity_at": self.activity_at(),
        }


def _camera_worker(srv: CameraStreamServer, cfg: CameraConfig):
    state = srv.states[cfg.label]
    try:
        run_camera_loop(srv, cfg, state)
        if state.latest_jpeg is None and not state.detection_log:
            state.set_error("Failed to open RTSP stream or no frames were produced.")
    except Exception as exc:  # noqa: BLE001
        state.set_error(str(exc))
        _log(f"[{cfg.label}] worker error: {exc}")


def run_camera_loop(srv: CameraStreamServer, cfg: CameraConfig, state: StreamState):
    cap = _open_rtsp_with_retry(srv, cfg, state)
    if cap is None:
        return

    frame_idx = 0
    last_boxes: list = []
    people_count, last_reported = 0, -1
    candidate, candidate_hits = None, 0

    # Load a dedicated YOLO model for this specific camera thread to avoid lock contention
    # and utilize multiple CPU cores concurrently without blocking each other.
    try:
        model = _load_yolo()
        _log(f"[{cfg.label}] YOLO ({os.path.basename(YOLO_MODEL)}) loaded successfully.")
    except Exception as e:
        _log(f"[{cfg.label}] YOLO init failed: {e}")
        model = None

    last_truck_boxes: list = []
    truck_count, last_truck_reported = 0, -1
    truck_candidate, truck_candidate_hits = None, 0

    # Resolved once per camera thread, same as the primary model, so a missing
    # jerrycan model logs once instead of once per frame.
    jerrycan_model, jerrycan_class_ids = (None, [])
    if model is not None:
        jerrycan_model, jerrycan_class_ids = _resolve_jerrycan_detector(model, cfg.label)
    jerrycan_enabled = jerrycan_model is not None and bool(jerrycan_class_ids)
    last_jerrycan_boxes: list = []
    jerrycan_count, last_jerrycan_reported = 0, -1
    jerrycan_candidate, jerrycan_candidate_hits = None, 0
    if jerrycan_enabled:
        state.update_jerrycan_count(0)

    detect_ms = 0.0
    last_log_time = 0.0
    # Per-camera imwrite throttle, separate from last_log_time — see
    # SAVE_FRAME_MIN_INTERVAL_SECONDS and the 2026-09-06 disk-full incident.
    last_frame_saved_at = 0.0
    data: Optional[dict] = None

    try:
        while not srv.stop_event.is_set():
            t0 = time.time()
            ret, frame = _read_frame(cap)

            if not ret or frame is None:
                _log(f"[{cfg.label}] Frame read failed, reconnecting...")
                state.set_error("Camera feed interrupted; reconnecting.")
                cap.release()
                cap = None
                cap = _open_rtsp_with_retry(srv, cfg, state)
                if cap is None:
                    break
                continue

            # `model` is the per-thread instance loaded once above the loop —
            # do NOT reassign it here. This used to read `model = srv.model`,
            # but CameraStreamServer never set that attribute, so every frame
            # of every session raised AttributeError before a single frame
            # reached update_frame(): permanent black stream, ready=false,
            # with the real cause buried in /health's per-camera "error" field.
            if model is not None:
                frame_idx += 1
                # A configured perimeter polygon wins; otherwise fall back to the
                # centred ROI rectangle. Exactly one of the two is ever active.
                fw, fh = frame.shape[1::-1]
                perimeter = _get_perimeter(cfg.perimeter_key, fw, fh)
                roi = None if perimeter is not None else (_get_roi(fw, fh) if ENABLE_CENTER_ROI else None)

                def _in_zone(box):
                    if perimeter is not None:
                        return _box_in_perimeter(*box[:4], perimeter)
                    if roi:
                        return _box_in_roi(*box[:4], roi)
                    return True

                if frame_idx % max(1, DETECTION_EVERY_N_FRAMES) == 0:
                    dt0 = time.time()
                    target_ids = [PERSON_CLASS_ID]
                    if ENABLE_TRUCK_COUNT:
                        target_ids.extend(TRUCK_CLASS_IDS)
                    detections = _detect_yolo(frame, model, target_ids)

                    pboxes = [b for b in detections.get(PERSON_CLASS_ID, []) if _in_zone(b)]
                    last_boxes = pboxes

                    raw = len(last_boxes)
                    if raw == people_count:
                        candidate, candidate_hits = None, 0
                    elif raw == candidate:
                        candidate_hits += 1
                    else:
                        candidate, candidate_hits = raw, 1
                    if candidate_hits >= COUNT_STABLE_FRAMES:
                        people_count = raw
                        candidate, candidate_hits = None, 0

                    if ENABLE_TRUCK_COUNT:
                        raw_truck_boxes = [
                            b for cid in TRUCK_CLASS_IDS
                            for b in detections.get(cid, [])
                            if _in_zone(b)
                        ]
                        cboxes = _dedupe_boxes(raw_truck_boxes)
                        last_truck_boxes = cboxes

                        craw = len(last_truck_boxes)
                        if craw == truck_count:
                            truck_candidate, truck_candidate_hits = None, 0
                        elif craw == truck_candidate:
                            truck_candidate_hits += 1
                        else:
                            truck_candidate, truck_candidate_hits = craw, 1
                        if truck_candidate_hits >= COUNT_STABLE_FRAMES:
                            truck_count = craw
                            truck_candidate, truck_candidate_hits = None, 0
                            # Debounced (not per-frame-noisy) truck position, in
                            # zone-normalised coordinates — this is what the
                            # position-lock baseline and the weigh-instant
                            # tolerance check both read via /health.
                            if truck_count >= 1 and last_truck_boxes:
                                bx, by, bw, bh, _ = max(last_truck_boxes, key=lambda b: b[2] * b[3])
                                state.update_truck_bbox({
                                    "x": round(bx / fw, 4), "y": round(by / fh, 4),
                                    "w": round(bw / fw, 4), "h": round(bh / fh, 4),
                                })
                            else:
                                state.update_truck_bbox(None)

                    if jerrycan_enabled:
                        # Its own pass: a separate, much lower confidence floor,
                        # and possibly a separate model. Same zone filter and same
                        # stability debounce as the other two counts.
                        jdet = _detect_yolo(
                            frame, jerrycan_model, jerrycan_class_ids,
                            conf=JERRYCAN_CONF_THRESHOLD, imgsz=JERRYCAN_IMGSZ,
                        )
                        jboxes = [b for cid in jerrycan_class_ids for b in jdet.get(cid, []) if _in_zone(b)]
                        last_jerrycan_boxes = jboxes

                        jraw = len(last_jerrycan_boxes)
                        if jraw == jerrycan_count:
                            jerrycan_candidate, jerrycan_candidate_hits = None, 0
                        elif jraw == jerrycan_candidate:
                            jerrycan_candidate_hits += 1
                        else:
                            jerrycan_candidate, jerrycan_candidate_hits = jraw, 1
                        if jerrycan_candidate_hits >= COUNT_STABLE_FRAMES:
                            jerrycan_count = jraw
                            jerrycan_candidate, jerrycan_candidate_hits = None, 0

                    detect_ms = (time.time() - dt0) * 1000

                people_changed = people_count != last_reported
                truck_changed = ENABLE_TRUCK_COUNT and truck_count != last_truck_reported
                jerrycan_changed = jerrycan_enabled and jerrycan_count != last_jerrycan_reported

                now = time.time()
                periodic = (now - last_log_time) >= PERIODIC_LOG_SECONDS
                save_frame_trigger = False

                if people_changed or truck_changed or jerrycan_changed or periodic:
                    last_log_time = now
                    data = {"person_count": people_count}
                    if ENABLE_TRUCK_COUNT:
                        data["truck_count"] = truck_count
                        data["chair_count"] = truck_count  # alias, see StreamState.snapshot
                        # Snapshotted alongside the count change, not read live off
                        # `state` here, so this entry's bbox always matches this
                        # entry's count — the site API's weigh-instant validation reads
                        # the closest-in-time entry from detection_log.
                        with state.lock:
                            data["truck_bbox"] = state.truck_bbox
                    if jerrycan_enabled:
                        # Only emitted when a detector is actually running, so an
                        # absent key in the log reads as "not watched", matching the
                        # null in the snapshot.
                        data["jerrycan_count"] = jerrycan_count
                    data["timestamp"] = datetime.now().astimezone().isoformat(timespec="milliseconds")
                    state.append_detection(data)
                    # Save an evidence frame every 5 s (periodic) or whenever the
                    # count changes — this gives the operator a timestamped visual
                    # record regardless of whether anyone is in the cab. The write
                    # is additionally rate-limited per camera: the detection entry
                    # above is cheap, but bbox flicker fires "count changed" every
                    # 2-3s and the resulting imwrite storm filled C: on 2026-09-06.
                    save_frame_trigger = (now - last_frame_saved_at) >= SAVE_FRAME_MIN_INTERVAL_SECONDS

                if people_changed:
                    state.update_people_count(people_count)
                    last_reported = people_count
                if truck_changed:
                    state.update_truck_count(truck_count)
                    last_truck_reported = truck_count
                if jerrycan_changed:
                    state.update_jerrycan_count(jerrycan_count)
                    last_jerrycan_reported = jerrycan_count

                # Overlay boxes + counts so the operator preview is annotated.
                for x, y, w, h, score in last_boxes:
                    cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 255, 0), 2)
                    cv2.putText(frame, f"Person {score:.2f}", (x, max(0, y - 8)),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 0), 2)

                if ENABLE_TRUCK_COUNT:
                    for x, y, w, h, score in last_truck_boxes:
                        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 165, 255), 2)
                        cv2.putText(frame, f"Truck {score:.2f}", (x, max(0, y - 8)),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 165, 255), 2)

                if jerrycan_enabled:
                    # Red — this is the box an operator must actually act on.
                    for x, y, w, h, score in last_jerrycan_boxes:
                        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 0, 255), 2)
                        cv2.putText(frame, f"JERRYCAN {score:.2f}", (x, max(0, y - 8)),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 2)

                if perimeter is not None:
                    cv2.polylines(frame, [perimeter], True, (255, 255, 0), 2)
                elif roi:
                    cv2.rectangle(frame, (roi[0], roi[1]), (roi[2], roi[3]), (255, 255, 0), 2)

                cv2.rectangle(frame, (8, 8), (360, 44), (0, 0, 0), -1)
                cv2.putText(frame, f"{cfg.label}  person_count: {people_count}", (14, 32),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)

                if SHOW_DIAGNOSTIC_OVERLAY:
                    cv2.rectangle(frame, (8, 48), (360, 78), (0, 0, 0), -1)
                    cv2.putText(frame, f"truck: {truck_count}  detect: {detect_ms:.0f}ms", (14, 70),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.55, (180, 255, 180), 2)

                    # "off" states it plainly rather than showing a reassuring 0.
                    jc_text = f"jerrycan: {jerrycan_count}" if jerrycan_enabled else "jerrycan: off (no model)"
                    jc_colour = (0, 0, 255) if (jerrycan_enabled and jerrycan_count > 0) else (180, 180, 180)
                    cv2.rectangle(frame, (8, 82), (360, 112), (0, 0, 0), -1)
                    cv2.putText(frame, jc_text, (14, 104),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.55, jc_colour, 2)

                if save_frame_trigger and data is not None:
                    last_frame_saved_at = now
                    ts = time.strftime("%Y%m%d_%H%M%S")
                    img_filename = f"deteksi_{ts}_count_{people_count}.jpg"
                    # Date resolved per save, not once at process start — an
                    # always-on service runs for days, and the old code kept
                    # filing every frame under the day it happened to boot on.
                    date_str = time.strftime("%Y-%m-%d")
                    safe_wb = os.path.basename(cfg.save_root)
                    save_dir = os.path.join(cfg.save_root, date_str, *cfg.rel_tail.split("/"))
                    filename = os.path.join(save_dir, img_filename)
                    try:
                        os.makedirs(save_dir, exist_ok=True)
                        try:
                            os.chmod(save_dir, 0o777)
                        except Exception:
                            pass
                        # Save a downscaled, re-compressed COPY: the full-res
                        # frame at cv2's default quality was ~1.5MB a shot, which
                        # is what filled C: on 2026-09-06. update_frame() below
                        # still receives the untouched full-res frame.
                        save_frame = frame
                        if fw > SAVE_FRAME_MAX_WIDTH:
                            scale = SAVE_FRAME_MAX_WIDTH / fw
                            save_frame = cv2.resize(frame, (SAVE_FRAME_MAX_WIDTH, int(fh * scale)),
                                                    interpolation=cv2.INTER_AREA)
                        cv2.imwrite(filename, save_frame,
                                    [int(cv2.IMWRITE_JPEG_QUALITY), SAVE_FRAME_JPEG_QUALITY])
                        try:
                            os.chmod(filename, 0o666)
                        except Exception:
                            pass
                        data["saved_image"] = f"public/hasil_deteksi/{safe_wb}/{date_str}/{cfg.rel_tail}/{img_filename}"
                        _log(f"[{cfg.label}] saved frame: {filename}")
                    except Exception as e:  # noqa: BLE001
                        _log(f"[{cfg.label}] save failed: {e}")

            state.update_frame(frame)

            sleep_time = (1.0 / TARGET_FPS) - (time.time() - t0)
            if sleep_time > 0:
                time.sleep(sleep_time)
    finally:
        if cap is not None:
            cap.release()


def _open_rtsp_with_retry(srv: CameraStreamServer, cfg: CameraConfig, state: StreamState):
    """Keep retrying an unavailable camera until the server is asked to stop."""
    delay = 2.0
    while not srv.stop_event.is_set():
        cap = _open_rtsp(cfg)
        if cap is not None:
            state.set_error(None)
            _log(f"[{cfg.label}] RTSP stream connected.")
            return cap

        state.set_error("RTSP feed unavailable; retrying.")
        _log(f"[{cfg.label}] RTSP feed unavailable; retrying in {delay:.0f}s.")
        if srv.stop_event.wait(delay):
            break
        delay = min(delay * 2, 30.0)
    return None


class MjpegStreamingHandler(server.BaseHTTPRequestHandler):
    server_version = "CctvTes/2.0"
    protocol_version = "HTTP/1.1"

    @property
    def app(self) -> CameraStreamServer:
        return self.server.app

    def do_GET(self):
        path = self.path.split("?", 1)[0]

        if path == "/health" or path.startswith("/health"):
            self._handle_health()
            return

        if path.startswith("/stream/") and path.endswith(".mjpg"):
            label = path[len("/stream/"):-len(".mjpg")]
            self._handle_stream(label)
            return

        if path.startswith("/shutdown"):
            self._handle_shutdown()
            return

        self.send_error(404, "Not Found")

    def _write_json(self, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_health(self):
        self.app.touch_activity()
        self._write_json(self.app.snapshot())

    def _handle_shutdown(self):
        self.app.touch_activity()
        self._write_json({"success": True, "message": "Shutting down CCTV stream server"})
        threading.Thread(target=self.server.request_shutdown, daemon=True).start()

    def _handle_stream(self, label: str):
        state = self.app.states.get(label)
        if state is None:
            self.send_error(404, f"Unknown camera '{label}'")
            return

        self.app.touch_activity()
        self.send_response(200)
        self.send_header("Age", "0")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Connection", "close")
        self.send_header("Content-Type", f"multipart/x-mixed-replace; boundary={STREAM_BOUNDARY}")
        self.end_headers()

        try:
            current = state.current_frame()
            last_generation = state.current_generation()
            if current is not None:
                frame, last_generation = current
                self._write_frame(frame)
            while not self.app.stop_event.is_set():
                current = state.wait_for_new_frame(last_generation, timeout=1.0)
                if current is None:
                    continue
                frame, last_generation = current
                self.app.touch_activity()
                self._write_frame(frame)
                time.sleep(max(0.01, 1.0 / max(1, TARGET_FPS)))
        except (BrokenPipeError, ConnectionResetError):
            return

    def _write_frame(self, frame: bytes):
        self.wfile.write(f"--{STREAM_BOUNDARY}\r\n".encode("utf-8"))
        self.wfile.write(b"Content-Type: image/jpeg\r\n")
        self.wfile.write(f"Content-Length: {len(frame)}\r\n\r\n".encode("utf-8"))
        self.wfile.write(frame)
        self.wfile.write(b"\r\n")

    def log_message(self, fmt, *args):
        return


class ThreadedHTTPServer(ThreadingMixIn, server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def request_shutdown(self):
        self.app.stop()
        self.shutdown()


def _under_evidence_dir(path: str) -> bool:
    """True when any directory in `path` is literally named `evidence`."""
    return "evidence" in os.path.normpath(path).replace("\\", "/").split("/")


def reap_old_frames(root: str, retention_seconds: float, now: float, dry_run: bool = False) -> tuple[int, int]:
    """Delete saved evidence frames under `root` older than `retention_seconds`.

    Nothing deleted these before 2026-09-06, when they filled C: to 0 bytes
    free. Only `deteksi_*.jpg` is touched, and never anything under a directory
    named `evidence` — that is where the site API copies the ~6 frames a session
    actually points at, and those must outlive the retention window so a manager
    can still see the proof. Returns (deleted_count, deleted_bytes); every error
    is logged and swallowed, so the reaper thread can never take the process down.
    """
    cutoff = now - retention_seconds
    deleted_count = 0
    deleted_bytes = 0

    for dirpath, dirnames, filenames in os.walk(root):
        if _under_evidence_dir(dirpath):
            dirnames[:] = []  # don't descend into evidence at all
            continue
        for name in filenames:
            if not fnmatch.fnmatch(name, "deteksi_*.jpg"):
                continue
            full = os.path.join(dirpath, name)
            try:
                stat = os.stat(full)
                if stat.st_mtime >= cutoff:
                    continue
                if not dry_run:
                    os.remove(full)
                deleted_count += 1
                deleted_bytes += stat.st_size
            except Exception as e:  # noqa: BLE001
                _log(f"[reaper] could not delete {full}: {e}")

    # Bottom-up second pass so a station/date tree that has been fully reaped
    # doesn't leave thousands of empty date folders behind. `root` itself stays.
    for dirpath, dirnames, filenames in os.walk(root, topdown=False):
        if os.path.normpath(dirpath) == os.path.normpath(root) or _under_evidence_dir(dirpath):
            continue
        try:
            if not dry_run and not os.listdir(dirpath):
                os.rmdir(dirpath)
        except Exception as e:  # noqa: BLE001
            _log(f"[reaper] could not remove dir {dirpath}: {e}")

    return deleted_count, deleted_bytes


def reap_old_evidence(evidence_root: str, retention_seconds: float, now: float, dry_run: bool = False) -> tuple[int, int]:
    """Delete evidence copies under `evidence_root` older than `retention_seconds`.

    The counterpart to reap_old_frames: those keep the filler frames for hours,
    this keeps the frames a session actually points at for months. Every `.jpg`
    is fair game here (not just `deteksi_*.jpg`) because the first migration
    wrote unprefixed names too, and everything under this tree is evidence by
    definition. Returns (deleted_count, deleted_bytes); every error is logged and
    swallowed, so the reaper thread can never take the process down.
    """
    # Nothing has been copied here yet on a fresh station — not an error.
    if not os.path.isdir(evidence_root):
        return 0, 0

    cutoff = now - retention_seconds
    deleted_count = 0
    deleted_bytes = 0

    for dirpath, dirnames, filenames in os.walk(evidence_root):
        for name in filenames:
            if not name.lower().endswith(".jpg"):
                continue
            full = os.path.join(dirpath, name)
            try:
                stat = os.stat(full)
                if stat.st_mtime >= cutoff:
                    continue
                if not dry_run:
                    os.remove(full)
                deleted_count += 1
                deleted_bytes += stat.st_size
            except Exception as e:  # noqa: BLE001
                _log(f"[reaper] could not delete {full}: {e}")

    # Bottom-up second pass so fully reaped per-registration folders don't pile
    # up empty. `evidence_root` itself stays — the site API copies into it.
    for dirpath, dirnames, filenames in os.walk(evidence_root, topdown=False):
        if os.path.normpath(dirpath) == os.path.normpath(evidence_root):
            continue
        try:
            if not dry_run and not os.listdir(dirpath):
                os.rmdir(dirpath)
        except Exception as e:  # noqa: BLE001
            _log(f"[reaper] could not remove dir {dirpath}: {e}")

    return deleted_count, deleted_bytes


def serve_mjpeg(host: str, port: int, idle_timeout_seconds: int, max_runtime_seconds: int, srv: CameraStreamServer):
    srv.start()

    httpd = ThreadedHTTPServer((host, port), MjpegStreamingHandler)
    httpd.app = srv

    def shutdown_handler(signum, frame):
        _log(f"[server] Received signal {signum}, shutting down...")
        srv.stop()
        httpd.shutdown()

    signal.signal(signal.SIGINT, shutdown_handler)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, shutdown_handler)

    labels = ", ".join(c.label for c in srv.cameras)
    _log(f"[server] Serving {len(srv.cameras)} camera(s) [{labels}] on http://{host}:{port}")
    _log(f"[server] Per-camera MJPEG at /stream/<label>.mjpg ; combined /health ; /shutdown")

    def idle_watchdog():
        while not srv.stop_event.is_set():
            now_ts = time.time()
            if max_runtime_seconds > 0 and (now_ts - srv.started_at) >= max_runtime_seconds:
                _log(f"[server] Max runtime {max_runtime_seconds}s reached, shutting down...")
                httpd.request_shutdown()
                return
            if idle_timeout_seconds > 0 and (now_ts - srv.activity_at()) >= idle_timeout_seconds:
                _log(f"[server] Idle timeout {idle_timeout_seconds}s reached, shutting down...")
                httpd.request_shutdown()
                return
            time.sleep(1.0)

    watchdog_thread = threading.Thread(target=idle_watchdog, daemon=True)
    watchdog_thread.start()

    # Every camera in this process belongs to one weighbridge station, so a
    # single root covers them all — and only that station's root is reaped,
    # since each NSSM service owns exactly one. Added after 2026-09-06, when
    # never-deleted frames filled C:.
    reaper_root = srv.cameras[0].save_root if srv.cameras else None

    def frame_reaper():
        retention_seconds = SAVE_FRAME_RETENTION_HOURS * 3600
        while not srv.stop_event.is_set():
            deleted, freed = reap_old_frames(reaper_root, retention_seconds, time.time())
            _log(f"[reaper] deleted {deleted} files, {freed / (1024 * 1024):.1f} MB under {reaper_root}")
            # The station root is ".../hasil_deteksi/<wb>", so its parent holds
            # the one `evidence` dir every station shares. All three services
            # therefore reap it — that is fine, deleting by mtime is idempotent
            # and whoever gets there first just leaves less for the others.
            evidence_root = os.path.join(os.path.dirname(reaper_root), "evidence")
            ev_deleted, ev_freed = reap_old_evidence(evidence_root, EVIDENCE_RETENTION_DAYS * 86400, time.time())
            _log(f"[reaper] evidence: deleted {ev_deleted} files, {ev_freed / (1024 * 1024):.1f} MB under {evidence_root}")
            # Slept a second at a time so a shutdown isn't waited out.
            for _ in range(SAVE_FRAME_REAP_EVERY_SECONDS):
                if srv.stop_event.is_set():
                    return
                time.sleep(1.0)

    if reaper_root:
        threading.Thread(target=frame_reaper, daemon=True).start()

    try:
        httpd.serve_forever(poll_interval=0.5)
    finally:
        srv.stop()
        httpd.server_close()
        watchdog_thread.join(timeout=2.0)
        for t in srv.threads:
            t.join(timeout=2.0)


def detect_once(srv: CameraStreamServer, timeout_seconds: float):
    """One-off detection: run every camera for ~timeout, then print the combined
    per-camera detection logs as JSON (consumed by the site API detect endpoint)."""
    srv.start()
    time.sleep(max(1.0, timeout_seconds))
    srv.stop()
    for t in srv.threads:
        t.join(timeout=2.0)

    result = {label: state.snapshot()["detection_log"] for label, state in srv.states.items()}
    print(json.dumps(result, indent=2))
    return result


def _sanitize_segment(raw: str, fallback: str) -> str:
    cleaned = "".join(c if (c.isalnum() or c in "_-") else "_" for c in str(raw).lower())
    return cleaned or fallback


def parse_cameras(raw: str, user: str, password: str, *, wb_station, commodity, gate, gate_pass) -> list:
    """Parse --cameras 'label=ip,label=ip' into CameraConfig objects, each sharing
    the station save root and carrying its own tail below the date folder."""
    safe_wb = _sanitize_segment(wb_station, "no_wbstation")
    safe_commodity = _sanitize_segment(commodity, "general")
    safe_gate = _sanitize_segment(gate, "in")
    safe_pass = _sanitize_segment(gate_pass, "no_gate_pass")

    # In Docker WORKDIR is /app (cctvtes.py at /app/cctvtes.py) → SCRIPT_DIR=/app,
    # ROOT_DIR=/ → frames save under /public/hasil_deteksi, which is the path
    # the site API mounts the host's public/hasil_deteksi onto. Outside Docker the
    # parent of cctv/ is apps/site/api, which is also correct.
    script_dir = os.path.dirname(os.path.abspath(__file__))
    root_dir = os.path.dirname(script_dir)

    # Only the station root is created here. The dated leaf below it is made at
    # save time instead, because the date has to be re-read per frame — see
    # CameraConfig.save_root.
    save_root = os.path.join(root_dir, "public", "hasil_deteksi", safe_wb)
    os.makedirs(save_root, exist_ok=True)
    try:
        os.chmod(save_root, 0o777)
    except Exception:
        pass

    cameras = []
    for chunk in str(raw).split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        if "=" in chunk:
            label, ip = chunk.split("=", 1)
        else:
            label, ip = "main", chunk
        label = _sanitize_segment(label, "main")
        ip = ip.strip()
        if not ip:
            continue

        rel_tail = f"{safe_commodity}/{safe_pass}/{safe_gate}/{label}"

        cameras.append(CameraConfig(label, ip, user, password, save_root, rel_tail,
                                    perimeter_key=f"{safe_wb}:{label}"))

    return cameras


def parse_args():
    parser = argparse.ArgumentParser(description="Run multi-camera Hikvision CCTV detection / MJPEG streaming.")
    parser.add_argument("--mode", choices=["detect", "serve"], default="serve",
                        help="detect: run once and print per-camera detection JSON; serve: expose MJPEG streams.")
    parser.add_argument("--timeout", type=float, default=10, help="Timeout in seconds for detect mode.")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind the MJPEG server.")
    parser.add_argument("--port", type=int, default=8765, help="Port to bind the MJPEG server.")
    parser.add_argument("--idle-timeout", type=int, default=45, help="Stop the server after this many idle seconds.")
    parser.add_argument("--max-runtime", type=int, default=180, help="Stop the server after this many total seconds.")
    parser.add_argument("--commodity", default="general", help="Commodity type for folder grouping.")
    parser.add_argument("--gate-type", default="in", help="Gate type (in/out) for folder grouping.")
    parser.add_argument("--gate-pass-number", default="in", help="Gate pass number for folder grouping.")
    parser.add_argument("--cameras", required=True,
                        help="Comma-separated label=ip pairs, e.g. side_a=192.168.0.64,side_b=192.168.0.65")
    parser.add_argument("--rtsp-user", default=None, help="RTSP username applied to all cameras.")
    parser.add_argument("--rtsp-password", default=None, help="RTSP password applied to all cameras.")
    parser.add_argument("--wb-station", default="no_wbstation", help="wb station for folder grouping.")
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()

    user = args.rtsp_user or DEFAULT_USER
    password = args.rtsp_password or DEFAULT_PASSWORD

    cameras = parse_cameras(
        args.cameras,
        user,
        password,
        wb_station=args.wb_station,
        commodity=args.commodity,
        gate=args.gate_type,
        gate_pass=args.gate_pass_number,
    )

    if not cameras:
        _log("[fatal] No cameras parsed from --cameras.")
        sys.exit(2)

    stream_server = CameraStreamServer(cameras)

    if args.mode == "serve":
        serve_mjpeg(args.host, args.port, args.idle_timeout, args.max_runtime, stream_server)
    else:
        detect_once(stream_server, args.timeout)
