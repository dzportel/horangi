import * as THREE from 'three';
import confetti from 'canvas-confetti';
import { soundFX } from '../audio';
import { kidsGamification, launchFireworks, showVictoryOverlay } from '../gamification';
import { cuteCharacter, PINK_TIGER, SKY_BUNNY } from './cuteCharacters';
import { net } from '../netManager';

interface DifficultyLevel {
  name: string;
  nameKr: string;
  distance: number; // in meters (z position of urn)
  windMax: number;
  urnScale: number;
  rewardBase: number;
}

const LEVELS: DifficultyLevel[] = [
  { name: 'Beginner', nameKr: '초급 (5m)', distance: -5, windMax: 0, urnScale: 1.15, rewardBase: 50 },
  { name: 'Intermediate', nameKr: '중급 (10m)', distance: -10, windMax: 1.2, urnScale: 1.0, rewardBase: 100 },
  { name: 'Advanced', nameKr: '고급 (15m)', distance: -15, windMax: 2.5, urnScale: 0.88, rewardBase: 200 },
  { name: 'Master', nameKr: '달인 (20m)', distance: -20, windMax: 4.0, urnScale: 0.75, rewardBase: 500 },
  { name: 'Legendary', nameKr: '전설 (25m)', distance: -25, windMax: 6.0, urnScale: 0.65, rewardBase: 1000 },
];

export class TuhoPalaceArcherEngine {
  private container: HTMLElement;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private animFrameId: number | null = null;

  // 3D Visual Objects
  private arrowMesh!: THREE.Group;
  private lanterns: THREE.Mesh[] = [];
  private cherryParticles!: THREE.Points;
  private bunnyChar!: THREE.Group;
  private tigerChar!: THREE.Group;
  private charGroundPos = new Map<THREE.Group, number>();

  // Authentic 3-pot scoring (1/2/3 dots) with alternating rival throws
  private pots: { group: THREE.Group; points: number; x: number }[] = [];
  private arrowOwner: 'bunny' | 'tiger' = 'bunny';
  private roundPlayer: number = 0; // bunny side pot count
  private roundTiger: number = 0; // tiger side pot count
  private winsPlayer: number = 0;
  private winsTiger: number = 0;
  private throwTimer: number | null = null;

  // Online multiplayer state
  private mode: 'ai' | 'host' | 'guest' = 'ai';
  private mySide: 'bunny' | 'tiger' = 'bunny';
  private remoteFlightTimer: number | null = null;
  private hostedRoom = '';

  // Level & Progression
  private currentLevelIndex: number = 0;
  private totalScore: number = 0;
  private coins: number = 0;
  private arrowsLeft: number = 12;
  private currentWind: number = 0; // -windMax to +windMax

  // Aim & Drag Physics
  private isPullingBow: boolean = false;
  private isFlying: boolean = false;
  private isSlowMo: boolean = false;
  private slowMoTimer: number = 0;

  private bowPullPower: number = 0; // 0 to 100
  private aimYaw: number = 0; // degrees
  private aimPitch: number = 16; // degrees

  private arrowPos = new THREE.Vector3(0, 1.4, 3.5);
  private arrowVel = new THREE.Vector3(0, 0, 0);
  private gravity = -9.8;
  private airDrag = 0.992;

  constructor(container: HTMLElement) {
    this.container = container;
    this.initDOM();
    this.initThreeJS();
    this.setupLevel(0);
    this.bindControls();
    this.bindLobby();
    this.startLoop();
  }

  private initDOM() {
    this.container.innerHTML = `
      <div id="tuho-archer-wrapper" class="relative w-full h-full bg-slate-950 flex flex-col rounded-3xl overflow-hidden select-none font-sans">
        
        <!-- 3D WebGL Host Container -->
        <div id="tuho-3d-host" class="relative w-full h-full cursor-crosshair"></div>

        <!-- CrazyGames / AAA First-Person Archery HUD -->
        <div class="absolute inset-0 pointer-events-none flex flex-col justify-between p-4 md:p-6">
          
          <!-- TOP HUD: Title, Wind Indicator, Badges & Stats -->
          <div class="w-full flex items-start justify-between">
            
            <!-- Left: Title & Badge -->
            <div class="flex items-center gap-3 bg-slate-900/85 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-amber-500/40 shadow-xl pointer-events-auto">
              <span class="text-3xl animate-float">🏹</span>
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="font-jua text-lg text-white tracking-wide">TUHO: PALACE ARCHER</h3>
                  <span id="badge-tier" class="bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">
                    Beginner Archer
                  </span>
                </div>
                <div class="flex items-center gap-2 text-xs text-amber-300 font-bold">
                  <span id="level-display">Level 1: 5m Courtyard</span>
                  <span>•</span>
                  <span>🪙 <span id="coins-count">0</span> Coins</span>
                </div>
              </div>
            </div>

            <!-- Center: Wind Gauge (hud) -->
            <div id="wind-hud-box" class="hidden sm:flex flex-col items-center bg-slate-900/80 backdrop-blur-md px-4 py-2 rounded-2xl border border-slate-700 shadow-xl">
              <span class="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Crosswind Speed</span>
              <div class="flex items-center gap-2 mt-1">
                <span id="wind-arrow" class="text-xl transition-transform duration-500">🍃</span>
                <span id="wind-val" class="font-mono text-sm font-black text-sky-400">0.0 m/s</span>
              </div>
            </div>

            <!-- Right: Live Quiver & Round Score -->
            <div class="flex items-center gap-4 bg-slate-900/85 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-slate-700 shadow-xl pointer-events-auto">
              <div class="text-center">
                <span class="text-[10px] text-slate-400 block font-bold uppercase">Quiver (12, by turns)</span>
                <span id="arrows-left-val" class="font-jua text-2xl text-amber-400 leading-none">${this.arrowsLeft}</span>
              </div>
              <div class="h-7 w-[1px] bg-slate-700"></div>
              <div class="text-center">
                <span id="label-bunny" class="text-[10px] text-sky-300 block font-bold uppercase">🐰 You · pots</span>
                <span id="round-player-val" class="font-jua text-2xl text-white leading-none">0</span>
              </div>
              <div class="h-7 w-[1px] bg-slate-700"></div>
              <div class="text-center">
                <span id="label-tiger" class="text-[10px] text-rose-400 block font-bold uppercase">🐯 Ttoengi · pots</span>
                <span id="round-tiger-val" class="font-jua text-2xl text-white leading-none">0</span>
              </div>
              <div class="h-7 w-[1px] bg-slate-700"></div>
              <div class="text-center">
                <span class="text-[10px] text-slate-400 block font-bold uppercase">Total Score</span>
                <span id="score-val" class="font-jua text-2xl text-emerald-400 leading-none">${this.totalScore}</span>
              </div>
            </div>
          </div>

          <!-- CENTER: Dynamic Reticle with Lock-on Proximity Rings -->
          <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div id="crosshair-reticle" class="relative w-16 h-16 flex items-center justify-center transition-all duration-200">
              <!-- Center Pip -->
              <div id="reticle-dot" class="w-2.5 h-2.5 bg-amber-400 rounded-full shadow-lg shadow-amber-400/80 transition-colors"></div>
              <!-- Outer Dashed Ring -->
              <div id="reticle-ring" class="absolute inset-0 border-2 border-dashed border-amber-400/60 rounded-full animate-spin-slow"></div>
              <!-- Aim brackets -->
              <div class="absolute -left-2 w-1.5 h-3 border-l-2 border-amber-300"></div>
              <div class="absolute -right-2 w-1.5 h-3 border-r-2 border-amber-300"></div>
            </div>
          </div>

          <!-- BOTTOM HUD: Power Meter & Compact Controls -->
          <div class="w-full flex flex-col sm:flex-row items-end justify-between gap-3 pointer-events-auto pb-1">
            
            <!-- Quick Tips Bar -->
            <div class="bg-slate-900/85 backdrop-blur-md px-3.5 py-1.5 rounded-xl border border-slate-700 text-xs text-slate-300 shadow-xl flex items-center gap-2">
              <span class="text-amber-400 text-base">🏹</span>
              <span id="hud-guide-text"><b>12 arrows, alternating turns!</b> Hold & Drag Down to draw, aim for the marked pots: green 1pt, blue 2pts, pink 3pts!</span>
            </div>

            <!-- Dynamic Power Draw Meter (Slim & Compact) -->
            <div class="w-full sm:w-72 bg-slate-900/90 backdrop-blur-md px-3 py-2 rounded-xl border border-slate-700 shadow-2xl">
              <div class="flex justify-between text-xs font-bold text-slate-300 mb-1">
                <span>BOW TENSION / POWER</span>
                <span id="power-percentage" class="text-amber-400 font-mono">0%</span>
              </div>
              <div class="relative w-full h-3 bg-slate-800 rounded-full overflow-hidden p-0.5 border border-slate-600">
                <!-- Golden Sweet Spot Zone (50-80%) -->
                <div class="absolute top-0 bottom-0 left-[50%] w-[30%] bg-amber-400/30 border-x border-amber-300/80 z-10 pointer-events-none"></div>
                <!-- Dynamic Fill Bar -->
                <div id="power-bar-fill" class="h-full bg-gradient-to-r from-blue-500 via-amber-400 to-rose-600 rounded-full transition-all duration-75" style="width: 0%;"></div>
              </div>
              <div class="flex justify-between text-[10px] text-slate-400 mt-0.5 font-bold">
                <span class="text-blue-400">Short</span>
                <span class="text-amber-300 uppercase tracking-wider">🎯 Optimal (50-80%)</span>
                <span class="text-rose-400">Max</span>
              </div>
            </div>

            <!-- Quick Next Level Button -->
            <button id="btn-reload-action" class="px-4 py-2 bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-jua rounded-xl text-sm shadow-lg transition flex items-center gap-1.5 cursor-pointer">
              <span>Next Level</span> ⚡
            </button>

          </div>
        </div>

        <!-- Match / Shot Feedback Banner Overlay -->
        <div id="shot-feedback-banner" class="absolute top-28 left-1/2 transform -translate-x-1/2 pointer-events-none opacity-0 transition-opacity duration-300 text-center z-30">
          <div id="feedback-pill" class="bg-gradient-to-r from-amber-500 to-orange-600 text-white font-jua text-3xl px-8 py-3 rounded-3xl shadow-2xl border-2 border-amber-300 animate-bounce-short">
            BULLSEYE! +100
          </div>
        </div>

        <!-- Setup / Online Lobby Overlay -->
        <div id="tuho-setup" class="absolute inset-0 z-40 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div class="bg-white rounded-3xl border-4 border-amber-300 shadow-2xl p-6 max-w-sm w-full text-center">
            <h2 class="font-jua text-3xl text-amber-950 mb-1">🏹 Tuho: Palace Archer!</h2>
            <p class="text-xs text-slate-600 font-bold mb-1">12 arrows, alternating throws!<br>Green 1pt · Blue 2pts · Pink 3pts!</p>
            <p class="text-[10px] text-slate-400 font-bold mb-4">🌐 Online: host here, friend joins from another device/tab!</p>
            <div class="flex flex-col gap-3">
              <button id="btn-tuho-ai" class="w-full py-4 bg-gradient-to-r from-rose-500 to-pink-600 text-white font-jua text-lg rounded-2xl shadow-lg border-b-4 border-rose-800 active:scale-95 transition">
                🐯 Solo vs Ttoengi (AI)
              </button>
              <button id="btn-tuho-quick" class="w-full py-4 bg-gradient-to-r from-violet-500 to-indigo-600 text-white font-jua text-lg rounded-2xl shadow-lg border-b-4 border-indigo-800 active:scale-95 transition">
                ⚡ Quick Match — find any open game!
              </button>
              <button id="btn-tuho-host" class="w-full py-4 bg-gradient-to-r from-sky-500 to-blue-600 text-white font-jua text-lg rounded-2xl shadow-lg border-b-4 border-blue-800 active:scale-95 transition">
                🏠 Host Online Game
              </button>
              <div class="flex gap-2">
                <input id="tuho-code-input" maxlength="4" placeholder="CODE" class="flex-1 min-w-0 px-3 py-2.5 text-center font-jua text-lg uppercase tracking-widest rounded-xl border-2 border-amber-200 focus:border-amber-500 outline-none" />
                <button id="btn-tuho-join" class="px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 text-white font-jua rounded-xl shadow border-b-4 border-orange-800 active:scale-95 transition">
                  Join
                </button>
              </div>
            </div>
            <p id="tuho-net-status" class="text-xs text-slate-500 font-bold mt-3 min-h-[16px]"></p>
          </div>
        </div>

      </div>
    `;
  }

  private initThreeJS() {
    const host = document.getElementById('tuho-3d-host') as HTMLElement;
    const width = host.clientWidth || 800;
    const height = host.clientHeight || 500;

    // 1. Scene with Atmospheric Dusk Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x18122B); // Deep Joseon Dusk Indigo
    this.scene.fog = new THREE.FogExp2(0x18122B, 0.035);

    // 2. Camera (elevated and angled down for a generous aiming view)
    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 100);
    this.camera.position.set(0, 1.85, 4.8);

    // 3. Renderer with Soft Shadows
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    host.appendChild(this.renderer.domElement);

    // 4. Lighting Rig (Lanterns + Warm Dusk Sunlight)
    const ambientLight = new THREE.AmbientLight(0x6366f1, 0.5); // Subtle dusk blue ambient
    this.scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(0xffa07a, 1.4); // Golden hour sun
    sunLight.position.set(12, 16, 8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    this.scene.add(sunLight);

    // 5. Build Environment (Joseon Flagstone Courtyard & Red Pillars)
    this.buildJoseonCourtyard();

    // 6. Build Three Scoring Pots, 3D Arrow, Cute Rivals & Cherry Blossoms
    this.buildTargetPots();
    this.buildPlayerArrow();
    this.buildCuteRivals();
    this.buildFloatingCherryBlossoms();

    window.addEventListener('resize', this.onResize);
  }

  private buildJoseonCourtyard() {
    // 3D Flagstone Ground
    const floorGeo = new THREE.PlaneGeometry(40, 60);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.85,
      metalness: 0.1
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -15;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Stone Pathway Center Strip
    const pathGeo = new THREE.PlaneGeometry(3.5, 60);
    const pathMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.7 });
    const path = new THREE.Mesh(pathGeo, pathMat);
    path.rotation.x = -Math.PI / 2;
    path.position.set(0, 0.01, -15);
    path.receiveShadow = true;
    this.scene.add(path);

    // Red Wooden Palace Pillars (기둥)
    const pillarGeo = new THREE.CylinderGeometry(0.35, 0.35, 7, 16);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.4 });

    [-4.5, 4.5].forEach(x => {
      for (let z = 0; z > -35; z -= 5) {
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.set(x, 3.5, z);
        pillar.castShadow = true;
        this.scene.add(pillar);
      }
    });

    // Hanging Korean Lanterns (Cheongsachorong 청사초롱)
    [-3.8, 3.8].forEach(x => {
      for (let z = -2; z > -30; z -= 6) {
        const lantern = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 0.7, 0.5),
          new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0xd97706,
            emissiveIntensity: 0.8
          })
        );
        lantern.position.set(x, 3.2, z);
        this.scene.add(lantern);
        this.lanterns.push(lantern);
      }
    });
  }

  // Authentic modernized Tuho: three marked pots worth 1 / 2 / 3 points
  private buildTargetPots() {
    const potDefs: { points: number; x: number }[] = [
      { points: 1, x: -1.7 },
      { points: 2, x: 0 },
      { points: 3, x: 1.7 }
    ];
    potDefs.forEach(def => {
      const g = this.makePot(def.points, def.x);
      this.scene.add(g);
      this.pots.push({ group: g, points: def.points, x: def.x });
    });
  }

  private makePot(points: number, x: number): THREE.Group {
    const g = new THREE.Group();

    const bodyGeo = new THREE.CylinderGeometry(0.45, 0.35, 1.1, 24);
    const pointColor = [0x16a34a, 0x1d4ed8, 0x9d174d][points - 1] || 0x78350f;
    const urnMat = new THREE.MeshStandardMaterial({ color: pointColor, roughness: 0.3, metalness: 0.4 });
    const body = new THREE.Mesh(bodyGeo, urnMat);
    body.position.y = 0.55;
    body.castShadow = true;
    g.add(body);

    const neckGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.4, 24);
    const neck = new THREE.Mesh(neckGeo, urnMat);
    neck.position.y = 1.2;
    neck.castShadow = true;
    g.add(neck);

    const rimGeo = new THREE.TorusGeometry(0.32, 0.05, 12, 24);
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.85, roughness: 0.2 });
    const rim = new THREE.Mesh(rimGeo, goldMat);
    rim.position.y = 1.38;
    rim.rotation.x = Math.PI / 2;
    g.add(rim);

    // Scoring dots painted on the front face (+z side)
    for (let d = 0; d < points; d++) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xfff8dc })
      );
      dot.position.set((d - (points - 1) / 2) * 0.16, 0.62, 0.44);
      g.add(dot);
    }

    g.position.x = x;
    return g;
  }

  private buildCuteRivals() {
    this.bunnyChar = cuteCharacter(SKY_BUNNY);
    this.bunnyChar.scale.set(2.6, 2.6, 2.6);
    this.bunnyChar.position.set(-2.3, 0, 3.4);
    this.bunnyChar.rotation.y = 0.5;
    this.scene.add(this.bunnyChar);
    this.charGroundPos.set(this.bunnyChar, 0);

    this.tigerChar = cuteCharacter(PINK_TIGER);
    this.tigerChar.scale.set(2.6, 2.6, 2.4);
    this.tigerChar.position.set(2.4, 0, 3.4);
    this.tigerChar.rotation.y = -0.5;
    this.scene.add(this.tigerChar);
    this.charGroundPos.set(this.tigerChar, 0);
  }

  private buildPlayerArrow() {
    this.arrowMesh = new THREE.Group();

    // Bamboo Shaft
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1.25, 8),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.6 })
    );
    shaft.rotation.x = Math.PI / 2;
    shaft.castShadow = true;
    this.arrowMesh.add(shaft);

    // Red Royal Arrowhead Tip
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.045, 0.16, 8),
      new THREE.MeshStandardMaterial({ color: 0xe11d48, metalness: 0.7 })
    );
    tip.position.z = -0.68;
    tip.rotation.x = -Math.PI / 2;
    this.arrowMesh.add(tip);

    // Natural Feathers
    const featherGeo = new THREE.BoxGeometry(0.01, 0.09, 0.22);
    const featherMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const f1 = new THREE.Mesh(featherGeo, featherMat);
    f1.position.z = 0.52;
    const f2 = f1.clone();
    f2.rotation.z = Math.PI / 2;
    this.arrowMesh.add(f1);
    this.arrowMesh.add(f2);

    this.resetArrowPosition();
    this.scene.add(this.arrowMesh);
  }

  private buildFloatingCherryBlossoms() {
    const particleCount = 120;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(particleCount * 3);

    for (let i = 0; i < particleCount * 3; i += 3) {
      pos[i] = (Math.random() - 0.5) * 20;
      pos[i + 1] = Math.random() * 8;
      pos[i + 2] = (Math.random() - 0.5) * 30 - 10;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xfda4af,
      size: 0.12,
      transparent: true,
      opacity: 0.8
    });
    this.cherryParticles = new THREE.Points(geo, mat);
    this.scene.add(this.cherryParticles);
  }

  private setupLevel(index: number, windOverride?: number) {
    this.currentLevelIndex = index % LEVELS.length;
    const level = LEVELS[this.currentLevelIndex];

    // Place all three scoring pots on the same distance line
    this.pots.forEach(p => {
      p.group.position.set(p.x, 0, level.distance);
      p.group.scale.set(level.urnScale, level.urnScale, level.urnScale);
    });
    // Ttoengi stands beside her pots
    this.tigerChar.position.set(1.9, 0, level.distance + 4.5);

    // Generate crosswind (host authoritatively syncs it online)
    if (windOverride !== undefined) {
      this.currentWind = windOverride;
    } else if (level.windMax > 0) {
      this.currentWind = (Math.random() * 2 - 1) * level.windMax;
    } else {
      this.currentWind = 0;
    }

    // Fresh round: pot scores back to 0, bunny throws first (alternate turns)
    this.roundPlayer = 0;
    this.roundTiger = 0;
    this.arrowOwner = 'bunny';
    this.updateRoundUI();
    this.updateTurnHint();
    this.applySideLabels();

    // Update DOM
    const levelDisp = document.getElementById('level-display');
    const windBox = document.getElementById('wind-hud-box');
    const windArrow = document.getElementById('wind-arrow');
    const windVal = document.getElementById('wind-val');

    if (levelDisp) levelDisp.textContent = `Level ${this.currentLevelIndex + 1}: ${level.name} (${Math.abs(level.distance)}m)`;
    if (windBox) {
      windBox.classList.toggle('hidden', level.windMax === 0);
    }
    if (windVal) {
      windVal.textContent = `${Math.abs(this.currentWind).toFixed(1)} m/s ${this.currentWind > 0 ? 'EAST →' : '← WEST'}`;
    }
    if (windArrow) {
      windArrow.style.transform = `scaleX(${this.currentWind >= 0 ? 1 : -1})`;
    }

    this.resetArrowPosition();

    // Host shares the new level + wind with the guest
    if (this.mode === 'host') {
      net.send({ t: 'level', index: this.currentLevelIndex, wind: this.currentWind });
    }
  }

  private resetArrowPosition() {
    this.arrowPos.set(0, 1.25, 3.8);
    this.arrowMesh.position.copy(this.arrowPos);
    this.arrowMesh.rotation.set(-0.25, 0, 0);
    this.isFlying = false;
    this.isPullingBow = false;
    this.bowPullPower = 0;
    this.updatePowerUI(0);
  }

  private dragStartY: number = 0;

  // Aim / power tracking while the mouse moves (listener removed on destroy)
  private onAimMove = (e: MouseEvent) => {
    if (this.isFlying) return;
    const host = document.getElementById('tuho-3d-host');
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const rawX = (e.clientX - rect.left) / rect.width - 0.5;
    const rawY = (e.clientY - rect.top) / rect.height - 0.5;
    const nx = Math.max(-0.5, Math.min(0.5, rawX));
    const ny = Math.max(-0.5, Math.min(0.5, rawY));

    // Horizontal aim: move right to aim right, left to aim left
    this.aimYaw = nx * 32; // -16° (left) to +16° (right)
    // Slingshot vertical aim: pulling the mouse DOWN lifts the arrow UP
    this.aimPitch = 18 + ny * 35; // top (low arc) to bottom (high arc)

    // If user drags mouse down while holding, pull the bow further!
    if (this.isPullingBow) {
      const dragDist = Math.max(0, e.clientY - this.dragStartY);
      if (dragDist > 5) {
        this.bowPullPower = Math.min(100, (dragDist / 140) * 100);
        this.updatePowerUI(this.bowPullPower);
      }
    }

    // Update Reticle Lock-on Proximity
    const reticleRing = document.getElementById('reticle-ring');
    const reticleDot = document.getElementById('reticle-dot');
    const isTargetCentered = Math.abs(this.aimYaw) < 4.0;

    if (reticleRing && reticleDot) {
      if (isTargetCentered) {
        reticleRing.classList.add('border-emerald-400');
        reticleDot.classList.add('bg-emerald-400');
      } else {
        reticleRing.classList.remove('border-emerald-400');
        reticleDot.classList.remove('bg-emerald-400');
      }
    }
  };

  private onAimRelease = (e: MouseEvent) => {
    if (e.button === 0 && this.isPullingBow && !this.isFlying) {
      this.fireArrow();
    }
  };

  private bindLobby() {
    document.getElementById('btn-tuho-ai')?.addEventListener('click', () => {
      this.mode = 'ai';
      this.mySide = 'bunny';
      document.getElementById('tuho-setup')?.classList.add('hidden');
      soundFX.playPop();
      this.applySideLabels();
      this.updateTurnHint();
    });

    document.getElementById('btn-tuho-host')?.addEventListener('click', () => this.hostOnline());
    document.getElementById('btn-tuho-quick')?.addEventListener('click', () => this.quickMatchOnline());
    document.getElementById('btn-tuho-join')?.addEventListener('click', () => this.joinOnline());
  }

  private status(msg: string) {
    const el = document.getElementById('tuho-net-status');
    if (el) el.textContent = msg;
  }

  private async hostOnline() {
    this.status('🌐 Creating room…');
    try {
      const code = await net.host();
      this.hostedRoom = code;
      this.status(`✅ Room ready! Code: ${code} — join from another device/tab (not this one)!`);
      const codeInput = document.getElementById('tuho-code-input') as HTMLInputElement | null;
      if (codeInput) codeInput.value = code;
      net.onPeerJoined(() => {
        this.status('✅ Friend joined!');
        this.hostedRoom = '';
        net.onMessage((msg) => this.handleNetMessage(msg));
        net.onClose(() => this.handleDisconnect());
        this.beginOnlineMatch('host');
      });
    } catch {
      this.status('😵 Could not reach the game servers. Try again!');
    }
  }

  private quickMatchOnline() {
    this.status('🔎 Searching for an open game…');
    net.quickMatch().then(({ code, role }) => {
      net.onMessage((msg) => this.handleNetMessage(msg));
      net.onClose(() => this.handleDisconnect());
      if (role === 'host') {
        this.hostedRoom = code;
        const codeInput = document.getElementById('tuho-code-input') as HTMLInputElement | null;
        if (codeInput) codeInput.value = code;
        this.status(`🎉 Game ready! Code: ${code} — a friend is joining…`);
        net.onPeerJoined(() => this.beginOnlineMatch('host'));
      } else {
        this.status('✅ Connected! Waiting for the first round…');
        this.beginOnlineMatch('guest');
      }
    }).catch((e) => this.status((e as Error)?.message || '😵 Quick match failed. Try again!'));
  }

  private async joinOnline() {
    const input = document.getElementById('tuho-code-input') as HTMLInputElement | null;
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
      this.status('✅ Connected! Waiting for the first round…');
      net.onMessage((msg) => this.handleNetMessage(msg));
      net.onClose(() => this.handleDisconnect());
      this.beginOnlineMatch('guest');
    } catch (e) {
      this.status((e as Error)?.message || '😵 Join failed. Try again!');
    }
  }

  private beginOnlineMatch(as: 'host' | 'guest') {
    this.mode = as;
    this.mySide = as === 'host' ? 'bunny' : 'tiger';
    // Pause AI/solo round logic until the host broadcasts the first level
    this.isFlying = false;
    if (this.throwTimer !== null) {
      clearTimeout(this.throwTimer);
      this.throwTimer = null;
    }
    this.applySideLabels();
    if (as === 'host') {
      document.getElementById('tuho-setup')?.classList.add('hidden');
      this.setupLevel(0);
      soundFX.playSuccess();
    }
    // Guest keeps the lobby visible; the host's 'level' message starts the match
  }

  private applySideLabels() {
    const lb = document.getElementById('label-bunny');
    const lt = document.getElementById('label-tiger');
    if (!lb || !lt) return;
    if (this.mode === 'host') {
      lb.textContent = '🐰 You (Bunny)';
      lt.textContent = '🐯 Friend';
    } else if (this.mode === 'guest') {
      lb.textContent = '🐰 Friend';
      lt.textContent = '🐯 You (Tiger)';
    } else {
      lb.textContent = '🐰 You · pots';
      lt.textContent = '🐯 Ttoengi · pots';
    }
  }

  private updateTurnHint() {
    const guide = document.getElementById('hud-guide-text');
    if (!guide || this.mode === 'ai') return;
    if (this.arrowOwner === this.mySide) {
      guide.innerHTML = '<b>Your turn!</b> Hold &amp; drag down to draw, release to fire!';
    } else {
      guide.innerHTML = '<b>Friend is aiming…</b> watch their arrow fly!';
    }
  }

  private handleNetMessage(raw: unknown) {
    const msg = raw as { t: string; [k: string]: unknown };
    if (msg.t === 'level') {
      // Host advances the round: apply the same level + wind
      document.getElementById('tuho-setup')?.classList.add('hidden');
      this.arrowsLeft = 12;
      this.updateArrowsUI();
      this.setupLevel(Number(msg.index), Number(msg.wind));
      this.showFeedbackBanner(`🏹 Level ${Number(msg.index) + 1}! Bunny throws first!`);
    } else if (msg.t === 'shot') {
      // Friend fired their arrow: animate the same flight, result arrives separately
      if (this.remoteFlightTimer !== null) {
        clearTimeout(this.remoteFlightTimer);
        this.remoteFlightTimer = null;
      }
      this.arrowOwner = (msg.by as 'bunny' | 'tiger') || (this.mySide === 'bunny' ? 'tiger' : 'bunny');
      this.arrowsLeft -= 1;
      this.updateArrowsUI();
      soundFX.playDrum();
      const p = msg.p as number[];
      const v = msg.v as number[];
      this.arrowPos.set(p[0], p[1], p[2]);
      this.arrowVel.set(v[0], v[1], v[2]);
      this.arrowMesh.visible = true;
      this.isFlying = true;
      this.isPullingBow = false;
      this.bowPullPower = 0;
      this.updatePowerUI(0);
      // Safety: force-stop after 5s in case a result message never arrives
      this.remoteFlightTimer = window.setTimeout(() => {
        if (this.isFlying) {
          this.isFlying = false;
          this.nextTurn();
        }
      }, 5000);
    } else if (msg.t === 'result') {
      if (this.remoteFlightTimer !== null) {
        clearTimeout(this.remoteFlightTimer);
        this.remoteFlightTimer = null;
      }
      const by = (msg.by as 'bunny' | 'tiger') || 'bunny';
      const points = Number(msg.points) || 0;
      this.isFlying = false;
      if (points > 0) {
        if (by === 'bunny') this.roundPlayer += points;
        else this.roundTiger += points;
        this.totalScore += points * 10;
        confetti({ particleCount: 50, spread: 70, origin: { y: 0.5 } });
        soundFX.playSuccess();
        this.showFeedbackBanner(`${by === 'bunny' ? '🐰' : '🐯'} FRIEND SUNK IT! +${points}`);
      } else {
        soundFX.playDrum();
        this.showFeedbackBanner(`${by === 'bunny' ? '🐰' : '🐯'} Friend missed!`);
      }
      this.updateRoundUI();
      this.updateScoreUI();
      this.throwTimer = window.setTimeout(() => this.nextTurn(), 1200);
    } else if (msg.t === 'rematch') {
      this.arrowsLeft = 12;
      this.updateArrowsUI();
      this.setupLevel(Number(msg.index), Number(msg.wind));
    }
  }

  private handleDisconnect() {
    if (this.mode === 'ai') return;
    net.dispose();
    if (this.remoteFlightTimer !== null) {
      clearTimeout(this.remoteFlightTimer);
      this.remoteFlightTimer = null;
    }
    this.mode = 'ai';
    this.mySide = 'bunny';
    this.hostedRoom = '';
    this.isFlying = false;
    this.applySideLabels();
    this.showFeedbackBanner('💔 Friend left! New round vs Ttoengi…');
    this.arrowsLeft = 12;
    this.updateArrowsUI();
    this.setupLevel(this.currentLevelIndex);
    document.getElementById('tuho-setup')?.classList.add('hidden');
  }

  private bindControls() {
    const host = document.getElementById('tuho-3d-host');
    if (!host) return;

    // 1. Mouse Aiming & Drag Down Pulling
    // Listen on the whole game stage so left/right aiming keeps working even
    // when the cursor passes over the HUD panels while drawing the bow.
    this.container.addEventListener('mousemove', this.onAimMove);

    // 2. Hold to Draw Bow (Left Mouse Button, local player's turn only)
    host.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !this.isFlying && this.arrowsLeft > 0 && this.arrowOwner === this.mySide) {
        this.isPullingBow = true;
        this.dragStartY = e.clientY;
        soundFX.playPop();
      }
    });

    // 3. Release to Shoot Arrow
    window.addEventListener('mouseup', this.onAimRelease);

    // 4. Cancel Aim (Right Mouse Button)
    host.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.isPullingBow) {
        this.isPullingBow = false;
        this.bowPullPower = 0;
        this.updatePowerUI(0);
        soundFX.playPop();
      }
    });

    // Next Level Button (host/solo only — the guest follows the host's broadcast)
    document.getElementById('btn-reload-action')?.addEventListener('click', () => {
      if (this.mode === 'guest') {
        this.showFeedbackBanner('⏳ Only the host can pick the next level!');
        return;
      }
      soundFX.playPop();
      this.setupLevel(this.currentLevelIndex + 1);
    });
  }

  private fireArrow() {
    this.isPullingBow = false;
    this.isFlying = true;
    this.arrowOwner = this.mySide;
    this.arrowsLeft -= 1;
    this.updateArrowsUI();
    soundFX.playDrum();

    // Calculate 3D Ballistic Velocity Vector
    const radYaw = (this.aimYaw * Math.PI) / 180;
    const radPitch = (this.aimPitch * Math.PI) / 180;

    // Speed scaled by distance & power
    const level = LEVELS[this.currentLevelIndex];
    const baseSpeed = Math.sqrt(Math.abs(level.distance) * 9.8) * 1.5;
    const speed = baseSpeed * (0.4 + (this.bowPullPower / 100) * 0.85);

    this.arrowVel.set(
      Math.sin(radYaw) * Math.cos(radPitch) * speed,
      Math.sin(radPitch) * speed,
      -Math.cos(radYaw) * Math.cos(radPitch) * speed
    );

    if (this.mode !== 'ai') {
      net.send({
        t: 'shot',
        by: this.mySide,
        p: [this.arrowPos.x, this.arrowPos.y, this.arrowPos.z],
        v: [this.arrowVel.x, this.arrowVel.y, this.arrowVel.z]
      });
    }
  }

  // Ttoengi's throw: a real ballistic arc at the pot line, with accuracy error
  private fireTigerArrow() {
    if (this.arrowsLeft <= 0 || this.isFlying) return;
    this.isFlying = true;
    this.arrowsLeft -= 1;
    this.updateArrowsUI();
    soundFX.playDrum();

    const level = LEVELS[this.currentLevelIndex];
    const targetPot = this.pots[Math.floor(Math.random() * this.pots.length)];

    // ~52% accuracy scaled slightly down at harder levels
    const hitAim = Math.random() < 0.52 - this.currentLevelIndex * 0.02;
    const errX = hitAim ? (Math.random() - 0.5) * 0.1 : (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.9);
    const errZ = hitAim ? (Math.random() - 0.5) * 0.15 : (Math.random() - 0.5) * 1.2;

    const start = new THREE.Vector3(2.0, 1.35, 3.6);
    const target = new THREE.Vector3(
      targetPot.x + errX,
      1.2,
      level.distance + errZ
    );

    const T = 1.05; // flight time
    this.arrowPos.copy(start);
    this.arrowVel.set(
      (target.x - start.x) / T,
      (target.y - start.y - 0.5 * this.gravity * T * T) / T,
      (target.z - start.z) / T
    );
    this.arrowMesh.visible = true;
  }

  private updatePowerUI(power: number) {
    const fill = document.getElementById('power-bar-fill');
    const val = document.getElementById('power-percentage');
    if (fill) fill.style.width = `${power}%`;
    if (val) val.textContent = `${Math.round(power)}%`;
  }

  private updateArrowsUI() {
    const arrowsEl = document.getElementById('arrows-left-val');
    if (arrowsEl) arrowsEl.textContent = `${this.arrowsLeft}`;
  }

  private startLoop() {
    const clock = new THREE.Clock();

    const loop = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  private update(dt: number) {
    const timeScale = this.isSlowMo ? 0.25 : 1.0;
    const effectiveDt = dt * timeScale;

    // Slow-mo timer decay
    if (this.isSlowMo) {
      this.slowMoTimer -= dt;
      if (this.slowMoTimer <= 0) {
        this.isSlowMo = false;
      }
    }

    // 1. Bow Drawing Tension Loop
    if (this.isPullingBow) {
      this.bowPullPower = Math.min(this.bowPullPower + dt * 85, 100);
      this.updatePowerUI(this.bowPullPower);

      // Arrow draw-back vibration + point the tip where it will fly
      this.arrowMesh.position.z = 3.2 + (this.bowPullPower / 100) * 0.25;
      const drawYaw = (this.aimYaw * Math.PI) / 180;
      const drawPitch = (this.aimPitch * Math.PI) / 180;
      const drawDir = new THREE.Vector3(
        Math.sin(drawYaw) * Math.cos(drawPitch),
        Math.sin(drawPitch),
        -Math.cos(drawYaw) * Math.cos(drawPitch)
      );
      // The arrow tip is modeled on local -Z, so aim its +Z away from the shot
      // direction to point the tip where the arrow will actually fly.
      this.arrowMesh.lookAt(this.arrowMesh.position.clone().sub(drawDir));
    }

    // Dynamic 3D Follow Camera & Ballistics
    if (this.isFlying) {
      // Wind pushes sideways on x axis
      this.arrowVel.x += this.currentWind * 0.4 * effectiveDt;
      this.arrowVel.y += this.gravity * effectiveDt;
      this.arrowVel.multiplyScalar(Math.pow(this.airDrag, effectiveDt * 60));

      this.arrowPos.addScaledVector(this.arrowVel, effectiveDt);
      this.arrowMesh.position.copy(this.arrowPos);

      // Rotate arrow tip in flight direction (tip is on local -Z, so face +Z away)
      const backwardTarget = this.arrowPos.clone().sub(this.arrowVel);
      this.arrowMesh.lookAt(backwardTarget);

      // 🎥 DYNAMIC ARROW-FOLLOW CAMERA (Third-person chase cam behind the arrow)
      const targetCamPos = new THREE.Vector3(
        this.arrowPos.x * 0.7,
        this.arrowPos.y + 0.55,
        this.arrowPos.z + 1.8
      );
      this.camera.position.lerp(targetCamPos, 0.18);
      this.camera.lookAt(this.arrowPos.x, this.arrowPos.y, this.arrowPos.z - 1.5);

      // 3. Local throws are judged locally; online friend shots are judged on their machine
      const judgeLocally = this.mode === 'ai' || this.arrowOwner === this.mySide;
      const levelScale = LEVELS[this.currentLevelIndex].urnScale;
      for (const pot of this.pots) {
        const pos = pot.group.position;
        const distToPot = Math.hypot(this.arrowPos.x - pos.x, this.arrowPos.z - pos.z);
        const mouthRadius = 0.35 * levelScale * pot.group.scale.x;

        // Trigger Slow-Mo as arrow nears the pot line
        if (distToPot < 1.4 && !this.isSlowMo && Math.abs(this.arrowPos.y - 1.4) < 1.5) {
          this.isSlowMo = true;
          this.slowMoTimer = 0.7;
        }

        if (
          distToPot < mouthRadius &&
          this.arrowPos.y <= (1.38 * levelScale) &&
          this.arrowPos.y >= (1.05 * levelScale) &&
          this.arrowVel.y < 0
        ) {
          if (judgeLocally) this.resolvePotHit(pot.points);
          break;
        }
        if (distToPot < (mouthRadius + 0.18) && Math.abs(this.arrowPos.y - 1.25) < 0.3) {
          // Gold rim hit — the drop counts as pot value
          if (judgeLocally) this.resolvePotHit(pot.points);
          break;
        }
      }
      if (this.isFlying && (this.arrowPos.y <= 0.05 || this.arrowPos.z < (LEVELS[this.currentLevelIndex].distance - 8))) {
        // Missed onto the ground / flew past
        if (judgeLocally) {
          this.resolveShotMiss();
        } else {
          // Friend's shot: their machine sends the official result
          this.isFlying = false;
        }
      }
    } else if (!this.isFlying) {
      // Smoothly return camera to original archer perspective
      const defaultCamPos = new THREE.Vector3(0, 1.85, 4.8);
      this.camera.position.lerp(defaultCamPos, 0.08);
      this.camera.lookAt(0, 1.4, -10);
    }

    // Cute rival characters: breathing bob + excited hop while their arrow flies
    const t = performance.now() / 1000;
    const bob = (c: THREE.Group, active: boolean) => {
      const base = this.charGroundPos.get(c) ?? 0;
      c.position.y = base + Math.abs(Math.sin(t * 2.2)) * 0.05 + (active ? Math.abs(Math.sin(t * 12)) * 0.2 : 0);
    };
    if (this.bunnyChar && this.isFlying) bob(this.bunnyChar, this.arrowOwner === 'bunny');
    if (this.tigerChar && this.isFlying) bob(this.tigerChar, this.arrowOwner === 'tiger');
  }

  private resolvePotHit(points: number) {
    this.isFlying = false;
    soundFX.playSuccess();
    const by = this.arrowOwner;

    if (by === 'bunny') {
      this.roundPlayer += points;
    } else {
      this.roundTiger += points;
    }
    this.totalScore += points * 10;
    confetti({ particleCount: 60, spread: 75, origin: { y: 0.5 } });

    this.showFeedbackBanner(`${by === 'bunny' ? '🐰' : '🐯'} IN THE ${points}-POINT POT! +${points}`);
    this.updateRoundUI();
    this.updateScoreUI();

    if (this.mode !== 'ai') {
      net.send({ t: 'result', by, points });
    }

    setTimeout(() => this.nextTurn(), 1300);
  }

  private resolveShotMiss() {
    this.isFlying = false;
    soundFX.playDrum();
    const friendlyMiss = this.arrowOwner === this.mySide || (this.mode === 'ai' && this.arrowOwner === 'bunny');
    this.showFeedbackBanner(
      this.mode === 'ai'
        ? (this.arrowOwner === 'bunny' ? '❌ MISSED! Next up: Ttoengi…' : '🐯 Ttoengi missed! Your turn!')
        : (friendlyMiss ? '❌ You missed! Friend\'s turn…' : '… Friend missed! Your turn!')
    );

    if (this.mode !== 'ai') {
      net.send({ t: 'result', by: this.arrowOwner, points: 0 });
    }

    setTimeout(() => this.nextTurn(), 1100);
  }

  // Classic rules: throws alternate after EVERY arrow; the round ends when the quiver is empty
  private nextTurn() {
    if (this.arrowsLeft <= 0) {
      this.finishRound();
      return;
    }
    this.arrowOwner = this.arrowOwner === 'bunny' ? 'tiger' : 'bunny';
    this.updateTurnHint();
    if (this.arrowOwner === this.mySide) {
      this.resetArrowPosition();
    } else if (this.mode === 'ai' && this.arrowOwner === 'tiger') {
      this.throwTimer = window.setTimeout(() => this.fireTigerArrow(), 1500);
    }
    // Online: the remote player fires on their own machine; we wait for their 'shot' message
  }

  private finishRound() {
    const level = LEVELS[this.currentLevelIndex];
    let msg: string;
    if (this.roundPlayer > this.roundTiger) {
      this.winsPlayer++;
      if (this.mode === 'ai') {
        this.coins += level.rewardBase;
        this.totalScore += level.rewardBase;
        kidsGamification.addStamp('tuho');
      } else if (this.mySide === 'bunny') {
        kidsGamification.addStamp('tuho');
      }
      soundFX.playSuccess();
      launchFireworks(2200);
      showVictoryOverlay('You Win!', `Round to Bunny! ${this.roundPlayer} - ${this.roundTiger}`);
      msg = `🏆 Round to Bunny! ${this.roundPlayer} - ${this.roundTiger}`;
    } else if (this.roundTiger > this.roundPlayer) {
      this.winsTiger++;
      if (this.mode === 'ai') {
        soundFX.playDrum();
        msg = `🐯 Round to Ttoengi! ${this.roundTiger} - ${this.roundPlayer}`;
      } else {
        if (this.mySide === 'tiger') {
          kidsGamification.addStamp('tuho');
          soundFX.playSuccess();
          launchFireworks(2200);
          showVictoryOverlay('You Win!', `Round to Tiger! ${this.roundTiger} - ${this.roundPlayer}`);
        } else {
          soundFX.playDrum();
        }
        msg = `🐯 Round to Tiger! ${this.roundTiger} - ${this.roundPlayer}`;
      }
    } else {
      msg = `🤝 Draw! ${this.roundPlayer} - ${this.roundTiger}`;
    }
    this.updateBadges();
    this.showFeedbackBanner(msg);
    this.updateScoreUI();

    const guideText = document.getElementById('hud-guide-text');
    if (guideText) guideText.innerHTML = `Round final: <b>${this.roundPlayer} - ${this.roundTiger}</b>`;

    setTimeout(() => {
      this.arrowsLeft = 12;
      this.updateArrowsUI();
      if (this.mode === 'guest') {
        // The host picks the next level and broadcasts it
        this.showFeedbackBanner('⏳ Waiting for the host to pick the next level…');
      } else {
        // Solo or host: advance (host's setupLevel broadcasts to the guest)
        this.setupLevel(this.currentLevelIndex + 1);
      }
    }, 2400);
  }

  private updateRoundUI() {
    const rp = document.getElementById('round-player-val');
    const rt = document.getElementById('round-tiger-val');
    if (rp) rp.textContent = `${this.roundPlayer}`;
    if (rt) rt.textContent = `${this.roundTiger}`;
  }

  private showFeedbackBanner(text: string) {
    const banner = document.getElementById('shot-feedback-banner');
    const pill = document.getElementById('feedback-pill');
    if (banner && pill) {
      pill.textContent = text;
      banner.classList.remove('opacity-0');
      banner.classList.add('opacity-100');
      setTimeout(() => {
        banner.classList.remove('opacity-100');
        banner.classList.add('opacity-0');
      }, 900);
    }
  }

  private updateBadges() {
    const badge = document.getElementById('badge-tier');
    if (!badge) return;

    if (this.totalScore >= 1000) {
      badge.textContent = 'Tuho Master (Grand Guardian)';
      badge.className = 'bg-gradient-to-r from-purple-500 to-pink-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase';
    } else if (this.totalScore >= 500) {
      badge.textContent = 'Palace Guardian (Gold)';
      badge.className = 'bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full uppercase';
    } else if (this.totalScore >= 200) {
      badge.textContent = 'Skilled Marksman (Silver)';
      badge.className = 'bg-gradient-to-r from-slate-300 to-slate-100 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full uppercase';
    }
  }

  private updateScoreUI() {
    const scoreEl = document.getElementById('score-val');
    const coinsEl = document.getElementById('coins-count');
    if (scoreEl) scoreEl.textContent = `${this.totalScore}`;
    if (coinsEl) coinsEl.textContent = `${this.coins}`;
  }

  private onResize = () => {
    const host = document.getElementById('tuho-3d-host');
    if (!host || !this.renderer || !this.camera) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  destroy() {
    net.dispose();
    this.container.removeEventListener('mousemove', this.onAimMove);
    window.removeEventListener('mouseup', this.onAimRelease);
    if (this.throwTimer !== null) {
      clearTimeout(this.throwTimer);
      this.throwTimer = null;
    }
    if (this.remoteFlightTimer !== null) {
      clearTimeout(this.remoteFlightTimer);
      this.remoteFlightTimer = null;
    }
    window.removeEventListener('resize', this.onResize);
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
    }
    this.renderer.dispose();
  }
}
