# Orion server for Windows

For Windows 10 and 11, and Windows Server 2016 or newer (64-bit).

1. **[Download `orion-server-setup.exe`](https://github.com/rpoltera/Orion/raw/main/Orion_Server/Windows/orion-server-setup.exe)**, the installer in this folder, and start it. It is not signed, so Windows warns the first time: *More info*, then *Run anyway*.
2. Open `http://localhost:3001` and make your account.
3. Add your media folders under **Library**.

Everybody else watches at `http://<this computer>:3010`, or with [an app](../../README.md). Port 3001 is for admins only.

GitHub installs each version on a fresh Windows, watches a film with it, updates it and removes it again before it is put there.

## Good to know

- **It is a Windows service**: it starts with the computer, nobody has to be signed in.
- **ffmpeg** is not in the installer: it is downloaded from [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) during the installation, so you need to be online then.
- **Graphics cards** from NVIDIA, AMD and Intel are used by themselves when they can convert video.
- **Update**: run the newer installer. Your library, accounts and settings stay.
- **Remove**: under *Installed apps*. Your data stays in `C:\ProgramData\Orion`; delete that folder if you don't want it anymore.
- **When it does not start**: the logs are in `C:\ProgramData\Orion\logs`.

### Folders it can't open

Orion runs with few rights and can't open your own folders, such as *Videos*. Allow one in a terminal started as administrator:

```powershell
icacls "C:\Users\you\Videos" /grant "LOCAL SERVICE:(OI)(CI)M"
```

For media on a NAS, open *Services*, then *Orion Media Server* › *Log On*, and enter an account of this computer that can open the share. Allow that account into Orion's data too, as above with `C:\ProgramData\Orion`, and restart the service. Then add the folder as `\\nas\share`, not with a drive letter.

## Build it yourself

`build.ps1` in [`build_files`](build_files) makes the installer; what it needs is written at its top.

`early-desktop-app` in there is an earlier Windows app, kept for reference. It is not used.
