'use strict';
/** TV guides in the XMLTV format, read piece by piece so a very large one never has to fit in memory. */
const { StringDecoder } = require('string_decoder');

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = value => String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name) => {
    if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  }).trim();
const inside = (block, tag) => text(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(block)?.[1]);
const detail = (block, name) => text(new RegExp(`\\s${name}="([^"]*)"`).exec(block)?.[1]);

/** "20261229003751 +0100" in milliseconds; without a zone it is UTC. */
function timeOf(value) {
  const found = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*(?:([+-])(\d\d):?(\d\d))?/.exec(String(value || '').trim());
  if (!found) return 0;
  const [, year, month, day, hour, minute, second = 0, sign, hours, minutes] = found;
  const away = sign ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60000 : 0;
  return Date.UTC(year, month - 1, day, hour, minute, second) - away;
}

const channelOf = block => ({ id: detail(block, 'id'), names: [...block.matchAll(/<display-name[^>]*>([\s\S]*?)<\/display-name>/g)].map(([, name]) => text(name)).filter(Boolean), logo: detail(/<icon\s[^>]*>/.exec(block)?.[0] || '', 'src') });
const programOf = block => {
  const opening = /^<programme\s[^>]*>/.exec(block)?.[0] || '';
  return { channel: detail(opening, 'channel'), start: timeOf(detail(opening, 'start')), stop: timeOf(detail(opening, 'stop')),
    title: inside(block, 'title'), episode: inside(block, 'sub-title'), desc: inside(block, 'desc'), icon: detail(/<icon\s[^>]*>/.exec(block)?.[0] || '', 'src') };
};
const LONGEST = 4 * 1024 * 1024;        // letters without the end of an entry: this is not a guide

/** pieces: anything to go through that gives buffers. onChannel and onProgram get each entry as it comes. */
async function readXmltv(pieces, { onChannel = () => {}, onProgram = () => {} }) {
  const decoder = new StringDecoder('utf8'), entry = /<(channel|programme)\s[\s\S]*?<\/\1>/g;
  let rest = '';
  for await (const piece of pieces) {
    rest += typeof piece === 'string' ? piece : decoder.write(piece);
    let end = 0, found;
    entry.lastIndex = 0;
    while ((found = entry.exec(rest))) {
      end = entry.lastIndex;
      if (found[1] === 'channel') { const channel = channelOf(found[0]); if (channel.id) onChannel(channel); }
      else { const program = programOf(found[0]); if (program.channel && program.start && program.title) onProgram(program); }
    }
    rest = rest.slice(end);
    if (rest.length > LONGEST) throw new Error('This is not a TV guide in the XMLTV format.');
  }
}

module.exports = { readXmltv, timeOf };
