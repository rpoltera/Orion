# Orion for Roku — 2.7.148

The native SceneGraph/BrightScript Roku app for [Orion](../README.md).

## Features

- **Home** — sections, order and visibility follow the server's **Settings → Home Layout**
- **Home trailers** — preview trailers play on Home unless the server's Home settings turn them off
- **Menu** — Home, TV Shows, Movies, Music, Live TV, Music Videos, Search and Settings
- **Movies and TV** — browse by collection, network and category, with TV episode lists
- **Library grid** — scroll down a library page for a full-page poster grid with a # A–Z bar
- **Music and music videos** — music playback, and music videos that play one after another
- **Live TV** — Orion's live channels with a program guide
- **Search** — search your Orion library
- **Profiles** — pick a profile and sign in with its PIN or password
- **Doorbell pop-up** (optional) — while something plays, a doorbell picture appears bottom right, and the show can pause. See [the doorbell guide](../Orion_Integrations/DOORBELL.md)
- **Volume leveling** — on by default; turn it off in the app's Settings. The app sends this choice to the server when starting library video

## Requirements

- An Orion server that provides the Home layout (`/api/roku/catalog?home=1`). With an older server, the app reports that the server needs updating.
- Jumping by letter in the library grid needs a server that sends letter positions. The server code in this repository does not send them yet.
- A server address the Roku can reach, such as `http://<server-ip>:3001` on your home network

## Sideloading

1. Zip the **contents** of this folder, so that `manifest` is at the top level of the zip. Include only `manifest`, `source`, `components` and `images`; Roku's package analysis flags other files such as this README.
2. Enable **Developer Mode** on the Roku.
3. Open `http://<roku-ip>` from a computer on the same network, sign in, and upload the zip.
4. Open Orion on the Roku.

## First-Time Setup

1. If the app asks for a server, or shows **Press \* to connect Orion**, enter your server address. The app tests it before saving.
2. Select your profile.
3. Confirm your email address when asked. The Roku may offer to share the email from your Roku account; you can edit it.
4. Enter the profile's PIN or password.

The email is saved on the Roku after a successful sign-in. The profile's PIN or password is what signs you in.

## Settings

Choose **Settings** in the menu, or press **\*** while browsing:

| Option | What it does |
|---|---|
| Edit server address | Tests and saves a new address. Changing servers signs you out |
| Test connection | Checks the saved server |
| Volume leveling | Turns volume leveling on or off |
| Back | Returns to browsing |

## Profile Access

In Orion, use **Settings → Users** to control what a profile or group can access. The server filters what the Roku is shown according to the signed-in profile.

## Privacy and Terms

- [Privacy Policy](../PRIVACY.md)
- [Terms of Use](../TERMS.md)

## License

[MIT](../LICENSE)
