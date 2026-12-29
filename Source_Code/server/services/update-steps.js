'use strict';
/** How this Orion gets its new version. That depends on how it was installed; Orion only says how, its owner does it. */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO = 'https://github.com/rpoltera/Orion';
const RAW = 'https://raw.githubusercontent.com/rpoltera/Orion/main/Orion_Server';

const STEPS = {
  container: { text: 'In the folder with your docker-compose.yml, enter the command below. On Unraid, open the Docker tab, choose Check for Updates and apply it. On TrueNAS or HexOS, pull the newest image for the app.', command: 'docker compose pull && docker compose up -d' },
  win32: { text: 'Download the newest installer and run it on the computer Orion runs on.', link: `${REPO}/releases/tag/windows-server` },
  darwin: { text: 'In Terminal on the Mac Orion runs on, enter the command you installed it with:', command: `curl -fsSL ${RAW}/Mac/install.sh | bash` },
  linux: { text: 'On the machine or in the container Orion runs on, enter this as root. It keeps the old version and puts it back if the new one does not start.', command: `bash <(curl -fsSL ${RAW}/Proxmox/update_container.sh)` },
  changed: { text: 'The program files of this Orion were changed by hand. The usual update would replace those changes, so ask the person who made them, or save them first.', link: REPO },
};

/** Whether somebody edited the program of a Git install. */
const isChanged = folder => new Promise(resolve => {
  execFile('git', ['-c', 'safe.directory=*', '-C', folder, 'status', '--porcelain', '--untracked-files=no', '--', 'server', 'src'], { timeout: 10000 }, (error, output) => resolve(!error && Boolean(output.trim())));
});

async function updateSteps({ system = process.platform, contained = fs.existsSync('/.dockerenv'), folder = path.join(__dirname, '..', '..') } = {}) {
  if (contained) return STEPS.container;
  if (system === 'linux' && await isChanged(folder)) return STEPS.changed;
  return STEPS[system] || STEPS.linux;
}

module.exports = { updateSteps };
