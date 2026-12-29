# Orion for Roku — 2.26.176

The native SceneGraph/BrightScript Roku app for [Orion](../../README.md).

## Features

- **One look on every page** — the highlighted title's name, episode and story at the left, its picture or trailer at the upper right, the page in the picture's own colour; when you move quickly it goes straight to the title you stop at
- **Home** — sections, order and visibility follow the server's **Settings → Home Layout**
- **Home trailers** — preview trailers play on Home unless the server's Home settings turn them off
- **Menu** — Home, TV Shows, Movies, Music, Live TV, Music Videos, Search and Settings
- **Movies and TV** — browse by collection, network and category, with TV episode lists
- **TV Shows and Movies pages** — rows of posters with the highlighted title's picture, story and trailer (or random scenes from the movie) above them; a show opens its seasons, then its episodes
- **While playing** — Skip Intro, Next Episode with a countdown, pictures while you fast-forward, and choices of quality, language and subtitles
- **Direct play** — Auto, Force or Never, in the app's Settings and in the player
- **Watchlist** — add titles, and find them on Home
- **Title page** — watch, resume, trailer, cast, and choices of quality, language and subtitles
- **Voice while watching** — say pause, play, skip ahead or back, start over or next episode into the Roku voice remote
- **Library grid** — scroll down a library page for a full-page poster grid with a # A–Z bar
- **Music and music videos** — music playback, and music videos that play one after another
- **Live TV** — Orion's live channels with a program guide; the highlighted channel plays live at the top. Channels with the retro look start with static
- **Search** — search your Orion library
- **Profiles** — pick a profile and sign in with its PIN or password; away from home you type the name
- **Watch together** — join a party with its number (Settings → Watch together), or start one: press Down while a movie or an episode plays and choose Watch together. The TV keeps step with everybody else and shows the faces of those with a camera; a Roku has no camera itself. Invitations pop up with Join and Not now, and the trailers of whoever started the party play here too
- **Doorbell pop-up** (optional) — while something plays, a doorbell picture appears bottom right, and the show can pause. See [the doorbell guide](../../Doorbell_and_Home_Assistant/DOORBELL.md)
- **Watch times** — warns before the time set for this TV is over, then shows the words and the picture chosen on the server, until it may play again
- **Volume leveling** — on by default; turn it off in the app's Settings. The app sends this choice to the server when starting library video

## Requirements

- An Orion server that provides the Home layout (`/api/roku/catalog?home=1`). With an older server, the app reports that the server needs updating.
- The full banners (words, wide guide pictures and page colours) need a server from December 28, 2026 or later
- A server address the Roku can reach, such as `http://<server-ip>:3001` on your home network

## Sideloading

1. Download [`orion-roku.zip`](orion-roku.zip) from this folder. To make it yourself, zip `manifest`, `source`, `components` and `images`, and nothing else, with `manifest` at the top level.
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

- [Privacy Policy](../../PRIVACY.md)
- [Terms of Use](../../TERMS.md)

## License

[MIT](../../LICENSE)
