import confetti from 'canvas-confetti';
import { soundFX } from '../audio';
import { kidsGamification } from '../gamification';

const HOLE_COUNT = 9;
const GAME_SECONDS = 30;

export class WhackAMoleEngine {
  private container: HTMLElement;

  private holes: HTMLElement[] = [];
  private activeIndex: number | null = null;
  private activeValue = 1;

  private score = 0;
  private best = 0;
  private timeLeft = GAME_SECONDS;
  private playing = false;
  private destroyed = false;

  private spawnTimer: number | null = null;
  private hideTimer: number | null = null;
  private countdownId: number | null = null;
  private floatTimers = new Set<number>();
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.bindControls();
    this.buildHoles();
    this.startGame();
  }

  private initDOM() {
    this.container.innerHTML = `
      <style>
        .wam-hole {
          position: relative; overflow: hidden;
          border-radius: 9999px;
          background: radial-gradient(circle at 50% 34%, #78350f 0%, #451a03 78%);
          box-shadow: inset 0 8px 16px rgba(0,0,0,0.6), 0 4px 0 #78350f;
          border: 4px solid #92400e;
        }
        .wam-hole .wam-mole {
          position: absolute; inset: 0;
          display: flex; align-items: center; justify-content: center;
          font-size: var(--wam-emoji, 3rem); line-height: 1;
          transform: scale(0); transition: transform 0.12s ease-out;
          will-change: transform;
        }
        .wam-hole.up .wam-mole { transform: scale(1); }
        .wam-hole.hit { animation: wam-hit 0.22s ease; }
        .wam-mole.golden { filter: drop-shadow(0 0 10px #fbbf24); }
        .wam-float {
          position: absolute; left: 50%; top: 20%;
          transform: translateX(-50%);
          font-family: 'Jua', sans-serif; font-weight: 800;
          color: #fde68a; text-shadow: 0 2px 3px rgba(0,0,0,0.6);
          pointer-events: none; animation: wam-float 0.6s ease-out forwards;
        }
        @keyframes wam-hit { 50% { transform: scale(1.1); } }
        @keyframes wam-float {
          from { opacity: 1; transform: translate(-50%, 0); }
          to { opacity: 0; transform: translate(-50%, -34px); }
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
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Score</span>
                <span id="wam-score" class="font-jua text-2xl text-emerald-600 leading-none">0</span>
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
            <div id="wam-board" class="grid grid-cols-3 gap-2 md:gap-4"></div>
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
    board.style.gridTemplateColumns = 'repeat(3, 1fr)';
    board.style.gridTemplateRows = 'repeat(3, 1fr)';
    this.holes = [];

    for (let i = 0; i < HOLE_COUNT; i++) {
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
    const size = Math.max(200, Math.min(w, h, 560));
    board.style.width = `${size}px`;
    board.style.height = `${size}px`;
    board.style.setProperty('--wam-emoji', `${Math.round((size / 3) * 0.46)}px`);
  }

  private startGame() {
    this.stop();
    this.playing = true;
    this.score = 0;
    this.timeLeft = GAME_SECONDS;
    this.activeIndex = null;

    this.holes.forEach((hole) => {
      hole.classList.remove('up', 'hit', 'golden');
      const mole = hole.querySelector('.wam-mole');
      if (mole) {
        mole.textContent = '';
        mole.classList.remove('golden');
      }
    });

    this.updateHUD();
    this.setGuide('Tap the moles before they hide!');
    this.hideBanner();

    this.scheduleSpawn(600);
    this.countdownId = window.setInterval(() => {
      if (!this.playing) return;
      this.timeLeft--;
      this.updateHUD();
      if (this.timeLeft <= 0) this.endGame();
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
    if (!this.playing || this.destroyed) return;
    if (this.activeIndex !== null) this.hideMole(this.activeIndex);

    const options: number[] = [];
    for (let i = 0; i < HOLE_COUNT; i++) {
      if (i !== this.activeIndex) options.push(i);
    }
    if (options.length === 0) return;

    const index = options[Math.floor(Math.random() * options.length)];
    const golden = Math.random() < 0.18;
    this.activeValue = golden ? 3 : 1;
    this.showMole(index, golden);

    const upTime = Math.max(480, 1050 - this.score * 10);
    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = null;
      this.hideMole(index);
      this.scheduleSpawn(200);
    }, upTime);
  }

  private showMole(index: number, golden: boolean) {
    const hole = this.holes[index];
    if (!hole) return;
    this.activeIndex = index;
    const mole = hole.querySelector('.wam-mole');
    if (mole) {
      mole.textContent = golden ? '🌟' : '🐹';
      mole.classList.toggle('golden', golden);
    }
    hole.classList.add('up');
  }

  private hideMole(index: number) {
    const hole = this.holes[index];
    if (!hole) return;
    hole.classList.remove('up');
    if (this.activeIndex === index) this.activeIndex = null;
  }

  private onHoleClick(index: number) {
    if (!this.playing || this.destroyed) return;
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
      window.setTimeout(() => hole.classList.remove('hit'), 240);
    }

    if (value === 3) soundFX.playSuccess();
    else soundFX.playPop();

    this.updateHUD();
    this.scheduleSpawn(170);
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

  private endGame() {
    this.playing = false;
    this.stop();
    if (this.activeIndex !== null) this.hideMole(this.activeIndex);

    if (this.score > this.best) this.best = this.score;
    this.updateHUD();

    if (this.score >= 10) {
      soundFX.playSuccess();
      kidsGamification.addStamp('whackamole');
      confetti({
        particleCount: 150,
        spread: 95,
        origin: { y: 0.5 },
        colors: ['#e11d48', '#2563eb', '#eab308', '#ffffff', '#1e293b']
      });
      this.showBanner(`🏆 Great job — ${this.score} points!`);
      this.setGuide('You are a mole-whacking star! Tap 🔁 New Game to play again.');
    } else {
      soundFX.playDrum();
      this.showBanner(`⏰ Time's up — ${this.score} points!`);
      this.setGuide('Good try! Tap 🔁 New Game and beat your score.');
    }
  }

  private updateHUD() {
    const score = document.getElementById('wam-score');
    const time = document.getElementById('wam-time');
    const best = document.getElementById('wam-best');
    if (score) score.textContent = `${this.score}`;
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
  }

  destroy() {
    this.destroyed = true;
    this.playing = false;
    this.stop();
    this.floatTimers.forEach((id) => clearTimeout(id));
    this.floatTimers.clear();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }
}
