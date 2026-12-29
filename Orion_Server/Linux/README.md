# Orion on Linux without Docker

## Ubuntu or Debian

[`install.sh`](install.sh) in this folder installs everything Orion needs, and starts Orion with the computer. Enter this as root:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Linux/install.sh)
```

To update later, enter `orion-update`.

## Any other Linux

You need Node.js 20 and FFmpeg (built with NVENC for NVIDIA cards).

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/rpoltera/Orion.git
git -C Orion sparse-checkout set Source_Code
cd Orion/Source_Code
npm install
npm run react-build
node server/index.js
```

## Then

Open `http://<your server>:3001` and make your account. After that, everybody else watches at `http://<your server>:3010`: the player has a port of its own, and port 3001 is for admins only. You can change it under Users.

If you have Docker, the [`Docker`](../Docker) folder is easier.
