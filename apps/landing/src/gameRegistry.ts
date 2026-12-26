export interface GameEntry {
  id: string;
  name: string;
  tagline: string;
  url: string;
  playerCount: string;
  accentColor: string;
  accentGlow: string;
  available: boolean;
}

export const games: GameEntry[] = [
  {
    id: 'adtaboo',
    name: 'Adversarial Taboo',
    tagline: 'Make your friends guess words while the enemy sets traps',
    url: 'https://adtaboo.jerpi.org',
    playerCount: '4-10 players',
    accentColor: '#6366f1',
    accentGlow: 'rgba(99, 102, 241, 0.4)',
    available: true,
  },
  {
    id: 'odes-for-cave-men',
    name: 'Odes for Cave Men',
    tagline: 'Explain big ideas with only small words',
    url: 'https://odes.jerpi.org',
    playerCount: '4-12 players',
    accentColor: '#d97706',
    accentGlow: 'rgba(217, 119, 6, 0.4)',
    available: true,
  },
  {
    id: 'charades',
    name: 'Charades',
    tagline: 'Act it out without saying a word',
    url: 'https://charades.jerpi.org',
    playerCount: '4-20 players',
    accentColor: '#10b981',
    accentGlow: 'rgba(16, 185, 129, 0.4)',
    available: true,
  },
  {
    id: 'yip-yap',
    name: 'Yip Yap',
    tagline: 'Two secret teams. One betrayal away.',
    url: 'https://yipyap.jerpi.org',
    playerCount: '4-10 players',
    accentColor: '#a855f7',
    accentGlow: 'rgba(168, 85, 247, 0.4)',
    available: true,
  },
  {
    id: 'two-rooms-and-a-boom',
    name: 'Two Rooms and a Boom',
    tagline: 'Secret roles, two rooms, one ticking bomb.',
    url: 'https://boom.jerpi.org',
    playerCount: '6-30 players',
    accentColor: '#dc2626',
    accentGlow: 'rgba(220, 38, 38, 0.4)',
    available: true,
  },
  {
    id: 'decrypto',
    name: 'Decrypto',
    tagline: 'Crack the code before your opponents do',
    url: 'https://decrypto.jerpi.org',
    playerCount: '4-8 players',
    accentColor: '#ff0080',
    accentGlow: 'rgba(255, 0, 128, 0.4)',
    available: true,
  },
  {
    id: 'hivemind',
    name: 'Hivemind',
    tagline: 'Think alike and score big together',
    url: '#',
    playerCount: '3-8 players',
    accentColor: '#06b6d4',
    accentGlow: 'rgba(6, 182, 212, 0.4)',
    available: false,
  },
  {
    id: 'interference',
    name: 'Interference',
    tagline: 'One word clues. Matching clues cancel out.',
    url: 'https://arpitr.com/interference',
    playerCount: '3+ players',
    accentColor: '#0ea5e9',
    accentGlow: 'rgba(14, 165, 233, 0.4)',
    available: true,
  },
];
