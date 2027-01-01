export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
export const wrapPi = a => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
export const DEG = Math.PI / 180;
export const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 1 : 0; // the system setting: no shaking, smearing or lightning
export function rng(seed) { let a = seed >>> 0; const f = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.range = (a, b) => a + (b - a) * f(); f.pick = l => l[Math.floor(f() * l.length)]; f.sign = () => f() < .5 ? -1 : 1; f.gauss = () => (f() + f() + f() + f() - 2) * .87; return f; }
// value noise, 2D, deterministic
function h2(x, y, s) { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; }
export function noise2(x, y, s = 0) { const xi = Math.floor(x), yi = Math.floor(y); let u = x - xi, v = y - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return lerp(lerp(h2(xi, yi, s), h2(xi + 1, yi, s), u), lerp(h2(xi, yi + 1, s), h2(xi + 1, yi + 1, s), u), v); }
export const fbm2 = (x, y, s = 0, o = 3) => { let a = .5, r = 0, n = 0; for (let i = 0; i < o; i++) { r += a * noise2(x, y, s + i * 17); n += a; a *= .5; x *= 2.03; y *= 2.03; } return r / n; };
export const fmtTime = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
export const money = n => '$' + Math.round(n).toLocaleString('en-US');
