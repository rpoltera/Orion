# The Orion program

The same code runs on every system. To install Orion, go to [`Orion_Server`](../Orion_Server) and open the folder for your system.

| Folder | What it is |
|---|---|
| `server` | The server: library, channels, playback, sign-in |
| `src`, `public` | The web pages |
| `assets` | Logo and icons |
| `tools` | Optional helper scripts for large libraries |

Run it from source with Node.js 20 and FFmpeg:

```bash
npm install
npm run react-build
node server/index.js
```
