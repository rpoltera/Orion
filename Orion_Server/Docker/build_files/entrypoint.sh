#!/bin/sh
# Starts Orion as the user the container was given, never as root.
set -eu
PUID=${PUID:-1000}
PGID=${PGID:-1000}
DATA=${ORION_DATA_DIR:-/var/lib/orion}

mkdir -p "$DATA"
# Only when the owner is wrong: a big library must not be walked at every start.
if [ "$(stat -c %u:%g "$DATA")" != "$PUID:$PGID" ]; then
  echo "[docker] Giving $DATA to $PUID:$PGID"
  chown -R "$PUID:$PGID" "$DATA"
fi

# A graphics card belongs to a group whose number differs on every machine.
GROUPS_WANTED=$PGID
for device in /dev/dri/render* /dev/dri/card*; do
  [ -e "$device" ] && GROUPS_WANTED="$GROUPS_WANTED,$(stat -c %g "$device")"
done

export HOME="$DATA"
cd /opt/orion/Source_Code
exec setpriv --reuid "$PUID" --regid "$PGID" --groups "$GROUPS_WANTED" \
  node --max-old-space-size="${ORION_MEMORY_MB:-4096}" server/index.js
