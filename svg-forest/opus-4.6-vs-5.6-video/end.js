/* ---------- the comparison film's own part of the capture copy: letters for the split screen, and what the note says at the end ---------- */
D.ev = code => eval(code);
/* one of the note's capitals as a symbol: its hatched shadow, an edge, and the ink */
D.symbol = ch => { const g = GL[ch], L = g.loops.map(l => l.map(p => [p[0] - g.w / 2, p[1] - 50])), s = el('g', {}, defs), h = new Pen(10), d = loopsPath(L); hatchRegion(h, swept(L, 8, -8), { s: 4.2, width: () => .56 }); el('path', { d: h.d, fill: 'var(--tg)' }, s); el('path', { d, fill: 'none', stroke: 'var(--tp)', 'stroke-width': 34, 'stroke-linejoin': 'round' }, s); el('path', { d, fill: 'var(--ti)' }, s); const out = { w: g.w, svg: [...s.children].map(k => k.outerHTML.replace(' xmlns="http://www.w3.org/2000/svg"', '')).join('') }; s.remove(); return out; };
/* the note comes back round the crowd, and lands: s is the time since it set out, T how long it takes. Meanwhile one movement carries the view to the person in the cap: the turn, the look down, and the middle of the picture going over to the oval.
   The game draws before this runs, so the camera is set for the next frame; and the game's own easing of vx towards the oval is taken out, so that vx is what is asked for. */
D.back = (s, T) => { if (s < 0) return; if (!D.isBack) { D.isBack = true; D.endCard(); D.yaw0 = cam.yaw; } const q = clamp(s / T), hit = s - T; D.noteScale(hit < 0 ? exp(log2(5.6) * Math.LN2 * (1 - q ** 1.7)) : 1 + .012 * exp(-hit * 13) * cos(hit * 40)); if (q > .8) document.body.classList.remove('play');
  const u = clamp((s + 1 / 60) / T), e = u * u * (3 - 2 * u), k = 1 - exp(-5 / 60); cam.yaw = D.yaw0 + .318 * e; cam.pitch = .02 - .165 * e; vx = (e - k) / (1 - k); };
D.endText = (text, { W, H, inY, tx, P, hole, sm, L }) => {
  const w = hole.x - hole.rx * 1.27 - tx - 8, T = 'PLAY BOTH', h = w / setText(T, 8).w * 100, y0 = H * .345, serif = "'Bodoni 72', Didot, serif";
  const k = w / setText('ONE PROMPT, TEN MONTHS APART', 26).w * 100; text('ONE PROMPT, TEN MONTHS APART', tx, y0 - h * .5 - k * 1.7, k, P.red, { mid: 0, track: 26 }); text(T, tx, y0, h, P.ink, { mid: 0, shade: 7 });
  const put = (s, y, size, more = {}) => { const e = el('text', { x: tx + 1, y, fill: more.fill || P.ink, 'font-size': size, 'font-family': serif, 'font-weight': more.w || 700 }, L); for (const [str, wt] of s) { const t = el('tspan', { 'font-weight': wt }, e); t.textContent = str; } return e; };
  const y1 = y0 + h * .5 + 66; put([['Opus 4.6: ', 700], ['Luminous Depths, February', 500]], y1, 34); put([['Opus 5.6 (Max): ', 700], ['Uncirculated, December', 500]], y1 + 45, 34);
  const by = y1 + 78; el('path', { d: `M${tx} ${by}h${w}v68h${-w}z`, fill: '#14655a', stroke: '#0d2a33' }, L); el('path', { d: `M${tx - 4} ${by - 4}h${w + 8}v76h${-w - 8}z`, stroke: '#0d2a33' }, L);
  const a = put([['ealdent.github.io/the-grove/svg-forest', 700]], by + 45, 32.5, { fill: '#fff8e4' }); a.setAttribute('text-anchor', 'middle'); a.setAttribute('x', tx + w / 2);
};
