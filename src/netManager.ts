import Peer from 'peerjs';
import type { DataConnection } from 'peerjs';

const ROOM_PREFIX = 'kfolks-v1-';

/** Well-known auto-match room names; quick-match hosts claim the first free one, guests scan them. */
const QUICK_CODES = ['FLOW', 'MOON', 'KITE', 'BAKE', 'SLED', 'KIDS', 'HARP', 'DUSK'];

interface Envelope {
  __u: string;
  d: unknown;
}

const isInternal = (t: string) => t === 'probe' || t === 'probe-ack' || t === 'hi' || t === 'hb' || t === 'bye';

function randomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Kid-friendly P2P multiplayer with dual transports:
 *  1. BroadcastChannel — instant rooms between tabs/windows of the SAME browser (no internet!)
 *  2. WebRTC via PeerJS public broker — cross-device play over the internet
 * Guests probe BroadcastChannel first (~1s), then fall back to PeerJS. Host keeps both open.
 * Every message is stamped and de-duplicated so a message never applies twice.
 */
class NetManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private bc: BroadcastChannel | null = null;
  private roomCode: string = '';
  private role: 'host' | 'guest' | null = null;
  private transport: 'bc' | 'peerjs' | null = null;
  private bcPeerJoined = false;

  private msgHandler: ((msg: unknown) => void) | null = null;
  private closeHandler: (() => void) | null = null;
  private joinHandler: (() => void) | null = null;

  private seen = new Set<string>();
  private queue: unknown[] = [];
  private hbTimer: number | null = null;
  private wdTimer: number | null = null;
  private lastRx = 0;
  private lobby: BroadcastChannel | null = null;
  private lobbyTimer: number | null = null;

  get connected(): boolean {
    return this.transport === 'bc' ? (this.bcPeerJoined || this.role === 'guest') : !!this.conn && this.conn.open;
  }

  get code(): string {
    return this.roomCode;
  }

  host(): Promise<string> {
    this.disposeTransport();
    this.role = 'host';
    this.roomCode = randomCode();
    this.openBroadcast();
    this.openPeerSocket();
    return Promise.resolve(this.roomCode);
  }

  /**
   * Auto matchmaking:
   *  - same browser: join any announced open room on the lobby channel
   *  - otherwise: scan the well-known quick rooms (FLOW, MOON, …) over the internet
   *  - if everything is busy/empty: create and claim a fresh quick room as host
   * Resolves with the room code and which role this player got.
   */
  quickMatch(): Promise<{ code: string; role: 'host' | 'guest' }> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (r: { code: string; role: 'host' | 'guest' } | null, err?: Error) => {
        if (settled) return;
        settled = true;
        try { lobby.close(); } catch { /* ignore */ }
        if (err) reject(err);
        else if (r) resolve(r);
        else reject(new Error('😵 Quick match did not work. Try again!'));
      };

      // 1) Peek at the lobby for a same-browser open room
      const lobby = new BroadcastChannel('kfolks-lobby');
      lobby.onmessage = (ev) => {
        const m = ev.data as { t: string; code: string };
        if (m?.t === 'open' && m.code && !settled) {
          settled = true;
          this.disposeTransport();
          this.join(m.code).then(
            () => finish({ code: m.code, role: 'guest' }),
            (err) => finish(null, err as Error)
          );
        }
      };

      // 2) No same-browser room shortly after → scan claimed rooms on the internet
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.scanQuickRooms()
          .then(code => { finish({ code, role: 'guest' }); })
          .catch(() => {
            // 3) Nothing to join → become the host of a quick room
            this.claimQuickRoom().then(claimed => {
              this.disposeTransport();
              this.role = 'host';
              this.roomCode = claimed ?? randomCode();
              if (claimed) {
                this.transport = 'peerjs'; // the well-known PeerJS room we just claimed
              }
              this.openBroadcast();
              this.openPeerSocket();
              finish({ code: this.roomCode, role: 'host' });
            }).catch(err => finish(null, err as Error));
          });
      }, 1100);
    });
  }

  /** Guests: blast connections to all quick codes; first that opens wins. */
  private scanQuickRooms(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.role = 'guest';
      const peer = new Peer({ debug: 0 });
      let done = false;
      const pending = new Set(QUICK_CODES);

      const fail = () => {
        if (done) return;
        done = true;
        try { peer.destroy(); } catch { /* ignore */ }
        if (this.peer === peer) this.peer = null;
        reject(new Error('🔎 No open game found — you get to HOST! Press Host or Quick Match again.'));
      };

      peer.on('open', () => {
        QUICK_CODES.forEach(code => {
          const c = peer.connect(ROOM_PREFIX + code, { reliable: true });
          c.on('open', () => {
            if (done) { if (c.open) c.close(); return; }
            done = true;
            // Close the losing probe connections
            QUICK_CODES.forEach(loser => {
              if (loser === code) return;
              const others = (peer.connections as Record<string, DataConnection[]>)[ROOM_PREFIX + loser];
              others?.forEach(o => { try { o.close(); } catch { /* ignore */ } });
            });
            this.peer = peer;
            this.conn = c;
            this.roomCode = code;
            this.transport = 'peerjs';
            c.on('data', d => this.dispatch(d));
            c.on('close', () => this.netClosed());
            c.on('error', () => this.netClosed());
            resolve(code);
          });
          c.on('error', () => {
            pending.delete(code);
            if (!done && pending.size === 0) fail();
          });
        });
      });
      peer.on('error', (err) => {
        if (done) return;
        const hit = String(err.message || '').match(/kfolks-v1-(\w+)/);
        if ((err as { type?: string }).type === 'peer-unavailable' && hit) {
          pending.delete(hit[1]);
          if (pending.size === 0) fail();
        }
      });
      window.setTimeout(() => { if (!done) fail(); }, 9000);
    });
  }

  /** Hosts: try to register a well-known room name; first free one wins. */
  private claimQuickRoom(): Promise<string | null> {
    return new Promise(resolve => {
      const codes = QUICK_CODES.slice();
      let i = 0;
      const next = () => {
        if (i >= codes.length) { resolve(null); return; }
        const code = codes[i];
        i++;
        const p = new Peer(ROOM_PREFIX + code, { debug: 0 });
        const bail = () => {
          try { p.destroy(); } catch { /* ignore */ }
          next();
        };
        const to = window.setTimeout(bail, 900);
        p.on('open', () => {
          clearTimeout(to);
          this.peer = p;
          p.on('connection', conn => this.attachHostConn(conn));
          resolve(code);
        });
        p.on('error', () => { clearTimeout(to); bail(); });
      };
      next();
    });
  }

  join(code: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.disposeTransport();
      this.role = 'guest';
      this.roomCode = (code || '').trim().toUpperCase();
      this.transport = 'bc';

      let settled = false;
      const bc = new BroadcastChannel('kfolks-bc-' + this.roomCode);
      this.bc = bc;
      bc.onmessage = (ev) => this.onBcMessage(ev.data);

      // Probe a few times; then give up on same-browser and go via the internet
      [0, 250, 500, 750].forEach(delay => window.setTimeout(() => {
        if (!settled) this.rawSend({ t: 'probe' });
      }, delay));

      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try { bc.close(); } catch { /* ignore */ }
        this.bc = null;
        this.transport = null;
        this.stopTimers();
        this.joinPeerjs().then(resolve, reject);
      }, 900);

      bc.onmessage = (ev) => {
        const ack = ev.data as { t: string };
        if (ack?.t === 'probe-ack' && !settled) {
          settled = true;
          this.lastRx = Date.now();
          this.startTimers();
          this.rawSend({ t: 'hi' });
          resolve();
        } else {
          this.onBcMessage(ev.data);
        }
      };
      window.addEventListener('pagehide', this.pageHideHandler);
    });
  }

  // ---------- Incoming ----------

  private onBcMessage(raw: unknown) {
    const env = raw as { t?: string; s?: string; __u?: string; d?: unknown };
    if (!env) return;
    if (env.s && env.s !== this.roomCode) return; // another private tab-channel; ignore

    // Game messages arrive wrapped ({__u, d}) on both transports
    if (env.__u && env.d !== undefined) {
      if (this.seen.has(env.__u)) return;
      this.seen.add(env.__u);
      if (this.seen.size > 400) this.seen.clear();
      const d = env.d as { t?: string };
      if (d?.t && isInternal(d.t)) return;
      this.lastRx = Date.now();
      this.deliver(env.d);
      return;
    }
    if (!env.t) return;

    // Internal broadcast (no envelope)
    this.lastRx = Date.now();
    if (this.role === 'host') {
      if (env.t === 'probe') { this.rawSend({ t: 'probe-ack' }); return; }
      if (env.t === 'hi') {
        if (!this.bcPeerJoined) {
          this.bcPeerJoined = true;
          this.transport = 'bc';
          this.lastRx = Date.now();
          this.joinHandler?.();
        }
        return;
      }
    }
    if (env.t === 'bye') { this.netClosed(); return; }
    if (isInternal(env.t)) return;
    this.deliver(raw);
  }

  private dispatch(data: unknown) {
    const env = data as { __u?: string; d?: unknown; t?: string };
    if (!env) return;
    if (env.__u && env.d !== undefined) {
      if (this.seen.has(env.__u)) return;
      this.seen.add(env.__u);
      if (this.seen.size > 400) this.seen.clear();
      const d = env.d as { t?: string };
      if (d?.t && isInternal(d.t)) return;
      this.deliver(env.d);
      return;
    }
    if (env.t && !isInternal(env.t)) {
      this.deliver(data);
    }
  }

  // ---------- Outgoing ----------

  private stamp(): string {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  /** Internal control messages go un-wrapped on BC only. */
  private rawSend(payload: Record<string, unknown>) {
    // A host that is still waiting for a partner keeps sending BC control
    // messages even though it has not committed to the BC transport yet.
    const canBc = this.bc && (this.transport === 'bc' || (this.role === 'host' && !this.conn));
    if (canBc) {
      try { this.bc!.postMessage({ ...payload, s: this.roomCode }); } catch { /* ignore */ }
    }
  }

  send(msg: unknown): boolean {
    const body = msg as { t?: string };
    if (!body || !body.t || isInternal(body.t)) return false;
    if (this.transport === 'bc' && this.bc) {
      try {
        this.bc.postMessage({ s: this.roomCode, __u: this.stamp(), d: body });
        return true;
      } catch { return false; }
    }
    if (this.conn && this.conn.open) {
      this.conn.send({ __u: this.stamp(), d: body } satisfies Envelope);
      return true;
    }
    return false;
  }

  // ---------- Transport setup ----------

  private openBroadcast() {
    const bc = new BroadcastChannel('kfolks-bc-' + this.roomCode);
    this.bc = bc;
    bc.onmessage = (ev) => this.onBcMessage(ev.data);
    this.lastRx = Date.now();
    this.startTimers();
    window.addEventListener('pagehide', this.pageHideHandler);
    this.startLobby();
  }

  /** Same-browser discovery: host shouts on the lobby channel until a friend joins. */
  private startLobby() {
    if (this.lobbyTimer !== null || this.role !== 'host') return;
    if (!this.lobby) {
      this.lobby = new BroadcastChannel('kfolks-lobby');
    }
    this.lobbyTimer = window.setInterval(() => {
      if (this.bcPeerJoined || this.transport === 'peerjs' && this.conn) {
        if (this.lobbyTimer !== null) clearInterval(this.lobbyTimer);
        this.lobbyTimer = null;
        return;
      }
      try { this.lobby?.postMessage({ t: 'open', code: this.roomCode }); } catch { /* ignore */ }
    }, 500);
  }

  private attachHostConn(conn: DataConnection) {
    if (this.transport === 'bc' && this.bcPeerJoined) { conn.close(); return; }
    if (this.transport === 'peerjs' && this.conn) { conn.close(); return; }
    this.conn = conn;
    this.transport = 'peerjs';
    conn.on('data', d => this.dispatch(d));
    conn.on('close', () => this.netClosed());
    conn.on('error', () => this.netClosed());
    this.stopTimers();
    // The 'connection' event can fire before the data channel is open; sending
    // the deck/start message too early is silently dropped. Wait for 'open'.
    const ready = () => { this.lastRx = Date.now(); this.joinHandler?.(); };
    if (conn.open) ready();
    else conn.on('open', ready);
  }

  private openPeerSocket() {
    const peer = new Peer(ROOM_PREFIX + this.roomCode, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => {
      peer.on('connection', conn => this.attachHostConn(conn));
    });
    peer.on('error', () => {
      // Broker unreachable — BroadcastChannel still covers same-browser play
    });
  }

  private joinPeerjs(): Promise<void> {
    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      let done = false;

      const fail = (msg: string) => {
        if (done) return;
        done = true;
        try { peer.destroy(); } catch { /* ignore */ }
        if (this.peer === peer) this.peer = null;
        reject(new Error(msg));
      };

      peer.on('open', () => {
        const conn = peer.connect(ROOM_PREFIX + this.roomCode, { reliable: true });
        conn.on('open', () => {
          if (done) return;
          done = true;
          this.conn = conn;
          this.transport = 'peerjs';
          conn.on('data', (d) => this.dispatch(d));
          conn.on('close', () => this.netClosed());
          conn.on('error', () => this.netClosed());
          resolve();
        });
      });
      peer.on('error', (err) => {
        if ((err as { type?: string }).type === 'peer-unavailable') {
          fail('🏠 No room with that code. It may have closed — ask your friend to re-host for a fresh code!');
        } else {
          fail('😵 Could not reach the online servers right now. Try again soon!');
        }
      });
      window.setTimeout(() => {
        if (!done) fail('⏱️ Too slow to connect — check the code and both browsers, then retry!');
      }, 10000);
    });
  }

  // ---------- Liveness (BroadcastChannel) ----------

  private startTimers() {
    this.stopTimers();
    this.hbTimer = window.setInterval(() => {
      if (this.transport === 'bc') this.rawSend({ t: 'hb' });
    }, 1400);
    this.wdTimer = window.setInterval(() => {
      if (this.transport === 'bc' && Date.now() - this.lastRx > 4200) {
        this.netClosed();
      }
    }, 1200);
  }

  private stopTimers() {
    if (this.hbTimer !== null) { clearInterval(this.hbTimer); this.hbTimer = null; }
    if (this.wdTimer !== null) { clearInterval(this.wdTimer); this.wdTimer = null; }
  }

  private pageHideHandler = () => {
    if (this.transport === 'bc' && this.bc) {
      try { this.bc.postMessage({ t: 'bye', s: this.roomCode }); } catch { /* ignore */ }
    }
  };

  // ---------- Lifecycle ----------

  private netClosed() {
    const bcAlive = this.transport === 'bc' && !!this.bc;
    this.disposeTransport();
    if (bcAlive) this.closeHandler?.();
  }

  private disposeTransport() {
    this.stopTimers();
    if (this.lobbyTimer !== null) { clearInterval(this.lobbyTimer); this.lobbyTimer = null; }
    window.removeEventListener('pagehide', this.pageHideHandler);
    if (this.conn) { this.conn.close(); this.conn = null; }
    if (this.bc) { try { this.bc.close(); } catch { /* ignore */ } this.bc = null; }
    if (this.peer) { this.peer.destroy(); this.peer = null; }
    this.lobby = null;
    this.transport = null;
    this.bcPeerJoined = false;
    this.seen.clear();
  }

  /** Deliver a game message, buffering it until a handler is registered. */
  private deliver(msg: unknown) {
    if (this.msgHandler) { this.msgHandler(msg); return; }
    if (this.queue.length >= 100) this.queue.shift();
    this.queue.push(msg);
  }

  onMessage(cb: (msg: unknown) => void) {
    this.msgHandler = cb;
    while (this.queue.length) {
      const pending = this.queue.shift();
      cb(pending);
    }
  }
  onPeerJoined(cb: () => void) { this.joinHandler = cb; }
  onClose(cb: () => void) { this.closeHandler = cb; }

  dispose() {
    this.disposeTransport();
    this.role = null;
    this.roomCode = '';
    this.msgHandler = null;
    this.closeHandler = null;
    this.joinHandler = null;
    this.queue = [];
  }
}

export const net = new NetManager();
