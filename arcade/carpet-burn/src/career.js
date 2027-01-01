// What you own, what you have bolted to it, and how far up the cupboard you have got.
import { VACS, LEAGUES, PARTS, spec, league, tierNo, kin, partCost } from './machines.js';
const KEY = 'carpetburn.save2';
export const NEED = 3; // top-three finishes, in different houses, to move up a tier
const SHARE = [1, .78, .62, .46, .36, .3];
const fresh = () => ({ v: 2, cash: 0, own: ['gladys'], ups: {}, best: {}, place: {}, tier: 0, cups: [], vac: 'gladys', house: 'shag', form: 0, rivals: 'fair', races: 0, seen: [] });
export class Career {
  constructor() { this.d = fresh(); this.load(); }
  load() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 2) Object.assign(this.d, s); else if (localStorage.getItem('carpetburn.save')) { this.d.cash = 150; this.d.back = 1; } } catch {} const d = this.d; d.own = d.own.filter(id => VACS.some(v => v.id === id)); if (!d.own.includes('gladys')) d.own.unshift('gladys'); if (!this.owns(d.vac)) d.vac = 'gladys'; d.tier = Math.max(0, Math.min(LEAGUES.length - 1, d.tier | 0)); if (!Number.isFinite(d.cash)) d.cash = 0; }
  keep() { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch {} }
  get cash() { return this.d.cash; }
  // tiers
  open(tier) { return tierNo(tier) <= this.d.tier; }
  podiums(tier) { return Object.values(this.d.place[tier] || {}).filter(p => p <= 3).length; }
  wins(tier) { return Object.values(this.d.place[tier] || {}).filter(p => p === 1).length; }
  best(tier, house) { return this.d.best[tier]?.[house] || null; }
  place(tier, house) { return this.d.place[tier]?.[house] || 0; }
  // machines
  owns(id) { return this.d.own.includes(id); }
  // 'own' | 'buy' | 'poor' | 'locked'
  state(id) { const S = spec(id); return this.owns(id) ? 'own' : !this.open(S.tier) ? 'locked' : this.d.cash >= S.cost ? 'buy' : 'poor'; }
  buy(id) { if (this.state(id) !== 'buy') return false; this.d.cash -= spec(id).cost; this.d.own.push(id); this.d.vac = id; this.keep(); return true; }
  drive(id) { if (!this.owns(id)) return false; this.d.vac = id; this.keep(); return true; }
  // parts
  ups(id) { return this.d.ups[id] || {}; }
  // the next grade of a part for a machine, or null when there is nothing left to bolt on
  offer(id, part) { const g = (this.ups(id)[part] || 0) + 1, P = PARTS.find(p => p.id === part); if (g > 3) return null; const cost = partCost(spec(id), g); return { part, grade: g, cost, name: P.lv[g - 1][0], note: P.lv[g - 1][1], pic: `${part}-${g}`, can: this.owns(id) && this.d.cash >= cost }; }
  fit(id, part) { const o = this.offer(id, part); if (!o || !o.can) return false; this.d.cash -= o.cost; (this.d.ups[id] ||= {})[part] = o.grade; this.keep(); return true; }
  fitted(id) { return Object.values(this.ups(id)).reduce((a, b) => a + b, 0); }
  // after a race: money, records, promotion. R is Race.result().
  settle(R) { const d = this.d, t = R.tier, C = league(t), n = tierNo(t), was = this.best(t, R.level), rows = [];
    const add = (label, v) => { v = Math.round(v); if (v > 0) rows.push({ label, v }); }; add(['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][R.place - 1] + ' place', C.pay * SHARE[R.place - 1]); add('Floor ' + R.cleanPct + '% clean', C.pay * .5 * R.cleanPct / 100); add('House care', C.pay * .35 * R.care / 250); add('Coins in the bag', (R.eaten.coin || 0) * C.pay * .03); const pay = rows.reduce((a, r) => a + r.v, 0); d.cash += pay; d.races++;
    const best = !was || R.total > was.total; if (best) (d.best[t] ||= {})[R.level] = { cls: R.cls, total: R.total, time: R.time, vac: R.vac }; const p0 = this.place(t, R.level) || 9, pod0 = this.podiums(t); if (R.place < p0) (d.place[t] ||= {})[R.level] = R.place; const pod = this.podiums(t);
    d.form = Math.max(-3, Math.min(2, d.form + [.6, .2, 0, -.5, -1, -1][R.place - 1])); let promoted = null, given = null, cup = false;
    if (n === d.tier && pod >= NEED && n < LEAGUES.length - 1) { d.tier = n + 1; promoted = LEAGUES[n + 1].id; given = kin(promoted).find(v => !v.cost).id; if (!this.owns(given)) d.own.push(given); d.form = Math.min(0, d.form); } if (!d.cups.includes(t) && this.wins(t) >= 5) { d.cups.push(t); cup = true; }
    this.keep(); return { rows, pay, cash: d.cash, best, stamp: pod > pod0, podiums: pod, need: NEED, promoted, given, cup }; }
}
