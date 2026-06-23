// Theme tokens for the app shell — keep in sync with the web surface.
export const colors = {
  bg: '#0a0a12',
  bg2: '#0e0f1a',
  panel: 'rgba(22,24,38,0.72)',
  panelSolid: '#161826',
  card: 'rgba(255,255,255,0.04)',
  cardSolid: '#15151f',
  line: 'rgba(255,255,255,0.09)',
  ink: '#eef1f8',
  dim: '#9aa3b8',
  me: '#1b2a4a',
  // brand gradient stops
  g1: '#4285F4',
  g2: '#9b72cb',
  g3: '#d96570',
  g4: '#f9ab55',
  blue: '#5a8dee',
  ok: '#46c98b',
  warn: '#e0a32e',
  bad: '#ff6b6b',
  badSoft: '#ff8a80',
};

// Brand gradient (135deg, g1 -> g2 @55% -> g3) — used for FAB, active level, splash.
export const brandGradient = {
  colors: [colors.g1, colors.g2, colors.g3],
  locations: [0, 0.55, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

// Primary vs secondary engine badge dot.
export const engineDot = (level: string) =>
  level === 'high' || level === 'xhigh' ? colors.g2 : colors.blue;

export const isGemini = (level: string) => level === 'high' || level === 'xhigh';

export const radius = { sm: 8, md: 11, lg: 13, xl: 16, pill: 14 };
export const space = { xs: 4, sm: 8, md: 12, lg: 18, xl: 24 };

export const font = {
  family: undefined as undefined | string, // system default
  size: { xs: 11, sm: 12.5, md: 14, base: 15, lg: 17 },
};
