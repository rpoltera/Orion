// How a pre-segment job turns a source file into channel video.
// Each encoder is a strategy with the same shape; encodersFor() returns them in
// the order to try, so a file the graphics card cannot handle still gets done.
// The picture size and rate cap come from the rendition (preseg-renditions.js).
const path = require('path');

const HDR_TRANSFERS = new Set(['smpte2084', 'arib-std-b67']);

// HDR to normal color. Runs after the picture is shrunk, so it costs little.
const TONEMAP = [
  'zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709',
  'tonemap=tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv',
];

const CARD_DECODERS = {
  h264: 'h264_cuvid', hevc: 'hevc_cuvid', mpeg2video: 'mpeg2_cuvid',
  mpeg4: 'mpeg4_cuvid', vc1: 'vc1_cuvid', vp9: 'vp9_cuvid',
};

const isInterlaced = v => ['tt', 'bb', 'tb', 'bt'].includes(v.field_order);
const colorFilters = v => (HDR_TRANSFERS.has(v.color_transfer) ? TONEMAP : []);
const even = n => Math.max(2, Math.round(n / 2) * 2);

// Largest size inside the channel frame that keeps the source shape.
function fitSize(v, { width, height }) {
  const ratio = Math.min(width / v.width, height / v.height);
  return `${Math.min(width, even(v.width * ratio))}x${Math.min(height, even(v.height * ratio))}`;
}

const frameFilters = ({ width, height }) => [`pad=${width}:${height}:-1:-1`, 'setsar=1', 'fps=30000/1001', 'format=yuv420p'];
const rateCap = ({ maxrate, bufsize }) => ['-maxrate:v', maxrate, '-bufsize:v', bufsize];

const cardEncoder = {
  name: 'graphics card',
  supports(v) {
    if (!CARD_DECODERS[v.codec_name] || !v.width || !v.height || isInterlaced(v)) return false;
    // The card cannot decode 10-bit H.264.
    return !(v.codec_name === 'h264' && /10|12/.test(String(v.pix_fmt).replace('yuv420p', '')));
  },
  inputArgs: (v, frame) => ['-c:v', CARD_DECODERS[v.codec_name], '-resize', fitSize(v, frame)],
  filters: (v, frame) => [...colorFilters(v), ...frameFilters(frame)],
  videoArgs: frame => [
    '-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0',
    '-profile:v', 'high', ...rateCap(frame), '-g', '60', '-no-scenecut', '1', '-forced-idr', '1',
  ],
};

const processorEncoder = {
  name: 'processor',
  supports: () => true,
  inputArgs: () => [],
  filters: (v, frame) => [
    ...(isInterlaced(v) ? ['bwdif=mode=send_frame:deint=interlaced'] : []),
    `scale=${frame.width}:${frame.height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
    ...colorFilters(v),
    ...frameFilters(frame),
  ],
  videoArgs: frame => [
    '-c:v', 'libx264', '-preset', 'superfast', '-crf', '23', '-profile:v', 'high',
    ...rateCap(frame), '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
  ],
};

// The processor reads the file and the card writes it: for when the card's reader is full.
const sharedEncoder = {
  name: 'graphics card, read by the processor',
  supports: v => cardEncoder.supports(v),
  inputArgs: processorEncoder.inputArgs,
  filters: processorEncoder.filters,
  videoArgs: cardEncoder.videoArgs,
};

function encodersFor(info, useCard, readerFull = false) {
  const onCard = readerFull ? [sharedEncoder, cardEncoder] : [cardEncoder];
  return [...(useCard ? onCard : []), processorEncoder].filter(e => e.supports(info.v));
}

function buildArgs(encoder, filePath, tempDir, info, frame) {
  return [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-fflags', '+genpts+discardcorrupt',
    ...encoder.inputArgs(info.v, frame),
    '-i', filePath,
    // Files with no audio get silence, so every rendition has the same streams.
    ...(info.a ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
    '-map', '0:' + info.v.index,
    '-map', info.a ? '0:' + info.a.index : '1:a:0',
    ...(info.a ? [] : ['-shortest']),
    '-vf', encoder.filters(info.v, frame).join(','),
    '-af', 'aresample=async=1:first_pts=0',
    ...encoder.videoArgs(frame),
    '-force_key_frames', 'expr:gte(t,n_forced*2)',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000',
    '-f', 'hls', '-hls_time', '6', '-hls_list_size', '0',
    '-hls_flags', 'independent_segments',
    '-hls_segment_filename', path.join(tempDir, 'seg%05d.ts'),
    path.join(tempDir, 'index.m3u8'),
  ];
}

module.exports = { encodersFor, buildArgs, HDR_TRANSFERS };
