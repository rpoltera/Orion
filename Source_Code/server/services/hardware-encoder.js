'use strict';
/**
 * Which H.264 encoder this computer really has. ffmpeg lists the ones it was built with, whatever the graphics card, so
 * each is tried on one picture before Orion relies on it.
 */
const { execFile } = require('child_process');

const PATIENCE = 8000;
const PICTURE = ['-f', 'lavfi', '-i', 'color=c=black:s=320x240:r=1', '-frames:v', '1'];
const plain = name => ({ name, before: [], filter: [] });
/** By the name in Orion's settings, the best first. */
const ENCODERS = {
  nvenc: plain('h264_nvenc'),
  amf: plain('h264_amf'),
  qsv: plain('h264_qsv'),
  videotoolbox: plain('h264_videotoolbox'),
  vaapi: { name: 'h264_vaapi', before: ['-vaapi_device', '/dev/dri/renderD128'], filter: ['-vf', 'format=nv12,hwupload'] },
  v4l2: plain('h264_v4l2m2m'),
};
const SOFTWARE = 'libx264';

const tryWith = ffmpeg => ({ name, before, filter }) => new Promise(resolve => {
  execFile(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...before, ...PICTURE, ...filter, '-c:v', name, '-f', 'null', '-'],
    { timeout: PATIENCE, windowsHide: true }, error => resolve(!error));
});

/** hardware: one of ENCODERS, 'auto' or 'cpu'. Resolves to an encoder that works here. */
async function findEncoder({ ffmpeg, hardware = 'auto', works = tryWith(ffmpeg) }) {
  if (hardware === 'cpu') return SOFTWARE;
  for (const encoder of ENCODERS[hardware] ? [ENCODERS[hardware]] : Object.values(ENCODERS)) {
    if (await works(encoder)) return encoder.name;
  }
  return SOFTWARE;
}

module.exports = { findEncoder };
