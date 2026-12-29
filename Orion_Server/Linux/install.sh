#!/usr/bin/env bash
# Installs the Orion server on Ubuntu or Debian. Run it as root:  sudo bash install.sh
# It is the same installation as inside a Proxmox container, so it is taken from there.
set -euo pipefail
script=$(mktemp); trap 'rm -f "$script"' EXIT
curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox/install_container.sh -o "$script"
bash "$script"
