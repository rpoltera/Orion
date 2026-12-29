// Reads a list of streams the way people keep them: an M3U playlist, a spreadsheet saved as CSV, or plain text.
// Every reader gives { entries, skipped }; `skipped` holds the numbers of the lines that have no usable address.
const ADDRESS = /(?:https?|rtmps?|rtp|udp):\/\/[^\s"'<>|]+/i;
const WHOLE_ADDRESS = /^(?:https?|rtmps?|rtp|udp):\/\/\S+$/i;
// A link to a playlist (many channels), not to one stream: .m3u, or an IPTV provider's get.php?type=m3u.
const PLAYLIST = /\.m3u(?:[?#]|$)|[?&]type=m3u/i;

const COLUMNS = {
  name: ['name', 'title', 'channel', 'channel name', 'station', 'stream name'],
  url: ['url', 'link', 'stream', 'address', 'stream url', 'source'],
  group: ['group', 'category', 'genre', 'group title', 'folder'],
  logo: ['logo', 'icon', 'image', 'picture', 'logo url', 'tvg logo'],
  num: ['number', 'num', 'channel number', 'chno', 'no'],
};
const columnOf = title => Object.keys(COLUMNS).find(key => COLUMNS[key].includes(title.toLowerCase().replace(/[_-]+/g, ' ').trim()));

/** One line of a spreadsheet file; quotes keep a separator inside a field. */
function fieldsOf(line, separator) {
  const fields = []; let field = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (quoted && line[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (c === separator && !quoted) { fields.push(field.trim()); field = ''; }
    else field += c;
  }
  return [...fields, field.trim()];
}

const hostOf = url => url.replace(/^\w+:\/\/(?:[^/@]*@)?/, '').split(/[/:?#]/)[0];
const entryOf = ({ name, url, group, logo, num }) => ({ name: name || hostOf(url), url, group: group || '', logo: logo || '', num: num || '', isPlaylist: PLAYLIST.test(url) });

/** A spreadsheet whose first line names the columns. */
function readTable(lines, separator, columns) {
  const entries = []; const skipped = [];
  lines.slice(1).forEach((line, i) => {
    if (!line.trim()) return;
    const row = {}; fieldsOf(line, separator).forEach((value, at) => { if (columns[at]) row[columns[at]] = value; });
    if (WHOLE_ADDRESS.test(row.url || '')) entries.push(entryOf(row)); else skipped.push(i + 2);
  });
  return { entries, skipped };
}

/** "News, http://…", "http://…", "News | http://… | Local", "News http://…", or a name with the address on the next line. */
function readLines(lines) {
  const entries = []; const skipped = []; let waiting = null;      // a name whose address may follow
  const giveUp = () => { if (waiting) skipped.push(waiting.line); waiting = null; };
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (!ADDRESS.test(line)) { giveUp(); waiting = { name: line, line: i + 1 }; return; }
    const separator = ['\t', '|', ';', ','].find(s => line.includes(s) && fieldsOf(line, s).some(f => WHOLE_ADDRESS.test(f)));
    const fields = separator ? fieldsOf(line, separator).filter(Boolean) : [line];
    const at = fields.findIndex(f => WHOLE_ADDRESS.test(f));
    if (at < 0) {
      const url = line.match(ADDRESS)[0];
      giveUp(); entries.push(entryOf({ url, name: line.slice(0, line.indexOf(url)).replace(/[\s:=–-]+$/, '').trim() })); return;
    }
    let url = fields[at]; const rest = fields.slice(0, at); const after = fields.slice(at + 1);
    while (separator !== '\t' && separator !== '|' && after.length && /^\d+$|=/.test(after[0]) && url.includes('?')) url += separator + after.shift();   // the address itself holds a comma
    rest.push(...after);
    const logo = rest.find(f => WHOLE_ADDRESS.test(f)); const words = rest.filter(f => f !== logo);
    if (!words.length && waiting) words.push(waiting.name); else giveUp();
    waiting = null;
    entries.push(entryOf({ url, name: words[0], group: words[1], logo }));
  });
  giveUp();
  return { entries, skipped };
}

/** An M3U playlist; the server reads the rest of its details itself. */
function readPlaylist(lines) {
  const entries = []; const skipped = []; let name = null;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (/^#EXTINF/i.test(line)) name = line.replace(/^#EXTINF:?[^,"]*(?:"[^"]*"[^,"]*)*,?/i, '').trim();
    else if (line && !line.startsWith('#')) { if (WHOLE_ADDRESS.test(line)) entries.push({ ...entryOf({ name, url: line }), isPlaylist: false }); else skipped.push(i + 1); name = null; }
  });
  return { entries, skipped };
}

const once = list => { const seen = new Set(); return { ...list, entries: list.entries.filter(e => !seen.has(e.url) && seen.add(e.url)) }; };

/** Picks the reader that fits the text; an address that is in it twice counts once. */
export const readStreamList = text => once(readAny(text));
function readAny(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  if (lines.some(line => /^\s*#EXTINF/i.test(line))) return { kind: 'playlist', ...readPlaylist(lines) };
  const first = lines.findIndex(line => line.trim());
  for (const separator of [',', ';', '\t', '|']) {
    const columns = fieldsOf(lines[first] || '', separator).map(columnOf);
    if (columns.includes('url')) {
      const table = readTable(lines.slice(first), separator, columns);
      return { kind: 'table', entries: table.entries, skipped: table.skipped.map(n => n + first) };
    }
  }
  return { kind: 'lines', ...readLines(lines) };
}

const plain = value => String(value).replace(/["\r\n]/g, ' ').replace(/,/g, ' ').trim();
/** The list as an M3U playlist, the one form the server takes. `group` is for streams without their own. A playlist goes as it is: it holds more than the reader keeps. */
export function toPlaylist(text, group = '') {
  const { kind, entries: all } = readStreamList(text); const entries = all.filter(e => !e.isPlaylist);
  if (kind === 'playlist') return /^\uFEFF?\s*#EXTM3U/.test(text) ? text : `#EXTM3U\n${text}`;
  return ['#EXTM3U', ...entries.flatMap(e => [
    `#EXTINF:-1 tvg-chno="${plain(e.num)}" tvg-logo="${plain(e.logo.replace(/,/g, '%2C'))}" group-title="${plain(e.group || group)}",${String(e.name).replace(/[\r\n]+/g, ' ')}`,
    e.url,
  ])].join('\n');
}

/** A text file's contents, also when Notepad or Excel saved it as "Unicode". */
export async function readTextFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const code = bytes[0] === 0xFF && bytes[1] === 0xFE ? 'utf-16le' : bytes[0] === 0xFE && bytes[1] === 0xFF ? 'utf-16be' : 'utf-8';
  return new TextDecoder(code).decode(bytes);
}
