/* ---------- the film: thirty seconds, every frame a function of the time ----------
   28 bars of a waltz at 168: a bar is 1.0714 s, a beat .3571 s. Every cut is on a bar or a beat. */
const BARV = 180 / 168, BTV = BARV / 3, tb = (b, z = 0) => b * BARV + z * BTV, FILM = 28 * BARV, C0 = 40 * BARV;
const e3 = u => 1 - (1 - clamp(u)) ** 3, e2 = u => clamp(u) ** 2, eio = u => smooth(0, 1, u), mixv = (a, b, u) => a + (b - a) * u;
BAR = BARV;                                                                          // the dancers keep the score's time

/* ---- light, inks, plates: set only when they change ---- */
let kLamp = '', kPal = -1, kPlate = null;
function lit(lampU = 0, palN = 0, { sky = lampU, plate = null } = {}) {
  const k = lampU.toFixed(4) + '/' + sky.toFixed(4); if (k !== kLamp) { kLamp = k; D.lamp(lampU, sky); }
  if (kPal !== palN || (kPlate && kPlate !== plate)) { kPal = palN; kPlate = null; D.pal(palN); } if (plate && plate !== kPlate) { kPlate = plate; D.plate(plate); }
}

/* ---- titles: the note's own capitals, printed on the sky by day, burning in it under the lamp ---- */
const titleG = el('g', { id: 'titles' }); skyG.insertBefore(titleG, markG); const tDone = new Set(), titles = new Map(); let fno = 0;
const tSym = ch => { const id = 'q' + ch.charCodeAt(0); if (tDone.has(ch)) return id; tDone.add(ch); const g = GL[ch], L = g.loops.map(l => l.map(p => [p[0] - g.w / 2, p[1] - 50])), s = el('g', { id }, defs), h = new Pen(10), d = loopsPath(L); hatchRegion(h, swept(L, 8, -8), { s: 4.2, width: () => .56 }); el('path', { d: h.d, fill: 'var(--tg)' }, s); el('path', { d, fill: 'none', stroke: 'var(--tp)', 'stroke-width': 34, 'stroke-linejoin': 'round' }, s); el('path', { d, fill: 'var(--ti)' }, s); return id; };
const TRK = 9, INKS = { day: ['#122a34', '#fbf5e4', '#122a34'], night: ['#d9ff4a', '#0a0628', '#3f8f2a'] };
/* lines: words come in at the times in `on` (one for every word, or the last one holds). x, y: where the first line stands on the screen; al: 0 left, .5 middle. It is tied to the sky at yaw0, pitch0. */
function title(id, lines, { x = V.W / 2, y = 120, cap = 78, lead = 1.3, al = .5, on = [0], off = 1e9, t = 0, night = 0, yaw0, pitch0, arc = .26, front = 0 }) {
  let T = titles.get(id); if (!T) { T = { g: el('g', null, titleG), words: [], w: lines.map(s => setText(s, TRK).w) }; lines.forEach((s, li) => { let px = 0, word = null; for (const ch of s) { const g = GL[ch] || GL[' ']; if (ch === ' ') word = null; else { if (!word) { word = { li, g: el('g', null, T.g), L: [], x0: px }; T.words.push(word); } word.L.push({ e: el('use', { href: '#' + tSym(ch) }, word.g), x: px + g.w / 2 }); word.x1 = px + g.w; } px += g.w + TRK; } }); titles.set(id, T); }
  T.f = fno; const [a, b, c] = INKS[night ? 'night' : 'day'], st = T.g.style; if (T.night !== night) { T.night = night; st.setProperty('--ti', a); st.setProperty('--tp', b); st.setProperty('--tg', c); st.filter = night ? 'drop-shadow(0 0 6px rgba(214,255,61,.6)) drop-shadow(0 0 24px rgba(150,255,60,.5))' : 'none'; }
  const par = front ? over : titleG; if (T.g.parentNode !== par) par.appendChild(T.g);
  const f = V.f, k0 = cap / 100, sx = yaw0 === undefined ? 0 : -f * tan(angDiff(cam.yaw, yaw0)), sy = pitch0 === undefined ? 0 : f * (tan(cam.pitch) - tan(pitch0)); wordG.style.display = 'none';
  T.words.forEach((w, i) => {
    const t0 = on[min(i, on.length - 1)], age = t - t0, gone = clamp((t - off) / .1); if (age < 0 || gone >= 1) { w.g.style.display = 'none'; return; } w.g.style.display = '';
    let s = 1, o = 1; if (night) { const n = floor(age * 60); o = n < 11 ? [1, .25, .9, .15, .15, 1, .35, 1, .7, 1, .85][n] : 1; s = 1 + .05 * exp(-age * 14); } else { s = 1 + .55 * exp(-age * 24); o = clamp(age / .045 + .35); }
    o *= 1 - gone; w.g.style.opacity = o < 1 ? o.toFixed(3) : ''; const X = u => x + sx + (u - al * T.w[w.li]) * k0, mates = T.words.filter((q, j) => q.li === w.li && on[min(j, on.length - 1)] === t0), mid = X((mates[0].x0 + mates[mates.length - 1].x1) / 2), yl = y + sy + w.li * cap * lead;
    for (const l of w.L) { const px = mid + (X(l.x) - mid) * s, dx = px - V.W / 2, r = sqrt(f * f + dx * dx); put(l.e, px, yl - arc * (r - f), atan2(-arc * dx, r) * 180 / PI, k0 * s * .1); }
  });
}

/* ---- marks: put where the picture needs them ---- */
let kMark = '';
const MARK_OFF = { orange: -.2, sums: .74, coffee: -.74, child: .98, water: -.5, thumb: .27, pins: 0 };
/* list: [kind, azimuth, T, size?, age]; age in seconds since it was made */
function setMarks(list) {
  const key = list.map(m => m[0]).join(); if (key !== kMark) { kMark = key; for (const m of marks) m.g.remove(); marks.length = 0; for (const m of list) { const made = MARKS[m[0]](0); for (const q of made) { q.kind = m[0]; q.s0 = q.size; q.a0 = q.az; q.u = 1; for (const c of q.g.children) for (const k of ['fill-opacity', 'stroke-opacity']) if (c.hasAttribute(k)) c.setAttribute(k, min(1, +c.getAttribute(k) * 1.55).toFixed(2)); } } }
  let i = 0; for (const [kind, az, T, size, age] of list) { const mine = []; while (i < marks.length && marks[i].kind === kind) mine.push(marks[i++]); const pop = 1 + .45 * exp(-age * 20), op = clamp(age / .05); for (const q of mine) { q.g.style.opacity = op; if (q.make && kind !== 'tear') { q.az = az; if (T !== null) q.T = T; q.size = (size || q.s0) * pop; } else if (kind === 'tear') { if (q.v !== undefined) q.v = az; else { q.az = az; q.size = (size || q.s0) * pop; } } else if (q.v !== undefined) q.v = az + q.v0; } }
}
const drawIn = (kind, u) => { for (const m of marks) if (m.kind === kind) { const P = [...m.g.children], n = P.length; P.forEach((p, i) => { const q = clamp(u * n * .72 - i * .72 + .0); p.setAttribute('pathLength', 1); p.style.strokeDasharray = '1 1'; p.style.strokeDashoffset = (1 - q).toFixed(3); p.style.visibility = q > 0 ? 'visible' : 'hidden'; }); } };

/* ---- places and people ---- */
const go = (o, t) => D.view({ t: C0 + t, ...o });
const around = (x, z, r, a, h = 1.78, more = {}) => ({ x: x - sin(a) * r, z: z - cos(a) * r, h, yaw: a, ...more });
const castC = {}; const cast = (n, i) => { const k = n + ':' + i; story.cast = castC[k] = castC[k] || castOf(n, i, 1); return story.cast; };
const waver = showOne((q, t, s) => { const p = POSE.stand(q, t, s, 5); p.hip[1] += .03 * abs(sin(t * 5 + q.ph)); return p; });
/* take people from their own Counter to somewhere else, with what they are holding */
function move(L, from, to) { const r = to.h - from.h, c = cos(r), s = sin(r), T = q => { const dx = q.x - from.x, dz = q.z - from.z; q.x = to.x + dx * c + dz * s; q.z = to.z + dz * c - dx * s; q.y = groundAt(q.x, q.z); q.h += r; }; for (const o of L) { if (o.move) { const m = o.move; o.move = (q, t) => { m(q, t); T(q); }; } else T(o); o.reach = 260; } return L; }
const stage0 = (n, i) => { const cz = counterZ(i), side = n % 2 ? 1 : -1, z = cz + 12.5, x = threadX(z) + side * 3.3; return { x, z, h: atan2(threadX(cz) - x, cz - z) }; };
const bring = (n, x, z, h = PI) => move(castOf(n, 0, 1), stage0(n, 0), { x, z, h });
let curtainL = null, crowdL = null;
/* everybody, in front of the note, looking out of it */
function curtain() {
  if (curtainL) return curtainL; const L = [], r = stream(77), CX = .15, CZ = 6.4;
  L.push(...bring(11, CX, CZ)); L.push(...bring(4, 1.75, 7.1, PI + .12)); L.push(...bring(10, -1.7, 7.0, PI - .12)); L.push(...bring(6, -3.1, 9.6)); L.push(...bring(5, 4.6, 10.2, PI + .1)); L.push(...bring(3, -5.4, 8.2, PI - .2)); L.push(...bring(2, 3.2, 14.2)); L.push(...bring(1, -1.2, 11.4));
  story.table = null; const used = [[CX, CZ, 1], [1.75, 7.1, 1.3], [-1.7, 7, 1.1], [-3.1, 9.6, 1.1], [4.6, 10.2, 2.2], [-5.4, 8.2, 1.6], [3.2, 14.2, 1.8], [-1.2, 11.4, .8]];
  for (let k = 0, n = 0; k < 900 && n < 46; k++) { const z = 3.2 + 24 * r() ** 1.3, w = 1.6 + (z + 6) * .62, x = (r() * 2 - 1) * w; if (z < 8.5 && abs(x) < 2.6) continue; if (used.some(u => hypot(u[0] - x, u[1] - z) < u[2] + .45)) continue; used.push([x, z, .5]); n++; L.push(folk(floor(r() * 1e9), x, z, atan2(-x, -7 - z), waver, { reach: 260 }, { kind: r() < .28 ? 'c' : r() < .5 ? 'w' : 'm' })); }
  return curtainL = L;
}
/* the first people the lamp shows, on the far side of the first Counter */
function first() {
  if (crowdL) return crowdL; const L = [...castOf(1, 0, 1)], r = stream(19), at2 = (z, off) => [threadX(z) + off, z];
  for (const [z, off, kind] of [[67.5, -2.3, 'm'], [69.5, -3.4, 'w'], [71, 1.9, 'c'], [74, -2.2, 'c'], [75.5, 3.4, 'm'], [78.5, -3.2, 'w'], [82, 2.6, 'w'], [84.5, -2.4, 'm'], [89, 3, 'c'], [90, 2.1, 'c'], [94, -2.8, 'm'], [101, 2.7, 'w'], [109, -2.6, 'm']]) { const [x, zz] = at2(z, off); L.push(folk(floor(r() * 1e9), x, zz, atan2(threadX(60) - x, 60 - zz), waver, { reach: 260 }, { kind })); }
  const stand = (z, off) => { const x = threadX(z) + off; L.push(folk(floor(r() * 1e9), x, z, atan2(threadX(60) - x, 60 - z), waver, { reach: 300 }, { kind: r() < .26 ? 'c' : r() < .55 ? 'w' : 'm' })); };
  for (const side of [-1, 1]) for (let z = 79 + side * .8, k = 0; z < 262; z += 2.5 + r() * 1.7 + (z - 79) * .012, k++) { stand(z, side * (2.3 + r() * 1.5)); if (k % 2) stand(z + 1.1, side * (4.3 + r() * 1.3)); if (z < 190 && r() < .45) stand(z + .6, side * (9.5 + r() * 9)); }
  for (let i = 0; i < 3; i++) L.push(mover(folk(floor(r() * 1e9), 0, 0, 0, showOne(POSE.run), { reach: 260 }, { kind: 'c' }), (q, t) => { const a = t * .5 + i * .42, R = 7; q.x = 22 + cos(a) * R; q.z = 82 + sin(a) * R; q.y = groundAt(q.x, q.z); q.h = atan2(-sin(a), cos(a)); }));
  return crowdL = L;
}

/* a second ring of dancers, inside the first */
let moreL = null; const more = () => moreL = moreL || dancersOf({ x: 92, z: 150 }, stream(11)).map(o => { if (o.move) { const m = o.move; o.move = (q, t) => { m(q, t); q.x = 92 + (q.x - 92) * .6; q.z = 150 + (q.z - 150) * .6; q.y = groundAt(q.x, q.z); }; } o.reach = 260; return o; });

/* ---- the shots ---- */
const SH = [], shot = (name, a, b, f) => SH.push({ name, a: tb(a), b: tb(b), f });
/* 0-3: the note, and in through it, along the thread */
const T1 = 1.42, T2 = tb(2) + .02, ZT = (() => { const L = [-6.2], n = 480; for (let i = 0; i < 6 * n; i++) { const t = i / n, v = t < T2 ? mixv(.55, 19, smooth(T1 - .15, T2 + .05, t) ** 1.5) : mixv(19, 12.5, smooth(T2, tb(4), t)); L.push(L[i] + v / n); } return t => L[clamp(round(t * n), 0, L.length - 1)]; })();
const HOOK = ['A BANKNOTE', 'YOU CAN', 'WALK INTO'];
shot('in', 0, 4, (s, u, t) => {
  lit(0, 0); const z = ZT(t), x = threadX(max(0, z)) * smooth(-4, 16, z), yawT = atan2(threadX(z + 15) - x, 15), g = smooth(T1, T2 + .5, t), q = clamp((t - T1) / (T2 - T1)), k = 1 + .03 * (min(t, T1) / T1) ** 2; vx = 1 - smooth(T1 + .1, T2 + .45, t);
  if (t < T2 + .03) { noteUse('hook'); D.noteScale(k * exp(log2(5.6 / k) * Math.LN2 * q ** 2.1)); }
  go({ x, z, h: mixv(1.78, 1.62, g), yaw: mixv(.02 + .012 * sin(t * .9), yawT, g), pitch: mixv(.02, .055, g) }, t);
});
/* 4-5: what it is made of */
shot('mill', 4, 6, (s, u, t) => {
  const b = floor(s / BTV), m = clamp((s - BARV) / BARV), p = b === 0 ? 'tint' : b === 1 ? 'line' : null, y0 = .0, p0 = .185; lit(0, 0, { plate: p });
  const a = mixv(0, .10, e3(m) * .7 + m * .3), k = mixv(0, 5.2, e3(m) * .6 + m * .4); go({ x: -84 + sin(y0) * k, z: 144 + cos(y0) * k * .9, h: 1.4 + .5 * m, yaw: y0 + a * .35, pitch: p0 + .02 * m }, t);
  if (b < 3) title('no', ['NO CANVAS', 'NO WEBGL', 'NO IMAGES'], { x: 84, y: 118, cap: 72, al: 0, lead: 1.36, on: [4, 4, 4 + 1 / 3, 4 + 1 / 3, 4 + 2 / 3].map(b => tb(b)), t });
  else title('svg', ['EVERY LINE', 'IS SVG'], { x: 84, y: 124, cap: 84, al: 0, lead: 1.34, on: [tb(5), tb(5), tb(5, 1), tb(5, 1)], t });
});
/* 6-8 by day, and 12-14 again under the lamp: the same three pictures */
const SWING = [12.5, 29, 1.15], CAFE = [25.8, 1736.6, 4.21];
let bikeO = null, bikeT0 = 0; const bikeAt = z => { bikeO = gapOf(4).find(o => o.kind === 'bike'); cam.z = 0; for (let t = 60; t < 160; t += .005) { bikeO.path(bikeO, t); if (abs(bikeO.z - z) < .03 && cos(bikeO.h) > .5) return t; } return 60; };
const things = [
  (s, u) => go({ ...around(SWING[0], SWING[1], mixv(7.4, 6.6, u), SWING[2] + 5.4, 1.3, { pitch: .12 }), t: 23.1 + s * 1.25 }, 0),
  (s, u) => { bikeT0 = bikeT0 || bikeAt(698.4); cam.z = 0; const c = bikeT0 + s; bikeO.path(bikeO, c); const r = mixv(4.0, 3.5, u); go({ x: bikeO.x + r, z: bikeO.z + mixv(.75, .05, u), h: 1.1, yaw: -PI / 2 - mixv(.15, .03, u), pitch: .15, t: c }, 0); },
  (s, u) => go({ ...around(CAFE[0], CAFE[1], mixv(4.7, 4.1, u), CAFE[2] + mixv(.62, .5, u), 1.2, { pitch: .13 }), t: 22.2 + s }, 0),
];
things.forEach((f, i) => {
  shot('day' + i, 6 + i, 7 + i, (s, u, t) => { lit(0, 0); f(s, u); title('none', ['THE BANK SAID', 'NO PERSONS'], { y: 88, cap: 80, on: [tb(6), tb(6), tb(6, 1), tb(7), tb(7)], t }); });
  shot('lit' + i, 12 + i, 13 + i, (s, u, t) => { lit(1, 1); f(s, u); title('ink', ['IN INVISIBLE INK'], { y: 96, cap: 84, on: [tb(12), tb(12, 1), tb(12, 2)], t, night: 1 }); });
});
/* 9: at the Counter */
const c0 = () => near.find(o => o.kind === 'counter' && o.i === 0);
shot('run', 9, 10, (s, u, t) => { lit(0, 0); const z = 35.5 + 22.9 * (.42 * u + .58 * u * u), x = threadX(z), o = gapOf(0)[0], f = s / BTV * 1.5 * PI; o.web = 1 - smooth(15, 4.5, 58 - z); go({ x, z, h: 1.72 - .05 * abs(cos(f)), yaw: atan2(threadX(z + 10) - x, 10), pitch: .035, fk: mixv(1, .8, u * u) }, t); o.web = 1; });
/* 10-11: the lamp */
shot('lamp', 10, 12, (s, u, t) => {
  const L = clamp(.12 + s / .6), shake = exp(-s * 7) * .012; lit(L, 0, { sky: smooth(.5, .98, L) }); story.cast = first(); const o = gapOf(0)[0]; o.web = 0;
  const z = 58.6 + 7.2 * (1 - exp(-s * 1.5)), k = smooth(.5, 2.35, s) ** 1.3; go({ x: threadX(z) * 1 - .2 * k, z, h: 1.72 + 7.6 * k, yaw: atan2(threadX(z + 14) - threadX(z), 14) + shake * sin(s * 71), pitch: mixv(.045, -.075, k) + shake * cos(s * 83), fk: mixv(.8, 1, e3(s / .3)) }, t); o.web = 1;
  title('hid', ['SO THE ENGRAVER', 'HID THEM'], { y: 88, cap: 78, on: [tb(10, 2), tb(10, 2), tb(10, 2), tb(11, 1)], t, night: 1 });
});
/* 15-16: a hamlet dances */
shot('dance', 15, 17, (s, u, t) => { lit(1, 1); story.cast = more(); const k = eio(clamp((u - .1) / .95)); go(around(92, 150, mixv(12.2, 18.6, k), mixv(.76, 1.06, k), mixv(1.5, 5.6, k), { pitch: mixv(.06, -.13, k), fk: mixv(1.02, 1.12, k) }), t + BTV); wordG.style.display = 'none'; });
/* 17: the night train */
let trainT0 = 0; const trainAt = (X, ahead) => { for (let q = 0; q < 100; q += .02) if (abs(D.train(60 + q, X) - (X + ahead)) < .32) return 60 + q; return 60; };
shot('train', 17, 18, (s, u, t) => { lit(1, 1); trainT0 = trainT0 || trainAt(-4, 24); go({ x: mixv(-5, -2.5, u), z: mixv(215, 216.5, u), h: mixv(12.4, 13, u), yaw: mixv(.64, .74, u), pitch: .025, fk: 1.2, t: trainT0 + s * 1.1 }, 0); });
/* 18-22: every spending leaves a mark */
const SPENT = [[4, 4], [8, 2], [9, 3], [10, 4]], SKY = { x: 5.4, z: 16.5, h: 1.78, yaw: .02, pitch: .26 };
const MK = [['orange', -.40, .335, .15], ['coffee', .43, .31, .17], ['tear', -.055, null, .13], ['child', -.265, .222, .245]], MT = [tb(18, 2), tb(19, 2), tb(20, 2), tb(21, 2)];
function portrait(n, i, t) { go({ x: threadX(counterZ(i)), z: counterZ(i) }, t); cast(n, i); if (n !== 8) return stage0(n, i); const c = castTable(i); c.y = groundAt(c.x, c.z); return c; }
const PV = { 4: { r: 3.7, h: 1.0, p: .1, a: PI + .25, dx: .2 }, 8: { r: 4.3, h: 1.1, p: .09, a: .35, dx: .3 }, 9: { r: 4.0, h: 1.0, p: .1, a: PI + .1, dx: 0 }, 10: { r: 3.7, h: .95, p: .1, a: PI + .25, dx: 0 } };
shot('marks', 18, 23, (s, u, t) => {
  const b = min(4, floor(s / BARV + 1e-6)), z = (s - b * BARV) / BTV, n = MT.filter(m => t >= m - 1e-6).length, words = night => title('mark', ['EVERY SPENDING', 'LEAVES A MARK'], { y: 88, cap: 80, on: [tb(18), tb(18, 1), tb(18, 2)], t, night });
  if (b < 4 && z < 2) { lit(1, 1); setMarks([]); const [k, i] = SPENT[b], c = portrait(k, i, t), P = PV[k], a = c.h + P.a, r = P.r - .42 * z / 2; if (k === 8) story.table = c; go({ x: c.x - sin(a) * r + cos(a) * P.dx, z: c.z - cos(a) * r - sin(a) * P.dx, h: P.h, yaw: a, pitch: P.p, fk: 1.15 }, t); story.table = null; words(1); return; }
  lit(0, [2, 4.4, 7.2, 10.6][n - 1]); setMarks(MK.slice(0, n).map((m, j) => [...m, t - MT[j]])); if (n === 4) drawIn('child', clamp((t - MT[3]) / 1.05)); const d = t - MT[n - 1];
  go({ ...SKY, z: SKY.z + .6 * d }, t); words(0);
});
const tables = {}; function castTable(i) { if (!tables[i]) { castOf(8, i, 1); tables[i] = story.table; } return tables[i]; }
/* 23-27: everybody, and back out through the note */
const TL = tb(25), TN = tb(24, .4);
shot('out', 23, 28, (s, u, t) => {
  const off = clamp((t - tb(27) - .04) / .5); lit(1 - off, 11, { sky: 1 - smooth(.0, .45, off) }); setMarks([]); story.cast = off < 1 ? curtain() : [];
  const w = clamp(s / (TL - tb(23))), k = w * w * (3 - 2 * w) * .55 + w * .45, z = mixv(3.15, -6.2, k), q = clamp((t - TN) / (TL - TN)); vx = smooth(TN - .1, TL, t);
  if (t >= TN) { noteUse('end'); const hit = t - TL; D.noteScale(hit < 0 ? exp(log2(5.6) * Math.LN2 * (1 - q ** 1.7)) : 1 + .012 * exp(-hit * 13) * cos(hit * 40)); }
  go({ x: 0, z, h: mixv(1.5, 1.78, k), yaw: mixv(-.01, .02, k), pitch: mixv(.11, .02, k), t: C0 + t }, t); wordG.style.display = 'none'; title('spend', ['SPEND IT'], { y: 150, cap: 118, on: [tb(23), tb(23, 1)], off: tb(24, .1), t, night: 1 });
});

/* ---- the note's two faces ---- */
let kNote = '';
function noteUse(k) { noteE.style.visibility = 'visible'; noteE.style.display = ''; if (kNote === k) return; kNote = k; const keep = vx; if (k === 'hook') D.hook(HOOK); else D.endCard(); vx = keep; }
D.at = t => {
  fno++; t = clamp(t, 0, FILM - 1e-4); const S = SH.find(q => t >= q.a - 1e-7 && t < q.b - 1e-7) || SH[SH.length - 1]; vx = 0; story.cast = []; story.table = null; wordG.style.display = ''; noteE.style.visibility = 'hidden'; S.f(t - S.a, (t - S.a) / (S.b - S.a), t); if (S.name !== 'marks') setMarks([]);
  for (const T of titles.values()) T.g.style.display = T.f === fno ? '' : 'none'; return S.name;
};
D.film = { FILM, BARV, SH };
D.ev = code => eval(code);                                                           // for trying things out from the harness
