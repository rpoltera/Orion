#!/bin/bash
# Starts a fresh Orion with one made-up film and one viewer, for the tests of the apps. Needs Source_Code/build and ffmpeg.
#   test-orion.sh <folder for its data>
# With ORION_RUNS=1 it uses the new Orion that already runs on this computer.
set -euo pipefail
data=$(mkdir -p "$1" && cd "$1" && (pwd -W 2>/dev/null || pwd))        # -W: the Windows way of writing it
app=$(cd "$(dirname "$0")/../Source_Code" && pwd)
film="$data/movies/Color Bars (2020)"
mkdir -p "$film" "$data/orion"
cd "$app"
ffmpeg -v error -y -f lavfi -i testsrc2=s=1280x720:r=24 -f lavfi -i sine=440 -t 120 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac "$film/Color Bars (2020).mkv"
if [ -z "${ORION_RUNS:-}" ]; then ORION_DATA_DIR="$data/orion" nohup node server/index.js > "$data/orion.log" 2>&1 & fi
api=http://127.0.0.1:3001/api
for _ in $(seq 60); do curl -fs $api/health > /dev/null && break; sleep 1; done
send() { curl -fsS -H 'Content-Type: application/json' ${token:+-H "Authorization: Bearer $token"} -d "$2" "$api$1"; }
token=$(send /setup/init '{"username":"Tester","password":"a-test-only-1"}' | node -p 'JSON.parse(require("fs").readFileSync(0)).token')
send /library/scan "{\"type\":\"movies\",\"paths\":[\"$data/movies\"]}"
for _ in $(seq 40); do curl -fs -H "Authorization: Bearer $token" "$api/library/movies?limit=5" | grep -q 'Color Bars' && echo ready && exit 0; sleep 1; done
tail -40 "$data/orion.log" || true
exit 1
