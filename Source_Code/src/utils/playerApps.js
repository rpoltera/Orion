/** Where to get Orion's player for each device. `steps` is what somebody does there; {server} is the address they type. */
const REPO = 'https://github.com/rpoltera/Orion';
const COMPUTER = `${REPO}/releases/tag/apps`;
const BROWSER = 'Open {server} in the browser of the TV and sign in.';

export const APPS = [
  { id: 'android', label: 'Android phone or tablet', icon: '📱', link: `${REPO}/raw/main/Media_Player/Android/orion-android.apk`, steps: 'Open the download, allow the installation, and enter {server}.' },
  { id: 'iphone', label: 'iPhone or iPad', icon: '📱', steps: 'Open {server} in Safari, tap Share, then Add to Home Screen.' },
  { id: 'roku', label: 'Roku', icon: '📺', steps: 'Ask {by} for the Orion channel, then enter {server} on the TV.', linkSteps: 'Add the channel to your Roku account. It shows up on the TV by itself; enter {server} there.' },
  { id: 'googletv', label: 'Google TV or Android TV', icon: '📺', link: `${REPO}/raw/main/Media_Player/Google_TV/orion-google-tv.apk`, steps: 'Put this file on the TV with an app such as Downloader, open it, and enter {server}.' },
  { id: 'firetv', label: 'Amazon Fire TV', icon: '📺', link: `${REPO}/raw/main/Media_Player/Fire_TV/orion-fire-tv.apk`, steps: 'Allow apps from unknown sources under Developer options, put this file on the Fire TV with the Downloader app, open it, and enter {server}.' },
  { id: 'tv', label: 'LG, Samsung or another TV', icon: '📺', steps: BROWSER },
  { id: 'windows', label: 'Windows computer', icon: '💻', link: COMPUTER, steps: 'Get the file that ends in .exe, open it, and enter {server}.' },
  { id: 'mac', label: 'Mac', icon: '💻', link: COMPUTER, steps: 'Get the file that ends in .dmg, open it, and enter {server}.' },
  { id: 'linux', label: 'Linux computer', icon: '💻', link: COMPUTER, steps: 'Get the file that ends in .AppImage, make it executable, and enter {server}.' },
];

/** Asked from top to bottom: a TV and an Android phone both also say Linux. */
const SIGNS = [['roku', /Roku/i], ['tv', /Web0S|webOS|Tizen|SMART-TV/i], ['firetv', /Android.*\bAFT/], ['googletv', /Android.*(TV|BRAVIA)/i], ['android', /Android/i], ['iphone', /iPhone|iPad|iPod/i], ['windows', /Windows/i], ['mac', /Macintosh/i], ['linux', /Linux/i]];

/** The device this page is on. An iPad says it is a Mac, but no Mac has a touch screen. */
export function thisDevice({ userAgent, maxTouchPoints } = window.navigator) {
  const id = SIGNS.find(([, sign]) => sign.test(userAgent))?.[0] || '';
  return id === 'mac' && maxTouchPoints > 1 ? 'iphone' : id;
}
