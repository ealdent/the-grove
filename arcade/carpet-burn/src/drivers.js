// The other five. They know a good line when they see one and mostly fail to drive it.
import { LEAGUES, league, tierNo } from './machines.js';
import { clamp, lerp, damp, wrapPi } from './util.js';
export const RIVALS = { gentle: { name: 'Sunday drivers', k: -.07, q: -.15 }, fair: { name: 'House rules', k: 0, q: 0 }, fierce: { name: 'Deep clean', k: .06, q: .22 } };
// share of their machine's pace, quickest to slowest; then steadiness 0..1
const PACE = [[.84, .765, .71, .655, .6], [.885, .825, .77, .715, .66], [.925, .875, .825, .775, .725], [.92, .87, .82, .77, .725], [.92, .87, .825, .78, .735]], NERVE = [.28, .4, .5, .6, .7];
// where each of them is content to be, in metres ahead of you: easy company down in the attic, less so upstairs
const EASY = [2.5, -1, -4, -7, -10], HARD = [6, 2, -1.5, -5, -8.5];
const LAPSE = { crumb: ['has found a crumb', 1.4], gawp: ['is admiring the wallpaper', 1.15], wide: ['took that one wide', 1.2], wall: ['is following the skirting board', 1.5] };
export function cast(tier, n, R, { rivals = 'fair', form = 0, house = 1 } = {}) { const t = tierNo(tier), m = RIVALS[rivals] || RIVALS.fair, bag = PACE[t].slice(); for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } return Array.from({ length: n }, (_, i) => ({ i, pace: bag[i % 5] * house + m.k + form * .018, q: clamp(NERVE[t] + m.q + form * .03 + (R() - .5) * .2, .05, .95), rank: PACE[t].indexOf(bag[i % 5]) })); }

export class Driver {
  constructor(race, v, line, { i = 0, pace = 1, q = 1, rank = 2 } = {}) { this.rc = race; this.v = v; this.line = line; this.i = i; this.q = q; this.n = tierNo(v.S.tier); const C = league(v.S.tier), mid = (C.top[0] + C.top[1]) / 2; this.pace = pace * lerp(1, mid / v.top, .55); this.post = lerp(EASY[rank], HARD[rank], this.n / 4); this.wait = lerp(.7, 1.35, rank / 4); this.w = 0; this.st = 0; this.late = (1 - q) * .5 * race.R(); this.next = this.gap() * (.4 + race.R()); this.bad = null; this.badT = 0; this.turboWait = 3 + race.R() * 6; this.tick = this.huff() * (.5 + race.R()); this.tb = false; this.stuck = 0; this.back = 0; this.sock = 0; }
  gap() { return lerp(4.5, 17, this.q) * (.6 + this.rc.R() * .8); }
  huff() { return lerp(16, 5, this.n / 4) * (.7 + this.rc.R() * .7); }
  lapse() { const R = this.rc.R, v = this.v, tr = this.rc.tr, k = tr.curv(v.s + 1.5), r = R(); this.bad = Math.abs(k) > .07 && r < .6 ? 'wide' : r < .45 ? 'crumb' : r < .75 ? 'gawp' : 'wall'; this.badT = LAPSE[this.bad][1] * (.7 + R() * .6) * lerp(1.15, .6, this.q); this.side = this.bad === 'wide' ? -Math.sign(k) : Math.sign(R() - .5); this.rc.on('gossip', { name: v.name, text: LAPSE[this.bad][0], far: Math.abs(v.s - this.rc.p.s), ahead: v.s > this.rc.p.s }); }
  think(dt) { const rc = this.rc, v = this.v, S = rc.st, tr = rc.tr, P = rc.p, me = v === P, q = this.q, racing = rc.state === 'race', R = rc.R; if (racing && this.late > 0) { this.late -= dt; return { steer: 0, thr: 0, brk: 0 }; }
    const L = 1 + Math.max(0, v.vf) * .34, ts = Math.min(tr.length - .4, v.s + L), w = tr.halfWidth(ts) - v.r - .05; let t = S.at(this.line, ts), ease = 1; if (v.s > S.finish - 1) t = this.i * .34 - .8;
    else if (!me && racing) { // a hand that is never quite still, and now and then a bad idea
      this.w += -this.w * .8 * dt + (R() - .5) * Math.sqrt(dt) * 1.15 * (1 - q); t += this.w; this.next -= dt; if (this.bad) { this.badT -= dt; if (this.badT <= 0) { this.bad = null; this.next = this.gap(); } else if (this.bad === 'gawp') ease = .12; else if (this.bad === 'crumb') { ease = .5; t += this.side * .55; } else if (this.bad === 'wide') { t += this.side * .75; ease = .8; } else { t = this.side * w; ease = .75; } } else if (this.next <= 0) this.lapse();
      ease *= 1 - (1 - q) * clamp(Math.abs(tr.curv(ts)) * 3.4, 0, .6); }
    for (const o of rc.vacs) if (o !== v) { const ds = o.s - v.s, d = o.t - v.t; if (ds > -.2 && ds < 1.3 && Math.abs(d) < .5) t += (d > 0 ? -1 : 1) * (.5 - Math.abs(d)) * lerp(.6, 1.2, q); }
    t = clamp(t, -w, w); const want = Math.atan2(t - v.t, L * (1 - tr.curv(v.s) * v.t)) + tr.curv(v.s) * L * .35, er = wrapPi(want - v.psi);
    // elastic: the ones in front wait for you more than the ones behind chase
    if (me) v.skill = 1; else { const ahead = v.s - P.s, soft = lerp(1.5, 1.05, this.n / 4) * this.wait; let k = 1; const over = ahead - this.post; if (over > 0) k -= Math.min(.22 * soft, over * .014 * soft); else if (ahead < -1) k += Math.min(.035 + .012 * this.n, (-ahead - 1) * .004); if (P.done) k = 1; v.skill = this.pace * k; }
    let turbo = false; this.turboWait -= dt; if (me ? Math.abs(er) < .25 && (v.bin > .3 || this.tb) : Math.abs(er) < .2 && q > .4 && ease > .9 && (this.tb || v.bin > .6 && this.turboWait <= 0)) { turbo = true; this.tb = v.bin > (me ? .06 : .3); if (!this.tb) this.turboWait = 5 + R() * 9; } else this.tb = false;
    if (!me && racing) { this.tick -= dt; if (this.tick <= 0) { this.tick = this.huff(); const g = P.s - v.s; if (g < 0 && g > -3.2 && Math.abs(P.t - v.t) < .7 && v.bin > .3) rc.sneeze(v); } }
    if (v.clog && racing) { this.sock += dt; if (this.sock > lerp(6, 3, q)) { this.sock = 0; rc.spit(v); } }
    if (Math.abs(v.vf) < .22 && racing && this.bad !== 'gawp') { this.stuck += dt; if (this.stuck > lerp(1.3, .8, q)) this.back = .6; } else if (!this.back) this.stuck = 0; if (this.back > 0) { this.back -= dt; if (this.back <= 0) { this.back = 0; this.stuck = 0; } return { steer: -Math.sign(er || 1), thr: 0, brk: 1 }; }
    const raw = clamp(er * 2.6 - v.yaw * .12, -1, 1); this.st = me ? raw : damp(this.st, raw, lerp(5, 22, q), dt); return { steer: this.st, thr: ease, brk: Math.abs(er) > 1.1 ? .4 : 0, turbo }; }
}
