# Orion

> A self-hosted **media server, IPTV and 24/7 channel platform**. Browse and play your movies, TV shows, music and music videos, or turn your library and IPTV sources into **live broadcast channels** with hardware transcoding and HLS streaming.

![Orion Logo](Source_Code/assets/icon.png)

**Status:** Alpha &nbsp;·&nbsp; **License:** MIT

## 🚀 Start here

**1. Install the server.** What do you want to run it on?

| Your system | What you get |
|---|---|
| [**Windows**](Orion_Server/Windows) | An installer: [**download the .exe**](https://github.com/rpoltera/Orion/raw/main/Orion_Server/Windows/orion-server-setup.exe) |
| [**Mac**](Orion_Server/Mac) | One command |
| [**Linux**](Orion_Server/Linux) | One command on Ubuntu and Debian |
| [**Docker**](Orion_Server/Docker) | A ready-made file |
| [**Proxmox**](Orion_Server/Proxmox) | One command: auto install or custom install |
| [**Unraid**](Orion_Server/Unraid) | A template |
| [**TrueNAS and HexOS**](Orion_Server/TrueNAS_HexOS) | A ready-made file |

**2. Get the app to watch with.** What do you watch on?

| Your device |
|---|
| [**Roku**](Media_Player/Roku) |
| [**LG TV**](Media_Player/LG_webOS) |
| [**Google TV and Android TV**](Media_Player/Google_TV) |
| [**Amazon Fire TV**](Media_Player/Fire_TV) |
| [**Samsung TV**](Media_Player/Samsung_Tizen) |
| [**Android phone or tablet**](Media_Player/Android) |
| [**iPhone and iPad**](Media_Player/iPhone) |
| [**Windows, Mac or Linux computer**](Media_Player/Windows_Mac_Linux) |

Any other device: open `http://<your server>:3010` in its browser.

**Extras:** [doorbell and Home Assistant](Doorbell_and_Home_Assistant) · [the source code](Source_Code), only for people who want to change Orion

---

## What Orion does

- **Media library** — browse and play movies, TV shows, music and music videos, with collections and custom libraries
- **24/7 channels** — your library becomes scheduled live channels, like your own cable TV station
- **Channel Builder** — rebuild a network the way it was, such as ABC in the 1990s, with commercials, station logo, holidays and an old-TV look ([details](#-channel-builder))
- **Add your own streams** — load any M3U/M3U8 playlist or stream address you have the right to use, and watch it on every device in your home
- **Doorbell pop-ups and Home Assistant** - see who is at the door on the TV, and tie Orion into your home ([details](#-doorbell-and-home-assistant))
- **Server** — for Docker, Proxmox, Linux, Unraid, TrueNAS and HexOS, Windows and Mac, all in [`Orion_Server`](Orion_Server)
- **Two addresses** — the server is for admins only; everybody else watches in the player, which has a port of its own ([details](#-server-and-player))
- **Watch together** — several homes watch the same movie in step, and see each other over the picture ([details](#-watch-together))
- **TV apps** — a native Roku client in [`Media_Player/Roku`](Media_Player/Roku), an LG webOS app in [`Media_Player/LG_webOS`](Media_Player/LG_webOS) and apps for [Google TV](Media_Player/Google_TV), [Fire TV](Media_Player/Fire_TV) and [Samsung TVs](Media_Player/Samsung_Tizen)
- **Computer apps** — for [Windows](https://github.com/rpoltera/Orion/raw/main/Media_Player/Windows_Mac_Linux/orion-windows-setup.exe), [Mac](https://github.com/rpoltera/Orion/raw/main/Media_Player/Windows_Mac_Linux/orion-mac.dmg) and [Linux](https://github.com/rpoltera/Orion/raw/main/Media_Player/Windows_Mac_Linux/orion-linux.AppImage) ([details](Media_Player/Windows_Mac_Linux))
- **Phone apps** — for [Android](Media_Player/Android) and for [iPhone and iPad](Media_Player/iPhone); Orion in a phone's browser has the same layout

---

## 👤 Creator

Created by **Raymond Poltera**

---

## ✨ Features

### 🏠 Home and Library
- **One look on every page** — title, episode and story at the left, picture or trailer at the right, the page in the picture's own colour; the same on the web and on Roku (2.24.173 or later). On the web the cover stands above the title, buttons play the title or open its page, and one button turns the sound of all trailers off. Collections, networks, categories, music, search and live TV pages have the same banner and cards, too. Music shows a silent music video by the artist, and IPTV Streams plays the channel you point at, with the show on now, its cover and its story when a guide knows them A show with a new episode names that episode and tells its story, a movie shows its length, genres and cast, and the web player shows the cover and the same details of whatever is playing
- **Ask in the search bar**: on every page, type what you want in your own words, such as "something funny from the 90s with Jim Carrey" or "play Seinfeld". With an AI set up in Settings (your own local one works), Orion finds it, plays it, opens the right page or puts it on your watchlist. It never changes a setting.
- **Downloads for a trip**: the phone and computer apps keep movies and episodes for watching without internet. Nobody can until an admin switches it on, with a cap at once and per month, a kind, a rating and genres for each person. A download disappears two weeks after the device last saw your server.
- **Your year and a weekly email**: an admin finds what they watched this year on the Admin page; nobody else can see it. The email lists what is new, only with titles that person may watch; it is off until an admin picks a day, and everybody can say no.
- **Missing subtitles**: choose a language, and Orion gets subtitles for a title that has none when somebody plays it: from your own OpenSubtitles account, or written from the sound by a speech server of your own. Your media folders stay as they are.
- **Shuffle** a show, on the web and on Roku (2.27.177 or later)
- **Movie series**: movies that belong together become a collection by themselves
- **Requests**: the normal search also shows movies and shows you don't have, each with a Request button. The request shows up on the Admin page, you say "It's coming" or no, and it is marked done by itself once the title is in the library. Kids' profiles and people with an age limit don't get this page.
- **Your own Radarr and Sonarr**: under Settings > Integrations you can enter their address and API key and pick a folder and quality. Orion then passes on the requests you say yes to. Off until you set it up.
- **Sign-ins on new devices**: the Admin page tells you when somebody signs in on a device they never used before, with a button to sign it out. With a mail or text account set up, the person and the admins get a message too.
- **Two-step sign-in**: each person can turn on a second step with any authenticator app, with eight spare codes for a lost phone. TVs work as well: type the code right after the password.
- **Episode pages**: a click never starts anything by surprise: it opens the title, also from Continue Watching, and a small button in the corner of a cover, or Play in the right-click menu, starts it at once. A click on an episode shows its picture, name, length and story before it plays, with the previous and next episode beside it. The season list tells what each episode is about, and a round button plays one at once
- **More like this** — the Suggested tab on a movie's or show's page lists the titles in your library with the most in common; pick one to open it
- **Configurable Home page** — choose which sections appear and their order in Settings → Home Layout
- Home sections include Continue Watching, recently released and recently added movies, TV series, new episodes, recommendations, collections, holiday collections, music and music videos
- **Collections** — auto collections, holiday collections with seasonal artwork, and custom libraries
- **Invite people** — Users → Invite somebody: choose what they may watch and send the invitation by email, text message or as a link to copy. They pick their own name and password and get the app for their phone, TV or computer on the same page. A link works once, for a week, and never makes an admin
- **Users who only see what you share** — give each user or group everything, a whole kind such as all movies, single shows and titles, chosen live channels, or an age limit; the server applies it on the web and on the TV apps. Only admins see and change settings, libraries and channels, and the addresses of your streams stay on the server
- **Admin page** — at the top of the menu: who is signed in, what they are watching and on which device, a button to stop it, and the way to bedtimes, invitations, passwords, trailers, channels and updates
- **Daily limits** — how long a kid or anybody else may watch in a day; with a PIN, a kid cannot leave their own profile. Menu → Bedtimes & limits
- **Bedtimes** — choose when a TV, a kid or anybody else may not play Orion: one TV off from 8 PM Monday through Friday, for example. The server keeps the time and ends what is playing, the TV warns ten minutes before, and you can let it play a while longer (Users → Watch times). Mark a user as a kid to set one rule for all kids
- **Your own words when the time is over** — no black screen: choose a ready-made one or write your own (“Your bedtime is 8:30. For more time, ask Mom or Dad.”) on one of four pictures. It comes back when somebody presses play, and goes away by itself when you give more time
- **Trailer previews** from the trailers in your own library folders (`trailer-name.mp4` next to the movie, or in the show's folder); a movie without one plays random scenes from itself, in the browser and on the TV; a show does too, from its own video. Orion does not download trailers from YouTube; a movie's page links to them there. The page of a show starts after ten seconds: first its trailer, then longer pieces of its episodes for as long as you stay
- **Trailers, pre-rolls and commercials** — separate settings for movies and TV shows (Settings → Extras & Pre-Roll): before, in the middle of or after, at a show's own ad breaks, at set intervals (in every show, or only in shows with or without ad breaks), or never. Music videos have their own tab. Vintage commercials and trailers from the years of the title can come from the Internet Archive, only the ones marked there as public domain or Creative Commons; that is off until you turn it on
- **Watchlist** — on the Home page, in the web app and on Roku
- **Users** — profiles with PIN/password sign-in and per-user or per-group media access; only an administrator can change passwords
- **Forgotten passwords** — choose in Users → Passwords: the user gets a one-time link by email (your own mail account) or text message (your own Twilio account) that no administrator sees, or an administrator sets a new password, with nothing to set up
- **Away from home** — on your home network Orion opens as usual; from anywhere else it shows nothing until someone signs in: no titles, no names, no pictures, no video
- **Real posters and album covers** — a daily task looks for the poster of everything that has none, or only a frame of the film, and for the covers of songs and music videos. Each picture says whether it is a poster or a frame, so a frame is always replaced. If you turn it on in Settings → Library Settings, posters are also saved beside the media as `poster.jpg` and `fanart.jpg`, where other media programs find them; pictures that are there already stay
- **A picture for every collection** — from the best title in it, or your own
- Metadata and artwork sources including TMDB, OMDb, TVmaze, Last.fm and Fanart.tv (API keys are set in Settings)

### ▶️ Player
- **Quality** — original, 4K, 1080p, 720p or 480p made from one file, or automatic: Orion measures the connection and steps down when it cannot keep up
- **Direct play** — Auto, Force or Never, in Settings and in the player, on the web, Roku (2.22.170 or later) and LG (0.6.4 or later)
- **Skip Intro** and **Next Episode** with a countdown; intros are found by comparing the episodes of a season
- **Pictures while you fast-forward** or rewind, on the web and on Roku
- English sound first when a file has several languages; the language and subtitles you pick are remembered

### 🎬 Library Scanner
- Scans local folders or mounted network shares for movies, TV shows, music and music videos
- Re-scan on demand or on a schedule

### 📺 Roku Client
- Home sections, order and visibility come from the server's Home Layout
- Movies, TV, music, music videos, search and live TV
- The highlighted title's story, with its picture or trailer, at the top of every page; the live guide plays the highlighted channel there
- Voice remote: search, pause, resume, skip and next
- Skip Intro, Next Episode, watchlist, quality, audio and subtitle choices while playing
- Watch together: join a party with its number or start one, with the others' faces over the picture (version 2.25.174 or later). An invitation pops up over whatever is on, and the trailers of whoever started the party play here too (version 2.28.178 or later). Tested in a simulator, not yet on a real TV
- Up and down change the channel while live TV plays, with a card of what is on; Shuffle for shows (version 2.27.177 or later)
- Static between channels for channels with the retro look (version 2.21.169 or later)
- Profile sign-in, with access rules enforced by the server
- Warns before a watch time ends and says when Orion plays again (version 2.24.172 or later; LG 0.6.5 or later); your own words on a picture need 2.26.175, LG 0.8.0 or Google TV 1.1.0
- Optional doorbell pop-up while something plays (version 2.7.147 or later)

See [Roku setup](#-roku-setup) below.

### 📺 LG webOS App
- A web app for LG TVs, currently version 1.1.0, in [`Media_Player/LG_webOS`](Media_Player/LG_webOS); joins a watch-together party with its number or an invitation. 1.1.0 has not been tried on a real LG TV yet

### 📺 Google TV App
- For Google TV and Android TV, version 1.4.0, in [`Media_Player/Google_TV`](Media_Player/Google_TV); the same pages as on LG. New, and not yet tried on a real TV

### 📺 Fire TV App
- For Amazon Fire TV, version 1.1.0, in [`Media_Player/Fire_TV`](Media_Player/Fire_TV), with a ready package to install. New, and not yet tried on a real Fire TV

### 📺 Samsung TV App
- For Samsung TVs from 2019 and later, version 1.1.0, in [`Media_Player/Samsung_Tizen`](Media_Player/Samsung_Tizen), to sign with your own Samsung account. New, and not yet tried on a real TV

### 💻 Computer Apps
- Windows, Mac and Linux, version 1.2.0, in [`Media_Player/Windows_Mac_Linux`](Media_Player/Windows_Mac_Linux): the player in a window of its own. GitHub signs in and watches a film with each one before it is published

### 📱 Phone Apps
- Android phones and tablets, version 1.2.2, in [`Media_Player/Android`](Media_Player/Android), with a ready package to install
- iPhone and iPad, version 1.1.0, in [`Media_Player/iPhone`](Media_Player/iPhone), to build on a Mac with your own Apple account
- All of them, and the computer apps, keep downloads for watching without internet, once an admin allows it. The iPhone's part is new and not yet tried on a real iPhone
- They find the player from your server's address, show videos on the whole screen or in a small window, and use the camera for Watch together. Both are new: a simulated phone signs in and watches a film with every change, but they have not been on many real phones yet

### 👥 Watch Together
- Press **Watch together** while something plays and send the link, or read out the number for a TV. Whoever opens it is in, at the same second; pause and skip count for everybody
- Or invite people by name: it pops up on their screen with a Join button, in the browser, the apps and on every TV (Roku from 2.28.178)
- **The same trailers for everybody**: what plays before or in the middle of the title at the person who started the party plays on every screen, and the title goes on for all when they are over. When everybody is in, **Everybody is here: start over with the trailers** starts it like at the movies. Only a browser, a phone or a computer can put the trailers on; TVs show them
- The faces of everybody with a camera appear over the picture; close them whenever you like. Browsers allow cameras only at an `https` address
- Everybody needs a sign-in on your Orion and sees only what you share with them

### 🔐 Server and Player
- `http://<your server>:3001` is the **server**: libraries, users, channels and settings, for admins only. An ordinary user who signs in there is told so and led to the player
- `http://<your server>:3010` is the **player**: everybody watches there, and nobody can change the server from it, admins included. Change the port under Users
- TVs and apps work with either. From outside your home one address does both

### 📡 Channel Engine
- **24/7 custom channels** — built from your library with rotating playlists and time-blocked schedules
- **Per-episode playout** — each episode is played by its own ffmpeg process into one continuous HLS channel, so a bad file costs only that episode
- **Pre-segmented playback** — pre-built HLS renditions can be copied without re-encoding; a channel can optionally be served directly from them with no ffmpeg process
- **Your own live streams** — add M3U/M3U8 playlists or single stream addresses; they become channels in the guide next to the ones made from your library. Add many at once by pasting a list or choosing a text, CSV or M3U file (`name, address, group, logo`); you see what was found before anything is added
- **Guide for your own streams** — paste your provider's guide link (XMLTV); channels are matched by number or name, with a page of the next hours. Channels made from a live stream show those programs in the TV guide too
- **Program guide** — what each channel is really playing now and next, with the show's cover, or the logo of a live channel, large in the banner and the highlighted channel live beside it; a channel that plays one show carries that show's logo. The banner names the episode and tells its own story, and so does the web player while a channel plays

### 📼 Channel Builder
The one place where channels are made and changed; it opens as soon as you click Channels, with every setting on the first screen. Pick a network, years, days, hours and genres, and the week below fills in from your library by itself. Click a show to change it, or an empty time to add one.

A channel can also play a few shows in turn (each with a fixed time if you like), one show, your own list, a whole library, networks and genres, a live stream, or a TV guide of all your channels.

**Time blocks** give parts of the week their own shows: NBC all week, but cartoons on Saturday from 7 to noon, comedies in prime time and movies late on Friday. Each block has its own days, hours, network and years, and plays a kind of show, shows you pick in your order, one of your groups, movies, or nothing. The retro look is the first choice on the page.

- **Follows the real schedules** — shows go where the network had them when you own them, and the best match for your choices, a movie, or nothing at all fills the rest
- **AI Scheduler** — at the top of the page, say what you want: "Saturday morning cartoons from the 90s, 7 to noon": with an AI set up, it fills in the whole form from your library, and you can still change everything
- **Marathons and groups of shows** — one show from its first episode, or movies, on chosen days and hours; groups made by hand, by a rule or by the AI
- **Go back to a date** — the channel runs as if it were that day
- **Real start times** — a show that ends early is followed by the next one, by an off-air card, or by commercials from those years with "coming up" cards
- **Through the year** — holiday episodes and specials on their own days, reruns in summer, new seasons in September
- **Station logo** in any corner, on all the time or coming and going at random for 5 to 10 seconds like a real channel; a still picture can shine, spin, pulse, drop in or draw itself, or bring your own animated logo (GIF, APNG or a see-through video)
- **Coming up next** shortly before a show ends
- **Channel numbers** — a new channel takes the next available number; pick another from the list of free ones or type your own, and Orion says when a number is taken
- **When nothing is on** — off-air card, test pattern or a scrolling TV guide of all your channels, with a sign-off first if you like. A channel can also be nothing but the guide
- **Retro look** — one checkbox on the first screen opens the choices: static when you change to the channel, old tube TV (CRT), worn VHS tape, black and white, in any mix

A channel with a logo, "coming up next" or a picture effect is converted while it plays, so it needs more of the GPU or CPU than one that plays ready copies.

### ⚡ Hardware Transcoding
- **NVIDIA NVENC**, including multiple GPUs, with channels assigned across them
- **Intel QSV** and **AMD AMF** encoder detection
- **CPU fallback** with `libx264`
- Configurable bitrate, resolution and audio settings

Hardware support varies between Orion's playback paths. The 24/7 playout engine decodes on the CPU and transcodes with NVENC.

### 🔄 Services

| Service | Port | Purpose |
|---|---|---|
| `orion` | 3001 (server), 3010 (player) | API · web UI · playout engine · channel scheduling |
| `orion-preseg` (optional) | 3002 (local only) | Pre-segmentation worker — builds HLS-ready renditions ([`preseg-service.js`](Source_Code/server/preseg-service.js)) |
| `orion-convert` (optional) | 3003 (local only) | Converts 10-bit video to 8-bit ([`convert-service.js`](Source_Code/server/convert-service.js)) |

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
| `sf/channel-logos/` | Logos uploaded in the Channel Builder |
| `sf/pictures/` | Off-air cards, guides and other pictures between shows; made again when missing |
| `iptv_channels.json` | IPTV channel catalog |
| `sf/config.json` | StreamForge transcoding settings |
| `sf/channels.json` | Custom channel definitions |
| `sf/streams.json` | Stream state |
| `sf/preseg.json` | Pre-segmentation records |
| `sf/preseg-queue.json` | Pending pre-segmentation jobs |
| `sf/probe-cache.json` | Cached ffprobe results |
| `sf/hls/{id}/` | HLS manifests and segments for each channel |

### 🤖 AI
AI features can use **Anthropic**, **OpenAI**, or a local **Ollama** model. Choose the provider in Settings → AI. A voice assistant server can be added there too, under any name you like.

### 📊 System Status
Settings includes **System Status**, **Background Services**, **Scheduler**, **Activity** and **Debug** pages. The debug log shows every change, sign-in and error as it happens, with passwords and keys left out.

### 🎨 Themes
Orion Blue · Amber Gold · Crimson Dark · Midnight Purple · Emerald Night, and themes you make and name yourself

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
| Android TV app page | In [`Source_Code/server/iptv-app`](Source_Code/server/iptv-app); packaging it as an APK is not included |
| Phone notifications | Optional, through an ntfy server |

**Guides**

- [Install the integrations service](Doorbell_and_Home_Assistant/README.md)
- [Doorbell setup](Doorbell_and_Home_Assistant/DOORBELL.md)
- [Home Assistant setup](Doorbell_and_Home_Assistant/HOME_ASSISTANT.md)

The Orion Android app, the Roku app (2.7.147 or later) and Orion in a web browser on your home network can show the pop-up; the LG webOS app cannot yet.

---

## 🔒 Reaching Orion from Outside

**Can Orion be reached from outside your home?** The last step of the first set-up tells you, and so does Settings → Outside Access whenever you like. When the answer is no, **Troubleshoot** says why: no internet connection, a closed port, a provider that shares one address between many homes (CGNAT), a VPN or second router in between, a name that leads nowhere or to your home network, a certificate that is not valid, or a tunnel that does not reach Orion. It then lists what to change, with the exact port and address for your router. **How to open a port** is a step-by-step guide for your own router: where to sign in, where ASUS, AT&T, eero, Google Nest, Linksys, NETGEAR, Spectrum, TP-Link, UniFi, Verizon and Xfinity keep port forwarding, the rule to add with your own numbers filled in, and how to let it through the computer's firewall. Orion only looks; it never changes your router. For the check, ipify.org and ifconfig.co see your internet address.

Orion can sit behind a tunnel or a reverse proxy. Visitors from outside your home network only get the sign-in page; everything else needs a sign-in, and the profile names are not shown, so people type theirs. The Roku app (2.21.169 or later) and the LG app ask for the name too.

- Use **https** for the outside address, so passwords travel encrypted.
- Players such as VLC or TiviMate can open `https://<your-address>/sf/iptv.m3u` from outside once a browser or TV app on the same network has signed in; this lasts 12 hours.
- Home means a private address (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`). A reverse proxy must pass on the visitor's address in `X-Forwarded-For`.
- Finish the first-time set-up before you open Orion to the outside: until then, the first visitor can create the administrator.

## 📺 Roku Setup

1. Zip the **contents** of [`Media_Player/Roku`](Media_Player/Roku), so that `manifest` is at the top level of the zip.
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
| **Docker (PC and ARM)** | 🆕 Built and started automatically on GitHub for every change |
| **Unraid** | 🆕 Template included, not yet tried on a real Unraid server |
| **TrueNAS / HexOS** | 🆕 Uses the Docker image, not yet tried on real hardware |
| **Windows** | 🆕 [Installer (.exe)](https://github.com/rpoltera/Orion/raw/main/Orion_Server/Windows/orion-server-setup.exe), installed and tried on GitHub for every change |
| **macOS** | 🆕 Install command, tried on GitHub's Macs for every change; untested by us |

---

## ⚡ Speed

- **The pages open fast** — the browser fetches a small first file and gets the other pages when it has time. It keeps the files it has until an update.
- **Playback starts fast on a busy server** — when the graphics card's video reader is full, a computer with eight or more processor cores and time to spare reads the video itself, and the card only writes it.
- **Restarts are quick** — Orion saves only what changed. Scheduled tasks that a restart cut off run again five minutes later.
- **One name per show** — episodes from folders with download names are filed under the proper name of their show. Your files are never renamed.

## 🔄 Updates

Orion looks on GitHub once a day. When a newer version is ready, administrators see **Update available** at the top of the menu. It opens Settings → Updates, which lists what is new and how to update this kind of install: Linux or Proxmox, Docker, Unraid, TrueNAS, Windows or Mac. Other users see nothing of it.

**The apps** ask your Orion for their newest version. The Android, Windows, Mac, Linux, Google TV and Fire TV apps say when there is a newer one and where to get it; the LG and Samsung apps say so too. Roku updates apps from its store by itself.

**Open pages** take the new version when you move to another page. Somebody who stays on one page sees **Orion was updated** with a Reload button.

Orion never installs an update by itself and sends nothing about you; GitHub sees your internet address, as every website does.

---

## 📡 Managing the Server

Inside the container:

```bash
systemctl status orion
systemctl restart orion
journalctl -u orion -f
```

To update, enter `orion-update`. It keeps the old version and puts it back if the new one does not start.

---

## 📼 Content

Orion comes without movies, shows, commercials or TV streams. You add your own media and sources, and you are responsible for having the right to use them. Network names and logos belong to their owners; Orion is not connected to them.

Orion does not break copy protection, does not download from streaming services, and does not pretend to be another program. The names of networks, services, shows, devices and stores on this page and in the apps only say what Orion works with or what is in your library. All of them are trademarks of their owners, who have not approved or endorsed Orion.

---

## 🔒 Privacy and Terms

- [Privacy Policy](PRIVACY.md)
- [Terms of Use](TERMS.md)

---

## 🎬 Credits

[<img src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg" alt="TMDB" height="14">](https://www.themoviedb.org)

This product uses the TMDB API but is not endorsed or certified by TMDB.

Information can also come from OMDb, [TVmaze](https://www.tvmaze.com) (under CC BY-SA), Fanart.tv, Last.fm, [MusicBrainz](https://musicbrainz.org) and the [Cover Art Archive](https://coverartarchive.org), OpenSubtitles, Wikipedia (text under CC BY-SA) and the Internet Archive. Some of them need a key of your own; their terms then apply to you.

---

## 📄 License

Orion is open source under the [MIT License](LICENSE).

Copyright (c) 2025 Raymond Poltera

Third-party components keep their own licenses: see [the list](THIRD_PARTY_LICENSES.md).

---

## 🙏 Built With

Node.js · Express · React · SQLite · FFmpeg · NVIDIA Video Codec SDK · hls.js
