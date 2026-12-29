#!/bin/bash
# Runs create_lxc.sh against stand-ins for Proxmox's commands and its windows, and looks at what it asks of them.
set -euo pipefail
[ "$EUID" -eq 0 ] || exec sudo bash "$0"
here=$(cd "$(dirname "$0")/.." && pwd); fake=$(mktemp -d); export CALLS="$fake/calls" ANSWERS="$fake/answers"
make() { printf '#!/bin/bash\n%s\n' "$2" > "$fake/$1"; chmod +x "$fake/$1"; }
make pveversion 'echo pve-manager/9.3.1'
make pvesh 'echo 105'
make pvesm 'echo "Name Type Status Total Used Available %"; case $3 in rootdir) echo "big dir active 9 9 99000000 1"; echo "off dir inactive 0 0 0 0"; echo "local-lvm lvmthin active 9 9 88000000 1";; vztmpl) echo "local dir active 9 9 9 1";; *) echo "$3 dir active 9 9 99000000 1";; esac'
make pveam 'echo "pveam $*" >> "$CALLS"; [ "$1" = available ] && printf "system debian-13-standard_13.1-2_amd64.tar.zst\nsystem ubuntu-24.04-standard_24.04-2_amd64.tar.zst\nsystem ubuntu-25.10-standard_25.10-1_amd64.tar.zst\n"; exit 0'
make pct 'if [ "$1" = exec ]; then shift 3; case "$1" in getent|mount|mkdir) ;; *) body=$(cat);; esac; echo "in: $* <<${body:-}" | head -c 300 >> "$CALLS"; echo >> "$CALLS"; else echo "pct $*" >> "$CALLS"; fi'
# A window takes the next line of the answers: "usual" keeps what is filled in, "cancel" and "no" are the other button.
make whiptail 'answer=$(head -1 "$ANSWERS"); sed -i 1d "$ANSWERS"; echo "window: $*" >> "$CALLS"
[[ $answer != cancel && $answer != no ]] || exit 1
case "$*" in *--yesno*|*--msgbox*) exit 0;; *--menu*) usual=$6;; *) usual=${*: -1};; esac
[ "$answer" != usual ] || answer=$usual
printf %s "$answer" >&2'
export PATH="$fake:$PATH" ORION_RAW="file://$here/Orion_Server/Proxmox"
run() { local answers=$1; shift; : > "$CALLS"; printf "$answers" > "$ANSWERS"; bash "$here/Orion_Server/Proxmox/create_lxc.sh" "$@" > "$fake/out" 2>&1 < /dev/null; }
wrong() { echo "FAILED: $1"; cat "$CALLS" "$fake/out"; exit 1; }
has() { grep -qF -- "$1" "$CALLS" && echo "ok: $1" || wrong "$1"; }
hasnt() { ! grep -q -- "$1" "$CALLS" && echo "ok: no $1" || wrong "no $1"; }
usual='pct create 105 local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst --hostname orion --cores 4 --memory 4096 --net0 name=eth0,bridge=vmbr0,ip=dhcp --rootfs local-lvm:32 --unprivileged 0 --features nesting=1 --ostype ubuntu --onboot 1 --cmode'

echo '-- auto, from the window'
run 'usual\n' || wrong stopped
[ "$(grep -c '^window' "$CALLS")" = 1 ] || wrong 'only one window'
has 'pveam download local ubuntu-24.04-standard_24.04-2_amd64.tar.zst'; has "$usual shell"; has 'pct start 105'; has 'in: bash /root/install-orion.sh'; hasnt chpasswd

echo '-- auto, without any window'
run '' auto || wrong stopped
has "$usual shell"; has 'in: bash /root/install-orion.sh'; hasnt '^window'

echo '-- custom, the usual answers and a password'
run 'Custom install\nusual\nusual\nusual\nusual\nusual\nusual\nusual\nsecret1\nother\nok\nsecret1\nsecret1\nno\nyes\n' || wrong stopped
has "$usual tty"; has 'in: chpasswd <<root:secret1'

echo '-- custom, an address of its own and a NAS'
run "Custom install\nbig\nfilms\n64\n8192\n6\nvmbr1\n192.168.1.50/24\nusual\n\nyes\n192.168.1.10\nviewer\nit's \$me\nTV Shows\nmovies\n\nyes\n" || wrong stopped
has '--hostname films --cores 6 --memory 8192 --net0 name=eth0,bridge=vmbr1,ip=192.168.1.50/24,gw=192.168.1.1 --rootfs big:64'; has 'nesting=1,mount=cifs'; has '--cmode shell'
has "password=it's \$me"; has '//192.168.1.10/TV\040Shows /mnt/TV_Shows cifs'; has 'in: mount /mnt/movies'

echo '-- cancel, at the start, halfway and at the end'
for answers in 'cancel\n' 'Custom install\nusual\ncancel\n' 'Custom install\nusual\nusual\nusual\nusual\nusual\nusual\nusual\n\nno\nno\n'; do
  ! run "$answers" || wrong 'it went on'
  grep -q 'Nothing was changed' "$fake/out" || wrong 'no word about it'; hasnt '^pct'
done
rm -rf "$fake"
