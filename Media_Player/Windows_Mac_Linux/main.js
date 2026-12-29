'use strict';
const { app, BrowserWindow, Menu, ipcMain, session, shell, systemPreferences } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { findServer } = require('./find-server');
const { Downloads } = require('./downloads');

/** What the app remembers: the player's address and where its window was. */
const memory = {
  file: () => path.join(app.getPath('userData'), 'orion.json'),
  read() { try { return JSON.parse(fs.readFileSync(this.file(), 'utf8')); } catch { return {}; } },
  save(changes) { fs.writeFileSync(this.file(), JSON.stringify({ ...this.read(), ...changes })); },
};

const NO_ANSWER = 'Orion does not answer. Is the server on, and this computer on the right network?';
let window, downloads;

const settingUp = () => window.webContents.getURL().startsWith('file:');
const openSetup = (problem = '') => window.loadFile('setup.html', { query: { server: memory.read().server || '' }, hash: encodeURIComponent(problem) });
const openOrion = () => { const { server } = memory.read(); return server ? window.loadURL(server).catch(() => {}) : openSetup(); };
const isOrion = address => URL.canParse(address) && new URL(address).origin === memory.read().server;

function openWindow() {
  const { place } = memory.read();
  window = new BrowserWindow({
    width: 1360, height: 820, ...place, minWidth: 380, minHeight: 500, backgroundColor: '#040714', autoHideMenuBar: true, title: 'Orion',
    icon: path.join(__dirname, 'logo.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), additionalArguments: [`--orion-version=${app.getVersion()}`], autoplayPolicy: 'no-user-gesture-required' },
  });
  window.on('close', () => { if (!window.isFullScreen()) memory.save({ place: window.getNormalBounds() }); });
  const pages = window.webContents;
  pages.on('did-fail-load', (_, code, __, address, isMainFrame) => {
    const cancelled = code === -3;
    if (isMainFrame && !cancelled && address.startsWith('http')) openSetup(NO_ANSWER);
  });
  // Orion stays in this window; every other address opens in the browser.
  const elsewhere = address => { if (/^https?:/.test(address)) shell.openExternal(address); };
  pages.on('will-navigate', (event, address) => { if (!isOrion(address)) { event.preventDefault(); elsewhere(address); } });
  pages.on('before-input-event', (_, { type, key }) => { if (type === 'keyDown' && key === 'F11') window.setFullScreen(!window.isFullScreen()); });
  pages.setWindowOpenHandler(({ url }) => { elsewhere(url); return { action: 'deny' }; });
  return openOrion();
}

/** Watch together: the camera, and nothing else but what a video needs. Never the microphone. */
function limitPermissions() {
  const harmless = ['fullscreen', 'clipboard-sanitized-write', 'mediaKeySystem'];
  session.defaultSession.setPermissionRequestHandler(async (_, what, answer, details) => {
    const camera = what === 'media' && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'video';
    if (!isOrion(details.requestingUrl)) return answer(false);
    if (camera && process.platform === 'darwin') return answer(await systemPreferences.askForMediaAccess('camera'));
    return answer(camera || harmless.includes(what));
  });
}

/** Titles to take along: see downloads.js. Only from this Orion are they fetched. */
const kept = { download: title => { if (isOrion(title.url)) void downloads.start(title); }, keep: wanted => downloads.keep(wanted), remove: id => downloads.remove(id) };
ipcMain.on('downloads', event => { event.returnValue = JSON.stringify(downloads.list()); });
ipcMain.on('play-download', (event, id) => { event.returnValue = settingUp() ? downloads.address(id) : ''; });
ipcMain.on('change-downloads', (_, what, about) => kept[what]?.(about));
ipcMain.on('open-downloads', () => window.loadFile('offline.html'));
ipcMain.on('open-orion', () => openOrion());
ipcMain.on('change-server', () => openSetup());
ipcMain.on('connect', async (_, typed) => {
  if (!settingUp()) return;
  const server = await findServer(typed);
  if (!server) { window.webContents.executeJavaScript('notFound()'); return; }
  memory.save({ server });
  openOrion();
});

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => { if (window.isMinimized()) window.restore(); window.focus(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    limitPermissions();
    downloads = new Downloads(path.join(app.getPath('userData'), 'downloads'));
    return openWindow();
  });
} else {
  app.quit();
}
