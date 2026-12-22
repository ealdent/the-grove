// The four walks, on real keys. Each leaves keys/<name>.json: every press with its frame, and the frame on which its part of the film starts.   node routes.mjs <name> [still every n frames]
import { player } from './player.mjs'; import { F, SHOTS } from './film.mjs'; import fs from 'node:fs';
const [, , name, every] = process.argv, P = await player(), sh = SHOTS.find(s => s.id === name); let s0 = 0; fs.mkdirSync('keys', { recursive: true });
const start = () => { s0 = P.G.k; if (every) P.watch(`look/k-${name}`, +every); }, at = async f => { const k = s0 + Math.round(f) - sh.a; if (k > P.G.k) await P.step(k - P.G.k); }, T = async s => { const k = Math.round(s * 60); if (k > P.G.k) await P.step(k - P.G.k); };
const say = async m => { const s = await P.state(); console.log(name, m, `session ${(s.k / 60).toFixed(2)} s, film bar ${((s.k - s0 + sh.a) / 60 / (180 / 168)).toFixed(2)}, x ${s.x.toFixed(1)} z ${s.z.toFixed(1)} yaw ${s.yaw.toFixed(2)} lamp ${s.lamp} n ${s.n}`); };
const paid = async n => { for (let i = 0; i < 900; i++) { if ((await P.state()).n >= n) return say('paid'); await P.step(1); } throw new Error('never paid'); };
const R = {
  /* up to 22 m before the first Counter and stop; the film starts; W on bar 1; the Counter on the last beat before the drop; stop in front of the people */
  async open() { await P.step(110); await P.go(1, false); await P.step(473); await P.go(0); await P.step(75); start(); await say('starts'); await at(F(1)); await P.key('KeyW', 1); await paid(1); await at(F(7)); await P.key('KeyW', 0); await at(F(9) + 2); },
  /* round to the south of the village green, by day; walk in; the lamp on bar 10 */
  async green() { await T(30.7); await P.road(62); await P.tap('KeyL', 4); await P.to(40, 78); await P.to(70, 96); await P.to(90, 112); await P.to(92.5, 126, { within: 1 }); await P.go(0); await P.wait(.3); await P.face(0); await say('ready'); await T(53.35); await P.go(1, false); await T(53.83); start(); await at(F(10)); await P.tap('KeyL', 8); await at(F(12) + 2); await say('ends'); },
  /* under the viaduct, by day, looking west, when the train comes */
  async train() { await P.step(100); await P.road(62); await P.tap('KeyL', 4); await P.to(40, 78); await P.to(66, 100); await P.to(64, 180); await P.to(80, 209, { within: 1.2 }); await P.go(0); await P.wait(.3); await P.face(-.78); await P.drag(0, .11, .5); await T(112.1); start(); await say('starts'); await at(F(13) + 2); },
  /* all the way to the eleventh Counter; the lamp out before it; through it at a run, then walk among them */
  async ring() { await P.step(100); await P.road(1772); let s = await P.state(); if (s.lamp) await P.tap('KeyL', 4); await P.road(1796); await P.go(0); await P.wait(1.4); await say('waits'); const tx = await P.G.p.eval('UC.tx(1818)'); s = await P.state(); await P.face(Math.atan2(tx - s.x, 1818 - s.z)); await P.wait(3); await say('ready'); await P.go(1, true);
    for (let i = 0; i < 400; i++) { s = await P.state(); if (s.z >= 1812.6) break; await P.step(1); } start(); await say('starts'); await paid(11); await at(F(14) + 34); await P.key('ShiftLeft', 0);
    await at(F(17.1)); await P.key('KeyW', 0); await at(F(17.9));                              // stop among them; the note is on its way back
    await say('ends'); },
};
await R[name](); fs.writeFileSync(`keys/${name}.json`, `{"name":"${name}","s0":${s0},"a":${sh.a},"events":[\n${P.ev.map(e => JSON.stringify(e)).join(',\n')}\n]}\n`); await P.done(name);
