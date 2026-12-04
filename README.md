# Orion

> A self-hosted **media server, IPTV and 24/7 channel platform**. Browse and play your movies, TV shows, music and music videos, or turn your library and IPTV sources into **live broadcast channels** with hardware transcoding and HLS streaming.

![Orion Logo](Orion_Server/assets/icon.png)

**Status:** Alpha &nbsp;·&nbsp; **License:** MIT

---

## What Orion does

- **Media library** — browse and play movies, TV shows, music and music videos, with collections and custom libraries
- **24/7 channels** — your library becomes scheduled live channels, like your own cable TV station
- **IPTV** — import M3U/M3U8 sources and rebroadcast them as HLS
- **Doorbell pop-ups and Home Assistant** - see who is at the door on the TV, and tie Orion into your home ([details](#-doorbell-and-home-assistant))
- **TV apps** — a native Roku client in [`Orion_Roku`](Orion_Roku) and an LG webOS app in [`Orion_webOS`](Orion_webOS)

---

## 👤 Creator

Created by **Raymond Poltera**

---

## ✨ Features

### 🏠 Home and Library
- **Configurable Home page** — choose which sections appear and their order in Settings → Home Layout
- Home sections include Continue Watching, recently released and recently added movies, TV series, new episodes, recommendations, collections, holiday collections, music and music videos
- **Collections** — auto collections, holiday collections with seasonal artwork, and custom libraries
- **Trailer previews** and a Home page trailer hero
- **Users** — profiles with PIN/password sign-in and per-user or per-group media access
- Metadata and artwork sources including TMDB, OMDb, YouTube, Last.fm and Fanart.tv (API keys are set in Settings)

### 🎬 Library Scanner
- Scans local folders or mounted network shares for movies, TV shows, music and music videos
- Re-scan on demand or on a schedule

### 🌐 Pluto TV
- Includes playback handling for Pluto TV live sources

### 📺 Roku Client
- Home sections, order and visibility come from the server's Home Layout
- Movies, TV, music, music videos, search and live TV
- Profile sign-in, with access rules enforced by the server
- Optional doorbell pop-up while something plays (version 2.7.147 or later)

See [Roku setup](#-roku-setup) below.

### 📺 LG webOS App
- A web app for LG TVs, currently version 0.6.1, in [`Orion_webOS`](Orion_webOS)

### 📡 Channel Engine
- **24/7 custom channels** — built from your library with rotating playlists and time-blocked schedules
- **Per-episode playout** — each episode is played by its own ffmpeg process into one continuous HLS channel, so a bad file costs only that episode
- **Pre-segmented playback** — pre-built HLS renditions can be copied without re-encoding; a channel can optionally be served directly from them with no ffmpeg process
- **Live IPTV** — import M3U/M3U8 sources and rebroadcast them to your network
- **Program guide** — what's playing now and next

### ⚡ Hardware Transcoding
- **NVIDIA NVENC**, including multiple GPUs, with channels assigned across them
- **Intel QSV** and **AMD AMF** encoder detection
- **CPU fallback** with `libx264`
- Configurable bitrate, resolution and audio settings

Hardware support varies between Orion's playback paths. The 24/7 playout engine decodes on the CPU and transcodes with NVENC.

### 🔄 Services

| Service | Port | Purpose |
|---|---|---|
| `orion` | 3001 | API · web UI · playout engine · channel scheduling |
| `orion-preseg` (optional) | 3002 (local only) | Pre-segmentation worker — builds HLS-ready renditions ([`preseg-service.js`](Orion_Server/server/preseg-service.js)) |
| `orion-convert` (optional) | 3003 (local only) | Converts 10-bit video to 8-bit ([`convert-service.js`](Orion_Server/server/convert-service.js)) |

The installer sets up **only the `orion` service**. To use either worker, run it yourself or create a systemd unit for it.

### 🗄️ Storage

**SQLite database** (`/var/lib/orion/orion.db`):

| Table | Contents |
|---|---|
| `item_details` | Per-item metadata |
| `hls_status` | Pre-segmentation state per file |
| `convert_status` | Conversion queue state (created by `orion-convert`) |
| `meta` | System metadata and migration state |
| `kv_objects` / `kv_arrays` | Key/value storage for settings and lists |

**Files** in `/var/lib/orion/` include:

| Path | Purpose |
|---|---|
| `config.json` | Main configuration |
| `iptv_channels.json` | IPTV channel catalog |
| `sf/config.json` | StreamForge transcoding settings |
| `sf/channels.json` | Custom channel definitions |
| `sf/streams.json` | Stream state |
| `sf/preseg.json` | Pre-segmentation records |
| `sf/preseg-queue.json` | Pending pre-segmentation jobs |
| `sf/probe-cache.json` | Cached ffprobe results |
| `sf/hls/{id}/` | HLS manifests and segments for each channel |

### 🤖 AI
AI features can use **Anthropic**, **OpenAI**, or a local **Ollama** model. Choose the provider in Settings → AI.

### 📊 System Status
Settings includes **System Status**, **Background Services**, **Scheduler**, **Activity** and **Debug** pages.

### 🎨 Themes
Disney+ · Plex Classic · Netflix Dark · Midnight Purple · Emerald Night

---

## 🔔 Doorbell and Home Assistant

New in December 2026. Everything here is optional.

| Feature | Details |
|---|---|
| Doorbell pop-up | A person, package or ring shows a refreshing still picture in the bottom right of the screen while a show plays |
| Pause or keep playing | Chosen separately for each TV |
| Choose your TVs | Orion lists the TVs and web browsers it knows; only the ones you choose show anything |
| Any doorbell | A Home Assistant camera and sensors, or a camera's picture address plus a web trigger |
| Home Assistant integration | TVs appear as media players; the action `orion.show_camera` and a doorbell blueprint put cameras and messages on them |
| Settings | Orion, Settings, **Integrations**, using your Orion administrator sign-in |
| Android TV app page | In [`Orion_Server/server/iptv-app`](Orion_Server/server/iptv-app); packaging it as an APK is not included |
| Phone notifications | Optional, through an ntfy server |

**Guides**

- [Install the integrations service](Orion_Integrations/README.md)
- [Doorbell setup](Orion_Integrations/DOORBELL.md)
- [Home Assistant setup](Orion_Integrations/HOME_ASSISTANT.md)

The Orion Android app, the Roku app (2.7.147 or later) and Orion in a web browser on your home network can show the pop-up; the LG webOS app cannot yet.

A movie database (TMDB) key is no longer built into `Orion_Server/index.js`; enter your own in Orion's metadata settings.

---

## 🚀 Getting Started

### Proxmox LXC install

Run on the **Proxmox host**:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/create_lxc.sh)
```

The script asks for storage, memory, CPU, disk, network and NAS (Samba/CIFS) settings. It creates a **privileged** Ubuntu 22.04 container and installs:

- Node.js 20
- FFmpeg (Ubuntu package)
- yt-dlp
- Orion, with the `orion` systemd service

The script does **not** set up GPU passthrough or NVIDIA drivers. Configure those separately for hardware transcoding.

> ⚠️ **Fresh installs only.** The container install script ([`install_container.sh`](Orion_Server/scripts/install_container.sh)) deletes `/opt/orion` and `/var/lib/orion`. Do not run it on an existing Orion installation — you will lose your database and settings.

### Manual install (Linux)

**Prerequisites:**
- Node.js 20
- FFmpeg in `$PATH` (built with NVENC for NVIDIA hardware encoding)

```bash
git clone https://github.com/rpoltera/Orion.git
cd Orion/Orion_Server
npm install
npm run react-build
node server/index.js
```

Open `http://<host>:3001` in your browser.

---

## 📺 Roku Setup

1. Zip the **contents** of [`Orion_Roku`](Orion_Roku), so that `manifest` is at the top level of the zip.
2. Enable **Developer Mode** on the Roku.
3. Open `http://<roku-ip>` from a computer on the same network, sign in, and upload the zip.
4. Open Orion on the Roku, enter your server address (`http://<server-ip>:3001`), and sign in to a profile.

The Roku app needs a server version that provides the Home layout, so keep the server and app up to date together.

---

## ⚠️ Platform Support

| Platform | Status |
|---|---|
| **Linux — Proxmox LXC** | ✅ Primary supported target |
| **Linux — bare metal / VM** | ❓ Expected to work |
| **Windows** | 🚧 In development |
| **macOS** | ❓ Untested |

---

## 📡 Managing the Server

Inside the container:

```bash
systemctl status orion
systemctl restart orion
journalctl -u orion -f
```

Installs made with the script also get two update commands. Both use `git pull`, so check for local code changes first.

```bash
orion-update           # pull, install, rebuild the web UI, restart
orion-update-server    # pull, install and restart, without rebuilding the web UI
```

---

## 🔒 Privacy and Terms

- [Privacy Policy](PRIVACY.md)
- [Terms of Use](TERMS.md)

---

## 📄 License

Orion is open source under the [MIT License](LICENSE).

Copyright (c) 2025 Raymond Poltera

Third-party components keep their own licenses.

---

## 🙏 Built With

Node.js · Express · React · SQLite · FFmpeg · NVIDIA Video Codec SDK · hls.js
