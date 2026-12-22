// What the 5.6 game had to say, and when: the same keys again, listening to its calls for sound (?test hands them over).
// node calls.mjs <shot>  ->  keys/<shot>.calls.json: [[film seconds, method, ...arguments], ...]
import { play } from './play.mjs'; import { send } from './player.mjs'; import { SHOTS } from './film.mjs'; import fs from 'node:fs';
const id = process.argv[2], sh = SHOTS.find(s => s.id === id), K = JSON.parse(fs.readFileSync(`keys/${id}.json`)), G = await play('v5', { w: 320, h: 320, dpr: 1, q: '?test' }); let i = 0;
await G.p.eval(`(() => { window.CALLS = []; window.EAR = 0; for (const m of ['step', 'flutter', 'bell', 'till', 'lamp', 'tick']) { UC.sound[m] = (...a) => { if (EAR) CALLS.push([performance.now() / 1000, m, ...a]); }; } })()`);
const go = async k => { while (G.k < k) { while (i < K.events.length && K.events[i][0] <= G.k) await send(G, K.events[i++]); const e = i < K.events.length ? K.events[i][0] : 1e9; await G.step(Math.max(1, Math.min(k, e) - G.k)); } };
await go(K.s0 - 60); await G.p.eval('EAR = 1'); await go(K.s0 + Math.min(sh.b, sh.a + 400 + (id === 'open' ? 400 : 0)) - sh.a);
const C = (await G.p.eval('CALLS')).map(([t, m, ...a]) => [+(t - K.s0 / 60 + sh.a / 60).toFixed(4), m, ...a.map(v => typeof v === 'number' ? +v.toFixed(3) : v)]); fs.writeFileSync(`keys/${id}.calls.json`, JSON.stringify(C));
const by = {}; for (const c of C) (by[c[1]] ||= []).push(c); for (const m in by) console.log(id, m, by[m].length, m === 'tick' ? `train ${by[m][0][2]} .. ${by[m].at(-1)[2]}` : by[m].map(c => c[0].toFixed(2) + (c.length > 2 ? '(' + c.slice(2).join() + ')' : '')).join(' ')); console.log(id, 'errors', G.p.errors.length); await G.close();
