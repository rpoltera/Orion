'use strict';
/**
 * The ways Orion gets subtitles for a title that has none, with the owner's own accounts and servers.
 *
 * A finder has isSetUp(account), can({ spoken, wanted }) and find(title, wanted, account), which answers SRT text or null.
 * A title is { filePath, seconds, spoken, movie: { tmdbId, title, year } } or { …, episode: { tmdbId, title, season, number } }.
 */
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { stamp, shift } = require('./subtitle-files');

const ONLINE = 'https://api.opensubtitles.com/api/v1';
const CALLED = 'Orion Media Server v2';
const WAIT = 20 * 1000;
const PIECE = 10 * 60;                  // seconds of sound sent at a time
const HASHED = 64 * 1024;

/** How OpenSubtitles recognizes one very file: its size and both its ends. */
async function movieHash(filePath) {
  const file = await fsp.open(filePath);
  try {
    const { size } = await file.stat();
    if (size < 2 * HASHED) return '';
    let sum = BigInt(size);
    for (const at of [0, size - HASHED]) {
      const { buffer } = await file.read(Buffer.alloc(HASHED), 0, HASHED, at);
      for (let i = 0; i < HASHED; i += 8) sum += buffer.readBigUInt64LE(i);
    }
    return BigInt.asUintN(64, sum).toString(16).padStart(16, '0');
  } finally { await file.close(); }
}

/** Made by people, from opensubtitles.com. The owner's own key; a name and password allow more a day. */
class OnlineSubtitles {
  constructor({ get = fetch, address = ONLINE, hash = movieHash } = {}) { Object.assign(this, { get, address, hash, signedIn: null }); }

  isSetUp({ onlineKey }) { return Boolean(onlineKey); }

  can() { return true; }

  async ask(page, account, { method = 'GET', body, token } = {}) {
    const answer = await this.get(`${this.address}/${page}`, { method, redirect: 'follow', signal: AbortSignal.timeout(WAIT), body: body && JSON.stringify(body),
      headers: { 'Api-Key': account.onlineKey, 'User-Agent': CALLED, Accept: 'application/json', 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
    if (answer.ok) return answer.json();
    if (answer.status === 401 || answer.status === 403) throw new Error('OpenSubtitles did not accept the key or the password.');
    throw new Error(answer.status === 406 ? "Today's downloads from OpenSubtitles are used up." : `OpenSubtitles answered with error ${answer.status}.`);
  }

  async token(account) {
    if (!account.onlineName || !account.onlinePassword) return '';
    const who = `${account.onlineKey} ${account.onlineName} ${account.onlinePassword}`;
    if (this.signedIn?.who !== who || Date.now() - this.signedIn.at > 12 * 3600 * 1000) {
      const { token } = await this.ask('login', account, { method: 'POST', body: { username: account.onlineName, password: account.onlinePassword } });
      this.signedIn = { who, token, at: Date.now() };
    }
    return this.signedIn.token;
  }

  async find({ filePath, movie, episode }, wanted, account) {
    const hash = await this.hash(filePath);
    const about = movie ? (movie.tmdbId ? { tmdb_id: movie.tmdbId, type: 'movie' } : { query: movie.title, year: movie.year, type: 'movie' })
      : { ...(episode.tmdbId ? { parent_tmdb_id: episode.tmdbId } : { query: episode.title }), season_number: episode.season, episode_number: episode.number, type: 'episode' };
    const query = new URLSearchParams(Object.entries({ ...about, languages: wanted, moviehash: hash, foreign_parts_only: 'exclude', order_by: 'download_count' }).filter(([, value]) => value).map(([key, value]) => [key, String(value).toLowerCase()]).sort());
    const { data = [] } = await this.ask(`subtitles?${query}`, account);
    const worth = ({ moviehash_match: same, ai_translated: byAi, machine_translated: byMachine, hearing_impaired: sounds, download_count: count = 0 }) => (same ? 1e9 : 0) - (byAi || byMachine ? 5e8 : 0) - (sounds ? 1e8 : 0) + count;
    const [best] = data.map(({ attributes }) => attributes).filter(entry => entry?.files?.length === 1).sort((a, b) => worth(b) - worth(a));
    if (!best) return null;
    const { link } = await this.ask('download', account, { method: 'POST', body: { file_id: best.files[0].file_id, sub_format: 'srt' }, token: await this.token(account) });
    const file = await this.get(link, { signal: AbortSignal.timeout(WAIT) });
    if (!file.ok) throw new Error(`The subtitles did not download (${file.status}).`);
    return file.text();
  }

  /** Throws when the key is wrong. */
  async test(account) { await this.ask('infos/formats', account); await this.token(account); }
}

/** Written down from the sound, by a speech server that understands OpenAI's questions. */
class HeardSubtitles {
  constructor({ get = fetch, ffmpeg = 'ffmpeg' } = {}) { Object.assign(this, { get, ffmpeg }); }

  isSetUp({ speechUrl }) { return Boolean(speechUrl); }

  /** What is spoken can be written down, or put into English. */
  can({ spoken, wanted }) { return !spoken || spoken === wanted || wanted === 'en'; }

  async listen(sound, { spoken, wanted }, account) {
    const task = spoken && spoken !== wanted ? 'translations' : 'transcriptions', form = new FormData();
    form.append('file', new Blob([sound], { type: 'audio/mpeg' }), 'sound.mp3');
    form.append('model', account.speechModel || 'whisper-1');
    form.append('response_format', 'verbose_json');
    if (task === 'transcriptions') form.append('language', wanted);
    const answer = await this.get(`${account.speechUrl.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/audio/${task}`, { method: 'POST', body: form, signal: AbortSignal.timeout(PIECE * 1000), headers: account.speechKey ? { Authorization: `Bearer ${account.speechKey}` } : {} });
    if (!answer.ok) throw new Error(`The speech server answered with error ${answer.status}.`);
    const { segments } = await answer.json();
    if (!Array.isArray(segments) || segments.some(({ start, end }) => !Number.isFinite(start) || !Number.isFinite(end))) throw new Error('The speech server does not say when the words are spoken.');
    return segments;
  }

  run(args) { return new Promise((resolve, reject) => execFile('nice', ['-n', '15', this.ffmpeg, '-v', 'error', '-y', ...args], { timeout: 10 * 60 * 1000 }, error => (error ? reject(error) : resolve()))); }

  async find({ filePath, seconds, spoken, sound = 0 }, wanted, account) {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'orion-sound-')), cues = [];
    try {
      for (let at = 0; at < seconds; at += PIECE) {
        const piece = path.join(dir, 'piece.mp3');
        await this.run(['-ss', String(at), '-t', String(PIECE), '-i', filePath, '-map', `0:a:${sound}`, '-ac', '1', '-ar', '16000', '-b:a', '48k', piece]);
        for (const { start, end, text } of await this.listen(await fsp.readFile(piece), { spoken, wanted }, account)) {
          if (String(text || '').trim()) cues.push(`${stamp(at + start)} --> ${stamp(at + end)}\n${text.trim()}`);
        }
      }
    } finally { await fsp.rm(dir, { recursive: true, force: true }); }
    return cues.length ? cues.join('\n\n') : null;
  }

  async test(account) {
    const quiet = path.join(await fsp.mkdtemp(path.join(os.tmpdir(), 'orion-sound-')), 'test.mp3');
    try { await this.run(['-f', 'lavfi', '-i', 'anoisesrc=d=2:a=0.02', '-ac', '1', '-ar', '16000', quiet]); await this.listen(await fsp.readFile(quiet), { spoken: 'en', wanted: 'en' }, account); }
    finally { await fsp.rm(path.dirname(quiet), { recursive: true, force: true }); }
  }
}

/** Whether a text is subtitles, and as they are kept. */
const asSrt = text => shift(String(text || '').replace(/^\uFEFF/, ''));

module.exports = { OnlineSubtitles, HeardSubtitles, asSrt, movieHash };
