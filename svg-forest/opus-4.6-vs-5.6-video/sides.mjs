// Both halves of the film, frame by frame.   node sides.mjs <R|L> <shot> [every n-th film frame] [out dir]
// R: the 5.6 game, pressed exactly as it was in the recording. L: the Opus 4.6 games get the same presses on the same film frames.
import { play } from './play.mjs'; import { send } from './player.mjs'; import { F, N, SHOTS, winAt, NOTE0, LAND } from './film.mjs'; import fs from 'node:fs';
const [, , side, id, every = '1', out = 'f'] = process.argv, EV = +every, sh = SHOTS.find(s => s.id === id), K = JSON.parse(fs.readFileSync(`keys/${id}.json`)), Q = +(process.env.Q || 96), dir = `${out}/${side}`; fs.mkdirSync(dir, { recursive: true });
/* what the 4.6 player did before the film came in: where the picture is at its best */
const BEFORE = { open: [], green: [['KeyD', 40], 5, ['KeyW', 618]], train: [['KeyW', 634], 30], ring: [['KeyW', 792]] };
const t0 = Date.now(); let n = 0; const shot = async (G, f) => { if ((f - sh.a) % EV || f < +(process.env.FROM || 0)) return; fs.writeFileSync(`${dir}/${String(f).padStart(5, '0')}.jpg`, await G.jpg(Q)); n++; };
if (side === 'R') {
  const G = await play(process.env.PURE ? 'v5' : id === 'ring' ? 'end' : 'v5', { w: 640, h: 640 }); let i = 0; const go = async k => { while (G.k < k) { while (i < K.events.length && K.events[i][0] <= G.k) await send(G, K.events[i++]); const e = i < K.events.length ? K.events[i][0] : 1e9; await G.step(Math.max(1, Math.min(k, e) - G.k)); } while (i < K.events.length && K.events[i][0] <= G.k) await send(G, K.events[i++]); };
  await G.p.eval(`addEventListener('resize', () => { window.SIZE = innerWidth + ',' + innerHeight; })`);      // after the game's own listener: when this has run, the game knows its new size
  let size = '640,640'; const end = Math.min(sh.b, +(process.env.TO || 1e9));
  for (let f = sh.a; f < end; f++) { const [w, h] = winAt(f), s = w + ',' + h; if (s !== size) { size = s; await G.p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1.5, mobile: false, screenWidth: w, screenHeight: h }); await G.p.eval(`new Promise(r => { const q = () => window.SIZE === '${s}' ? r() : setTimeout(q, 3); q(); })`); } await go(K.s0 + f - sh.a); if (f >= NOTE0 && !process.env.PURE) await G.p.eval(`D.back(${(f - NOTE0) / 60}, ${(LAND - NOTE0) / 60})`); await shot(G, f); }
  console.log('R', id, n, 'frames', G.p.errors.length, 'errors', G.p.errors[0] || '', ((Date.now() - t0) / 1000).toFixed(0) + ' s'); await G.close();
} else {
  const G = await play(sh.left, { w: 640, h: 640 }), held = new Set(), ev = []; await G.step(100);
  for (const [k, kind, c, d] of K.events) if (kind === 'k') { if (k < K.s0) d ? held.add(c) : held.delete(c); else ev.push([k - K.s0 + sh.a, c, d]); }
  for (const b of BEFORE[id]) if (typeof b === 'number') await G.step(b); else { await G.key(b[0], true); await G.step(b[1]); if (!held.has(b[0]) || b !== BEFORE[id].at(-1)) await G.key(b[0], false); else held.delete(b[0]); }
  for (const c of held) await G.key(c, true); let i = 0; const end = Math.min(sh.b, F(14) + 40, +(process.env.TO || 1e9));
  for (let f = sh.a; f < end; f++) { while (i < ev.length && ev[i][0] <= f) await G.key(ev[i][1], !!ev[i++][2]); await shot(G, f); await G.step(1); }
  console.log('L', id, sh.left, n, 'frames', G.p.errors.length, 'errors', ((Date.now() - t0) / 1000).toFixed(0) + ' s'); await G.close();
}
