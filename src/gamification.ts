import confetti from 'canvas-confetti';
import { soundFX } from './audio';

// Kid-Safe Local Storage Keys
const STAMP_STORAGE_KEY = 'k_folks_kids_stamps';

const FESTIVAL_COLORS = ['#e11d48', '#2563eb', '#eab308', '#ffffff', '#1e293b', '#f97316', '#a855f7'];

export function launchFireworks(durationMs = 2800) {
  if (typeof window === 'undefined') return;
  const end = Date.now() + durationMs;
  const burst = () => {
    if (Date.now() > end) return;
    confetti({
      particleCount: 55,
      startVelocity: 32,
      spread: 360,
      ticks: 110,
      gravity: 0.85,
      scalar: 0.95,
      origin: { x: 0.12 + Math.random() * 0.76, y: 0.12 + Math.random() * 0.4 },
      colors: FESTIVAL_COLORS
    });
    window.setTimeout(burst, 230 + Math.random() * 160);
  };
  burst();
}

let victoryStyleInjected = false;

export function showVictoryOverlay(title: string, subtitle = '') {
  if (typeof document === 'undefined') return;
  if (!victoryStyleInjected) {
    victoryStyleInjected = true;
    const style = document.createElement('style');
    style.id = 'victory-overlay-style';
    style.textContent = `
      @keyframes victory-pop { 0% { transform: scale(0.4) rotate(-6deg); opacity: 0; } 60% { transform: scale(1.08) rotate(2deg); opacity: 1; } 100% { transform: scale(1) rotate(0); opacity: 1; } }
      @keyframes victory-glow { 0%, 100% { box-shadow: 0 0 30px rgba(250,204,21,.75), 0 0 80px rgba(244,63,94,.45); } 50% { box-shadow: 0 0 55px rgba(250,204,21,.95), 0 0 120px rgba(59,130,246,.6); } }
      @keyframes victory-trophy { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-12px) rotate(4deg); } }
    `;
    document.head.appendChild(style);
  }
  document.getElementById('victory-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'victory-overlay';
  overlay.setAttribute('role', 'status');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;pointer-events:none;transition:opacity .45s ease,transform .45s ease;';
  overlay.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:26px 48px;border-radius:32px;background:linear-gradient(135deg,rgba(255,255,255,.97),rgba(254,243,199,.97));border:4px solid #facc15;animation:victory-pop .55s cubic-bezier(.2,1.4,.4,1) both, victory-glow 1.2s ease-in-out infinite;text-align:center;">
      <div style="font-size:76px;line-height:1;animation:victory-trophy 1s ease-in-out infinite;filter:drop-shadow(0 6px 14px rgba(234,179,8,.6));">🏆</div>
      <div style="font-family:'Jua',sans-serif;font-size:46px;line-height:1.1;color:#7c2d12;text-shadow:0 2px 0 #fde68a;">${title}</div>
      ${subtitle ? `<div style="font-family:'Jua',sans-serif;font-size:20px;color:#b45309;">${subtitle}</div>` : ''}
    </div>`;
  document.body.appendChild(overlay);
  window.setTimeout(() => {
    overlay.style.opacity = '0';
    overlay.style.transform = 'scale(.92)';
  }, 3200);
  window.setTimeout(() => overlay.remove(), 3750);
}

export interface KidProfile {
  nickname: string;
  avatarIcon: string;
  stampsCount: number;
  unlockedGames: string[];
}

export class KidsGamification {
  private profile: KidProfile;

  constructor() {
    this.profile = this.loadProfile();
  }

  private loadProfile(): KidProfile {
    try {
      const saved = localStorage.getItem(STAMP_STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch {
      // Fallback
    }

    const defaultAvatars = ['🐯 Tiger Horangi', '🐰 Moon Bunny', '🐻 Gentle Bear', '🦅 Magpie Kkachi'];
    const randomAvatar = defaultAvatars[Math.floor(Math.random() * defaultAvatars.length)];
    const randomAdjective = ['Brave', 'Bouncing', 'Cheerful', 'Speedy', 'Sparkling'];
    const chosenAdj = randomAdjective[Math.floor(Math.random() * randomAdjective.length)];

    return {
      nickname: `${chosenAdj} ${randomAvatar.split(' ')[1]}`,
      avatarIcon: randomAvatar.split(' ')[0],
      stampsCount: 3, // Starter bonus stamps
      unlockedGames: ['yutnori', 'tuho']
    };
  }

  getProfile(): KidProfile {
    return this.profile;
  }

  addStamp(gameId: string) {
    this.profile.stampsCount += 1;
    if (!this.profile.unlockedGames.includes(gameId)) {
      this.profile.unlockedGames.push(gameId);
    }
    this.saveProfile();

    soundFX.playSuccess();

    // Notify Android native bridge if available
    try {
      if (typeof window !== 'undefined' && (window as any).AndroidNative?.addStamp) {
        (window as any).AndroidNative.addStamp(gameId);
      }
    } catch (_e) {}

    // Korean traditional Obangsaek Confetti celebration (Red, Blue, Yellow, White, Black)
    confetti({
      particleCount: 65,
      spread: 75,
      origin: { y: 0.6 },
      colors: ['#e11d48', '#2563eb', '#eab308', '#ffffff', '#1e293b']
    });
  }

  private saveProfile() {
    try {
      localStorage.setItem(STAMP_STORAGE_KEY, JSON.stringify(this.profile));
    } catch {
      // localStorage disabled or full
    }
  }
}

export const kidsGamification = new KidsGamification();
