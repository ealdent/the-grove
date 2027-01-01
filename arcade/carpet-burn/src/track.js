// A track is a carpet laid through a house. Zones say how the floor turns, drops and rolls; everything else
// (physics, dirt, props, walls) lives in track space: s metres along, t metres to the right, h metres off the carpet.
import * as T from 'three';
import { clamp, lerp, sstep, DEG } from './util.js';

const DS = 0.1, BACK = 1.8, DARK = .9;
export class Track {
  // round: the last room opens into a short dark hatch with a rubber flap, and so does the first. Both flaps are the same flap: whoever pushes through one comes out of the other.
  constructor(zones, round = false) {
    this.zones = []; let L = 0; const H = { name: 'The hatch', shell: 'hatch', w: 1.2, ceil: 1.25, decor: [], hatch: 1, door: { w: 1.02, h: 1.1 } };
    if (round) zones = [{ ...H, path: [[BACK + 1.6]] }, ...zones.slice(0, -1), { ...zones.at(-1), door: H.door }, { ...H, path: [[2 + DARK]], hatch: 2 }];
    for (const z of zones) { const len = z.path.reduce((a, p) => a + p[0], 0); this.zones.push({ ...z, s0: L, s1: L + len, len, i: this.zones.length - (round ? 1 : 0) }); L += len; }
    this.loop = round; this.s0 = round ? BACK + 1.6 : 0; this.s1 = round ? L - 2 - DARK : L; this.flapIn = BACK; this.flapOut = L - DARK; this.lap = round ? this.flapOut - this.flapIn : 1e9; // where the rooms begin and end; once round, in metres
    this.length = L; const n = this.n = Math.ceil(L / DS) + 1;
    const yawRate = new Float64Array(n), slope = new Float64Array(n), roll = new Float64Array(n);
    let rollAt = 0, seg0 = 0;
    for (const z of this.zones) for (const [len, turn = 0, rise = 0, dRoll = 0, pitch = null] of z.path) {
      const i0 = Math.round(seg0 / DS), i1 = Math.min(n, Math.round((seg0 + len) / DS));
      for (let i = i0; i < i1; i++) { yawRate[i] = turn * DEG / len; slope[i] = pitch !== null ? pitch * DEG : Math.asin(clamp(rise / len, -.95, .95)); roll[i] = rollAt + dRoll * DEG * sstep(0, 1, (i - i0) / Math.max(1, i1 - i0)); }
      rollAt += dRoll * DEG; seg0 += len;
    }
    roll[n - 1] = roll[n - 2]; slope[n - 1] = slope[n - 2];
    const blur = (a, m) => { const r = Math.round(m / DS / 2); if (r < 1) return a; const o = new Float64Array(n); let acc = 0; for (let i = -r; i <= r; i++) acc += a[clamp(i, 0, n - 1)]; for (let i = 0; i < n; i++) { o[i] = acc / (2 * r + 1); acc += a[Math.min(n - 1, i + r + 1)] - a[Math.max(0, i - r)]; } return o; };
    const kY = blur(blur(yawRate, 1.6), 1.6), sl = blur(blur(slope, 1.0), .8);
    // loops: a zone may add a full pitch revolution on top of the slope
    const loop = new Float64Array(n); for (const z of this.zones) if (z.loop) { const [a, b] = z.loop, i0 = Math.round((z.s0 + a) / DS), i1 = Math.round((z.s0 + b) / DS); for (let i = i0; i < n; i++) loop[i] += i >= i1 ? 2 * Math.PI : 2 * Math.PI * (u => u * u * (3 - 2 * u) * .35 + u * .65)((i - i0) / (i1 - i0)); }
    this.p = new Float32Array(n * 3); this.T = new Float32Array(n * 3); this.R = new Float32Array(n * 3); this.U = new Float32Array(n * 3); this.kt = new Float32Array(n); this.kn = new Float32Array(n);
    const beta = new Float64Array(n); for (const z of this.zones) if (z.loop) { const [a, b, shift = 4.9] = z.loop, B = Math.asin(shift / (b - a) / .86); for (let i = 0; i < n; i++) { const u = (i * DS - z.s0 - a) / (b - a); if (u > 0 && u < 1) beta[i] = B * sstep(0, .14, u) * sstep(1, .86, u); } } // loops corkscrew sideways so the way out misses the way in
    let th = 0; const P = new T.Vector3(), t = new T.Vector3(), r = new T.Vector3(), u = new T.Vector3(), q = new T.Quaternion();
    for (let i = 0; i < n; i++) {
      const s = sl[i] + loop[i]; t.set(Math.sin(-th) * Math.cos(s), Math.sin(s), Math.cos(th) * Math.cos(s)); r.set(-Math.cos(th), 0, Math.sin(-th)); u.crossVectors(r, t).normalize();
      if (roll[i]) { q.setFromAxisAngle(t, roll[i]); r.applyQuaternion(q); u.applyQuaternion(q); }
      if (beta[i]) { const c = Math.cos(beta[i]), b = Math.sin(beta[i]), ox = t.clone(); t.multiplyScalar(c).addScaledVector(r, b); r.multiplyScalar(c).addScaledVector(ox, -b); }
      P.toArray(this.p, i * 3); t.toArray(this.T, i * 3); r.toArray(this.R, i * 3); u.toArray(this.U, i * 3); P.addScaledVector(t, DS); th += kY[i] * DS;
    }
    const d = new T.Vector3(), a = new T.Vector3(); // curvature in the carpet's own plane, measured from the frames
    for (let i = 0; i < n; i++) { const j = Math.min(n - 2, i); d.fromArray(this.T, (j + 1) * 3).sub(a.fromArray(this.T, j * 3)).divideScalar(DS); this.kt[i] = d.dot(a.fromArray(this.R, j * 3)); this.kn[i] = d.dot(a.fromArray(this.U, j * 3)); }
    this.bumps = []; this.bucket = Array.from({ length: Math.ceil(L) + 1 }, () => []);
  }
  zoneAt(s) { const Z = this.zones; let a = 0, b = Z.length - 1; while (a < b) { const m = (a + b) >> 1; if (s >= Z[m].s1) a = m + 1; else b = m; } return Z[a]; }
  halfWidth(s) { return this.zoneAt(s).w; }
  // the short way round from a to b, in metres, and the copy of s that is nearest to a
  rel(a, b) { if (!this.loop) return b - a; const L = this.lap; let d = (b - a) % L; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; return d; }
  _v(arr, s, out) { const x = clamp(s / DS, 0, this.n - 1.001), i = x | 0, f = x - i, k = i * 3; return out.set(lerp(arr[k], arr[k + 3], f), lerp(arr[k + 1], arr[k + 4], f), lerp(arr[k + 2], arr[k + 5], f)); }
  _s(arr, s) { const x = clamp(s / DS, 0, this.n - 1.001), i = x | 0; return lerp(arr[i], arr[i + 1], x - i); }
  curv(s) { return this._s(this.kt, s); }
  curvN(s) { return this._s(this.kn, s); }
  frame(s, f) { this._v(this.T, s, f.T).normalize(); this._v(this.R, s, f.R).normalize(); this._v(this.U, s, f.U).normalize(); this._v(this.p, s, f.P); return f; }
  // --- relief: {s0,s1,t0,t1,f(u,v) -> metres}. u,v in 0..1 across the patch
  addBump(b) { this.bumps.push(b); for (let i = Math.max(0, Math.floor(b.s0)); i <= Math.min(this.bucket.length - 1, Math.floor(b.s1)); i++) this.bucket[i].push(b); return b; }
  ground(s, t) { const l = this.bucket[clamp(Math.floor(s), 0, this.bucket.length - 1)]; let g = 0; for (const b of l) if (s >= b.s0 && s <= b.s1 && t >= b.t0 && t <= b.t1) g += b.f((s - b.s0) / (b.s1 - b.s0), (t - b.t0) / (b.t1 - b.t0)); return g; }
  slopeS(s, t) { return (this.ground(s + .03, t) - this.ground(s - .03, t)) / .06; }
  slopeT(s, t) { return (this.ground(s, t + .03) - this.ground(s, t - .03)) / .06; }
  // world position of (s,t,h); h is above the relief unless raw
  point(s, t, h, out, raw = false) { const f = this.frame(s, F0); return out.copy(f.P).addScaledVector(f.R, t).addScaledVector(f.U, h + (raw ? 0 : this.ground(s, t))); }
  // matrix for a model that faces +Z, turned psi to the right of the track direction
  matrix(s, t, h, psi, out, { raw = false, pitch = 0, roll = 0, scale = 1 } = {}) {
    const f = this.frame(s, F0), c = Math.cos(psi), n = Math.sin(psi);
    Z.copy(f.T).multiplyScalar(c).addScaledVector(f.R, n); Y.copy(f.U); X.crossVectors(Y, Z);
    out.makeBasis(X, Y, Z); if (pitch || roll) { E.set(pitch, 0, roll); out.multiply(M.makeRotationFromEuler(E)); }
    if (scale !== 1) out.scale(V.set(scale, scale, scale));
    V.copy(f.P).addScaledVector(f.R, t).addScaledVector(f.U, h + (raw ? 0 : this.ground(s, t))); return out.setPosition(V);
  }
  // does the floor plan run into itself? returns offending pairs
  overlaps(clear = 2.6) { const out = [], st = 8; for (let i = 0; i < this.n; i += st) for (let j = i + 160; j < this.n; j += st) { const dy = Math.abs(this.p[i * 3 + 1] - this.p[j * 3 + 1]); if (dy > clear) continue; const d = Math.hypot(this.p[i * 3] - this.p[j * 3], this.p[i * 3 + 2] - this.p[j * 3 + 2]); const need = this.halfWidth(i * DS) + this.halfWidth(j * DS) + .25; if (d < need) out.push([+(i * DS).toFixed(1), +(j * DS).toFixed(1), +d.toFixed(2), +need.toFixed(2)]); } return out; }
}
export const newFrame = () => ({ P: new T.Vector3(), T: new T.Vector3(), R: new T.Vector3(), U: new T.Vector3() });
const QA = new T.Vector3(), QB = new T.Vector3(), F0 = newFrame(), X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(), V = new T.Vector3(), E = new T.Euler(), M = new T.Matrix4();

// ---- geometry collector: one mesh per material per stretch of track, so culling works
export class Builder {
  constructor(track) { this.track = track; this.b = new Map(); }
  bucket(mat, s) { const k = mat.uuid + '|' + Math.floor(s / 12); let g = this.b.get(k); if (!g) this.b.set(k, g = { mat, pos: [], nrm: [], uv: [], idx: [] }); return g; }
  quad(mat, s, A, B, C, D, n, uv) { const g = this.bucket(mat, s), i = g.pos.length / 3; for (const p of [A, B, C, D]) g.pos.push(p.x, p.y, p.z); for (let k = 0; k < 4; k++) g.nrm.push(n.x, n.y, n.z); g.uv.push(...uv); QA.copy(B).sub(A); QB.copy(D).sub(A); if (QA.cross(QB).dot(n) >= 0) g.idx.push(i, i + 1, i + 2, i, i + 2, i + 3); else g.idx.push(i, i + 2, i + 1, i, i + 3, i + 2); }
  // sweep a cross-section [[t, y], ...] along the track; side flips it. Faces the inside of the corridor.
  sweep(mat, s0, s1, prof, { step = .3, uvScale = 1, side = 1, tFn = null, smooth = false, vAcross = true, raw = true, flip = false } = {}) {
    const n = Math.max(1, Math.ceil((s1 - s0) / step)), tr = this.track, f = [newFrame(), newFrame()]; const P = [0, 1, 2, 3].map(() => new T.Vector3()), N = new T.Vector3();
    let acc = 0; const vs = prof.map((p, i) => { if (i) acc += Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]); return acc; });
    for (let i = 0; i < n; i++) { const a = lerp(s0, s1, i / n), b = lerp(s0, s1, (i + 1) / n); tr.frame(a, f[0]); tr.frame(b, f[1]);
      for (let j = 0; j < prof.length - 1; j++) { const [t0, y0] = prof[j], [t1, y1] = prof[j + 1]; const wa = tFn ? tFn(a) : 0, wb = tFn ? tFn(b) : 0;
        const at = (o, fr, t, y, w, s) => o.copy(fr.P).addScaledVector(fr.R, side * (t + w)).addScaledVector(fr.U, y + (raw ? 0 : tr.ground(s, side * (t + w))));
        at(P[0], f[0], t0, y0, wa, a); at(P[1], f[1], t0, y0, wb, b); at(P[2], f[1], t1, y1, wb, b); at(P[3], f[0], t1, y1, wa, a);
        const dt = t1 - t0, dy = y1 - y0, l = Math.hypot(dt, dy) || 1; N.copy(f[0].R).multiplyScalar(side * -dy / l).addScaledVector(f[0].U, dt / l); if (flip) N.negate();
        const uv = vAcross ? [a / uvScale, vs[j] / uvScale, b / uvScale, vs[j] / uvScale, b / uvScale, vs[j + 1] / uvScale, a / uvScale, vs[j + 1] / uvScale] : [vs[j] / uvScale, a / uvScale, vs[j] / uvScale, b / uvScale, vs[j + 1] / uvScale, b / uvScale, vs[j + 1] / uvScale, a / uvScale];
        const e1 = V.copy(P[1]).sub(P[0]), cr = X.crossVectors(e1, Y.copy(P[3]).sub(P[0])); if (tFn && cr.lengthSq() > 1e-12) { const o = cr.dot(N) < 0 ? -1 : 1; N.copy(cr).normalize().multiplyScalar(o); } if (cr.dot(N) >= 0) this.quad(mat, a, P[0], P[1], P[2], P[3], N, uv); else this.quad(mat, a, P[3], P[2], P[1], P[0], N, [uv[6], uv[7], uv[4], uv[5], uv[2], uv[3], uv[0], uv[1]]); } } }
  // a box in track space centred at (s,t), from y0 to y1
  box(mat, s, t, hs, ht, y0, y1, { psi = 0, uvScale = 1, raw = true } = {}) {
    const m = this.track.matrix(s, t, 0, psi, new T.Matrix4(), { raw }), c = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(m), d = (x, y, z) => new T.Vector3(x, y, z).transformDirection(m); const h = y1 - y0, u = uvScale;
    const F = (A, B, C, D, n, w, hh) => this.quad(mat, s, A, B, C, D, n, [0, 0, w / u, 0, w / u, hh / u, 0, hh / u]);
    F(c(-ht, y0, hs), c(ht, y0, hs), c(ht, y1, hs), c(-ht, y1, hs), d(0, 0, 1), 2 * ht, h); F(c(ht, y0, -hs), c(-ht, y0, -hs), c(-ht, y1, -hs), c(ht, y1, -hs), d(0, 0, -1), 2 * ht, h);
    F(c(ht, y0, hs), c(ht, y0, -hs), c(ht, y1, -hs), c(ht, y1, hs), d(1, 0, 0), 2 * hs, h); F(c(-ht, y0, -hs), c(-ht, y0, hs), c(-ht, y1, hs), c(-ht, y1, -hs), d(-1, 0, 0), 2 * hs, h);
    F(c(-ht, y1, hs), c(ht, y1, hs), c(ht, y1, -hs), c(-ht, y1, -hs), d(0, 1, 0), 2 * ht, 2 * hs); F(c(-ht, y0, -hs), c(ht, y0, -hs), c(ht, y0, hs), c(-ht, y0, hs), d(0, -1, 0), 2 * ht, 2 * hs); }
  build(parent, { cast = true, receive = true } = {}) { for (const g of this.b.values()) { const G = new T.BufferGeometry(); G.setAttribute('position', new T.Float32BufferAttribute(g.pos, 3)); G.setAttribute('normal', new T.Float32BufferAttribute(g.nrm, 3)); G.setAttribute('uv', new T.Float32BufferAttribute(g.uv, 2)); G.setIndex(g.idx); const m = new T.Mesh(G, g.mat); m.castShadow = cast && !g.mat.userData.noCast; m.receiveShadow = receive; m.matrixAutoUpdate = false; parent.add(m); } this.b.clear(); }
}
