#!/usr/bin/env bash
# Orion Media Server — in-container updater
# Run inside an existing Orion LXC as root.  It never creates or changes an LXC.

set -Eeuo pipefail

APP_ROOT="/opt/orion"
# Where the program sits. Installs from before December 29, 2026 have it in one of the older folders.
app_folder() {
  for folder in Source_Code Orion_Server/App Media_Server/App Orion_Server; do
    [ -f "$1/$folder/package.json" ] && { echo "$1/$folder"; return; }
  done
  echo "$1/Source_Code"
}
APP_DIR="$(app_folder "$APP_ROOT")"
SERVICE="orion"
DROPIN="/etc/systemd/system/$SERVICE.service.d/app-folder.conf"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="/opt/orion-backups/update-$STAMP"
REPO="https://github.com/rpoltera/Orion.git"

YW='\033[33m'; GN='\033[1;92m'; RD='\033[01;31m'; CL='\033[m'; CM='\033[0;92m'
info() { echo -e "${CM}◆ ${CL}$*"; }
ok()   { echo -e "${GN}✔ ${CL}$*"; }
fail() { echo -e "${RD}✘ ${CL}$*" >&2; exit 1; }

[ "${EUID}" -eq 0 ] || fail "Run this inside the Orion LXC as root."
command -v git >/dev/null || fail "git is required but is not installed."
command -v node >/dev/null || fail "Node.js is required but is not installed."
[ -d "$APP_ROOT" ] || fail "$APP_ROOT does not exist. Use the LXC creator only for a brand-new install."
[ -f "$APP_DIR/package.json" ] || fail "package.json was not found in $APP_DIR."

CURRENT_VERSION="$(node -p "require('$APP_DIR/package.json').version" 2>/dev/null || echo unknown)"

mkdir -p "$BACKUP_DIR"
info "Saving rollback information to $BACKUP_DIR"
[ -f "$APP_DIR/.env" ] && cp -a "$APP_DIR/.env" "$BACKUP_DIR/orion.env"
if [ -d "$APP_ROOT/.git" ]; then
  git -C "$APP_ROOT" status --short > "$BACKUP_DIR/git-status-before.txt" || true
  git -C "$APP_ROOT" diff --binary > "$BACKUP_DIR/local-edits.patch" || true
fi

# Build a complete replacement alongside the running install. This works for
# both Git installs and earlier ZIP installs that have no .git directory.
STAGE="/opt/orion-stage-$STAMP"
info "Downloading Orion 2.0 from GitHub"
git clone --depth=1 --branch main --filter=blob:none --sparse "$REPO" "$STAGE"
git -C "$STAGE" sparse-checkout set Source_Code Orion_Server/Proxmox     # not the installers for computers: they are big
STAGE_APP="$(app_folder "$STAGE")"
[ -f "$STAGE_APP/package.json" ] || fail "Downloaded source is missing package.json."

if id orion &>/dev/null; then
  chown -R orion:orion "$STAGE"
  NPM_CACHE="$STAGE/.npm-cache"
  install -d -o orion -g orion "$NPM_CACHE"
  NPM=(runuser -u orion -- env "HOME=$STAGE" "XDG_CACHE_HOME=$STAGE/.cache" "npm_config_cache=$NPM_CACHE" "NPM_CONFIG_CACHE=$NPM_CACHE" npm)
else
  NPM_CACHE="$STAGE/.npm-cache"
  mkdir -p "$NPM_CACHE"
  NPM=(env "HOME=$STAGE" "XDG_CACHE_HOME=$STAGE/.cache" "npm_config_cache=$NPM_CACHE" "NPM_CONFIG_CACHE=$NPM_CACHE" npm)
fi

info "Installing matching dependencies"
cd "$STAGE_APP"
"${NPM[@]}" ci --ignore-scripts --include=dev
"${NPM[@]}" rebuild better-sqlite3

info "Building the Orion web interface"
"${NPM[@]}" run react-build

# Do the only short outage after download and build have completed successfully.
info "Switching Orion to the new build"
systemctl stop "$SERVICE"
mv "$APP_ROOT" "$BACKUP_DIR/orion-previous"
mv "$STAGE" "$APP_ROOT"
OLD_DIR="$APP_DIR"
APP_DIR="$(app_folder "$APP_ROOT")"
if [ "$APP_DIR" != "$OLD_DIR" ]; then   # point the service and the update commands at the new folder
  mkdir -p "$(dirname "$DROPIN")"
  printf '[Service]\nWorkingDirectory=%s\n' "$APP_DIR" > "$DROPIN"
  for command in /usr/local/bin/orion-update /usr/local/bin/orion-update-server; do
    [ -f "$command" ] && cp -a "$command" "$BACKUP_DIR/" && sed -i "s#^cd $OLD_DIR\$#cd $APP_DIR#" "$command"
  done
fi

# .env is deployment-specific and is deliberately preserved across source updates.
[ -f "$BACKUP_DIR/orion.env" ] && cp -a "$BACKUP_DIR/orion.env" "$APP_DIR/.env"
if id orion &>/dev/null; then
  chown orion:orion "$APP_DIR/.env" 2>/dev/null || true
fi

systemctl daemon-reload
info "Starting Orion"
systemctl start "$SERVICE" || true
sleep 8
systemctl is-active --quiet "$SERVICE" || {
  journalctl -u "$SERVICE" -n 60 --no-pager
  info "Restoring the pre-update Orion source"
  systemctl stop "$SERVICE" || true
  mv "$APP_ROOT" "$BACKUP_DIR/orion-failed-new"
  mv "$BACKUP_DIR/orion-previous" "$APP_ROOT"
  if [ "$APP_DIR" != "$OLD_DIR" ]; then
    rm -f "$DROPIN"
    for command in orion-update orion-update-server; do [ -f "$BACKUP_DIR/$command" ] && cp -a "$BACKUP_DIR/$command" /usr/local/bin/; done
    systemctl daemon-reload
  fi
  systemctl start "$SERVICE" || true
  fail "The update was rolled back. Diagnostics and the failed new source are in $BACKUP_DIR."
}

NEW_VERSION="$(node -p "require('$APP_DIR/package.json').version" 2>/dev/null || echo unknown)"
HTTP="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:3001/ || true)"
ok "Orion updated: $CURRENT_VERSION → $NEW_VERSION"
ok "Service active; web interface HTTP $HTTP"
echo "Backup: $BACKUP_DIR"
