// the game's own sounds, rendered offline (never played) at their places in the film: sfx/g-<stem>.wav, each 30 s, 48k stereo
import { openPage, file } from './cdp.mjs'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const BAR = 180 / 168, tb = (b, z = 0) => b * BAR + z * BAR / 3, SECS = 30;
const before = `(() => { const R = window.OfflineAudioContext; window.FT = 0; window.NG = 0; window.AudioContext = function () { const c = new R(2, 48000 * ${SECS}, 48000); window.OFF = c; return new Proxy(c, { get(t, k) { if (k === 'currentTime') return window.FT; if (k === 'state') return 'running'; if (k === 'resume' || k === 'suspend') return () => Promise.resolve(); if (k === 'createGain') return () => { const g = t.createGain(); if (++window.NG === 3 && !window.WINDY) g.connect = d => d; return g; }; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } }); }; })();`;
const run = [0, 1, 2, 3, 4].map(k => tb(9) + k * BAR / 3 / 1.5);
const STEMS = {
  steps: run.map(t => [t, 'step(0, 1)']),
  flutter: [[tb(9) + .5, 'flutter()']],
  bell: [[tb(7, 1), 'bell()'], [tb(13, 1), 'bell()']],
  till: [[tb(10) - .11, 'till(0)'], ...[18, 19, 20, 21].map(b => [tb(b) - .11, 'till(0)']), [tb(23) - .11, 'till(11)']],
  lamp: [[tb(10), 'lamp(true)']],
  wind: [[0, 'tick(9999, 0)']],
  train: Array.from({ length: 130 }, (_, i) => [tb(17) - .3 + i * .01, 'tick(60, 0)']),
};
const only = process.argv.slice(2), names = Object.keys(STEMS).filter(n => !only.length || only.includes(n));
await Promise.all(names.map(async n => { const p = await openPage({ w: 320, h: 180, before: `window.WINDY = ${n === 'wind'};` + before }); try {
  await p.goto(file('../opus-5.6-max-svg-forest.html') + '?test&manual&nointro', 200); await p.eval('UC.sound.start()');
  for (const [t, call] of STEMS[n]) await p.eval(`FT = ${Math.max(0, t)}; UC.sound.${call}; 0`);
  const peak = await p.eval(`OFF.startRendering().then(b => { const L = b.getChannelData(0), R = b.getChannelData(1), w = new Float32Array(L.length * 2); let m = 0; for (let i = 0; i < L.length; i++) { w[2 * i] = L[i]; w[2 * i + 1] = R[i]; m = Math.max(m, Math.abs(L[i]), Math.abs(R[i])); } window.W = new Uint8Array(w.buffer); return m; })`, 60000);
  const len = await p.eval('W.length'), parts = []; for (let i = 0; i < len; i += 1500000) parts.push(Buffer.from(await p.eval(`(() => { let s = ''; const a = W.subarray(${i}, ${i + 1500000}); for (let k = 0; k < a.length; k += 30000) s += String.fromCharCode.apply(null, a.subarray(k, k + 30000)); return btoa(s); })()`), 'base64'));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', `sfx/g-${n}.wav`], { input: Buffer.concat(parts) }); console.log(n, 'peak', peak.toFixed(3), p.errors.slice(0, 1).join());
} finally { await p.close(); } }));
