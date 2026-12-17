import confetti from 'canvas-confetti';
import { soundFX } from '../audio';
import { kidsGamification, launchFireworks, showVictoryOverlay } from '../gamification';
import { net } from '../netManager';

const WORLD = 2400;
const GOAL_LENGTH = 55;
const GAME_TIME = 80;
const ORB_COUNT = 260;
const BOT_COUNT = 3;
const PATH_SPACING = 5;
const SEGMENT_STRIDE = 4;

interface Orb { x: number; y: number; color: string; phase: number; alive: boolean }
interface Worm {
  x: number; y: number; angle: number;
  path: { x: number; y: number }[];
  color: string; targetTimer: number; tx: number; ty: number;
}

const WORM_COLORS = ['#fb7185', '#a78bfa', '#34d399'];
const ORB_COLORS = ['#fde047', '#67e8f9', '#f9a8d4', '#86efac'];

export class WiggleWormEngine {
  private container: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private rafId: number | null = null;
  private resizeHandler: (() => void) | null = null;

  private head = { x: WORLD / 2, y: WORLD / 2, angle: 0 };
  private path: { x: number; y: number }[] = [];
  private orbs: Orb[] = [];
  private bots: Worm[] = [];
  private pointer = { x: WORLD / 2, y: WORLD / 2 - 120 };
  private timeLeft = GAME_TIME;
  private playing = false;
  private invuln = 0;
  private lastTs = 0;
  private bushes: { x: number; y: number; r: number }[] = [];

  // Online race state
  private mode: 'solo' | 'host' | 'guest' = 'solo';
  private hostedRoom = '';
  private onlineFinalSent = false;
  private myFinalLen = 0;
  private otherFinalLen: number | null = null;
  private netTimer = 0;
  private ghost: Worm = {
    x: WORLD / 2, y: WORLD / 2, angle: 0,
    path: [], color: '#db2777',
    targetTimer: 0, tx: WORLD / 2, ty: WORLD / 2
  };
  private ghostLen = 12;

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.bindControls();
    this.seedWorld();
    this.seedPlayer();
    this.startLoop();
  }

  private initDOM() {
    this.container.innerHTML = `
      <div id="wig-wrapper" class="relative w-full h-full bg-green-50 rounded-3xl overflow-hidden select-none font-sans">
        <canvas id="wig-canvas" class="absolute inset-0 w-full h-full cursor-crosshair"></canvas>

        <div class="absolute inset-0 pointer-events-none flex flex-col justify-between p-4 md:p-6">
          <div class="w-full flex items-start justify-between">
            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-green-300 shadow-xl">
              <span class="text-3xl animate-float">🐍</span>
              <div>
                <h3 class="font-jua text-lg text-green-950 tracking-wide">WIGGLE WORM GARDEN</h3>
                <div class="text-xs text-green-700 font-bold">Bamboo Grove • Grow the longest worm!</div>
              </div>
            </div>

            <div class="flex flex-col items-end gap-2">
              <div class="bg-white/90 backdrop-blur-md px-4 py-2 rounded-2xl border-2 border-slate-200 shadow-xl text-right">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Time</span>
                <span id="wig-timer" class="font-jua text-2xl text-slate-900 leading-none">80s</span>
              </div>
              <div class="bg-white/90 backdrop-blur-md px-4 py-2 rounded-2xl border-2 border-emerald-200 shadow-xl w-44">
                <span class="text-[10px] text-emerald-600 block font-bold uppercase">🌱 Length to Mega Worm</span>
                <div class="h-3 bg-emerald-100 rounded-full overflow-hidden mt-1">
                  <div id="wig-growth" class="h-full w-0 bg-gradient-to-r from-green-400 to-emerald-600"></div>
                </div>
              </div>
            </div>
          </div>

          <div class="w-full flex items-end justify-between gap-3">
            <div class="bg-white/90 backdrop-blur-md px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs text-slate-700 shadow-xl flex items-center gap-2 pointer-events-auto">
              <span class="text-green-500 text-base">🌿</span>
              <span id="wig-guide-text">Steer with your mouse — gobble glowing orbs!</span>
            </div>
            <div class="bg-white/90 backdrop-blur-md px-4 py-2 rounded-xl border-2 border-slate-200 shadow-xl text-right pointer-events-auto">
              <span class="text-[10px] text-slate-500 block font-bold uppercase">Length</span>
              <span id="wig-length" class="font-jua text-xl text-slate-900 leading-none">12</span>
            </div>
          </div>
        </div>

        <div id="wig-banner" class="absolute top-24 left-1/2 transform -translate-x-1/2 pointer-events-none opacity-0 transition-opacity duration-300 text-center z-30">
          <div id="wig-banner-pill" class="bg-gradient-to-r from-green-500 to-emerald-600 text-white font-jua text-3xl px-8 py-3 rounded-3xl shadow-2xl border-2 border-green-200 animate-bounce-short">
            Nom nom!
          </div>
        </div>

        <!-- Start overlay -->
        <div id="wig-setup" class="absolute inset-0 z-40 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div class="bg-white rounded-3xl border-4 border-green-300 shadow-2xl p-6 max-w-sm w-full text-center">
            <h2 class="font-jua text-3xl text-green-950 mb-1">🐍 Wiggle Worm!</h2>
            <p class="text-xs text-slate-600 font-bold mb-5">Steer your wiggly worm with the mouse.<br>Gobble glowing orbs to grow longer.<br>Bump into another worm and you lose length!<br>Grow to Mega Worm size in 80 seconds!</p>
            <button id="btn-wig-start" class="w-full py-4 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-jua text-xl rounded-2xl shadow-lg border-b-4 border-emerald-800 active:scale-95 transition">
              🐛 Start Wiggling!
            </button>

            <div class="mt-4 border-t-2 border-dashed border-green-200 pt-3">
              <p class="text-[11px] text-green-600 font-black uppercase tracking-wide mb-1">🌐 Race a friend online!</p>
              <p class="text-[10px] text-slate-400 font-bold mb-2">Host here, then your friend joins from another device/tab!</p>
              <div class="flex flex-col gap-2">
                <button id="btn-wig-quick" class="w-full py-3 bg-gradient-to-r from-violet-500 to-indigo-600 text-white font-jua text-base rounded-2xl shadow border-b-4 border-indigo-800 active:scale-95 transition">
                  ⚡ Quick Match — find any open game!
                </button>
                <button id="btn-wig-host" class="w-full py-3 bg-gradient-to-r from-sky-500 to-blue-600 text-white font-jua text-base rounded-2xl shadow border-b-4 border-blue-800 active:scale-95 transition">
                  🏠 Host a game (get code)
                </button>
                <div class="flex gap-2">
                  <input id="wig-code-input" maxlength="4" placeholder="CODE" class="flex-1 min-w-0 px-3 py-2.5 text-center font-jua text-lg uppercase tracking-widest rounded-xl border-2 border-green-200 focus:border-green-500 outline-none" />
                  <button id="btn-wig-join" class="px-4 py-2.5 bg-gradient-to-r from-fuchsia-500 to-violet-600 text-white font-jua rounded-xl shadow border-b-4 border-violet-800 active:scale-95 transition">
                    Join
                  </button>
                </div>
                <p id="wig-net-status" class="text-xs text-slate-500 font-bold min-h-[16px]"></p>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindControls() {
    const canvas = document.getElementById('wig-canvas') as HTMLCanvasElement;

    const updatePointer = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const scale = this.camScale();
      this.pointer.x = this.head.x + ((e.clientX - rect.left) / rect.width - 0.5) * (rect.width / scale);
      this.pointer.y = this.head.y + ((e.clientY - rect.top) / rect.height - 0.5) * (rect.height / scale);
    };
    canvas.addEventListener('pointermove', updatePointer);
    canvas.addEventListener('pointerdown', updatePointer);

    document.getElementById('btn-wig-start')?.addEventListener('click', () => {
      document.getElementById('wig-setup')?.classList.add('hidden');
      this.startGame();
    });

    document.getElementById('btn-wig-host')?.addEventListener('click', () => this.hostOnline());
    document.getElementById('btn-wig-quick')?.addEventListener('click', () => this.quickMatchOnline());
    document.getElementById('btn-wig-join')?.addEventListener('click', () => this.joinOnline());
  }

  private status(msg: string) {
    const el = document.getElementById('wig-net-status');
    if (el) el.textContent = msg;
  }

  private async hostOnline() {
    this.status('🌐 Creating room…');
    try {
      const code = await net.host();
      this.hostedRoom = code;
      this.status(`✅ Room ready! Code: ${code} — share it! Join from another device/tab (not this one!).`);
      const codeInput = document.getElementById('wig-code-input') as HTMLInputElement | null;
      if (codeInput) codeInput.value = code;
      net.onPeerJoined(() => this.onFriendJoinedOnline());
      net.onMessage((msg) => this.handleNetMessage(msg));
      net.onClose(() => this.handleDisconnect());
    } catch {
      this.status('😵 Could not reach the game servers. Try again!');
    }
  }

  private onFriendJoinedOnline() {
    this.status('✅ Friend joined! Race starting…');
    soundFX.playSuccess();
    this.hostedRoom = '';
    this.mode = 'host';
    this.resetOnlineRace();
    document.getElementById('wig-setup')?.classList.add('hidden');
    this.startGame();
  }

  private quickMatchOnline() {
    this.status('🔎 Searching for an open game…');
    net.quickMatch().then(({ code, role }) => {
      net.onMessage((msg) => this.handleNetMessage(msg));
      net.onClose(() => this.handleDisconnect());
      if (role === 'host') {
        this.hostedRoom = code;
        const codeInput = document.getElementById('wig-code-input') as HTMLInputElement | null;
        if (codeInput) codeInput.value = code;
        this.status(`🎉 Game ready! Code: ${code} — a friend is joining…`);
        net.onPeerJoined(() => this.onFriendJoinedOnline());
      } else {
        this.status('✅ Connected! Race starting…');
        this.mode = 'guest';
        this.resetOnlineRace();
        document.getElementById('wig-setup')?.classList.add('hidden');
        this.startGame();
      }
    }).catch((e) => this.status((e as Error)?.message || '😵 Quick match failed. Try again!'));
  }

  private async joinOnline() {
    const input = document.getElementById('wig-code-input') as HTMLInputElement | null;
    const code = input?.value.trim().toUpperCase() || '';
    if (code.length !== 4) {
      this.status('Type the 4-letter code from your friend!');
      return;
    }
    if (code === this.hostedRoom) {
      this.status("😄 That's YOUR room! Open the game on another device or a second tab, then enter the code there.");
      return;
    }
    this.status('🌐 Joining room…');
    try {
      await net.join(code);
      this.status('✅ Connected! Race starting…');
      this.mode = 'guest';
      this.resetOnlineRace();
      document.getElementById('wig-setup')?.classList.add('hidden');
      this.startGame();
      net.onMessage((msg) => this.handleNetMessage(msg));
      net.onClose(() => this.handleDisconnect());
    } catch (e) {
      this.status((e as Error)?.message || '😵 Join failed. Try again!');
    }
  }

  private resetOnlineRace() {
    this.onlineFinalSent = false;
    this.myFinalLen = 0;
    this.otherFinalLen = null;
    this.ghostLen = 12;
    this.ghost = {
      x: WORLD / 2, y: WORLD / 2, angle: 0,
      path: [], color: '#db2777',
      targetTimer: 0, tx: WORLD / 2, ty: WORLD / 2
    };
  }

  private handleNetMessage(raw: unknown) {
    const msg = raw as { t: string; [k: string]: unknown };
    if (msg.t === 'me') {
      this.ghost.x = Number(msg.x) || this.ghost.x;
      this.ghost.y = Number(msg.y) || this.ghost.y;
      this.ghost.angle = Number(msg.a) || this.ghost.angle;
      this.ghostLen = Number(msg.len) || this.ghostLen;
    } else if (msg.t === 'eat') {
      const orb = this.orbs[Number(msg.i)];
      if (orb) orb.alive = false;
    } else if (msg.t === 'end') {
      this.otherFinalLen = Number(msg.len) || 0;
      if (msg.w) {
        if (this.playing) {
          this.playing = false;
          this.showOnlineResult(false, 'goal');
        }
      } else {
        this.tryDecideOnline();
      }
    }
  }

  private tryDecideOnline() {
    if (this.onlineFinalSent && this.otherFinalLen !== null) {
      const mine = this.myFinalLen;
      const win = mine > (this.otherFinalLen as number);
      const tie = mine === this.otherFinalLen;
      this.showOnlineResult(win, 'time', tie);
    }
  }

  private showOnlineResult(win: boolean, reason: 'goal' | 'time', tie = false) {
    const guide = document.getElementById('wig-guide-text');
    soundFX.playDrum();
    if (tie) {
      this.showBanner('🤝 Photo finish — tie!');
      if (guide) guide.innerHTML = 'Equally wiggly worms!';
    } else if (win) {
      soundFX.playSuccess();
      kidsGamification.addStamp('wiggleworm');
      confetti({ particleCount: 160, spread: 95, origin: { y: 0.5 } });
      this.showBanner(`🏆 LONGEST WORM! ${this.myFinalLen} vs ${this.otherFinalLen ?? 0}`);
      if (guide) guide.innerHTML = 'Garden champion! Replay for a rematch!';
    } else {
      this.showBanner(reason === 'goal' ? '😱 Friend became MEGA WORM first!' : `💪 Friend won ${this.otherFinalLen ?? 0} vs ${this.myFinalLen}`);
      if (guide) guide.innerHTML = 'Rematch time!';
    }
    setTimeout(() => {
      document.getElementById('wig-setup')?.classList.remove('hidden');
    }, 1600);
  }

  private handleDisconnect() {
    if (this.mode === 'solo') return;
    net.dispose();
    this.mode = 'solo';
    this.hostedRoom = '';
    this.playing = false;
    this.showBanner('💔 Friend left — solo garden!');
    setTimeout(() => {
      this.resetOnlineRace();
      document.getElementById('wig-setup')?.classList.remove('hidden');
    }, 1400);
  }

  private seedWorld() {
    this.orbs = Array.from({ length: ORB_COUNT }, () => ({
      x: Math.random() * WORLD,
      y: Math.random() * WORLD,
      color: ORB_COLORS[Math.floor(Math.random() * ORB_COLORS.length)],
      phase: Math.random() * Math.PI * 2,
      alive: true
    }));
    this.bots = Array.from({ length: BOT_COUNT }, (_, i) => this.makeBot(i));
    this.bushes = Array.from({ length: 40 }, () => ({
      x: Math.random() * WORLD,
      y: Math.random() * WORLD,
      r: 22 + Math.random() * 30
    }));
  }

  private makeBot(i: number): Worm {
    const x = Math.random() * WORLD;
    const y = Math.random() * WORLD;
    return {
      x, y,
      angle: Math.random() * Math.PI * 2,
      path: Array.from({ length: 30 }, (_, k) => ({ x: x - Math.cos(k * 0.2) * k, y: y - Math.sin(k * 0.2) * k })),
      color: WORM_COLORS[i % WORM_COLORS.length],
      targetTimer: 0,
      tx: Math.random() * WORLD,
      ty: Math.random() * WORLD
    };
  }

  private seedPlayer() {
    this.head = { x: WORLD / 2, y: WORLD / 2, angle: -Math.PI / 2 };
    this.path = [];
    for (let i = 0; i < 12 * SEGMENT_STRIDE; i++) {
      this.path.push({ x: this.head.x, y: this.head.y + i * PATH_SPACING });
    }
  }

  private startGame() {
    this.seedPlayer();
    this.orbs.forEach(o => (o.alive = true));
    this.bots = Array.from({ length: BOT_COUNT }, (_, i) => this.makeBot(i));
    this.timeLeft = GAME_TIME;
    this.invuln = 0;
    this.playing = true;
    this.onlineFinalSent = false;
    this.myFinalLen = 0;
    this.otherFinalLen = null;
    soundFX.playPop();
  }

  private camScale() {
    const len = this.length();
    return Math.max(0.6, Math.min(1, Math.pow(12 / len, 0.25)));
  }

  private length(): number {
    return Math.floor(this.path.length / SEGMENT_STRIDE);
  }

  private moveWorm(head: { x: number; y: number; angle: number }, targetAngle: number, speed: number, dt: number) {
    // Ease angle toward target (shortest arc)
    let diff = targetAngle - head.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    head.angle += Math.max(-3.2 * dt, Math.min(3.2 * dt, diff));

    head.x += Math.cos(head.angle) * speed * dt;
    head.y += Math.sin(head.angle) * speed * dt;
    head.x = Math.max(20, Math.min(WORLD - 20, head.x));
    head.y = Math.max(20, Math.min(WORLD - 20, head.y));
  }

  private pushPath(path: { x: number; y: number }[], head: { x: number; y: number }, maxPoints: number) {
    const last = path[0];
    if (!last || Math.hypot(head.x - last.x, head.y - last.y) >= PATH_SPACING) {
      path.unshift({ x: head.x, y: head.y });
      if (path.length > maxPoints) path.length = maxPoints;
    }
  }

  private update(dt: number) {
    if (!this.playing) return;

    // Online: glide ghost toward friend's latest head pose & share mine at 10Hz
    this.netTimer -= dt;
    if (this.mode !== 'solo' && this.netTimer <= 0) {
      this.netTimer = 0.1;
      net.send({ t: 'me', x: Math.round(this.head.x), y: Math.round(this.head.y), a: Math.round(this.head.angle * 100) / 100, len: this.length() });
    }
    if (this.mode !== 'solo') {
      this.moveWorm(this.ghost as unknown as { x: number; y: number; angle: number }, this.ghost.angle, 200, dt);
      this.pushPath(this.ghost.path, this.ghost as unknown as { x: number; y: number }, 100);
    }

    this.timeLeft -= dt;
    const timer = document.getElementById('wig-timer');
    if (timer) timer.textContent = `${Math.max(0, Math.ceil(this.timeLeft))}s`;
    if (this.timeLeft <= 0) {
      this.playing = false;
      if (this.mode !== 'solo') {
        this.myFinalLen = this.length();
        this.onlineFinalSent = true;
        net.send({ t: 'end', len: this.myFinalLen });
        this.tryDecideOnline();
      } else {
        this.finish(false);
      }
      return;
    }

    if (this.invuln > 0) this.invuln -= dt;

    const speed = 200;

    // Player steering
    const targetAngle = Math.atan2(this.pointer.y - this.head.y, this.pointer.x - this.head.x);
    this.moveWorm(this.head, targetAngle, speed, dt);
    this.pushPath(this.path, this.head, GOAL_LENGTH * SEGMENT_STRIDE + 40);

    // Eat orbs
    this.orbs.forEach(o => {
      if (!o.alive) return;
      if (Math.hypot(o.x - this.head.x, o.y - this.head.y) < 20) {
        o.alive = false;
        this.path.push(...Array.from({ length: 2 * SEGMENT_STRIDE }, () => ({ ...this.path[this.path.length - 1] })));
        soundFX.playPop();
        if (this.mode !== 'solo') net.send({ t: 'eat', i: this.orbs.indexOf(o) });
      }
    });

    // Bots wander & eat orbs
    this.bots.forEach(bot => {
      bot.targetTimer -= dt;
      if (bot.targetTimer <= 0) {
        bot.targetTimer = 1.5 + Math.random() * 2;
        const orb = this.orbs.filter(o => o.alive)[Math.floor(Math.random() * 30)];
        if (orb) {
          bot.tx = orb.x;
          bot.ty = orb.y;
        } else {
          bot.tx = Math.random() * WORLD;
          bot.ty = Math.random() * WORLD;
        }
      }
      const botAngle = Math.atan2(bot.ty - bot.y, bot.tx - bot.x);
      this.moveWorm(bot as unknown as { x: number; y: number; angle: number }, botAngle, 140, dt);
      this.pushPath(bot.path, bot as unknown as { x: number; y: number }, 120);

      this.orbs.forEach(o => {
        if (o.alive && Math.hypot(o.x - bot.x, o.y - bot.y) < 16) {
          o.alive = false;
          bot.path.push(...Array.from({ length: SEGMENT_STRIDE }, () => ({ ...bot.path[bot.path.length - 1] })));
        }
      });

      // Player head vs bot body collision
      if (this.invuln <= 0) {
        for (let i = SEGMENT_STRIDE * 3; i < bot.path.length; i += SEGMENT_STRIDE) {
          const seg = bot.path[i];
          if (Math.hypot(seg.x - this.head.x, seg.y - this.head.y) < 20) {
            // Lose 30% of length and bounce away
            const keep = Math.floor(this.path.length * 0.7);
            this.path.length = Math.max(12 * SEGMENT_STRIDE, keep);
            const a = Math.atan2(this.head.y - seg.y, this.head.x - seg.x);
            this.head.x += Math.cos(a) * 60;
            this.head.y += Math.sin(a) * 60;
            this.invuln = 1.5;
            soundFX.playDrum();
            this.showBanner('😵 Ouch! You lost some length!');
            break;
          }
        }
      }
    });

    // Respawn orbs
    if (Math.random() < dt * 14) {
      const dead = this.orbs.find(o => !o.alive);
      if (dead) {
        dead.alive = true;
        dead.x = Math.random() * WORLD;
        dead.y = Math.random() * WORLD;
      }
    }

    // HUD + win
    const growth = document.getElementById('wig-growth');
    const lengthEl = document.getElementById('wig-length');
    const curLen = this.length();
    if (growth) growth.style.width = `${Math.min(100, ((curLen - 12) / (GOAL_LENGTH - 12)) * 100)}%`;
    if (lengthEl) lengthEl.textContent = `${curLen}`;
    if (curLen >= GOAL_LENGTH) {
      this.playing = false;
      if (this.mode !== 'solo') {
        net.send({ t: 'end', w: 1 });
        kidsGamification.addStamp('wiggleworm');
        launchFireworks();
        showVictoryOverlay('You Win!', 'MEGA WORM first!');
        soundFX.playSuccess();
        this.showBanner('🏆 MEGA WORM first! You win!');
        setTimeout(() => {
          document.getElementById('wig-setup')?.classList.remove('hidden');
        }, 1800);
      } else {
        this.finish(true);
      }
    }
  }

  private finish(won: boolean) {
    const guide = document.getElementById('wig-guide-text');
    if (won) {
      soundFX.playSuccess();
      kidsGamification.addStamp('wiggleworm');
      launchFireworks();
      showVictoryOverlay('You Win!', 'Mega Worm!');
      this.showBanner('🏆 MEGA WORM! You win!');
      if (guide) guide.innerHTML = 'Longest worm in the garden! Tap <b>Start</b> to replay!';
    } else {
      soundFX.playDrum();
      this.showBanner(`⏰ Time! Final length: ${this.length()}`);
      if (guide) guide.innerHTML = 'Tap <b>🐛 Start Wiggling!</b> to try again!';
    }
    setTimeout(() => {
      document.getElementById('wig-setup')?.classList.remove('hidden');
    }, 1500);
  }

  private showBanner(text: string) {
    const banner = document.getElementById('wig-banner');
    const pill = document.getElementById('wig-banner-pill');
    if (banner && pill) {
      pill.textContent = text;
      banner.classList.remove('opacity-0');
      banner.classList.add('opacity-100');
      setTimeout(() => {
        banner.classList.remove('opacity-100');
        banner.classList.add('opacity-0');
      }, 1200);
    }
  }

  private drawWormBody(path: { x: number; y: number }[], color: string, isPlayer: boolean, t: number) {
    const ctx = this.ctx;
    const baseR = isPlayer ? 13 : 11;
    for (let i = path.length - 1; i >= 0; i -= SEGMENT_STRIDE) {
      const p = path[i];
      const frac = i / Math.max(1, path.length);
      const r = baseR * (1 - frac * 0.45);
      const wiggle = Math.sin(t * 6 - i * 0.15) * 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y + wiggle, Math.max(4, r), 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    // Head with eyes
    const hp = path[0];
    if (hp) {
      const r = baseR + 2;
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      [-1, 1].forEach(sgn => {
        ctx.beginPath();
        ctx.arc(hp.x + sgn * r * 0.4, hp.y - r * 0.2, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  private draw() {
    const ctx = this.ctx;
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    const scale = this.camScale();
    const t = performance.now() / 1000;

    ctx.fillStyle = '#dcfce7';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(scale, scale);
    ctx.translate(-this.head.x, -this.head.y);

    // Border
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, WORLD, WORLD);

    // Bushes
    this.bushes.forEach(b => {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(74, 222, 128, 0.35)';
      ctx.fill();
    });

    // Orbs (glowing)
    this.orbs.forEach(o => {
      if (!o.alive) return;
      const s = 1 + Math.sin(t * 5 + o.phase) * 0.25;
      ctx.beginPath();
      ctx.arc(o.x, o.y, 7 * s, 0, Math.PI * 2);
      ctx.fillStyle = o.color;
      ctx.shadowColor = o.color;
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
    });

    // Bots then player (and friend ghost when online)
    this.bots.forEach(bot => this.drawWormBody(bot.path, bot.color, false, t));
    if (this.mode !== 'solo') {
      this.drawWormBody(this.ghost.path, '#db2777', false, t);
    }
    if (!(this.invuln > 0 && Math.floor(t * 10) % 2 === 0)) {
      this.drawWormBody(this.path, '#38bdf8', true, t);
    }

    ctx.restore();
  }

  private startLoop() {
    const canvas = document.getElementById('wig-canvas') as HTMLCanvasElement;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio, 2);
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    this.resizeHandler = fit;
    window.addEventListener('resize', fit);

    const loop = (ts: number) => {
      const dt = this.lastTs ? Math.min((ts - this.lastTs) / 1000, 0.05) : 0;
      this.lastTs = ts;
      this.update(dt);
      this.draw();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  destroy() {
    net.dispose();
    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
    }
  }
}
