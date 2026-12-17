import { soundFX } from '../audio';
import { kidsGamification, launchFireworks, showVictoryOverlay } from '../gamification';
import { net } from '../netManager';

const FOLK_EMOJI = ['🐯', '🐰', '🎲', '🎯', '🏮', '🥁', '🪁', '🍡', '🐢', '☀️', '🌸', '🥢'];

const MM_LEVELS = [
  { pairs: 6, cols: 4, seconds: 60 },
  { pairs: 8, cols: 4, seconds: 80 },
  { pairs: 10, cols: 5, seconds: 100 },
  { pairs: 12, cols: 6, seconds: 110 },
] as const;

interface Card {
  emoji: string;
  flipped: boolean;
  matched: boolean;
  el: HTMLElement;
}

export class MemoryMatchEngine {
  private container: HTMLElement;
  private cards: Card[] = [];
  private firstPick: Card | null = null;
  private lockBoard = false;
  private moves = 0;
  private matchedPairs = 0;
  private totalPairs = 6;
  private timeLeft = 60;
  private timerId: number | null = null;
  private playing = false;
  private bestMoves: number | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private level = 1;
  private cols = 4;
  private advanceTimer: number | null = null;
  private destroyed = false;

  // Online duel state
  private mode: 'solo' | 'host' | 'guest' = 'solo';
  private isMyTurn = true;
  private pairsByHost = 0;
  private pairsByGuest = 0;
  private hostedRoom = '';

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.bindControls();
    this.showSetup();
  }

  private initDOM() {
    this.container.innerHTML = `
      <style>
        .mm-card { perspective: 600px; }
        .mm-card-inner {
          position: relative; width: 100%; height: 100%;
          transform-style: preserve-3d; transition: transform 0.35s;
          cursor: pointer;
        }
        .mm-card.flipped .mm-card-inner { transform: rotateY(180deg); }
        .mm-face {
          position: absolute; inset: 0; backface-visibility: hidden;
          display: flex; align-items: center; justify-content: center;
          border-radius: 1rem;
        }
        .mm-back {
          background: linear-gradient(135deg, #7c3aed, #a855f7);
          border: 3px solid #c4b5fd; font-size: calc(var(--mm-emoji, 2.4rem) * 0.62);
        }
        .mm-front {
          background: #fffbeb; border: 3px solid #fcd34d;
          transform: rotateY(180deg); font-size: var(--mm-emoji, 2.4rem);
        }
        .mm-card.matched .mm-front { background: #dcfce7; border-color: #4ade80; }
        .mm-card.matched { animation: mm-pop 0.4s; }
        @keyframes mm-pop { 0% { transform: scale(1); } 50% { transform: scale(1.15); } 100% { transform: scale(1); } }
      </style>
      <div id="mm-wrapper" class="relative w-full h-full bg-violet-50 rounded-3xl overflow-hidden select-none font-sans">
        <div class="absolute inset-0 flex flex-col p-3 md:p-5">

          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-violet-300 shadow-xl">
              <span class="text-3xl animate-float">🃏</span>
              <div>
                <h3 class="font-jua text-lg text-violet-950 tracking-wide">FOLK MEMORY MATCH</h3>
                <div class="text-xs text-violet-700 font-bold">Tea House Steps • ${MM_LEVELS.length} levels — find all the pairs!</div>
              </div>
            </div>

            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-slate-200 shadow-xl">
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Level</span>
                <span id="mm-level" class="font-jua text-2xl text-violet-600 leading-none">1/${MM_LEVELS.length}</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Pairs</span>
                <span id="mm-pairs" class="font-jua text-2xl text-slate-900 leading-none">0/${this.totalPairs}</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Flips</span>
                <span id="mm-moves" class="font-jua text-2xl text-slate-900 leading-none">0</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Time</span>
                <span id="mm-timer" class="font-jua text-2xl text-slate-900 leading-none">60s</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Best</span>
                <span id="mm-best" class="font-jua text-2xl text-emerald-600 leading-none">—</span>
              </div>
            </div>
          </div>

          <div id="mm-board" class="flex-1 min-h-0 flex items-center justify-center py-3 overflow-hidden">
            <div id="mm-grid" class="grid gap-2 md:gap-3"></div>
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="bg-white/90 backdrop-blur-md px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs text-slate-700 shadow-xl flex items-center gap-2">
              <span class="text-violet-500 text-base">🧠</span>
              <span id="mm-guide-text">Tap Start Adventure to play ${MM_LEVELS.length} levels!</span>
            </div>
            <button id="btn-mm-restart" class="px-5 py-2.5 bg-gradient-to-r from-violet-500 to-purple-600 hover:from-violet-600 active:scale-95 text-white font-jua rounded-2xl shadow-lg border-b-4 border-purple-800 transition">
              🔁 New Game
            </button>
          </div>
        </div>

        <div id="mm-banner" class="absolute top-20 left-1/2 transform -translate-x-1/2 pointer-events-none opacity-0 transition-opacity duration-300 text-center z-30">
          <div id="mm-banner-pill" class="bg-gradient-to-r from-violet-500 to-purple-600 text-white font-jua text-3xl px-8 py-3 rounded-3xl shadow-2xl border-2 border-violet-200 animate-bounce-short">
            Great match!
          </div>
        </div>

        <!-- Setup overlay -->
        <div id="mm-setup" class="absolute inset-0 z-40 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div class="bg-white rounded-3xl border-4 border-violet-300 shadow-2xl p-6 max-w-sm w-full text-center">
            <h2 class="font-jua text-3xl text-violet-950 mb-1">🃏 Memory Match!</h2>
            <p class="text-xs text-slate-600 font-bold mb-5">Flip two cards at a time.<br>Find every pair to clear the level — beat all ${MM_LEVELS.length}!</p>
            <div class="flex flex-col gap-3">
              <button id="btn-mm-adventure" class="w-full py-4 bg-gradient-to-r from-violet-500 to-purple-600 text-white font-jua text-xl rounded-2xl shadow-lg border-b-4 border-purple-800 active:scale-95 transition">
                🚀 Start Adventure — ${MM_LEVELS.length} Levels
              </button>
            </div>
            <p class="text-[11px] text-slate-500 font-bold mt-3">Level 1: 6 pairs → Level 2: 8 pairs → Level 3: 10 pairs → Level 4: 12 pairs</p>

            <div class="mt-5 border-t-2 border-dashed border-violet-200 pt-4">
              <p class="text-[11px] text-violet-600 font-black uppercase tracking-wide mb-1">🌐 Play online with a friend!</p>
              <p class="text-[10px] text-slate-400 font-bold mb-2">Host here, then your friend joins from another device or tab!</p>
              <div class="flex flex-col gap-2">
                <button id="btn-mm-quick" class="w-full py-3 bg-gradient-to-r from-violet-500 to-indigo-600 text-white font-jua text-lg rounded-2xl shadow border-b-4 border-indigo-800 active:scale-95 transition">
                  ⚡ Quick Match — find any open game!
                </button>
                <button id="btn-mm-host" class="w-full py-3 bg-gradient-to-r from-sky-500 to-blue-600 text-white font-jua text-lg rounded-2xl shadow border-b-4 border-blue-800 active:scale-95 transition">
                  🏠 Host a game (get code)
                </button>
                <div class="flex gap-2">
                  <input id="mm-code-input" maxlength="4" placeholder="CODE" class="flex-1 min-w-0 px-3 py-2.5 text-center font-jua text-lg uppercase tracking-widest rounded-xl border-2 border-violet-200 focus:border-violet-500 outline-none" />
                  <button id="btn-mm-join" class="px-4 py-2.5 bg-gradient-to-r from-fuchsia-500 to-violet-600 text-white font-jua rounded-xl shadow border-b-4 border-violet-800 active:scale-95 transition">
                    Join
                  </button>
                </div>
              </div>
              <p id="mm-net-status" class="text-xs text-slate-500 font-bold mt-2 min-h-[16px]"></p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindControls() {
    document.getElementById('btn-mm-adventure')?.addEventListener('click', () => this.startAdventure());
    document.getElementById('btn-mm-restart')?.addEventListener('click', () => {
      soundFX.playPop();
      net.dispose();
      this.mode = 'solo';
      this.showSetup();
    });

    document.getElementById('btn-mm-host')?.addEventListener('click', () => this.hostOnline());
    document.getElementById('btn-mm-quick')?.addEventListener('click', () => this.quickMatchOnline());
    document.getElementById('btn-mm-join')?.addEventListener('click', () => this.joinOnline());
  }

  private status(msg: string) {
    const el = document.getElementById('mm-net-status');
    if (el) el.textContent = msg;
  }

  private async hostOnline() {
    this.status('🌐 Creating room…');
    net.onPeerJoined(() => this.onFriendJoinedOnline());
    net.onMessage((msg) => this.handleNetMessage(msg));
    net.onClose(() => this.handleDisconnect());
    try {
      const code = await net.host();
      this.hostedRoom = code;
      this.status(`✅ Room ready! Code: ${code} — share it! Join from another device/tab (not this one!).`);
      const codeInput = document.getElementById('mm-code-input') as HTMLInputElement | null;
      if (codeInput) codeInput.value = code;
    } catch {
      this.status('😵 Could not reach the game servers. Try again!');
    }
  }

  private onFriendJoinedOnline() {
    this.status('✅ Friend joined! Starting the duel…');
    soundFX.playSuccess();
    this.hostedRoom = '';

    // Host owns the deck: build it and share it with the guest
    const chosen = [...FOLK_EMOJI].sort(() => Math.random() - 0.5).slice(0, 8);
    const deck = [...chosen, ...chosen].sort(() => Math.random() - 0.5);
    net.send({ t: 'start', deck });
    this.mode = 'host';
    this.isMyTurn = true;
    this.beginOnlineGame(deck);
  }

  private quickMatchOnline() {
    this.status('🔎 Searching for an open game…');
    net.onPeerJoined(() => this.onFriendJoinedOnline());
    net.onMessage((msg) => this.handleNetMessage(msg));
    net.onClose(() => this.handleDisconnect());
    net.quickMatch().then(({ code, role }) => {
      if (role === 'host') {
        this.hostedRoom = code;
        const codeInput = document.getElementById('mm-code-input') as HTMLInputElement | null;
        if (codeInput) codeInput.value = code;
        this.status(`🎉 Game ready! Code: ${code} — a friend is joining…`);
      } else {
        this.status('✅ Connected! Waiting for the duel to start…');
      }
    }).catch((e) => this.status((e as Error)?.message || '😵 Quick match failed. Try again!'));
  }

  private async joinOnline() {
    const input = document.getElementById('mm-code-input') as HTMLInputElement | null;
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
    net.onMessage((msg) => this.handleNetMessage(msg));
    net.onClose(() => this.handleDisconnect());
    try {
      await net.join(code);
      this.status('✅ Connected! Waiting for the duel to start…');
      this.mode = 'guest';
      this.isMyTurn = false;
    } catch (e) {
      this.status((e as Error)?.message || '😵 Join failed. Try again!');
    }
  }

  private handleNetMessage(raw: unknown) {
    const msg = raw as { t: string; [k: string]: unknown };
    if (msg.t === 'start') {
      this.mode = 'guest';
      this.beginOnlineGame((msg.deck as string[]) || []);
    } else if (msg.t === 'flip') {
      const card = this.cards[Number(msg.i)];
      if (card && !card.flipped && !card.matched) this.flipCard(card, true);
    }
  }

  private handleDisconnect() {
    if (this.mode === 'solo') return;
    this.playing = false;
    net.dispose();
    this.mode = 'solo';
    this.hostedRoom = '';
    this.showBanner('💔 Friend disconnected — back to solo!');
    setTimeout(() => this.showSetup(), 1600);
  }

  private beginOnlineGame(deck: string[]) {
    document.getElementById('mm-setup')?.classList.add('hidden');
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
    this.level = 1;
    this.cols = 4;
    this.totalPairs = 8;
    this.moves = 0;
    this.matchedPairs = 0;
    this.pairsByHost = 0;
    this.pairsByGuest = 0;
    this.firstPick = null;
    this.lockBoard = false;
    this.playing = true;
    this.isMyTurn = this.mode === 'host';
    this.updateHUD();
    this.buildBoard(deck);
    const timer = document.getElementById('mm-timer');
    if (timer) timer.textContent = '∞';
    this.updateTurnUI();
    const guide = document.getElementById('mm-guide-text');
    if (guide) guide.textContent = this.isMyTurn ? 'Your flip! Find a pair! 🐰' : "Friend's flip — get ready! 🐯";
  }

  private updateTurnUI() {
    const guide = document.getElementById('mm-guide-text');
    if (!guide || this.mode === 'solo') return;
    guide.textContent = this.isMyTurn
      ? (this.mode === 'host' ? 'Your flip! Find a pair! 🐰' : 'Your flip! Find a pair! 🐯')
      : "Friend's flip — get ready!";
  }

  private showSetup() {
    this.playing = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
    document.getElementById('mm-setup')?.classList.remove('hidden');
    const grid = document.getElementById('mm-grid');
    if (grid) grid.innerHTML = '';
    this.cards = [];
    const guide = document.getElementById('mm-guide-text');
    if (guide) guide.textContent = `Tap Start Adventure to play ${MM_LEVELS.length} levels!`;
    this.status('');
  }

  private startAdventure() {
    net.dispose();
    this.mode = 'solo';
    this.hostedRoom = '';
    this.level = 1;
    this.startLevel();
  }

  private startLevel() {
    const cfg = MM_LEVELS[this.level - 1] ?? MM_LEVELS[0];
    this.totalPairs = cfg.pairs;
    this.cols = cfg.cols;
    this.startGame(cfg.seconds);
  }

  private startGame(seconds: number) {
    document.getElementById('mm-setup')?.classList.add('hidden');
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
    this.moves = 0;
    this.matchedPairs = 0;
    this.firstPick = null;
    this.lockBoard = false;
    this.playing = true;
    this.timeLeft = seconds;
    this.updateHUD();
    const timerEl = document.getElementById('mm-timer');
    if (timerEl) timerEl.textContent = `${seconds}s`;
    this.buildBoard();

    const guide = document.getElementById('mm-guide-text');
    if (guide) guide.textContent = `Level ${this.level} of ${MM_LEVELS.length} — find all ${this.totalPairs} pairs!`;

    if (this.timerId !== null) clearInterval(this.timerId);
    this.timerId = window.setInterval(() => {
      if (!this.playing) return;
      this.timeLeft--;
      const timer = document.getElementById('mm-timer');
      if (timer) timer.textContent = `${Math.max(0, this.timeLeft)}s`;
      if (this.timeLeft <= 0) {
        this.playing = false;
        this.finish(false);
      }
    }, 1000);
  }

  private buildBoard(presetDeck?: string[]) {
    const grid = document.getElementById('mm-grid') as HTMLElement;
    grid.innerHTML = '';
    this.cards = [];

    let deck: string[];
    if (presetDeck && presetDeck.length === this.totalPairs * 2) {
      deck = presetDeck;
    } else {
      const chosen = [...FOLK_EMOJI].sort(() => Math.random() - 0.5).slice(0, this.totalPairs);
      deck = [...chosen, ...chosen].sort(() => Math.random() - 0.5);
    }

    deck.forEach(emoji => {
      const cardEl = document.createElement('div');
      cardEl.className = 'mm-card';
      cardEl.style.aspectRatio = '3 / 4';
      cardEl.innerHTML = `
        <div class="mm-card-inner">
          <div class="mm-face mm-back">🌸</div>
          <div class="mm-face mm-front">${emoji}</div>
        </div>
      `;
      grid.appendChild(cardEl);

      const card: Card = { emoji, flipped: false, matched: false, el: cardEl };
      cardEl.addEventListener('click', () => this.flipCard(card, false));
      this.cards.push(card);
    });

    this.layoutGrid();
    requestAnimationFrame(() => this.layoutGrid());

    if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      const board = document.getElementById('mm-board');
      if (board) {
        this.resizeObserver = new ResizeObserver(() => this.layoutGrid());
        this.resizeObserver.observe(board);
      }
    }
  }

  // Size every card so the whole board (all rows) fits inside the fixed-height
  // game viewport. Without this the bottom row of an 8-pair board is clipped,
  // which hides the partners of flipped cards so they can never match.
  private layoutGrid() {
    const board = document.getElementById('mm-board');
    const grid = document.getElementById('mm-grid');
    if (!board || !grid) return;

    const count = this.cards.length;
    if (!count) return;

    const cols = this.cols;
    const rows = Math.ceil(count / cols);
    const gap = window.matchMedia('(min-width: 768px)').matches ? 12 : 8;
    const style = getComputedStyle(board);
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const availW = board.clientWidth - padX;
    const availH = board.clientHeight - padY;
    if (availW <= 0 || availH <= 0) return;

    const cellWByWidth = (availW - gap * (cols - 1)) / cols;
    const cellHByHeight = (availH - gap * (rows - 1)) / rows;

    const ratio = 3 / 4;
    let cardW = cellWByWidth;
    let cardH = cardW / ratio;
    if (cardH > cellHByHeight) {
      cardH = cellHByHeight;
      cardW = cardH * ratio;
    }

    const gridW = cardW * cols + gap * (cols - 1);
    grid.style.width = `${gridW}px`;
    grid.style.gridTemplateColumns = `repeat(${cols}, ${cardW}px)`;
    grid.style.gridAutoRows = `${cardH}px`;
    grid.style.gap = `${gap}px`;
    grid.style.setProperty('--mm-emoji', `${Math.round(Math.min(cardW, cardH) * 0.55)}px`);
  }

  private flipCard(card: Card, fromRemote: boolean) {
    if (!this.playing || this.lockBoard || card.matched || card.flipped) return;
    if (!fromRemote && this.mode !== 'solo' && !this.isMyTurn) return;

    card.flipped = true;
    card.el.classList.add('flipped');
    soundFX.playPop();

    if (!fromRemote) {
      net.send({ t: 'flip', i: this.cards.indexOf(card) });
    }

    if (!this.firstPick) {
      this.firstPick = card;
      return;
    }

    // Second pick
    this.moves += fromRemote ? 0 : 1;
    const second = card;
    const isFirst = this.firstPick;
    this.firstPick = null;

    if (second.emoji === isFirst.emoji) {
      second.matched = true;
      isFirst.matched = true;
      second.el.classList.add('matched');
      isFirst.el.classList.add('matched');
      this.matchedPairs++;

      if (this.mode === 'solo') {
        soundFX.playSuccess();
        this.updateHUD();
        this.showBanner(['Great match! ✨', 'You found it! 🎉', 'Amazing memory! 🧠'][Math.floor(Math.random() * 3)]);
        if (this.matchedPairs === this.totalPairs) {
          this.playing = false;
          this.completeLevel();
        }
      } else {
        // Online duel: matched pairs belong to the current turn's player
        const hostIdx = this.cards.indexOf(isFirst);
        if (this.isMyTurn) {
          if (this.mode === 'host') this.pairsByHost++;
          else this.pairsByGuest++;
        }
        soundFX.playSuccess();
        const scorer = this.isMyTurn
          ? (this.mode === 'host' ? '🐰 Host' : '🐯 Guest')
          : (this.mode === 'host' ? '🐯 Guest' : '🐰 Host');
        this.showBanner(`✨ Pair for ${scorer}! Same player flips again!`);
        const pairsEl = document.getElementById('mm-pairs');
        if (pairsEl) pairsEl.textContent = `${this.pairsByHost + this.pairsByGuest}/${this.totalPairs}`;
        void hostIdx;
        this.updateTurnUI();

        if (this.pairsByHost + this.pairsByGuest === this.totalPairs) {
          this.playing = false;
          this.finishOnlineDuel();
        }
      }
    } else {
      this.lockBoard = true;
      const first = isFirst;
      setTimeout(() => {
        first.flipped = false;
        second.flipped = false;
        first.el.classList.remove('flipped');
        second.el.classList.remove('flipped');
        this.lockBoard = false;
      }, 750);
      this.updateHUD();

      if (this.mode !== 'solo') {
        // Miss: turn passes to the other player
        this.isMyTurn = !this.isMyTurn;
        this.updateTurnUI();
      }
    }
  }

  private finishOnlineDuel() {
    soundFX.playSuccess();
    const iWon = this.mode === 'host' ? this.pairsByHost > this.pairsByGuest : this.pairsByGuest > this.pairsByHost;
    const tie = this.pairsByHost === this.pairsByGuest;
    if (tie) {
      this.showBanner('🤝 Tie game! Rematch time!');
    } else if (iWon) {
      kidsGamification.addStamp('memorymatch');
      launchFireworks();
      showVictoryOverlay('You Win!', `Duel won ${this.mode === 'host' ? this.pairsByHost : this.pairsByGuest} - ${this.mode === 'host' ? this.pairsByGuest : this.pairsByHost}!`);
      this.showBanner(`🏆 You win ${this.mode === 'host' ? this.pairsByHost : this.pairsByGuest} - ${this.mode === 'host' ? this.pairsByGuest : this.pairsByHost}!`);
    } else {
      this.showBanner('💪 Friend wins this duel!');
      soundFX.playDrum();
    }
    const guide = document.getElementById('mm-guide-text');
    if (guide) guide.textContent = 'Duel over! Tap 🔁 New Game for a rematch!';
  }

  private updateHUD() {
    const levelEl = document.getElementById('mm-level');
    const pairs = document.getElementById('mm-pairs');
    const moves = document.getElementById('mm-moves');
    if (levelEl) levelEl.textContent = this.mode === 'solo' ? `${this.level}/${MM_LEVELS.length}` : 'Duel';
    if (pairs) pairs.textContent = `${this.matchedPairs}/${this.totalPairs}`;
    if (moves) moves.textContent = `${this.moves}`;
  }

  private recordBest() {
    if (this.bestMoves === null || this.moves < this.bestMoves) {
      this.bestMoves = this.moves;
      const best = document.getElementById('mm-best');
      if (best) best.textContent = `${this.bestMoves}`;
    }
  }

  private completeLevel() {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.playing = false;
    this.recordBest();
    soundFX.playSuccess();

    const guide = document.getElementById('mm-guide-text');

    if (this.level < MM_LEVELS.length) {
      this.showBanner(`⭐ Level ${this.level} cleared!`);
      if (guide) guide.textContent = `Level ${this.level} cleared! Get ready for level ${this.level + 1}…`;
      this.advanceTimer = window.setTimeout(() => {
        this.advanceTimer = null;
        if (this.destroyed || this.mode !== 'solo') return;
        this.level++;
        this.startLevel();
      }, 1900);
    } else {
      kidsGamification.addStamp('memorymatch');
      launchFireworks();
      showVictoryOverlay('You Win!', `All ${MM_LEVELS.length} levels cleared in ${this.moves} flips!`);
      this.showBanner(`🏆 All ${MM_LEVELS.length} levels cleared in ${this.moves} flips!`);
      if (guide) guide.textContent = 'You cleared every level! Tap 🔁 New Game to play again!';
    }
  }

  private finish(won: boolean) {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    const guide = document.getElementById('mm-guide-text');
    if (won) {
      soundFX.playSuccess();
      kidsGamification.addStamp('memorymatch');
      launchFireworks();
      showVictoryOverlay('You Win!', `All pairs found in ${this.moves} flips!`);
      this.showBanner(`🏆 All pairs found in ${this.moves} flips!`);
      if (guide) guide.textContent = 'You did it! Tap 🔁 New Game to play again!';
      if (this.bestMoves === null || this.moves < this.bestMoves) {
        this.bestMoves = this.moves;
        const best = document.getElementById('mm-best');
        if (best) best.textContent = `${this.bestMoves}`;
      }
    } else {
      soundFX.playDrum();
      this.showBanner('⏰ Time up! Try again!');
      if (guide) guide.textContent = 'So close! Tap 🔁 New Game for another go!';
      // Reveal remaining cards gently
      this.cards.forEach(c => {
        if (!c.matched) {
          c.flipped = true;
          c.el.classList.add('flipped');
        }
      });
    }
  }

  private showBanner(text: string) {
    const banner = document.getElementById('mm-banner');
    const pill = document.getElementById('mm-banner-pill');
    if (banner && pill) {
      pill.textContent = text;
      banner.classList.remove('opacity-0');
      banner.classList.add('opacity-100');
      setTimeout(() => {
        banner.classList.remove('opacity-100');
        banner.classList.add('opacity-0');
      }, 1400);
    }
  }

  destroy() {
    this.destroyed = true;
    this.playing = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    net.dispose();
  }
}
