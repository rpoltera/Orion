#!/bin/sh
# Install the Orion integrations service (port 3003) on the machine running Orion.
set -e
here=$(cd "$(dirname "$0")" && pwd)
dest=/opt/orion-boxlog
data=/var/lib/orion

[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
command -v python3 >/dev/null || { echo "python3 is needed."; exit 1; }
id orion >/dev/null 2>&1 || useradd --system --no-create-home orion

mkdir -p "$dest" "$data/box-logs" "$data/doorbell"
chown orion "$data/box-logs" "$data/doorbell"
chmod 700 "$data/doorbell"
for f in receiver.py doorbell.py doorbell.html homeassistant.html web.js; do
    install -m 644 "$here/doorbell-service/$f" "$dest/$f"
done

# the download offered on the Home Assistant settings page
cd "$here/home-assistant"
python3 - "$dest/orion-homeassistant.zip" <<'EOF'
import os, sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as z:
    for top, dirs, files in os.walk("."):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        for f in files:
            z.write(os.path.join(top, f), os.path.relpath(os.path.join(top, f), "."))
EOF
chmod 644 "$dest/orion-homeassistant.zip"

install -m 644 "$here/orion-boxlog.service" /etc/systemd/system/orion-boxlog.service
systemctl daemon-reload
systemctl enable orion-boxlog
systemctl restart orion-boxlog
echo "Installed. In Orion: Settings, Integrations."
