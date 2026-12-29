import React, { useState, useRef, useEffect, useCallback } from 'react';
import Hls from 'hls.js';
import { useApp } from '../contexts/AppContext';
import SeekPreview from './SeekPreview';
import { TuningStatic } from './TvStatic';
import QualityMenu from './QualityMenu';
import PlayingNow from './PlayingNow';
import useQuality from '../utils/useQuality';
import { usePartyPlayer } from '../hooks/useParty';
import { WatchTogetherButton } from './WatchTogether';
import useSubtitles from '../hooks/useSubtitles';
import { SubtitleLines, SubtitleMenu } from './Subtitles';
import { browserShows } from '../utils/pictureQuality';
import { X, Play, Pause, Volume2, VolumeX, Maximize2, Settings2, ChevronDown, SkipForward, BookOpen, Plus } from 'lucide-react';
const NATIVE_FORMATS = ['.mp4', '.webm', '.m4v', '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.flac'];
const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.flac']);
const DIRECT_MP4_VIDEO_CODECS = new Set(['h264', 'avc', 'avc1', 'x264']);
const DIRECT_MP4_AUDIO_CODECS = new Set(['aac', 'mp4a', 'mp4a-40-2']);
const DIRECT_WEBM_VIDEO_CODECS = new Set(['vp8', 'vp9', 'av1']);
const DIRECT_WEBM_AUDIO_CODECS = new Set(['opus', 'vorbis']);
function canStreamHevc() {
  const mediaSource = window.ManagedMediaSource || window.MediaSource;
  return Hls.isSupported() && ['hvc1.1.6.L153.B0', 'hvc1.2.4.L153.B0']
    .some(codec => mediaSource?.isTypeSupported(`video/mp4; codecs="${codec}"`));
}

export default function PlayerOverlay({ onTrailersFirst = null }) {
  const { nowPlaying, closePlayer, API, playNext, playPrev, queueIndex, mediaQueue } = useApp();
  console.log('[PlayerOverlay] MOUNTED, nowPlaying:', nowPlaying?.title);
  const hasPrev = queueIndex > 0;
  const hasNext = queueIndex < (mediaQueue?.length ?? 0) - 1;
  const nextEpisode = hasNext && nowPlaying?.type === 'tvShows';
  const videoRef = useRef(null);
  const latest = useRef(null);
  latest.current = nowPlaying;
  const [playing, setPlaying]         = useState(false);
  const [muted, setMuted]             = useState(false);
  const [volume, setVolume]           = useState(1);
  const [progress, setProgress]       = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const seekOffset = React.useRef(0);
  const trustedDuration = React.useRef(0);
  const hasAutoFullscreened = React.useRef(false);
  const [duration, setDuration]       = useState(0);
  const [buffered, setBuffered]       = useState(0);
  const [serverBuffered, setServerBuffered] = useState(0);
  const autoRetryCount = React.useRef(0);
  const stallTimerRef  = React.useRef(null);
  const [showControls, setShowControls] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState(null);
  const [audioTrack, setAudioTrack]   = useState(null);   // null until known: Orion picks the English one
  const [audioTracks, setAudioTracks] = useState([]);
  const [chapters, setChapters]       = useState([]);
  const [customChapters, setCustomChapters] = useState([]);
  const [introStart, setIntroStart]   = useState(0);
  const [introEnd, setIntroEnd]       = useState(0);
  const skipIntro = useRef({ mode: 'button', done: false });      // Settings > Extras & Pre-Roll > Player
  const [outroStart, setOutroStart]   = useState(null);
  const [showSkipIntro, setShowSkipIntro] = useState(false);
  const [showSkipOutro, setShowSkipOutro] = useState(false);
  const [serverDuration, setServerDuration] = useState(0);
  const [settingsTab, setSettingsTab] = useState('quality');
  const [addingChapter, setAddingChapter] = useState(false);
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const hideTimeout = useRef(null);
  const saveTimer   = useRef(null);
  const clientLogTimes = useRef(new Map());
  const clog = useCallback((msg, data) => {
    console.log('[Player]', msg, data);
    // Browser media events fire extremely often.  Sending every progress and
    // canplay event back to Orion was enough to make playback debug traffic
    // compete with the stream itself.  Keep server logging for real failures.
    if (!/(ERROR|STALLED|ABORT|EMPTIED)/.test(msg)) return;
    const now = Date.now();
    const previous = clientLogTimes.current.get(msg) || 0;
    if (now - previous < 15000) return;
    clientLogTimes.current.set(msg, now);
    fetch(`${API}/debug/client`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msg, data, t: Date.now() })
    }).catch(() => {});
  }, [API]);
  const ext = nowPlaying?.ext?.toLowerCase() || '.mkv';
  const isNative = NATIVE_FORMATS.includes(ext);
  const videoCodec = String(nowPlaying?.videoCodec || '').trim().toLowerCase();
  const audioCodec = String(nowPlaying?.audioCodec || '').trim().toLowerCase();
  // A .mp4 extension does not mean a browser can play it: HEVC, E-AC-3, DTS,
  // and TrueHD are common in MP4/M4V files but Chromium rejects them.  Only
  // direct-play formats that Chromium can actually decode; everything else
  // goes through Orion's fast fragmented-MP4 transcode stream.
  const isDirectPlayable = (
    AUDIO_EXTS.has(ext) ||
    (['.mp4', '.m4v'].includes(ext)
      && DIRECT_MP4_VIDEO_CODECS.has(videoCodec)
      && DIRECT_MP4_AUDIO_CODECS.has(audioCodec))
    || (ext === '.webm'
      && DIRECT_WEBM_VIDEO_CODECS.has(videoCodec)
      && DIRECT_WEBM_AUDIO_CODECS.has(audioCodec))
  );
  const [hlsSessionId, setHlsSessionId] = React.useState(null);
  const [hevcCopy, setHevcCopy] = useState(false);
  const [direct, setDirect] = useState(false);       // the file itself is playing
  const [liveSessionId, setLiveSessionId] = React.useState(null);
  const hlsRef = React.useRef(null);
  const playAgain = useRef(null);
  const picture = useQuality({ API, videoRef, mediaId: nowPlaying?.filePath ? nowPlaying.id : null, change: (...how) => playAgain.current?.(...how) });
  const { begin: beginPicture } = picture;
  const chosen = useRef('source');       // the quality now asked from the server
  const onScreen = useRef(null);         // the step now playing, and whether it is forced: { step, forced }
  const refused = useRef(null);
  const [forcedOut, setForcedOut] = useState(false);       // direct play is forced and did not work
  const buildStreamUrl = useCallback((track = null) => {
    if (!nowPlaying?.filePath && !nowPlaying?.url) return '';
    // Live IPTV channels — proxy through server so Chromium gets fMP4 instead of raw MPEG-TS
    if (nowPlaying?.url && !nowPlaying?.filePath) {
      return `${API}/stream/live/proxy?url=${encodeURIComponent(nowPlaying.url)}`;
    }
    const base = `${API}/stream?path=${encodeURIComponent(nowPlaying.filePath)}`;
    // Direct-play only a browser-supported codec/container combination.
    // Selecting another track needs the server stream so FFmpeg can map it.
    return isDirectPlayable && !track ? base : `${base}&transcode=1${track === null ? '' : `&audio=${track}`}`;
  }, [nowPlaying, API, isDirectPlayable]);
  const startHLS = useCallback(async (filePath, track, seekTime, signal, allowHevc) => {
    try {
      const usePlaybackApi = Boolean(nowPlaying?.id);
      const resp = await fetch(`${API}${usePlaybackApi ? '/playback/start' : '/hls/start'}`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(usePlaybackApi ? { mediaId: nowPlaying.id } : { filePath }),
          quality: chosen.current,
          audioTrack: track,
          seekTime,
          allowHevc,
          videoCodec: nowPlaying?.videoCodec || null,
          audioCodec: nowPlaying?.audioCodec || null,
        })
      });
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || 'HLS start failed');
      if (onScreen.current) onScreen.current.why = '';
      const playlistUrl = `${API}/hls/${data.sessionId}/index.m3u8`;
      const playback = { sessionId: data.sessionId, playlistUrl, hevcCopy: data.hevcCopy === true, audioTrack: data.audioTrack ?? track };
      if (data.ready) return playback;
      for (let i = 0; i < (playback.hevcCopy ? 20 : 120); i++) {
        await new Promise(r => setTimeout(r, 500));
        if (signal.aborted) return null;
        try {
          const check = await fetch(playlistUrl, { signal });
          if (check.ok) {
            const text = await check.text();
            if (/^seg\d+\.(?:ts|m4s)$/m.test(text)) return playback;
          }
        } catch {}
      }
      if (playback.hevcCopy) {
        fetch(`${API}/hls/${data.sessionId}`, { method: 'DELETE' }).catch(() => {});
      }
      throw new Error('HLS playlist never became ready');
    } catch (e) {
      if (!signal.aborted) console.warn('[HLS] Failed, falling back to direct stream:', e.message);
      if (onScreen.current) onScreen.current.why = e.message;
    }
    return null;
  }, [API, nowPlaying]);
  /** One of Orion's own channels: its stream is there for everybody, there is nothing to convert for this player. */
  const startChannel = useCallback(async signal => {
    try {
      const answer = await fetch(`${API}/sf/channels/${nowPlaying.channelId}/watch?wait=1`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const { hlsUrl } = await answer.json();
      return hlsUrl ? { sessionId: null, playlistUrl: new URL(hlsUrl, new URL(API, window.location.href)).href, hevcCopy: false } : null;
    } catch { return null; }
  }, [API, nowPlaying]);
  const hlsStartRef = useRef(null);
  const loadHLS = useCallback(async function load(filePath, track = null, seekTime = 0, allowHevc = canStreamHevc()) {
    const v = videoRef.current;
    if (!v) return;
    hlsStartRef.current?.abort();
    const controller = new AbortController();
    hlsStartRef.current = controller;
    const { channelId } = nowPlaying;
    let playback = await (channelId ? startChannel(controller.signal) : startHLS(filePath, track, seekTime, controller.signal, allowHevc));
    if (!playback && !channelId && allowHevc && !controller.signal.aborted) {
      playback = await startHLS(filePath, track, seekTime, controller.signal, false);
    }
    if (controller.signal.aborted) return;
    hlsStartRef.current = null;
    if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
    setHlsSessionId(playback?.sessionId || null);
    setHevcCopy(playback?.hevcCopy === true);
    if (playback) setAudioTrack(playback.audioTrack);
    if (!playback && refused.current(onScreen.current?.why)) return;
    if (!playback && channelId) { setError('This channel did not start.'); setLoading(false); return; }
    if (!playback) {
      const url = buildStreamUrl(track) + (seekTime > 0 ? `&seek=${Math.floor(seekTime)}` : '');
      setStreamUrl(url);
      return;
    }
    const { playlistUrl } = playback;
    const startsAt = url => (seekTime > 0 ? `${url}?seek=${Math.floor(seekTime)}` : url);    // the clock counts from here
    if (Hls.isSupported()) {
      const hls = new Hls({
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
        maxBufferSize: 96 * 1000 * 1000,
        startLevel: -1,
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        manifestLoadingTimeOut: 15000,
        manifestLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 1000,
        levelLoadingTimeOut: 15000,
        fragLoadingTimeOut: 20000,
        fragLoadingMaxRetry: 4,
      });
      // Attach first, then explicitly load and start.  Relying on hls.js's
      // auto-start left Chromium fetching only the manifest for some MKV
      // sessions, which looked like an endless player spinner.
      let hlsReadyTimer = null, mediaErrors = 0;
      const retryWithTranscode = () => {
        if (hlsRef.current !== hls) return;
        const resumeAt = seekTime + (v.currentTime || 0);
        hlsRef.current = null;
        hls.destroy();
        setHlsSessionId(null);
        setHevcCopy(false);
        setPlaying(false);
        setLoading(true);
        void load(filePath, track, resumeAt, false);
      };
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        hls.loadSource(playlistUrl);
        hls.startLoad(-1);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (hlsReadyTimer) clearTimeout(hlsReadyTimer);
        hls.startLoad(-1);
        v.play().catch(() => {});
        setLoading(false);
        setPlaying(true);
      });
      hls.on(Hls.Events.ERROR, (event, data) => {
        if (data.fatal) {
          if (hlsReadyTimer) clearTimeout(hlsReadyTimer);
          clog('ERROR HLS fatal', { type: data.type, detail: data.details });
          console.error('[HLS] Fatal error:', data.type, data.details);
          if (playback.hevcCopy) {
            retryWithTranscode();
            return;
          }
          const unreadable = data.type === Hls.ErrorTypes.MEDIA_ERROR && (/codec/i.test(data.details) || (mediaErrors += 1) > 2);
          if (unreadable && refused.current()) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          hls.destroy();
          hlsRef.current = null;
          setError(`HLS playback failed: ${data.details || data.type}`);
          setLoading(false);
        }
      });
      hlsRef.current = hls;
      hls.attachMedia(v);
      hlsReadyTimer = setTimeout(() => {
        if (hlsRef.current !== hls) return;
        clog('ERROR HLS manifest timeout', { playlistUrl });
        if (playback.hevcCopy) {
          retryWithTranscode();
          return;
        }
        hls.destroy();
        hlsRef.current = null;
        setError('HLS stream did not become ready.');
        setLoading(false);
      }, 15000);
      // Keep the URL in React state so the regular player event handlers
      // (progress, resume, controls) stay active.  The effect below knows not
      // to overwrite hls.js's blob URL.
      setStreamUrl(startsAt(playlistUrl));
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      setStreamUrl(startsAt(playlistUrl));
    } else {
      const url = buildStreamUrl(track) + (seekTime > 0 ? `&seek=${Math.floor(seekTime)}` : '');
      setStreamUrl(url);
    }
  }, [startHLS, startChannel, buildStreamUrl, nowPlaying]);
  /** Plays the title from this second on: the file itself where that is wanted and possible, a stream Orion makes otherwise. */
  const playFrom = useCallback((seconds, track, step, way) => {
    const forced = way === 'direct' && step?.id === 'original';
    const itself = nowPlaying.filePath && !track && step?.id === 'original' && (isDirectPlayable || (forced && step.file));
    onScreen.current = { step, forced };
    setForcedOut(false);
    setDirect(Boolean(itself));
    if (forced && step.kind && !browserShows(step).reads && refused.current()) return;
    if (itself) {
      hlsStartRef.current?.abort();
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
      setHlsSessionId(null);
      setStreamUrl(`${API}/stream?path=${encodeURIComponent(nowPlaying.filePath)}${forced ? '&itself=1' : ''}#t=${Math.floor(seconds)}`);
      return;
    }
    chosen.current = step ? step.id : 'source';
    loadHLS(nowPlaying.filePath, track, seconds);
  }, [API, nowPlaying, isDirectPlayable, loadHLS]);
  /** The original did not play. Converts it, or says so when the viewer forced it. Answers false when it wasn't the original. */
  refused.current = why => {
    const { step, forced } = onScreen.current || {};
    if (step?.id !== 'original') return false;
    if (!forced) { playAgain.current(picture.convertInstead(), 'convert'); return true; }
    hlsStartRef.current?.abort();
    if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
    setHlsSessionId(null); setStreamUrl(''); setLoading(false); setForcedOut(true);
    setError(why || `This browser can't show this file as it is${step.name ? `: ${step.name}` : ''}.`);
    return true;
  };
  playAgain.current = (step, way) => {
    setError(null); setLoading(true);
    playFrom(seekOffset.current + (videoRef.current?.currentTime || 0), audioTrack, step, way);
  };
  React.useEffect(() => {
    return () => {
      hlsStartRef.current?.abort();
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
    };
  }, []);
  React.useEffect(() => () => {
    if (hlsSessionId) fetch(`${API}/hls/${hlsSessionId}`, { method: 'DELETE' }).catch(() => {});
  }, [hlsSessionId, API]);
  React.useEffect(() => () => {
    if (liveSessionId) fetch(`${API}/stream/live/${liveSessionId}`, { method: 'DELETE' }).catch(() => {});
  }, [liveSessionId, API]);
  useEffect(() => {
    hlsStartRef.current?.abort();
    if (!nowPlaying) return;
    if (hlsRef.current) { try { hlsRef.current.destroy(); } catch {} hlsRef.current = null; }
    setHlsSessionId(null);
    setHevcCopy(false);
    setError(null); setLoading(true); setPlaying(false);
    setProgress(0); setCurrentTime(0); setDuration(0); setBuffered(0);
    seekOffset.current = 0;
    onScreen.current = null; setForcedOut(false);
    hasAutoFullscreened.current = false;
    const runtimeSecs = nowPlaying?.runtime > 0 ? nowPlaying.runtime * 60 : 0;
    trustedDuration.current = runtimeSecs;
    if (runtimeSecs > 0) setDuration(runtimeSecs);
    else { trustedDuration.current = 0; setDuration(0); }
    setAudioTrack(isDirectPlayable ? 0 : null); setAudioTracks([]);
    setChapters([]); setCustomChapters([]);
    setIntroStart(nowPlaying.introStart || 0);
    setIntroEnd(nowPlaying.introEnd || 0);
    skipIntro.current = { mode: 'button', done: false };
    setOutroStart(nowPlaying.outroStart || null);
    setShowSkipIntro(false); setShowSkipOutro(false);

    const url0 = buildStreamUrl();

    clog('setStreamUrl called', { url: url0?.slice(-80) });
    // Direct-play only browser-compatible files.  Transcodes use HLS, which
    // gives Chromium real segments instead of an indefinite fMP4 response.
    // This is the reliable path for HEVC, MKV, unsupported audio, and Roku.
    const known = Boolean(nowPlaying.id && nowPlaying.filePath && !AUDIO_EXTS.has(ext));
    setDirect(isDirectPlayable);
    if (known) {
      const title = nowPlaying;
      setStreamUrl('');
      beginPicture(title.id).then(({ step, way }) => {
        if (latest.current !== title) return;
        if (step) playFrom(0, null, step, way);
        else if (isDirectPlayable) setStreamUrl(url0);
        else loadHLS(title.filePath);
      });
    } else if (nowPlaying.channelId) loadHLS(null);
    else if (isDirectPlayable || !nowPlaying.filePath) setStreamUrl(url0);
    else loadHLS(nowPlaying.filePath);
    if (nowPlaying.filePath) {
      if (nowPlaying.runtime > 0) setServerDuration(nowPlaying.runtime * 60);
      setTimeout(() => {
        fetch(`${API}/streams?path=${encodeURIComponent(nowPlaying.filePath)}`)
          .then(r => {
            const xDur = parseFloat(r.headers.get('X-Content-Duration') || '0');
            if (xDur > 0) setServerDuration(xDur);
            return r.json();
          })
          .then(data => {
            if (data.duration > 0) setServerDuration(data.duration);
            if (data.audio?.length > 0)     setAudioTracks(data.audio);
            if (data.chapters?.length > 0)  setChapters(data.chapters);
          }).catch(console.error);
      }, 1000);
      if (nowPlaying.id) {
        const playing = nowPlaying;
        fetch(`${API}/markers/${encodeURIComponent(playing.id)}`)
          .then(r => (r.ok ? r.json() : {}))
          .then(({ skipIntro: mode, intro, credits }) => {
            if (latest.current !== playing) return;
            skipIntro.current.mode = mode || 'button';
            if (intro) { setIntroStart(intro.from); setIntroEnd(intro.to); }
            if (credits) setOutroStart(credits.from);
          }).catch(() => {});
        fetch(`${API}/chapters/${nowPlaying.id}`)
          .then(r => r.json())
          .then(data => {
            if (data.chapters?.length > 0) setCustomChapters(data.chapters);
            if (data.introEnd > 0)         setIntroEnd(data.introEnd);
            if (data.outroStart)           setOutroStart(data.outroStart);
          }).catch(() => {});
      }
    }
  }, [nowPlaying, API, ext, isDirectPlayable, loadHLS, playFrom, beginPicture]);
  useEffect(() => {
    const match = streamUrl?.match(/[&?]seek=(\d+)/);
    seekOffset.current = match ? parseInt(match[1]) : 0;
  }, [streamUrl]);
  // Video event handlers — src set imperatively, NO <source> child element
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !streamUrl) return;
    clog('video events effect — setting src', { streamUrl: streamUrl?.slice(-60) });

    // Live IPTV proxy streams — fMP4 over HTTP; native <video> handles it directly.
    // (hls.js would try to parse the binary as a playlist and fail.)
    const isLiveProxy = streamUrl.includes('/stream/live/proxy');
    if (isLiveProxy) {
      if (hlsRef.current) { try { hlsRef.current.destroy(); } catch {} hlsRef.current = null; }
      v.src = streamUrl;
      v.load();
      v.play().then(() => { setLoading(false); setPlaying(true); })
        .catch(() => { v.muted = true; v.play().then(() => { setLoading(false); setPlaying(true); }).catch(() => { setError('Stream failed — try another source'); setLoading(false); }); });
      return;
    }

    const isManagedHls = hlsRef.current && /\/hls\/[^/]+\/index\.m3u8(?:\?|$)/.test(streamUrl);

    // hls.js owns media.src (a blob: URL).  Replacing it with the playlist URL
    // here would tear down the source buffer immediately after it starts.
    if (!isManagedHls && v.src !== streamUrl) {
      v.src = streamUrl;
      v.load();
    }
    const onTime = () => {
      const rawT = v.currentTime;
      const t = seekOffset.current + rawT;
      const vDur = v.duration;
      const browserDurValid = isFinite(vDur) && vDur > 60 && vDur < 86400;
      const dur = trustedDuration.current > 0
        ? trustedDuration.current
        : browserDurValid
          ? vDur
          : serverDuration || (nowPlaying?.runtime ? nowPlaying.runtime * 60 : 0);
      setCurrentTime(t);
      if (dur > 0) { setDuration(dur); setProgress((t / dur) * 100); }
      if (v.buffered.length > 0 && dur > 0)
        setBuffered((v.buffered.end(v.buffered.length - 1) / dur) * 100);
      const inIntro = introEnd > 0 && t > 2 && t >= introStart && t < introEnd - 1;
      const { mode, done } = skipIntro.current;
      setShowSkipIntro(inIntro && mode === 'button');
      if (inIntro && mode === 'auto' && !done) { skipIntro.current.done = true; seekTo(introEnd); }
      setShowSkipOutro(!!(outroStart && dur > 0 && t >= outroStart && t < dur - 5));
      if (nowPlaying?.filePath) {
        clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          const dur = trustedDuration.current || serverDuration;
          try { localStorage.setItem('orion_resume_' + nowPlaying.filePath, t); } catch(e) {}
          if (nowPlaying.id && dur > 0) {
            const pct = t / dur;
            fetch(`${API}/progress/${nowPlaying.id}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ position: Math.floor(t), duration: Math.floor(dur) }),
            }).catch(() => {});
            fetch(`${API}/activity`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mediaId: nowPlaying.id,
                title: nowPlaying.title,
                type: nowPlaying.type === 'tvShows' ? 'tv' : 'movie',
                action: pct >= 0.9 ? 'completed' : 'progress',
                position: Math.floor(t),
                duration: Math.floor(dur),
              }),
            }).catch(() => {});
          }
        }, 5000);
      }
    };
    const onLoaded = () => {
      const vDur = v.duration;
      const browserDurValid = isFinite(vDur) && vDur > 60 && vDur < 86400;
      const dur = browserDurValid && !hlsRef.current      // a stream being made is only as long as what is ready
        ? vDur
        : (trustedDuration.current > 0 ? trustedDuration.current
          : serverDuration || (nowPlaying?.runtime ? nowPlaying.runtime * 60 : 0));
      if (dur > 0) setDuration(dur);
    };
    const handlers = {
      timeupdate:     onTime,
      loadedmetadata: onLoaded,
      durationchange: onLoaded,
      canplay:        () => { clog('canplay ✓', { readyState: v.readyState, duration: v.duration }); setLoading(false); v.play().catch(e => clog('play() failed', e.message)); },
      canplaythrough: () => { clog('canplaythrough', {}); },
      playing:        () => {
        setLoading(false);
        setPlaying(true);
        autoRetryCount.current = 0; // reset retry count on successful play
        clearTimeout(stallTimerRef.current);
        if (!hasAutoFullscreened.current) {
          hasAutoFullscreened.current = true;
          if (window.electron?.setFullscreen) {
            window.electron.setFullscreen(true);
          } else if (!document.fullscreenElement) {
            const overlay = document.querySelector('.player-stage');
            overlay?.requestFullscreen?.().catch(() => {});      // an iPhone has none
          }
        }
      },
      loadstart:      () => { clog('loadstart', { src: v.src?.slice(-80) }); },
      loadeddata:     () => { clog('loadeddata', { readyState: v.readyState }); },
      loadedmetadata: () => { clog('loadedmetadata', { duration: v.duration, videoW: v.videoWidth, videoH: v.videoHeight }); },
      progress:       () => { clog('progress (data arrived)', { buffered: v.buffered.length }); },
      suspend:        () => { clog('suspend', { readyState: v.readyState }); },
      stalled:        () => { clog('STALLED', { readyState: v.readyState, networkState: v.networkState }); },
      abort:          () => { clog('ABORT ❌', { src: v.src?.slice(-80), readyState: v.readyState, networkState: v.networkState }); },
      emptied:        () => { clog('EMPTIED ❌ — src was cleared', { readyState: v.readyState, networkState: v.networkState }); },
      play:      () => setPlaying(true),
      pause:     () => setPlaying(false),
      ended:     () => setPlaying(false),
      waiting:   () => {
        setLoading(true);
        clearTimeout(stallTimerRef.current);
        if (!isNative && !isManagedHls) {
          stallTimerRef.current = setTimeout(() => {
            const t = (seekOffset.current + (videoRef.current?.currentTime || 0));
            if (t > 2 && autoRetryCount.current < 3) {
              autoRetryCount.current++;
              console.warn(`[Player] Stall timeout at ${t.toFixed(1)}s — restarting stream (retry ${autoRetryCount.current})`);
              const base = streamUrl.replace(/[&?]seek=[^&]*/g, '');
              const sep  = base.includes('?') ? '&' : '?';
              setStreamUrl(base + `${sep}seek=${Math.floor(t)}`);
            }
          }, 20000);
        }
      },
      playing:   () => setLoading(false),
      error:     () => {
        if (isManagedHls) return; // fatal HLS errors are handled by hls.js above
        const code = v.error?.code;
        if ((code === 4 || (code === 3 && onScreen.current?.forced)) && refused.current()) return;
        const msg  = v.error?.message || '';
        const msgs = { 1:'Aborted', 2:'Network error — is the server running?', 3:'Decode error', 4:'Format not supported' };
        clog('ERROR ❌', { code, msg, networkState: v.networkState, readyState: v.readyState, src: v.src?.slice(-80) });
        if (code === 3) {
          const skipTo = Math.max(seekOffset.current + 30, currentTime + 30);
          console.warn(`[Player] Decode error at ${v.currentTime.toFixed(1)}s — auto-recovering, seeking to ${skipTo.toFixed(1)}s`);
          const base = streamUrl.replace(/[&?]seek=[^&]*/g, '');
          const sep = base.includes('?') ? '&' : '?';
          const recoverUrl = base + `${sep}seek=${Math.floor(skipTo)}`;
          setTimeout(() => { setStreamUrl(recoverUrl); }, 100);
          return;
        }
        if (code === 2) {
          const t = currentTime || 0;
          const dur = duration || serverDuration || 0;
          if (t > 5 && (dur === 0 || t < dur - 10) && autoRetryCount.current < 4) {
            autoRetryCount.current++;
            console.warn(`[Player] Network error at ${t.toFixed(1)}s — auto-restarting stream (retry ${autoRetryCount.current})`);
            const base = streamUrl.replace(/[&?]seek=[^&]*/g, '');
            const sep = base.includes('?') ? '&' : '?';
            setTimeout(() => { setStreamUrl(base + `${sep}seek=${Math.floor(t)}`); }, 500);
            return;
          }
          fetch(`${API}/server/load`).then(r => r.json()).then(data => {
            if (data.tier?.label === 'overload') {
              setError('Server is busy — too many streams. Retrying in 30s...');
              setTimeout(() => { setError(null); setStreamUrl(streamUrl + ''); }, 30000);
            } else {
              setError(msgs[code] || `Playback error (${code})`);
            }
          }).catch(() => setError(msgs[code] || `Playback error (${code})`));
          setLoading(false);
          return;
        }
        setError(msgs[code] || `Playback error (${code})`);
        setLoading(false);
      }
    };
    Object.entries(handlers).forEach(([e, h]) => v.addEventListener(e, h));
    return () => Object.entries(handlers).forEach(([e, h]) => v.removeEventListener(e, h));
  }, [streamUrl, introStart, introEnd, outroStart]);
  useEffect(() => {
    if (serverDuration > 60) {
      if (serverDuration > trustedDuration.current) {
        trustedDuration.current = serverDuration;
      }
      setDuration(prev => Math.max(prev, serverDuration));
    }
  }, [serverDuration]);
  const tapPauses = useRef(true);      // a finger's first tap only brings the buttons back
  const resetHide = () => {
    setShowControls(true);
    clearTimeout(hideTimeout.current);
    hideTimeout.current = setTimeout(() => setShowControls(false), 3500);
  };
  const togglePlay  = useCallback(() => { const v = videoRef.current; if (!v) return; v.paused ? v.play().catch(console.error) : v.pause(); }, []);
  const toggleMute  = useCallback(() => { const v = videoRef.current; if (!v) return; v.muted = !muted; setMuted(!muted); }, [muted]);
  const handleVol   = (e) => { const val = +e.target.value; setVolume(val); if (videoRef.current) videoRef.current.volume = val; setMuted(val === 0); };
  const seekTo = (s) => {
    const v = videoRef.current;
    if (!v) return;
    const targetSeconds = Math.max(0, Math.floor(s));
    const dur = duration || serverDuration;
    if (hlsRef.current && nowPlaying?.filePath) {      // Orion makes this stream as it goes: a jump past it starts a new one there
      const at = targetSeconds - seekOffset.current, end = v.seekable.length ? v.seekable.end(v.seekable.length - 1) : 0;
      if (at >= 0 && at <= end) v.currentTime = at;
      else { setLoading(true); loadHLS(nowPlaying.filePath, audioTrack, targetSeconds); }
      return;
    }
    if (dur > 0 && v.seekable && v.seekable.length > 0 && v.seekable.end(0) > 10) {
      v.currentTime = targetSeconds - seekOffset.current;
      return;
    }
    const base = streamUrl.replace(/[&?]seek=[^&]*/g, '');
    const sep  = base.includes('?') ? '&' : '?';
    setStreamUrl(base + `${sep}seek=${targetSeconds}`);
  };
  const position = () => seekOffset.current + (videoRef.current?.currentTime || 0);
  usePartyPlayer({ item: nowPlaying, video: videoRef, position, seekTo });
  const seek = (e) => {
    const dur = duration || serverDuration;
    if (!dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    seekTo(Math.floor(pct * dur));
  };
  const handleFS    = () => {
    if (window.electron?.setFullscreen) {
      window.electron.isFullscreen().then(full => window.electron.setFullscreen(!full));
    } else {
      const overlay = document.querySelector('.player-stage');
      if (!document.fullscreenElement) overlay?.requestFullscreen?.().catch(()=>{});
      else document.exitFullscreen();
    }
  };
  const fmtTime     = (s) => { if (!s || !isFinite(s)) return '0:00'; const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=Math.floor(s%60).toString().padStart(2,'0'); return h>0?`${h}:${m.toString().padStart(2,'0')}:${sec}`:`${m}:${sec}`; };
  const fmtLang     = (l) => ({eng:'English',spa:'Spanish',fra:'French',deu:'German',jpn:'Japanese',kor:'Korean',zho:'Chinese',por:'Portuguese',rus:'Russian',ita:'Italian',und:'Unknown'}[l])||l?.toUpperCase()||'Track';
  // Poll server for FFmpeg transcode progress (bufferedSeconds) when transcoding
  useEffect(() => {
    if (isNative || !streamUrl || !API) return;
    const filePath = new URLSearchParams(streamUrl.split('?')[1] || '').get('path') ||
                     decodeURIComponent((streamUrl.match(/[?&]path=([^&]*)/) || [])[1] || '');
    if (!filePath) return;
    const poll = () => {
      fetch(`${API}/streams?path=${encodeURIComponent(filePath)}`)
        .then(r => r.json())
        .then(d => {
          const sess = d.sessions?.[0];
          if (sess?.bufferedSeconds > 0) setServerBuffered(sess.bufferedSeconds);
        })
        .catch(() => {});
    };
    poll();
    const id = setInterval(poll, 1000);
    return () => clearInterval(id);
  }, [isNative, streamUrl, API]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const dur = duration || serverDuration;
      const allCh = [...(chapters.length ? chapters : []), ...customChapters].sort((a,b) => a.start - b.start);
      switch (e.key) {
        case ' ':
        case 'k':          e.preventDefault(); togglePlay(); break;
        case 'ArrowLeft':  e.preventDefault(); seekTo(Math.max(0, currentTime - (e.shiftKey ? 30 : 10))); break;
        case 'ArrowRight': e.preventDefault(); seekTo(Math.min(dur || 999999, currentTime + (e.shiftKey ? 30 : 10))); break;
        case 'ArrowUp':    e.preventDefault(); { const v = videoRef.current; if (v) { v.volume = Math.min(1, v.volume + 0.1); setVolume(v.volume); } } break;
        case 'ArrowDown':  e.preventDefault(); { const v = videoRef.current; if (v) { v.volume = Math.max(0, v.volume - 0.1); setVolume(v.volume); } } break;
        case 'm':          toggleMute(); break;
        case 'f':          handleFS(); break;
        case 'Escape':     closePlayer(); break;
        case '[': {        // prev chapter
          e.preventDefault();
          const idx = allCh.findLastIndex(ch => ch.start <= currentTime - 2);
          if (idx > 0) seekTo(allCh[idx - 1].start);
          else if (allCh.length > 0) seekTo(allCh[0].start);
          break;
        }
        case ']': {        // next chapter
          e.preventDefault();
          const next = allCh.find(ch => ch.start > currentTime + 1);
          if (next) seekTo(next.start);
          break;
        }
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentTime, duration, serverDuration, togglePlay, toggleMute, seekTo, handleFS, closePlayer]);
  const switchAudio = (idx) => {
    setAudioTrack(idx); setLoading(true); setError(null);
    playFrom(currentTime || 0, idx, picture.now, picture.way);
    setShowSettings(false);
  };
  const addChapter = () => {
    const t = videoRef.current?.currentTime || 0;
    const title = newChapterTitle.trim() || `Chapter ${customChapters.length + 1}`;
    const updated = [...customChapters, { title, start: Math.floor(t), end: null }].sort((a,b) => a.start - b.start);
    setCustomChapters(updated); setNewChapterTitle(''); setAddingChapter(false);
    if (nowPlaying?.id) fetch(`${API}/chapters/${nowPlaying.id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ chapters: updated }) }).catch(console.error);
  };
  const setIntroPoint = () => {
    const t = Math.floor(videoRef.current?.currentTime || 0); setIntroEnd(t);
    if (nowPlaying?.id) fetch(`${API}/chapters/${nowPlaying.id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ chapters: customChapters, introEnd: t }) }).catch(console.error);
  };
  const setOutroPoint = () => {
    const t = Math.floor(videoRef.current?.currentTime || 0); setOutroStart(t);
    if (nowPlaying?.id) fetch(`${API}/chapters/${nowPlaying.id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ chapters: customChapters, introEnd, outroStart: t }) }).catch(console.error);
  };
  const allChapters = [...(chapters.length ? chapters : []), ...customChapters].sort((a,b) => a.start - b.start);
  const dur = duration || serverDuration;
  const subtitles    = useSubtitles(nowPlaying?.filePath && !AUDIO_EXTS.has(ext) ? nowPlaying.id : null, currentTime);
  const isMusic      = nowPlaying?.type === 'music'      || AUDIO_EXTS.has(ext);
  const isMusicVideo = nowPlaying?.type === 'musicVideos';
  const albumArt     = nowPlaying?.thumbnail ? (nowPlaying.thumbnail.startsWith('http') ? nowPlaying.thumbnail : `${API.replace('/api','')}${nowPlaying.thumbnail}`) : null;
  if (isMusic) {
    return (
      <div className="music-player" onMouseMove={resetHide}
        style={{ display:'flex', background:'#0a0a14', position:'fixed', inset:0, zIndex:9000 }}>
        {/* Hidden audio element — src set imperatively via useEffect, no <source> child */}
        <video ref={videoRef} style={{ display:'none' }} preload="auto"
          onEnded={() => { if (hasNext) playNext(); }} />
        <div style={{ width:'40%', minWidth:280, position:'relative', overflow:'hidden', flexShrink:0 }}>
          {albumArt
            ? <>
                <img src={albumArt} alt="" style={{ position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover', filter:'blur(40px) brightness(0.35)', transform:'scale(1.1)' }} />
                <img src={albumArt} alt={`${nowPlaying?.album || nowPlaying?.title || "Track"} cover`} style={{ position:'absolute', top:'50%', left:'50%', transform:'translate(-50%, -50%)', width:'72%', aspectRatio:'1', objectFit:'cover', borderRadius:16, boxShadow:'0 32px 80px rgba(0,0,0,0.8)', zIndex:1,
                  animation: playing ? 'musicPulse 3s ease-in-out infinite' : 'none' }} />
              </>
            : <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', fontSize:100, opacity:0.15 }}>🎵</div>
          }
        </div>
        <div style={{ flex:1, display:'flex', flexDirection:'column', justifyContent:'center', padding:'48px 64px 120px', position:'relative' }}>
          <button onClick={closePlayer} style={{ position:'absolute', top:24, right:24, background:'rgba(255,255,255,0.1)', border:'none', color:'white', width:36, height:36, borderRadius:'50%', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <X size={18} />
          </button>
          {nowPlaying?.artist && <div style={{ fontSize:14, color:'var(--accent)', fontWeight:600, marginBottom:10, letterSpacing:0.5 }}>{nowPlaying.artist}</div>}
          <div style={{ fontSize:42, fontWeight:800, color:'white', lineHeight:1.1, marginBottom:14 }}>{nowPlaying?.title || 'Unknown Track'}</div>
          {nowPlaying?.album && <div style={{ fontSize:18, color:'rgba(255,255,255,0.45)', marginBottom:6 }}>{nowPlaying.album}</div>}
          {nowPlaying?.year && <div style={{ fontSize:14, color:'rgba(255,255,255,0.25)' }}>{nowPlaying.year}</div>}
          {mediaQueue.length > 1 && <div style={{ fontSize:12, color:'rgba(255,255,255,0.2)', marginTop:12 }}>{queueIndex + 1} of {mediaQueue.length}</div>}
        </div>
        <div style={{ position:'absolute', bottom:0, left:0, right:0, zIndex:10,
          background:'linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.7) 80%, transparent 100%)',
          padding:'40px 48px 28px' }}>
          <input type="range" min={0} max={dur||1} value={currentTime} step={0.1}
            onChange={e => seekTo(parseFloat(e.target.value))}
            style={{ width:'100%', accentColor:'var(--accent)', height:4, cursor:'pointer', display:'block', marginBottom:6 }} />
          <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'rgba(255,255,255,0.35)', marginBottom:16 }}>
            <span>{fmtTime(currentTime)}</span>
            <span>{fmtTime(dur)}</span>
          </div>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:24 }}>
            <button onClick={toggleMute} style={{ background:'none', border:'none', color:muted?'rgba(255,255,255,0.3)':'rgba(255,255,255,0.6)', cursor:'pointer' }}>
              {muted ? <VolumeX size={20}/> : <Volume2 size={20}/>}
            </button>
            <input type="range" min={0} max={1} step={0.02} value={volume}
              onChange={e => { const v=parseFloat(e.target.value); setVolume(v); if(videoRef.current) videoRef.current.volume=v; }}
              style={{ width:80, accentColor:'var(--accent)', cursor:'pointer' }} />
            <div style={{ flex:1 }} />
            <button title="Previous track" aria-label="Previous track" onClick={() => hasPrev ? playPrev() : seekTo(0)}
              style={{ background:'none', border:'none', color: hasPrev?'white':'rgba(255,255,255,0.25)', cursor:'pointer', fontSize:24 }}>⏮</button>
            <button onClick={() => seekTo(Math.max(0, currentTime - 10))}
              style={{ background:'none', border:'none', color:'rgba(255,255,255,0.7)', cursor:'pointer', fontSize:20 }}>⏪</button>
            <button title={playing ? "Pause" : "Play"} aria-label={playing ? "Pause" : "Play"} onClick={togglePlay}
              style={{ width:56, height:56, borderRadius:'50%', background:'var(--accent)', border:'none', color:'white', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 0 24px var(--accent-glow)' }}>
              {playing ? <Pause size={24}/> : <Play size={24} fill="white"/>}
            </button>
            <button onClick={() => seekTo(Math.min(dur, currentTime + 10))}
              style={{ background:'none', border:'none', color:'rgba(255,255,255,0.7)', cursor:'pointer', fontSize:20 }}>⏩</button>
            <button title="Next track" aria-label="Next track" disabled={!hasNext} onClick={() => hasNext && playNext()}
              style={{ background:'none', border:'none', color: hasNext?'white':'rgba(255,255,255,0.25)', cursor: hasNext?'pointer':'default', fontSize:24 }}>⏭</button>
            <div style={{ flex:1 }} />
            <div style={{ fontSize:11, color:'rgba(255,255,255,0.2)' }}>{ext.replace('.','').toUpperCase()}</div>
          </div>
        </div>
        <style>{`@keyframes musicPulse { 0%,100%{transform:translate(-50%,-50%) scale(1)} 50%{transform:translate(-50%,-50%) scale(1.02)} }`}</style>
      </div>
    );
  }
  if (isMusicVideo) {
    const mvHasPrev = queueIndex > 0;
    const mvHasNext = queueIndex < mediaQueue.length - 1;
    return (
      <div onMouseMove={resetHide}
        style={{ display:'block', background:'#000', position:'fixed', inset:0, zIndex:9000 }}>
        {/* Video element — src set imperatively, no <source> child */}
        <video ref={videoRef} muted={muted} preload="auto"
          style={{ width:'100%', height:'100%', objectFit:'contain', background:'#000', cursor:'pointer' }}
          onClick={togglePlay}
          onEnded={() => { if (mvHasNext) playNext(); }} />
        <div style={{ position:'absolute', top:0, left:0, right:0, padding:'20px 24px', background:'linear-gradient(to bottom, rgba(0,0,0,0.7) 0%, transparent 100%)',
          opacity: showControls ? 1 : 0, transition:'opacity 0.3s', pointerEvents:'none', zIndex:10 }}>
          <div style={{ display:'flex', alignItems:'center', gap:14 }}>
            {albumArt && <img src={albumArt} alt="" style={{ width:52, height:52, borderRadius:8, objectFit:'cover', flexShrink:0 }} />}
            <div>
              <div style={{ fontSize:16, fontWeight:800, color:'white' }}>{nowPlaying?.title}</div>
              {nowPlaying?.artist && <div style={{ fontSize:13, color:'rgba(255,255,255,0.6)', marginTop:2 }}>{nowPlaying.artist}</div>}
              {mediaQueue.length > 1 && <div style={{ fontSize:11, color:'rgba(255,255,255,0.35)', marginTop:2 }}>{queueIndex+1} of {mediaQueue.length}</div>}
            </div>
          </div>
        </div>
        <button onClick={closePlayer}
          style={{ position:'absolute', top:16, right:16, zIndex:20, background:'rgba(0,0,0,0.5)', border:'1px solid rgba(255,255,255,0.2)',
            color:'white', width:36, height:36, borderRadius:'50%', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
            opacity: showControls ? 1 : 0, transition:'opacity 0.3s' }}>
          <X size={18}/>
        </button>
        <div style={{ position:'absolute', bottom:0, left:0, right:0, zIndex:10,
          background:'linear-gradient(to top, rgba(0,0,0,0.9) 0%, transparent 100%)',
          padding:'40px 24px 20px' }}>
          <input type="range" min={0} max={dur||1} value={currentTime} step={0.1}
            onChange={e=>seekTo(parseFloat(e.target.value))}
            style={{ width:'100%', accentColor:'var(--accent)', height:4, cursor:'pointer', display:'block', marginBottom:6 }} />
          <div style={{ display:'flex', justifyContent:'space-between', fontSize:11, color:'rgba(255,255,255,0.4)', marginBottom:12 }}>
            <span>{fmtTime(currentTime)}</span><span>{fmtTime(dur)}</span>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:16 }}>
            <button onClick={() => mvHasPrev && playPrev()}
              style={{ background:'none', border:'none', color: mvHasPrev?'white':'rgba(255,255,255,0.25)', cursor:'pointer', fontSize:22, padding:4 }}>⏮</button>
            <button onClick={() => seekTo(Math.max(0,currentTime-10))}
              style={{ background:'none', border:'none', color:'rgba(255,255,255,0.8)', cursor:'pointer', fontSize:20, padding:4 }}>⏪</button>
            <button onClick={togglePlay}
              style={{ width:48, height:48, borderRadius:'50%', background:'var(--accent)', border:'none', color:'white', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
              {playing ? <Pause size={22}/> : <Play size={22} fill="white"/>}
            </button>
            <button onClick={() => seekTo(Math.min(dur,currentTime+10))}
              style={{ background:'none', border:'none', color:'rgba(255,255,255,0.8)', cursor:'pointer', fontSize:20, padding:4 }}>⏩</button>
            <button onClick={() => mvHasNext && playNext()}
              style={{ background:'none', border:'none', color: mvHasNext?'white':'rgba(255,255,255,0.25)', cursor:'pointer', fontSize:22, padding:4 }}>⏭</button>
            <div style={{ flex:1 }} />
            <button onClick={toggleMute} style={{ background:'none', border:'none', color:'white', cursor:'pointer', padding:4 }}>
              {muted ? <VolumeX size={20}/> : <Volume2 size={20}/>}
            </button>
            <input type="range" min={0} max={1} step={0.02} value={volume}
              onChange={e=>{const v=parseFloat(e.target.value);setVolume(v);if(videoRef.current)videoRef.current.volume=v;}}
              style={{ width:80, accentColor:'var(--accent)', cursor:'pointer' }} />
            <button onClick={handleFS} style={{ background:'none', border:'none', color:'white', cursor:'pointer', padding:4 }}><Maximize2 size={20}/></button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="player-overlay" onMouseMove={resetHide}>
      <div className="player-header" style={{ opacity: showControls ? 1 : 0, transition: 'opacity 0.3s' }}>
        <div>
          <div className="player-title">{nowPlaying?.title || 'Now Playing'}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, display: 'flex', gap: 10 }}>
            <span>{nowPlaying?.channelId || (nowPlaying?.url && !nowPlaying.filePath) ? 'Live TV' : <>{ext.replace('.','').toUpperCase()} • {direct || !picture.now || picture.now.id === 'original' ? '▶ Direct play' : `⚡ Converted: ${picture.now.label}`}</>}</span>
            {audioTracks.length > 1 && <span style={{ color:'var(--accent)' }}>🎵 {audioTracks.length} audio</span>}
            {allChapters.length > 0 && <span style={{ color:'var(--accent)' }}>📖 {allChapters.length} chapters</span>}
          </div>
          <PlayingNow item={nowPlaying} />
        </div>
        <div style={{ display: 'flex', gap: 8, alignSelf: 'flex-start' }}>
          <button className="player-close" onClick={() => setShowSettings(!showSettings)}><Settings2 size={18} /></button>
          <button className="player-close" onClick={closePlayer}><X size={22} /></button>
        </div>
      </div>
      {showSettings && (
        <div style={{ position:'absolute', top:80, right:24, zIndex:20, minWidth:280, background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:'var(--radius-lg)', overflow:'hidden', boxShadow:'0 8px 32px rgba(0,0,0,0.5)' }}>
          <div style={{ display:'flex', borderBottom:'1px solid var(--border)' }}>
            {['quality','audio','chapters','info'].map(tab => (
              <button key={tab} onClick={() => setSettingsTab(tab)} style={{ flex:1, padding:'10px', border:'none', cursor:'pointer', fontSize:11, fontWeight:600, background: settingsTab===tab?'var(--tag-bg)':'transparent', color: settingsTab===tab?'var(--accent)':'var(--text-muted)', textTransform:'uppercase' }}>
                {tab==='quality'?'📺 Quality':tab==='audio'?'🎵 Audio & Subtitles':tab==='chapters'?'📖 Chapters':'ℹ Info'}
              </button>
            ))}
          </div>
          <div style={{ padding:12, maxHeight:400, overflowY:'auto' }}>
            {settingsTab==='quality' && <QualityMenu steps={picture.steps} now={picture.now} wish={picture.wish} way={picture.way} onWish={picture.pickQuality} onWay={picture.pickWay} />}
            {settingsTab==='audio' && (
              <>
                <div style={{ fontSize:10, fontWeight:700, color:'var(--text-muted)', marginBottom:8, letterSpacing:1 }}>AUDIO TRACK</div>
                {audioTracks.length===0
                  ? <div style={{ fontSize:12, color:'var(--text-muted)' }}>No track info — play started</div>
                  : audioTracks.map((t,i) => (
                    <div key={i} onClick={() => switchAudio(i)} style={{ padding:'8px 10px', borderRadius:'var(--radius)', cursor:'pointer', background:audioTrack===i?'var(--tag-bg)':'transparent', color:audioTrack===i?'var(--tag-color)':'var(--text-secondary)', fontSize:13, marginBottom:2, display:'flex', alignItems:'center', gap:8, border:`1px solid ${audioTrack===i?'var(--border-accent)':'transparent'}` }}>
                      <span>{audioTrack===i?'🔊':'🔈'}</span>
                      <div style={{ flex:1 }}>
                        <div style={{ fontWeight:600 }}>{t.title||`Track ${i+1}`}{t.default&&<span style={{ fontSize:10, marginLeft:6, opacity:0.5 }}>(Default)</span>}</div>
                        <div style={{ fontSize:11, opacity:0.7 }}>{fmtLang(t.language)} • {t.codec?.toUpperCase()} • {t.channels}ch</div>
                      </div>
                      {audioTrack===i && <span>✓</span>}
                    </div>
                  ))
                }
                <SubtitleMenu {...subtitles} />
              </>
            )}
            {settingsTab==='chapters' && (
              <>
                <div style={{ fontSize:10, fontWeight:700, color:'var(--text-muted)', marginBottom:8, letterSpacing:1 }}>CHAPTERS</div>
                {allChapters.length===0
                  ? <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:12 }}>No chapters found.</div>
                  : allChapters.map((ch,i) => (
                    <div key={i} onClick={() => { seekTo(ch.start); setShowSettings(false); }} style={{ padding:'7px 10px', borderRadius:'var(--radius)', cursor:'pointer', display:'flex', alignItems:'center', gap:10, fontSize:13, marginBottom:2, background:currentTime>=ch.start&&(!allChapters[i+1]||currentTime<allChapters[i+1].start)?'var(--tag-bg)':'transparent', color:'var(--text-secondary)' }}>
                      <span style={{ fontSize:11, fontFamily:'monospace', color:'var(--accent)', minWidth:40 }}>{fmtTime(ch.start)}</span>
                      <span style={{ flex:1 }}>{ch.title}</span>
                      <SkipForward size={12} style={{ opacity:0.4 }} />
                    </div>
                  ))
                }
                <div style={{ borderTop:'1px solid var(--border)', marginTop:8, paddingTop:10 }}>
                  <div style={{ fontSize:10, fontWeight:700, color:'var(--text-muted)', marginBottom:8, letterSpacing:1 }}>ADD CHAPTER AT {fmtTime(currentTime)}</div>
                  {addingChapter ? (
                    <div style={{ display:'flex', gap:6 }}>
                      <input autoFocus value={newChapterTitle} onChange={e=>setNewChapterTitle(e.target.value)} onKeyDown={e=>e.key==='Enter'&&addChapter()} placeholder="Chapter name..." style={{ flex:1, padding:'6px 8px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:12, outline:'none' }} />
                      <button onClick={addChapter} className="btn btn-primary btn-sm" style={{ padding:'6px 10px', fontSize:11 }}>Add</button>
                      <button onClick={() => setAddingChapter(false)} className="btn btn-secondary btn-sm" style={{ padding:'6px 8px', fontSize:11 }}>✕</button>
                    </div>
                  ) : (
                    <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
                      <button onClick={() => setAddingChapter(true)} className="btn btn-secondary btn-sm" style={{ fontSize:11 }}><Plus size={11} /> Add Chapter</button>
                      <button onClick={setIntroPoint} className="btn btn-secondary btn-sm" style={{ fontSize:11, color:'#f59e0b' }}>⏩ Set Intro End</button>
                      <button onClick={setOutroPoint} className="btn btn-secondary btn-sm" style={{ fontSize:11, color:'#8b5cf6' }}>🎬 Set Outro Start</button>
                    </div>
                  )}
                  {introEnd > 0 && <div style={{ fontSize:11, color:'#f59e0b', marginTop:6 }}>⏩ Intro ends at {fmtTime(introEnd)}</div>}
                  {outroStart && <div style={{ fontSize:11, color:'#8b5cf6', marginTop:4 }}>🎬 Outro starts at {fmtTime(outroStart)}</div>}
                </div>
              </>
            )}
            {settingsTab==='info' && (
              <div style={{ fontSize:12 }}>
                {[{ label:'FILE', value:nowPlaying?.fileName },{ label:'DURATION', value:fmtTime(dur) },{ label:'FORMAT', value:ext.replace('.','').toUpperCase() },{ label:'MODE', value:direct ? 'Direct play: the file itself' : picture.now?.id === 'original' ? 'Direct play: the original picture, repacked' : 'Converted while it plays' },nowPlaying?.size>0&&{ label:'SIZE', value:`${(nowPlaying.size/1024/1024/1024).toFixed(2)} GB` }].filter(Boolean).map(({label,value})=>(
                  <div key={label} style={{ marginBottom:10 }}>
                    <div style={{ color:'var(--text-muted)', fontSize:10, fontWeight:700, letterSpacing:1, marginBottom:2 }}>{label}</div>
                    <div style={{ color:'var(--text-secondary)', wordBreak:'break-all' }}>{value}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="player-video-wrap" style={{ position:'relative', cursor:'pointer' }}
        onPointerDown={e => { tapPauses.current = showControls || e.pointerType !== 'touch'; }} onClick={() => { if (tapPauses.current) togglePlay(); }}>
        {/* Video element — src set imperatively via useEffect above, NO <source> child */}
        <video
          ref={videoRef}
          muted={muted}
          playsInline
          preload="auto"
          x-webkit-airplay="allow"
          style={{ width:'100%', height:'100%', background:'#000' }}
        />
        <SubtitleLines lines={subtitles.lines} raised={showControls} />
        {showSkipIntro && (
          <button onClick={e => { e.stopPropagation(); seekTo(introEnd); setShowSkipIntro(false); }}
            style={{ position:'absolute', bottom:24, right:24, background:'rgba(0,0,0,0.75)', border:'2px solid white', color:'white', padding:'10px 20px', borderRadius:'var(--radius)', cursor:'pointer', fontSize:14, fontWeight:700, display:'flex', alignItems:'center', gap:8, zIndex:10 }}>
            <SkipForward size={16} /> Skip Intro
          </button>
        )}
        {showSkipOutro && (
          <button onClick={e => { e.stopPropagation(); if (nextEpisode) playNext(); else seekTo(dur); }}
            style={{ position:'absolute', bottom:24, right:24, background:'rgba(0,0,0,0.75)', border:'2px solid #8b5cf6', color:'white', padding:'10px 20px', borderRadius:'var(--radius)', cursor:'pointer', fontSize:14, fontWeight:700, display:'flex', alignItems:'center', gap:8, zIndex:10 }}>
            <SkipForward size={16} /> {nextEpisode ? 'Next Episode' : 'Skip Credits'}
          </button>
        )}
        {!error && nowPlaying?.staticOnTune && <TuningStatic tuning={loading} channelId={nowPlaying.channelId} />}
        {loading && !error && !nowPlaying?.staticOnTune && (
          <div style={{ position:'absolute', inset:0, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:14, background:'rgba(0,0,0,0.85)', pointerEvents:'none' }}>
            <div style={{ width:48, height:48, border:'3px solid rgba(255,255,255,0.1)', borderTop:'3px solid var(--accent)', borderRadius:'50%', animation:'spin 0.9s linear infinite' }} />
            <div style={{ fontSize:14, color:'var(--text-secondary)' }}>
              {(nowPlaying?.url && !nowPlaying?.filePath)
                ? 'Connecting to live stream…'
                : 'Starting playback…'}
            </div>
            <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
          </div>
        )}
        {error && (
          <div style={{ position:'absolute', inset:0, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:14, background:'rgba(0,0,0,0.9)', padding:40 }}>
            <div style={{ fontSize:40 }}>⚠️</div>
            <div style={{ fontSize:16, fontWeight:600, color:'#ef4444' }}>Playback Failed</div>
            <div style={{ fontSize:13, color:'var(--text-muted)', textAlign:'center' }}>{error}</div>
            <div style={{ fontSize:12, color:'var(--text-secondary)', textAlign:'center', background:'var(--bg-card)', padding:'10px 16px', borderRadius:'var(--radius)', border:'1px solid var(--border)' }}>
              {forcedOut ? 'Direct play is set to Force. You can change that under Quality in the player.' : 'Orion is running. Retry once; if it fails again, check the Orion service log.'}
            </div>
            {forcedOut && <button className="btn btn-primary btn-sm" onClick={() => playAgain.current(picture.convertInstead(), 'convert')}>Play it converted</button>}
            <button className="btn btn-secondary btn-sm" onClick={() => {
              setError(null); setLoading(true); setStreamUrl('');
              setTimeout(() => {
                if (nowPlaying?.filePath && picture.now) playFrom(currentTime || 0, audioTrack, picture.now, picture.way);
                else if (!isDirectPlayable && nowPlaying?.filePath) loadHLS(nowPlaying.filePath, audioTrack);
                else setStreamUrl(buildStreamUrl(audioTrack));
              }, 100);
            }}>Retry</button>
          </div>
        )}
        {!playing && !loading && !error && (
          <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', pointerEvents:'none' }}>
            <div className="play-btn" style={{ width:68, height:68 }}><Play size={30} fill="white" color="white" /></div>
          </div>
        )}
      </div>
      <div style={{ opacity:showControls?1:0, transition:'opacity 0.3s', display:'flex', flexDirection:'column', gap:10, width:'100%', maxWidth:1100, padding:'0 8px', marginTop:14 }}>
        <div style={{ position:'relative' }}>
          <div className="player-seek" style={{ width:'100%', height:5, background:'rgba(255,255,255,0.15)', borderRadius:3, cursor:'pointer', position:'relative' }} onClick={seek}>
            <SeekPreview mediaId={nowPlaying?.filePath ? nowPlaying.id : null} duration={dur} API={API} fmtTime={fmtTime} />
            {/* Buffer / work-ahead bar — white, sits above track bg, below play progress */}
            <div style={{ position:'absolute', left:0, top:0, width:`${isNative ? buffered : (dur > 0 ? Math.min(100, (serverBuffered / dur) * 100) : buffered)}%`, height:'100%', background:'rgba(255,255,255,0.45)', borderRadius:3, zIndex:1 }} />
            {/* Play progress bar */}
            <div style={{ position:'absolute', left:0, top:0, width:`${progress}%`, height:'100%', background:'var(--accent)', borderRadius:3, transition:'width 0.1s', zIndex:2 }} />
            {dur>0 && allChapters.map((ch,i) => (
              <div key={i} title={ch.title} style={{ position:'absolute', top:-2, width:3, height:9, background:'rgba(255,255,255,0.7)', borderRadius:1, transform:'translateX(-50%)', left:`${(ch.start/dur)*100}%`, zIndex:5 }} onClick={e=>{e.stopPropagation();seekTo(ch.start);}} />
            ))}
            {dur>0 && introEnd>0 && <div title={`Intro ends at ${fmtTime(introEnd)}`} style={{ position:'absolute', top:-3, width:4, height:11, background:'#f59e0b', borderRadius:2, transform:'translateX(-50%)', left:`${(introEnd/dur)*100}%`, zIndex:6 }} />}
            {dur>0 && outroStart && <div title={`Outro at ${fmtTime(outroStart)}`} style={{ position:'absolute', top:-3, width:4, height:11, background:'#8b5cf6', borderRadius:2, transform:'translateX(-50%)', left:`${(outroStart/dur)*100}%`, zIndex:6 }} />}
          </div>
        </div>
        <div className="player-buttons" style={{ display:'flex', alignItems:'center', gap:12 }}>
          {/* Prev episode */}
          <button onClick={() => hasPrev ? playPrev() : seekTo(0)} title={hasPrev ? 'Previous episode' : 'Restart'}
            style={{ background:'none', border:'none', color: hasPrev?'white':'rgba(255,255,255,0.3)', cursor:'pointer', padding:4 }}>⏮</button>
          {/* Skip back 10s */}
          <button onClick={() => seekTo(Math.max(0, currentTime - 10))} title="Skip back 10s (←)"
            style={{ background:'none', border:'none', color:'rgba(255,255,255,0.8)', cursor:'pointer', padding:4, fontSize:18 }}>⏪</button>
          {/* Play/Pause */}
          <button onClick={togglePlay} style={{ background:'none', border:'none', color:'white', cursor:'pointer', padding:4 }}>{playing?<Pause size={22}/>:<Play size={22}/>}</button>
          {/* Skip forward 10s */}
          <button onClick={() => seekTo(Math.min(dur||999999, currentTime + 10))} title="Skip forward 10s (→)"
            style={{ background:'none', border:'none', color:'rgba(255,255,255,0.8)', cursor:'pointer', padding:4, fontSize:18 }}>⏩</button>
          {/* Next episode */}
          <button onClick={() => hasNext && playNext()} title="Next episode"
            style={{ background:'none', border:'none', color: hasNext?'white':'rgba(255,255,255,0.3)', cursor: hasNext?'pointer':'default', padding:4 }}>⏭</button>
          <button onClick={toggleMute} style={{ background:'none', border:'none', color:'white', cursor:'pointer', padding:4 }}>{muted?<VolumeX size={20}/>:<Volume2 size={20}/>}</button>
          <input type="range" min={0} max={1} step={0.05} value={muted?0:volume} onChange={handleVol} style={{ width:80, accentColor:'var(--accent)', cursor:'pointer' }} />
          <span style={{ fontSize:12, color:'rgba(255,255,255,0.5)', minWidth:100 }}>{fmtTime(currentTime)} / {fmtTime(dur)}</span>
          <div style={{ flex:1 }} />
          {/* Prev/Next chapter buttons — only shown when chapters exist */}
          {allChapters.length > 0 && (() => {
            const chIdx = allChapters.findLastIndex(ch => ch.start <= currentTime);
            const prevCh = chIdx > 0 ? allChapters[chIdx - 1] : null;
            const nextCh = allChapters[chIdx + 1] ?? null;
            return (
              <>
                <button onClick={() => prevCh && seekTo(prevCh.start)} disabled={!prevCh} title={prevCh ? `← ${prevCh.title}` : 'No previous chapter'}
                  style={{ background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.15)', color: prevCh?'white':'rgba(255,255,255,0.25)', cursor: prevCh?'pointer':'default', padding:'4px 8px', borderRadius:'var(--radius)', fontSize:12 }}>⏮ Ch</button>
                <button onClick={()=>{setShowSettings(true);setSettingsTab('chapters');}} style={{ background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.15)', color:'white', cursor:'pointer', padding:'4px 10px', borderRadius:'var(--radius)', fontSize:12, display:'flex', alignItems:'center', gap:5 }}>
                  <BookOpen size={12} /> {allChapters.length}
                </button>
                <button onClick={() => nextCh && seekTo(nextCh.start)} disabled={!nextCh} title={nextCh ? `→ ${nextCh.title}` : 'No next chapter'}
                  style={{ background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.15)', color: nextCh?'white':'rgba(255,255,255,0.25)', cursor: nextCh?'pointer':'default', padding:'4px 8px', borderRadius:'var(--radius)', fontSize:12 }}>Ch ⏭</button>
              </>
            );
          })()}
          {allChapters.length === 0 && (
            <button onClick={()=>{setShowSettings(true);setSettingsTab('chapters');}} style={{ background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.15)', color:'rgba(255,255,255,0.4)', cursor:'pointer', padding:'4px 10px', borderRadius:'var(--radius)', fontSize:12, display:'flex', alignItems:'center', gap:5 }}>
              <BookOpen size={12} /> Ch
            </button>
          )}
          {audioTracks.length>1 && (
            <button onClick={()=>{setShowSettings(true);setSettingsTab('audio');}} style={{ background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.15)', color:'white', cursor:'pointer', padding:'4px 10px', borderRadius:'var(--radius)', fontSize:12, display:'flex', alignItems:'center', gap:5 }}>
              🎵 {fmtLang(audioTracks[audioTrack]?.language)} <ChevronDown size={12}/>
            </button>
          )}
          <span style={{ fontSize:11, color:'rgba(255,255,255,0.4)', padding:'2px 8px', background:'rgba(255,255,255,0.08)', borderRadius:4 }}>{direct || picture.now?.id === 'original' ? 'Original' : picture.now?.label || 'Live'}</span>
          {nowPlaying?.filePath && nowPlaying.id && !nowPlaying.isExtra && <WatchTogetherButton item={nowPlaying} position={position} playing={playing} onTrailersFirst={onTrailersFirst} />}
          <button onClick={handleFS} style={{ background:'none', border:'none', color:'white', cursor:'pointer', padding:4 }}><Maximize2 size={18}/></button>
        </div>
      </div>
    </div>
  );
}
