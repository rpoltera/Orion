#!/usr/bin/env python3
"""Send Orion's doorbell alerts to a phone through an ntfy server.
Settings are read from /etc/orion-phone.json (see orion-phone.example.json). Whether the phone is told is set in Orion."""
import json, os, sys, time, urllib.request

CONFIG = os.environ.get("ORION_PHONE_CONFIG", "/etc/orion-phone.json")
PER_DAY = 100


def publish(config, alert):
    body = {"topic": config["topic"], "title": "Doorbell", "message": "%s (%s)" % (alert["label"], alert["name"]),
            "priority": 5 if alert["kind"] == "ring" else 4, "tags": ["package" if alert["kind"] == "package" else "bell"]}
    headers = {"Content-Type": "application/json"}
    if config.get("token"):
        headers["Authorization"] = "Bearer " + config["token"]
    urllib.request.urlopen(urllib.request.Request(config["ntfy"], json.dumps(body).encode(), headers), timeout=10).read()


def step(config, state):
    """Look once; send if this alert, or a more important kind of it, has not been sent."""
    with urllib.request.urlopen(config["orion"].rstrip("/") + "/doorbell/state?for=phone", timeout=6) as reply:
        alert = json.load(reply)["alert"]
    if not alert or (alert["id"], alert["kind"]) == state.get("sent"):
        return
    today = time.strftime("%Y-%m-%d")
    if state.get("day") != today:
        state.update(day=today, count=0)
    if state["count"] >= PER_DAY:
        return
    publish(config, alert)
    state.update(sent=(alert["id"], alert["kind"]), count=state["count"] + 1)
    print("sent:", alert["label"], flush=True)


def main():
    config = json.load(open(CONFIG))
    state, last = {}, None
    while True:
        try:
            step(config, state)
            problem = None
        except Exception as error:
            problem = type(error).__name__
        if problem != last:                             # say it once, not every few seconds
            print("trouble: %s" % problem if problem else "working again", file=sys.stderr, flush=True)
            last = problem
        time.sleep(3)


if __name__ == "__main__":
    main()
