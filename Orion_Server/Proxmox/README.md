# Orion on Proxmox

One command does everything. **You don't make a container or install an operating system first.**

1. In Proxmox, click your host on the left, then **Shell**.
2. Paste this and press Enter:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox/create_lxc.sh)
```

3. A window opens. Choose with the arrow keys and Enter:
   - **Auto install**: no questions. You get 4 processor cores, 4 GB of memory, a 32 GB disk and an address from your router.
   - **Custom install**: a few questions about size, address, password and your NAS. The usual answers are filled in, and nothing is made until you say yes at the end.
4. Wait 5 to 15 minutes. At the end it shows the address to open.

## What it does for you

- downloads Ubuntu
- makes the container and starts it, also after every restart of the host
- connects your NAS shares, with a custom install
- installs Node.js, FFmpeg and Orion, starts Orion and checks that it answers

Not included: a graphics card. Orion runs without one; to convert video with it, pass it through to the container yourself.

The container is a *privileged* one, because it opens NAS shares itself.

Want no window either? Put `auto` at the end of the command:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox/create_lxc.sh) auto
```

An auto install sets no password for the container. Its **Console** opens for whoever is signed in to Proxmox.

## Update

Open the container's **Console** and enter `orion-update`. It keeps the old version and puts it back if the new one does not start.

**Installed before December 30, 2026?** Use this the first time:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox/update_container.sh)
```

## You already have a container?

In a new Ubuntu or Debian container, enter this as root instead:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Proxmox/install_container.sh)
```
