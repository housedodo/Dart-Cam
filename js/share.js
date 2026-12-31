// Live scoreboard on a second device. The two browsers talk directly (WebRTC);
// a public PeerJS server is only used to let them find each other.

const PREFIX = 'dartcam-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const BEAT = 3000;    // host repeats the state this often
const SILENCE = 10000; // viewer reconnects after this long without it

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ALPHABET[b % ALPHABET.length]).join('');
export const cleanCode = (text) => String(text).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

let library = null;
function loadPeer() {
  library ||= new Promise((resolve, reject) => {
    const script = Object.assign(document.createElement('script'), { src: new URL('../vendor/peerjs.min.js', import.meta.url).href });
    script.onload = () => resolve(window.Peer);
    script.onerror = () => { library = null; script.remove(); reject(new Error('Could not load the connection library.')); };
    document.head.append(script);
  });
  return library;
}
// window.DARTCAM_PEER lets the tests (or a self-hosted server) replace the public one.
const options = () => window.DARTCAM_PEER || {};

export class Host {
  constructor(code, getState, onStatus) {
    Object.assign(this, { code, getState, onStatus, links: new Set(), peer: null, active: false });
  }

  async start() {
    this.active = true;
    this.onStatus('Connecting…');
    try {
      const Peer = await loadPeer();
      if (!this.active || this.peer) return;
      const peer = (this.peer = new Peer(PREFIX + this.code, options()));
      peer.on('open', () => this.report());
      peer.on('connection', (link) => {
        link.on('open', () => { this.links.add(link); link.send(this.getState()); this.report(); });
        link.on('close', () => { this.links.delete(link); this.report(); });
        // Viewers are read-only: anything they send is ignored.
      });
      peer.on('error', (e) => { if (e.type !== 'peer-unavailable') this.retry(`No connection (${e.type}). Retrying…`); });
      peer.on('disconnected', () => this.retry('Connection lost. Retrying…'));
      this.timer ||= setInterval(() => this.send(), BEAT);
    } catch (e) {
      this.retry(e.message);
    }
  }

  retry(message) {
    if (!this.active) return;
    this.onStatus(message);
    clearTimeout(this.again);
    this.again = setTimeout(() => {
      // Keep existing viewers if only the meeting server dropped.
      if (this.peer && !this.peer.destroyed && this.peer.disconnected) this.peer.reconnect();
      else if (!this.peer || this.peer.destroyed) { this.peer = null; this.start(); }
    }, 4000);
  }

  report() {
    const n = this.links.size;
    this.onStatus(n ? `${n} screen${n > 1 ? 's' : ''} connected.` : 'Waiting for the second device…');
  }

  send() {
    for (const link of this.links) {
      const state = link.peerConnection?.connectionState;
      if (state === 'failed' || state === 'closed') { this.links.delete(link); link.close(); this.report(); }
      else if (link.open) link.send(this.getState());
    }
  }

  stop() {
    this.active = false;
    clearTimeout(this.again);
    clearInterval(this.timer);
    this.timer = null;
    this.peer?.destroy();
    this.peer = null;
    this.links.clear();
  }
}

export async function watch(code, onState, onStatus) {
  const Peer = await loadPeer();
  let peer = null;
  let heard = 0;
  const connect = () => {
    peer?.destroy();
    heard = Date.now();
    const mine = (peer = new Peer(options()));
    mine.on('open', () => {
      const link = mine.connect(PREFIX + code, { reliable: true });
      link.on('data', (state) => { if (mine !== peer) return; heard = Date.now(); onStatus(''); onState(state); });
      link.on('close', () => { if (mine === peer) { heard = 0; onStatus('Disconnected. Reconnecting…'); } });
    });
    mine.on('error', (e) => {
      if (mine !== peer) return;
      onStatus(e.type === 'peer-unavailable' ? `Waiting for the scoring phone (code ${code})…` : `No connection (${e.type}). Retrying…`);
      heard = Date.now() - SILENCE + 4000;
    });
  };
  onStatus('Connecting…');
  connect();
  setInterval(() => {
    if (Date.now() - heard < SILENCE) return;
    onStatus('Reconnecting…');
    connect();
  }, 1000);
}
