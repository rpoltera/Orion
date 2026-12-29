# Orion doorbell pop-ups

When someone is at the door while a show is playing, a small picture appears in the bottom right corner of the screen. The show keeps playing, or pauses if you choose.

This is the **simple doorbell**. It is optional. If you would rather build it as a Home Assistant automation, see [HOME_ASSISTANT.md](HOME_ASSISTANT.md).

## Before you start

- Install the integrations service: see [README.md](README.md#install-on-the-machine-running-orion).
- Something to show it on: a TV running the Orion Android app, a Roku with Orion 2.7.147 or later ([Roku app](../Media_Player/Roku/README.md)), or Orion in a web browser opened by its home `http` address. LG webOS and other players cannot show the picture yet.
- A doorbell or camera, connected one of two ways: through Home Assistant, or with its own still-picture address.

## Open the settings

In Orion, sign in as an administrator and open **Settings, Integrations, Doorbell**. There is no separate password. If Orion has no accounts at all, no sign-in is needed on your home network.

## Choose your doorbell

### With Home Assistant

1. Open **Settings, Integrations, Home Assistant**. Enter your Home Assistant address and a long-lived access token (in Home Assistant: your name, Security, Long-lived access tokens), then **Save and test**.
2. Back on the **Doorbell** page, press **Find my doorbell**.
3. Choose the camera, and any of: person sensor, package sensor, doorbell button.
4. **Save**, then **Check the camera picture**.

### Without Home Assistant

1. Enter the camera's still-picture address, with its user name and password if it needs them.
2. Have your camera, doorbell or other system call the web address shown at the bottom of the Doorbell page when something happens. Set `type` to `person`, `package` or `ring`. Keep that address private; it contains a key.

## Choose the TVs

Under **Which TVs show the picture**:

- Tick only the TVs that should show it. Every new TV starts unticked.
- Rename them so you know which is which.
- **Find TVs** searches your network for Rokus. You can also add a TV by IP address.
- A Roku gets its tick box after its updated Orion app has played something. A web browser appears after it has opened Orion; reload a tab that was already open when you installed or updated.
- Tick **Pause the show while the doorbell picture is up** under a TV to pause it. The show resumes when the picture goes away, or sooner if you press OK.

Press **Save**.

## Other settings

| Setting | What it does |
|---|---|
| Watch the doorbell | Turns the simple doorbell on or off. Untick it if Home Assistant handles your doorbell. |
| Show the picture on the TV | Master switch for TV pop-ups, including ones from Home Assistant. |
| Send a notification to the phone | Needs the optional phone script, below. |
| Name shown on the TV | For example, Front door. |
| Seconds the picture stays up | 5 to 120. |
| Quiet seconds | How long before the same kind of alert shows again. |

## Test it

Start something playing on a ticked TV, then press **Show a test on the TV**.

## Phone notifications (optional)

Uses an [ntfy](https://ntfy.sh) server, your own or a public one. Copy `phone-notifications/orion-phone.example.json` to `/etc/orion-phone.json`, fill in your Orion address, ntfy address, topic and token, and run `phone-notifications/orion_phone.py` as a service. Anyone who knows an unprotected topic can read it, so protect yours.

## Limits

- The picture is a still that refreshes about once a second. It is not live video and has no sound.
- The pop-up appears only while something is playing, not on menus or over trailers.
- To resume a paused show sooner, press **OK** on a TV, or **Enter** in a browser.
- Channels are live and only about half a minute is kept. A short pause carries on where it stopped; after a long one the show skips ahead.
- Keep port 3003 on your home network. Do not forward or tunnel it.

## If something is wrong

| Problem | Try |
|---|---|
| Integrations is missing in Orion's Settings | Rebuild the Orion web interface, then reload the page. |
| The page says to sign in | Sign out of Orion and back in, using an administrator account. |
| Settings do not open through an https address | Use Orion by its home network address. |
| Nothing appears | Check the screen is ticked, runs one of the supported players, and is playing something. |
| Nothing appears in the browser | Reload the Orion tab. Open Orion by its home `http` address, not an outside `https` one. |
| No picture | Press **Check the camera picture**; the page shows what went wrong. |

Your keys, tokens and camera password are stored on your Orion server in `/var/lib/orion/doorbell/config.json`, readable only by the service.
