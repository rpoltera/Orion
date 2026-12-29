# Orion for Android phones and tablets — 1.2.2

Your whole Orion on your phone: movies, TV shows, music, live channels, the guide and Watch together. Android 8 or later.

- **Finds your server** — type its address once, such as `192.168.1.20`; the app looks up the player's port itself
- **Made for a phone** — the main pages in a bar at the bottom, and Back does what you expect
- **Whole screen** — a video turns the phone sideways, and goes on in a small window when you leave the app
- **Downloads**: keeps movies and episodes on this phone for watching without internet, if the owner of your Orion allows it. They go two weeks after the phone last saw the server
- **Watch together** with the phone's camera, once you allow it. The app never asks for the microphone
- **Change server** is in the menu under More

## Install

Open [`orion-android.apk`](orion-android.apk) on the phone and allow the installation.

**New: tested on a simulated phone, with a real Orion server, not yet on many real ones.**

## Build

You need a JDK 17 and the Android SDK (platform 35).

```
gradle assembleRelease
```

Sign the package from `app/build/outputs/apk/release` with your own key (`zipalign`, then `apksigner`). `test/watch.mjs` signs in and watches a film on an emulator; GitHub runs it for every change.
