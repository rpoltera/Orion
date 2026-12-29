# Orion for Windows, Mac and Linux computers — 1.2.0

Your whole Orion in a window of its own: movies, TV shows, music, live channels, the guide and Watch together.

- **Finds your server** — type its address once, such as `192.168.1.20`; the app looks up the player's port itself
- **Whole screen** with the button in the player, or F11
- **Downloads**: keeps movies and episodes on this computer for watching without internet, if the owner of your Orion allows it. They go two weeks after the computer last saw the server
- **Watch together** with the computer's camera. The app never uses the microphone
- **Change server** is in the menu at the left

This is the app to watch with. For the server itself, see [`Orion_Server`](../../Orion_Server).

## Install

Download the file for your computer. They are in this folder:

| Computer | File | The first time |
|---|---|---|
| Windows 10 or 11 | [**`orion-windows-setup.exe`**](https://github.com/rpoltera/Orion/raw/main/Media_Player/Windows_Mac_Linux/orion-windows-setup.exe) | The app is not signed, so Windows warns: *More info*, then *Run anyway* |
| Mac with Apple chip | [**`orion-mac.dmg`**](https://github.com/rpoltera/Orion/raw/main/Media_Player/Windows_Mac_Linux/orion-mac.dmg) | Right-click the app and choose *Open*. Untested by us on a real Mac |
| Linux | [**`orion-linux.AppImage`**](https://github.com/rpoltera/Orion/raw/main/Media_Player/Windows_Mac_Linux/orion-linux.AppImage) | Make it executable, then start it |

GitHub builds each one, and signs in and watches a film with it, before it is put there.

## Build

`npm install && npm run package` on the system you want it for.
