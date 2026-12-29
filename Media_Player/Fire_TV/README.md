# Orion for Amazon Fire TV — 1.1.0

Watch your Orion library and live channels on a Fire TV Stick, Cube or a TV with Fire TV built in. The pages are those of the [LG app](../LG_webOS), the Android part is that of the [Google TV app](../Google_TV); this folder holds what a Fire TV does differently. It needs no Google services.

**New: the pages were tested in a computer's browser with a pretend Orion, the app itself not yet on a real Fire TV.**

## Which Fire TVs

- **Fire OS 6, 7, 8 and later** — meant to work
- **Fire OS 5** (the oldest boxes and sticks) — the app installs, but needs a web engine that has had its updates. If it is too old, Orion says so on the screen
- **Vega OS** (such as the Fire TV Stick 4K Select) — does not work: Vega OS runs no Android apps

Settings → My Fire TV → About shows which one you have.

## Install

1. On the Fire TV, open Settings → My Fire TV → About and press OK on the device's name seven times. My Fire TV now has **Developer options**.
2. Then choose one of these:
   - **With the Downloader app**: install Downloader from Amazon's store, allow it under Developer options → Install unknown apps, and enter the address of [`orion-fire-tv.apk`](orion-fire-tv.apk).
   - **From a computer**: switch on ADB debugging under Developer options, then
     ```
     adb connect <address of your Fire TV>
     adb install orion-fire-tv.apk
     ```
3. Open Orion and enter your server's address, for example `http://192.168.1.10:3001`. Pick your profile and sign in.

## Remote

Back, play/pause, rewind and fast forward do what they say. The menu button goes to the menu bar, or brings up the controls of a video. Channel up and down, on remotes that have them, turn a page in the guide and in lists; they do not change the channel.

## Not tested yet

A real Fire TV and its remote, 4K and HDR, sound over a receiver, and a camera for Watch together.

## Build

You need a JDK 17 and the Android SDK (platform 35).

```
gradle assembleRelease
```

Sign the package from `app/build/outputs/apk/release` with your own key (`zipalign`, then `apksigner`). The version is in `app/src/main/web/appinfo.json`; raise `versionCode` in `app/build.gradle` with it.
