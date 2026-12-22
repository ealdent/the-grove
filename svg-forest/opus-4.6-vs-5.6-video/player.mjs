// Somebody at the keyboard. A route looks at the 5.6 game (through ?test, the published file's own window on its state) and decides; what comes out is only key presses and mouse moves, each on its frame.
import { play } from './play.mjs'; import fs from 'node:fs';
const ang = a => Math.atan2(Math.sin(a), Math.cos(a));
const MB = { type: 'mouse', button: 'left', clickCount: 1 };
export async function send(G, e) { const [, kind, a, b, c] = e; if (kind === 'k') await G.key(a, !!b); else await G.p.send('Input.dispatchMouseEvent', { type: a, x: b, y: c, button: a === 'mouseMoved' ? 'none' : 'left', buttons: a === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse' }); }
export async function player(opt = {}) {
  const G = await play('v5', { q: '?test', dpr: 1, h: 640, ...opt }), ev = [], down = new Set(), stills = [], P = { G, ev, stills, every: 0, dir: null, tag: '' };
  const put = async e => { ev.push([G.k, ...e]); await send(G, [G.k, ...e]); };
  P.state = async () => { const [x, z, yaw, pitch, n, lamp, clock, f] = await G.p.eval(`[UC.cam.x, UC.cam.z, UC.cam.yaw, UC.cam.pitch, UC.story.n, UC.lamp.on ? 1 : 0, clockNow ? clockNow() : 0, UC.V.f]`.replace('clockNow ? clockNow() : 0', '0')); return { x, z, yaw, pitch, n, lamp, clock, f, k: G.k }; };
  P.key = async (c, d) => { if (down.has(c) === !!d) return; d ? down.add(c) : down.delete(c); await put(['k', c, d ? 1 : 0]); };
  P.step = async (n = 1) => { while (n > 0) { const m = P.every ? Math.min(n, P.every - G.k % P.every) : n; await G.step(m); n -= m; if (P.every && G.k % P.every === 0 && P.dir) { const s = await P.state(); fs.writeFileSync(`${P.dir}/${String(stills.length).padStart(4, '0')}.jpg`, await G.jpg(82)); stills.push(s); } } };
  P.wait = s => P.step(Math.round(s * 60));
  P.tap = async (c, frames) => { await P.key(c, 1); await P.step(frames); await P.key(c, 0); };
  /* one press of A or D long enough to turn by err */
  P.turn = async err => { const m = Math.round(Math.abs(err) / .02917); if (m < 1) return 0; await P.tap(err > 0 ? 'KeyD' : 'KeyA', m); return m; };
  P.face = async yaw => { for (let i = 0; i < 3; i++) { const s = await P.state(), e = ang(yaw - s.yaw); if (Math.abs(e) < .02) break; await P.turn(e); await P.step(26); } };
  P.go = async (d = 1, run = true) => { await P.key('ShiftLeft', d && run); await P.key('KeyW', d); };
  P.road = async (z1, run = true) => { await P.go(1, run); for (let i = 0; i < 4000; i++) { const s = await P.state(); if (s.z >= z1) return s; const tx = await G.p.eval(`UC.tx(${s.z} + 13)`), m = await P.turn(Math.max(-.33, Math.min(.33, ang(Math.atan2(tx - s.x, 13) - s.yaw)))); await P.step(Math.max(4, 22 - m)); } };
  P.to = async (x, z, { run = true, within = 2 } = {}) => { await P.go(1, run); for (let i = 0; i < 160; i++) { const s = await P.state(), d = Math.hypot(x - s.x, z - s.z); if (d < within) return s; if (i === 159) throw new Error(`stuck at ${s.x.toFixed(1)}, ${s.z.toFixed(1)} on the way to ${x}, ${z}`); const m = await P.turn(Math.max(-.5, Math.min(.5, ang(Math.atan2(x - s.x, z - s.z) - s.yaw)))); await P.step(Math.max(2, Math.min(18, Math.round((d - within) * 5)))); } };
  /* drag the picture: right and down look the way the hand goes */
  P.drag = async (dyaw, dpitch, secs, ease = true) => { const s = await P.state(), k = 1.25 / s.f, n = Math.round(secs * 60), X = dyaw / k, Y = -dpitch / (k * .8); let x = 320 - X / 2, y = 320 - Y / 2; const x0 = x, y0 = y; await put(['m', 'mousePressed', Math.round(x), Math.round(y)]); for (let i = 1; i <= n; i++) { const u = i / n, q = ease ? u * u * (3 - 2 * u) : u; await put(['m', 'mouseMoved', Math.round(x0 + X * q), Math.round(y0 + Y * q)]); await P.step(1); } await put(['m', 'mouseReleased', Math.round(x0 + X), Math.round(y0 + Y)]); };
  P.watch = (dir, every) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); P.dir = dir; P.every = every; };
  P.save = f => fs.writeFileSync(f, JSON.stringify(ev));
  P.done = async name => { const e = G.p.errors; console.log(name, `${(G.k / 60).toFixed(1)} s played, ${ev.length} events, ${stills.length} stills, errors ${e.length} ${e[0] || ''}`); await G.close(); };
  return P;
}
