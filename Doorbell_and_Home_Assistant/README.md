# Orion integrations: doorbell, TV pop-ups and Home Assistant

Everything here is optional. No addresses, keys or tokens are included; each install creates or asks for its own.

Guides: **[Doorbell setup](DOORBELL.md)** and **[Home Assistant setup](HOME_ASSISTANT.md)**.

## What it does

- **Doorbell pop-up:** while a show is playing, a person, package or ring shows a refreshing still picture in the bottom right corner. Each screen is chosen separately, and each can keep playing or pause.
- **Home Assistant:** TVs and web browsers appear as media players (reporting only), and the action `orion.show_camera` puts a camera or a message on them. A blueprint builds the doorbell automation.
- **Settings:** Orion, Settings, Integrations. They use Orion's own sign-in (administrators only). If Orion has no accounts, no sign-in is needed on the home network.

## Install (on the machine running Orion)

Needs Linux with systemd, Python 3 and a copy of this repository. `ffmpeg` is used, if present, to shrink large camera pictures.

```bash
cd Doorbell_and_Home_Assistant
sudo bash install.sh
```

Then rebuild the Orion web interface as you normally do, so the **Integrations** settings appear. Open **Settings, Integrations, Home Assistant** and follow the steps there.

The service listens on port 3003. Keep it on your home network; do not forward or tunnel that port.

## TV support

| TV app | Pop-up picture |
|---|---|
| Orion Android app (`Source_Code/server/iptv-app`) | Yes |
| Orion Roku app 2.7.147 or later (`Media_Player/Roku`) | Yes |
| Orion in a web browser, opened by its home `http` address | Yes |
| LG webOS, other players | Listed, but cannot show it yet |

A Roku or a browser appears in the list once its Orion player has been used; new ones start unticked.

The Android app page is in `Source_Code/server/iptv-app`. Packaging it into an APK is not included here.

## Phone notifications (optional)

`phone-notifications/orion_phone.py` forwards doorbell alerts to an [ntfy](https://ntfy.sh) server. Copy `orion-phone.example.json` to `/etc/orion-phone.json`, fill in your own values, and run the script as a service. Keep that file private.

## Limits

- Channels are live and only about half a minute is kept, so a long pause skips ahead.
- The picture is a still that refreshes about once a second, without sound.

## Third party

`hls.min.js` in the TV app folder is [hls.js](https://github.com/video-dev/hls.js), Apache License 2.0.

## Test

```bash
cd Doorbell_and_Home_Assistant/doorbell-service && python3 test.py
```
