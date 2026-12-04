# Orion in Home Assistant

The Orion integration shows your TVs and web browsers in Home Assistant and lets automations put a camera picture or a message on them. It is optional. If you only want doorbell pop-ups, the [simple doorbell](DOORBELL.md) is enough.

## What you get

- A **media player** for each TV and web browser Orion knows about, named "Orion ...". It reports only; it cannot pause, change channels or switch the TV from Home Assistant's controls.
  - Orion Android app: shows playing, with the channel name.
  - Roku: on or off, from the Roku itself.
  - Other players: a rough guess from when Orion last heard from them.
- An action, **Show on Orion TVs** (`orion.show_camera`).
- A blueprint, **Orion doorbell**.

## Install

First install the integrations service on your Orion server: see [README.md](README.md#install-on-the-machine-running-orion). Developed with Home Assistant 2026.11.

1. In Orion, open **Settings, Integrations, Home Assistant**.
2. Press **Download**.
3. Unzip into your Home Assistant configuration folder, the one holding `configuration.yaml`. You should now have `custom_components/orion` and `blueprints/automation/orion`. (You can also copy these two folders from [`home-assistant`](home-assistant).)
4. Restart Home Assistant.
5. In Home Assistant: **Settings, Devices & services, Add integration, Orion**.
6. Enter the Orion address and key shown on Orion's Home Assistant page.

The Orion page shows **Connected** once Home Assistant is talking to it.

### Or set it up in YAML

`configuration.yaml`:

```yaml
orion:
  host: ORION-ADDRESS:3003
  key: !secret orion_key
```

`secrets.yaml`:

```yaml
orion_key: "paste the key from Orion here"
```

## Set up a doorbell automation

1. In Orion's **Doorbell** page, untick **Watch the doorbell** and save. While it is ticked, Orion refuses doorbell alerts from Home Assistant so you never get two.
2. In Home Assistant: **Settings, Automations & scenes, Blueprints, Orion doorbell**.
3. Fill in:

| Field | Meaning |
|---|---|
| Doorbell camera | Where the picture comes from. |
| TVs and web browsers | Which screens show it. Empty means the ones ticked in Orion. |
| TVs that pause | These pause while it is up. Choose them from those above. With those empty, Orion's pause choices apply. |
| Person sensor, Package sensor, Doorbell button | Use any or all. |
| Name shown on the TV | For example, Front door. |
| Seconds the picture stays up | 5 to 120. |
| Quiet seconds between person alerts | Stops repeats. |
| Also send to the phone | Needs the [phone script](DOORBELL.md#phone-notifications-optional). |

To try it, start something playing, then open the automation and choose **Run actions**. It sends a "Doorbell test" notice.

## Use the action yourself

```yaml
action: orion.show_camera
data:
  camera: camera.driveway          # optional; leave out for a message only
  tvs:                             # optional; empty means the TVs ticked in Orion
    - media_player.orion_living_room
  pause_tvs: []                    # optional
  kind: notice                     # notice, person, package or ring
  message: Washer finished
  where: Laundry
  seconds: 20
  phone: false
```

`notice` works whether or not the simple doorbell is on. The other kinds are doorbell events. The pop-up appears only on screens running the Orion Android app, the Orion Roku app (2.7.147 or later) or Orion in a web browser, while they are playing.

## If something is wrong

| Problem | Try |
|---|---|
| Orion is not in Add integration | Check the folder is `custom_components/orion`, then restart Home Assistant. |
| "Orion refused the key" | Copy the key again from Orion's Home Assistant page. |
| "The simple doorbell is on" | Untick **Watch the doorbell** in Orion. |
| TVs are missing | A TV or browser appears after it has used Orion, or after **Find TVs** on the Doorbell page (Rokus). |
| An action runs but nothing shows | The screen must run a supported player and be playing, and **Show the picture on the TV** must be ticked in Orion. Reload a browser tab that has been open a long time. |

The key lets Home Assistant put things on your TVs. Keep it private, and keep port 3003 on your home network.
