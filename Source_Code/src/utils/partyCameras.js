import party from './party';

/** Only to learn this home's own address from outside; no picture goes there. */
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const PICTURE = { video: { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 24 }, facingMode: 'user' }, audio: false };
const CONNECT_WITHIN = 9000;
const STILLS_EVERY = 350, STILL_WIDTH = 240;

/** One other person: the pictures go straight between the two. */
class Peer {
  constructor(tag, cameras) {
    Object.assign(this, { tag, cameras, stream: null, failed: false, waiting: [], link: new RTCPeerConnection(ICE) });
    this.link.onicecandidate = ({ candidate }) => candidate && this.call({ candidate });
    this.link.ontrack = ({ track }) => { this.stream = new MediaStream([track]); cameras.changed(); };
    this.link.onconnectionstatechange = () => { if (this.link.connectionState === 'connected') this.worked(); if (this.link.connectionState === 'failed') this.gaveUp(); };
    this.timer = setTimeout(() => this.gaveUp(), CONNECT_WITHIN);
  }

  call(data) { party.send('call', { to: this.tag, data }).catch(() => {}); }
  worked() { clearTimeout(this.timer); this.failed = false; this.cameras.changed(); }
  gaveUp() { if (this.link.connectionState === 'connected') return; this.failed = true; this.cameras.changed(); }

  async invite() {
    this.sender = this.link.addTransceiver('video', { direction: 'sendrecv' }).sender;
    await this.show(this.cameras.track);
    await this.link.setLocalDescription();
    this.call({ description: this.link.localDescription });
  }

  async hear({ description, candidate }) {
    if (candidate) { if (this.link.remoteDescription) await this.link.addIceCandidate(candidate); else this.waiting.push(candidate); return; }
    await this.link.setRemoteDescription(description);
    if (description.type === 'offer') {
      const [transceiver] = this.link.getTransceivers();
      transceiver.direction = 'sendrecv'; this.sender = transceiver.sender;
      await this.show(this.cameras.track);
      await this.link.setLocalDescription();
      this.call({ description: this.link.localDescription });
    }
    for (const waiting of this.waiting.splice(0)) await this.link.addIceCandidate(waiting);
  }

  show(track) { return this.sender?.replaceTrack(track || null); }
  close() { clearTimeout(this.timer); this.link.close(); }
}

/** The faces of a party: this device's own camera, if there is one, and a connection to everybody else who shows theirs. */
export default class PartyCameras {
  constructor(changed) { this.changed = changed; this.peers = new Map(); this.own = null; this.open = false; this.told = ''; }

  get track() { return this.own?.getVideoTracks()[0] || null; }
  static get possible() { return Boolean(navigator.mediaDevices?.getUserMedia); }

  async start(withCamera) {
    this.open = true;
    party.onCall = ({ from, data }) => this.hear(from, data);
    this.tell();
    this.meet();
    this.timer = setInterval(() => this.sendStill(), STILLS_EVERY);
    if (withCamera) await this.turnOn();
  }

  async turnOn() {
    if (this.own || !PartyCameras.possible) return;
    try {
      const own = await navigator.mediaDevices.getUserMedia(PICTURE);
      if (!this.open) { own.getTracks().forEach(track => track.stop()); return; }
      this.own = own;
      this.track.onended = () => this.turnOff();
      await this.show();
    } catch { /* no camera, or not allowed: the others are still shown */ }
  }

  turnOff() { this.own?.getTracks().forEach(track => track.stop()); this.own = null; return this.show(); }
  async show() { await Promise.all([...this.peers.values()].map(peer => peer.show(this.track))); this.tell(); this.changed(); }

  /** Says once what is true now. */
  tell() {
    const me = { camera: Boolean(this.own), faces: this.open, stills: this.open && (!window.RTCPeerConnection || [...this.peers.values()].some(({ failed }) => failed)) };
    if (this.told === JSON.stringify(me)) return;
    this.told = JSON.stringify(me);
    party.about(me);
  }

  /** Connects to whoever came, and lets go of whoever left. The one with the lower number calls. */
  meet() {
    const people = party.now?.people || [], me = people.find(({ you }) => you);
    if (!this.open || !me) return;
    const others = people.filter(({ you, faces }) => !you && faces);
    for (const [tag, peer] of this.peers) if (!others.some(other => other.tag === tag)) { peer.close(); this.peers.delete(tag); }
    if (!window.RTCPeerConnection) return;
    for (const { tag } of others) if (!this.peers.has(tag) && me.tag < tag) this.peer(tag).invite().catch(() => {});
    this.tell();
  }

  peer(tag) { if (!this.peers.has(tag)) this.peers.set(tag, new Peer(tag, this)); return this.peers.get(tag); }

  hear(from, data) {
    if (!this.open || !window.RTCPeerConnection) return;
    if (data?.description?.type === 'offer') { this.peers.get(from)?.close(); this.peers.delete(from); }       // they started over
    this.peer(from).hear(data).catch(() => {});
  }

  /** For players that can't be reached directly, and TVs that only show pictures. */
  async sendStill() {
    if (!this.own || this.sending || !party.now?.people.some(({ you, stills }) => !you && stills)) return;
    this.sending = true;
    try {
      this.video ||= Object.assign(document.createElement('video'), { muted: true, playsInline: true });
      if (this.video.srcObject !== this.own) { this.video.srcObject = this.own; await this.video.play(); }
      const { videoWidth, videoHeight } = this.video;
      if (!videoWidth) return;
      this.canvas ||= document.createElement('canvas');
      Object.assign(this.canvas, { width: STILL_WIDTH, height: Math.round(STILL_WIDTH * videoHeight / videoWidth) });
      this.canvas.getContext('2d').drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
      await party.send('still', { picture: this.canvas.toDataURL('image/jpeg', 0.6).split(',')[1] });
    } catch { /* the next one comes in a moment */ } finally { this.sending = false; }
  }

  /** Closing the faces turns the camera off too. */
  stop() {
    this.open = false; clearInterval(this.timer); party.onCall = null;
    this.own?.getTracks().forEach(track => track.stop()); this.own = null;
    this.peers.forEach(peer => peer.close()); this.peers.clear();
    this.tell();
  }
}
