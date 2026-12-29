export const APP_NAME = 'Orion';
export const APP_VERSION = '2.0.0';
export const API_BASE = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? `${window.location.origin}/api` : `${window.location.origin}/api`;
export const SERVER_PORT = 3001;
export const GITHUB_URL = 'https://github.com/rpoltera/Orion';

export const MEDIA_TYPES = {
  MOVIES:       'movies',
  TV_SHOWS:     'tvShows',
  MUSIC:        'music',
  MUSIC_VIDEOS: 'musicVideos',
};

export const VIDEO_EXTS = ['.mp4','.mkv','.avi','.mov','.wmv','.flv','.m4v','.ts','.m2ts','.webm','.3gp','.mpg','.mpeg'];
export const AUDIO_EXTS = ['.mp3','.flac','.aac','.wav','.ogg','.m4a','.wma','.opus','.aiff','.alac'];

export const QUALITY_OPTIONS = [
  { value: '480p',  label: '480p',  bitrate: '2000k' },
  { value: '720p',  label: '720p',  bitrate: '4000k' },
  { value: '1080p', label: '1080p', bitrate: '8000k' },
  { value: '4k',    label: '4K',    bitrate: '20000k' },
];

export const ENCODER_OPTIONS = [
  { value: 'auto',     label: 'Auto-detect' },
  { value: 'nvenc',    label: 'NVIDIA NVENC' },
  { value: 'qsv',      label: 'Intel Quick Sync' },
  { value: 'amf',      label: 'AMD AMF' },
  { value: 'software', label: 'Software (CPU)' },
];
