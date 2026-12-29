import React, { useEffect, useRef, useState } from 'react';

const WIDTH = 214, HEIGHT = 120, EVERY = 50, LEAST = 700;

/** The snow while a channel is tuned in, long enough to be seen when that takes no time. */
export function TuningStatic({ tuning, channelId }) {
  const [justChanged, setJustChanged] = useState(true);
  useEffect(() => {
    setJustChanged(true);
    const timer = setTimeout(() => setJustChanged(false), LEAST);
    return () => clearTimeout(timer);
  }, [channelId]);
  return tuning || justChanged ? <TvStatic /> : null;
}

/** The snow between two channels on an old TV. */
export default function TvStatic() {
  const canvas = useRef(null);
  useEffect(() => {
    const picture = canvas.current.getContext('2d'), snow = picture.createImageData(WIDTH, HEIGHT), dots = new Uint32Array(snow.data.buffer);
    const draw = () => {
      for (let dot = 0; dot < dots.length; dot += 1) { const grey = (Math.random() * 220) | 0; dots[dot] = 0xff000000 | (grey << 16) | (grey << 8) | grey; }
      picture.putImageData(snow, 0, 0);
    };
    draw();
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, timer = still ? null : setInterval(draw, EVERY);
    return () => clearInterval(timer);
  }, []);
  return (
    <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', imageRendering: 'pixelated' }} />
  );
}
