// stills from the film at given times (seconds) or bars (b12.5). node sheet.mjs tag t1 t2 ...   ->  scout/<tag>/NN.jpg
import { openPage, file } from './cdp.mjs'; import fs from 'node:fs'; import path from 'node:path';
const [tag, ...ts] = process.argv.slice(2), BAR = 180 / 168, dir = path.resolve('scout/' + tag); fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) if (f.endsWith('.jpg')) fs.unlinkSync(path.join(dir, f));
const p = await openPage({ w: 1280, h: 720, dpr: +(process.env.DPR || 1) });
try { await p.goto(file('cap.html') + '?test&manual&bg&q=0', 300); await p.eval('D.begin()');
  for (const [i, s] of ts.entries()) { const t = s.startsWith('b') ? +s.slice(1) * BAR : +s, n = await p.eval(`D.at(${t})`); await p.shot(`${dir}/${String(i).padStart(2, '0')}.jpg`, { jpeg: true, quality: 90 }); if (process.env.V) console.log(i, t.toFixed(3), n); }
  if (p.errors.length) console.log('ERR', p.errors.slice(0, 4).join('\n')); else console.log(ts.length, 'stills', dir);
} catch (e) { console.log(String(e.message).slice(0, 900), p.errors.slice(0, 3).join('\n')); process.exitCode = 1; } finally { await p.close(); }
