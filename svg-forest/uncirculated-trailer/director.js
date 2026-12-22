
/* ---------- trailer director: a capture-only module that lives inside the game's closure ----------
   It only ever moves the game's own camera, clock, lamp and palette, and calls the game's own render(). */
const D = window.D = {};
const F0 = () => (V.W > V.H ? max(V.W * .6, V.H * .86) : max(V.W * .88, V.H * .4));
D.begin = () => { closeNote(); noteE.style.transition = 'none'; noteE.style.display = 'none'; vx = aim = 0; document.getElementById('hud').style.display = 'none'; playing = false; return true; };
/* one still or one frame: h is height over the ground, fk is the lens (1 = the game's own) */
D.view = ({ x = 0, z = 0, h = EYE, y, yaw = 0, pitch = .02, fk = 1, t, reach = 1, gatherNow = 1 } = {}) => {
  cam.x = x; cam.z = z; cam.yaw = yaw; cam.pitch = pitch; V.f = F0() * fk; if (t !== undefined) { clock = t; wind = clock * 1.6; } bobX = bobY = 0;
  reachK = reach; me.gy = groundAt(x, z); cam.y = y !== undefined ? y : me.gy + h; if (gatherNow) gather(true); if (lamp.x > 0) gatherFolk(); render(); drawMarks(0); return stat.uses + stat.solids + stat.folk;
};
/* the lamp's front, set outright: u 0..1 goes from day to all dark */
D.lamp = (u, sky = u) => { lamp.on = u > 0; lamp.x = lerp(L0, L1, u); for (let b = 0; b < NB; b++) lampAt[b] = clamp((lamp.x - b) / 4.2); lamp.sky = sky; paintBands(); paintSky(sky); document.body.classList.toggle('lamp', u > .5); if (u > 0) gatherFolk(); };
D.pal = n => { pal = dayPal(n); paintBands(); paintSky(lamp.sky); };
D.list = (z0, z1) => { const out = []; for (let i = floor((z0 - 58) / 176); i <= ceil((z1 - 58) / 176) + 1; i++) for (const o of gapOf(i)) if (o.kind !== 'counter' && o.z >= z0 && o.z <= z1) out.push([o.kind, +o.x.toFixed(1), +o.z.toFixed(1), +o.h.toFixed(2), +(o.x - threadX(o.z)).toFixed(1)]); return out; };
D.tx = threadX; D.slope = threadSlope; D.ground = groundAt; D.cz = counterZ; D.near = () => near; D.fieldOf = fieldOf; D.countyOf = countyOf; D.plotOf = plotOf;
D.train = (t, camx) => mod(t * 15 + 620 - camx, 1500) + camx - 750;
/* the people who wait behind Counter i after spending n */
D.cast = (n, i = 0, dir = 1, crowd = 0) => { story.cast = castOf(n, i, dir); if (crowd) story.cast.push(...crowdOf(i, dir)); gatherFolk(); const o = story.cast[0]; return [o.x, o.z, o.h]; };
D.find = (kind, z, x) => { let best = null, d = 1e9; for (const o of near) if (o.kind === kind) { const q = hypot(o.z - z, x === undefined ? 0 : o.x - x); if (q < d) { d = q; best = o; } } return best; };
window.clockNow = () => clock;
/* ---- the printer's plates: 'tint' has no lines, 'line' has no colour, 'both' is the picture ---- */
const PAPER = hex('#fbf6e6');
D.plate = kind => {
  const keep = pal; inkWas.forEach(w => { for (const k in w) delete w[k]; }); for (const k in skyWas) delete skyWas[k];
  if (kind === 'line') { const P = { ...pal, t: pal.t.map(() => PAPER), sk: pal.sk.map(() => PAPER) }; for (const k of ['p', 'w', 'a', 'b', 'c', 'r', 'k', 'hp', 'hz', 'top']) P[k] = PAPER; P.n = P.v2 = pal.ink; pal = P; }
  paintBands(); paintSky(0); pal = keep;
  if (kind === 'tint') { for (let b = 0; b < NB; b++) for (const k of ['ink', 'g', 'f2']) { bandInk[b].setProperty('--' + k, 'transparent'); delete inkWas[b][k]; } for (const k of ['sky', 'li', 'lh', 'm0i', 'm1i', 'ink']) { setVar('--' + k, 'transparent'); delete skyWas['--' + k]; } }
};
/* ---- the note, with the trailer's own words in the game's own lettering ---- */
D.hook = lines => { story.n = 0; story.ended = false; document.getElementById('print').style.display = 'none'; D.noteText = (text, o) => {
    const { W, H, I, inY, tx, P, hole, sm } = o, w = hole.x - hole.rx * 1.27 - tx - 6, n = lines.length, k = min(...lines.map(s => w / setText(s, 8).w)), h = min(k * 100, inY * .74 / n / 1.24), lead = h * 1.3, y0 = H / 2 - lead * (n - 1) / 2 + sm * .7;
    text('THE BANK OF TENDER', tx, y0 - h * .5 - sm * 2.3, sm * 1.25, P.red, { mid: 0, track: 26 }); lines.forEach((s, i) => text(s, tx, y0 + i * lead, h, P.ink, { mid: 0, shade: 7 })); };
  noteE.className = ''; noteE.style.display = ''; noteE.style.visibility = 'visible'; noteUp = true; vx = 1; drawNote(); };
D.noteScale = s => { noteE.style.transform = `scale(${s})`; };
D.setVx = v => { vx = v; };

/* the last face: the same note after a life of being spent, with the credits where the story was */
D.endCard = () => { D.tearX = .553; story.n = 11; story.ended = true; document.getElementById('print').style.display = 'none'; D.noteText = (text, o) => D.endText(text, o); noteE.className = ''; noteE.style.display = ''; noteE.style.visibility = 'visible'; noteUp = true; drawNote(); };
D.endText = (text, { W, H, I, inX, inY, tx, P, hole, sm, L }) => {
  const w = hole.x - hole.rx * 1.27 - tx - 8, T = 'UNCIRCULATED', h = w / setText(T, 8).w * 100, y0 = H * .345;
  text('THE BANK OF TENDER', tx, y0 - h * .5 - sm * 2.3, sm * 1.25, P.red, { mid: 0, track: 26 }); text(T, tx, y0, h, P.ink, { mid: 0, shade: 7 });
  const put = (s, y, size, more = {}) => { const e = el('text', { x: tx + 2, y, fill: more.fill || P.ink, 'font-size': size, 'font-family': more.font || "'Bodoni 72', Didot, serif", 'font-weight': more.w || 700, 'font-style': more.it ? 'italic' : 'normal', 'letter-spacing': more.ls || 0 }, L); e.textContent = s; return e; };
  put('A first-person game, engraved entirely in SVG.', y0 + h * .5 + 60, 31.4); put('Made by Claude Opus 5.6 (Max) from one prompt.', y0 + h * .5 + 103, 30.4, { it: 1, w: 500 });
  const by = y0 + h * .5 + 136; el('path', { d: `M${tx} ${by}h${w}v66h${-w}z`, fill: '#14655a', stroke: '#0d2a33' }, L); el('path', { d: `M${tx - 4} ${by - 4}h${w + 8}v74h${-w - 8}z`, stroke: '#0d2a33' }, L);
  const a = put('ealdent.github.io/the-grove/svg-forest', by + 43, 32.5, { fill: '#fff8e4', w: 700, ls: .2 }); a.setAttribute('text-anchor', 'middle'); a.setAttribute('x', tx + w / 2);
};
