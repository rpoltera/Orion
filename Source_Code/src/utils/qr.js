/** A small QR code maker for sign-in links, so a secret never leaves this page to be drawn somewhere else. Byte mode, level L, up to 134 bytes. */
const SIZES = [[19, 7, 1], [34, 10, 1], [55, 15, 1], [80, 20, 1], [108, 26, 1], [136, 18, 2]];          // per version: data bytes, check bytes per block, blocks
const MASKS = [
  (r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
  (r, c) => (r * c) % 2 + (r * c) % 3, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2,
];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x *= 2; if (x > 255) x ^= 0x11d; }
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** Reed-Solomon check bytes. */
function checkBytes(data, count) {
  let generator = [1];
  for (let i = 0; i < count; i++) generator = [...generator, 0].map((value, at) => value ^ times(at ? generator[at - 1] : 0, EXP[i]));
  const rest = [...data, ...Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) { const lead = rest[i]; generator.forEach((value, at) => { rest[i + at] ^= times(value, lead); }); }
  return rest.slice(data.length);
}

function bytesOf(text, version) {
  const [room, check, blocks] = SIZES[version - 1], letters = [...new TextEncoder().encode(text)];
  let bits = `0100${[letters.length, ...letters].map(byte => byte.toString(2).padStart(8, '0')).join('')}`;
  bits += '0'.repeat(Math.min(4, room * 8 - bits.length));
  const data = bits.match(/.{1,8}/g).map(byte => parseInt(byte.padEnd(8, '0'), 2));
  for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);
  const each = room / blocks, parts = Array.from({ length: blocks }, (_, i) => data.slice(i * each, (i + 1) * each)), checks = parts.map(part => checkBytes(part, check));
  const woven = lists => lists[0].flatMap((_, i) => lists.map(list => list[i]));
  return [...woven(parts), ...woven(checks)];
}

/** Everything but the message: corners, timing lines, the alignment mark and the format bits. null = room for the message. */
function frame(version, mask) {
  const size = 17 + 4 * version, grid = Array.from({ length: size }, () => Array(size).fill(null));
  const put = (r, c, dark) => { if (grid[r]?.[c] !== undefined) grid[r][c] = Boolean(dark); };
  const mark = (row, col, reach) => { for (let r = -reach; r <= reach; r++) for (let c = -reach; c <= reach; c++) { const ring = Math.max(Math.abs(r), Math.abs(c)); put(row + r, col + c, reach === 4 ? ring !== 2 && ring !== 4 : ring !== 1); } };
  mark(3, 3, 4); mark(3, size - 4, 4); mark(size - 4, 3, 4);
  if (version > 1) mark(size - 7, size - 7, 2);
  for (let i = 8; i < size - 8; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  let rest = (8 | mask) << 10;
  for (let bit = 14; bit >= 10; bit--) if ((rest >> bit) & 1) rest ^= 0x537 << (bit - 10);
  const format = (((8 | mask) << 10) | rest) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const dark = (format >> i) & 1;
    put(i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, 8, dark);
    put(8, i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i, dark);
  }
  put(size - 8, 8, true);
  return grid;
}

export function qrWithMask(text, mask) {
  const length = new TextEncoder().encode(text).length, version = SIZES.findIndex(([room]) => length <= room - 2) + 1;
  if (!version) throw new Error('Too long for this QR code');
  const grid = frame(version, mask), size = grid.length, bits = bytesOf(text, version).flatMap(byte => [7, 6, 5, 4, 3, 2, 1, 0].map(bit => (byte >> bit) & 1));
  let at = 0, up = true;
  for (let right = size - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++) for (const c of [right, right - 1]) {
      const r = up ? size - 1 - i : i;
      if (grid[r][c] === null) grid[r][c] = Boolean((bits[at++] || 0) ^ (MASKS[mask](r, c) === 0));
    }
  }
  return grid;
}

/** How hard a pattern is to read: long runs of one colour and solid squares. */
function trouble(grid) {
  const lines = [...grid, ...grid.map((_, c) => grid.map(row => row[c]))].map(line => line.map(Number).join(''));
  const runs = lines.reduce((sum, line) => sum + (line.match(/0{5,}|1{5,}/g) || []).reduce((all, run) => all + run.length - 2, 0), 0);
  let squares = 0;
  for (let r = 1; r < grid.length; r++) for (let c = 1; c < grid.length; c++) if (grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) squares += 3;
  return runs + squares;
}

/** Rows of dark (true) and light squares. */
export default function qr(text) {
  return MASKS.map((_, mask) => qrWithMask(text, mask)).reduce((best, grid) => (trouble(grid) < trouble(best) ? grid : best));
}
