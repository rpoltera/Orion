#!/usr/bin/env python3
"""Doorbell picture-in-picture for Orion. Loaded by the box log service (port 3003).

Which doorbell is used is set on the settings page, http://<orion>:3003/doorbell
  * pictures: a Home Assistant camera, or any camera's still-picture address
  * triggers: Home Assistant sensors, and/or a web address that any system can call
TV apps ask /doorbell/state while playing and show the picture while an alert is active.
The settings pages use Orion's own sign-in."""
import base64, calendar, hmac, html, json, os, re, secrets, socket, subprocess, threading, time
import urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.environ.get("DOORBELL_DIR", "/var/lib/orion/doorbell")
CONFIG = os.path.join(DIR, "config.json")
KINDS = {"ring": "Someone rang the doorbell", "package": "Package delivery", "person": "Person at the door"}
RANK = ["person", "package", "ring"]                # a later one replaces the label of an earlier one
DEFAULTS = {"enabled": True, "tv": True, "phone": True, "name": "Front door", "ha_url": "", "ha_token": "", "camera": "", "snapshot_url": "",
            "snapshot_user": "", "snapshot_password": "", "person": "", "package": "", "ring": "",
            "seconds": 20, "cooldown": 60, "hook_key": "", "ha_key": "", "tvs": []}
MAX_TVS = 60
# what Orion's own players call themselves when they can show pictures -> the kind of screen
APPS = {"roku-doorbell": "Roku", "orion-web": "Web browser"}
ORION_DEVICES = os.environ.get("ORION_DEVICES", "http://127.0.0.1:3001/api/sf/devices")
ROKU_PORT = int(os.environ.get("ROKU_PORT", 8060))
SECRETS = ("ha_token", "snapshot_password")
HIDDEN = SECRETS
BIG = 250 * 1024                                    # larger pictures are shrunk so TV boxes are not strained

lock = threading.RLock()
alert = None            # {"id", "kind", "label", "until"}
picture = b""
quiet_until = {}
problem = ""            # last thing that went wrong, shown on the settings page
last_seen = {}          # TV address -> when it last asked for alerts
rokus = {}              # address -> what that Roku said about itself
roku_now = {}           # address -> (when asked, state, app on screen)
seen_tvs = (0, [])      # (when built, TV list) for Home Assistant, which asks every few seconds
BOXLOGS = os.environ.get("BOXLOG_DIR", "/var/lib/orion/box-logs")
ha_seen = 0             # when the Home Assistant integration last asked something


def load():
    try:
        saved = json.load(open(CONFIG))
    except (OSError, ValueError):
        saved = {}
    return dict(DEFAULTS, **{k: v for k, v in saved.items() if k in DEFAULTS})


def save(config):
    os.makedirs(DIR, exist_ok=True)
    fd = os.open(CONFIG + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(config, f, indent=1)
    os.replace(CONFIG + ".tmp", CONFIG)


def web_address(value):
    value = (value or "").strip().rstrip("/")
    if value and not re.match(r"^https?://", value, re.I):
        value = "http://" + value
    return value


# ---------- Home Assistant and cameras ----------

def ha(config, path, timeout=6):
    request = urllib.request.Request(config["ha_url"] + path, headers={"Authorization": "Bearer " + config["ha_token"]})
    with urllib.request.urlopen(request, timeout=timeout) as reply:
        return reply.headers.get("Content-Type", ""), reply.read(8 * 1024 * 1024)


def explain(error):
    if isinstance(error, urllib.error.HTTPError):
        return {401: "the key or password was refused", 404: "nothing was found at that address or name"}.get(error.code, "it answered with error %d" % error.code)
    return "it could not be reached (%s)" % type(getattr(error, "reason", error)).__name__


def shrink(data):
    if len(data) > BIG:
        try:
            small = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-vf", "scale=640:-2", "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", "pipe:1"],
                                   input=data, capture_output=True, timeout=8).stdout
            data = small or data
        except (OSError, subprocess.TimeoutExpired):
            pass
    return data


def fetch_picture(config):
    if config["snapshot_url"]:
        url = config["snapshot_url"]
        passwords = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        if config["snapshot_user"]:
            passwords.add_password(None, url, config["snapshot_user"], config["snapshot_password"])
        opener = urllib.request.build_opener(urllib.request.HTTPBasicAuthHandler(passwords), urllib.request.HTTPDigestAuthHandler(passwords))
        with opener.open(url, timeout=6) as reply:
            data = reply.read(8 * 1024 * 1024)
    elif config["camera"] and config["ha_url"] and config["ha_token"]:
        data = ha(config, "/api/camera_proxy/%s?width=640&height=480" % urllib.parse.quote(config["camera"]))[1]
    else:
        raise ValueError("no camera is set")
    if not data.startswith((b"\xff\xd8", b"\x89PNG")):
        raise ValueError("the camera address did not return a picture")
    return shrink(data)


# ---------- Alerts ----------

def trigger(kind, test=False):
    """Start, or lengthen, an alert. Returns True if one is now showing."""
    global alert, picture
    config = load()
    now = time.time()
    with lock:
        if not test and (not config["enabled"] or now < quiet_until.get(kind, 0)):
            return False
        seconds = max(5, min(int(config["seconds"]), 120))
        quiet_until[kind] = now + seconds + max(0, int(config["cooldown"]))
        label = "Doorbell test" if test else KINDS[kind]
        if alert and alert["until"] > now and alert.get("source") != "ha":
            alert["until"] = now + seconds
            if RANK.index(kind) > RANK.index(alert["kind"]):
                alert.update(kind=kind, label=label)
            return True
        alert = {"id": secrets.token_hex(8), "kind": kind, "label": label, "until": now + seconds}
        picture = b""
    threading.Thread(target=keep_pictures, args=(alert["id"],), daemon=True).start()
    return True


def keep_pictures(ident):
    global picture, problem
    while True:
        started = time.time()
        with lock:
            if not alert or alert["id"] != ident or alert["until"] <= started:
                if alert and alert["id"] == ident:
                    picture = b""
                return
        try:
            data = fetch_picture(load())
        except Exception as error:
            problem = "%s: no picture, %s" % (time.strftime("%d %b %H:%M"), error if isinstance(error, ValueError) else explain(error))
        else:
            with lock:
                if alert and alert["id"] == ident:
                    picture = data
            problem = ""
        time.sleep(max(0.2, 1.0 - (time.time() - started)))


def changed(kind_entity, before, after):
    """Did this sensor just report something?"""
    if before is None or after == before:
        return False
    if kind_entity.startswith("event."):                # the state is the time of the last event
        try:
            when = calendar.timegm(time.strptime(after[:19], "%Y-%m-%dT%H:%M:%S"))
        except ValueError:
            return False
        return abs(time.time() - when) < 90             # an old time reappearing after a restart is not news
    return before == "off" and after == "on"


def watch():
    global problem
    seen = {}
    while True:
        config = load()
        wanted = [(kind, config[kind]) for kind in RANK if config[kind]]
        if not (config["enabled"] and config["ha_url"] and config["ha_token"] and wanted):
            seen.clear()
            time.sleep(3)
            continue
        try:
            for kind, entity in wanted:
                state = json.loads(ha(config, "/api/states/" + urllib.parse.quote(entity))[1])["state"]
                before = seen.get((kind, entity))
                seen[(kind, entity)] = state
                if changed(entity, before, state):
                    trigger(kind)
            if problem.endswith("(Home Assistant)"):
                problem = ""
            time.sleep(1)
        except Exception as error:
            problem = "%s: %s (Home Assistant)" % (time.strftime("%d %b %H:%M"), explain(error))
            time.sleep(10)


def start():
    config = load()
    if not (config["hook_key"] and config["ha_key"]):
        config["hook_key"] = config["hook_key"] or secrets.token_urlsafe(18)
        config["ha_key"] = config["ha_key"] or secrets.token_urlsafe(24)
        save(config)
    threading.Thread(target=watch, daemon=True).start()


# ---------- Which TVs ----------

IP = re.compile(r"^(\d{1,3}\.){3}\d{1,3}$")


def platform(agent):
    """(kind of TV, can it show the picture today, why not) for a TV; None for computers and scripts."""
    agent = agent or ""
    if "Roku/" in agent:
        return "Roku", False, "install the updated Orion Roku app and play something once"
    if re.search(r"web0s|webos", agent, re.I):
        return "LG webOS", False, "the webOS app has to be updated first"
    if "TiviMate" in agent:
        return "Android, using TiviMate", False, "TiviMate cannot show it; the Orion app can"
    if "Android" in agent and "; wv)" in agent:
        return "Android, Orion app", True, ""
    return None


def model_name(agent):
    m = re.search(r"; ([^;()]+) Build/", agent or "")
    return m.group(1) if m else ""


def orion_devices():
    """{address: device} as Orion has seen them."""
    try:
        with urllib.request.urlopen(ORION_DEVICES, timeout=10) as reply:
            return {d["ip"]: d for d in json.load(reply)["devices"] if IP.match(d.get("ip", ""))}
    except Exception:
        return {}


def roku(ip, timeout=3):
    """Ask a Roku for its name and whether Orion is installed. None if nothing there is a Roku."""
    def get(path):
        with urllib.request.urlopen("http://%s:%d/query/%s" % (ip, ROKU_PORT, path), timeout=timeout) as reply:
            return reply.read(200000).decode("utf-8", "replace")
    try:
        info = get("device-info")
    except Exception:
        return None
    def tag(name):
        m = re.search(r"<%s>([^<]*)</%s>" % (name, name), info)
        return html.unescape(m.group(1)).strip() if m else ""
    if "<device-info>" not in info:
        return None
    try:
        apps = get("apps")
        installed = bool(re.search(r"<app\b[^>]*>[^<]*orion[^<]*</app>", apps, re.I))
    except Exception:
        installed = None                                # the Roku does not allow the question
    return {"name": tag("user-device-name") or tag("friendly-device-name") or tag("model-name") or "Roku",
            "model": tag("model-name"), "orion": installed}


def scan():
    """Look for Rokus on every home network a device of Orion's has been seen on."""
    nets = {ip.rsplit(".", 1)[0] for ip in list(orion_devices()) + [t["ip"] for t in load()["tvs"]] if ip.startswith(("192.168.", "10.", "127."))}
    addresses = ["127.0.0.1"] if "127.0.0" in nets else []
    addresses += [n + ".%d" % i for n in sorted(nets)[:8] if n != "127.0.0" for i in range(1, 255)]

    def probe(ip):
        try:
            socket.create_connection((ip, ROKU_PORT), 0.6).close()
        except OSError:
            return None
        found = roku(ip)
        return found and (ip, found)

    with ThreadPoolExecutor(64) as pool:
        found = [f for f in pool.map(probe, addresses) if f]
    for ip, info in found:
        rokus[ip] = info
    with lock:
        config = load()
        known = {t["ip"] for t in config["tvs"]}
        config["tvs"] += [{"ip": ip, "name": info["name"][:60], "on": False} for ip, info in found if ip not in known]
        config["tvs"] = config["tvs"][:MAX_TVS]
        save(config)
    return len(found)


def tv_list(config):
    """Every TV known from Orion, from asking for alerts, from a scan or typed in."""
    devices, saved = orion_devices(), {t["ip"]: t for t in config["tvs"]}
    ips = set(saved) | {ip for ip, d in devices.items() if platform(d.get("userAgent"))}
    out = []
    for ip in ips:
        d, tv = devices.get(ip, {}), saved.get(ip)
        agent = d.get("userAgent", "")
        kind = platform(agent) or (None, None, "")
        if (tv or {}).get("app") in APPS:                   # its Orion player has asked for alerts, so it can show them
            kind = (APPS[tv["app"]], True, "")
        if (kind[0] == "Roku" or ip in rokus) and ip not in rokus:
            info = roku(ip, 2)
            if info:
                rokus[ip] = info
        info = None if kind[0] == "Web browser" else rokus.get(ip)
        if info and not kind[0]:
            kind = platform("Roku/")
        what = kind[0] or "Not identified yet"
        if info:
            what = "Roku" + (", " + info["model"] if info["model"] else "")
            what += {True: ", Orion installed", False: ", Orion not found", None: ""}[info["orion"]]
        elif model_name(agent):
            what += ", " + model_name(agent)
        seen = max(d.get("lastSeen", 0) / 1000.0, last_seen.get(ip, 0))
        out.append({"ip": ip, "on": bool(tv and tv["on"]), "pause": bool((tv or {}).get("pause")),
                    "name": (tv or {}).get("name") or d.get("name") or (info or {}).get("name") or model_name(agent) or what,
                    "what": what, "ready": kind[1], "note": kind[2],
                    "seen": time.strftime("%d %b %H:%M", time.localtime(seen)) if seen else ""})
    return sorted(out, key=lambda t: (not t["on"], t["ready"] is not True, t["ip"]))


def tv_allowed(ip, agent, app="", idle=False):
    """Remember each TV that asks. A TV shows pictures only after it is ticked on the settings page."""
    global seen_tvs
    with lock:
        if not idle:                                        # "idle": a browser only saying it exists
            last_seen[ip] = time.time()
        config = load()
        tv = next((t for t in config["tvs"] if t["ip"] == ip), None)
        new = tv is None
        if new:
            if len(config["tvs"]) >= MAX_TVS:
                return False
            tv = {"ip": ip, "name": model_name(agent)[:60], "on": False}
            config["tvs"].append(tv)
        learned = app in APPS and tv.get("app") != app
        if learned:
            tv["app"] = app
            if app == "orion-web" and not tv["name"]:
                tv["name"] = "Web browser " + ip
            seen_tvs = (0, [])
        if new or learned:
            save(config)
        return bool(config["tv"] and tv["on"])


def merge_tvs(saved, sent):
    """Apply the page's list on top of the saved one, so a TV that appeared meanwhile is not lost."""
    by_ip = {tv["ip"]: tv for tv in saved}
    for item in sent if isinstance(sent, list) else []:
        ip = str(item.get("ip", "")).strip() if isinstance(item, dict) else ""
        if not IP.match(ip):
            raise ValueError("'%s' is not an IP address." % ip[:40])
        before = by_ip.get(ip, {})
        by_ip[ip] = {"ip": ip, "name": str(item.get("name", "")).strip()[:60], "on": bool(item.get("on")),
                     "pause": bool(item.get("pause", before.get("pause")))}
        if before.get("app"):                               # learned from the TV, not something the page sets
            by_ip[ip]["app"] = before["app"]
    return sorted(by_ip.values(), key=lambda t: not t["on"])[:MAX_TVS]


# ---------- Home Assistant integration ----------

def now_watching(ip):
    """Channel the TV app last reported playing, from its own log. Empty if it stopped or has been quiet."""
    try:
        path = os.path.join(BOXLOGS, time.strftime("%Y-%m-%d") + ".jsonl")
        with open(path, "rb") as f:
            f.seek(max(0, os.path.getsize(path) - 65536))
            lines = f.read().decode("utf-8", "replace").splitlines()
    except OSError:
        return ""
    for line in reversed(lines):
        try:
            e = json.loads(line)
            if e.get("ip") != ip:
                continue
            if e.get("e") in ("stop", "app_start", "app_hidden"):
                return ""
            if e.get("e") in ("play", "picture", "status") and e.get("name"):
                return str(e["name"])[:100]
        except (ValueError, AttributeError):
            continue
    return ""


def roku_state(ip):
    """(state, app on screen) as the Roku itself reports it."""
    asked = roku_now.get(ip)
    if asked and time.time() - asked[0] < 20:
        return asked[1], asked[2]
    def get(path):
        with urllib.request.urlopen("http://%s:%d/query/%s" % (ip, ROKU_PORT, path), timeout=1.5) as reply:
            return reply.read(100000).decode("utf-8", "replace")
    state, app = "unknown", ""
    try:
        state = "on" if "<power-mode>PowerOn</power-mode>" in get("device-info") else "off"
        if state == "on":
            m = re.search(r"<app\b[^>]*>([^<]*)</app>", get("active-app"))
            app = html.unescape(m.group(1)).strip() if m else ""
    except Exception:
        pass
    roku_now[ip] = (time.time(), state, app)
    return state, app


def tvs_for_ha():
    global seen_tvs
    if time.time() - seen_tvs[0] > 60:
        seen_tvs = (time.time(), tv_list(load()))
    ticked = {t["ip"]: t for t in load()["tvs"]}
    recent = {ip: d.get("lastSeen", 0) / 1000.0 for ip, d in orion_devices().items()}
    known = [t for t in seen_tvs[1] if t["what"] != "Not identified yet" or ticked.get(t["ip"], {}).get("on")]

    def one(tv):
        ip, state, title, app = tv["ip"], "off", "", ""
        if tv["what"].startswith("Roku"):
            state, app = roku_state(ip)
        elif tv["what"].startswith("Android, Orion app"):
            if time.time() - last_seen.get(ip, 0) < 10:          # the app asks every 2 s, only while playing
                state, title = "playing", now_watching(ip)
        elif tv["what"].startswith("Web browser"):
            if time.time() - last_seen.get(ip, 0) < 10:          # it asks every 2 s, only while playing
                state = "playing"
        elif time.time() - recent.get(ip, 0) < 90:
            state = "on"
        saved = ticked.get(ip, {})
        return {"ip": ip, "name": saved.get("name") or tv["name"], "type": tv["what"], "can_show": tv["ready"] is True,
                "note": tv["note"], "ticked": bool(saved.get("on")), "state": state, "title": title, "app": app}

    with ThreadPoolExecutor(8) as pool:
        return list(pool.map(one, known))


def ha_alert(body):
    """An alert asked for by Home Assistant, for the TVs it names (or the ticked ones if it names none)."""
    global alert, picture
    config = load()
    kind = body.get("kind", "notice")
    if kind != "notice" and kind not in KINDS:
        raise ValueError("kind must be notice, person, package or ring")
    targets = body.get("tvs") or []
    if not isinstance(targets, list) or not all(isinstance(ip, str) and IP.match(ip) for ip in targets):
        raise ValueError("tvs must be a list of IP addresses")
    pause = body.get("pause") or []
    if not isinstance(pause, list) or not all(isinstance(ip, str) and IP.match(ip) for ip in pause):
        raise ValueError("pause must be a list of IP addresses")
    try:
        seconds = max(5, min(int(body.get("seconds") or config["seconds"]), 120))
    except (TypeError, ValueError):
        raise ValueError("seconds must be a number")
    label = str(body.get("label") or KINDS.get(kind, "Notice")).strip()[:80]
    with lock:
        if kind in KINDS and config["enabled"]:
            return {"showing": False, "why": "the simple doorbell is on; untick 'Watch the doorbell' in Orion so only one of them handles it"}
        if alert and alert["until"] > time.time() and alert.get("source") != "ha":
            return {"showing": False, "why": "the simple doorbell is showing something right now"}
        shown = targets or [t["ip"] for t in config["tvs"] if t["on"]]
        if not targets and kind in KINDS:                   # Orion's own choice of TVs brings its pause choices with it
            pause = pause + [t["ip"] for t in config["tvs"] if t["on"] and t.get("pause")]
        alert = {"id": secrets.token_hex(8), "kind": kind, "label": label, "until": time.time() + seconds, "source": "ha",
                 "pause": sorted(set(pause) & set(shown)), "tvs": shown, "phone": bool(body.get("phone", True)),
                 "name": str(body.get("where") or "")[:60]}
        picture = b""
        return {"showing": True, "id": alert["id"], "tvs": alert["tvs"], "pause": alert["pause"]}


def ha_api(handler, method, what, query):
    global picture, ha_seen
    config = load()
    if not config["ha_key"] or not hmac.compare_digest(handler.headers.get("X-Orion-Key", "").encode("utf-8", "replace"), config["ha_key"].encode()):
        return send(handler, 403, {"error": "wrong key"})
    ha_seen = time.time()
    if what == "tvs" and method == "GET":
        tvs = tvs_for_ha()
        with lock:
            showing = alert and alert["until"] > time.time()
            now = {"label": alert["label"], "picture": bool(picture), "tvs": alert.get("tvs")} if showing else None
        return send(handler, 200, {"tvs": tvs, "simple_doorbell": config["enabled"], "alert": now})
    if method != "POST":
        return send(handler, 404, {"error": "not found"})
    try:
        length = int(handler.headers.get("Content-Length", 0))
    except ValueError:
        length = -1
    if what == "alert":
        try:
            assert 0 <= length <= 20000
            body = json.loads(handler.rfile.read(length))
            assert isinstance(body, dict)
            result = ha_alert(body)
        except ValueError as error:
            return send(handler, 400, {"error": str(error)})
        except AssertionError:
            return send(handler, 400, {"error": "bad request"})
        return send(handler, 200, result)
    if what == "frame":
        if not 0 < length <= 4 * 1024 * 1024:
            return send(handler, 413, {"error": "picture too large or empty"})
        data = handler.rfile.read(length)
        if not data.startswith((b"\xff\xd8", b"\x89PNG")):
            return send(handler, 400, {"error": "not a picture"})
        data = shrink(data)
        with lock:
            if not (alert and alert["until"] > time.time() and alert["id"] == query.get("id", [""])[0] and alert.get("source") == "ha"):
                return send(handler, 404, {"error": "that alert is over"})
            picture = data
        return send(handler, 200, {"ok": True})
    return send(handler, 404, {"error": "not found"})


# ---------- Web ----------

def send(handler, code, body=b"", kind="application/json", shared=False):
    if not isinstance(body, bytes):
        body = json.dumps(body).encode()
    handler.send_response(code)
    handler.send_header("Content-Type", kind)
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    if kind.startswith("text/html"):                    # only Orion on this same machine may show the page inside itself
        host = re.sub(r":\d+$", "", handler.headers.get("Host", ""))
        orion = " http://%s:3001" % host if re.match(r"^[A-Za-z0-9.-]+$", host) else ""
        handler.send_header("Content-Security-Policy", "frame-ancestors 'self'" + orion)
    else:
        handler.send_header("X-Frame-Options", "DENY")
    if shared:                                          # the TV app's page is not served from this port
        handler.send_header("Access-Control-Allow-Origin", "*")
    handler.end_headers()
    handler.wfile.write(body)


def local(handler):
    """Home network only, and never through a tunnel or proxy."""
    ip = handler.client_address[0]
    private = ip.startswith(("192.168.", "10.", "127.")) or re.match(r"172\.(1[6-9]|2\d|3[01])\.", ip)
    return bool(private) and not (handler.headers.get("Cf-Connecting-Ip") or handler.headers.get("X-Forwarded-For"))


def handle(handler, method):
    url = urllib.parse.urlsplit(handler.path)
    path, query = url.path.rstrip("/"), urllib.parse.parse_qs(url.query)
    if not local(handler):
        return send(handler, 403, {"error": "home network only"})
    if path == "/doorbell/state":
        with lock:
            now = time.time()
            ours = alert and alert.get("source") == "ha"
            if query.get("for", [""])[0] == "phone":
                wanted = load()["phone"] and (not ours or alert["phone"])
            else:
                wanted = tv_allowed(handler.client_address[0], handler.headers.get("User-Agent", ""),
                                    query.get("app", [""])[0], query.get("idle", [""])[0] == "1")
                if ours:                                    # Home Assistant chose the TVs; the master TV switch still applies
                    wanted = load()["tv"] and handler.client_address[0] in alert["tvs"]
            if wanted and alert and alert["until"] > now:
                ip, pause = handler.client_address[0], False
                if query.get("for", [""])[0] != "phone":
                    if ours:
                        pause = ip in alert["pause"]
                    else:
                        pause = any(t["ip"] == ip and t.get("pause") for t in load()["tvs"])
                body = {"alert": {"id": alert["id"], "kind": alert["kind"], "label": alert["label"], "name": alert["name"] if ours else load()["name"],
                                  "left": int(alert["until"] - now) + 1, "picture": bool(picture), "pause": pause}}
            else:
                body = {"alert": None}
        return send(handler, 200, body, shared=True)
    if path == "/doorbell/web.js" and method == "GET":                           # the pop-up for Orion in a browser
        return send(handler, 200, open(os.path.join(HERE, "web.js"), "rb").read(), "text/javascript; charset=utf-8")
    if path == "/doorbell/snapshot":
        with lock:
            ok = alert and alert["until"] > time.time() and query.get("id", [""])[0] == alert["id"] and picture
            data = picture if ok else b""
        if not data:
            return send(handler, 404, shared=True)
        return send(handler, 200, data, "image/png" if data.startswith(b"\x89PNG") else "image/jpeg", shared=True)
    if path.startswith("/doorbell/ha/"):
        return ha_api(handler, method, path[len("/doorbell/ha/"):], query)
    hook = re.match(r"^/doorbell/hook/([\w-]+)$", path)
    if hook:
        if not hmac.compare_digest(hook.group(1), load()["hook_key"]):
            return send(handler, 403, {"error": "wrong key"})
        kind = query.get("type", ["person"])[0]
        if kind not in KINDS:
            return send(handler, 400, {"error": "type must be person, package or ring"})
        return send(handler, 200, {"showing": trigger(kind)})
    if path == "/doorbell" and method == "GET":
        return send(handler, 200, open(os.path.join(HERE, "doorbell.html"), "rb").read(), "text/html; charset=utf-8")
    if path == "/doorbell/home-assistant" and method == "GET":
        return send(handler, 200, open(os.path.join(HERE, "homeassistant.html"), "rb").read(), "text/html; charset=utf-8")
    if path == "/doorbell/orion-homeassistant.zip" and method == "GET":            # program files only, no keys
        try:
            data = open(os.path.join(HERE, "orion-homeassistant.zip"), "rb").read()
        except OSError:
            return send(handler, 404, {"error": "not found"})
        return send(handler, 200, data, "application/zip")
    if path.startswith("/doorbell/api/"):
        return api(handler, method, path[len("/doorbell/api/"):])
    return send(handler, 404, {"error": "not found"})


ORION_API = os.environ.get("ORION_API", "http://127.0.0.1:3001/api")
REFUSED = {"signin": "Sign in to Orion as an administrator, then open this from Orion's Settings.",
           "notadmin": "Only an Orion administrator can change these settings.",
           "unavailable": "Orion is not answering. Try again in a minute.",
           "badhost": "Open this by Orion's IP address."}
admins = {}             # Orion sign-in tokens recently confirmed as an administrator's -> until when


def orion_status(path, method="GET", token=""):
    request = urllib.request.Request(ORION_API + path, method=method, headers={"Authorization": "Bearer " + token} if token else {})
    try:
        with urllib.request.urlopen(request, timeout=8) as reply:
            return reply.status, reply.read(100000)
    except urllib.error.HTTPError as error:
        return error.code, b""
    except Exception:
        return 0, b""


def who_is(handler):
    """Orion's own sign-in decides. With no accounts in Orion, the home network may change settings."""
    token = handler.headers.get("X-Orion-Token", "")
    if admins.get(token, 0) > time.time():
        return "ok"
    code, body = orion_status("/setup/status")
    try:
        no_accounts = json.loads(body)["needsSetup"] is True
    except (ValueError, KeyError, TypeError):
        return "unavailable"
    if no_accounts:
        # only by address or local name, so another web site cannot reach in through a name of its own
        host = re.sub(r":\d+$", "", handler.headers.get("Host", ""))
        return "ok" if IP.match(host) or host == "localhost" or host.endswith(".local") or (host and "." not in host) else "badhost"
    if not re.match(r"^[A-Za-z0-9_.-]{16,200}$", token):
        return "signin"
    # Asking Orion to delete a user that does not exist changes nothing; only an administrator is told "not found".
    code = orion_status("/users/orion-settings-admin-check", "DELETE", token)[0]
    if code == 404:
        admins[token] = time.time() + 30
        return "ok"
    return {401: "signin", 403: "notadmin"}.get(code, "unavailable")


def api(handler, method, what):
    global seen_tvs
    body = {}
    if method == "POST":
        # requiring JSON keeps other web sites from posting here through someone's browser
        if not handler.headers.get("Content-Type", "").startswith("application/json"):
            return send(handler, 415, {"error": "JSON only"})
        try:
            length = int(handler.headers.get("Content-Length", 0))
            assert 0 <= length <= 20000
            body = json.loads(handler.rfile.read(length) or b"{}")
            assert isinstance(body, dict)
        except Exception:
            return send(handler, 400, {"error": "bad request"})
    access = who_is(handler)
    if what == "status" and method == "GET":
        return send(handler, 200, {"access": access})
    if access != "ok":
        return send(handler, 401 if access == "signin" else 403, {"error": REFUSED[access]})
    config = load()
    if what == "config" and method == "GET":
        shown = {k: v for k, v in config.items() if k not in HIDDEN}
        shown.update({"has_" + k: bool(config[k]) for k in SECRETS})
        shown["problem"] = problem
        shown["integration_seen"] = int(time.time() - ha_seen) if ha_seen else None
        return send(handler, 200, shown)
    if what == "config" and method == "POST":
        old = dict(config)
        for key in ("enabled", "tv", "phone"):
            config[key] = bool(body.get(key, config[key]))
        for key in ("name", "camera", "snapshot_user", "person", "package", "ring"):
            if key in body:
                config[key] = str(body[key]).strip()[:200]
        for key in ("ha_url", "snapshot_url"):
            if key in body:
                config[key] = web_address(str(body[key])[:500])
        for key, low, high in (("seconds", 5, 120), ("cooldown", 0, 3600)):
            try:
                config[key] = max(low, min(int(body.get(key, config[key])), high))
            except (TypeError, ValueError):
                pass
        for key in ("camera", "person", "package", "ring"):
            if config[key] and not re.match(r"^[a-z_]+\.[a-z0-9_]+$", config[key]):
                return send(handler, 400, {"error": "'%s' is not a Home Assistant name." % config[key]})
        # a saved key is never sent to a different address than the one it was entered for
        for key, address in (("ha_token", "ha_url"), ("snapshot_password", "snapshot_url")):
            if body.get(key):
                config[key] = str(body[key]).strip()[:1000]
            elif config[address] != old[address]:
                config[key] = ""
        with lock:
            try:
                config["tvs"] = merge_tvs(load()["tvs"], body.get("tvs", []))
            except ValueError as error:
                return send(handler, 400, {"error": str(error)})
            save(config)
            seen_tvs = (0, [])
        return send(handler, 200, {"saved": True})
    if what == "tvs" and method == "GET":
        return send(handler, 200, {"tvs": tv_list(config)})
    if what == "scan" and method == "POST":
        return send(handler, 200, {"rokus": scan()})
    if what == "devices" and method == "GET":
        if not (config["ha_url"] and config["ha_token"]):
            return send(handler, 400, {"error": "Save the Home Assistant address and key first."})
        try:
            states = json.loads(ha(config, "/api/states", 15)[1])
        except Exception as error:
            return send(handler, 502, {"error": "Home Assistant: " + explain(error)})
        found = {"cameras": [], "sensors": []}
        for s in states:
            ident = s.get("entity_id", "")
            item = [ident, s.get("attributes", {}).get("friendly_name", ident)]
            if ident.startswith("camera."):
                found["cameras"].append(item)
            elif ident.startswith(("binary_sensor.", "event.")) and re.search(r"person|package|parcel|deliver|doorbell|visitor|ring|ding|motion|occupancy", ident):
                found["sensors"].append(item)
        return send(handler, 200, {k: sorted(v) for k, v in found.items()})
    if what == "picture" and method == "GET":
        try:
            data = fetch_picture(config)
        except Exception as error:
            return send(handler, 502, {"error": str(error) if isinstance(error, ValueError) else "Camera: " + explain(error)})
        return send(handler, 200, {"image": base64.b64encode(data).decode()})
    if what == "test" and method == "POST":
        trigger("ring", test=True)
        return send(handler, 200, {"started": True})
    return send(handler, 404, {"error": "not found"})

