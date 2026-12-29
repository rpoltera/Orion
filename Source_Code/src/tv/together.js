/**
 * Watch together for the TV apps, which are plain pages without React: the browser's own party, its cameras and its way of
 * keeping step, with faces made of plain elements. Built into together.js of the TV apps; see build_tv.sh.
 */
import party from '../utils/party';
import PartyCameras from '../utils/partyCameras';
import keepInStep from '../utils/partyStep';
import { server } from '../utils/sendJson';

const STILL_EVERY = 400;

/** One face: moving pictures, else small stills through Orion, else a letter. */
class Face {
  constructor({ tag, name, you }) {
    this.tag = tag; this.stream = null; this.way = '';
    this.box = document.createElement('figure');
    this.caption = document.createElement('figcaption'); this.caption.textContent = you ? 'You' : name;
    this.letter = document.createElement('span'); this.letter.textContent = name.slice(0, 1).toUpperCase();
    this.box.appendChild(this.letter); this.box.appendChild(this.caption);
  }

  show(way, stream) {
    if (this.way === way && this.stream === stream) return;
    this.clear(); this.way = way; this.stream = stream;
    if (way === 'letter') return this.put(this.letter);
    if (way === 'stills') { this.put(document.createElement('img')); return this.nextStill(); }
    const video = document.createElement('video');
    Object.assign(video, { muted: true, autoplay: true, playsInline: true, srcObject: stream });
    this.put(video); video.play().catch(() => {});
  }

  put(picture) { this.box.replaceChild(picture, this.box.firstChild); }

  async nextStill() {
    const image = this.box.firstChild;
    try {
      const still = await party.still(this.tag);
      if (still && this.box.firstChild === image) { const old = image.src; image.src = URL.createObjectURL(still); if (old) URL.revokeObjectURL(old); }
    } catch { /* the next one comes in a moment */ }
    if (this.box.firstChild === image) this.timer = setTimeout(() => this.nextStill(), STILL_EVERY);
  }

  clear() { clearTimeout(this.timer); if (this.way === 'stills' && this.box.firstChild.src) URL.revokeObjectURL(this.box.firstChild.src); }
}

/** Everybody in the party, in a corner of the picture. Closing it also turns this TV's camera off, if it has one. */
class Faces {
  constructor(parent) {
    this.faces = new Map(); this.box = document.createElement('div'); this.box.className = 'party-faces'; parent.appendChild(this.box);
    this.cameras = new PartyCameras(() => this.draw());
    this.unsubscribe = party.subscribe(() => { this.cameras.meet(); this.draw(); });
    this.cameras.start(true); this.draw();
  }

  draw() {
    const people = party.now?.people || [];
    for (const [tag, face] of this.faces) if (!people.some(person => person.tag === tag)) { face.clear(); face.box.remove(); this.faces.delete(tag); }
    for (const person of people) {
      const { tag, you, camera } = person;
      if (!this.faces.has(tag)) { const face = new Face(person); this.faces.set(tag, face); this.box.appendChild(face.box); }
      const peer = this.cameras.peers.get(tag), direct = window.RTCPeerConnection && !peer?.failed;
      const stream = you ? this.cameras.own : camera && direct ? peer?.stream : null;
      this.faces.get(tag).show(stream ? 'video' : camera && !you && !direct ? 'stills' : 'letter', stream || null);
    }
  }

  close() { this.unsubscribe(); this.cameras.stop(); this.faces.forEach(face => face.clear()); this.box.remove(); }
}

window.orionTogether = {
  party,
  /** Which Orion, and as whom. */
  connect(address, headers) { Object.assign(server, { address, headers }); },
  keepInStep,
  faces: parent => new Faces(parent),
};
