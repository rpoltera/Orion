#!/usr/bin/env python3
"""Receives playback logs from the Orion IPTV box app (port 3003).
Kept apart from Orion itself so logging works without restarting it."""
import json, os, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import doorbell                     # logging carries on even if this part fails
except Exception as error:
    doorbell = None
    print("doorbell not loaded:", error)

DIR = "/var/lib/orion/box-logs"
MAX_BODY = 512 * 1024
MAX_DAY = 50 * 1024 * 1024
KEEP_DAYS = 60


class Handler(BaseHTTPRequestHandler):
    timeout = 15

    def reply(self, code):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        if doorbell and self.path.startswith("/doorbell"):
            return doorbell.handle(self, "GET")
        self.reply(200 if self.path == "/boxlog/health" else 404)

    def do_POST(self):
        if doorbell and self.path.startswith("/doorbell"):
            return doorbell.handle(self, "POST")
        ip = self.client_address[0]
        if self.path != "/boxlog":
            return self.reply(404)
        if not ip.startswith(("192.168.", "10.", "127.")):
            return self.reply(403)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= MAX_BODY:
                return self.reply(413)
            entries = json.loads(self.rfile.read(length))
            assert isinstance(entries, list)
        except Exception:
            return self.reply(400)
        path = os.path.join(DIR, time.strftime("%Y-%m-%d") + ".jsonl")
        if os.path.exists(path) and os.path.getsize(path) > MAX_DAY:
            return self.reply(507)
        received = time.strftime("%Y-%m-%d %H:%M:%S")
        with open(path, "a") as f:
            for e in entries[:1000]:
                if isinstance(e, dict):
                    e.update(ip=ip, received=received)
                    f.write(json.dumps(e)[:2000] + "\n")
        cutoff = time.time() - KEEP_DAYS * 86400
        for name in os.listdir(DIR):
            old = os.path.join(DIR, name)
            if name.endswith(".jsonl") and os.path.getmtime(old) < cutoff:
                os.remove(old)
        self.reply(200)

    def log_message(self, *args):
        pass


if doorbell:
    doorbell.start()
ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", 3003))), Handler).serve_forever()
