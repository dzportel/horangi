import * as THREE from 'three';
import confetti from 'canvas-confetti';
import { soundFX } from '../audio';
import { kidsGamification, launchFireworks, showVictoryOverlay } from '../gamification';
import { net } from '../netManager';

// Characters & seat palettes (up to 4 seats)
type Character = 'bunny' | 'tiger';
interface SeatPalette {
  name: string;
  emoji: string;
  character: Character;
  fur: number;
  light: number;
  accent: number;
  badge: string; // tailwind gradient classes
}

const SEAT_PRESETS: SeatPalette[] = [
  { name: 'Sky Bunny', emoji: '🐰', character: 'bunny', fur: 0x7dd3fc, light: 0xe0f2fe, accent: 0xf472b6, badge: 'from-sky-400 to-cyan-500' },
  { name: 'Pink Tiger', emoji: '🐯', character: 'tiger', fur: 0xdb2777, light: 0xfbcfe8, accent: 0x831843, badge: 'from-pink-500 to-rose-600' },
  { name: 'Lavender Bunny', emoji: '🐰', character: 'bunny', fur: 0xa78bfa, light: 0xede9fe, accent: 0xec4899, badge: 'from-violet-400 to-purple-500' },
  { name: 'Mint Tiger', emoji: '🐯', character: 'tiger', fur: 0x34d399, light: 0xd1fae5, accent: 0x065f46, badge: 'from-emerald-400 to-teal-500' }
];

type Mode = 'duel' | 'triple' | 'quad' | 'teams';

const MODE_INFO: { id: Mode; label: string; desc: string; seatCount: number; tokensPerSeat: number }[] = [
  { id: 'duel', label: '1v1', desc: '2 players • 2 tokens each', seatCount: 2, tokensPerSeat: 2 },
  { id: 'triple', label: '1v1v1', desc: '3 players • 1 token each', seatCount: 3, tokensPerSeat: 1 },
  { id: 'quad', label: '1v1v1v1', desc: '4 players • 1 token each', seatCount: 4, tokensPerSeat: 1 },
  { id: 'teams', label: '2v2 Teams', desc: '4 players • 1 token each • Sky+Lavender vs Pink+Mint', seatCount: 4, tokensPerSeat: 1 }
];

interface YutToken {
  seatId: number;
  index: number; // token number within seat
  mesh: THREE.Group;
  character: Character;
  node: number; // -1 = off board, 0..19 = ring stations, 99 = finished
  atCenter: boolean; // waiting on the center spot 방
  centerExit: number; // ring node to walk toward when leaving the center
  shortcutReady: boolean; // landed exactly on a shortcut corner
}

interface Seat {
  id: number;
  name: string;
  emoji: string;
  badge: string;
  character: Character;
  fur: number;
  light: number;
  accent: number;
  isAI: boolean;
  team: number;
  tokens: YutToken[];
}

export class YutNori3DGameEngine {
  private container: HTMLElement;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private animFrameId: number | null = null;

  // 3D Objects
  private yutStickGroups: {
    group: THREE.Group;
    flatMesh: THREE.Mesh;
    roundMesh: THREE.Mesh;
    isFlat: boolean;
  }[] = [];
  private seats: Seat[] = [];
  private allTokens: YutToken[] = [];
  private stationCoords: { x: number; z: number; isCorner: boolean }[] = [];

  // Game config & state
  private gameMode: Mode = 'duel';
  private tokensPerSeat: number = 2;
  private currentSeatIdx: number = 0;
  private gameOver: boolean = false;
  private isTossing: boolean = false;
  private isHoldingToss: boolean = false;
  private tossPower: number = 50;

  // Online 1v1 state
  private netMode: 'local' | 'host' | 'guest' = 'local';
  private hostedRoom = '';

  private get mySeatIdx(): number {
    return this.netMode === 'guest' ? 1 : 0;
  }

  private isSeatRemote(seat: Seat): boolean {
    return this.netMode !== 'local' && seat.id !== this.mySeatIdx;
  }

  // Camera Settings
  private camTargetPos = new THREE.Vector3(0, 9.4, 8.6);
  private camLookTarget = new THREE.Vector3(0, 0.2, 0);

  // Ring node helpers: corners at 0,5,10,15. Drawn diagonals: 0<->10 and 5<->15.
  // Forward shortcuts (skipping ring ahead): 0 -> [center 2 steps] -> 10, and 5 -> [center 2 steps] -> 15.
  private static readonly CORNER_SHORTCUT: Record<number, number> = { 0: 10, 5: 15 };

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.initThreeJS();
    this.bindControls();
    this.startLoop();
  }

  private initDOM() {
    this.container.innerHTML = `
      <div id="yut-3d-wrapper" class="relative w-full h-full bg-slate-950 flex flex-col rounded-3xl overflow-hidden select-none font-sans">
        
        <!-- 3D WebGL Host Container -->
        <div id="yut-3d-host" class="relative w-full h-full cursor-pointer"></div>

        <!-- AAA Kids Action HUD Overlay -->
        <div class="absolute inset-0 pointer-events-none flex flex-col justify-between p-4 md:p-6">
          
          <!-- TOP HUD: Title, Turn indicator, Quiver/Sticks -->
          <div class="w-full flex items-start justify-between gap-3">

            <!-- Left Column: Match Badge + Animated Sticks Panel -->
            <div class="flex flex-col items-start gap-2 max-w-[260px]">
              <div class="flex items-center gap-3 bg-slate-900/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-amber-500/40 shadow-xl pointer-events-auto">
                <span class="text-3xl animate-float">🎋</span>
                <div>
                  <div class="flex items-center gap-2">
                    <h3 class="font-jua text-lg text-white tracking-wide">YUT NORI 3D: TIGER'S RACE</h3>
                    <span id="turn-badge" class="bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase">
                      Your Turn
                    </span>
                  </div>
                  <div class="flex items-center gap-2 text-xs text-amber-300 font-bold">
                    <span>Joseon Wooden Mat (말판)</span>
                    <span>•</span>
                    <span>⭐ Anti-Flicker HD</span>
                  </div>
                </div>
              </div>

              <!-- Animated 4-Sticks Panel (Character Reactions!) -->
              <div id="sticks-summary-hud" class="bg-slate-950/85 backdrop-blur-md p-2.5 rounded-2xl border-2 border-amber-400 shadow-2xl pointer-events-auto w-full">
                <div class="flex items-center gap-1.5 mb-1.5">
                  <span class="text-lg animate-wiggle inline-block">🎋</span>
                  <span class="text-[10px] font-black text-amber-300 tracking-widest uppercase">Stick Faces</span>
                </div>
                <div class="flex flex-col gap-1">
                  <div id="stick-hud-0" class="stick-chip px-2 py-1 bg-amber-100 text-emerald-700 font-black rounded-lg text-[11px] border border-amber-400 flex items-center gap-1.5"><span class="text-sm">⚪</span><span>#1 FLAT (배)</span></div>
                  <div id="stick-hud-1" class="stick-chip px-2 py-1 bg-amber-100 text-emerald-700 font-black rounded-lg text-[11px] border border-amber-400 flex items-center gap-1.5"><span class="text-sm">⚪</span><span>#2 FLAT (배)</span></div>
                  <div id="stick-hud-2" class="stick-chip px-2 py-1 bg-slate-900 text-amber-200 font-black rounded-lg text-[11px] border border-slate-600 flex items-center gap-1.5"><span class="text-sm">🪵</span><span>#3 ROUND (등)</span></div>
                  <div id="stick-hud-3" class="stick-chip px-2 py-1 bg-slate-900 text-amber-200 font-black rounded-lg text-[11px] border border-slate-600 flex items-center gap-1.5"><span class="text-sm">🪵</span><span>#4 ROUND (등)</span></div>
                </div>
                <div id="mascot-react" class="mt-2 flex items-center gap-1.5 bg-amber-100 rounded-xl px-2 py-1.5">
                  <span id="mascot-react-icon" class="text-base animate-float inline-block">🐰</span>
                  <span id="mascot-react-text" class="text-[10px] font-bold text-amber-950 leading-tight">Toss the sticks to see your luck!</span>
                </div>
              </div>
            </div>

            <!-- Right: Seat Scores & Token Progress (rebuilt per match) -->
            <div id="seats-panel" class="flex items-center gap-4 bg-slate-900/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-slate-700 shadow-xl pointer-events-auto">
            </div>
          </div>

          <!-- Token Chooser (appears after a human toss) -->
          <div id="token-chooser" class="w-full flex justify-center pointer-events-auto">
          </div>

          <!-- BOTTOM HUD: Power Meter & Action Controls -->
          <div class="w-full flex flex-col sm:flex-row items-end justify-between gap-3 pointer-events-auto pb-1">
            
            <!-- Quick Tip Bar -->
            <div class="bg-slate-900/90 backdrop-blur-md px-3.5 py-2 rounded-xl border border-slate-700 text-xs text-slate-300 shadow-xl flex items-center gap-2">
              <span class="text-amber-400 text-base">💡</span>
              <span id="yut-guide-text"><b>Hold Toss Button</b> to charge throw height, then release to cast sticks!</span>
            </div>

            <!-- Dynamic Stick Toss Power Meter -->
            <div class="w-full sm:w-72 bg-slate-900/90 backdrop-blur-md px-3 py-2 rounded-xl border border-slate-700 shadow-2xl">
              <div class="flex justify-between text-xs font-bold text-slate-300 mb-1">
                <span>TOSS HEIGHT / FORCE</span>
                <span id="yut-power-val" class="text-amber-400 font-mono">0%</span>
              </div>
              <div class="relative w-full h-3 bg-slate-800 rounded-full overflow-hidden p-0.5 border border-slate-600">
                <div id="yut-power-bar" class="h-full bg-gradient-to-r from-yellow-400 via-amber-500 to-rose-600 rounded-full transition-all duration-75" style="width: 0%;"></div>
              </div>
            </div>

            <!-- Action Buttons -->
            <div class="flex items-center gap-2">
              <button id="btn-toss-3d" disabled class="px-6 py-3 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 text-white font-jua rounded-2xl text-lg shadow-xl shadow-orange-500/30 border-b-4 border-orange-800 transition flex items-center gap-2 cursor-pointer">
                <span>🎋 TOSS YUT!</span>
              </button>
            </div>

          </div>
        </div>

        <!-- Big Cinematic Roll Result Banner -->
        <div id="roll-feedback-banner" class="absolute top-24 left-1/2 transform -translate-x-1/2 pointer-events-none opacity-0 transition-opacity duration-300 text-center z-30">
          <div id="roll-pill" class="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600 text-white font-jua text-4xl px-10 py-3.5 rounded-3xl shadow-2xl border-2 border-amber-300 animate-bounce-short">
            DO (도) +1
          </div>
        </div>

        <!-- Multiplayer Setup Modal (shown before the match starts) -->
        <div id="yut-setup" class="absolute inset-0 z-40 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div class="bg-slate-900 rounded-3xl p-6 max-w-lg w-full shadow-2xl border-4 border-amber-400 text-center max-h-full overflow-auto">
            <div class="text-5xl mb-2">🎲</div>
            <h3 class="font-jua text-2xl text-white mb-1">Choose Your Race!</h3>
            <p class="text-xs text-amber-300 font-bold mb-4">Play together on this screen — pass the device between turns. Any seat can be a friendly AI!</p>

            <div class="grid grid-cols-2 gap-2 mb-4">
              ${MODE_INFO.map(m => `
                <button data-mode="${m.id}" class="mode-btn bg-slate-800 hover:bg-slate-700 border-2 ${m.id === 'duel' ? 'border-amber-400' : 'border-slate-600'} rounded-2xl p-3 text-left transition">
                  <div class="font-jua text-lg text-white leading-tight">${m.label}</div>
                  <div class="text-[10px] text-slate-300 font-bold leading-snug mt-0.5">${m.desc}</div>
                </button>
              `).join('')}
            </div>

            <div class="bg-slate-800 rounded-2xl p-3 mb-4 text-left">
              <div class="text-[10px] font-black text-amber-300 uppercase tracking-wider mb-2">Opponents</div>
              <div id="ai-toggles" class="flex flex-col gap-2"></div>
            </div>

            <button id="btn-start-match" class="w-full py-4 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 active:scale-95 text-white font-jua text-2xl rounded-2xl shadow-lg border-b-4 border-orange-800 transition">
              🎬 Start Race!
            </button>

            <div class="mt-4 border-t-2 border-dashed border-amber-500/40 pt-4">
              <p class="text-[11px] text-amber-300 font-black uppercase tracking-wider mb-1">🌐 Race a friend online!</p>
              <p class="text-[10px] text-slate-400 font-bold mb-2">1v1 duel — host here, then your friend joins from another device/tab!</p>
              <div class="flex flex-col gap-2">
                <button id="btn-yut-quick" class="w-full py-3 bg-gradient-to-r from-violet-500 to-indigo-600 text-white font-jua text-lg rounded-2xl shadow border-b-4 border-indigo-800 active:scale-95 transition">
                  ⚡ Quick Match — find any open duel!
                </button>
                <button id="btn-yut-host" class="w-full py-3 bg-gradient-to-r from-sky-500 to-blue-600 text-white font-jua text-lg rounded-2xl shadow border-b-4 border-blue-800 active:scale-95 transition">
                  🏠 Host an online duel (get code)
                </button>
                <div class="flex gap-2">
                  <input id="yut-code-input" maxlength="4" placeholder="CODE" class="flex-1 min-w-0 px-3 py-2.5 text-center font-jua text-lg uppercase tracking-widest rounded-xl border-2 border-amber-300/50 focus:border-amber-400 outline-none" />
                  <button id="btn-yut-join" class="px-4 py-2.5 bg-gradient-to-r from-fuchsia-500 to-violet-600 text-white font-jua rounded-xl shadow border-b-4 border-violet-800 active:scale-95 transition">
                    Join
                  </button>
                </div>
                <p id="yut-net-status" class="text-xs text-slate-400 font-bold min-h-[16px]"></p>
              </div>
            </div>
          </div>
        </div>

      </div>
    `;
  }

  private initThreeJS() {
    const host = document.getElementById('yut-3d-host') as HTMLElement;
    const width = host.clientWidth || 800;
    const height = host.clientHeight || 500;

    // 1. Scene — warm Joseon dusk with a hanok village around the courtyard
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xd8c8a8, 0.016);

    // 2. Camera with Clear Angled View
    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 100);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camLookTarget);

    // 3. Renderer with logarithmic depth buffer to ELIMINATE Z-fighting & flicker completely!
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);

    // 4. Golden-hour lights: warm ambient + sky bounce + sunset sun
    const ambientLight = new THREE.AmbientLight(0xf3ead9, 0.68);
    this.scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xb6d3ef, 0x63513a, 0.95);
    this.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffddb0, 1.65);
    sunLight.position.set(10, 15, 8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.left = -24;
    sunLight.shadow.camera.right = 24;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -24;
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = 55;
    sunLight.shadow.bias = -0.0004;
    this.scene.add(sunLight);

    // 5. Build Environment & Anti-Flicker Solid Board
    this.buildJoseonCourtyard();
    this.buildSolidYutBoard();
    this.buildHighContrastSticks();

    window.addEventListener('resize', this.onResize);
  }

  // Shared hanok-village materials (built once, reused for every structure)
  private matHanji!: THREE.MeshStandardMaterial;
  private matGiwa!: THREE.MeshStandardMaterial;
  private matStone!: THREE.MeshStandardMaterial;
  private matWood!: THREE.MeshStandardMaterial;
  private matLantern!: THREE.MeshStandardMaterial;

  private buildJoseonCourtyard() {
    // Shared materials & hand-painted canvas textures
    this.matHanji = new THREE.MeshStandardMaterial({ map: this.createHanjiWallTexture(), roughness: 0.9 });
    this.matGiwa = new THREE.MeshStandardMaterial({ map: this.createGiwaTexture(), roughness: 0.75 });
    this.matStone = new THREE.MeshStandardMaterial({ map: this.createStoneWallTexture(), roughness: 0.95 });
    this.matWood = new THREE.MeshStandardMaterial({ color: 0x4a2f1a, roughness: 0.8 });
    this.matLantern = new THREE.MeshStandardMaterial({ color: 0xffc06a, emissive: 0xff9a3c, emissiveIntensity: 0.85, roughness: 0.55 });

    // ---- Sunset sky dome ----
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(52, 32, 18),
      new THREE.MeshBasicMaterial({ map: this.createSkyTexture(), side: THREE.BackSide, fog: false })
    );
    this.scene.add(sky);

    // ---- Rolling green hills far on the horizon (never near the village) ----
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x3d6347, roughness: 1 });
    [[-26, -48, 18], [2, -58, 24], [26, -46, 16], [-42, -30, 20], [44, -22, 19], [-44, 14, 18]].forEach(([x, z, r]) => {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), hillMat);
      hill.position.set(x, -0.2, z);
      hill.scale.y = 0.42;
      this.scene.add(hill);
    });

    // ---- Grass meadow beyond the deck ----
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ map: this.createGrassTexture(), roughness: 1 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -0.03;
    grass.receiveShadow = true;
    this.scene.add(grass);

    // ---- Raised wooden hanok deck (maru) under the board ----
    const deckTex = this.createWoodDeckTexture();
    const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.7 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.24, 11.4), deckMat);
    deck.position.y = 0.1;
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.scene.add(deck);

    // Stone edging around the deck
    const edgeMat = new THREE.MeshStandardMaterial({ map: this.createStoneWallTexture(), roughness: 0.95 });
    const edgeN = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.34, 0.7), edgeMat);
    edgeN.position.set(0, 0.03, -6.05);
    const edgeS = edgeN.clone();
    edgeS.position.z = 6.05;
    const edgeE = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.34, 12.8), edgeMat);
    edgeE.position.set(7.05, 0.03, 0);
    const edgeW = edgeE.clone();
    edgeW.position.x = -7.05;
    [edgeN, edgeS, edgeE, edgeW].forEach(e => {
      e.castShadow = true;
      e.receiveShadow = true;
      this.scene.add(e);
    });

    // Stepping-stone path to the courtyard opening
    [7.35, 8.15, 8.95].forEach((z, i) => {
      const stone = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 1.3), edgeMat);
      stone.position.set(i % 2 === 0 ? 0.35 : -0.4, 0.02, z);
      stone.rotation.y = (Math.random() - 0.5) * 0.25;
      stone.castShadow = true;
      stone.receiveShadow = true;
      this.scene.add(stone);
    });

    // ---- Traditional stone courtyard walls (doldam) with wooden rails ----
    this.addWall(20.5, 0, -8.4, 0);          // north wall
    this.addWall(14, 9.7, -1.4, Math.PI / 2); // east wall
    this.addWall(14, -9.7, -1.4, Math.PI / 2); // west wall

    // ---- Hanok buildings with curved giwa roofs behind the walls ----
    this.addHanok(-6.6, -11.6, 6.6, 4.8, 0);
    this.addHanok(0, -14.4, 8.2, 5.0, 0);
    this.addHanok(6.6, -11.6, 6.6, 4.8, 0);
    this.addHanok(13.2, -6.5, 5.6, 6.6, Math.PI / 2);
    this.addHanok(-13.2, -6.5, 5.6, 6.6, Math.PI / 2);

    // ---- Pine trees scattered around the village ----
    this.addPine(-11.4, 0.6, 1.05);
    this.addPine(11.4, 1.6, 0.95);
    this.addPine(-11, -10, 1.1);
    this.addPine(11, -10.4, 1);
    this.addPine(-5, -19, 1.15);
    this.addPine(5.6, -20.4, 0.9);
    this.addPine(15.2, 2.2, 1.1);
    this.addPine(-15.6, 1.8, 0.95);

    // ---- Stone lanterns guarding the courtyard opening ----
    this.addStoneLantern(-6.4, 6.85);
    this.addStoneLantern(6.4, 6.85);

    // ---- Red wooden colonnade pillars with hanging paper lanterns ----
    const pillarGeo = new THREE.CylinderGeometry(0.28, 0.28, 6.4, 14);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x9f2f2f, roughness: 0.45 });
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x2b201a, roughness: 0.9 });

    [-5.5, 5.5].forEach(x => {
      [-4.5, 0, 4.5].forEach(z => {
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.set(x, 3.42, z);
        pillar.castShadow = true;
        this.scene.add(pillar);

        // Paper lantern hanging from the pillar top
        const lx = x > 0 ? x - 0.7 : x + 0.7;
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.3, 6), cordMat);
        cord.position.set(lx, 5.45, z);
        this.scene.add(cord);

        const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), this.matLantern);
        lantern.position.set(lx, 4.1, z);
        lantern.scale.y = 0.95;
        this.scene.add(lantern);
      });
    });
  }

  // Stone wall segment with a wooden top rail
  private addWall(len: number, x: number, z: number, ry: number) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = ry;

    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.75, 0.55), this.matStone);
    wall.position.y = 0.88;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, len + 0.2, 8), this.matWood);
    rail.rotation.z = Math.PI / 2;
    rail.position.y = 1.88;
    rail.castShadow = true;
    group.add(rail);

    this.scene.add(group);
  }

  // A hanok: stone plinth, hanji paper walls, corner columns and a curved giwa hip roof
  private addHanok(cx: number, cz: number, w: number, d: number, ry: number) {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = ry;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.35, d + 0.5), this.matStone);
    plinth.position.y = 0.17;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, 2.9, d), this.matHanji);
    body.position.y = 1.8;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const colGeo = new THREE.CylinderGeometry(0.12, 0.13, 3.3, 10);
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz]) => {
      const col = new THREE.Mesh(colGeo, this.matWood);
      col.position.set(sx * (w / 2), 2, sz * (d / 2));
      col.castShadow = true;
      g.add(col);
    });

    const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.28, d + 0.9), this.matWood);
    beam.position.y = 3.5;
    beam.castShadow = true;
    g.add(beam);

    // Hip roof: 4-sided cone flattened into a wide rectangular pyramid (giwa tiles)
    const roofGeo = new THREE.ConeGeometry(1, 1.55, 4, 1);
    roofGeo.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeo, this.matGiwa);
    roof.scale.set(((w + 1.5) / 2) * Math.SQRT2, 1, ((d + 1.5) / 2) * Math.SQRT2);
    roof.position.y = 3.36 + 1.55 / 2;
    roof.castShadow = true;
    g.add(roof);

    this.scene.add(g);
  }

  // Tall Korean pine tree
  private addPine(x: number, z: number, s: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(s);

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.2, 1.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x4a3221, roughness: 0.9 })
    );
    trunk.position.y = 0.7;
    trunk.castShadow = true;
    g.add(trunk);

    const needle = new THREE.MeshStandardMaterial({ color: 0x2c5138, roughness: 1 });
    [[1.15, 1.7, 1.9], [0.85, 1.4, 2.9], [0.55, 1.1, 3.75]].forEach(([r, h, y]) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10), needle);
      cone.position.y = y;
      cone.castShadow = true;
      g.add(cone);
    });

    this.scene.add(g);
  }

  // Traditional Korean stone lantern
  private addStoneLantern(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.25, 0.7), this.matStone);
    base.position.y = 0.12;
    base.castShadow = true;
    g.add(base);

    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 1.0, 8), this.matStone);
    column.position.y = 0.75;
    column.castShadow = true;
    g.add(column);

    const fireBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.38, 0.42),
      new THREE.MeshStandardMaterial({ color: 0xffe9b8, emissive: 0xffc46a, emissiveIntensity: 0.6, roughness: 0.6 })
    );
    fireBox.position.y = 1.45;
    g.add(fireBox);

    const roofGeo = new THREE.ConeGeometry(0.44, 0.3, 4, 1);
    roofGeo.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeo, this.matStone);
    roof.position.y = 1.82;
    roof.castShadow = true;
    g.add(roof);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), this.matStone);
    finial.position.y = 2.05;
    g.add(finial);

    this.scene.add(g);
  }

  // Sunset sky: deep indigo fading to a golden Joseon horizon
  private createSkyTexture(): THREE.CanvasTexture {
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, '#1d3f63');
    grad.addColorStop(0.42, '#47759c');
    grad.addColorStop(0.66, '#8fb3c9');
    grad.addColorStop(0.82, '#f0c98d');
    grad.addColorStop(0.94, '#f7dfa9');
    grad.addColorStop(1, '#efe0bd');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    // Faint early stars near the top
    for (let i = 0; i < 130; i++) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.35})`;
      const y = Math.random() * S * 0.35;
      const x = Math.random() * S;
      ctx.fillRect(x, y, 1.5, 1.5);
    }

    // Soft wispy clouds drifting over the horizon
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(255,244,224,${0.05 + Math.random() * 0.09})`;
      ctx.beginPath();
      ctx.ellipse(
        Math.random() * S,
        S * (0.6 + Math.random() * 0.26),
        25 + Math.random() * 85,
        3 + Math.random() * 7,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // Grass: dense midnight-green Korean meadow
  private createGrassTexture(): THREE.CanvasTexture {
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#3f6242';
    ctx.fillRect(0, 0, S, S);

    const shades = ['#3d6b42', '#527e56', '#365c3d', '#5c8a62', '#31503a'];
    for (let i = 0; i < 5200; i++) {
      ctx.fillStyle = shades[Math.floor(Math.random() * shades.length)];
      ctx.fillRect(Math.random() * S, Math.random() * S, 1.5, 3 + Math.random() * 6);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 16);
    return tex;
  }

  // Wooden deck planks (maru floor): warm persimmon wood with grain & knots
  private createWoodDeckTexture(): THREE.CanvasTexture {
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    const tints = ['#9a6d40', '#93663a', '#a17344', '#8f6136'];
    for (let row = 0; row < 8; row++) {
      ctx.fillStyle = tints[row % tints.length];
      ctx.fillRect(0, row * 64, S, 64);
      ctx.fillStyle = '#503016';
      ctx.fillRect(0, row * 64, S, 3);
    }

    // Long wood grain
    for (let i = 0; i < 2400; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,233,200,0.06)';
      ctx.fillRect(Math.random() * S, Math.random() * S, 25 + Math.random() * 70, 1);
    }

    // Occasional knots
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = 'rgba(60,35,15,0.5)';
      ctx.beginPath();
      ctx.ellipse(Math.random() * S, Math.random() * S, 3 + Math.random() * 4, 2 + Math.random() * 3, Math.random(), 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    return tex;
  }

  // Giwa roof tiles: rows of dark terracotta arcs
  private createGiwaTexture(): THREE.CanvasTexture {
    const S = 256;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#7c3126';
    ctx.fillRect(0, 0, S, S);

    const rowH = 32;
    for (let row = 0; row < 8; row++) {
      const y = row * rowH + rowH / 2;
      ctx.fillStyle = 'rgba(40,14,8,0.35)';
      ctx.fillRect(0, row * rowH - 2, S, 4);

      for (let i = 0; i < 18; i++) {
        const x = i * 16 + (row % 2 ? 8 : 0);
        ctx.strokeStyle = '#5b2118';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, 8, Math.PI, 0);
        ctx.stroke();

        ctx.fillStyle = '#a04a33';
        ctx.beginPath();
        ctx.arc(x, y, 6, Math.PI, 0);
        ctx.fill();

        ctx.fillStyle = 'rgba(255,190,140,0.25)';
        ctx.beginPath();
        ctx.arc(x - 2, y - 2, 3.5, Math.PI, 0);
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    return tex;
  }

  // Doldam stone wall blocks with mortar joints
  private createStoneWallTexture(): THREE.CanvasTexture {
    const S = 256;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#6d7276';
    ctx.fillRect(0, 0, S, S);

    const rowH = 42;
    for (let row = 0; row < 6; row++) {
      const y = row * rowH;
      let x = -((row * 27) % 60);
      while (x < S) {
        const bw = 44 + Math.random() * 22;
        const bh = rowH - 8;
        const shade = 132 + Math.floor(Math.random() * 22);
        ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 7})`;
        ctx.fillRect(x, y, bw, bh);
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x, y + bh - 3, bw, 3);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x, y, bw, 3);
        x += bw + 8;
      }
    }

    // Weathering speckle
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},0.05)`;
      ctx.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    return tex;
  }

  // Hanji paper wall with dark wood door lattice (window panels)
  private createHanjiWallTexture(): THREE.CanvasTexture {
    const S = 256;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#e9d6ae';
    ctx.fillRect(0, 0, S, S);

    // Paper fiber grain
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(160,130,90,0.05)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5);
    }

    // Wood lattice frame
    ctx.fillStyle = '#503111';
    ctx.fillRect(0, 0, S, 12);
    ctx.fillRect(0, S - 12, S, 12);
    ctx.fillRect(0, 0, 12, S);
    ctx.fillRect(S - 12, 0, 12, S);
    ctx.fillRect(0, S / 2 - 5, S, 10);

    // Vertical slats
    for (let x = 34; x < S - 20; x += 21) {
      ctx.fillRect(x, 12, 7, S - 24);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    return tex;
  }

  // Anti-flicker solid wooden board + printed najeon cloth top + 20 ring stations
  private buildSolidYutBoard() {
    const boardGeo = new THREE.BoxGeometry(6.6, 0.3, 6.6);
    const boardMat = new THREE.MeshStandardMaterial({ color: 0x7a4f2a, roughness: 0.7 });
    const board = new THREE.Mesh(boardGeo, boardMat);
    board.position.y = 0.15;
    board.receiveShadow = true;
    board.castShadow = true;
    this.scene.add(board);

    // Cloth mat covering the top face (6-sided box: top face gets the texture)
    const clothGeo = new THREE.BoxGeometry(6.1, 0.1, 6.1);
    const clothTex = this.createClothBoardTexture();
    const plugMat = new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.95 });
    const topMat = new THREE.MeshStandardMaterial({ map: clothTex, roughness: 0.95 });
    const cloth = new THREE.Mesh(clothGeo, [plugMat, plugMat, topMat, plugMat, plugMat, plugMat]);
    cloth.position.y = 0.31;
    cloth.receiveShadow = true;
    this.scene.add(cloth);

    // 20 ring stations around a square track (corners at 0,5,10,15)
    this.stationCoords = [];
    const half = 2.4;
    for (let i = 0; i < 20; i++) {
      let x = 0, z = 0;
      if (i < 5) { x = half - (i / 5) * (half * 2); z = half; }
      else if (i < 10) { x = -half; z = half - ((i - 5) / 5) * (half * 2); }
      else if (i < 15) { x = -half + ((i - 10) / 5) * (half * 2); z = -half; }
      else { x = half; z = -half + ((i - 15) / 5) * (half * 2); }
      this.stationCoords.push({ x, z, isCorner: i % 5 === 0 });
    }
  }

  // Hand-painted yut board cloth: dark fabric, glowing track, diagonal shortcuts & MARKS
  private createClothBoardTexture(): THREE.CanvasTexture {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    // Woven fabric base
    ctx.fillStyle = '#1b1b1f';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.25)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 3, 1 + Math.random() * 2);
    }

    // Square track coordinates: 2.4 half-side → ring square in board pixels
    const pos = (t: number) => (t / 6.1 + 0.5) * size;
    const ink = '#f5f5f2';

    // A wobbly hand-drawn track line between two stations
    const trackLine = (x1: number, y1: number, x2: number, y2: number, w: number) => {
      ctx.strokeStyle = ink;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const f = i / 24;
        const x = x1 + (x2 - x1) * f + (Math.random() - 0.5) * 2;
        const y = y1 + (y2 - y1) * f + (Math.random() - 0.5) * 2;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    const circle = (x: number, y: number, r: number) => {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    // Big Joseon station diamond
    const diamond = (x: number, y: number, r: number) => {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.stroke();
      circle(x, y, 15);
    };

    // Ring corners
    const cMin = pos(-2.4), cMax = pos(2.4);
    trackLine(cMin, cMin, cMax, cMin, 8);
    trackLine(cMax, cMin, cMax, cMax, 8);
    trackLine(cMax, cMax, cMin, cMax, 8);
    trackLine(cMin, cMax, cMin, cMin, 8);

    // Crossing diagonals (the drawn 0<->10 and 5<->15 diagonals)
    trackLine(cMin, cMin, cMax, cMax, 8);
    trackLine(cMax, cMin, cMin, cMax, 8);

    [[cMin, cMin], [cMax, cMin], [cMax, cMax], [cMin, cMax]].forEach(([x, y]) => diamond(x, y, 50));

    // Regular station dots along each side
    [pos(1.44), pos(0.48), pos(-0.48), pos(-1.44)].forEach(x => {
      circle(x, cMin, 16);
      circle(x, cMax, 16);
      circle(cMin, x, 16);
      circle(cMax, x, 16);
    });

    // Big center diamond (the 방 / exit hub)
    diamond(size / 2, size / 2, 62);

    // Triple diagonal tick marks near corners (shortcut arrows)
    const tripleTicks = (x: number, y: number, a: number, b: number) => {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      [-12, 2].forEach(i => {
        ctx.beginPath();
        ctx.moveTo(x - a * 12 - b * i, y - b * 12 + a * i);
        ctx.lineTo(x + a * 6 - b * i, y + b * 6 + a * i);
        ctx.lineTo(x - a * 6 - b * i - a * 10, y - b * 6 + a * i + a * 10);
        ctx.stroke();
      });
    };
    tripleTicks(pos(0), cMin, -1, 0);
    tripleTicks(cMin, pos(0), 0, -1);
    tripleTicks(pos(0), cMax, 1, 0);
    tripleTicks(cMax, pos(0), 0, 1);

    // START / FINISH labels
    ctx.fillStyle = ink;
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START', cMin + 110, cMin - 46);
    ctx.fillText('FINISH', cMax - 110, cMax + 46);

    // Edge ribbons + gold center rail
    ctx.fillStyle = '#d63384';
    ctx.fillRect(0, 0, size, 26);
    ctx.fillStyle = '#2aa8c4';
    ctx.fillRect(0, 998, size, 26);
    ctx.fillStyle = '#f2c53d';
    ctx.fillRect(pos(2.72), 0, 42, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  // Bright, high-contrast carved wooden yut sticks (one red Back-Do dot!)
  private buildHighContrastSticks() {
    this.yutStickGroups = [];
    const stickLength = 1.4;
    const stickRadius = 0.16;
    const woodTex = this.createWoodTexture();

    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();

      // Rounded birch wooden body (full cylinder lying along Z) — flat carved face
      const stickGeo = new THREE.CylinderGeometry(stickRadius, stickRadius, stickLength, 20);
      const stickMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.55 });
      const body = new THREE.Mesh(stickGeo, stickMat);
      body.rotation.set(0, Math.PI / 2, Math.PI / 2);
      body.castShadow = true;
      group.add(body);

      // Carved flat face slightly proud of the cylinder
      const flatGeo = new THREE.BoxGeometry(stickRadius * 1.9, 0.05, stickLength * 0.92);
      const flatMat = new THREE.MeshStandardMaterial({ color: 0xf3e6c4, roughness: 0.6 });
      const flat = new THREE.Mesh(flatGeo, flatMat);
      flat.position.y = stickRadius * 0.6;
      flat.castShadow = true;
      group.add(flat);

      // Curved-side ribs
      for (let z = -0.4; z <= 0.4; z += 0.4) {
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.012, 0.09),
          new THREE.MeshStandardMaterial({ color: 0x4a2c17, roughness: 0.85 })
        );
        rib.position.set(0, 0.126, z);
        group.add(rib);
      }

      // Back-Do marker: red dot on stick #4's flat face
      if (i === 3) {
        const dot = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 0.012, 16),
          new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4 })
        );
        dot.position.set(0, 0.132, -0.55);
        group.add(dot);
      }

      const x = (i - 1.5) * 0.9;
      group.position.set(x, 0.52, 0);
      this.scene.add(group);
      this.yutStickGroups.push({ group, flatMesh: flat, roundMesh: body, isFlat: true });
    }
  }

  // Wooden birch-grain yut stick texture with carved 배 / 등 marks
  private createWoodTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#e0bf8d';
    ctx.fillRect(0, 0, 256, 256);

    // Vertical wood grain strokes
    for (let i = 0; i < 55; i++) {
      ctx.strokeStyle = `rgba(150, 105, 55, ${0.06 + Math.random() * 0.12})`;
      ctx.lineWidth = 1 + Math.random() * 3;
      ctx.beginPath();
      const x = Math.random() * 256;
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + 10, 64, x - 10, 192, x + 6, 256);
      ctx.stroke();
    }

    // Carved marks on the flat face
    const ink = 'rgba(45, 25, 10, 0.92)';
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.font = 'bold 56px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineCap = 'round';

    // Carved arc-line-stroke emblem (the stick-face motif)
    const carveMark = (x: number, y: number) => {
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(x, y, 30, 22, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 34, y + 16);
      ctx.lineTo(x + 34, y - 16);
      ctx.stroke();
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 14, y - 24);
      ctx.quadraticCurveTo(x, y - 38, x + 16, y - 26);
      ctx.stroke();
    };

    [64, 192].forEach(x => {
      ctx.fillText('배', x, 44);
      carveMark(x, 128);
      ctx.fillText('등', x, 212);
    });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  selectedMode: Mode = 'duel';
  aiTimer: number | null = null;

  // Sky Bunny mascot — hop-token (kid-friendly, chibi)
  private createBunny(p: SeatPalette): THREE.Group {
    const mat = (color: number, roughness = 0.6): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ color, roughness });
    const g = new THREE.Group();
    const fur = mat(p.fur);
    const light = mat(p.light);
    const accent = mat(p.accent);
    const dark = mat(0x1e293b, 0.3);

    // Body
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), fur);
    body.scale.set(1, 1.1, 0.9);
    body.position.y = 0.24;
    body.castShadow = true;
    g.add(body);

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), fur);
    head.position.y = 0.62;
    head.castShadow = true;
    g.add(head);

    // Ears
    [-0.11, 0.11].forEach(x => {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.26, 4, 10), fur);
      ear.position.set(x, 0.94, -0.02);
      ear.rotation.z = x > 0 ? -0.12 : 0.12;
      ear.castShadow = true;
      g.add(ear);
      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.15, 4, 8), light);
      inner.position.set(x, 0.93, 0.035);
      inner.rotation.z = x > 0 ? -0.12 : 0.12;
      g.add(inner);
    });

    // Eyes and cheeks
    [-0.09, 0.09].forEach(x => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), dark);
      eye.position.set(x, 0.66, 0.22);
      g.add(eye);
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), accent);
      cheek.position.set(x * 1.9, 0.58, 0.18);
      g.add(cheek);
    });

    // Nose
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), accent);
    nose.position.set(0, 0.6, 0.25);
    g.add(nose);

    // Feet
    [-0.1, 0.1].forEach(x => {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), light);
      foot.position.set(x, 0.06, 0.06);
      g.add(foot);
    });

    // Round tail
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), light);
    tail.position.set(0, 0.24, -0.2);
    g.add(tail);

    return g;
  }

  // Pink Tiger mascot — hop-token
  private createTiger(p: SeatPalette): THREE.Group {
    const mat = (color: number, roughness = 0.6): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ color, roughness });
    const g = new THREE.Group();
    const fur = mat(p.fur);
    const light = mat(p.light);
    const accent = mat(p.accent, 0.5);
    const dark = mat(0x1e293b, 0.3);

    // Body
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), fur);
    body.scale.set(1, 1.1, 0.9);
    body.position.y = 0.24;
    body.castShadow = true;
    g.add(body);

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), fur);
    head.position.y = 0.62;
    head.castShadow = true;
    g.add(head);

    // Muzzle
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), light);
    muzzle.scale.set(1.2, 0.8, 0.6);
    muzzle.position.set(0, 0.56, 0.2);
    g.add(muzzle);

    // Ears
    [-0.16, 0.16].forEach(x => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), fur);
      ear.position.set(x, 0.88, 0);
      ear.castShadow = true;
      g.add(ear);
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), accent);
      inner.position.set(x * 1.12, 0.93, 0);
      g.add(inner);
    });

    // Eyes
    [-0.09, 0.09].forEach(x => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), dark);
      eye.position.set(x, 0.66, 0.22);
      g.add(eye);
    });

    // Nose
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), accent);
    nose.position.set(0, 0.58, 0.27);
    g.add(nose);

    // Whisker arcs
    [0.16, 0.3].forEach(y => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.022, 8, 24), accent);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      g.add(ring);
    });

    // Teeth
    [-0.06, 0.06].forEach(x => {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.02), accent);
      tooth.position.set(x, 0.74, 0.22);
      tooth.rotation.z = x > 0 ? -0.4 : 0.4;
      g.add(tooth);
    });

    // Feet
    [-0.1, 0.1].forEach(x => {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), fur);
      foot.position.set(x, 0.06, 0.06);
      g.add(foot);
    });

    // Tail with light tip
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.22, 4, 10), fur);
    tail.position.set(0, 0.3, -0.24);
    tail.rotation.x = 0.9;
    g.add(tail);
    const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), accent);
    tailTip.position.set(0, 0.44, -0.33);
    g.add(tailTip);

    return g;
  }

  private refreshSetupModal() {
    document.querySelectorAll('.mode-btn').forEach(el => {
      el.className = `mode-btn bg-slate-800 hover:bg-slate-700 border-2 ${(el as HTMLElement).dataset.mode === this.selectedMode ? 'border-amber-400' : 'border-slate-600'} rounded-2xl p-3 text-left transition`;
    });
    const panel = document.getElementById('ai-toggles');
    if (!panel) return;
    const mode = MODE_INFO.find(m => m.id === this.selectedMode)!;
    panel.innerHTML = Array.from({ length: mode.seatCount - 1 }, (_, i) => {
      const preset = SEAT_PRESETS[i + 1];
      return `
        <label class="flex items-center justify-between bg-slate-900 rounded-xl px-3 py-2 cursor-pointer">
          <span class="text-sm text-white font-bold">${preset.emoji} ${preset.name}</span>
          <span class="flex items-center gap-2">
            <input type="checkbox" id="ai-seat-${i + 1}" checked class="w-4 h-4 accent-amber-500 cursor-pointer" />
            <span class="text-[10px] font-black text-amber-400 uppercase tracking-wider">AI</span>
          </span>
        </label>`;
    }).join('');
  }

  private startMatch() {
    const mode = MODE_INFO.find(m => m.id === this.selectedMode)!;
    this.gameMode = mode.id;
    this.tokensPerSeat = mode.tokensPerSeat;
    this.seats = [];
    this.allTokens = [];
    this.gameOver = false;
    this.pendingRolls = [];
    this.phase = 'setup';
    this.currentSeatIdx = 0;
    for (let i = 0; i < mode.seatCount; i++) {
      const preset = SEAT_PRESETS[i];
      let isAI = false;
      if (i > 0 && this.netMode === 'local') {
        const el = document.getElementById(`ai-seat-${i}`);
        isAI = !el || (el as HTMLInputElement).checked;
      }
      const seat: Seat = {
        id: i, name: preset.name, emoji: preset.emoji, badge: preset.badge,
        character: preset.character, fur: preset.fur, light: preset.light, accent: preset.accent,
        isAI, team: this.gameMode === 'teams' ? i % 2 : i, tokens: []
      };
      for (let t = 0; t < this.tokensPerSeat; t++) {
        const mesh = preset.character === 'bunny' ? this.createBunny(preset) : this.createTiger(preset);
        mesh.scale.set(0.82, 0.72, 0.82);
        this.scene.add(mesh);
        const token: YutToken = {
          seatId: i, index: t, mesh, character: preset.character,
          node: -1, atCenter: false, centerExit: 0, shortcutReady: false
        };
        seat.tokens.push(token);
        this.allTokens.push(token);
      }
      this.seats.push(seat);
    }
    if (this.netMode !== 'local') {
      const me = this.seats[this.mySeatIdx];
      const foe = this.seats[+(this.mySeatIdx === 0)];
      me.name = `${me.name} (You)`;
      foe.name = `${foe.name} (Friend)`;
      me.isAI = false;
      foe.isAI = false;
    }
    document.getElementById('yut-setup')?.classList.add('hidden');
    soundFX.playDrum();
    this.layoutTokens();
    this.updateScoresUI();
    this.beginTurn();
  }

  phase: 'setup' | 'toss' | 'assign' = 'setup';
  pendingRolls: { name: string; steps: number }[] = [];

  private bindControls() {
    document.querySelectorAll('.mode-btn').forEach(el => {
      el.addEventListener('click', () => {
        this.selectedMode = (el as HTMLElement).dataset.mode as Mode;
        soundFX.playPop();
        this.refreshSetupModal();
      });
    });
    document.getElementById('btn-start-match')?.addEventListener('click', () => {
      soundFX.playSuccess();
      this.netMode = 'local';
      this.startMatch();
    });
    document.getElementById('btn-yut-host')?.addEventListener('click', () => this.hostOnline());
    document.getElementById('btn-yut-quick')?.addEventListener('click', () => this.quickMatchOnline());
    document.getElementById('btn-yut-join')?.addEventListener('click', () => this.joinOnline());
    // Press-and-hold to charge the stick toss altitude
    document.getElementById('btn-toss-3d')?.addEventListener('mousedown', () => {
      if (this.isTossing || this.gameOver || this.phase !== 'toss') return;
      const seat = this.seats[this.currentSeatIdx];
      if (!seat || seat.isAI || this.isSeatRemote(seat)) return;
      this.isHoldingToss = true;
      soundFX.playPop();
    });
    window.addEventListener('mouseup', () => {
      if (this.isHoldingToss) {
        this.isHoldingToss = false;
        this.execute3DToss();
      }
    });
  }

  private setupStatus(msg: string) {
    const el = document.getElementById('yut-net-status');
    if (el) el.textContent = msg;
  }

  private hostOnline() {
    this.setupStatus('🌐 Creating room…');
    net.host().then(code => {
      this.hostedRoom = code;
      this.setupStatus(`✅ Room ready! Code: ${code} — share it! Join from another device/tab (not this one!).`);
      const input = document.getElementById('yut-code-input');
      if (input) (input as HTMLInputElement).value = code;
      net.onPeerJoined(() => {
        net.onMessage(msg => this.handleNetMessage(msg));
        net.onClose(() => this.handleDisconnect());
        this.beginOnlineMatch('host');
      });
    }).catch(() => this.setupStatus('😵 Could not reach the game servers. Try again!'));
  }

  private quickMatchOnline() {
    this.setupStatus('🔎 Searching for an open duel…');
    net.quickMatch().then(({ code, role }) => {
      net.onMessage(msg => this.handleNetMessage(msg));
      net.onClose(() => this.handleDisconnect());
      if (role === 'host') {
        this.hostedRoom = code;
        const input = document.getElementById('yut-code-input');
        if (input) (input as HTMLInputElement).value = code;
        this.setupStatus(`🎉 Duel ready! Code: ${code} — a friend is joining…`);
        net.onPeerJoined(() => this.beginOnlineMatch('host'));
      } else {
        this.setupStatus('✅ Connected! Duel starting…');
        this.beginOnlineMatch('guest');
      }
    }).catch(err => this.setupStatus(err?.message || '😵 Quick match failed. Try again!'));
  }

  private joinOnline() {
    const code = (document.getElementById('yut-code-input') as HTMLInputElement | null)?.value.trim().toUpperCase() || '';
    if (code.length !== 4) {
      this.setupStatus('Type the 4-letter code from your friend!');
      return;
    }
    if (code === this.hostedRoom) {
      this.setupStatus(`😄 That's YOUR room! Open the game on another device or a second tab, then enter the code there.`);
      return;
    }
    this.setupStatus('🌐 Joining room…');
    net.join(code).then(() => {
      this.setupStatus('✅ Connected! Duel starting…');
      net.onMessage(msg => this.handleNetMessage(msg));
      net.onClose(() => this.handleDisconnect());
      this.beginOnlineMatch('guest');
    }).catch(err => this.setupStatus(err?.message || '😵 Join failed. Try again!'));
  }

  private beginOnlineMatch(mode: 'host' | 'guest') {
    this.hostedRoom = '';
    this.netMode = mode;
    this.selectedMode = 'duel';
    soundFX.playSuccess();
    this.startMatch();
  }

  private handleNetMessage(message: unknown) {
    const msg = message as { t: string; s?: unknown; i?: unknown; k?: unknown };
    if (msg.t === 'roll') {
      const stuck = msg.s;
      if (Array.isArray(stuck) && stuck.length === 4) {
        const guide = document.getElementById('yut-guide-text');
        if (guide) guide.innerHTML = `${this.seats[this.currentSeatIdx]?.emoji ?? '👥'} <b>Friend is tossing</b> — watch the sticks!`;
        setTimeout(() => this.execute3DToss(stuck as boolean[]), 800);
      }
    } else if (msg.t === 'move') {
      const token = this.allTokens[Number(msg.i)];
      const steps = Number(msg.k);
      if (token && this.currentSeatIdx === token.seatId) {
        this.performMove(this.seats[this.currentSeatIdx], token, steps, true);
      }
    }
  }

  private handleDisconnect() {
    if (this.netMode === 'local') return;
    net.dispose();
    this.netMode = 'local';
    this.hostedRoom = '';
    if (this.aiTimer !== null) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
    this.gameOver = true;
    this.showRollBanner('💔 Friend left — back to hot-seat!');
    setTimeout(() => {
      document.getElementById('yut-setup')?.classList.remove('hidden');
    }, 1600);
  }

  // Cast the four yut sticks: they hop, spin through the air and settle showing
  // either the flat carved face (배) or the rounded back (등).
  private execute3DToss(forced?: boolean[]) {
    if (this.gameOver || this.isTossing || this.phase !== 'toss') return;
    this.isTossing = true;
    soundFX.playPop();
    const btn = document.getElementById('btn-toss-3d');
    if (btn) (btn as HTMLButtonElement).disabled = true;

    this.camTargetPos.set(0, 4.5, 4);
    this.camLookTarget.set(0, 1.2, 0);

    const results = forced ?? [
      Math.random() > 0.45,
      Math.random() > 0.45,
      Math.random() > 0.45,
      Math.random() > 0.45
    ];
    if (!forced && this.netMode !== 'local') {
      net.send({ t: 'roll', s: results });
    }

    // Freeform toss: every stick flies its own path — random velocity, random
    // spin, random landing spot. Sticks cross mid-air, pump against each other
    // on landing, and settle either flat-face-up or round-side-up.
    const restY = 0.52;
    const g = 22;
    const phys = results.map(() => ({
      phase: 'air' as 'air' | 'tween' | 'done',
      vx: (Math.random() * 2 - 1) * 1.1,
      vy: 6.3 + Math.random() * 2.3 + this.tossPower / 100 * 1.2,
      vz: (Math.random() * 2 - 1) * 0.7,
      rx: (2 + Math.random() * 3) * (Math.random() > 0.5 ? 1 : -1),
      ry: (1.5 + Math.random() * 2.5) * (Math.random() > 0.5 ? 1 : -1),
      rz: (1 + Math.random() * 2) * (Math.random() > 0.5 ? 1 : -1),
      yaw: Math.random() * Math.PI * 2,
      tilt: (Math.random() * 2 - 1) * 0.05,
      bounces: 0,
      tTween: 0,
      easeFrom: null as { x: number; y: number; z: number } | null,
      easeTo: null as { x: number; y: number; z: number } | null
    }));
    const sticks = this.yutStickGroups;
    results.forEach((f, i) => { sticks[i].isFlat = f; });

    // Gather the sticks into a compact cluster in the toss strip of the mat
    // (just below the center hub — a band no tokens ever occupy), centered
    // like a proper mat-side flick toss, with a hint of hand jitter
    sticks.forEach((sg, i) => {
      sg.group.position.set(
        (i - 1.5) * 0.55 + (Math.random() * 2 - 1) * 0.06,
        0.52,
        1.4 + (Math.random() * 2 - 1) * 0.06
      );
      sg.group.rotation.set(0, (i - 1.5) * 0.4, 0);
    });

    let last = performance.now();
    const stepFn = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.06);
      last = now;

      sticks.forEach((sg, i) => {
        const s = phys[i];
        const p = sg.group.position;
        if (s.phase === 'done') return;
        if (s.phase === 'tween') {
          if (!s.easeFrom) {
            s.easeFrom = { x: sg.group.rotation.x, y: sg.group.rotation.y, z: sg.group.rotation.z };
            let tx = results[i] ? 0 : Math.PI;
            tx += Math.round((sg.group.rotation.x - tx) / Math.PI) * Math.PI;
            const ty = s.yaw + Math.round((sg.group.rotation.y - s.yaw) / (Math.PI * 2)) * (Math.PI * 2);
            s.easeTo = { x: tx, y: ty, z: s.tilt };
          }
          const k = Math.min((now - s.tTween) / 140, 1);
          const e = 1 - (1 - k) * (1 - k);
          if (s.easeFrom && s.easeTo) {
            sg.group.rotation.x = s.easeFrom.x + (s.easeTo.x - s.easeFrom.x) * e;
            sg.group.rotation.y = s.easeFrom.y + (s.easeTo.y - s.easeFrom.y) * e;
            sg.group.rotation.z = s.easeFrom.z + (s.easeTo.z - s.easeFrom.z) * e;
          }
          if (k >= 1) { s.phase = 'done'; s.easeFrom = null; s.easeTo = null; }
          return;
        }

        // Airborne: gravity + free spin
        p.x += s.vx * dt;
        p.y += s.vy * dt;
        p.z += s.vz * dt;
        s.vy -= g * dt;
        sg.group.rotation.x += s.rx * dt;
        sg.group.rotation.y += s.ry * dt;
        sg.group.rotation.z += s.rz * dt;

        // Soft toss-zone walls: keep sticks inside the token-free strip
        // (x ∈ [-1.3, 1.3], z ∈ [1.0, 1.8]) — bounce off like a rim
        if (p.x < -1.3 && s.vx < 0) { s.vx = -s.vx * 0.55; p.x = -1.3; }
        if (p.x > 1.3 && s.vx > 0) { s.vx = -s.vx * 0.55; p.x = 1.3; }
        if (p.z < 1.0 && s.vz < 0) { s.vz = -s.vz * 0.55; p.z = 1.0; }
        if (p.z > 1.8 && s.vz > 0) { s.vz = -s.vz * 0.55; p.z = 1.8; }

        if (p.y <= restY && s.vy < 0) {
          if (s.bounces < 2 && Math.abs(s.vy) > 1.1) {
            s.vy = -s.vy * 0.38;
            s.vx *= 0.55;
            s.vz *= 0.55;
            s.bounces++;
          } else {
            p.y = restY;
            s.vx = 0;
            s.vz = 0;
            s.tTween = now;
            s.phase = 'tween';
          }
        }
      });

      // Capsule collision: sticks bump ("pump") off each other while falling
      // but are kept strictly separated — no two sticks may overlap at rest.
      const minD = 0.5;
      for (let a = 0; a < sticks.length; a++) {
        const sa = phys[a];
        for (let b = a + 1; b < sticks.length; b++) {
          const sb = phys[b];
          if (sa.phase === 'done' && sb.phase === 'done') continue;
          const pa = sticks[a].group.position;
          const pb = sticks[b].group.position;
          const lowA = sa.phase === 'done' || pa.y < restY + 0.25;
          const lowB = sb.phase === 'done' || pb.y < restY + 0.25;
          if (!lowA && !lowB) continue;
          const aDone = sa.phase === 'done';
          const bDone = sb.phase === 'done';
          const aShare = aDone && bDone ? 0.5 : aDone ? 0.35 : bDone ? 0.65 : 0.5;
          if (this.capsulePush(a, b, aShare, 1 - aShare, minD) > 0) {
            if (sa.phase === 'air' && pa.y < restY + 0.15 && sa.vy < 0.7) sa.vy = 0.9;
            if (sb.phase === 'air' && pb.y < restY + 0.15 && sb.vy < 0.7) sb.vy = 0.9;
          }
        }
      }

      if (phys.every(s => s.phase === 'done')) {
        // Final relaxation pass: unwind any squeeze so sticks rest separated
        for (let pass = 0; pass < 30; pass++) {
          let moved = false;
          for (let a = 0; a < sticks.length; a++) {
            for (let b = a + 1; b < sticks.length; b++) {
              if (this.capsulePush(a, b, 0.5, 0.5, minD) > 0) moved = true;
            }
          }
          if (!moved) break;
        }
        this.resolveRoll(results);
      } else requestAnimationFrame(stepFn);
    };
    requestAnimationFrame(stepFn);
  }

  // Push two yut sticks apart on the ground plane so their body capsules never
  // overlap; wI/wJ split the penetration between them. Returns penetration (0 = clear).
  private capsulePush(i: number, j: number, wI: number, wJ: number, minD: number): number {
    const halfLen = 0.62;
    const eps = 1e-6;
    const ga = this.yutStickGroups[i].group;
    const gb = this.yutStickGroups[j].group;
    const pa = ga.position;
    const pb = gb.position;

    // Stick axes on the ground: local Z rotated by yaw
    const dax = Math.sin(ga.rotation.y) * halfLen;
    const daz = Math.cos(ga.rotation.y) * halfLen;
    const dbx = Math.sin(gb.rotation.y) * halfLen;
    const dbz = Math.cos(gb.rotation.y) * halfLen;

    // Closest points between the two segments (Ericson segment-segment)
    const d1x = dax * 2;
    const d1z = daz * 2;
    const d2x = dbx * 2;
    const d2z = dbz * 2;
    const rx = pa.x - pb.x;
    const rz = pa.z - pb.z;
    const A = d1x * d1x + d1z * d1z;
    const E = d2x * d2x + d2z * d2z;
    const F = d2x * rx + d2z * rz;
    const C = d1x * rx + d1z * rz;
    let sT = 0;
    let tT = 0;
    if (A <= eps && E <= eps) {
      sT = 0;
      tT = 0;
    } else if (A <= eps) {
      tT = Math.min(Math.max(F / E, 0), 1);
    } else if (E <= eps) {
      sT = Math.min(Math.max(-C / A, 0), 1);
    } else {
      const B = d1x * d2x + d1z * d2z;
      const den = A * E - B * B;
      sT = den > eps ? Math.min(Math.max((B * F - C * E) / den, 0), 1) : 0;
      tT = (B * sT + F) / E;
      if (tT < 0) {
        tT = 0;
        sT = Math.min(Math.max(-C / A, 0), 1);
      } else if (tT > 1) {
        tT = 1;
        sT = Math.min(Math.max((B - C) / A, 0), 1);
      }
    }
    const c1x = pa.x + dax * (sT * 2 - 1);
    const c1z = pa.z + daz * (sT * 2 - 1);
    const c2x = pb.x + dbx * (tT * 2 - 1);
    const c2z = pb.z + dbz * (tT * 2 - 1);
    let gx = c1x - c2x;
    let gz = c1z - c2z;
    const dist = Math.sqrt(gx * gx + gz * gz);
    if (dist > eps && dist < minD) {
      const nx = gx / dist;
      const nz = gz / dist;
      const pen = minD - dist;
      pa.x += nx * pen * wI;
      pa.z += nz * pen * wI;
      pb.x -= nx * pen * wJ;
      pb.z -= nz * pen * wJ;
      return pen;
    }
    return 0;
  }

  // Read the sticks: count flats and score the toss (도/개/걸/윷/모/빽도)
  private resolveRoll(flat: boolean[]) {
    this.isTossing = false;
    soundFX.playDrum();

    const flatCount = flat.filter(Boolean).length;
    const backDo = flatCount === 1 && flat[3];
    let label = '';
    let steps = 0;
    let extra = false;
    if (backDo) {
      label = 'Back-Do (빽도) ↩️ -1';
      steps = -1;
    } else {
      switch (flatCount) {
        case 1: label = 'Do (도) 🐷 +1'; steps = 1; break;
        case 2: label = 'Gae (개) 🐶 +2'; steps = 2; break;
        case 3: label = 'Geol (걸) 🐑 +3'; steps = 3; break;
        case 4: label = 'Yut! (윷) 🐮 +4 🌟 Extra Toss!'; steps = 4; extra = true; break;
        case 0: label = 'Mo! (모) 🐴 +5 🌟 Extra Toss!'; steps = 5; extra = true; break;
      }
    }

    const seat = this.seats[this.currentSeatIdx];
    flat.forEach((f, i) => {
      const chip = document.getElementById(`stick-hud-${i}`);
      if (chip) {
        chip.className = f
          ? 'stick-chip px-2 py-1 bg-amber-100 text-emerald-700 font-black rounded-lg text-[11px] border border-amber-400 flex items-center gap-1.5'
          : 'stick-chip px-2 py-1 bg-slate-900 text-amber-200 font-black rounded-lg text-[11px] border border-slate-600 flex items-center gap-1.5';
        chip.innerHTML = `<span class="text-sm">${f ? '⚪' : '🪵'}</span><span>#${i + 1} ${f ? 'FLAT (배)' : 'ROUND (등)'}</span>`;
        void chip.offsetWidth;
        chip.classList.add('animate-stick-flip');
      }
    });

    this.showRollBanner(label);
    this.updateMascotReaction(steps, extra);
    this.camTargetPos.set(0, 9.4, 8.6);
    this.camLookTarget.set(0, 0.2, 0);
    this.pendingRolls.push({ name: label, steps });

    const guide = document.getElementById('yut-guide-text');
    if (extra) {
      this.phase = 'toss';
      if (seat.isAI) {
        if (guide) guide.innerHTML = `AI rolled <b>${label}</b> — rolling again!`;
        setTimeout(() => this.execute3DToss(), 1100);
      } else if (this.isSeatRemote(seat)) {
        if (guide) guide.innerHTML = `🌟 Friend rolled <b>${label}</b> — rolling again…`;
      } else {
        const btn = document.getElementById('btn-toss-3d');
        if (btn) (btn as HTMLButtonElement).disabled = false;
        if (guide) guide.innerHTML = `🌟 <b>${label}</b> — bonus toss! Roll again, then place your moves!`;
      }
    } else {
      this.phase = 'assign';
      this.proceedAssign();
    }
  }

  private computeMove(token: YutToken, steps: number): {
    node: number; atCenter: boolean; centerExit: number; finished: boolean;
  } | null {
    if (token.node === 99) return null;

    // Entering the board from the (san) off-board queue
    if (token.node === -1) {
      if (steps <= 0) return null;
      return { node: steps - 1, atCenter: false, centerExit: 0, finished: false };
    }

    // On the center hub: leaving goes to the diagonal exit, then rings forward
    if (token.atCenter) {
      if (steps < 0) return { node: token.centerExit === 10 ? 0 : 5, atCenter: false, centerExit: 0, finished: false };
      if (steps < 2) return null;
      const target = token.centerExit + (steps - 2);
      if (target >= 20) return { node: 0, atCenter: false, centerExit: 0, finished: true };
      return { node: target, atCenter: false, centerExit: 0, finished: false };
    }

    // Backwards moves along the ring
    if (steps < 0) {
      if (token.node === 0) return { node: -1, atCenter: false, centerExit: 0, finished: false };
      return { node: token.node - 1, atCenter: false, centerExit: 0, finished: false };
    }

    // Standing exactly on a shortcut corner (0 or 5) with shortcut turns: hop 2 into the center
    const centerExit = token.shortcutReady && (token.node === 0 || token.node === 5)
      ? YutNori3DGameEngine.CORNER_SHORTCUT[token.node]
      : null;

    if (centerExit !== null) {
      if (steps === 1 || steps === 2) return { node: 0, atCenter: true, centerExit, finished: false };
      const target = centerExit + (steps - 2);
      if (target >= 20) return { node: 0, atCenter: false, centerExit: 0, finished: true };
      return { node: target, atCenter: false, centerExit: 0, finished: false };
    }

    const target = token.node + steps;
    if (target >= 20) return { node: 0, atCenter: false, centerExit: 0, finished: true };
    if (target < 0) return { node: -1, atCenter: false, centerExit: 0, finished: false };
    return { node: target, atCenter: false, centerExit: 0, finished: false };
  }

  private capturesAt(seat: Seat, pos: { node: number; atCenter: boolean; finished: boolean }): boolean {
    if (pos.finished || pos.node === -1) return false;
    return this.allTokens.some(t =>
      this.seats[t.seatId].team === seat.team || t.node === 99 || t.node === -1
        ? false
        : t.atCenter === pos.atCenter && t.node === pos.node
    );
  }

  private movableUnits(seat: Seat): YutToken[] {
    return seat.tokens.filter(t => t.node !== 99);
  }

  private performMove(seat: Seat, token: YutToken, steps: number, isRemoteSync: boolean = false) {
    const mv = this.computeMove(token, steps);
    if (!mv) return;

    if (!isRemoteSync && this.netMode !== 'local' && !seat.isAI) {
      net.send({ t: 'move', i: this.allTokens.indexOf(token), k: steps });
    }

    if (mv.finished) {
      token.node = 99;
      token.atCenter = false;
      token.shortcutReady = false;
    } else {
      token.node = mv.node;
      token.atCenter = mv.atCenter;
      token.centerExit = mv.atCenter ? mv.centerExit : 0;
      token.shortcutReady = !mv.atCenter && (mv.node === 0 || mv.node === 5);
    }

    // Any opposing tokens standing on the same node get knocked back to start
    let captured = 0;
    if (mv.node !== -1) {
      this.allTokens.forEach(t => {
        if (
          this.seats[t.seatId].team !== seat.team && t.node !== 99 && t.node !== -1 &&
          t.atCenter === mv.atCenter && t.node === mv.node
        ) {
          t.node = -1;
          t.atCenter = false;
          t.shortcutReady = false;
          captured++;
        }
      });
    }

    // Only re-pop the affected tokens (mover + anything knocked back to start)
    const affected = new Set([token, ...this.allTokens.filter(t => t.node === -1 && this.seats[t.seatId].team !== seat.team)]);
    this.layoutTokens(captured > 0 ? undefined : affected);

    if (mv.finished && !seat.isAI) {
      soundFX.playSuccess();
      confetti({ particleCount: 90, spread: 85, origin: { y: 0.6 } });
    }
    if (captured > 0) {
      soundFX.playDrum();
      this.showRollBanner(`💥 ${seat.emoji} CAPTURED ${captured}! Bonus toss!`);
    }

    this.updateScoresUI();
    if (this.checkWin()) return;

    // Consume the roll we used
    const rollIdx = this.pendingRolls.findIndex(r => r.steps === steps);
    if (rollIdx >= 0) this.pendingRolls.splice(rollIdx, 1);

    if (captured > 0) {
      // Capturing earns a bonus toss for anyone (net handled per seat below)
      if (seat.isAI) {
        this.phase = 'toss';
        setTimeout(() => this.execute3DToss(), 1300);
      } else if (this.isSeatRemote(seat)) {
        this.phase = 'toss';
        const guide = document.getElementById('yut-guide-text');
        if (guide) guide.innerHTML = '💥 Friend captured — bonus toss incoming…';
      } else {
        this.phase = 'toss';
        const btn = document.getElementById('btn-toss-3d');
        if (btn) (btn as HTMLButtonElement).disabled = false;
        const guide = document.getElementById('yut-guide-text');
        if (guide) guide.innerHTML = `💥 <b>Captured ${captured}!</b> Bonus toss — roll again!`;
      }
    } else {
      if (this.pendingRolls.length > 0) this.proceedAssign();
      else this.endTurn(false);
    }
  }

  private proceedAssign() {
    if (this.gameOver) return;
    if (this.pendingRolls.length === 0) {
      this.endTurn(false);
      return;
    }
    const seat = this.seats[this.currentSeatIdx];
    const guide = document.getElementById('yut-guide-text');

    if (seat.isAI) {
      if (guide) guide.innerHTML = `${seat.emoji} <b>${seat.name}</b> (AI) is picking a move...`;
      setTimeout(() => this.aiTakeTurn(), 1000);
      return;
    }

    if (this.isSeatRemote(seat)) {
      if (guide) guide.innerHTML = `${seat.emoji} <b>Friend</b> is picking a move…`;
      return;
    }

    const combos = this.legalCombos(seat);
    if (combos.length === 0) {
      if (guide) guide.innerHTML = '😕 No legal move — turn passes!';
      setTimeout(() => this.endTurn(false), 900);
    } else {
      if (guide) guide.innerHTML = `Pick a move: <b>${this.pendingRolls.map(r => r.name.split(' ')[0]).join(' / ')}</b>`;
      this.renderChooser(seat, combos);
    }
  }

  private legalCombos(seat: Seat): { token: YutToken; rollIdx: number }[] {
    const combos: { token: YutToken; rollIdx: number }[] = [];
    const units = this.movableUnits(seat);
    this.pendingRolls.forEach((roll, rollIdx) => {
      units.forEach(token => {
        const mv = this.computeMove(token, roll.steps);
        if (mv) {
          void (this.gameMode === 'teams' && mv.finished);
          combos.push({ token, rollIdx });
        }
      });
    });
    return combos;
  }

  private renderChooser(seat: Seat, combos: { token: YutToken; rollIdx: number }[]) {
    const panel = document.getElementById('token-chooser');
    if (!panel) return;
    panel.innerHTML = combos.map(combo => {
      const roll = this.pendingRolls[combo.rollIdx];
      const mv = this.computeMove(combo.token, roll.steps)!;
      let dotLabel = mv.finished ? '🏠 HOME!' : mv.atCenter ? '⭐ CENTER!' : `Dot #${mv.node + 1}`;
      if (!mv.finished && this.capturesAt(seat, mv)) dotLabel = `💥 CAPTURE → Dot #${mv.node + 1}`;
      return `
        <button data-token-i="${this.allTokens.indexOf(combo.token)}" data-roll-idx="${combo.rollIdx}"
          class="chooser-btn px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 active:scale-95 text-white font-jua rounded-2xl shadow-xl border-b-4 border-orange-800 transition flex items-center gap-2 animate-mascot-pop">
          <span>${this.pendingRolls.length > 1 ? (combo.token.character === 'bunny' ? '🐰' : '🐯') : ''}</span>
          <span>${roll.name.split(' ')[0]} → ${combo.token.character === 'bunny' ? 'Bunny' : 'Tiger'} #${combo.token.index + 1}: ${dotLabel}</span>
        </button>`;
    }).join('');
    panel.querySelectorAll('.chooser-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const el = btn as HTMLElement;
        const token = this.allTokens[parseInt(el.dataset.tokenI!, 10)];
        const rollIdx = parseInt(el.dataset.rollIdx!, 10);
        const steps = this.pendingRolls[rollIdx].steps;
        panel.innerHTML = '';
        soundFX.playPop();
        this.performMove(seat, token, steps);
      });
    });
  }

  private aiTakeTurn() {
    if (this.gameOver || this.phase !== 'assign') return;
    const seat = this.seats[this.currentSeatIdx];
    const pick = this.aiChoose(seat);
    if (!pick) {
      this.pendingRolls = [];
      this.endTurn(false);
      return;
    }
    const steps = this.pendingRolls[pick.rollIdx].steps;
    soundFX.playPop();
    this.performMove(seat, pick.token, steps);
  }

  // Friendly AI: finish when possible, capture when possible, grab center exits
  private aiChoose(seat: Seat): { token: YutToken; rollIdx: number } | null {
    let best: { token: YutToken; rollIdx: number } | null = null;
    let bestScore = -Infinity;
    this.legalCombos(seat).forEach(combo => {
      const roll = this.pendingRolls[combo.rollIdx];
      const mv = this.computeMove(combo.token, roll.steps);
      if (!mv) return;
      let score: number;
      if (mv.finished) score = 1000;
      else if (roll.steps < 0) score = 90 - mv.node * 0.5;
      else {
        score = mv.atCenter ? 210 + mv.centerExit / 5 : mv.node;
        if (this.capturesAt(seat, mv)) score += 500;
        if (mv.atCenter) score += 25;
        if ([0, 5].includes(mv.node)) score += 30;
      }
      if (score > bestScore) {
        bestScore = score;
        best = combo;
      }
    });
    return best;
  }

  private beginTurn() {
    this.phase = 'toss';
    this.updateTurnUI();
    const chooser = document.getElementById('token-chooser');
    if (chooser) chooser.innerHTML = '';
    const btn = document.getElementById('btn-toss-3d');
    const guide = document.getElementById('yut-guide-text');
    const seat = this.seats[this.currentSeatIdx];
    if (this.gameOver) {
      if (btn) (btn as HTMLButtonElement).disabled = true;
    } else if (seat.isAI) {
      if (btn) (btn as HTMLButtonElement).disabled = true;
      if (guide) guide.innerHTML = `${seat.emoji} <b>${seat.name}</b> (AI) is tossing...`;
      this.aiTimer = window.setTimeout(() => this.execute3DToss(), 1300);
    } else if (this.isSeatRemote(seat)) {
      if (btn) (btn as HTMLButtonElement).disabled = true;
      if (guide) guide.innerHTML = `${seat.emoji} <b>Friend</b> is tossing… get ready!`;
    } else {
      if (btn) (btn as HTMLButtonElement).disabled = false;
      if (guide) guide.innerHTML = `<b>${seat.emoji} ${seat.name}</b>: Hold <b>'Toss Yut!'</b> to charge, then release!`;
    }
  }

  private endTurn(sameSeat: boolean) {
    if (this.gameOver) return;
    this.pendingRolls = [];
    if (!sameSeat) {
      this.currentSeatIdx = (this.currentSeatIdx + 1) % this.seats.length;
    }
    this.beginTurn();
  }

  private checkWin(): boolean {
    if (this.gameOver) return true;
    let winnerTeam: number | null = null;
    if (this.gameMode === 'teams') {
      [0, 1].forEach(team => {
        const members = this.seats.filter(s => s.team === team);
        if (members.length && members.every(s => s.tokens.every(t => t.node === 99))) {
          winnerTeam = team;
        }
      });
    } else {
      const winner = this.seats.find(s => s.tokens.every(t => t.node === 99));
      if (winner) winnerTeam = winner.team;
    }
    if (winnerTeam === null) return false;
    this.gameOver = true;
    const chooser = document.getElementById('token-chooser');
    if (chooser) chooser.innerHTML = '';
    const btn = document.getElementById('btn-toss-3d');
    if (btn) (btn as HTMLButtonElement).disabled = true;
    const winners = this.seats.filter(s => s.team === winnerTeam);
    const isMine = this.netMode === 'local'
      ? winners.some(s => !s.isAI)
      : winners.some(s => s.id === this.mySeatIdx);
    const names = winners.map(s => `${s.emoji} ${s.name}`).join(' + ');
    if (isMine) {
      soundFX.playSuccess();
      kidsGamification.addStamp('yutnori');
      launchFireworks();
      showVictoryOverlay('You Win!', `${names} wins the race!`);
    } else {
      soundFX.playDrum();
    }
    this.showRollBanner(`🏆 ${names} WIN${winners.length > 1 ? '' : 'S'} THE RACE! 🏁`);
    return true;
  }

  private tokenGround(token: YutToken): { x: number; z: number; y: number } {
    // Finished: park in a corner vomitory outside the track
    if (token.node === 99) {
      const [x, z] = [[3, 3], [-3, 3], [3, -3], [-3, -3]][token.seatId];
      return { x: x + token.index * 0.28, z, y: 0.3 };
    }
    if (token.node === -1) return { x: 2.95, z: 2.95 - token.seatId * 0.55 + token.index * 0.3, y: 0.37 };
    if (token.atCenter) return { x: 0, z: 0, y: 0.37 };
    const st = this.stationCoords[token.node];
    return { x: st.x + (token.character === 'bunny' ? -0.1 : 0.1), z: st.z, y: 0.37 };
  }

  private layoutTokens(popSet?: Set<YutToken>) {
    // Group tokens by station so several tokens on one node fan out neatly
    const groups = new Map<string, YutToken[]>();
    this.allTokens.forEach(tok => {
      const key = `${tok.node}|${tok.atCenter}`;
      const arr = groups.get(key) || [];
      arr.push(tok);
      groups.set(key, arr);
    });
    groups.forEach(tokens => {
      tokens.forEach((tok, i) => {
        const base = this.tokenGround(tok);
        const off = (i - (tokens.length - 1) / 2) * 0.18;
        const x = base.x + off;
        const z = base.z;
        const cur = tok.mesh.position;
        if (
          Math.abs(cur.x - x) < 0.02 && Math.abs(cur.z - z) < 0.02 &&
          Math.abs(cur.y - base.y) > 0.02
        ) {
          tok.mesh.position.y = base.y;
        } else if (popSet && popSet.has(tok)) {
          tok.mesh.position.set(x, base.y + 0.5, z);
          setTimeout(() => tok.mesh.position.set(x, base.y, z), 200);
        } else {
          tok.mesh.position.set(x, base.y, z);
        }
      });
    });
  }

  private updateMascotReaction(steps: number, extra: boolean) {
    const seat = this.seats[this.currentSeatIdx];
    const icon = document.getElementById('mascot-react-icon');
    const text = document.getElementById('mascot-react-text');
    const box = document.getElementById('mascot-react');
    if (!icon || !text || !box) return;
    icon.textContent = seat.emoji;
    text.textContent = steps === -1
      ? 'Back-Do! One little hop backward!'
      : extra
        ? steps >= 5
          ? `${seat.name} rolled MO! +5 & extra toss!`
          : `${seat.name} rolled YUT! Extra toss!`
        : steps === 3
          ? 'Geol! 3 big hops forward!'
          : steps === 2
            ? 'Gae! Hop hop, 2 spaces!'
            : 'Do! A tiny hop forward!';
    void box.offsetWidth;
    box.classList.add('animate-mascot-pop');
  }

  private updateTurnUI() {
    const badge = document.getElementById('turn-badge');
    if (!badge) return;
    const seat = this.seats[this.currentSeatIdx];
    badge.textContent = seat.isAI
      ? `${seat.emoji} ${seat.name} (AI)`
      : this.isSeatRemote(seat)
        ? `${seat.emoji} Friend — Toss!`
        : `${seat.emoji} ${seat.name} — Toss!`;
    badge.className = `bg-gradient-to-r ${seat.badge} text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase`;
  }

  private updateScoresUI() {
    const panel = document.getElementById('seats-panel');
    if (!panel) return;
    panel.innerHTML = this.seats.map((s, i) => {
      const color = `#${s.fur.toString(16).padStart(6, '0')}`;
      const active = i === this.currentSeatIdx && !this.gameOver;
      return `
        <div class="flex items-center gap-2 ${i > 0 ? 'border-l-2 border-slate-700 pl-4' : ''}">
          <span class="text-2xl ${active ? 'animate-bounce-short' : ''}">${s.emoji}</span>
          <div class="text-left">
            <span class="text-[10px] block font-bold uppercase" style="color:${color}">${s.name}${s.isAI ? ' 🤖' : ''}</span>
            <span class="font-jua text-base text-white leading-none">${s.tokens.filter(t => t.node === 99).length} / ${s.tokens.length} Home</span>
          </div>
        </div>`;
    }).join('');
  }

  private showRollBanner(text: string) {
    const banner = document.getElementById('roll-feedback-banner');
    const pill = document.getElementById('roll-pill');
    if (!banner || !pill) return;
    pill.textContent = text;
    banner.classList.remove('opacity-0');
    banner.classList.add('opacity-100');
    setTimeout(() => {
      banner.classList.remove('opacity-100');
      banner.classList.add('opacity-0');
    }, 1500);
  }

  camLookCur = new THREE.Vector3(0, 0.2, 0);

  private startLoop() {
    const tick = () => {
      this.camera.position.lerp(this.camTargetPos, 0.05);
      this.camLookCur.lerp(this.camLookTarget, 0.05);
      this.camera.lookAt(this.camLookCur);
      this.renderer.render(this.scene, this.camera);
      this.animFrameId = requestAnimationFrame(tick);
    };
    this.animFrameId = requestAnimationFrame(tick);
  }

  private onResize = () => {
    const host = document.getElementById('yut-3d-host');
    if (!host || !this.renderer || !this.camera) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  destroy() {
    net.dispose();
    if (this.aiTimer !== null) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    window.removeEventListener('resize', this.onResize);
    this.renderer?.dispose();
    this.scene?.traverse(obj => {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material;
      Array.isArray(mat) ? mat.forEach(x => x.dispose()) : mat?.dispose();
    });
    this.renderer?.domElement.remove();
  }
}
