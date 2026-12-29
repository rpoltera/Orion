#!/usr/bin/env bash
# Installs Orion in a new Ubuntu or Debian container, as root. create_lxc.sh runs this for you.
set -Eeuo pipefail

REPO="${ORION_REPO:-https://github.com/rpoltera/Orion.git}"
UPDATER=https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox/update_container.sh
ROOT=/opt/orion
PROGRAM="$ROOT/Source_Code"
DATA=/var/lib/orion
export DEBIAN_FRONTEND=noninteractive

say()  { printf '\n\033[36m== %s\033[m\n' "$*"; }
fail() { printf '\033[31m%s\033[m\n' "$*" >&2; exit 1; }
as_orion() { runuser -u orion -- env HOME="$ROOT" GENERATE_SOURCEMAP=false BROWSER=none CI= "$@"; }

install_packages() {
  apt-get update -qq
  apt-get install -y -qq ca-certificates cifs-utils curl ffmpeg fonts-dejavu-core g++ git iputils-ping make python3 sudo tzdata > /dev/null
  if [[ "$(node -v 2> /dev/null)" != v2[0-9].* ]]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x -o /tmp/node-setup.sh
    bash /tmp/node-setup.sh > /dev/null
    rm /tmp/node-setup.sh
    apt-get install -y -qq nodejs > /dev/null
  fi
}

get_program() {
  id orion > /dev/null 2>&1 || useradd --system --home-dir "$ROOT" --shell /usr/sbin/nologin orion
  rm -rf "$ROOT"
  # only the server: the installers for computers in the other folders are big
  git clone -q --depth 1 --filter=blob:none --sparse "$REPO" "$ROOT"
  git -C "$ROOT" sparse-checkout set Source_Code Orion_Server/Proxmox
  git config --system --replace-all safe.directory "$ROOT"
  mkdir -p "$DATA"
  chmod 750 "$DATA"                                     # the accounts of the viewers are in here
  chown -R orion:orion "$ROOT" "$DATA"
  cd "$PROGRAM"
  as_orion npm ci --ignore-scripts --no-audit --no-fund --loglevel=error
  as_orion npm rebuild better-sqlite3
  as_orion npm run react-build
}

make_service() {
  local most=$(( $(awk '/^MemTotal/ { print int($2 / 1024) }' /proc/meminfo) * 3 / 4 ))
  local memory=$(( most < 1536 ? 1536 : most > 8192 ? 8192 : most ))
  printf 'NODE_ENV=production\nORION_DATA_DIR=%s\n' "$DATA" > /etc/default/orion
  cat > /etc/systemd/system/orion.service <<UNIT
[Unit]
Description=Orion Media Server
After=network-online.target remote-fs.target
Wants=network-online.target

[Service]
User=orion
WorkingDirectory=$PROGRAM
EnvironmentFile=/etc/default/orion
ExecStart=/usr/bin/env node --max-old-space-size=$memory server/index.js
Restart=always
RestartSec=10
SyslogIdentifier=orion
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
UNIT
  # Orion's own page can restart Orion, and nothing else.
  echo 'orion ALL=(root) NOPASSWD: /usr/bin/systemctl start orion, /usr/bin/systemctl stop orion, /usr/bin/systemctl restart orion' > /etc/sudoers.d/orion
  chmod 440 /etc/sudoers.d/orion
  printf '#!/bin/bash\n# Gets the newest Orion. Keeps the old one, and puts it back if the new one does not start.\nset -e\nupdater=$(mktemp)\ntrap '\''rm -f "$updater"'\'' EXIT\ncurl -fsSL %s -o "$updater"\nbash "$updater"\n' "$UPDATER" > /usr/local/bin/orion-update
  chmod 755 /usr/local/bin/orion-update
  systemctl daemon-reload
  systemctl enable -q --now orion
}

main() {
  [ "$EUID" -eq 0 ] || fail 'Run this as root.'
  [ ! -e "$DATA/orion.db" ] || fail "Orion is already installed here. Its library and accounts are in $DATA. To update it, enter: orion-update"
  say 'Tools: Node.js and FFmpeg'
  install_packages
  say 'Orion itself'
  get_program
  say 'Starting it'
  make_service
  for _ in $(seq 60); do
    if curl -fs http://127.0.0.1:3001/api/health > /dev/null; then
      local address; address=$(hostname -I | awk '{ print $1 }')
      say 'Orion runs'
      printf 'Open http://%s:3001 and make your account. That address is for admins.\nEverybody else watches at http://%s:3010\nTo update later, enter in this container: orion-update\n' "$address" "$address"
      return
    fi
    sleep 1
  done
  journalctl -u orion -n 30 --no-pager
  fail 'Orion did not start. The lines above say why.'
}

main "$@" < /dev/null
