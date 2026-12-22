// take single frames again, approached from the frames before them so the level of detail matches. PORT=9477 node refix.mjs 776 ...
import { openPage, file } from './cdp.mjs'; import fs from 'node:fs';
const p = await openPage({ w: 1280, h: 720, dpr: 1.5 }); await p.goto(file('cap.html') + '?test&manual&bg&q=0', 300); await p.eval('D.begin()');
const SH = await p.eval('D.film.SH.map(s => ({ a: s.a, b: s.b }))');
for (const n of process.argv.slice(2).map(Number)) { const s = SH.find(q => n / 60 >= q.a - 1e-7 && n / 60 < q.b - 1e-7), n0 = Math.max(Math.ceil(s.a * 60 - 1e-6), n - 40); for (let k = n0; k <= n; k++) await p.eval(`D.at(${k / 60})`); const r = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 96 }); fs.writeFileSync(`frames/${String(n).padStart(5, '0')}.jpg`, Buffer.from(r.data, 'base64')); console.log('retaken', n); }
await p.close();
