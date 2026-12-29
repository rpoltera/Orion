'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const settingUp = location.protocol === 'file:';
const VERSION = '--orion-version=';
const version = (process.argv.find(word => word.startsWith(VERSION)) || VERSION).slice(VERSION.length);
contextBridge.exposeInMainWorld('OrionApp', {
  version: () => version,
  changeServer: () => ipcRenderer.send('change-server'),
  downloads: () => ipcRenderer.sendSync('downloads'),
  download: title => ipcRenderer.send('change-downloads', 'download', JSON.parse(title)),
  keepDownloads: wanted => ipcRenderer.send('change-downloads', 'keep', JSON.parse(wanted)),
  removeDownload: id => ipcRenderer.send('change-downloads', 'remove', String(id)),
  openDownloads: () => ipcRenderer.send('open-downloads'),
  ...(settingUp && {
    openOrion: () => ipcRenderer.send('open-orion'),
    playDownload: id => ipcRenderer.sendSync('play-download', String(id)),
    server: () => new URLSearchParams(location.search).get('server') || '',
    connect: typed => ipcRenderer.send('connect', String(typed)),
  }),
});
