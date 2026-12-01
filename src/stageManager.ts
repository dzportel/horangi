import type { FolkGameDef } from './gamesData';
import { soundFX } from './audio';
import { kidsGamification } from './gamification';

interface GameEngine {
  destroy?: () => void;
}

export class GameStageManager {
  private container: HTMLElement;
  private currentGame: FolkGameDef | null = null;
  private activeEngine: GameEngine | null = null;
  private loadToken: number = 0;
  private onExitCallback: () => void;

  constructor(container: HTMLElement, onExitCallback: () => void) {
    this.container = container;
    this.onExitCallback = onExitCallback;
    this.setupKeyboardGuard();
  }

  // Prevent Space / Arrow keys from scrolling the webpage while in game
  private setupKeyboardGuard() {
    const keysToBlock = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.currentGame && keysToBlock.includes(e.code)) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
  }

  loadGame(game: FolkGameDef) {
    this.currentGame = game;
    soundFX.playDrum();

    this.container.innerHTML = `
      <div class="relative w-full h-full bg-gradient-to-b from-amber-100 to-amber-200 flex flex-col items-center justify-between p-3 md:p-4 rounded-3xl shadow-2xl border-4 border-amber-300 overflow-hidden">
        
        <!-- Top Game Header Bar -->
        <div class="w-full flex items-center justify-between bg-white/95 backdrop-blur-md px-4 md:px-6 py-2.5 rounded-2xl shadow-md border-2 border-amber-200">
          <div class="flex items-center gap-3">
            <span class="text-3xl">${game.icon}</span>
            <div>
              <h2 class="font-jua text-xl md:text-2xl text-slate-800 leading-tight">${game.title}</h2>
              <p class="text-xs text-amber-700 font-medium">${game.subtitle}</p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button id="btn-sound-toggle" class="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 rounded-xl text-amber-900 font-bold transition flex items-center gap-1.5 text-xs md:text-sm">
              🔊 Sound: On
            </button>
            <button id="btn-fullscreen-toggle" class="px-3 py-1.5 bg-blue-100 hover:bg-blue-200 rounded-xl text-blue-900 font-bold transition flex items-center gap-1.5 text-xs md:text-sm">
              ⛶ Fullscreen
            </button>
            <button id="btn-exit-game" class="px-4 py-1.5 bg-rose-500 hover:bg-rose-600 active:scale-95 text-white font-jua rounded-xl text-sm md:text-base shadow transition flex items-center gap-1">
              Back to Village 🏡
            </button>
          </div>
        </div>

        <!-- Interactive Canvas Stage Area (Where Engine is Injected) -->
        <div id="game-engine-viewport" class="relative flex-1 w-full flex items-center justify-center my-2 rounded-2xl overflow-hidden min-h-[460px]">
          <!-- Active Engine mounts here -->
        </div>

        <!-- Bottom Kid Encouragement Strip -->
        <div class="w-full bg-amber-50/90 py-1.5 px-4 rounded-xl text-center text-xs text-amber-800 font-medium flex items-center justify-center gap-2 border border-amber-200">
          <span>Tiger Mascot: "Take your time, you got this! Let’s have fun!" 🐯</span>
        </div>
      </div>
    `;

    this.bindEvents();
    void this.mountEngine(game);
  }

  private async mountEngine(game: FolkGameDef) {
    const viewport = document.getElementById('game-engine-viewport');
    if (!viewport) return;

    if (this.activeEngine?.destroy) {
      this.activeEngine.destroy();
      this.activeEngine = null;
    }

    const token = ++this.loadToken;

    try {
      if (game.id === 'yutnori') {
        const { YutNori3DGameEngine } = await import('./games/yutnori3DEngine');
        if (token !== this.loadToken) return;
        this.activeEngine = new YutNori3DGameEngine(viewport);
      } else if (game.id === 'tuho') {
        const { TuhoPalaceArcherEngine } = await import('./games/tuhoPalaceArcherEngine');
        if (token !== this.loadToken) return;
        this.activeEngine = new TuhoPalaceArcherEngine(viewport);
      } else if (game.id === 'memorymatch') {
        const { MemoryMatchEngine } = await import('./games/memoryMatchEngine');
        if (token !== this.loadToken) return;
        this.activeEngine = new MemoryMatchEngine(viewport);
      } else if (game.id === 'clawmachine') {
        const { ClawMachineEngine } = await import('./games/clawMachineEngine');
        if (token !== this.loadToken) return;
        this.activeEngine = new ClawMachineEngine(viewport);
      } else if (game.id === 'omok') {
        const { OmokEngine } = await import('./games/omokEngine');
        if (token !== this.loadToken) return;
        this.activeEngine = new OmokEngine(viewport);
      } else if (game.id === 'whackamole') {
        const { WhackAMoleEngine } = await import('./games/whackAMoleEngine');
        if (token !== this.loadToken) return;
        this.activeEngine = new WhackAMoleEngine(viewport);
      } else if (game.id === 'wiggleworm') {
        const { WiggleWormEngine } = await import('./games/wiggleWormEngine');
        if (token !== this.loadToken) return;
        this.activeEngine = new WiggleWormEngine(viewport);
      } else {
        // Fallback for other mini-games
        viewport.innerHTML = `
          <div class="text-center p-6 max-w-lg bg-white/95 rounded-3xl shadow-xl border-4 border-amber-400">
            <div class="text-6xl mb-3 animate-float">${game.icon}</div>
            <h3 class="font-jua text-2xl text-slate-800 mb-1">${game.title}</h3>
            <span class="inline-block bg-amber-100 text-amber-800 text-xs px-2.5 py-0.5 rounded-full font-bold mb-3">${game.koreanName}</span>
            <p class="text-slate-600 text-sm mb-4 leading-relaxed">${game.description}</p>

            <button id="btn-stamp-action" class="w-full py-4 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 active:scale-95 text-white font-jua text-2xl rounded-2xl shadow-lg border-b-4 border-orange-700 transition">
              🌟 Collect Practice Stamp!
            </button>
          </div>
        `;
        document.getElementById('btn-stamp-action')?.addEventListener('click', () => {
          kidsGamification.addStamp(game.id);
        });
      }
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error('Failed to load game engine:', err);
      viewport.innerHTML = `
        <div class="text-center p-6 text-amber-900 font-jua">
          <div class="text-5xl mb-2">😵</div>
          <p>Oops! The game could not load. Please try again.</p>
        </div>
      `;
    }
  }

  private bindEvents() {
    const exitBtn = document.getElementById('btn-exit-game');
    exitBtn?.addEventListener('click', () => {
      soundFX.playPop();
      this.closeGame();
    });

    const fullscreenBtn = document.getElementById('btn-fullscreen-toggle');
    fullscreenBtn?.addEventListener('click', () => {
      soundFX.playPop();
      if (!document.fullscreenElement) {
        this.container.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    const soundBtn = document.getElementById('btn-sound-toggle');
    soundBtn?.addEventListener('click', () => {
      soundFX.enabled = !soundFX.enabled;
      if (soundBtn) {
        soundBtn.textContent = soundFX.enabled ? '🔊 Sound: On' : '🔈 Sound: Off';
      }
    });
  }

  closeGame() {
    this.loadToken++;
    if (this.activeEngine?.destroy) {
      this.activeEngine.destroy();
      this.activeEngine = null;
    }
    this.currentGame = null;
    this.container.innerHTML = '';
    this.onExitCallback();
  }
}
