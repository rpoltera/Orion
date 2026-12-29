/** Reads Orion's file of small pictures: a header, then { number, place } for every picture, then the JPEGs. */
const HEADER = 64;

export function readSeekPictures(buffer) {
  const view = new DataView(buffer);
  const count = view.getUint32(12, true);
  const every = view.getUint32(16, true) / 1000;
  const place = index => view.getUint32(HEADER + 8 * index + 4, true);
  const addresses = new Map();
  return {
    /** The address of the picture at this second. */
    at(seconds) {
      if (!count) return '';
      const index = Math.min(count - 1, Math.max(0, Math.floor(seconds / every)));
      if (!addresses.has(index)) addresses.set(index, URL.createObjectURL(new Blob([buffer.slice(place(index), place(index + 1))], { type: 'image/jpeg' })));
      return addresses.get(index);
    },
    release() { addresses.forEach(address => URL.revokeObjectURL(address)); addresses.clear(); },
  };
}
