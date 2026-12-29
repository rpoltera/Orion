#!/bin/bash
# Installs or updates the Orion server on a Mac, or removes it:  install.sh [remove]
# Everything belongs to the user who runs it: no administrator password, no system folders.
set -euo pipefail
name=media.orion.server
home="$HOME/Library/Application Support/Orion"                  # its data, kept when Orion is removed
program="$HOME/Library/Application Support/Orion Server"
agent="$HOME/Library/LaunchAgents/$name.plist"
logs="$HOME/Library/Logs/Orion"
source=${ORION_SOURCE:-https://github.com/rpoltera/Orion/archive/refs/heads/main.tar.gz}
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() { launchctl bootout "gui/$UID/$name" 2>/dev/null || true; }

main() {
[ "$(uname)" = Darwin ] || { echo 'This is for a Mac. For other systems see https://github.com/rpoltera/Orion'; exit 1; }
if [ "${1:-}" = remove ]; then
  stop
  rm -rf "$agent" "$program"
  say "Orion is removed. Your data is still in $home"
  exit 0
fi
command -v brew > /dev/null || { echo 'Orion needs Homebrew for Node.js and ffmpeg. Install it from https://brew.sh and run this again.'; exit 1; }

say 'Node.js and ffmpeg'
for formula in node@22 ffmpeg; do brew list "$formula" > /dev/null 2>&1 || brew install -q "$formula"; done
node=$(brew --prefix node@22)/bin
export PATH="$node:$PATH"

say 'Orion itself'
new=$(mktemp -d); trap 'rm -rf "$new"' EXIT
curl -fsSL "$source" | tar xz -C "$new" --strip-components 1
cd "$new/Source_Code"
npm ci --ignore-scripts --no-audit --no-fund
GENERATE_SOURCEMAP=false BROWSER=none CI='' npm run react-build
npm prune --omit=dev --ignore-scripts --no-audit --no-fund && npm rebuild better-sqlite3

say 'Starting it'
stop
rm -rf "$program"
mkdir -p "$home" "$logs" "$(dirname "$agent")"
chmod 700 "$home"                                       # the accounts of the viewers are in here
mv "$new/Source_Code" "$program"
cat > "$agent" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$name</string>
  <key>ProgramArguments</key><array><string>$node/node</string><string>--max-old-space-size=4096</string><string>server/index.js</string></array>
  <key>WorkingDirectory</key><string>$program</string>
  <key>EnvironmentVariables</key><dict>
    <key>NODE_ENV</key><string>production</string>
    <key>ORION_DATA_DIR</key><string>$home</string>
    <key>PATH</key><string>$node:$(brew --prefix)/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$logs/orion.log</string>
  <key>StandardErrorPath</key><string>$logs/orion.log</string>
</dict></plist>
PLIST
launchctl bootstrap "gui/$UID" "$agent"
for _ in $(seq 60); do
  curl -fs http://127.0.0.1:3001/api/health > /dev/null && say 'Orion runs. Open http://localhost:3001 and make your account.' && exit 0
  sleep 1
done
echo "Orion did not start. See $logs/orion.log"
exit 1
}

main "$@" < /dev/null          # read whole before anything starts, also from a pipe
