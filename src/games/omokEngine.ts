import { soundFX } from '../audio';
import { kidsGamification, launchFireworks, showVictoryOverlay } from '../gamification';

const SIZE = 13;
const EMPTY = 0;
const PLAYER = 1; // black
const AI = 2; // white

const DIRS: Array<[number, number]> = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1]
];

export class OmokEngine {
  private container: HTMLElement;

  private board: number[][] = [];
  private cells: HTMLElement[][] = [];
  private playerTurn = true;
  private gameOver = false;
  private lastMove: { r: number; c: number } | null = null;

  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;
  private timerIds = new Set<number>();

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.bindControls();
    this.buildBoard();
  }

  private initDOM() {
    this.container.innerHTML = `
      <style>
        #om-board { background-color: #f4d99c; }
        .om-cell { position: relative; border-right: 1px solid rgba(120, 53, 15, 0.28); border-bottom: 1px solid rgba(120, 53, 15, 0.28); }
        .om-cell:last-child { border-right: none; }
        .om-stone {
          position: absolute; inset: 9%; border-radius: 9999px;
          animation: om-pop 0.16s ease-out;
        }
        .om-stone.black { background: radial-gradient(circle at 32% 28%, #4b5563, #0f172a 72%); box-shadow: 0 2px 4px rgba(0,0,0,0.45); }
        .om-stone.white { background: radial-gradient(circle at 32% 28%, #ffffff, #cbd5e1 78%); box-shadow: 0 2px 4px rgba(0,0,0,0.3); border: 1px solid #94a3b8; }
        .om-stone.win { box-shadow: 0 0 0 3px #f43f5e, 0 0 10px #f43f5e; animation: om-win 0.7s ease-in-out infinite; }
        @keyframes om-pop { from { transform: scale(0.2); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        @keyframes om-win { 0%,100% { transform: scale(1); } 50% { transform: scale(1.14); } }
      </style>

      <div id="om-wrapper" class="relative w-full h-full bg-gradient-to-br from-amber-50 via-white to-stone-100 rounded-3xl overflow-hidden select-none font-sans">
        <div class="absolute inset-0 flex flex-col p-3 md:p-5">

          <!-- Header -->
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-stone-300 shadow-xl">
              <span class="text-3xl animate-float">⚫</span>
              <div>
                <h3 class="font-jua text-lg text-stone-900 tracking-wide">OMOK DUEL</h3>
                <div class="text-xs text-stone-600 font-bold">오목 • Line up five stones in a row!</div>
              </div>
            </div>

            <div class="flex items-center gap-3 bg-white/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border-2 border-slate-200 shadow-xl">
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">You</span>
                <span class="font-jua text-2xl text-stone-900 leading-none">🐯</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Turn</span>
                <span id="om-turn" class="font-jua text-sm text-emerald-600 leading-none">Your move</span>
              </div>
              <div class="text-center">
                <span class="text-[10px] text-slate-500 block font-bold uppercase">Moves</span>
                <span id="om-moves" class="font-jua text-2xl text-slate-900 leading-none">0</span>
              </div>
            </div>
          </div>

          <!-- Board area -->
          <div id="om-board-area" class="relative flex-1 min-h-0 flex items-center justify-center py-2">
            <div id="om-board" class="grid rounded-2xl shadow-2xl border-4 border-amber-900/60 overflow-hidden"></div>
          </div>

          <!-- Bottom bar -->
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="bg-white/90 backdrop-blur-md px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs text-slate-700 shadow-xl flex items-center gap-2">
              <span class="text-stone-500 text-base">🧠</span>
              <span id="om-guide-text">You are 🐯 black. Make five in a row!</span>
            </div>
            <button id="om-restart" class="px-5 py-2.5 bg-gradient-to-r from-stone-600 to-slate-800 active:scale-95 text-white font-jua rounded-2xl shadow-lg border-b-4 border-slate-900 transition">
              🔁 New Game
            </button>
          </div>
        </div>

        <div id="om-banner" class="absolute top-20 left-1/2 transform -translate-x-1/2 pointer-events-none opacity-0 transition-opacity duration-300 text-center z-30">
          <div id="om-banner-pill" class="bg-gradient-to-r from-stone-700 to-slate-900 text-white font-jua text-2xl md:text-3xl px-8 py-3 rounded-3xl shadow-2xl border-2 border-amber-200">
            Nice!
          </div>
        </div>
      </div>
    `;
  }

  private bindControls() {
    document.getElementById('om-restart')?.addEventListener('click', () => {
      soundFX.playPop();
      this.buildBoard();
    });
  }

  private buildBoard() {
    this.clearTimers();
    this.gameOver = false;
    this.playerTurn = true;
    this.lastMove = null;
    this.board = Array.from({ length: SIZE }, () => Array<number>(SIZE).fill(EMPTY));
    this.cells = [];

    const boardEl = document.getElementById('om-board');
    if (!boardEl) return;
    boardEl.innerHTML = '';
    boardEl.style.gridTemplateColumns = `repeat(${SIZE}, 1fr)`;
    boardEl.style.gridTemplateRows = `repeat(${SIZE}, 1fr)`;

    for (let r = 0; r < SIZE; r++) {
      const row: HTMLElement[] = [];
      for (let c = 0; c < SIZE; c++) {
        const cell = document.createElement('div');
        cell.className = 'om-cell';
        cell.addEventListener('click', () => this.onCellClick(r, c));
        boardEl.appendChild(cell);
        row.push(cell);
      }
      this.cells.push(row);
    }

    this.updateHUD();
    this.setTurnUI(true);
    this.setGuide('You are 🐯 black. Make five in a row!');
    this.hideBanner();
    this.layoutBoard();
    requestAnimationFrame(() => this.layoutBoard());

    if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      const area = document.getElementById('om-board-area');
      if (area) {
        this.resizeObserver = new ResizeObserver(() => this.layoutBoard());
        this.resizeObserver.observe(area);
      }
    }
  }

  private layoutBoard() {
    const area = document.getElementById('om-board-area');
    const boardEl = document.getElementById('om-board');
    if (!area || !boardEl) return;
    const w = area.clientWidth - 8;
    const h = area.clientHeight - 8;
    if (w <= 0 || h <= 0) return;
    const size = Math.max(200, Math.min(w, h, 620));
    boardEl.style.width = `${size}px`;
    boardEl.style.height = `${size}px`;
  }

  private onCellClick(r: number, c: number) {
    if (!this.playerTurn || this.gameOver || this.destroyed) return;
    if (this.board[r][c] !== EMPTY) return;

    soundFX.playPop();
    this.placeStone(r, c, PLAYER);

    if (this.checkEnd(PLAYER)) return;

    this.playerTurn = false;
    this.setTurnUI(false);
    this.scheduleAI();
  }

  private scheduleAI() {
    const id = window.setTimeout(() => {
      this.timerIds.delete(id);
      if (this.destroyed || this.gameOver) return;

      const move = this.aiMove();
      if (move) {
        this.placeStone(move.r, move.c, AI);
        soundFX.playDrum();
        if (this.checkEnd(AI)) return;
      } else {
        this.endDraw();
        return;
      }

      this.playerTurn = true;
      this.setTurnUI(true);
    }, 380);
    this.timerIds.add(id);
  }

  private placeStone(r: number, c: number, player: number) {
    this.board[r][c] = player;
    const cell = this.cells[r][c];
    if (cell) {
      const stone = document.createElement('div');
      stone.className = `om-stone ${player === PLAYER ? 'black' : 'white'}`;
      cell.appendChild(stone);
    }
    this.lastMove = { r, c };
    this.updateHUD();
  }

  private checkEnd(player: number) {
    if (!this.lastMove) return false;
    const line = this.winningLine(this.lastMove.r, this.lastMove.c, player);
    if (line) {
      this.gameOver = true;
      this.highlightWin(line);
      if (player === PLAYER) this.winGame();
      else this.loseGame();
      return true;
    }

    // Draw when the board is full
    const full = this.board.every((row) => row.every((v) => v !== EMPTY));
    if (full) {
      this.endDraw();
      return true;
    }
    return false;
  }

  private winningLine(r: number, c: number, player: number): Array<{ r: number; c: number }> | null {
    for (const [dr, dc] of DIRS) {
      const line: Array<{ r: number; c: number }> = [{ r, c }];

      let rr = r + dr;
      let cc = c + dc;
      while (this.inBounds(rr, cc) && this.board[rr][cc] === player) {
        line.push({ r: rr, c: cc });
        rr += dr;
        cc += dc;
      }

      rr = r - dr;
      cc = c - dc;
      while (this.inBounds(rr, cc) && this.board[rr][cc] === player) {
        line.push({ r: rr, c: cc });
        rr -= dr;
        cc -= dc;
      }

      if (line.length >= 5) return line;
    }
    return null;
  }

  private highlightWin(line: Array<{ r: number; c: number }>) {
    for (const { r, c } of line) {
      const stone = this.cells[r]?.[c]?.querySelector('.om-stone');
      if (stone) stone.classList.add('win');
    }
  }

  private winGame() {
    soundFX.playSuccess();
    kidsGamification.addStamp('omok');
    launchFireworks();
    showVictoryOverlay('You Win!', 'Five in a row!');
    this.showBanner('🏆 Five in a row — you win!');
    this.setGuide('Amazing! Tap 🔁 New Game for a rematch.');
  }

  private loseGame() {
    soundFX.playDrum();
    this.showBanner('💪 Tiger got five! Try again!');
    this.setGuide('So close! Watch the Tiger’s line and block it.');
  }

  private endDraw() {
    this.gameOver = true;
    this.showBanner('🤝 It’s a draw!');
    this.setGuide('Full board! Tap 🔁 New Game to play again.');
  }

  private aiMove(): { r: number; c: number } | null {
    const candidates = this.candidateCells();
    if (candidates.length === 0) return null;

    // 1) Take an immediate win
    for (const { r, c } of candidates) {
      if (this.evalPoint(r, c, AI) >= 1e7) return { r, c };
    }
    // 2) Block the player's immediate win
    for (const { r, c } of candidates) {
      if (this.evalPoint(r, c, PLAYER) >= 1e7) return { r, c };
    }

    // 3) Score offence + defence
    const mid = (SIZE - 1) / 2;
    let best: { r: number; c: number } | null = null;
    let bestScore = -Infinity;
    for (const { r, c } of candidates) {
      const offense = this.evalPoint(r, c, AI);
      const defense = this.evalPoint(r, c, PLAYER);
      const centerBias = -(Math.abs(r - mid) + Math.abs(c - mid)) * 0.6;
      const jitter = Math.random() * 6;
      const score = offense + defense * 0.9 + centerBias + jitter;
      if (score > bestScore) {
        bestScore = score;
        best = { r, c };
      }
    }
    return best;
  }

  private candidateCells(): Array<{ r: number; c: number }> {
    const list: Array<{ r: number; c: number }> = [];
    let hasStone = false;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (this.board[r][c] !== EMPTY) {
          hasStone = true;
          break;
        }
      }
      if (hasStone) break;
    }

    if (!hasStone) {
      const mid = Math.floor(SIZE / 2);
      return [{ r: mid, c: mid }];
    }

    const seen = new Set<string>();
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (this.board[r][c] === EMPTY) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (!this.inBounds(rr, cc) || this.board[rr][cc] !== EMPTY) continue;
            const key = `${rr},${cc}`;
            if (!seen.has(key)) {
              seen.add(key);
              list.push({ r: rr, c: cc });
            }
          }
        }
      }
    }

    if (list.length === 0) {
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          if (this.board[r][c] === EMPTY) list.push({ r, c });
        }
      }
    }
    return list;
  }

  private evalPoint(r: number, c: number, player: number): number {
    let total = 0;
    for (const [dr, dc] of DIRS) {
      let count = 1;
      let open = 0;

      let rr = r + dr;
      let cc = c + dc;
      while (this.inBounds(rr, cc) && this.board[rr][cc] === player) {
        count++;
        rr += dr;
        cc += dc;
      }
      if (this.inBounds(rr, cc) && this.board[rr][cc] === EMPTY) open++;

      rr = r - dr;
      cc = c - dc;
      while (this.inBounds(rr, cc) && this.board[rr][cc] === player) {
        count++;
        rr -= dr;
        cc -= dc;
      }
      if (this.inBounds(rr, cc) && this.board[rr][cc] === EMPTY) open++;

      total += this.lineScore(count, open);
    }
    return total;
  }

  private lineScore(count: number, open: number): number {
    if (count >= 5) return 1e7;
    if (count === 4) return open >= 2 ? 1e5 : open === 1 ? 1e4 : 0;
    if (count === 3) return open >= 2 ? 8000 : open === 1 ? 800 : 0;
    if (count === 2) return open >= 2 ? 300 : open === 1 ? 60 : 0;
    if (count === 1) return open >= 2 ? 15 : open === 1 ? 5 : 0;
    return 0;
  }

  private inBounds(r: number, c: number): boolean {
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
  }

  private setTurnUI(playerTurn: boolean) {
    const turn = document.getElementById('om-turn');
    if (turn) {
      turn.textContent = playerTurn ? 'Your move' : 'Thinking…';
      turn.classList.toggle('text-emerald-600', playerTurn);
      turn.classList.toggle('text-rose-500', !playerTurn);
    }
  }

  private updateHUD() {
    const moves = document.getElementById('om-moves');
    if (moves) {
      const placed = this.board.flat().filter((v) => v !== EMPTY).length;
      moves.textContent = `${placed}`;
    }
  }

  private setGuide(text: string) {
    const guide = document.getElementById('om-guide-text');
    if (guide) guide.textContent = text;
  }

  private showBanner(text: string) {
    const banner = document.getElementById('om-banner');
    const pill = document.getElementById('om-banner-pill');
    if (banner && pill) {
      pill.textContent = text;
      banner.classList.remove('opacity-0');
      banner.classList.add('opacity-100');
      const id = window.setTimeout(() => {
        this.timerIds.delete(id);
        banner.classList.remove('opacity-100');
        banner.classList.add('opacity-0');
      }, 1800);
      this.timerIds.add(id);
    }
  }

  private hideBanner() {
    const banner = document.getElementById('om-banner');
    if (banner) {
      banner.classList.remove('opacity-100');
      banner.classList.add('opacity-0');
    }
  }

  private clearTimers() {
    this.timerIds.forEach((id) => clearTimeout(id));
    this.timerIds.clear();
  }

  destroy() {
    this.destroyed = true;
    this.clearTimers();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }
}
