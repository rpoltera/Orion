'use strict';
/**
 * What FFmpeg opens for a live stream.
 *
 * Normally the address itself. A playlist may offer a channel in several sizes, some with the small one first, and FFmpeg would
 * open them all. So a playlist is read here, and FFmpeg gets one with the largest picture and its sound only.
 */
const PLAYLIST = /^https?:\/\/[^?#]+\.m3u8(?:[?#]|$)/i;
const WAIT = 25000;                       // link services are slow at times
const CALLED = { 'User-Agent': 'Orion/1.0 (https://github.com/rpoltera/Orion)' };
const KNOWN = [['video', /avc[13]/i, 'h264'], ['audio', /mp4a/i, 'aac']];

const valueOf = (line, name) => { const found = new RegExp(`[:,]${name}=(?:"([^"]*)"|([^,]*))`).exec(line); return found ? found[1] ?? found[2] : ''; };
const heightOf = line => Number(valueOf(line, 'RESOLUTION').split('x')[1]) || 0;

/** What a list says is in it, or null when it doesn't name both. */
function codecsOf(list) {
  const named = valueOf(list.split('\n').find(line => line.startsWith('#EXT-X-STREAM-INF')) || '', 'CODECS');
  return KNOWN.every(([, sign]) => sign.test(named)) ? Object.fromEntries(KNOWN.map(([kind, , name]) => [kind, name])) : null;
}

/** The list with one picture and its sound, or '' when it isn't a list of sizes. Addresses in it are complete. */
function largestOnly(list, address) {
  const lines = list.split(/\r?\n/).map(line => line.trim()).filter(Boolean), full = path => new URL(path, address).href;
  const sizes = lines.flatMap((line, at) => (line.startsWith('#EXT-X-STREAM-INF') && lines[at + 1] && !lines[at + 1].startsWith('#') ? [{ line, path: lines[at + 1] }] : []));
  if (!sizes.length) return '';
  const best = sizes.reduce((a, b) => (heightOf(b.line) - heightOf(a.line) || valueOf(b.line, 'BANDWIDTH') - valueOf(a.line, 'BANDWIDTH')) > 0 ? b : a);
  const group = valueOf(best.line, 'AUDIO');
  const sounds = lines.filter(line => group && line.startsWith('#EXT-X-MEDIA') && valueOf(line, 'TYPE') === 'AUDIO' && valueOf(line, 'GROUP-ID') === group);
  const sound = sounds.find(line => valueOf(line, 'DEFAULT') === 'YES') || sounds[0];
  return ['#EXTM3U', '#EXT-X-VERSION:6', sound?.replace(/URI="([^"]*)"/, (_, path) => `URI="${full(path)}"`), best.line.replace(/,(SUBTITLES|CLOSED-CAPTIONS)=("[^"]*"|[^,]*)/g, ''), full(best.path), ''].filter(line => line !== undefined).join('\n');
}

/** { args, codecs }: the input for FFmpeg, and what is known to be in it, or null. webOptions only fit an address, not a list made here. */
async function liveInput(address, webOptions = []) {
  const asItIs = { args: [...webOptions, '-i', address], codecs: null };
  if (!isPlaylist(address)) return asItIs;
  try {
    const answer = await fetch(address, { headers: CALLED, signal: AbortSignal.timeout(WAIT) });
    const list = answer.ok ? largestOnly(await answer.text(), answer.url) : '';
    if (!list) return asItIs;
    return {
      args: ['-protocol_whitelist', 'data,http,https,tcp,tls,crypto', '-f', 'hls', '-i', `data:application/vnd.apple.mpegurl;base64,${Buffer.from(list).toString('base64')}`],
      codecs: codecsOf(list),
    };
  } catch { return asItIs; }
}

const isPlaylist = address => PLAYLIST.test(String(address || ''));

module.exports = { liveInput, largestOnly, isPlaylist };
