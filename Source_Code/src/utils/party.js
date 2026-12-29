import sendJson, { ask, sendLast, server } from './sendJson';
import { playerOrigin } from './site';

const TRY_AGAIN = 3000;
const LINK = /[?&]together=(\d{6})/;

/** The party this page is in, if any. The player, the faces and the pages all listen to this one. */
class Party {
  constructor() { this.listeners = new Set(); this.onCall = null; this.clear(); }

  clear(ended = '') { this.now = null; this.member = ''; this.heard = 0; this.ended = ended; }

  subscribe = listener => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  snapshot = () => this.now;
  changed() { this.listeners.forEach(listener => listener()); }

  /** Where everybody should be now, in seconds. */
  target() { return this.now ? this.now.position + (this.now.playing ? (performance.now() - this.heard) / 1000 : 0) : 0; }

  /** The number in the address this page was opened with. */
  static invited() { return window.location.search.match(LINK)?.[1] || ''; }
  static forgetInvitation() { window.history.replaceState(null, '', window.location.pathname + window.location.hash); }

  look(code) { return sendJson(`/party/${code}`, 'GET'); }
  people() { return sendJson('/party/people', 'GET').then(({ people }) => people); }
  invitations() { return sendJson('/party/invitations', 'GET').then(({ invitations }) => invitations); }
  refuse(code) { return sendJson(`/party/${code}/no`).catch(() => {}); }
  async start(item, position, playing) { this.enter(await sendJson('/party/create', 'POST', { mediaId: item.id, position, playing }), item); }
  /** cameraOnly: the film plays somewhere else, on a TV for example, and this device only shows the face in front of it. */
  async join(code, cameraOnly = false) { this.enter(await sendJson(`/party/${code}/join`), null, cameraOnly); }

  enter({ member, ...state }, item, cameraOnly = false) {
    this.clear(); this.member = member;
    this.take({ ...state, item: state.item || item, cameraOnly });
    this.listen(member);
  }

  take(state) {
    if (this.now && state.version < this.now.version) return;
    this.heard = performance.now();
    this.now = { ...this.now, ...state, item: state.item || this.now?.item };
    this.changed();
  }

  async listen(member) {
    while (this.member === member) {
      const { code, version, mediaId } = this.now;
      try {
        const { calls = [], ...state } = await sendJson(`/party/${code}/state?member=${member}&after=${version}&has=${encodeURIComponent(mediaId)}`, 'GET');
        if (this.member !== member) return;
        if (state.ended) return this.over(state.ended);
        this.take(state);
        calls.forEach(call => this.onCall?.(call));
      } catch (error) {
        if (this.member !== member) return;
        if (error.code) return this.over(error.message);                    // Orion answered: this party is over for us
        await new Promise(done => setTimeout(done, TRY_AGAIN));
      }
    }
  }

  over(words) { this.clear(words); this.changed(); }

  send(what, body, method = 'POST') { return this.now ? sendJson(`/party/${this.now.code}/${what}`, method, { member: this.member, ...body }) : Promise.resolve(null); }
  /** Play, pause, a jump or another title, from whoever has the remote. */
  tell(change) { return this.send('state', change).then(state => { if (state) this.take(state); }).catch(() => {}); }
  about(me) { return this.send('me', me).catch(() => {}); }

  leave() {
    if (!this.now) return;
    sendLast(`/party/${this.now.code}/leave`, { member: this.member });
    this.over('');
  }

  /** The newest still of somebody whose camera can't be reached directly, or null. */
  async still(tag) {
    if (!this.now) return null;
    const answer = await ask(`/party/${this.now.code}/still/${tag}?member=${this.member}`);
    return answer.ok ? answer.blob() : null;
  }

  get link() { return this.now?.link || `${server.address === window.location.origin ? playerOrigin() : server.address}/?together=${this.now?.code}`; }
}

export { Party };
const party = new Party();
window.addEventListener('pagehide', () => party.leave());
export default party;
