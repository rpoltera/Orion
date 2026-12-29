/**
 * The page colour that suits a picture: its strongest colour, darkened so white text reads on it.
 * The same rule as services/art-colors.js on the server, so the web pages and the TV app paint a title alike.
 */
const WIDTH = 16, HEIGHT = 9;
const known = new Map();

function hueOf(r, g, b, top, span) {
  if (top === r) return ((g - b) / span + 6) % 6;
  return top === g ? (b - r) / span + 2 : (r - g) / span + 4;
}

const css = (hue, saturation, lightness) =>
  `hsl(${Math.round(hue * 60)} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}%)`;

export const QUIET_COLOR = css(3.6, 0.25, 0.16);

/** pixels: rgba bytes. The hue with the most colour behind it wins; a grey picture gives a quiet dark blue. */
export function pageColor(pixels) {
  const bins = Array.from({ length: 12 }, () => ({ weight: 0, hue: 0, saturation: 0 }));
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    const [r, g, b] = [pixels[at] / 255, pixels[at + 1] / 255, pixels[at + 2] / 255];
    const top = Math.max(r, g, b), span = top - Math.min(r, g, b);
    if (top < 0.08 || span < 0.04) continue;
    const hue = hueOf(r, g, b, top, span);
    const bin = bins[Math.floor(hue * 2) % 12];
    bin.weight += span; bin.hue += hue * span; bin.saturation += span / top * span;
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight < 1) return QUIET_COLOR;
  return css(best.hue / best.weight, Math.min(0.6, Math.max(0.3, best.saturation / best.weight)), 0.2);
}

/** A small copy is enough to find the colour. */
const smallCopy = url => url.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)[^/]+\//, '$1w300/');

function measure(url) {
  return new Promise(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onerror = () => resolve(QUIET_COLOR);
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = WIDTH; canvas.height = HEIGHT;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, WIDTH, HEIGHT);
        resolve(pageColor(context.getImageData(0, 0, WIDTH, HEIGHT).data));
      } catch { resolve(QUIET_COLOR); }                 // the picture's host does not let its colours be read
    };
    image.src = smallCopy(url);
  });
}

export function artColor(url) {
  if (!url) return Promise.resolve(QUIET_COLOR);
  if (!known.has(url)) known.set(url, measure(url));
  return known.get(url);
}
