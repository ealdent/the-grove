// Things that hit things. Flat rigid bodies in track space: metres along (s), metres across (t), psi turns s into t.
// A body is anything with { m, I, cs, ct, vs, vt, w }: mass, inertia, centre of mass, velocity, turning rate. m = 0 means it never moves.
import { clamp } from './util.js';

// One contact at (ps, pt). n points from B to A. Returns how fast they were closing; both leave with what they should.
export function solve(A, B, ps, pt, ns, nt, e = .3, mu = .25) {
  const as = ps - A.cs, at = pt - A.ct, bs = ps - B.cs, bt = pt - B.ct, im = A.m ? 1 / A.m : 0, jm = B.m ? 1 / B.m : 0, iI = A.m ? 1 / A.I : 0, jI = B.m ? 1 / B.I : 0;
  const rs = A.vs - A.w * at - B.vs + B.w * bt, rt = A.vt + A.w * as - B.vt - B.w * bs, vn = rs * ns + rt * nt; if (vn >= 0) return 0;
  const an = as * nt - at * ns, bn = bs * nt - bt * ns, j = -(1 + e) * vn / (im + jm + an * an * iI + bn * bn * jI);
  const ts = -nt, tt = ns, vq = rs * ts + rt * tt, aq = as * tt - at * ts, bq = bs * tt - bt * ts, q = clamp(-vq / (im + jm + aq * aq * iI + bq * bq * jI), -mu * j, mu * j), js = ns * j + ts * q, jt = nt * j + tt * q;
  A.vs += js * im; A.vt += jt * im; A.w += (as * jt - at * js) * iI; B.vs -= js * jm; B.vt -= jt * jm; B.w -= (bs * jt - bt * js) * jI; return -vn; }

// ---------- the outline of a machine: its head, then whatever it drags behind it, as circles along the middle line
const known = new Map();
export function outline(id, geo, S) { const was = geo && known.get(id); if (was) return was; const f = { c: [[0, S.r]], tail: S.r, nose: S.r, com: 0, k2: .02 }; if (!geo) return f;
  const P = geo.attributes.position, H = .62, D = .04, bins = new Map(); // how wide is it at each step along, below the height of a camera
  for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y < .015 || y > H) continue; const k = Math.floor(P.getZ(i) / D), b = bins.get(k); if (b) b.push(Math.abs(P.getX(i))); else bins.set(k, [Math.abs(P.getX(i))]); }
  const wide = new Map(); for (const [k, b] of bins) { b.sort((p, q) => p - q); wide.set(k, b[Math.floor((b.length - 1) * .96)]); } const keys = [...wide.keys()].filter(k => wide.get(k) > .012), back = Math.min(...keys) * D, front = (Math.max(...keys) + 1) * D;
  const at = (z, e) => { let w = 0; for (let q = 0; q < 3; q++) w = Math.max(w, wide.get(Math.floor(z / D) + e * q) || 0); return clamp(w, .05, S.r + .025); };
  // from the edge of the head outwards, each circle as wide as the machine is there, until the end is covered
  for (const e of [-1, 1]) { const end = e < 0 ? back : front; for (let z = e * S.r * .8, n = 0; n < 4 && (end - z) * e > .035; n++) { const r = at(z, e), c = (end - z) * e < r * 2 ? end - e * Math.min(r, (end - z) * e / 2 + .03) : z + e * r * .75; f.c.push([c, r]); z = c + e * r * .8; } }
  f.tail = Math.max(...f.c.map(([z, r]) => r - z)); f.nose = Math.max(...f.c.map(([z, r]) => r + z)); f.com = -Math.min(.14, (f.tail - S.r) * .28); f.k2 = ((f.tail + f.nose) ** 2 + (S.r * 2) ** 2) / 14; known.set(id, f); return f; }

// Every pair of machines, every circle against every circle. hit(a, b, v, ps, pt, ns, nt, first): the normal points from b to a; first: a was the one doing the running into
export function crowd(V, rel, hit) { for (let i = 0; i < V.length; i++) for (let j = i + 1; j < V.length; j++) { const a = V[i], b = V[j], off = rel(a, b), reach = Math.max(a.fp.tail, a.fp.nose) + Math.max(b.fp.tail, b.fp.nose) + .05; if (Math.abs(off) > reach || Math.abs(a.t - b.t) > reach || Math.abs(a.h - b.h) > .3) continue;
    const ac = Math.cos(a.psi), an = Math.sin(a.psi), bc = Math.cos(b.psi), bn = Math.sin(b.psi); // b is seen from a's side of the hatch
    let best = 0, ps = 0, pt = 0, ns = 0, nt = 0; for (const [za, ra] of a.fp.c) { const as = za * ac, at = a.t + za * an; for (const [zb, rb] of b.fp.c) { const ds = as - off - zb * bc, dt = at - b.t - zb * bn, R = ra + rb; if (ds * ds + dt * dt >= R * R) continue; const d = Math.hypot(ds, dt) || 1e-4, p = R - d; if (p > best) { best = p; ns = ds / d; nt = dt / d; if (d < .01) { ns = -ac; nt = -an; } ps = as - ns * (ra - p / 2); pt = at - nt * (ra - p / 2); } } }
    if (!best) continue; if (best > .07) { const q = (off * an + (a.t - b.t) * ac) < 0 ? -1 : 1; ns = -an * q; nt = ac * q; } // one well inside the other, set down there by somebody: out sideways, always the same way
    const M = a.mass + b.mass, k = b.mass / M, push = Math.min(best * .8, .05); a.s += ns * push * k; a.t += nt * push * k; b.s -= ns * push * (1 - k); b.t -= nt * push * (1 - k);
    const first = -(a.vs * ns + a.vt * nt) >= b.vs * ns + b.vt * nt; body(a, A_, 0); body(b, B_, off); const v = solve(A_, B_, ps, pt, ns, nt, .42, .3); if (v > 0) { home(a, A_, v); home(b, B_, v); hit(a, b, v, a.s + ps, pt, ns, nt, first); } } }
const A_ = {}, B_ = {};
function body(v, o, off) { o.m = v.mass; o.I = v.mass * v.fp.k2; o.cs = off + v.fp.com * Math.cos(v.psi); o.ct = v.t + v.fp.com * Math.sin(v.psi); o.vs = v.vs; o.vt = v.vt; o.w = v.w; }
function home(v, o, k) { v.vs = o.vs; v.vt = o.vt; v.w = clamp(o.w, -7, 7) * (v.isPlayer ? .55 : 1); v.loose = Math.max(v.loose, clamp(k * .12, 0, .4)); }
// a machine against a piece of furniture. n points at the machine
const C_ = {};
export function shunt(v, e, ps, pt, ns, nt, bounce = .3) { C_.m = v.mass; C_.I = v.mass * v.fp.k2; C_.cs = v.s + v.fp.com * Math.cos(v.psi); C_.ct = v.t + v.fp.com * Math.sin(v.psi); C_.vs = v.vs; C_.vt = v.vt; C_.w = v.w; const k = solve(C_, e, ps, pt, ns, nt, bounce, .12); if (k) { v.vs = C_.vs; v.vt = C_.vt; v.w = clamp(C_.w, -6, 6) * (v.isPlayer ? .5 : .8); } return k; }
