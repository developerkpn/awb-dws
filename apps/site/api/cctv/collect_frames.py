"""
Training-frame collector for the jerrycan (dirijen) class.

Grabs stills from the weighbridge cameras and writes them straight into the
YOLO dataset's images/ folder, ready for labelling. Deliberately does NOT load
YOLO or touch the GPU — the box crashes under sustained GPU load, and collecting
data must never compete with a live CCTV validation session.

Typical use, parked next to the weighbridge for a shift:

    python collect_frames.py --wb wb3 --interval 5 --duration 3600

Then label what it caught (class 2 = jerrycan in dataset.yaml) and retrain.

Only frames that differ from the previous one are kept, so a truck-free lane
does not fill the disk with a thousand identical pictures of tarmac.
"""

import argparse
import os
import sys
import time

import cv2
import numpy as np

RTSP_STREAM_ID = "101"

# The site API .env is the single source of truth for the camera login. A hardcoded
# default once failed with "401 Unauthorized": it was not the cameras' real password.
# Order: --user/--password flag, then process env, then .env, and no guess after
# that — better to fail loudly than to hammer the cameras with a wrong login.
ENV_FILE = os.environ.get(
    "CCTV_ENV_FILE", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env")
)


def _env_file_value(key, env_file=None):
    path = env_file or ENV_FILE
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                name, _, value = line.partition("=")
                if name.strip() != key:
                    continue
                value = value.strip()
                if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                    value = value[1:-1]
                return value
    except OSError:
        return None
    return None


def _credential(key, env_file=None):
    """Process environment first, then the .env file. No hardcoded fallback."""
    return os.environ.get(key) or _env_file_value(key, env_file)

# Mirrors mst_controllers (verified 2026-08-05). Override with --cameras.
WB_CAMERAS = {
    "wb1": {"side_a": "172.16.50.205", "side_b": "172.16.50.207"},
    "wb2": {"side_a": "172.16.50.206", "side_b": "172.16.50.208"},
    "wb3": {"side_a": "172.16.50.209", "side_b": "172.16.50.210"},
}

# Mean absolute pixel difference below this = "same scene as last frame", skip.
# Low enough to keep a truck creeping forward, high enough to drop sensor noise.
SIMILARITY_THRESHOLD = 3.0


def _log(msg):
    print(msg, file=sys.stderr, flush=True)


def _rtsp_url(ip, user, password, stream_id=RTSP_STREAM_ID):
    return f"rtsp://{user}:{password}@{ip}:554/Streaming/Channels/{stream_id}"


def _open(ip, user, password):
    os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")
    cap = cv2.VideoCapture(_rtsp_url(ip, user, password), cv2.CAP_FFMPEG)
    if not cap.isOpened():
        return None
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
    return cap


def _changed(prev_small, frame):
    """True when this frame differs enough from the previous kept one."""
    small = cv2.resize(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), (160, 90))
    if prev_small is None:
        return True, small
    diff = float(np.mean(cv2.absdiff(prev_small, small)))
    return diff >= SIMILARITY_THRESHOLD, small


def collect(cameras, out_dir, interval, duration, user, password):
    os.makedirs(out_dir, exist_ok=True)

    caps, prev = {}, {}
    for label, ip in cameras.items():
        cap = _open(ip, user, password)
        if cap is None:
            _log(f"[{label}] {ip}: could not open RTSP — skipping")
            continue
        caps[label] = cap
        prev[label] = None
        _log(f"[{label}] {ip}: connected")

    if not caps:
        _log("No cameras opened. Nothing to collect.")
        return 1

    deadline = time.time() + duration if duration > 0 else None
    kept = skipped = 0

    try:
        while deadline is None or time.time() < deadline:
            for label, cap in list(caps.items()):
                ok, frame = cap.read()
                if not ok or frame is None:
                    _log(f"[{label}] read failed, reconnecting")
                    cap.release()
                    reopened = _open(cameras[label], user, password)
                    if reopened is not None:
                        caps[label] = reopened
                    continue

                changed, small = _changed(prev[label], frame)
                if not changed:
                    skipped += 1
                    continue

                prev[label] = small
                name = f"{label}_{time.strftime('%Y%m%d_%H%M%S')}_{int(time.time() * 1000) % 1000:03d}.jpg"
                cv2.imwrite(os.path.join(out_dir, name), frame)
                kept += 1
                if kept % 25 == 0:
                    _log(f"kept={kept} skipped={skipped}")

            time.sleep(max(0.1, interval))
    except KeyboardInterrupt:
        _log("interrupted")
    finally:
        for cap in caps.values():
            cap.release()

    _log(f"done: kept={kept} skipped={skipped} -> {out_dir}")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--wb", choices=sorted(WB_CAMERAS), help="capture both sides of this weighbridge")
    ap.add_argument("--cameras", help="explicit label=ip,label=ip (overrides --wb)")
    ap.add_argument("--out", default=os.path.join("dataset", "images"), help="output directory")
    ap.add_argument("--interval", type=float, default=5.0, help="seconds between grabs per camera")
    ap.add_argument("--duration", type=float, default=0, help="stop after N seconds (0 = run until Ctrl-C)")
    ap.add_argument("--user", default=None, help="default: CCTV_RTSP_USER from env or .env")
    ap.add_argument("--password", default=None, help="default: CCTV_RTSP_PASSWORD from env or .env")
    ap.add_argument("--env-file", default=None, help=f"where to read credentials from (default {ENV_FILE})")
    args = ap.parse_args()

    env_file = args.env_file or ENV_FILE
    user = args.user or _credential("CCTV_RTSP_USER", env_file)
    password = args.password or _credential("CCTV_RTSP_PASSWORD", env_file)
    if not user or not password:
        ap.error(
            "no camera credentials: pass --user/--password, or set CCTV_RTSP_USER / "
            f"CCTV_RTSP_PASSWORD in the environment or in {env_file}"
        )

    if args.cameras:
        cameras = {}
        for pair in args.cameras.split(","):
            label, _, ip = pair.partition("=")
            if not label or not ip:
                ap.error(f"bad --cameras entry: {pair!r}")
            cameras[label.strip()] = ip.strip()
    elif args.wb:
        cameras = {f"{args.wb}_{side}": ip for side, ip in WB_CAMERAS[args.wb].items()}
    else:
        ap.error("pass --wb or --cameras")

    return collect(cameras, args.out, args.interval, args.duration, user, password)


if __name__ == "__main__":
    sys.exit(main())
