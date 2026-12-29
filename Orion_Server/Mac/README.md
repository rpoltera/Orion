# Orion server for a Mac

**We have no Mac, so nobody here has tried this on a real one.** GitHub installs each version on one of its Macs, watches a film with it, updates it and removes it again. Please [report](https://github.com/rpoltera/Orion/issues) anything that does not work.

1. Install [Homebrew](https://brew.sh) if you don't have it. Orion gets Node.js and ffmpeg from there.
2. In *Terminal*:

```bash
curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Mac/install.sh | bash
```

3. Open `http://localhost:3001` and make your account.

Everybody else watches at `http://<this Mac>:3010`, or with [an app](../../README.md). Port 3001 is for admins only.

## Good to know

- **It starts when you sign in** on the Mac. For a Mac that only serves, switch on automatic login, and keep it from sleeping.
- macOS asks once whether Orion (*node*) may open your Movies folder, an external disk or the network. Allow it.
- **Update**: run the same command again. Your library, accounts and settings stay.
- **Remove**: `curl -fsSL https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server/Mac/install.sh | bash -s remove`. Your data stays in `~/Library/Application Support/Orion`.
- **When it does not start**: the log is `~/Library/Logs/Orion/orion.log`.

Docker Desktop with the file in the [`Docker`](../Docker) folder works too, but without the Mac's own video encoder.
