import './style.css';
import { KOREAN_FOLK_GAMES, type FolkGameDef } from './gamesData';
import { soundFX } from './audio';
import { kidsGamification } from './gamification';
import { GameStageManager } from './stageManager';
import { parentGate } from './parentGate';

class HorangiVillageApp {
  private appEl: HTMLElement;
  private stageManager!: GameStageManager;
  private isGameActive: boolean = false;

  constructor() {
    this.appEl = document.getElementById('app')!;
    this.renderShell();
    this.initStage();
    this.bindGlobalEvents();
  }

  private renderShell() {
    const profile = kidsGamification.getProfile();

    this.appEl.innerHTML = `
      <div class="min-h-screen flex flex-col bg-amber-50">
        <!-- Top Navigation Bar -->
        <header class="bg-amber-100/90 backdrop-blur-md border-b-4 border-amber-300 sticky top-0 z-40 px-4 py-2.5 shadow-sm">
          <div class="max-w-7xl mx-auto flex items-center justify-between">
            
            <!-- Logo & Mascot -->
            <div class="flex items-center gap-3 cursor-pointer group" id="btn-home">
              <div class="text-4xl animate-float">🐯</div>
              <div>
                <h1 class="font-jua text-2xl md:text-3xl text-amber-950 flex items-center gap-1.5 leading-none">
                  Horangi's Folk Village
                  <span class="text-xs bg-rose-500 text-white font-gaegu px-2.5 py-0.5 rounded-full font-bold">K-Folk Kids</span>
                </h1>
                <p class="text-xs text-amber-800 font-medium">Traditional Korean Folk Games for Children</p>
              </div>
            </div>

            <!-- Profile & Badges -->
            <div class="flex items-center gap-3">
              <div class="flex items-center gap-2 bg-white/80 px-3.5 py-1.5 rounded-2xl border-2 border-amber-300 shadow-sm">
                <span class="text-2xl">${profile.avatarIcon}</span>
                <span class="font-jua text-slate-700 text-sm md:text-base">${profile.nickname}</span>
                <span class="bg-amber-400 text-amber-950 text-xs font-jua px-2.5 py-0.5 rounded-full ml-1">
                  ⭐ ${profile.stampsCount} Stamps
                </span>
              </div>

              <!-- Parental Settings Button -->
              <button id="btn-parent-gate" class="p-2 bg-amber-200 hover:bg-amber-300 text-amber-900 rounded-xl transition text-sm flex items-center gap-1 font-jua" title="Parental Controls">
                🛡️ Parents
              </button>
            </div>
          </div>
        </header>

        <!-- Main Village Canvas / Interactive Area -->
        <main class="flex-1 flex flex-col items-center justify-center p-3 md:p-6 max-w-7xl w-full mx-auto">
          
          <!-- Interactive Game Stage (Hidden by default until a game is launched) -->
          <div id="game-stage-container" class="game-viewport hidden w-full"></div>

          <!-- The Folk Village (Option A Interactive World Map) -->
          <div id="village-world-map" class="relative w-full max-w-5xl rounded-3xl overflow-hidden border-4 border-amber-400 shadow-2xl bg-gradient-to-b from-sky-200 via-amber-100 to-emerald-100">
            
            <!-- Village Sky & Scenery Background Elements -->
            <div class="absolute inset-0 pointer-events-none opacity-40">
              <!-- Traditional Sun -->
              <div class="absolute top-6 left-12 w-20 h-20 bg-rose-400 rounded-full blur-sm"></div>
              <!-- Floating clouds -->
              <div class="absolute top-10 right-20 text-5xl opacity-80">☁️</div>
              <div class="absolute top-24 left-1/3 text-4xl opacity-70">☁️</div>
              <!-- Village Mountains in the distance -->
              <div class="absolute bottom-0 w-full h-32 bg-emerald-600/10 rounded-t-[50%]"></div>
            </div>

            <!-- Village Announcement Banner -->
            <div class="relative z-10 m-4 bg-white/90 backdrop-blur-md rounded-2xl p-4 border-2 border-amber-300 flex items-center justify-between shadow-sm">
              <div class="flex items-center gap-3">
                <span class="text-3xl">🏮</span>
                <div>
                  <h2 class="font-jua text-xl text-amber-900">Click any cottage, pavilion, or courtyard to start playing!</h2>
                  <p class="text-xs text-amber-700">Play games to collect "Great Job!" stamps for your album 🌸</p>
                </div>
              </div>
              <div class="hidden sm:flex items-center gap-1.5 bg-amber-100 px-3 py-1 rounded-xl text-xs font-jua text-amber-900">
                <span>${KOREAN_FOLK_GAMES.length} Folk Games Open</span> 🎈
              </div>
            </div>

            <!-- Village Map Nodes (Landmarks) -->
            <div class="relative w-full h-[520px] md:h-[620px] p-4">
              
              <!-- Stone path connecting village landmarks -->
              <svg class="absolute inset-0 w-full h-full pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 620" preserveAspectRatio="none">
                <path d="M 225 124 Q 368 205 512 285 Q 656 205 799 124" fill="none" stroke="#d97706" stroke-width="8" stroke-dasharray="12 12" opacity="0.3" />
                <path d="M 512 285 Q 400 380 317 465" fill="none" stroke="#d97706" stroke-width="8" stroke-dasharray="12 12" opacity="0.3" />
                <path d="M 512 285 Q 620 380 707 465" fill="none" stroke="#d97706" stroke-width="8" stroke-dasharray="12 12" opacity="0.3" />
                <path d="M 154 285 Q 235 380 317 465" fill="none" stroke="#d97706" stroke-width="8" stroke-dasharray="12 12" opacity="0.3" />
                <path d="M 707 465 Q 800 380 870 285" fill="none" stroke="#d97706" stroke-width="8" stroke-dasharray="12 12" opacity="0.3" />
              </svg>

              <!-- Render Interactive Landmark Nodes for each Game -->
              ${KOREAN_FOLK_GAMES.map(game => `
                <div 
                  class="village-node absolute transform -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-transform duration-300 hover:scale-110 active:scale-95 z-20 group"
                  style="left: ${game.locationInVillage.x}%; top: ${game.locationInVillage.y}%;"
                  data-game-id="${game.id}"
                >
                  <div class="flex flex-col items-center">
                    
                    <!-- Korean House / Landmark Visual Icon -->
                    <div class="relative w-20 h-20 md:w-24 md:h-24 bg-white/95 rounded-3xl shadow-xl border-4 border-amber-400 flex items-center justify-center group-hover:border-rose-500 group-hover:shadow-2xl transition">
                      <span class="text-4xl md:text-5xl group-hover:animate-bounce-short">${game.icon}</span>
                      
                      <!-- Decorative Roof Accent -->
                      <div class="absolute -top-3 w-16 h-4 bg-amber-800 rounded-t-full border border-amber-950 flex items-center justify-center">
                        <span class="text-[9px] text-amber-200 font-bold">Hanok</span>
                      </div>
                      
                      <!-- Floating Ping Badge -->
                      <div class="absolute -bottom-2 ${game.badgeColor} text-white font-jua text-[11px] px-2.5 py-0.5 rounded-full shadow">
                        Play
                      </div>
                    </div>

                    <!-- Landmark Name & Game Title -->
                    <div class="mt-2 text-center bg-amber-950/85 backdrop-blur-sm text-white px-3 py-1 rounded-xl shadow border border-amber-500/30">
                      <div class="font-jua text-sm leading-tight">${game.title}</div>
                      <div class="text-[10px] text-amber-300 font-medium">${game.locationInVillage.buildingName}</div>
                    </div>

                  </div>
                </div>
              `).join('')}

              <!-- Village Mascot Character Standing on the Path -->
              <div class="absolute left-1/2 bottom-8 transform -translate-x-1/2 z-30 flex items-center gap-3 bg-white/95 px-5 py-3 rounded-2xl shadow-xl border-2 border-amber-300">
                <span class="text-4xl animate-float">🐯</span>
                <div>
                  <p class="font-jua text-base text-amber-950 leading-tight">Hoya the Tiger</p>
                  <p class="text-xs text-amber-800">"Pick a traditional game to explore!"</p>
                </div>
              </div>

            </div>
          </div>

        </main>

        <!-- Bottom Footer for Kids & Parents -->
        <footer class="bg-amber-100 border-t-2 border-amber-200 py-3 px-4 text-center text-xs text-amber-800 font-medium">
          <p>COPPA & Child Privacy Protected 🛡️ • 100% Ad-Free • Safe & Joyful Traditional Culture Playground</p>
        </footer>
      </div>
    `;
  }

  private initStage() {
    const stageContainer = document.getElementById('game-stage-container') as HTMLElement;
    this.stageManager = new GameStageManager(stageContainer, () => {
      this.handleGameExit();
    });
  }

  private bindGlobalEvents() {
    // Village Node Clicks
    const nodes = document.querySelectorAll('.village-node');
    nodes.forEach(node => {
      node.addEventListener('click', () => {
        const gameId = (node as HTMLElement).dataset.gameId;
        const game = KOREAN_FOLK_GAMES.find(g => g.id === gameId);
        if (game) {
          this.launchGame(game);
        }
      });
    });

    // Home button
    document.getElementById('btn-home')?.addEventListener('click', () => {
      if (this.isGameActive) {
        soundFX.playPop();
        this.stageManager.closeGame();
      }
    });

    // Parent Gate Button
    document.getElementById('btn-parent-gate')?.addEventListener('click', () => {
      parentGate.open(() => {
        alert('🛡️ [Parental Controls & Insights]\n\n• Recommended play limit: 30 minutes\n• Sound & Voice: Normal\n• Progress saving: Safely stored locally\n\nYour child is safely exploring Korean cultural games.');
      });
    });
  }

  private launchGame(game: FolkGameDef) {
    this.isGameActive = true;
    const villageMap = document.getElementById('village-world-map');
    const stageContainer = document.getElementById('game-stage-container');

    villageMap?.classList.add('hidden');
    stageContainer?.classList.remove('hidden');

    this.stageManager.loadGame(game);
  }

  private handleGameExit() {
    this.isGameActive = false;
    const villageMap = document.getElementById('village-world-map');
    const stageContainer = document.getElementById('game-stage-container');

    stageContainer?.classList.add('hidden');
    villageMap?.classList.remove('hidden');

    // Update stamps in header
    const profile = kidsGamification.getProfile();
    const stampsBadge = document.querySelector('header span.bg-amber-400');
    if (stampsBadge) {
      stampsBadge.textContent = `⭐ ${profile.stampsCount} Stamps`;
    }
  }
}

new HorangiVillageApp();
