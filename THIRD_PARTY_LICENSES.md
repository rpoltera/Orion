# Other people's software in Orion

Orion itself is under the [MIT License](LICENSE). It is built with the software below, which keeps its own licenses. Each package's full license text is in its own folder under `node_modules` after installing, and in the Docker image.

## Programs that Orion starts

| Program | License | Source |
|---|---|---|
| FFmpeg and ffprobe, from Debian or Ubuntu (Docker, Proxmox and Linux installs) | GPL-2.0-or-later, as those systems build it | [ffmpeg.org](https://ffmpeg.org), [Debian's package](https://packages.debian.org/source/bookworm/ffmpeg) |
| FFmpeg from `ffmpeg-static` | GPL-3.0-or-later | [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) |
| ffprobe from `@ffprobe-installer` | The installer LGPL-2.1, the Linux program GPL-3.0 | [node-ffprobe-installer](https://github.com/SavageCore/node-ffprobe-installer) |

Orion runs these as separate programs. The Docker image also holds Debian packages, with their licenses in `/usr/share/doc`, and [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) (MIT).

## In the Windows server and the computer app

| Part | License | Source |
|---|---|---|
| Node.js | MIT | [nodejs/node](https://github.com/nodejs/node/blob/main/LICENSE) |
| WinSW, runs Orion as a Windows service | MIT | [winsw](https://github.com/winsw/winsw) |
| FFmpeg for Windows, fetched by the installer from its publisher | GPL-3.0 | [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) |
| Electron, with Chromium and its FFmpeg library | MIT; Chromium's parts under their own licenses, FFmpeg LGPL-2.1 | [electron](https://github.com/electron/electron), `LICENSES.chromium.html` in the app's folder |

## Packages in the server and the web pages

| Package | Version | License |
|---|---|---|
| [@ffprobe-installer/ffprobe](https://www.npmjs.com/package/@ffprobe-installer/ffprobe) | 1.4.1 | LGPL-2.1 |
| [axios](https://www.npmjs.com/package/axios) | 1.14.0 | MIT |
| [better-sqlite3](https://www.npmjs.com/package/better-sqlite3) | 9.6.0 | MIT |
| [compression](https://www.npmjs.com/package/compression) | 1.8.1 | MIT |
| [cors](https://www.npmjs.com/package/cors) | 2.8.6 | MIT |
| [express](https://www.npmjs.com/package/express) | 4.22.1 | MIT |
| [ffmpeg-static](https://www.npmjs.com/package/ffmpeg-static) | 5.3.0 | GPL-3.0-or-later |
| [fluent-ffmpeg](https://www.npmjs.com/package/fluent-ffmpeg) | 2.1.3 | MIT |
| [framer-motion](https://www.npmjs.com/package/framer-motion) | 10.18.0 | MIT |
| [hls.js](https://www.npmjs.com/package/hls.js) | 1.6.15 | Apache-2.0 |
| [hls.js](https://www.npmjs.com/package/hls.js), as `hls.min.js` in the Google TV and Fire TV apps ([license](Media_Player/Google_TV/app/src/main/web/hls.LICENSE.txt)) | see the file | Apache-2.0 |
| [lucide-react](https://www.npmjs.com/package/lucide-react) | 0.263.1 | ISC |
| [m3u-parser-generator](https://www.npmjs.com/package/m3u-parser-generator) | 1.7.2 | MIT |
| [multer](https://www.npmjs.com/package/multer) | 1.4.5-lts.2 | MIT |
| [react](https://www.npmjs.com/package/react) | 18.3.1 | MIT |
| [react-dom](https://www.npmjs.com/package/react-dom) | 18.3.1 | MIT |
| [react-player](https://www.npmjs.com/package/react-player) | 2.16.1 | MIT |
| [react-router-dom](https://www.npmjs.com/package/react-router-dom) | 6.30.3 | MIT |
| [socket.io](https://www.npmjs.com/package/socket.io) | 4.8.3 | MIT |
| [socket.io-client](https://www.npmjs.com/package/socket.io-client) | 4.8.3 | MIT |
| [sql.js](https://www.npmjs.com/package/sql.js) | 1.14.1 | MIT |
| [uuid](https://www.npmjs.com/package/uuid) | 9.0.1 | MIT |

## In the LG app and the Android TV page

| Part | License |
|---|---|
| webOSTV.js, LG Electronics | [Apache-2.0](Media_Player/LG_webOS/vendor/LICENSE-2.0.txt) |
| hls.js | Apache-2.0 |

## Pictures and fonts

The Docker image uses the DejaVu fonts ([license](https://dejavu-fonts.github.io/License.html)).
