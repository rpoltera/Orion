import React, { useMemo } from 'react';
import qr from '../utils/qr';

const EDGE = 4;          // light squares around it, which a camera needs

export default function QrCode({ text, label, width = 190 }) {
  const { size, path } = useMemo(() => {
    const grid = qr(text);
    return { size: grid.length + 2 * EDGE, path: grid.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c + EDGE} ${r + EDGE}h1v1h-1z` : ''))).join('') };
  }, [text]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} width={width} height={width} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" />
    </svg>
  );
}
