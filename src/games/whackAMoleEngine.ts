import { soundFX } from '../audio';
import { kidsGamification, launchFireworks, showVictoryOverlay } from '../gamification';

const WAM_LEVELS = [
  { seconds: 30, upBase: 1050, spawnGap: 220, goldenChance: 0.18, cols: 3, rows: 3 },
  { seconds: 30, upBase: 880, spawnGap: 170, goldenChance: 0.24, cols: 4, rows: 3 },
  { seconds: 30, upBase: 720, spawnGap: 120, goldenChance: 0.30, cols: 4, rows: 4 },
  { seconds: 30, upBase: 580, spawnGap: 90, goldenChance: 0.34, cols: 5, rows: 4 },
] as const;

const WAM_PASS_RATIO = 0.8;

export class WhackAMoleEngine {
  private container: HTMLElement;

  private holes: HTMLElement[] = [];
  private activeIndex: number | null = null;
  private activeValue = 1;

  private score = 0;
  private best = 0;
  private level = 1;
  private cols = 3;
  private rows = 3;
  private spawnedValue = 0;
  private timeLeft = WAM_LEVELS[0].seconds;
  private playing = false;
  private destroyed = false;

  private spawnTimer: number | null = null;
  private hideTimer: number | null = null;
  private countdownId: number | null = null;
  private levelAdvanceTimer: number | null = null;
  private floatTimers = new Set<number>();
  private resizeObserver: ResizeObserver | null = null;

  private walkerEl: HTMLElement | null = null;
  private walkRaf: number | null = null;
  private walking = false;
  private goldenWalkTimer: number | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.bindControls();
    this.startGame();
  }

  private initDOM() {
    this.container.innerHTML = `
      <style>
        #wam-base {
          left: 50%; top: 50%;
          transform: translate(-50%, calc(-50% + 10px));
          border-radius: 26px;
          background: linear-gradient(180deg, #a7f3d0 0%, #34d399 42%, #10b981 100%);
          box-shadow:
            0 16px 0 #047857,
            0 28px 42px rgba(0,0,0,0.3),
            inset 0 5px 12px rgba(255,255,255,0.55),
            inset 0 -14px 26px rgba(0,0,0,0.18);
          z-index: 0;
        }
        .wam-hole {
          position: relative; overflow: visible; border-radius: 50%;
          background: radial-gradient(ellipse at 50% 36%, #1a0b02 0%, #2a1305 46%, #4a240b 100%);
          box-shadow:
            inset 0 16px 22px rgba(0,0,0,0.92),
            inset 0 -8px 14px rgba(0,0,0,0.55),
            0 6px 0 #4b2409;
          border: 4px solid #6b3410;
          cursor: pointer;
          transform: perspective(520px) rotateX(14deg);
          transition: transform 0.08s ease;
          z-index: 1;
        }
        .wam-hole:active { transform: perspective(520px) rotateX(14deg) translateY(2px); }
        .wam-hole.up { z-index: 12; }
        .wam-hole::before {
          content: ''; position: absolute; inset: 0; border-radius: 50%;
          box-shadow: inset 0 7px 9px rgba(255,214,140,0.28), inset 0 -12px 14px rgba(0,0,0,0.6);
          pointer-events: none; z-index: 4;
        }
        .wam-hole::after {
          content: ''; position: absolute; left: 7%; right: 7%; bottom: 0; height: 46%;
          border-radius: 0 0 46% 46% / 0 0 100% 100%;
          background: linear-gradient(180deg, rgba(75,36,9,0) 0%, #5b2c0a 55%, #3f1e07 100%);
          border-top: 2px solid rgba(255,200,130,0.35);
          pointer-events: none; z-index: 6;
        }
        .wam-mole {
          position: absolute; left: 0; right: 0; bottom: 0; height: 100%;
          display: flex; align-items: flex-end; justify-content: center;
          font-size: var(--wam-emoji, 3rem); line-height: 1;
          transform: translateY(120%) scale(0.82);
          transform-origin: 50% 100%;
          transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.15s ease;
          opacity: 0;
          will-change: transform; z-index: 5;
          filter: drop-shadow(0 5px 4px rgba(0,0,0,0.45));
        }
        .wam-hole.up .wam-mole { transform: translateY(-34%) scale(1.06); opacity: 1; }
        .wam-mole svg { height: 94%; width: auto; display: block; }
        .wam-mole.golden { filter: drop-shadow(0 0 12px #fbbf24) drop-shadow(0 4px 3px rgba(0,0,0,0.45)); }
        .wam-hole.hit { animation: wam-flash 0.22s ease; }
        @keyframes wam-flash { 0% { filter: brightness(1.7); } 100% { filter: brightness(1); } }
        .wam-float {
          position: absolute; left: 50%; top: 20%;
          transform: translateX(-50%);
          font-family: 'Jua', sans-serif; font-weight: 800;
          color: #fde68a; text-shadow: 0 2px 3px rgba(0,0,0,0.6);
          pointer-events: none; animation: wam-float 0.6s ease-out forwards;
          z-index: 5;
        }
        @keyframes wam-float {
          from { opacity: 1; transform: translate(-50%, 0); }
          to { opacity: 0; transform: translate(-50%, -34px); }
        }
        .wam-hammer {
          position: absolute; width: 118px; height: 118px; pointer-events: none; z-index: 6; opacity: 0;
          transform-origin: 75% 92%;
        }
        .wam-hammer.smack { animation: wam-smack 0.48s cubic-bezier(0.34, 1.4, 0.5, 1) forwards; }
        .wam-hammer-head {
          position: absolute; left: 0; top: 34px; width: 66px; height: 48px; border-radius: 13px;
          background: linear-gradient(160deg, #ffffff 0%, #e2e8f0 45%, #b8c2cf 100%);
          border: 4px solid #475569;
          box-shadow: inset 0 7px 9px rgba(255,255,255,0.9), inset 0 -9px 12px rgba(0,0,0,0.28), 0 10px 16px rgba(0,0,0,0.35);
        }
        .wam-hammer-head::after {
          content: ''; position: absolute; top: 8px; left: 10px; width: 22px; height: 9px;
          border-radius: 5px; background: rgba(255,255,255,0.9);
        }
        .wam-hammer-handle {
          position: absolute; left: 54px; top: 62px; width: 18px; height: 58px; border-radius: 9px;
          background: linear-gradient(90deg, #f59e0b, #b45309 55%, #7c2d12);
          border: 3px solid #5b2c0a;
          transform-origin: top center; transform: rotate(36deg);
          box-shadow: inset -3px 0 5px rgba(0,0,0,0.3);
        }
        @keyframes wam-smack {
          0%   { transform: rotate(-52deg) scale(0.9); opacity: 0; }
          12%  { opacity: 1; }
          50%  { transform: rotate(6deg) scale(1); opacity: 1; }
          64%  { transform: rotate(-4deg) scale(1); opacity: 1; }
          100% { transform: rotate(-52deg) scale(0.9); opacity: 0; }
        }
        .wam-impact {
          position: absolute; width: 84px; height: 84px; margin: -42px 0 0 -42px; border-radius: 50%;
          border: 5px solid #fde68a; box-shadow: 0 0 22px #fbbf24;
          animation: wam-impact 0.46s ease-out forwards;
        }
        @keyframes wam-impact { 0% { transform: scale(0.2); opacity: 0.95; } 100% { transform: scale(1.7); opacity: 0; } }
        .wam-spark {
          position: absolute; width: 11px; height: 11px; margin: -5.5px; border-radius: 50%;
          background: radial-gradient(circle, #fef08a, #f59e0b);
          animation: wam-spark 0.5s ease-out forwards;
        }
        @keyframes wam-spark {
          0% { transform: translate(0, 0) scale(1); opacity: 1; }
          100% { transform: translate(var(--dx), var(--dy)) scale(0); opacity: 0; }
        }
        .wam-pow {
          position: absolute; font-family: 'Jua', sans-serif; font-weight: 900; font-size: 26px; color: #fff;
          -webkit-text-stroke: 2px #b45309; text-shadow: 0 3px 0 #92400e; white-space: nowrap;
          transform: translate(-50%, -50%); animation: wam-pow 0.5s ease-out forwards;
        }
        @keyframes wam-pow {
          0% { opacity: 0; transform: translate(-50%, -40%) scale(0.5) rotate(-8deg); }
          30% { opacity: 1; transform: translate(-50%, -65%) scale(1.15) rotate(4deg); }
          100% { opacity: 0; transform: translate(-50%, -125%) scale(1) rotate(0deg); }
        }
        .wam-spot {
          position: absolute; top: -30%; width: 46%; height: 150%;
          background: radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.5), rgba(255,255,255,0) 65%);
          mix-blend-mode: screen; pointer-events: none;
        }
        .wam-walker {
          position: absolute; left: 0; top: 0;
          pointer-events: none; z-index: 15;
          transform-origin: 50% 60%;
          will-change: transform;
          filter: drop-shadow(0 0 14px #fbbf24) drop-shadow(0 8px 6px rgba(0,0,0,0.4));
        }
        .wam-walker svg { width: 100%; height: 100%; display: block; }
        .wam-walker .wam-foot,
        .wam-walker .wam-hand { transform-box: fill-box; }
        .wam-walker .wam-foot { transform-origin: 50% 0%; }
        .wam-walker .wam-hand { transform-origin: 50% 50%; }
        .wam-walker .wam-foot-l { animation: wam-step-l 0.34s ease-in-out infinite; }
        .wam-walker .wam-foot-r { animation: wam-step-r 0.34s ease-in-out infinite; }
        .wam-walker .wam-hand-l { animation: wam-swing-l 0.34s ease-in-out infinite; }
        .wam-walker .wam-hand-r { animation: wam-swing-r 0.34s ease-in-out infinite; }
        @keyframes wam-step-l {
          0%, 100% { transform: translateY(0) rotate(-10deg); }
          50% { transform: translateY(-7px) rotate(12deg); }
        }
        @keyframes wam-step-r {
          0%, 100% { transform: translateY(-7px) rotate(12deg); }
          50% { transform: translateY(0) rotate(-10deg); }
        }
        @keyframes wam-swing-l {
          0%, 100% { transform: translateY(0) rotate(20deg); }
          50% { transform: translateY(-2px) rotate(-18deg); }
        }
        @keyframes wam-swing-r {
          0%, 100% { transform: translateY(-2px) rotate(-18deg); }
          50% { transform: translateY(0) rotate(20deg); }
        }
      </style>

      <div id="wam-wrapper" class="relative w-full h-full bg-gradient-to-b from-lime-100 via-emerald-50 to-amber-100 rounded-3xl overflow-hidden select-none font-sans">
        <div class="absolute inset-0 flex flex-col p-3 md:p-5">

          <!-- Header -->
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-lime-300 shadow-xl">
              <span class="text-3xl animate-float">🐹</span>
              <div>
                <h3 class="font-jua text-lg text-emerald-950 tracking-wide">WHACK-A-MOLE</h3>
                <div class="text-xs text-emerald-700 font-bold">두더지 잡기 • Tap the moles fast!</div>
              </div>
            </div>

            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-slate-200 shadow-xl">
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Level</span>
                <span id="wam-level" class="font-jua text-2xl text-violet-600 leading-none">1/${WAM_LEVELS.length}</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Score</span>
                <span id="wam-score" class="font-jua text-2xl text-emerald-600 leading-none">0</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Goal</span>
                <span id="wam-goal" class="font-jua text-2xl text-amber-600 leading-none">0</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Time</span>
                <span id="wam-time" class="font-jua text-2xl text-slate-900 leading-none">30s</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Best</span>
                <span id="wam-best" class="font-jua text-2xl text-lime-600 leading-none">0</span>
              </div>
            </div>
          </div>

          <!-- Field -->
          <div id="wam-area" class="relative flex-1 min-h-0 flex items-center justify-center py-2">
            <div id="wam-base" class="absolute pointer-events-none"></div>
            <div id="wam-spots" class="absolute inset-0 pointer-events-none z-[1]">
              <div class="wam-spot" style="left: 4%;"></div>
              <div class="wam-spot" style="right: 4%;"></div>
            </div>
            <div id="wam-board" class="relative z-[2] grid grid-cols-3 gap-2 md:gap-4"></div>
            <div id="wam-fx" class="absolute inset-0 pointer-events-none z-20"></div>
          </div>

          <!-- Bottom bar -->
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="bg-white/90 backdrop-blur-md px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs text-slate-700 shadow-xl flex items-center gap-2">
              <span class="text-emerald-500 text-base">👀</span>
              <span id="wam-guide-text">Tap the moles before they hide!</span>
            </div>
            <button id="wam-restart" class="px-5 py-2.5 bg-gradient-to-r from-lime-500 to-emerald-600 active:scale-95 text-white font-jua rounded-2xl shadow-lg border-b-4 border-emerald-800 transition">
              🔁 New Game
            </button>
          </div>
        </div>

        <div id="wam-banner" class="absolute top-20 left-1/2 transform -translate-x-1/2 pointer-events-none opacity-0 transition-opacity duration-300 text-center z-30">
          <div id="wam-banner-pill" class="bg-gradient-to-r from-lime-500 to-emerald-600 text-white font-jua text-2xl md:text-3xl px-8 py-3 rounded-3xl shadow-2xl border-2 border-lime-200">
            Nice!
          </div>
        </div>
      </div>
    `;
  }

  private bindControls() {
    document.getElementById('wam-restart')?.addEventListener('click', () => {
      soundFX.playPop();
      this.startGame();
    });
  }

  private buildHoles() {
    const board = document.getElementById('wam-board');
    if (!board) return;
    board.innerHTML = '';
    board.style.gridTemplateColumns = `repeat(${this.cols}, 1fr)`;
    board.style.gridTemplateRows = `repeat(${this.rows}, 1fr)`;
    this.holes = [];

    const count = this.cols * this.rows;
    for (let i = 0; i < count; i++) {
      const hole = document.createElement('div');
      hole.className = 'wam-hole';
      hole.innerHTML = '<span class="wam-mole"></span>';
      hole.addEventListener('click', () => this.onHoleClick(i));
      board.appendChild(hole);
      this.holes.push(hole);
    }

    this.layoutBoard();
    requestAnimationFrame(() => this.layoutBoard());

    if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      const area = document.getElementById('wam-area');
      if (area) {
        this.resizeObserver = new ResizeObserver(() => this.layoutBoard());
        this.resizeObserver.observe(area);
      }
    }
  }

  private layoutBoard() {
    const area = document.getElementById('wam-area');
    const board = document.getElementById('wam-board');
    if (!area || !board) return;
    const w = area.clientWidth - 8;
    const h = area.clientHeight - 8;
    if (w <= 0 || h <= 0) return;

    const gap = 8;
    const cell = Math.max(
      44,
      Math.min(
        (w - gap * (this.cols - 1)) / this.cols,
        (h - gap * (this.rows - 1)) / this.rows,
        170
      )
    );
    const bw = cell * this.cols + gap * (this.cols - 1);
    const bh = cell * this.rows + gap * (this.rows - 1);

    board.style.width = `${bw}px`;
    board.style.height = `${bh}px`;
    board.style.setProperty('--wam-emoji', `${Math.round(cell * 0.78)}px`);

    const base = document.getElementById('wam-base');
    if (base) {
      base.style.width = `${Math.round(bw * 1.04)}px`;
      base.style.height = `${Math.round(bh * 1.04)}px`;
    }
  }

  private get cfg() {
    return WAM_LEVELS[this.level - 1] ?? WAM_LEVELS[0];
  }

  private startGame() {
    this.startLevel(1);
  }

  private startLevel(level: number) {
    this.stop();
    this.level = Math.min(Math.max(1, level), WAM_LEVELS.length);
    this.playing = true;
    this.score = 0;
    this.spawnedValue = 0;
    this.activeValue = 1;
    this.activeIndex = null;
    this.timeLeft = this.cfg.seconds;
    this.cols = this.cfg.cols;
    this.rows = this.cfg.rows;

    this.buildHoles();

    this.updateHUD();
    this.setGuide(`Level ${this.level}: catch ${Math.round(WAM_PASS_RATIO * 100)}% of the points!`);
    this.hideBanner();

    this.scheduleSpawn(600);
    this.countdownId = window.setInterval(() => {
      if (!this.playing) return;
      this.timeLeft--;
      this.updateHUD();
      if (this.timeLeft <= 0) this.finishLevel();
    }, 1000);
  }

  private scheduleSpawn(delay: number) {
    if (this.spawnTimer !== null) {
      clearTimeout(this.spawnTimer);
    }
    this.spawnTimer = window.setTimeout(() => {
      this.spawnTimer = null;
      this.spawn();
    }, delay);
  }

  private spawn() {
    if (!this.playing || this.destroyed || this.walking) return;
    if (this.activeIndex !== null) this.hideMole(this.activeIndex);

    const options: number[] = [];
    for (let i = 0; i < this.holes.length; i++) {
      if (i !== this.activeIndex) options.push(i);
    }
    if (options.length === 0) return;

    const index = options[Math.floor(Math.random() * options.length)];
    const golden = Math.random() < this.cfg.goldenChance;
    this.activeValue = golden ? 3 : 1;

    if (golden && Math.random() < 0.65) {
      this.startGoldenWalk(index);
      return;
    }

    this.showMole(index, golden);

    const upTime = Math.max(430, this.cfg.upBase - this.score * 8);
    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = null;
      this.hideMole(index);
      this.scheduleSpawn(this.cfg.spawnGap);
    }, upTime);
  }

  private startGoldenWalk(fromIndex: number) {
    if (!this.playing || this.destroyed) return;
    this.walking = true;
    this.showMole(fromIndex, true);
    this.setGuide('A golden mole! Catch it when it settles…');

    this.goldenWalkTimer = window.setTimeout(() => {
      this.goldenWalkTimer = null;
      if (!this.playing || this.destroyed) {
        this.walking = false;
        return;
      }

      const hole = this.holes[fromIndex];
      if (hole) hole.classList.remove('up');
      if (this.activeIndex === fromIndex) this.activeIndex = null;

      let destIndex = fromIndex;
      while (destIndex === fromIndex) {
        destIndex = Math.floor(Math.random() * this.holes.length);
      }
      this.walkGoldenMole(fromIndex, destIndex);
    }, 520);
  }

  private walkGoldenMole(fromIndex: number, destIndex: number) {
    const fx = document.getElementById('wam-fx');
    const fromHole = this.holes[fromIndex];
    const toHole = this.holes[destIndex];
    if (!fx || !fromHole || !toHole) {
      this.walking = false;
      this.scheduleSpawn(200);
      return;
    }

    const fxRect = fx.getBoundingClientRect();
    const fromRect = fromHole.getBoundingClientRect();
    const toRect = toHole.getBoundingClientRect();

    const size = Math.max(fromRect.width, toRect.width) * 1.15;
    const startX = fromRect.left + fromRect.width / 2 - fxRect.left - size / 2;
    const startY = fromRect.top + fromRect.height * 0.3 - fxRect.top - size * 0.86;
    const endX = toRect.left + toRect.width / 2 - fxRect.left - size / 2;
    const endY = toRect.top + toRect.height * 0.3 - fxRect.top - size * 0.86;

    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist;
    const arc = Math.max(48, dist * 0.3);
    const ctrlX = (startX + endX) / 2 + nx * arc * 0.5;
    const ctrlY = (startY + endY) / 2 - arc;

    const walker = document.createElement('div');
    walker.className = 'wam-walker';
    walker.style.width = `${size}px`;
    walker.style.height = `${size}px`;
    walker.innerHTML = this.moleSvg(true, true);
    walker.style.transform = `translate(${startX}px, ${startY}px)`;
    fx.appendChild(walker);
    this.walkerEl = walker;

    const duration = 1500;
    const start = performance.now();

    const step = (now: number) => {
      if (!this.playing || this.destroyed || !this.walkerEl) {
        this.walkerEl?.remove();
        this.walkerEl = null;
        this.walkRaf = null;
        return;
      }
      const p = Math.min(1, (now - start) / duration);
      const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const inv = 1 - e;
      const cx = inv * inv * startX + 2 * inv * e * ctrlX + e * e * endX;
      const cy = inv * inv * startY + 2 * inv * e * ctrlY + e * e * endY;
      const wobble = Math.sin(p * Math.PI * 6) * 8 * (1 - p * 0.4);
      const rot = Math.sin(p * Math.PI * 6) * 7;
      walker.style.transform = `translate(${cx.toFixed(1)}px, ${(cy + wobble).toFixed(1)}px) rotate(${rot.toFixed(1)}deg)`;

      if (p < 1) {
        this.walkRaf = requestAnimationFrame(step);
      } else {
        this.walkRaf = null;
        this.finishGoldenWalk(destIndex);
      }
    };

    this.walkRaf = requestAnimationFrame(step);
  }

  private finishGoldenWalk(destIndex: number) {
    if (this.walkerEl) {
      this.walkerEl.remove();
      this.walkerEl = null;
    }
    this.walking = false;
    if (!this.playing || this.destroyed) return;

    this.showMole(destIndex, true);
    this.setGuide('Got it? Tap the golden mole!');

    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = null;
      this.hideMole(destIndex);
      this.scheduleSpawn(this.cfg.spawnGap);
    }, 950);
  }

  private cancelGoldenWalk() {
    this.walking = false;
    if (this.goldenWalkTimer !== null) {
      clearTimeout(this.goldenWalkTimer);
      this.goldenWalkTimer = null;
    }
    if (this.walkRaf !== null) {
      cancelAnimationFrame(this.walkRaf);
      this.walkRaf = null;
    }
    if (this.walkerEl) {
      this.walkerEl.remove();
      this.walkerEl = null;
    }
  }

  private showMole(index: number, golden: boolean) {
    const hole = this.holes[index];
    if (!hole) return;
    this.activeIndex = index;
    const mole = hole.querySelector('.wam-mole');
    if (mole) {
      mole.innerHTML = this.moleSvg(golden);
      mole.classList.toggle('golden', golden);
    }
    hole.classList.add('up');

    // Track the total points offered in this level so we can require 80% of it.
    // The golden "peek" before it walks is not hittable, so it is not counted.
    if (!this.walking) {
      this.spawnedValue += golden ? 3 : 1;
      this.updateHUD();
    }
  }

  private moleSvg(golden: boolean, walking = false): string {
    const body = golden ? '#e7b53a' : '#4b5560';
    const belly = golden ? '#fff0b0' : '#9aa4ae';
    const pink = '#f3a7a0';
    const pinkDark = '#d9807a';
    const snout = golden ? '#f6cf8a' : '#f3b7ad';
    const dark = golden ? '#3a2a10' : '#2b2b2b';
    const frame = golden ? '#e0781a' : '#f08a1d';
    const lens = '#cdeefc';
    const hat = '#f7b32b';
    const hatDark = '#e09412';
    const lamp = '#bfe9ff';
    const lampRim = '#5aa9d6';
    return `<svg viewBox="0 0 120 150" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <g class="${walking ? 'wam-foot wam-foot-l' : ''}">
        <ellipse cx="40" cy="141" rx="16" ry="8" fill="${pink}"/>
        <path d="M31 141h6 M37 145h6" stroke="${pinkDark}" stroke-width="1.6" stroke-linecap="round"/>
      </g>
      <g class="${walking ? 'wam-foot wam-foot-r' : ''}">
        <ellipse cx="80" cy="141" rx="16" ry="8" fill="${pink}"/>
        <path d="M77 141h6 M83 145h6" stroke="${pinkDark}" stroke-width="1.6" stroke-linecap="round"/>
      </g>
      <path d="M60 66C22 66 18 96 18 112C18 134 38 140 60 140C82 140 102 134 102 112C102 96 98 66 60 66Z" fill="${body}"/>
      <ellipse cx="60" cy="110" rx="26" ry="28" fill="${belly}"/>
      ${walking ? `
      <g class="wam-hand wam-hand-l">
        <ellipse cx="27" cy="116" rx="11" ry="8.5" fill="${body}"/>
        <ellipse cx="24" cy="120" rx="6.5" ry="4.5" fill="${pink}"/>
      </g>
      <g class="wam-hand wam-hand-r">
        <ellipse cx="93" cy="116" rx="11" ry="8.5" fill="${body}"/>
        <ellipse cx="96" cy="120" rx="6.5" ry="4.5" fill="${pink}"/>
      </g>` : ''}
      <ellipse cx="46" cy="98" rx="9" ry="13" fill="#ffffff" opacity="0.09"/>
      <ellipse cx="17" cy="112" rx="11" ry="9" fill="${body}"/>
      <ellipse cx="103" cy="112" rx="11" ry="9" fill="${body}"/>
      <ellipse cx="16" cy="119" rx="7" ry="5" fill="${pink}"/>
      <ellipse cx="104" cy="119" rx="7" ry="5" fill="${pink}"/>
      <ellipse cx="27" cy="40" rx="9" ry="10" fill="${body}"/>
      <ellipse cx="93" cy="40" rx="9" ry="10" fill="${body}"/>
      <ellipse cx="27" cy="40" rx="4" ry="5" fill="${pink}"/>
      <ellipse cx="93" cy="40" rx="4" ry="5" fill="${pink}"/>
      <ellipse cx="60" cy="54" rx="38" ry="32" fill="${body}"/>
      <ellipse cx="60" cy="66" rx="22" ry="16" fill="${snout}"/>
      <path d="M40 63L26 59 M40 68L24 68 M40 73L27 78" stroke="${dark}" stroke-width="1.4" stroke-linecap="round" opacity="0.75"/>
      <path d="M80 63L94 59 M80 68L96 68 M80 73L93 78" stroke="${dark}" stroke-width="1.4" stroke-linecap="round" opacity="0.75"/>
      <path d="M50 69Q60 82 70 69" stroke="#6b2f2f" stroke-width="4" fill="none" stroke-linecap="round"/>
      <ellipse cx="60" cy="77" rx="5" ry="4" fill="#e0707f"/>
      <ellipse cx="60" cy="61" rx="7.5" ry="5.5" fill="${dark}"/>
      <ellipse cx="57.5" cy="59.5" rx="2" ry="1.4" fill="#ffffff" opacity="0.7"/>
      <ellipse cx="47" cy="47" rx="9" ry="10" fill="#ffffff"/>
      <ellipse cx="73" cy="47" rx="9" ry="10" fill="#ffffff"/>
      <circle cx="48" cy="48" r="5" fill="${dark}"/>
      <circle cx="74" cy="48" r="5" fill="${dark}"/>
      <circle cx="46" cy="46" r="1.8" fill="#ffffff"/>
      <circle cx="72" cy="46" r="1.8" fill="#ffffff"/>
      <circle cx="47" cy="47" r="13.5" fill="${lens}" fill-opacity="0.4" stroke="${frame}" stroke-width="4"/>
      <circle cx="73" cy="47" r="13.5" fill="${lens}" fill-opacity="0.4" stroke="${frame}" stroke-width="4"/>
      <path d="M57 46.5Q60 44 63 46.5" stroke="${frame}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M33.5 47L24 43 M86.5 47L96 43" stroke="${frame}" stroke-width="4" stroke-linecap="round" fill="none"/>
      <ellipse cx="60" cy="30" rx="42" ry="8.5" fill="${hatDark}"/>
      <path d="M20 30Q20 7 60 7Q100 7 100 30Z" fill="${hat}"/>
      <path d="M30 16Q44 9 60 9" stroke="#ffffff" stroke-width="3" fill="none" opacity="0.55" stroke-linecap="round"/>
      <circle cx="60" cy="16" r="8" fill="${lamp}" stroke="${lampRim}" stroke-width="3"/>
      <circle cx="57" cy="13" r="2.4" fill="#ffffff" opacity="0.85"/>
    </svg>`;
  }

  private hideMole(index: number) {
    const hole = this.holes[index];
    if (!hole) return;
    hole.classList.remove('up');
    if (this.activeIndex === index) this.activeIndex = null;
  }

  private onHoleClick(index: number) {
    if (!this.playing || this.destroyed || this.walking) return;
    if (index !== this.activeIndex) return;

    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }

    const value = this.activeValue;
    this.score += value;
    this.hideMole(index);

    const hole = this.holes[index];
    if (hole) {
      hole.classList.remove('hit');
      void hole.offsetWidth; // restart animation
      hole.classList.add('hit');
      this.spawnFloat(hole, `+${value}`);
      this.swingHammer(hole);
      window.setTimeout(() => hole.classList.remove('hit'), 240);
    }

    if (value === 3) soundFX.playSuccess();
    else soundFX.playPop();

    this.updateHUD();
    this.scheduleSpawn(this.cfg.spawnGap);
  }

  private spawnFloat(hole: HTMLElement, text: string) {
    const float = document.createElement('span');
    float.className = 'wam-float';
    float.textContent = text;
    hole.appendChild(float);
    const id = window.setTimeout(() => {
      this.floatTimers.delete(id);
      float.remove();
    }, 620);
    this.floatTimers.add(id);
  }

  private swingHammer(hole: HTMLElement) {
    const fx = document.getElementById('wam-fx');
    if (!fx) return;
    const holeRect = hole.getBoundingClientRect();
    const fxRect = fx.getBoundingClientRect();
    const cx = holeRect.left + holeRect.width / 2 - fxRect.left;
    const cy = holeRect.top + holeRect.height * 0.42 - fxRect.top;

    const ring = document.createElement('div');
    ring.className = 'wam-impact';
    ring.style.left = `${cx}px`;
    ring.style.top = `${cy}px`;
    fx.appendChild(ring);
    const ringTimer = window.setTimeout(() => ring.remove(), 480);
    this.floatTimers.add(ringTimer);

    for (let i = 0; i < 8; i++) {
      const spark = document.createElement('div');
      spark.className = 'wam-spark';
      const ang = (Math.PI * 2 * i) / 8;
      const dist = 38 + Math.random() * 26;
      spark.style.left = `${cx}px`;
      spark.style.top = `${cy}px`;
      spark.style.setProperty('--dx', `${Math.round(Math.cos(ang) * dist)}px`);
      spark.style.setProperty('--dy', `${Math.round(Math.sin(ang) * dist)}px`);
      fx.appendChild(spark);
      const sparkTimer = window.setTimeout(() => spark.remove(), 520);
      this.floatTimers.add(sparkTimer);
    }

    const pow = document.createElement('div');
    pow.className = 'wam-pow';
    const words = ['POW!', 'BONK!', 'WHACK!', 'BOP!'];
    pow.textContent = words[Math.floor(Math.random() * words.length)];
    pow.style.left = `${cx}px`;
    pow.style.top = `${cy}px`;
    fx.appendChild(pow);
    const powTimer = window.setTimeout(() => pow.remove(), 520);
    this.floatTimers.add(powTimer);

    const hammer = document.createElement('div');
    hammer.className = 'wam-hammer';
    hammer.innerHTML = '<div class="wam-hammer-head"></div><div class="wam-hammer-handle"></div>';
    hammer.style.left = `${cx - 33}px`;
    hammer.style.top = `${cy - 58}px`;
    fx.appendChild(hammer);
    requestAnimationFrame(() => hammer.classList.add('smack'));
    const hammerTimer = window.setTimeout(() => hammer.remove(), 470);
    this.floatTimers.add(hammerTimer);
  }

  private finishLevel() {
    this.playing = false;
    this.stop();
    if (this.activeIndex !== null) this.hideMole(this.activeIndex);

    if (this.score > this.best) this.best = this.score;
    this.updateHUD();

    const target = Math.ceil(this.spawnedValue * WAM_PASS_RATIO);
    const passed = this.spawnedValue > 0 && this.score >= target;

    if (passed && this.level < WAM_LEVELS.length) {
      soundFX.playSuccess();
      this.showBanner(`⭐ Level ${this.level} cleared!`);
      this.setGuide(`Great job! Next up — Level ${this.level + 1}.`);
      this.levelAdvanceTimer = window.setTimeout(() => {
        this.levelAdvanceTimer = null;
        if (this.destroyed) return;
        this.startLevel(this.level + 1);
      }, 1900);
    } else if (passed) {
      soundFX.playSuccess();
      kidsGamification.addStamp('whackamole');
      launchFireworks();
      showVictoryOverlay('You Win!', `All ${WAM_LEVELS.length} levels cleared — ${this.score} points!`);
      this.showBanner(`🏆 All ${WAM_LEVELS.length} levels cleared — ${this.score} points!`);
      this.setGuide('You cleared every level! Tap 🔁 New Game to play again.');
    } else {
      soundFX.playDrum();
      this.showBanner(`Level ${this.level} failed — needed ${target} pts`);
      this.setGuide(`You scored ${this.score} of ${target} needed. Tap 🔁 New Game to retry.`);
    }
  }

  private updateHUD() {
    const level = document.getElementById('wam-level');
    const score = document.getElementById('wam-score');
    const goal = document.getElementById('wam-goal');
    const time = document.getElementById('wam-time');
    const best = document.getElementById('wam-best');
    if (level) level.textContent = `${this.level}/${WAM_LEVELS.length}`;
    if (score) score.textContent = `${this.score}`;
    if (goal) goal.textContent = `${Math.ceil(this.spawnedValue * WAM_PASS_RATIO)}`;
    if (time) time.textContent = `${Math.max(0, this.timeLeft)}s`;
    if (best) best.textContent = `${this.best}`;
  }

  private setGuide(text: string) {
    const guide = document.getElementById('wam-guide-text');
    if (guide) guide.textContent = text;
  }

  private showBanner(text: string) {
    const banner = document.getElementById('wam-banner');
    const pill = document.getElementById('wam-banner-pill');
    if (banner && pill) {
      pill.textContent = text;
      banner.classList.remove('opacity-0');
      banner.classList.add('opacity-100');
      const id = window.setTimeout(() => {
        this.floatTimers.delete(id);
        banner.classList.remove('opacity-100');
        banner.classList.add('opacity-0');
      }, 1600);
      this.floatTimers.add(id);
    }
  }

  private hideBanner() {
    const banner = document.getElementById('wam-banner');
    if (banner) {
      banner.classList.remove('opacity-100');
      banner.classList.add('opacity-0');
    }
  }

  private stop() {
    this.cancelGoldenWalk();
    if (this.spawnTimer !== null) {
      clearTimeout(this.spawnTimer);
      this.spawnTimer = null;
    }
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.countdownId !== null) {
      clearInterval(this.countdownId);
      this.countdownId = null;
    }
    if (this.levelAdvanceTimer !== null) {
      clearTimeout(this.levelAdvanceTimer);
      this.levelAdvanceTimer = null;
    }
  }

  destroy() {
    this.destroyed = true;
    this.playing = false;
    this.stop();
    this.cancelGoldenWalk();
    this.floatTimers.forEach((id) => clearTimeout(id));
    this.floatTimers.clear();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }
}
