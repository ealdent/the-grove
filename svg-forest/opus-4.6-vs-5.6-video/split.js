/* The split screen: two windows of the same size, one key between them, and words that start in one game's lettering and end in the other's.
   C.at(f, L, R, w, h) puts up film frame f with these two pictures; w and h are the size of the 5.6 window. */
const BAR = 180 / 168, F = b => Math.round(b * BAR * 60), $ = id => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
const clamp = u => Math.min(1, Math.max(0, u)), el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };

/* ---- the note's capitals ---- */
for (const [ch, g] of Object.entries(GLYPH)) { const s = el('g', { id: 'q' + ch.charCodeAt(0) }, $('defs')), ink = g.svg.match(/<path d="([^"]+)" fill="var\(--ti\)"/)[1]; s.innerHTML = `<path d="${ink}" transform="translate(28 -28)" fill="var(--tp)" stroke="var(--tp)" stroke-width="var(--tw)" stroke-linejoin="round"/>` + g.svg; }
const TRK = 9, widthOf = s => [...s].reduce((w, c) => w + (c === ' ' ? GSPACE : GLYPH[c].w) + TRK, -TRK);
const INKS = { day: ['#122a34', '#fbf5e4', '#122a34', 190], label: ['#122a34', '#fbf5e4', '#122a34', 70], green: ['#d9ff4a', '#0a0628', '#3f8f2a', 60], pink: ['#ff7cc0', '#0a0628', '#8f2f74', 110] };
const GLOW = { label: 'none', day: 'drop-shadow(0 0 9px rgba(251,245,228,.75))', green: 'drop-shadow(0 0 5px rgba(214,255,61,.65)) drop-shadow(0 0 16px rgba(150,255,60,.55))', pink: 'drop-shadow(0 0 7px rgba(255,98,176,.7)) drop-shadow(0 0 26px rgba(255,60,150,.6))' };
/* a word in the note's capitals; x is its left edge, y the middle of the letters */
function engraved(str, parent) {
  const g = el('g', {}, parent), letters = []; let u = 0; for (const ch of str) { if (ch !== ' ') letters.push([el('use', { href: '#q' + ch.charCodeAt(0) }, g), u + GLYPH[ch].w / 2]); u += (ch === ' ' ? GSPACE : GLYPH[ch].w) + TRK; } const W = u - TRK; let look = '';
  return { W, put(x, y, cap, ink, age) {
    if (age < 0) { g.style.display = 'none'; return; } g.style.display = '';
    if (look !== ink) { look = ink; const [a, b, c, w] = INKS[ink]; for (const [k, v] of [['--ti', a], ['--tp', b], ['--tg', c], ['--tw', w]]) g.style.setProperty(k, v); g.style.filter = GLOW[ink]; }
    let s = 1, o = 1; if (ink === 'day' || ink === 'label') { s = 1 + .55 * Math.exp(-age * 24); o = clamp(age / .045 + .35); } else { const n = Math.floor(age * 60 + 1e-6); o = n < 11 ? [1, .25, .9, .15, .15, 1, .35, 1, .7, 1, .85][n] : 1; s = 1 + .05 * Math.exp(-age * 14); }
    const k = cap / 100, mid = x + W * k / 2; g.style.opacity = o; for (const [e, c] of letters) e.setAttribute('transform', `translate(${(mid + (x + c * k - mid) * s).toFixed(2)} ${y}) scale(${(k * s * .1).toFixed(5)})`);
  }, hide() { g.style.display = 'none'; } };
}
/* a word in the old game's lettering; it is typed; capitals in Courier New are .571 of the size */
const CAP = .571, ADV = .6001;
function old(str, parent) { const d = document.createElement('div'); d.className = 'old'; parent.appendChild(d); return { put(x, y, cap, age, gap = 0) { if (age < 0) { d.style.display = 'none'; return; } d.style.display = ''; const fs = cap / CAP, n = Math.min(str.length, 1 + Math.floor(age * 60 / 2)); d.textContent = str.slice(0, n) + (n < str.length ? '\u2588' : ''); d.style.fontSize = fs + 'px'; d.style.letterSpacing = gap + 'px'; d.style.left = x + 'px'; d.style.top = (y - fs * .5) + 'px'; }, width: (cap, gap = 0) => str.length * (cap / CAP * ADV + gap) - gap, hide() { d.style.display = 'none'; } }; }

/* ---- the strip: who is playing ---- */
const NAMES = { v1: old('OPUS 4.6', $('sl')), d1: old('FEB 2026', $('sl')), d2: old('MAR 2026', $('sl')) };
const srS = el('svg', { width: 960, height: 120 }); $('sr').appendChild(srS);
const lines = el('path', { fill: 'none', 'stroke-width': 1.1, d: Array.from({ length: 15 }, (_, i) => { let d = ''; for (let x = -10; x <= 970; x += 6) d += (d ? 'L' : 'M') + x + ' ' + (4 + i * 8 + 5 * Math.sin(x / 38 + i * .55) + 2.4 * Math.sin(x / 13 - i * .8)).toFixed(1); return d; }).join('') }, srS);
const NEW = engraved('OPUS 5.6', srS), NEWM = engraved('MAX', srS), NEWD = engraved('DEC 2026', srS);
const CAPN = 58, CAPD = 24;

/* ---- the words: [left, right, first bar, last bar, cap, y, second word's bar] ---- */
const MID = 46, GAP = 7;                                                                      // how far the words stand from the line between the halves
const WORDS = [
  { l: 'SAME', r: 'PROMPT', a: -1, b: .93, cap: 112, y: 868, keep: 1 },
  { l: 'SAME', r: 'KEYS', a: 1, b: 2.45, cap: 112, y: 868, was: 1 },
  { l: 'TEN MONTHS', r: 'APART', a: 4, b: 5.72, cap: 76, y: 868, rb: 4.67, gap: 5 },
  { l: 'NOBODY', r: 'SOMEBODY', a: 6.67, b: 8.86, cap: 92, y: 556, rb: 7, ink: 'pink' },
  { l: 'SECOND TRY', r: 'FIRST TRY', a: 9.08, b: 10.36, cap: 76, y: 868, rb: 9.42, gap: 5 },
].map(w => ({ ...w, L: old(w.l, $('oldwords')), R: engraved(w.r, $('words')) }));
const ALL = engraved('EVERYBODY', $('words')), ALLT = [15, 16.72];

/* ---- the key: [bar it goes down, bar it comes up, letter, shift] ---- */
const KEYS = [[1, 7, 'W'], [9 - .01, 10, 'W'], [10, 10.62, 'L'], [10.62, 12, 'W'], [13 - .01, 21, 'W', 1]];

const L = $('L'), R = $('R'), NIGHT = [[6.18, 9], [10.4, 12], [14.35, 30]];
window.C = { async at(f, lsrc, rsrc, w, h) {
  const t = f / 60, b = f / 60 / BAR + 1e-6, x0 = 1920 - w * 1.5, y0 = 1080 - h * 1.5;
  await Promise.all([[L, lsrc], [R, rsrc]].map(async ([e, s]) => { if (!s) { e.style.display = 'none'; return; } e.style.display = ''; if (e.dataset.s !== s) { e.dataset.s = s; e.src = s; await e.decode(); } }));
  R.style.left = x0 + 'px'; R.style.top = y0 + 'px'; R.style.width = w * 1.5 + 'px'; R.style.height = h * 1.5 + 'px';
  $('cut').style.left = (x0 - 3) + 'px'; $('cut').style.display = x0 > 0 ? '' : 'none'; const S = $('strip'); S.style.display = y0 > 0 ? '' : 'none'; S.style.transform = `translateY(${y0 - 120}px)`;
  /* the strip */
  const night = NIGHT.find(n => b >= n[0] && b < n[1]), na = night ? t - night[0] * BAR : 9; $('sr').className = night ? 'night' : ''; lines.setAttribute('stroke', night ? 'rgba(143,155,255,.28)' : 'rgba(20,101,90,.34)');
  const second = b >= 9, wl = NAMES.v1.width(CAPN, 5), wd = NAMES.d1.width(CAPD, 2), xl = (890 - wl - 34 - wd) / 2; NAMES.v1.put(xl, 58, CAPN, 9, 5); NAMES.d1.put(xl + wl + 34, 58 + (CAPN - CAPD) / 2, CAPD, second ? -1 : 9, 2); NAMES.d2.put(xl + wl + 34, 58 + (CAPN - CAPD) / 2, CAPD, second ? (b - 9) * BAR : -1, 2);
  const wn = NEW.W * CAPN / 100, wm = NEWD.W * CAPD / 100, xn = 70 + (890 - wn - 30 - wm) / 2, ink = night ? 'green' : 'label'; NEW.put(xn, 59, CAPN, ink, night ? na : 9); NEWM.put(xn + wn + 30, 59 - (CAPN - CAPD) / 2, CAPD, ink, night ? na : 9); NEWD.put(xn + wn + 30, 59 + (CAPN - CAPD) / 2, CAPD, ink, night ? na : 9);
  /* the words */
  for (const w of WORDS) { const on = b >= w.a && b < w.b, ra = (w.rb || w.a) * BAR; if (!on) { w.L.hide(); w.R.hide(); continue; } const gap = w.gap ?? GAP; w.L.put(960 - 3 - MID - w.L.width(w.cap, gap), w.y, w.cap, w.was || w.a < 0 ? 9 : t - w.a * BAR, gap); w.R.put(960 + 3 + MID, w.y, w.cap, w.ink || 'day', w.a < 0 ? 9 : t - ra); }
  if (b >= ALLT[0] && b < ALLT[1]) ALL.put(960 - ALL.W * 1.12 / 2, 432, 112, 'pink', t - ALLT[0] * BAR); else ALL.hide();
  /* the key */
  const k = KEYS.find(q => b >= q[0] && b < q[1]), last = [...KEYS].reverse().find(q => b >= q[0]) || KEYS[0], down = !!k, age = k ? (b - k[0]) * BAR : 9, face = document.querySelector('#key .face'); $('key').className = down ? 'down' : ''; const ch = down ? k[2] : 'W', sh = down && k[3]; face.innerHTML = (sh ? '<small>\u21e7</small>' : '') + ch;
  const dip = down ? 1 : clamp(1 - (b - (last[1] || 0)) * BAR / .06) * (b >= last[1] ? 1 : 0); face.style.top = (-42 + 9 * dip) + 'px';
  const rg = $('ring'), u = age / .34; rg.style.display = down && u < 1 ? '' : 'none'; rg.style.transform = `scale(${1 + .75 * (1 - (1 - clamp(u)) ** 3)})`; rg.style.opacity = 1 - clamp(u);
  const p = $('pulse'), pu = age / .3; p.style.display = down && pu < 1 && !(k[0] % 1 > .5 && k[2] === 'W' && k[0] < 10) ? '' : 'none'; const far = 960 * (1 - (1 - clamp(pu)) ** 2); p.style.left = (960 - far) + 'px'; p.style.width = far * 2 + 'px'; p.style.opacity = 1 - clamp(pu) ** 2;
} };
