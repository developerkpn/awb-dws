"""
Perimeter calibration tool — drag a polygon over a live camera and get its coordinates.

Companion to cctvtes.py. Opens ONE camera's RTSP stream, serves a page with the
live frame and a draggable polygon on top, and prints the normalised points in
the exact form CAMERA_PERIMETERS expects. Paste the emitted line into cctvtes.py.

    python perimeter_tool.py --camera 192.168.1.64 --key wb1:side_a
    # open http://127.0.0.1:8799 , drag the handles, hit Copy

Points are normalised (0.0-1.0 of frame width/height) so they stay correct if the
stream resolution changes. This tool only reads the camera; it writes nothing.
"""

import argparse
import json
import sys
import threading
import time
from http import server
from socketserver import ThreadingMixIn
from typing import Optional

import cv2

# Reuse the streamer's RTSP/decoding behaviour so what you calibrate against is
# framed identically to what detection sees.
from cctvtes import (
    CameraConfig,
    DEFAULT_PASSWORD,
    DEFAULT_USER,
    RTSP_STREAM_ID,
    STREAM_BOUNDARY,
    _encode_jpeg,
    _log,
    _open_rtsp,
    _read_frame,
)

# Starting shape when a key has no perimeter yet — a centred rectangle the
# operator drags into place.
DEFAULT_POINTS = [[0.15, 0.25], [0.85, 0.25], [0.85, 0.75], [0.15, 0.75]]

PAGE = """<!doctype html>
<title>Perimeter calibration - __KEY__</title>
<style>
  body { margin:0; background:#14110f; color:#f2eee9; font:14px/1.5 system-ui,sans-serif; }
  header { padding:12px 16px; background:#A13E34; color:#fff; }
  header b { font-size:16px; }
  #wrap { position:relative; display:inline-block; margin:16px; }
  #shot { display:block; max-width:100%; }
  #ov { position:absolute; inset:0; cursor:crosshair; }
  #bar { margin:0 16px 16px; display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  button { background:#A13E34; color:#fff; border:0; padding:8px 14px; border-radius:6px; cursor:pointer; }
  button.ghost { background:#3a3330; }
  code { display:block; margin:12px 16px; padding:12px; background:#000; border-radius:6px;
         white-space:pre-wrap; word-break:break-all; color:#8fd98f; }
</style>
<header>
  <b>Perimeter calibration</b> — key <code style="display:inline;padding:2px 6px">__KEY__</code>
  · drag the white handles onto the truck bay
</header>
<div id="wrap">
  <img id="shot">
  <canvas id="ov"></canvas>
</div>
<div id="bar">
  <button id="add">+ Add point</button>
  <button id="del" class="ghost">- Remove last</button>
  <button id="reset" class="ghost">Reset</button>
  <button id="copy">Copy line for cctvtes.py</button>
</div>
<code id="out"></code>
<script>
const img = document.getElementById('shot'), ov = document.getElementById('ov'),
      ctx = ov.getContext('2d'), out = document.getElementById('out');
let pts = __POINTS__, drag = -1;

function fit() {
  ov.width = img.clientWidth; ov.height = img.clientHeight;
  ov.style.width = img.clientWidth + 'px'; ov.style.height = img.clientHeight + 'px';
  draw();
}
function draw() {
  const w = ov.width, h = ov.height;
  ctx.clearRect(0, 0, w, h);
  if (pts.length > 2) {
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p[0]*w, p[1]*h) : ctx.moveTo(p[0]*w, p[1]*h));
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,0,.15)'; ctx.fill();
    ctx.strokeStyle = '#ff0'; ctx.lineWidth = 2; ctx.stroke();
  }
  pts.forEach((p, i) => {
    ctx.beginPath(); ctx.arc(p[0]*w, p[1]*h, 7, 0, 7);
    ctx.fillStyle = i === drag ? '#A13E34' : '#fff'; ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
  });
  const body = pts.map(p => '(' + p[0].toFixed(4) + ', ' + p[1].toFixed(4) + ')').join(', ');
  out.textContent = '"__KEY__": [' + body + '],';
}
function at(e) {
  const r = ov.getBoundingClientRect();
  return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
}
ov.addEventListener('pointerdown', e => {
  const [x, y] = at(e);
  let best = -1, bd = 1e9;
  pts.forEach((p, i) => {
    const d = Math.hypot((p[0]-x) * ov.width, (p[1]-y) * ov.height);
    if (d < bd) { bd = d; best = i; }
  });
  if (bd < 16) { drag = best; ov.setPointerCapture(e.pointerId); draw(); }
});
ov.addEventListener('pointermove', e => {
  if (drag < 0) return;
  const [x, y] = at(e);
  pts[drag] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
  draw();
});
ov.addEventListener('pointerup', () => { drag = -1; draw(); });

document.getElementById('add').onclick = () => {
  const a = pts[pts.length-1], b = pts[0];
  pts.push([(a[0]+b[0])/2, (a[1]+b[1])/2]); draw();
};
document.getElementById('del').onclick = () => { if (pts.length > 3) pts.pop(); draw(); };
document.getElementById('reset').onclick = () => { pts = __POINTS__; draw(); };
document.getElementById('copy').onclick = () => {
  navigator.clipboard.writeText(out.textContent);
  const b = document.getElementById('copy'); b.textContent = 'Copied';
  setTimeout(() => b.textContent = 'Copy line for cctvtes.py', 1200);
};
img.addEventListener('load', fit);
img.addEventListener('error', () => {
  out.textContent = 'Stream failed to load — check the browser console / network tab for the request URL and status.';
});
window.addEventListener('resize', fit);
// Set here, not in the static HTML: when this page is reached through a
// reverse proxy subpath (e.g. /cctv-stream/8799/), a relative "stream.mjpg"
// only resolves correctly if the address bar happens to end in "/" — browsers
// don't reliably normalise that. Deriving it from the CURRENT path's own
// directory removes the ambiguity entirely.
img.src = location.pathname.replace(/[^/]*$/, '') + 'stream.mjpg';
setTimeout(fit, 400);
</script>
"""


class FrameHolder:
    """Latest JPEG from the camera, shared with the HTTP handler."""

    def __init__(self):
        self.lock = threading.Lock()
        self.jpeg: Optional[bytes] = None
        self.ready = threading.Event()
        self.stop = threading.Event()

    def set(self, jpeg: bytes):
        with self.lock:
            self.jpeg = jpeg
        self.ready.set()

    def get(self) -> Optional[bytes]:
        self.ready.wait(timeout=2.0)
        with self.lock:
            return self.jpeg


def capture_loop(cfg: CameraConfig, holder: FrameHolder):
    cap = _open_rtsp(cfg)
    if cap is None:
        _log(f"[{cfg.label}] could not open RTSP — check the IP, credentials and that the camera is powered.")
        holder.stop.set()
        return
    _log(f"[{cfg.label}] stream open")
    try:
        while not holder.stop.is_set():
            ok, frame = _read_frame(cap)
            if not ok or frame is None:
                time.sleep(0.5)
                cap.release()
                cap = _open_rtsp(cfg)
                if cap is None:
                    holder.stop.set()
                    return
                continue
            jpeg = _encode_jpeg(frame)
            if jpeg:
                holder.set(jpeg)
            time.sleep(1.0 / 12)
    finally:
        cap.release()


def make_handler(holder: FrameHolder, key: str, points):
    page = (PAGE.replace("__KEY__", key)
                .replace("__POINTS__", json.dumps(points)))

    class Handler(server.BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            if self.path.startswith("/stream"):
                self.send_response(200)
                self.send_header("Content-Type",
                                 f"multipart/x-mixed-replace; boundary={STREAM_BOUNDARY}")
                self.end_headers()
                try:
                    while not holder.stop.is_set():
                        jpeg = holder.get()
                        if not jpeg:
                            break
                        self.wfile.write(f"--{STREAM_BOUNDARY}\r\n".encode())
                        self.send_header("Content-Type", "image/jpeg")
                        self.send_header("Content-Length", str(len(jpeg)))
                        self.end_headers()
                        self.wfile.write(jpeg)
                        self.wfile.write(b"\r\n")
                        time.sleep(1.0 / 12)
                except (BrokenPipeError, ConnectionResetError):
                    pass
                return

            body = page.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return Handler


class ThreadedHTTP(ThreadingMixIn, server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    ap = argparse.ArgumentParser(description="Drag a perimeter polygon over a live camera.")
    ap.add_argument("--camera", required=True, help="Camera IP, e.g. 192.168.1.64")
    ap.add_argument("--key", required=True, help="CAMERA_PERIMETERS key, e.g. wb1:side_a")
    ap.add_argument("--rtsp-user", default=DEFAULT_USER)
    ap.add_argument("--rtsp-password", default=DEFAULT_PASSWORD)
    ap.add_argument("--stream-id", default=RTSP_STREAM_ID)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8799)
    args = ap.parse_args()

    cfg = CameraConfig(args.key.split(":")[-1], args.camera, args.rtsp_user,
                       args.rtsp_password, ".", ".", stream_id=args.stream_id)

    holder = FrameHolder()
    threading.Thread(target=capture_loop, args=(cfg, holder), daemon=True).start()

    httpd = ThreadedHTTP((args.host, args.port),
                         make_handler(holder, args.key.lower(), DEFAULT_POINTS))
    _log(f"Open http://{args.host}:{args.port}  (Ctrl-C to stop)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        holder.stop.set()
        httpd.shutdown()


if __name__ == "__main__":
    sys.exit(main())
