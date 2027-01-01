// What you own, what you have bolted to it, what is on the fridge, and how far up the cupboard you have got.
import { VACS, LEAGUES, PARTS, spec, league, tierNo, kin, partCost } from './machines.js';
import { LEVELS } from './levels.js';
import { MAGNETS, Watch } from './magnets.js';
import { FINISHES, finish } from './finish.js';
import { RIVALS } from './drivers.js';
const KEY = 'carpetburn.save2', TAPE = 'carpetburn.tape.', TAPES = 200e3; // letters of ghost kept in all; the oldest go first
export const NEED = 3; // top-three finishes, in different houses, to move up a tier
export const JOBS = ['fuse', 'cash', 'ghost'], LONG = [.6, 1, 1.75]; // what a race of each length pays, against the usual
const SHARE = [1, .78, .62, .46, .36, .3], BONUS = [0, .4, .8, 1.4], PLACES = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'], METAL = ['', 'Bronze', 'Silver', 'Gold'];
// Saves from before the fridge have v: 2 and simply lack the newer fields, so they pick up these.
const fresh = () => ({ v: 2, cash: 0, own: ['gladys'], ups: {}, best: {}, place: {}, tier: 0, cups: [], vac: 'gladys', house: 'shag', form: 0, rivals: 'fair', races: 0, seen: [],
  magnets: {}, prog: {}, tally: {}, door: [], medals: {}, scores: {}, paint: {}, mode: 'race', len: 1, streak: {}, won: {}, lasts: 0, tapes: [], deep: {} }); // deep: best place against Deep clean rivals, by class and house
export class Career {
  constructor() { this.d = fresh(); this.load(); this.watch = new Watch(this.d, id => spec(id).tier); }
  load() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 2) { const f = this.d; for (const k in f) if (k in s && !(f[k] && typeof f[k] === 'object' && (!s[k] || typeof s[k] !== 'object' || Array.isArray(f[k]) !== Array.isArray(s[k])))) f[k] = s[k]; } else if (localStorage.getItem('carpetburn.save')) { this.d.cash = 150; this.d.back = 1; } } catch {} const d = this.d;
    d.own = d.own.filter(id => VACS.some(v => v.id === id)); if (!d.own.includes('gladys')) d.own.unshift('gladys'); if (!this.owns(d.vac)) d.vac = 'gladys'; d.tier = Math.max(0, Math.min(LEAGUES.length - 1, d.tier | 0)); if (!Number.isFinite(d.cash)) d.cash = 0; if (!['race', ...JOBS].includes(d.mode)) d.mode = 'race'; if (![0, 1, 2].includes(d.len)) d.len = 1; }
  keep() { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch {} }
  get cash() { return this.d.cash; }
  // tiers
  open(tier) { return tierNo(tier) <= this.d.tier; }
  podiums(tier) { return Object.values(this.d.place[tier] || {}).filter(p => p <= 3).length; }
  wins(tier) { return LEVELS.filter(l => this.place(tier, l.id) === 1).length; }
  best(tier, house) { return this.d.best[tier]?.[house] || null; }
  place(tier, house) { return this.d.place[tier]?.[house] || 0; }
  deep(house) { return Object.values(this.d.deep).some(t => t[house] === 1); } // won here against the best, in any class
  medal(mode, house) { return this.d.medals[mode]?.[house] || 0; }
  score(mode, tier, house) { return this.d.scores[mode]?.[tier]?.[house] ?? null; }
  // machines
  owns(id) { return this.d.own.includes(id); }
  // 'own' | 'buy' | 'poor' | 'locked'
  state(id) { const S = spec(id); return this.owns(id) ? 'own' : !this.open(S.tier) ? 'locked' : this.d.cash >= S.cost ? 'buy' : 'poor'; }
  buy(id) { if (this.state(id) !== 'buy') return false; this.d.cash -= spec(id).cost; this.d.own.push(id); this.d.vac = id; this.watch.tidy(); this.keep(); return true; }
  drive(id) { if (!this.owns(id)) return false; this.d.vac = id; this.keep(); return true; }
  // parts
  ups(id) { return this.d.ups[id] || {}; }
  // the next grade of a part for a machine, or null when there is nothing left to bolt on
  offer(id, part) { const g = (this.ups(id)[part] || 0) + 1, P = PARTS.find(p => p.id === part); if (g > 3) return null; const cost = partCost(spec(id), g); return { part, grade: g, cost, name: P.lv[g - 1][0], note: P.lv[g - 1][1], pic: `${part}-${g}`, can: this.owns(id) && this.d.cash >= cost }; }
  fit(id, part) { const o = this.offer(id, part); if (!o || !o.can) return false; this.d.cash -= o.cost; (this.d.ups[id] ||= {})[part] = o.grade; this.watch.tidy(); this.keep(); return true; }
  fitted(id) { return Object.values(this.ups(id)).reduce((a, b) => a + b, 0); }
  // the fridge, and the paint it unlocks. Paint stays with the machine, like parts
  get magnets() { return MAGNETS.filter(m => this.d.magnets[m.id]).length; }
  pot(id) { const F = finish(id); return !F || this.magnets >= F.need; }
  coat(id) { const c = this.d.paint[id]; return c && this.pot(c) ? c : ''; }
  paint(id, coat) { if (!this.owns(id) || !this.pot(coat)) return false; if (coat) this.d.paint[id] = coat; else delete this.d.paint[id]; this.keep(); return true; }
  nextPot() { return FINISHES.find(f => f.need > this.magnets) || null; }
  // ghosts: one tape per house, class and length
  tape(house, tier, len) { try { const t = JSON.parse(localStorage.getItem(TAPE + [house, tier, len].join('.')) || 'null'); return t?.tape ? t : null; } catch { return null; } }
  stash(house, tier, len, time, tape) { const k = [house, tier, len].join('.'), L = this.d.tapes, was = L.find(t => t.k === k); if (was && was.time <= time) return false; const s = JSON.stringify({ time, tape }); if (s.length > 40e3) return false; const drop = i => { const [t] = L.splice(i, 1); try { localStorage.removeItem(TAPE + t.k); } catch {} }; if (was) drop(L.indexOf(was)); while (L.length && L.reduce((a, t) => a + t.n, s.length) > TAPES) drop(0);
    for (;;) { try { localStorage.setItem(TAPE + k, s); break; } catch { if (!L.length) return false; drop(0); } } L.push({ k, time, n: s.length }); this.keep(); return true; }
  // after a race: money, records, promotion, medals, magnets. R is Race.result().
  settle(R, tape = null) { const d = this.d, t = R.tier, C = league(t), n = tierNo(t), mode = R.mode || 'race', long = LONG[R.len ?? 1] || 1, rows = [], out = { rows, pay: 0, best: false, promoted: null, given: null, cup: false, need: NEED, podiums: this.podiums(t), stamp: false, medal: R.medal || 0, up: 0, mode };
    const add = (label, v) => { v = Math.round(v); if (v > 0) rows.push({ label, v }); }, share = id => { const j = R.jobs?.find(q => q.id === id); return j ? j.got / j.max : 0; }, foes = RIVALS[R.rivals], bonus = () => foes && add(foes.name + ' bonus', rows.reduce((a, r) => a + r.v, 0) * foes.pay); d.races++;
    if (mode === 'race') { add(PLACES[R.place - 1] + ' place', C.pay * SHARE[R.place - 1] * long); add('Clean floor', C.pay * .5 * share('floor') * long); add('House care', C.pay * .35 * share('house') * long); bonus(); if (R.rivals === 'fierce' && R.place < (d.deep[t]?.[R.level] || 9)) (d.deep[t] ||= {})[R.level] = R.place;
      const was = this.best(t, R.level); if (out.best = !was || R.total > was.total) (d.best[t] ||= {})[R.level] = { cls: R.cls, total: R.total, time: R.time, vac: R.vac, laps: R.laps }; const p0 = this.place(t, R.level) || 9, pod0 = this.podiums(t); if (R.place < p0) (d.place[t] ||= {})[R.level] = R.place; const pod = out.podiums = this.podiums(t); out.stamp = pod > pod0;
      const clear = R.place === 1 && R.order[1]?.time - R.time > 8; d.form = Math.max(-3, Math.min(clear ? 5 : Math.max(2, d.form), d.form + (clear ? 1.2 : [.6, .2, 0, -.5, -1, -1][R.place - 1]))); // win by a street and next time they will have practised
      d.streak[t] = R.place === 1 ? (d.streak[t] || 0) + 1 : 0; d.lasts = R.place === R.order.length ? d.lasts + 1 : 0; if (R.place === 1) d.won[R.vac] = (d.won[R.vac] || 0) + 1;
      if (n === d.tier && pod >= NEED && n < LEAGUES.length - 1) { d.tier = n + 1; out.promoted = LEAGUES[n + 1].id; out.given = kin(out.promoted).find(v => !v.cost).id; if (!this.owns(out.given)) d.own.push(out.given); d.form = Math.min(0, d.form); } if (!d.cups.includes(t) && this.wins(t) >= LEVELS.length) { d.cups.push(t); out.cup = true; } }
    else { const m = R.medal || 0, was = this.medal(mode, R.level), S = (d.scores[mode] ||= {})[t] ||= {}, key = mode === 'ghost' && (R.len ?? 1) !== 1 ? R.level + '.' + R.len : R.level, old = S[key], better = R.score !== undefined && (old === undefined || (mode === 'ghost' ? R.score < old : R.score > old)); if (better) S[key] = R.score; out.best = better;
      if (mode === 'fuse') { add('Still plugged in, ' + (PLACES[R.place - 1] || 'Last').toLowerCase(), C.pay * SHARE[Math.min(5, R.place - 1)] * 1.2); bonus(); } if (mode === 'cash') add('Loss adjuster’s fee', C.pay * (.35 + .25 * m)); if (mode === 'ghost') add('Night rate', C.pay * (.4 + .2 * m) * long);
      if (m > was) { (d.medals[mode] ||= {})[R.level] = m; out.up = m; for (let k = was + 1; k <= m; k++) add('First ' + METAL[k].toLowerCase() + ' here', C.pay * BONUS[k]); } if (mode === 'ghost' && tape) out.taped = this.stash(R.level, t, R.len ?? 1, R.time, tape); }
    add('Coins in the bag', (R.eaten?.coin || 0) * C.pay * .03); out.pay = rows.reduce((a, r) => a + r.v, 0); d.cash += out.pay; const before = d.cash; out.magnets = this.watch.end(R); out.cash = d.cash; out.gifts = d.cash - before; this.keep(); return out; }
}
