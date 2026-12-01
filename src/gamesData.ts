export interface FolkGameDef {
  id: string;
  title: string;
  subtitle: string;
  koreanName: string;
  icon: string;
  badgeColor: string;
  description: string;
  rulesHint: string[];
  locationInVillage: {
    x: number; // percentage in village map (0-100)
    y: number; // percentage in village map (0-100)
    buildingName: string;
    buildingType: 'house' | 'pavilion' | 'courtyard' | 'tree' | 'gate';
  };
}

export const KOREAN_FOLK_GAMES: FolkGameDef[] = [
  {
    id: 'yutnori',
    title: 'Yut Nori Adventure',
    subtitle: 'Toss the wooden sticks and race your tokens home!',
    koreanName: '윷놀이 (Yut Nori)',
    icon: '🎲',
    badgeColor: 'bg-rose-500',
    description: 'Do, Gae, Geol, Yut, Mo! The iconic Korean board game where you cast 4 carved wooden sticks to race your tokens around the board.',
    rulesHint: [
      'Your movement depends on how many flat vs curved sides face up!',
      'Roll a "Yut" (4 flat) or "Mo" (4 round) to earn an extra free turn!',
      'Land on an opponent’s token to capture it and toss again!'
    ],
    locationInVillage: {
      x: 50,
      y: 42,
      buildingName: 'Village Courtyard',
      buildingType: 'courtyard'
    }
  },
  {
    id: 'tuho',
    title: 'Sharpshooter Tuho',
    subtitle: 'Read the wind and throw arrows straight into the vase!',
    koreanName: '투호 (Tuho Pitch-Pot)',
    icon: '🎯',
    badgeColor: 'bg-emerald-500',
    description: 'A classic game played in royal palaces and village celebrations. Toss slender wooden arrows from a distance into a narrow wooden jar.',
    rulesHint: [
      'Adjust your launch angle and throwing power carefully!',
      'Aim directly for the center opening or the side ear-rings!',
      'Chain consecutive successful throws for huge combo stars!'
    ],
    locationInVillage: {
      x: 76,
      y: 35,
      buildingName: 'Pine Wind Pavilion',
      buildingType: 'pavilion'
    }
  },
  {
    id: 'memorymatch',
    title: 'Folk Memory Match',
    subtitle: 'Flip the cards and find the matching folk pairs!',
    koreanName: '짝 맞추기 (Memory Match)',
    icon: '🃏',
    badgeColor: 'bg-violet-500',
    description: 'A classic matching game with a Korean folk twist! Flip two cards at a time and remember where the tiger, bunny, kite and lantern friends are hiding.',
    rulesHint: [
      'Flip two cards — if they match, they stay open!',
      'Find every pair using as few flips as you can!',
      'Try the big 4×4 board when you feel brave!'
    ],
    locationInVillage: {
      x: 40,
      y: 30,
      buildingName: 'Tea House Steps',
      buildingType: 'house'
    }
  },
  {
    id: 'clawmachine',
    title: 'Crane Game',
    subtitle: 'Guide the claw and catch cute folk dolls!',
    koreanName: '인형뽑기 (Doll Claw)',
    icon: '🧸',
    badgeColor: 'bg-pink-500',
    description: 'A Korean arcade favourite! Slide the claw left and right, then drop it to scoop up plush dolls and send them down the prize chute. Catch every doll to fill your toy basket!',
    rulesHint: [
      'Use ◀ and ▶ to line the claw up over a doll.',
      'Press the big ⬇ DROP button to lower the claw.',
      'Catch every doll and drop it in the 🎁 chute to win!'
    ],
    locationInVillage: {
      x: 14,
      y: 62,
      buildingName: 'Toy Arcade',
      buildingType: 'house'
    }
  },
  {
    id: 'omok',
    title: 'Omok Duel',
    subtitle: 'Place stones and line up five in a row!',
    koreanName: '오목 (Omok)',
    icon: '⚫',
    badgeColor: 'bg-slate-700',
    description: 'A beloved Korean strategy game! Take turns placing black and white stones on the board. Be the first to line up five of your own stones in a row to claim victory over the Tiger.',
    rulesHint: [
      'Tap any empty spot to place your black stone.',
      'Line up five stones horizontally, vertically, or diagonally.',
      'Watch the Tiger and block its lines before it wins!'
    ],
    locationInVillage: {
      x: 28,
      y: 72,
      buildingName: 'Stone Garden',
      buildingType: 'courtyard'
    }
  },
  {
    id: 'whackamole',
    title: 'Whack-a-Mole',
    subtitle: 'Tap the cheeky moles before they duck away!',
    koreanName: '두더지 잡기 (Mole Pop)',
    icon: '🐹',
    badgeColor: 'bg-lime-600',
    description: 'Moles are popping up all over the garden! Tap each one before it hides again, catch the golden star moles for triple points, and beat your best score in 30 seconds.',
    rulesHint: [
      'Tap a mole as soon as it pops out of its hole.',
      'Golden star moles are worth 3 points each!',
      'Score 10 points or more to earn your stamp!'
    ],
    locationInVillage: {
      x: 62,
      y: 72,
      buildingName: 'Mole Field',
      buildingType: 'tree'
    }
  },
  {
    id: 'wiggleworm',
    title: 'Wiggle Worm Garden',
    subtitle: 'Slither, munch orbs and grow the longest worm!',
    koreanName: '지렁이 놀이 (Wiggle Worm)',
    icon: '🐍',
    badgeColor: 'bg-green-500',
    description: 'A Slither-style garden adventure! Steer your wiggly worm with the mouse, gobble glowing orbs, and dodge the other worms\' wiggly bodies!',
    rulesHint: [
      'Your worm follows your mouse — steer gently!',
      'Gobble glowing orbs to grow longer and longer!',
      'Don\'t bump into other worms — you\'ll lose length!'
    ],
    locationInVillage: {
      x: 88,
      y: 60,
      buildingName: 'Bamboo Grove',
      buildingType: 'tree'
    }
  }
];
