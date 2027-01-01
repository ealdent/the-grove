// Keyboard, gamepad and thumbs, all boiled down to the same five numbers.
import { clamp, damp } from './util.js';
const K = new Set(); export const taps = new Set(); // one-shot actions: sneeze, cam, reset, pause, ok, left, right, up, down, back
const TAP = { KeyE: 'sneeze', KeyX: 'sneeze', KeyF: 'sneeze', KeyC: 'cam', KeyR: 'reset', KeyP: 'pause', Escape: 'pause', Enter: 'ok' };
export const input = { steer: 0, thr: 0, brk: 0, drift: false, turbo: false, touch: false, pad: false, last: 'keys' };
const NAV = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', KeyA: 'left', KeyD: 'right' };
let live = false; export const setLive = v => { live = v; if (!v) { K.clear(); touch.steer = 0; touch.drift = touch.turbo = touch.brk = false; } };
addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey || e.altKey) return; if (live && /^(Arrow|Space|Tab)/.test(e.code)) e.preventDefault(); if (e.repeat) return; K.add(e.code); input.last = 'keys'; if (TAP[e.code]) taps.add(TAP[e.code]); });
addEventListener('keyup', e => { if (e.key === 'Meta') K.clear(); else K.delete(e.code); }); // macOS never reports keys let go while Command is down
 addEventListener('blur', () => { K.clear(); if (live) taps.add('blur'); }); document.addEventListener('visibilitychange', () => { if (document.hidden && live) taps.add('blur'); });
const touch = { steer: 0, drift: false, turbo: false, brk: false }; let st = 0; const was = {};
export function bindTouch(el) { // left thumb steers anywhere on its half; right thumb has the buttons
  let id = null, x0 = 0; const pad = el.querySelector('.tsteer'), nub = el.querySelector('.tnub'); const set = x => { touch.steer = clamp((x - x0) / 52, -1, 1); nub.style.transform = `translateX(${touch.steer * 44}px)`; };
  pad.addEventListener('pointerdown', e => { id = e.pointerId; x0 = e.clientX; input.last = 'touch'; const b = pad.getBoundingClientRect(); nub.parentElement.style.left = clamp(e.clientX - b.left, 74, b.width - 74) + 'px'; nub.parentElement.style.top = clamp(e.clientY - b.top, 40, b.height - 40) + 'px'; try { pad.setPointerCapture(id); } catch {} set(e.clientX); e.preventDefault(); });
  pad.addEventListener('pointermove', e => { if (e.pointerId === id) set(e.clientX); }); const end = e => { if (e.pointerId === id) { id = null; touch.steer = 0; nub.style.transform = ''; } }; pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  for (const b of el.querySelectorAll('[data-hold]')) { const k = b.dataset.hold; b.addEventListener('pointerdown', e => { input.last = 'touch'; touch[k] = true; b.classList.add('on'); e.preventDefault(); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => { touch[k] = false; b.classList.remove('on'); }); }
  for (const b of el.querySelectorAll('[data-tap]')) b.addEventListener('pointerdown', e => { input.last = 'touch'; taps.add(b.dataset.tap); e.preventDefault(); }); }
export function poll(dt) { const k = (...c) => c.some(x => K.has(x)); let s = (k('ArrowRight', 'KeyD') ? 1 : 0) - (k('ArrowLeft', 'KeyA') ? 1 : 0), thr = k('ArrowUp', 'KeyW') ? 1 : 0, brk = k('ArrowDown', 'KeyS') ? 1 : 0, dr = k('Space'), tb = k('ShiftLeft', 'ShiftRight');
  st = s ? damp(st, s, Math.sign(s) !== Math.sign(st) ? 22 : 11, dt) : damp(st, 0, 16, dt); let steer = Math.abs(st) < .004 ? 0 : st;
  if (input.last === 'touch') { steer = touch.steer; brk = touch.brk ? 1 : 0; thr = brk ? 0 : 1; dr = touch.drift; tb = touch.turbo; }
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(g => g && g.connected) : null; if (gp) { const x = Math.abs(gp.axes[0]) > .14 ? (gp.axes[0] - Math.sign(gp.axes[0]) * .14) / .86 : 0, b = i => gp.buttons[i]?.value || 0; if (Math.abs(x) > .1 || gp.buttons.some(q => q.pressed)) input.last = 'pad'; if (input.last === 'pad') { steer = clamp(x + b(15) - b(14), -1, 1); thr = Math.max(b(7), b(0)); brk = b(6); dr = b(5) > .5 || b(4) > .5; tb = b(2) > .5; for (const [i, n] of [[1, 'sneeze'], [3, 'cam'], [9, 'pause'], [8, 'reset'], [0, 'ok'], [14, 'left'], [15, 'right'], [12, 'up'], [13, 'down'], [1, 'back']]) { const v = b(i) > .5; if (v && !was[i + n]) taps.add(n); was[i + n] = v; } } }
  input.steer = steer; input.thr = thr; input.brk = brk; input.drift = dr; input.turbo = tb; return input; }
export function buzz(a = .5, ms = 90) { try { const gp = [...navigator.getGamepads()].find(g => g && g.vibrationActuator); if (gp && input.last === 'pad') gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: a, weakMagnitude: a * .7 }); else if (input.last === 'touch' && navigator.vibrate) navigator.vibrate(Math.min(40, ms * a)); } catch {} }
export { NAV };
