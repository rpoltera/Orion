# Orion for Google TV and Android TV — 1.4.0

Watch your Orion library and live channels on a Google TV or Android TV. The pages are those of the [LG app](../LG_webOS); this folder holds the Android part around them.

**New: built and checked in a simulator, not yet tried on a real TV.** Android 7 or later.

## Install

Put [`orion-google-tv.apk`](orion-google-tv.apk) on the TV with an app such as Downloader, or with `adb install`, and open it. Allow the installation when the TV asks.

## Build

You need a JDK 17 and the Android SDK (platform 35).

```
gradle assembleRelease
```

Sign the package from `app/build/outputs/apk/release` with your own key (`zipalign`, then `apksigner`), and install it on the TV with `adb install`. The pages are taken from `../LG_webOS`.

## Use

Enter your server's address (`http://<your server>:3001`), pick your profile and sign in. **Watch together** joins a party with its number.
