// Plays the published files exactly as they are: same window, same clock, same trusted key events (the browser's own input pipeline), one frame at a time.
// CLOCK goes in before the page's own script: time only moves when we say so, and the page's CSS animations are put on the same clock.
import { openPage, file } from '../uncirculated-trailer/cdp.mjs';
export const CLOCK = `(() => { let now = 0, q = new Map(), id = 0; performance.now = () => now; window.requestAnimationFrame = f => { q.set(++id, f); return id; }; window.cancelAnimationFrame = i => { q.delete(i); };
  const A = new WeakMap(); window.__frame = t => { now = t; const r = [...q.values()]; q.clear(); for (const f of r) f(t); for (const a of document.getAnimations()) { if (!A.has(a)) { A.set(a, t); a.pause(); } a.currentTime = t - A.get(a); } };
  let s = 12345; Math.random = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; })()`;
const DIR = new URL('../', import.meta.url).pathname;
export const GAMES = { end: new URL('end.html', import.meta.url).pathname, v1: DIR + 'opus-4.6-svg-forest.html', v2: DIR + 'opus-4.6-svg-forest-v2.html', v5: DIR + 'opus-5.6-max-svg-forest.html' };
const VK = { KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68], KeyL: ['l', 76], Enter: ['Enter', 13], ShiftLeft: ['Shift', 16] };
export async function play(name, { w = 640, h = 720, dpr = 1.5, q = '' } = {}) {
  const p = await openPage({ w, h, dpr, before: CLOCK }); await p.goto(file(GAMES[name]) + q, 250);
  let k = 0; const G = { p, get k() { return k; }, get t() { return k / 60; },
    async key(code, down) { const [key, vk] = VK[code]; await p.send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }); },
    async step(n = 1) { if (n === 1) await p.eval(`__frame(${++k * 1000 / 60})`); else { const a = k + 1; k += n; await p.eval(`(() => { for (let i = ${a}; i <= ${k}; i++) __frame(i * 1000 / 60); })()`, 180000); } },
    async jpg(q = 92) { const r = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: q }); return Buffer.from(r.data, 'base64'); },
    tick: () => p.eval(`(() => { let i = 0; const e = document.createElement('i'); e.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;z-index:99999;pointer-events:none;background:#000;opacity:.004'; document.documentElement.append(e); setInterval(() => { e.style.left = (i++ & 1) + 'px'; }, 12); })()`),
    close: () => p.close() };
  await G.tick(); if ((name === 'v5' || name === 'end') && !q.includes('nointro')) { await G.step(6); await p.eval(`(document.getElementById('go').focus(), 1)`); await p.eval(`(document.getElementById('go').click(), 1)`); }
  return G;
}
