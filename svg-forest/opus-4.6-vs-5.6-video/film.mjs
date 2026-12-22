// the film's grid: a waltz at 168, a bar is 1.0714 s; 21 bars are exactly 22.5 s, 1,350 frames
export const BAR = 180 / 168, FPS = 60, F = b => Math.round(b * BAR * FPS), N = F(21);
/* what each half shows, and the bars it shows it for; the keys are the same on both sides */
export const SHOTS = [
  { id: 'open', left: 'v1', a: F(0), b: F(9) },
  { id: 'green', left: 'v2', a: F(9), b: F(12) },
  { id: 'train', left: 'v2', a: F(12), b: F(13) },
  { id: 'ring', left: 'v2', a: F(13), b: N },
];
/* the size of the 5.6 window, in CSS pixels: half the screen until bar 14, then it opens over everything */
export const GROW = 38;
export const winAt = f => { const u = Math.min(1, Math.max(0, (f - F(14)) / GROW)), e = 1 - (1 - u) ** 3; return [2 * Math.round((640 + 640 * e) / 2), 2 * Math.round((640 + 80 * e) / 2)]; };
export const LAND = F(18), NOTE0 = F(16.9);
