'use strict';
/**
 * Puts the Samsung app together in the folder build: the LG app's pages with Samsung's own part around them.
 *
 *   node package.js                     only the folder build
 *   node package.js <your certificate>  also the signed package, with Tizen Studio's "tizen" command
 *
 * The pages come from ../LG_webOS, or from the folder in ORION_TV_PAGES.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PAGES = path.resolve(__dirname, process.env.ORION_TV_PAGES || '../LG_webOS');
const BUILD = path.join(__dirname, 'build');
const OWN = ['config.xml', 'icon.png', 'tv-tizen.js'];
const SHARED = ['app.js', 'together.js', 'styles.css', 'assets'];
const LG_ONLY = ['icon.png', 'large-icon.png', 'system-splash.png'];
const LG_SCRIPT = '<script src="vendor/webOSTV.js" defer></script>';
const SAMSUNG_SCRIPTS = '<script src="$WEBAPIS/webapis/webapis.js" defer></script>\n  <script src="tv-tizen.js" defer></script>';

function collect() {
  fs.rmSync(BUILD, { recursive: true, force: true });
  fs.mkdirSync(BUILD);
  for (const name of OWN) fs.copyFileSync(path.join(__dirname, name), path.join(BUILD, name));
  for (const name of SHARED) fs.cpSync(path.join(PAGES, name), path.join(BUILD, name), { recursive: true, filter: file => !LG_ONLY.includes(path.basename(file)) });
  const start = fs.readFileSync(path.join(PAGES, 'index.html'), 'utf8');
  if (!start.includes(LG_SCRIPT)) throw new Error(`${PAGES}/index.html no longer loads webOSTV.js the way this script expects.`);
  fs.writeFileSync(path.join(BUILD, 'index.html'), start.replace(LG_SCRIPT, () => SAMSUNG_SCRIPTS));
  const [, version] = fs.readFileSync(path.join(__dirname, 'config.xml'), 'utf8').match(/<widget[^>]* version="([\d.]+)"/);
  fs.writeFileSync(path.join(BUILD, 'appinfo.json'), JSON.stringify({ version }));      // where the pages look for it
  return version;
}

function sign(certificate) {
  // On Windows "tizen" is a .bat file, which only a shell starts.
  const { status, error } = spawnSync(`tizen package -t wgt -s "${certificate}" -- "${BUILD}"`, { stdio: 'inherit', shell: true });
  if (error || status) throw new Error('Tizen Studio could not make the package. Is its folder tools/ide/bin in your PATH?');
}

const certificate = process.argv[2];
console.log(`Orion ${collect()} for Samsung TVs is in ${BUILD}`);
if (certificate) sign(certificate);
