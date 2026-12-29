# Orion for Samsung TVs — 1.1.0

An app for Samsung TVs with Tizen. The pages are those of the [LG app](../LG_webOS); this folder holds what a Samsung TV does differently. It is not in Samsung's store, and Samsung TVs only take apps that are signed for them, so you make the package yourself with Samsung's free tools.

**New: tested in a computer's browser with a pretend Orion, not yet on a real TV.**

## Which TVs

**2019 and later** (Tizen 5.0 or newer). TVs from 2018 and before refuse the app; open `http://<your server>:3010` in their browser instead.

## Install

1. On a computer, install [Node.js](https://nodejs.org) and [Tizen Studio](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html). In its Package Manager add **TV Extensions** and **Samsung Certificate Extension**. Put its folders `tools` and `tools/ide/bin` in your PATH.
2. On the TV, open **Apps**, press 1 2 3 4 5 on the remote (or on the number pad on the screen), switch **Developer mode** on and enter the address of your computer. Turn the TV off and on again.
3. Connect the computer to the TV and look up the TV's name:

```bash
sdb connect <address of your TV>
sdb devices
```

4. In Tizen Studio, open Tools → Certificate Manager and make a **Samsung** certificate of the kind **TV**, with your own Samsung account. The TV has to be connected, because the certificate is for that TV only.
5. In this folder, make the package and install it:

```bash
node package.js <name of your certificate profile>
tizen install -t <name of your TV> -n Orion.wgt -- build
```

6. Open Orion on the TV and enter your server's address, for example `http://192.168.1.10:3001`.

Keep your certificate: a newer Orion installs over the old one only when it is signed with the same one.

## Remote

Back, play, pause, stop, rewind and fast forward do what they say. Channel up and down turn a page in the guide and in lists; they do not change the channel. Done on the TV's keyboard presses the button that belongs to the box.

## Not tested yet

A real TV: installing, playback, the TV's own keyboard, 4K and HDR. Watch together works without this TV's camera.

## How it is made

`package.js` copies the pages from `../LG_webOS` and puts `tv-tizen.js` in the place of LG's own script, so a fix to the LG app reaches Samsung TVs with the next package. `node package.js` without a certificate only fills the folder `build`. The version is in `config.xml`.
