import confetti from 'canvas-confetti';
import { soundFX } from '../audio';
import { kidsGamification, launchFireworks, showVictoryOverlay } from '../gamification';

// Kid-friendly plush dolls for the crane game (인형뽑기)
const DOLL_EMOJI = ['🧸', '🐯', '🐰', '🐻', '🐼', '🦊', '🐨', '🐹', '🐣', '🦄'];

interface Doll {
  emoji: string;
  x: number; // horizontal centre, percent of cabinet width
  bottom: number; // distance from cabinet floor, percent
  caught: boolean;
  el: HTMLElement;
}

export class ClawMachineEngine {
  private container: HTMLElement;

  private dolls: Doll[] = [];
  private clawX = 50;
  private held: Doll | null = null;
  private busy = false;
  private playing = false;
  private caught = 0;
  private tries = 0;

  private moveTimer: number | null = null;
  private timers = new Set<number>();
  private destroyed = false;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  private readonly CLAW_LEFT_LIMIT = 8;
  private readonly CLAW_RIGHT_LIMIT = 92;
  private readonly CLAW_TOP_REST = 6;
  private readonly CLAW_TOP_GRAB = 58;
  private readonly CHUTE_X = 88;
  private readonly MOVE_STEP = 3.5;
  private readonly GRAB_RADIUS = 7;

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.bindControls();
    this.startGame();
  }

  private initDOM() {
    this.container.innerHTML = `
      <style>
        #cm-claw {
          transition: left 0.12s linear, top 0.55s cubic-bezier(0.34, 1.2, 0.5, 1);
        }
        .cm-doll { transition: transform 0.15s ease, opacity 0.2s ease; }
        .cm-doll:hover { transform: translateX(-50%) scale(1.08) rotate(-3deg); }
        @keyframes cm-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
        .cm-doll-inner { animation: cm-bob 2.4s ease-in-out infinite; display: inline-block; }
        #cm-machine { box-shadow: inset 0 0 60px rgba(59, 130, 246, 0.18); }
        .cm-glass {
          background:
            linear-gradient(115deg, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0) 28%),
            linear-gradient(160deg, #dbeafe 0%, #e0f2fe 45%, #fce7f3 100%);
        }
      </style>

      <div id="cm-wrapper" class="relative w-full h-full bg-gradient-to-br from-sky-100 via-white to-pink-100 rounded-3xl overflow-hidden select-none font-sans">
        <div class="absolute inset-0 flex flex-col p-3 md:p-5">

          <!-- Header -->
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-pink-300 shadow-xl">
              <span class="text-3xl animate-float">🧸</span>
              <div>
                <h3 class="font-jua text-lg text-pink-950 tracking-wide">CRANE GAME</h3>
                <div class="text-xs text-pink-700 font-bold">인형뽑기 • Grab the plush dolls!</div>
              </div>
            </div>

            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-slate-200 shadow-xl">
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Dolls</span>
                <span id="cm-caught" class="font-jua text-2xl text-slate-900 leading-none">0</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Tries</span>
                <span id="cm-tries" class="font-jua text-2xl text-slate-900 leading-none">0</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Left</span>
                <span id="cm-left-count" class="font-jua text-2xl text-pink-600 leading-none">0</span>
              </div>
            </div>
          </div>

          <!-- Machine cabinet -->
          <div id="cm-machine" class="relative flex-1 my-2 rounded-3xl overflow-hidden border-8 border-rose-300">
            <div class="cm-glass absolute inset-0"></div>

            <!-- Top rail -->
            <div class="absolute top-[4%] left-[6%] right-[6%] h-2.5 bg-slate-400/80 rounded-full shadow-inner"></div>
            <div class="absolute top-[2%] left-1/2 -translate-x-1/2 font-jua text-sm md:text-base text-rose-500/80 tracking-widest">인 형 뽑 기</div>

            <!-- Claw -->
            <div id="cm-claw" class="absolute z-20" style="left: 50%; top: 6%; transform: translateX(-50%);">
              <div class="flex flex-col items-center">
                <div class="w-[3px] h-8 md:h-10 bg-slate-500"></div>
                <div class="relative w-11 h-8">
                  <div class="absolute left-0 top-0 w-1.5 h-7 bg-slate-500 rounded-full origin-top rotate-[26deg]"></div>
                  <div class="absolute right-0 top-0 w-1.5 h-7 bg-slate-500 rounded-full origin-top -rotate-[26deg]"></div>
                  <div class="absolute left-1/2 -translate-x-1/2 top-0 w-8 h-2.5 bg-slate-600 rounded-md"></div>
                </div>
                <div id="cm-held" class="text-3xl md:text-4xl leading-none -mt-1"></div>
              </div>
            </div>

            <!-- Dolls get injected here -->
            <div id="cm-dolls" class="absolute inset-0"></div>

            <!-- Prize chute -->
            <div class="absolute right-[3%] bottom-[5%] w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-slate-800/85 border-4 border-slate-600 flex flex-col items-center justify-center shadow-lg z-10">
              <span class="text-2xl md:text-3xl">🎁</span>
              <span class="text-[9px] font-jua text-amber-200 leading-none mt-0.5">PRIZE</span>
            </div>

            <!-- Floor -->
            <div class="absolute bottom-0 left-0 right-0 h-[7%] bg-gradient-to-t from-rose-300/70 to-transparent"></div>
          </div>

          <!-- Controls -->
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2">
              <button id="cm-left" class="w-14 h-14 md:w-16 md:h-16 bg-gradient-to-b from-sky-400 to-blue-600 active:scale-95 text-white text-2xl font-black rounded-2xl shadow-lg border-b-4 border-blue-800 select-none touch-none">◀</button>
              <button id="cm-drop" class="px-6 h-14 md:h-16 bg-gradient-to-b from-rose-400 to-pink-600 active:scale-95 text-white font-jua text-xl rounded-2xl shadow-lg border-b-4 border-pink-800">⬇ DROP</button>
              <button id="cm-right" class="w-14 h-14 md:w-16 md:h-16 bg-gradient-to-b from-sky-400 to-blue-600 active:scale-95 text-white text-2xl font-black rounded-2xl shadow-lg border-b-4 border-blue-800 select-none touch-none">▶</button>
            </div>

            <div class="flex items-center gap-2">
              <div class="bg-white/90 backdrop-blur-md px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs text-slate-700 shadow-xl flex items-center gap-2">
                <span class="text-pink-500 text-base">🕹️</span>
                <span id="cm-guide-text">Line up the claw, then DROP!</span>
              </div>
              <button id="cm-restart" class="px-4 py-2.5 bg-gradient-to-r from-violet-500 to-purple-600 active:scale-95 text-white font-jua rounded-2xl shadow-lg border-b-4 border-purple-800 transition">
                🔁 New Game
              </button>
            </div>
          </div>
        </div>

        <!-- Banner -->
        <div id="cm-banner" class="absolute top-20 left-1/2 transform -translate-x-1/2 pointer-events-none opacity-0 transition-opacity duration-300 text-center z-30">
          <div id="cm-banner-pill" class="bg-gradient-to-r from-pink-500 to-rose-600 text-white font-jua text-2xl md:text-3xl px-8 py-3 rounded-3xl shadow-2xl border-2 border-pink-200">
            Nice!
          </div>
        </div>
      </div>
    `;
  }

  private bindControls() {
    const left = document.getElementById('cm-left');
    const right = document.getElementById('cm-right');
    const drop = document.getElementById('cm-drop');
    const restart = document.getElementById('cm-restart');

    const beginMove = (dir: number) => {
      if (!this.playing || this.busy) return;
      this.stopMove();
      this.moveStep(dir);
      this.moveTimer = window.setInterval(() => this.moveStep(dir), 65);
    };

    left?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      beginMove(-1);
    });
    right?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      beginMove(1);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => {
      left?.addEventListener(ev, () => this.stopMove());
      right?.addEventListener(ev, () => this.stopMove());
    });

    drop?.addEventListener('click', () => {
      void this.drop();
    });
    restart?.addEventListener('click', () => {
      soundFX.playPop();
      this.startGame();
    });

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.playing) return;
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        this.moveStep(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        this.moveStep(1);
      } else if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        void this.drop();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  private startGame() {
    this.stopMove();
    this.playing = true;
    this.busy = false;
    this.clawX = 50;
    this.held = null;
    this.caught = 0;
    this.tries = 0;

    const heldEl = document.getElementById('cm-held');
    if (heldEl) heldEl.textContent = '';
    const claw = document.getElementById('cm-claw');
    if (claw) {
      claw.style.left = '50%';
      claw.style.top = `${this.CLAW_TOP_REST}%`;
    }

    this.buildDolls();
    this.updateHUD();
    this.setGuide('Line up the claw, then press DROP!');
    this.hideBanner();
  }

  private buildDolls() {
    const layer = document.getElementById('cm-dolls');
    if (!layer) return;
    layer.innerHTML = '';
    this.dolls = [];

    const count = 8;
    const pool = [...DOLL_EMOJI].sort(() => Math.random() - 0.5).slice(0, count);
    const spreadStart = 11;
    const spreadEnd = 80;
    const step = count > 1 ? (spreadEnd - spreadStart) / (count - 1) : 0;

    pool.forEach((emoji, i) => {
      const jitter = (Math.random() - 0.5) * 4;
      const x = Math.max(this.CLAW_LEFT_LIMIT + 2, Math.min(spreadEnd, spreadStart + step * i + jitter));
      const bottom = 9 + Math.random() * 5 + (i % 2 === 0 ? 0 : 9);

      const el = document.createElement('div');
      el.className = 'cm-doll absolute z-10 text-4xl md:text-5xl';
      el.style.left = `${x}%`;
      el.style.bottom = `${bottom}%`;
      el.style.transform = 'translateX(-50%)';
      el.innerHTML = `<span class="cm-doll-inner" style="animation-delay: ${(Math.random() * 2).toFixed(2)}s">${emoji}</span>`;
      layer.appendChild(el);

      this.dolls.push({ emoji, x, bottom, caught: false, el });
    });
  }

  private moveStep(dir: number) {
    if (!this.playing || this.busy) return;
    const next = Math.min(this.CLAW_RIGHT_LIMIT, Math.max(this.CLAW_LEFT_LIMIT, this.clawX + dir * this.MOVE_STEP));
    if (next === this.clawX) return;
    this.clawX = next;
    this.renderClaw();
  }

  private stopMove() {
    if (this.moveTimer !== null) {
      clearInterval(this.moveTimer);
      this.moveTimer = null;
    }
  }

  private renderClaw() {
    const claw = document.getElementById('cm-claw');
    if (claw) claw.style.left = `${this.clawX}%`;
  }

  private async drop() {
    if (!this.playing || this.busy) return;
    this.busy = true;
    this.tries++;
    this.updateHUD();
    soundFX.playDrum();

    const claw = document.getElementById('cm-claw');
    const heldEl = document.getElementById('cm-held');
    if (!claw || !heldEl) {
      this.busy = false;
      return;
    }

    // Lower the claw
    claw.style.top = `${this.CLAW_TOP_GRAB}%`;
    await this.wait(620);
    if (this.destroyed) return;

    // Closest uncaught doll under the claw
    let target: Doll | null = null;
    let best = Infinity;
    for (const d of this.dolls) {
      if (d.caught) continue;
      const dist = Math.abs(d.x - this.clawX);
      if (dist < best) {
        best = dist;
        target = d;
      }
    }

    const grabbed = target !== null && best <= this.GRAB_RADIUS;

    if (grabbed && target) {
      this.held = target;
      target.el.style.visibility = 'hidden';
      heldEl.textContent = target.emoji;
      soundFX.playPop();
      await this.wait(200);
      if (this.destroyed) return;
    }

    // Raise the claw
    claw.style.top = `${this.CLAW_TOP_REST}%`;
    await this.wait(620);
    if (this.destroyed) return;

    if (grabbed && this.held) {
      // Carry the doll to the prize chute
      this.clawX = this.CHUTE_X;
      this.renderClaw();
      await this.wait(520);
      if (this.destroyed) return;

      const won = this.held;
      won.caught = true;
      won.el.remove();
      heldEl.textContent = '';
      this.held = null;
      this.caught++;

      this.updateHUD();
      soundFX.playSuccess();
      this.showBanner(`You caught a ${won.emoji} doll! 📦`);
      confetti({
        particleCount: 40,
        spread: 60,
        origin: { x: 0.85, y: 0.7 },
        colors: ['#e11d48', '#2563eb', '#eab308', '#ffffff', '#1e293b']
      });

      if (this.caught >= this.dolls.length) {
        this.win();
        this.busy = false;
        return;
      }

      // Return the claw to the middle and set the next guide
      this.clawX = 50;
      this.renderClaw();
      this.setGuide(`Dolls caught: ${this.caught}. Keep going!`);
    } else {
      this.showBanner('So close! Try again 🐯');
      this.setGuide('Almost! Line the claw up more carefully.');
    }

    await this.wait(260);
    this.busy = false;
  }

  private win() {
    this.playing = false;
    this.stopMove();
    kidsGamification.addStamp('clawmachine');
    launchFireworks();
    showVictoryOverlay('You Win!', 'You caught every doll!');
    this.showBanner('🏆 You caught every doll!');
    this.setGuide('Amazing! Tap 🔁 New Game to play again!');
  }

  private updateHUD() {
    const caught = document.getElementById('cm-caught');
    const tries = document.getElementById('cm-tries');
    const left = document.getElementById('cm-left-count');
    if (caught) caught.textContent = `${this.caught}`;
    if (tries) tries.textContent = `${this.tries}`;
    if (left) left.textContent = `${Math.max(0, this.dolls.length - this.caught)}`;
  }

  private setGuide(text: string) {
    const guide = document.getElementById('cm-guide-text');
    if (guide) guide.textContent = text;
  }

  private showBanner(text: string) {
    const banner = document.getElementById('cm-banner');
    const pill = document.getElementById('cm-banner-pill');
    if (banner && pill) {
      pill.textContent = text;
      banner.classList.remove('opacity-0');
      banner.classList.add('opacity-100');
      this.schedule(() => {
        banner.classList.remove('opacity-100');
        banner.classList.add('opacity-0');
      }, 1500);
    }
  }

  private hideBanner() {
    const banner = document.getElementById('cm-banner');
    if (banner) {
      banner.classList.remove('opacity-100');
      banner.classList.add('opacity-0');
    }
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.schedule(resolve, ms);
    });
  }

  private schedule(fn: () => void, ms: number) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  destroy() {
    this.destroyed = true;
    this.playing = false;
    this.stopMove();
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.clear();
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
  }
}
