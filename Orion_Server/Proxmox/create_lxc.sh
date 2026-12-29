#!/usr/bin/env bash
# Makes a container on a Proxmox host and installs Orion in it. Run this on the host, not in a container:
#   bash <(curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox/create_lxc.sh)
# It offers an auto install and a custom install. With the word auto after it, not even that is asked.
set -Eeuo pipefail

RAW="${ORION_RAW:-https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox}"
say()  { printf '\n\033[36m== %s\033[m\n' "$*"; }
fail() { printf '\033[31m%s\033[m\n' "$*" >&2; exit 1; }
# Windows to answer in. Cancel stops the script; until the last window nothing has been changed.
window() { whiptail --backtitle 'Orion Media Server' --title 'Orion' "$@" 3>&1 1>&2 2>&3; }
stopped() { fail 'Stopped. Nothing was changed.'; }
ask()     { window --inputbox "$1" 10 66 "$2" || stopped; }                       # ask <question> <usual answer>
secret()  { window --passwordbox "$1" 10 66 || stopped; }
choose()  { local text=$1 usual=$2; shift 2; window --default-item "$usual" --menu "$text" 18 66 "$(($# / 2))" "$@" || stopped; }   # then <name> <words> for each
yes_to()  { window --yesno "$1" "${2:-10}" 66; }
in_container() { pct exec "$id" -- "$@"; }

# Storages that can hold <content>, one name a line.
storages() { pvesm status --content "$1" 2>/dev/null | awk 'NR > 1 && $3 == "active" { print $1 }'; }

# Where the container goes: this computer's own storage, unless somebody chooses another.
usual_storage() { storages rootdir | grep -m1 '^local-' || storages rootdir | head -1; }

usual_settings() {
  storage=$(usual_storage)
  [ -n "$storage" ] || fail 'No storage on this host can hold a container.'
  name=orion disk=32 memory=4096 cores=4 network='bridge=vmbr0,ip=dhcp' password='' shares=()
}

own_settings() {
  local -a list=(); local one again bridge address gateway
  while read -r one; do list+=("$one" "$(pvesm status --storage "$one" | awk 'NR == 2 { printf "%d GB free", $6 / 1048576 }')"); done < <(storages rootdir)
  storage=$(choose 'Where should the container go?' "$storage" "${list[@]}")
  name=$(ask 'Name of the container' "$name")
  disk=$(ask 'Disk, in GB. Your movies are not on it, only Orion and its pictures.' "$disk")
  memory=$(ask 'Memory, in MB' "$memory")
  cores=$(ask 'Processor cores' "$cores")
  bridge=$(ask 'Network bridge' vmbr0)
  address=$(ask 'Address, such as 192.168.1.50/24. Leave dhcp for an automatic one.' dhcp)
  network="bridge=$bridge,ip=$address"
  if [ "$address" != dhcp ]; then gateway=$(ask 'Router (gateway)' "${address%.*}.1"); network+=",gw=$gateway"; fi
  while :; do
    password=$(secret 'A password for the container, at least 5 characters. Leave it empty for none: its Console then opens for whoever is signed in to Proxmox.')
    [ -n "$password" ] || break
    again=$(secret 'The password once more')
    [ "$password" = "$again" ] && [ ${#password} -ge 5 ] && break
    window --msgbox 'They are not the same, or too short.' 8 66
  done
  if yes_to 'Are your movies and shows on a NAS (Samba share)?'; then own_nas; fi
  yes_to "Make this container?\n\nName: $name\nStorage: $storage, $disk GB\nMemory: $memory MB, $cores cores\nNetwork: $network\nNAS shares: ${shares[*]:-none}" 16 || stopped
}

own_nas() {
  local share
  nas=$(ask 'Address of the NAS, such as 192.168.1.10' '')
  nas_user=$(ask 'User on the NAS' guest)
  nas_password=$(secret 'Password on the NAS. Leave it empty for none.')
  while :; do
    share=$(ask "Name of a share. Leave it empty when you have them all.\n\nSo far: ${shares[*]:-none}" '')
    [ -n "$share" ] || break
    shares+=("$share")
  done
}

# The newest Ubuntu LTS this Proxmox offers, downloaded when it isn't here yet. Sets $template.
get_system() {
  local place name
  place=$(storages vztmpl | grep -x local || storages vztmpl | head -1)
  [ -n "$place" ] || fail 'No storage on this host can hold container templates. Allow "Container template" on one, under Datacenter > Storage.'
  pveam update > /dev/null || echo 'The list of systems could not be renewed; the old one is used.'
  name=$(pveam available --section system | awk '{ print $2 }' | grep -E '^ubuntu-(22|24)\.04-standard.*amd64' | sort -V | tail -1) || true
  if [ -n "$name" ]; then
    pveam list "$place" | grep -qF "$name" || pveam download "$place" "$name"
    template="$place:vztmpl/$name"
  else
    template=$(pveam list "$place" | awk '{ print $1 }' | grep -E 'ubuntu-(22|24)\.04-standard' | sort -V | tail -1) || true
  fi
  [ -n "$template" ] || fail 'Proxmox offers no Ubuntu 24.04 or 22.04. Look under your storage > CT Templates > Templates.'
}

wait_for_network() {
  for _ in $(seq 45); do in_container getent hosts github.com > /dev/null 2>&1 && return; sleep 2; done
  fail "The container has no internet connection. Look at its network settings, then remove it with: pct destroy $id --force"
}

add_shares() {
  local share folder
  for share in "${shares[@]}"; do
    folder="/mnt/${share//[^A-Za-z0-9_.-]/_}"
    in_container mkdir -p "$folder"
    printf 'username=%s\npassword=%s\n' "$nas_user" "$nas_password" | in_container bash -c 'umask 077; cat > /etc/orion-nas'
    printf '//%s/%s %s cifs credentials=/etc/orion-nas,iocharset=utf8,file_mode=0755,dir_mode=0755,noperm,_netdev,nofail 0 0\n' "$nas" "${share// /\\040}" "$folder" \
      | in_container tee -a /etc/fstab > /dev/null
    if in_container mount "$folder"; then echo "$share is at $folder"; else echo "$share could not be opened. Look at /etc/fstab in the container later."; fi
  done
}

main() {
  command -v pveversion > /dev/null || fail 'This is not a Proxmox host.'
  [ "$EUID" -eq 0 ] || fail 'Run this as root on the Proxmox host.'

  usual_settings
  if [ "${1:-}" != auto ]; then
    local way
    way=$(choose 'How do you want to install Orion?' 'Auto install' 'Auto install' 'No questions' 'Custom install' 'Your own size, address and NAS')
    [ "$way" = 'Auto install' ] || own_settings
  fi
  id=$(pvesh get /cluster/nextid)

  say 'Getting Ubuntu'
  get_system

  say "Making container $id"
  local features=nesting=1
  [ ${#shares[@]} -eq 0 ] || features+=',mount=cifs'
  pct create "$id" "$template" --hostname "$name" --cores "$cores" --memory "$memory" --net0 "name=eth0,$network" --rootfs "$storage:$disk" \
    --unprivileged 0 --features "$features" --ostype ubuntu --onboot 1 --cmode "$([ -n "$password" ] && echo tty || echo shell)"
  pct start "$id"
  wait_for_network
  [ -z "$password" ] || printf 'root:%s\n' "$password" | in_container chpasswd
  if [ ${#shares[@]} -gt 0 ]; then
    in_container bash -c 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq cifs-utils' > /dev/null
    add_shares
  fi

  say 'Installing Orion. This takes 5 to 15 minutes'
  curl -fsSL "$RAW/install_container.sh" | in_container bash -c 'cat > /root/install-orion.sh'
  in_container bash /root/install-orion.sh || fail "The installation stopped. Container $id is still there: look at the lines above, then remove it with: pct destroy $id --force"
}

main "$@"
