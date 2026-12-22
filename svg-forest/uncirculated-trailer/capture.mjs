// every frame of the film, in order. node capture.mjs [shot ...]   (WORKERS=4 DPR=1.5 OUT=frames)
// one page draws a shot from its start to its end, because the detail in a tree depends on how the camera came to it (CHUNK=24 splits shots between pages: quicker, not quite the same)
// slow shots are one exposure a frame; the fast ones are the mean of several inside a half-open shutter (180 degrees), so the dive and the run read as movement
import { openPage, file, sleep } from './cdp.mjs'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const BAR = 180 / 168, FPS = 60, N = 1800, only = process.argv.slice(2), W = +(process.env.WORKERS || 4), DPR = +(process.env.DPR || 1.5), OUT = path.resolve(process.env.OUT || 'frames'), SUB = path.resolve(process.env.SUBDIR || 'sub');
const Q = +(process.env.Q || 96), NOBLUR = process.env.NOBLUR === '1', CH = +(process.env.CHUNK || 9999); fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(SUB, { recursive: true });
const sub = t => NOBLUR ? 1 : (t >= 1.3 && t < 4 * BAR) || (t >= 9 * BAR - 1e-6 && t < 12 * BAR - 1e-6) || (t >= 17 * BAR - 1e-6 && t < 18 * BAR - 1e-6) || (t >= 24 * BAR && t < 25.35 * BAR) ? 8 : 1;
const open = async () => { const p = await openPage({ w: 1280, h: 720, dpr: DPR }); await p.goto(file('cap.html') + '?test&manual&bg&q=0', 300); await p.eval('D.begin()');
  await p.eval(`(() => { let i = 0; const e = document.createElement('i'); e.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;z-index:99999;pointer-events:none;background:#000;opacity:.004'; document.documentElement.append(e); setInterval(() => { e.style.left = (i++ & 1) + 'px'; }, 12); })()`); return p; };
const first = await open(), SH = await first.eval('D.film.SH.map(s => ({ name: s.name, a: s.a, b: s.b }))');
const jobs = []; for (let n = 0; n < N; n++) { const t = n / FPS, s = SH.find(q => t >= q.a - 1e-7 && t < q.b - 1e-7) || SH[SH.length - 1]; if (only.length && !only.includes(s.name)) continue; const last = jobs[jobs.length - 1]; if (last && last.name === s.name && last.F.length < CH) last.F.push(n); else jobs.push({ name: s.name, b: s.b, F: [n]}); }
const cost = j => j.F.reduce((a, n) => a + sub(n / FPS), 0); const total = jobs.reduce((a, j) => a + cost(j), 0); jobs.sort((a, b) => cost(b) - cost(a));
let done = 0; const t0 = Date.now(), runs = [];
async function work(p) {
  for (let j; (j = jobs.shift());) {
    let run = null; for (const n of j.F) { const S = sub(n / FPS); if (S === 1) run = null; else { if (!run) { run = { n0: n, k: 0, S, dir: path.join(SUB, String(n).padStart(5, '0')) }; fs.rmSync(run.dir, { recursive: true, force: true }); fs.mkdirSync(run.dir, { recursive: true }); runs.push(run); } }
      for (let i = 0; i < S; i++) { const t = S === 1 ? n / FPS : Math.min(j.b - 1e-5, (n + (i + .5) / S * .5) / FPS); await p.eval(`D.at(${t})`); const r = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: Q }); fs.writeFileSync(S === 1 ? path.join(OUT, String(n).padStart(5, '0') + '.jpg') : path.join(run.dir, String(run.k++).padStart(6, '0') + '.jpg'), Buffer.from(r.data, 'base64')); if (++done % 200 === 0) console.log(`${done}/${total} ${((Date.now() - t0) / done).toFixed(0)} ms each, ${((Date.now() - t0) / 1000).toFixed(0)} s`); } }
    if (p.errors.length) { console.log('ERR in', j.name, p.errors.slice(0, 3).join('\n')); process.exitCode = 1; p.errors.length = 0; }
  }
}
const pages = [first]; while (pages.length < W) pages.push(await open());
try { await Promise.all(pages.map(work)); } finally { for (const p of pages) await p.close(); }
for (const r of runs) { execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS * r.S), '-i', path.join(r.dir, '%06d.jpg'), '-vf', `tmix=frames=${r.S}:weights='${Array(r.S).fill(1).join(' ')}',select='eq(mod(n\\,${r.S})\\,${r.S - 1})'`, '-fps_mode', 'passthrough', '-frames:v', String(r.k / r.S), '-q:v', '1', '-qmin', '1', '-start_number', String(r.n0), path.join(OUT, '%05d.jpg')]); console.log('blended', r.n0, r.k / r.S); }
console.log('done', done, 'exposures in', ((Date.now() - t0) / 1000).toFixed(0), 's;', fs.readdirSync(OUT).filter(f => f.endsWith('.jpg')).length, 'frames in', OUT);
