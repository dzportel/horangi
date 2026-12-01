import confetti from 'canvas-confetti';
import { soundFX } from './audio';

// Kid-Safe Local Storage Keys
const STAMP_STORAGE_KEY = 'k_folks_kids_stamps';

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
