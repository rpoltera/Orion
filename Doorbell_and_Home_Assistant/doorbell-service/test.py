"""Test the doorbell service on a spare machine with a stand-in Home Assistant. Run in the folder holding the files."""
import json, os, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

JPEG = b"\xff\xd8stand-in-picture\xff\xd9"
states = {"binary_sensor.door_person": "off", "event.door_package": "2020-01-01T00:00:00.000+00:00", "camera.door": "idle"}


class HA(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers["Authorization"] != "Bearer stand-in-key":
            self.send_response(401); self.end_headers(); return
        if self.path.startswith("/api/camera_proxy/camera.door"):
            body = JPEG
        elif self.path == "/api/states":
            body = json.dumps([{"entity_id": k, "state": v, "attributes": {}} for k, v in states.items()]).encode()
        else:
            body = json.dumps({"state": states[self.path.rsplit("/", 1)[1]]}).encode()
        self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def log_message(self, *a):
        pass


accounts = [True]


class Others(BaseHTTPRequestHandler):
    """Stands in for Orion's device list and for a Roku."""
    def do_DELETE(self):
        code = {"Bearer " + "a" * 64: 404, "Bearer " + "b" * 64: 403}.get(self.headers["Authorization"], 401)
        self.send_response(code); self.send_header("Content-Length", "0"); self.end_headers()

    def do_GET(self):
        if self.path == "/api/setup/status":
            body = json.dumps({"needsSetup": not accounts[0]}).encode()
        elif self.path == "/devices":
            agents = {"192.0.2.1": "Mozilla/5.0 (Linux; Android 11; Formuler Z11 Pro MAX Build/RVC; wv) Chrome/1", "192.0.2.2": "Roku/DVP-16.0",
                      "192.0.2.3": "Mozilla/5.0 (Windows NT 10.0) Chrome/1", "192.0.2.4": "Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/1", "127.0.0.9": "Roku/DVP-1"}
            body = json.dumps({"devices": [{"ip": ip, "userAgent": a, "name": "", "lastSeen": 1796000000000} for ip, a in agents.items()]}).encode()
        elif self.path == "/query/device-info":
            body = b"<device-info><user-device-name>Den &amp; TV</user-device-name><model-name>Roku Ultra</model-name></device-info>"
        else:
            body = b"<apps><app id='dev' type='appl'>Orion</app></apps>"
        self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def log_message(self, *a):
        pass


others = ThreadingHTTPServer(("0.0.0.0", 0), Others)
threading.Thread(target=others.serve_forever, daemon=True).start()
ha = ThreadingHTTPServer(("127.0.0.1", 0), HA)
threading.Thread(target=ha.serve_forever, daemon=True).start()
work = tempfile.mkdtemp()
env = dict(os.environ, DOORBELL_DIR=work, PORT="39317", ORION_DEVICES="http://127.0.0.1:%d/devices" % others.server_port, ROKU_PORT=str(others.server_port), ORION_API="http://127.0.0.1:%d/api" % others.server_port)
service = subprocess.Popen([sys.executable, "receiver.py"], env=env)
BASE = "http://127.0.0.1:39317"
session = ""


def call(path, body=None, headers=None, raw=False):
    h = dict({"X-Orion-Token": session}, **(headers or {}))
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h.setdefault("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + path, data, h), timeout=15) as r:
            content = r.read()
            return r.status, content if raw or not content else json.loads(content)
    except urllib.error.HTTPError as e:
        return e.code, None


def check(label, ok):
    print(("ok    " if ok else "FAIL  ") + label)
    if not ok:
        service.kill(); sys.exit(1)


try:
    time.sleep(1.5)
    check("log health still answers", call("/boxlog/health")[0] == 200)
    check("settings page served", b"Orion doorbell" in call("/doorbell", raw=True)[1])
    check("settings need an Orion sign-in", call("/doorbell/api/config")[0] == 401 and call("/doorbell/api/status")[1]["access"] == "signin")
    check("made-up token refused", call("/doorbell/api/config", headers={"X-Orion-Token": "c" * 64})[0] == 401)
    check("ordinary Orion user refused", call("/doorbell/api/config", headers={"X-Orion-Token": "b" * 64})[0] == 403)
    check("Home Assistant page served", b"Add Orion to Home Assistant" in call("/doorbell/home-assistant", raw=True)[1])
    accounts[0] = False
    check("no Orion accounts: no sign-in needed", call("/doorbell/api/config")[0] == 200)
    check("no Orion accounts: refused under a stranger's web name", call("/doorbell/api/config", headers={"Host": "evil.example.com"})[0] == 403)
    accounts[0] = True
    session = "a" * 64
    check("Orion administrator gets in", call("/doorbell/api/config")[0] == 200)
    check("non-JSON post refused", call("/doorbell/api/config", {"name": "x"}, {"Content-Type": "text/plain"})[0] == 415)
    settings = {"ha_url": "127.0.0.1:%d" % ha.server_port, "ha_token": "stand-in-key", "camera": "camera.door",
                "person": "binary_sensor.door_person", "package": "event.door_package", "seconds": 5, "cooldown": 0}
    check("settings save", call("/doorbell/api/config", settings)[0] == 200)
    c = call("/doorbell/api/config")[1]
    check("keys are never shown again", "ha_token" not in c and c["has_ha_token"])
    d = call("/doorbell/api/devices")[1]
    check("devices listed", d["cameras"][0][0] == "camera.door" and len(d["sensors"]) == 2)
    check("camera picture check", call("/doorbell/api/picture")[0] == 200)
    time.sleep(3)
    check("quiet while nothing happens (old package time ignored)", call("/doorbell/state")[1]["alert"] is None)
    states["binary_sensor.door_person"] = "on"
    time.sleep(3)
    check("an unticked TV gets nothing", call("/doorbell/state")[1]["alert"] is None)
    me = [t for t in call("/doorbell/api/tvs")[1]["tvs"] if t["ip"] == "127.0.0.1"]
    check("a TV that asked is listed, unticked", len(me) == 1 and not me[0]["on"])
    call("/doorbell/api/config", {"tvs": [{"ip": "127.0.0.1", "name": "Test TV", "on": True}]})
    a = call("/doorbell/state")[1]["alert"]
    check("a ticked TV gets the alert", bool(a) and a["label"] == "Person at the door" and a["picture"])
    check("picture served for the alert", call("/doorbell/snapshot?id=" + a["id"], raw=True) == (200, JPEG))
    tvs = {t["ip"]: t for t in call("/doorbell/api/tvs")[1]["tvs"]}
    check("Android, Roku and webOS listed; computers not", {"192.0.2.1", "192.0.2.2", "192.0.2.4"} <= set(tvs) and "192.0.2.3" not in tvs)
    check("Android Orion app can show it, Roku and webOS not yet", tvs["192.0.2.1"]["ready"] and tvs["192.0.2.2"]["ready"] is False and tvs["192.0.2.4"]["ready"] is False)
    check("Roku named and Orion found on it", tvs["127.0.0.9"]["name"] == "Den & TV" if "127.0.0.9" in tvs else False)
    check("Find TVs finds the stand-in Roku", call("/doorbell/api/scan", {})[1]["rokus"] >= 1)
    call("/doorbell/state?app=roku-doorbell", headers={"User-Agent": "Roku/DVP-16.0"})
    mine = {t["ip"]: t for t in call("/doorbell/api/tvs")[1]["tvs"]}["127.0.0.1"]
    check("a Roku running the new Orion app can show it", mine["ready"] is True and mine["what"].startswith("Roku") and mine["on"])
    call("/doorbell/api/config", {"tvs": [{"ip": "127.0.0.1", "name": "Test TV", "on": True}]})
    mine = {t["ip"]: t for t in call("/doorbell/api/tvs")[1]["tvs"]}["127.0.0.1"]
    check("and still can after the page saves", mine["ready"] is True)
    check("browser pop-up script served", b"orion-doorbell" in call("/doorbell/web.js", raw=True)[1])
    call("/doorbell/state?app=orion-web", headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/1"})
    mine = {t["ip"]: t for t in call("/doorbell/api/tvs")[1]["tvs"]}["127.0.0.1"]
    check("a web browser running Orion can show it", mine["ready"] is True and mine["what"].startswith("Web browser"))
    check("bad address refused", call("/doorbell/api/config", {"tvs": [{"ip": "x"}]})[0] == 400)
    check("no picture without the alert id", call("/doorbell/snapshot?id=wrong")[0] == 404)
    states["event.door_package"] = time.strftime("%Y-%m-%dT%H:%M:%S.000+00:00", time.gmtime())
    time.sleep(3)
    check("package takes over the label", call("/doorbell/state")[1]["alert"]["label"] == "Package delivery")
    time.sleep(7)
    check("alert ends by itself", call("/doorbell/state")[1]["alert"] is None)
    check("picture gone afterwards", call("/doorbell/snapshot?id=" + a["id"])[0] == 404)
    key = call("/doorbell/api/config")[1]["hook_key"]
    check("web trigger with wrong key refused", call("/doorbell/hook/wrong?type=ring")[0] == 403)
    check("web trigger works", call("/doorbell/hook/%s?type=ring" % key)[1] == {"showing": True})
    check("phone sees the alert", call("/doorbell/state?for=phone")[1]["alert"]["kind"] == "ring")
    call("/doorbell/api/config", {"phone": False})
    check("phone switch off hides it from the phone only", call("/doorbell/state?for=phone")[1]["alert"] is None and call("/doorbell/state")[1]["alert"] is not None)
    with urllib.request.urlopen(urllib.request.Request(BASE + "/doorbell", headers={"Host": "192.168.1.10:3003"})) as page:
        check("only Orion may frame the settings page", page.headers["Content-Security-Policy"] == "frame-ancestors 'self' http://192.168.1.10:3001")
    check("blocked through a tunnel", call("/doorbell/state", headers={"Cf-Connecting-Ip": "203.0.113.9"})[0] == 403)
    call("/doorbell/api/config", {"ha_url": "127.0.0.1:1"})
    check("key dropped when the address changes", not call("/doorbell/api/config")[1]["has_ha_token"])
    check("config readable by owner only", os.stat(work + "/config.json").st_mode & 0o077 == 0)
    key = {"X-Orion-Key": call("/doorbell/api/config")[1]["ha_key"]}
    check("integration refused without the key", call("/doorbell/ha/tvs")[0] == 403 and call("/doorbell/ha/alert", {}, {"X-Orion-Key": "nope"})[0] == 403)
    listed = call("/doorbell/ha/tvs", headers=key)[1]
    check("integration lists the TVs", {"192.0.2.1", "192.0.2.2"} <= {t["ip"] for t in listed["tvs"]})
    check("page can tell Home Assistant is connected", call("/doorbell/api/config")[1]["integration_seen"] < 30)
    time.sleep(8)
    call("/doorbell/api/config", {"enabled": True, "tv": True, "phone": True})
    r = call("/doorbell/ha/alert", {"kind": "ring"}, key)[1]
    check("no doorbell from Home Assistant while the simple one is on", r["showing"] is False)
    call("/doorbell/api/config", {"enabled": False, "tvs": [{"ip": "127.0.0.1", "name": "Test TV", "on": True}]})
    r = call("/doorbell/ha/alert", {"kind": "ring", "tvs": ["192.0.2.1"], "seconds": 15, "phone": False}, key)[1]
    check("Home Assistant alert starts", r["showing"] and r["tvs"] == ["192.0.2.1"])
    check("a TV it did not name gets nothing, even if ticked", call("/doorbell/state")[1]["alert"] is None)
    check("phone left out when asked", call("/doorbell/state?for=phone")[1]["alert"] is None)
    r = call("/doorbell/ha/alert", {"kind": "notice", "label": "Washer finished", "seconds": 15}, key)[1]
    a = call("/doorbell/state")[1]["alert"]
    check("no TVs named means the ticked ones", r["tvs"] == ["127.0.0.1"] and a["label"] == "Washer finished" and not a["picture"])
    def frame(ident, data):
        req = urllib.request.Request(BASE + "/doorbell/ha/frame?id=" + ident, data, dict(key, **{"Content-Type": "image/jpeg"}))
        try:
            return urllib.request.urlopen(req, timeout=5).status
        except urllib.error.HTTPError as e:
            return e.code
    check("pictures accepted for the alert", frame(a["id"], JPEG) == 200 and call("/doorbell/snapshot?id=" + a["id"], raw=True) == (200, JPEG))
    check("wrong alert or non-picture refused", frame("wrong", JPEG) == 404 and frame(a["id"], b"hello") == 400)
    check("playing TV reported", [t for t in call("/doorbell/ha/tvs", headers=key)[1]["tvs"] if t["ip"] == "127.0.0.1"] != [])
    check("bad TV list refused", call("/doorbell/ha/alert", {"tvs": ["x"]}, key)[0] == 400)
    call("/doorbell/ha/alert", {"kind": "notice", "seconds": 15}, key)
    check("no pause unless chosen", call("/doorbell/state")[1]["alert"]["pause"] is False)
    call("/doorbell/ha/alert", {"kind": "notice", "tvs": ["127.0.0.1"], "pause": ["127.0.0.1"], "seconds": 15}, key)
    check("Home Assistant can pause a TV", call("/doorbell/state")[1]["alert"]["pause"] is True and call("/doorbell/state?for=phone")[1]["alert"]["pause"] is False)
    r = call("/doorbell/ha/alert", {"kind": "notice", "tvs": ["192.0.2.1"], "pause": ["127.0.0.1"], "seconds": 5}, key)[1]
    check("a TV not shown is never paused", r["pause"] == [])
    time.sleep(6)
    call("/doorbell/api/config", {"enabled": True, "cooldown": 0, "tvs": [{"ip": "127.0.0.1", "name": "Test TV", "on": True, "pause": True}]})
    call("/doorbell/api/test", {})
    check("Orion pause choice applies to the simple doorbell", call("/doorbell/state")[1]["alert"]["pause"] is True)
    call("/doorbell/api/config", {"tvs": [{"ip": "127.0.0.1", "name": "Test TV", "on": True, "pause": False}]})
    check("and keeps playing when unticked", call("/doorbell/state")[1]["alert"]["pause"] is False)
    log = urllib.request.Request(BASE + "/boxlog", b"not a list", {"Content-Type": "text/plain"})
    try:
        status = urllib.request.urlopen(log, timeout=5).status
    except urllib.error.HTTPError as e:
        status = e.code
    check("log upload still checked as before", status == 400)
    print("ALL PASSED")
finally:
    service.kill()
