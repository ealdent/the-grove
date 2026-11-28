import * as THREE from 'three';
import { createBotanicalLeafMaterial } from './realism-botany.js';
import { getWoodlandGroundHeight } from './realism-terrain.js';

// Dense, closed woodland understory in eight spatial sections surrounding the
// entire greenhouse. Attach to the same untransformed scene as the terrain.
// Three opaque buffers per section keep culling local and beauty draws at 24.
// Photographed surface maps are shared with botany (Potted Plant 02, CC0;
// assets/botany/potted-plant-02/README.md). Their owner remains realism-botany.
// Await that module's texturesReady() before profiling. No animation tick,
// extra image downloads, alpha silhouettes, shader hooks or shadow casters.
const TAU = Math.PI * 2;
const GREENS = [0x697c43, 0x77864a, 0x819456, 0x5f733e].map(hex => {
    const c = new THREE.Color(hex);
    return [c.r, c.g, c.b];
});
const BROWNS = [0x796043, 0x8b704b, 0x61513b, 0x9a8157].map(hex => {
    const c = new THREE.Color(hex);
    return [c.r, c.g, c.b];
});
const STEM = (() => { const c = new THREE.Color(0x656345); return [c.r, c.g, c.b]; })();
const TWIG = (() => { const c = new THREE.Color(0x635441); return [c.r, c.g, c.b]; })();

function randomSource(seed) {
    let state = seed >>> 0;
    return () => {
        state += 0x6d2b79f5;
        let n = Math.imul(state ^ (state >>> 15), state | 1);
        n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
}

// Precomputed circle trig tables for tube sides (3..7).
const TUBE_CIRCLE = new Map();
function tubeCircle(sides) {
    let entry = TUBE_CIRCLE.get(sides);
    if (entry) return entry;
    const cos = new Float64Array(sides);
    const sin = new Float64Array(sides);
    const u = new Float64Array(sides);
    for (let s = 0; s < sides; s++) {
        const angle = s / sides * TAU;
        cos[s] = Math.cos(angle);
        sin[s] = Math.sin(angle);
        u[s] = s / sides;
    }
    entry = { cos, sin, u };
    TUBE_CIRCLE.set(sides, entry);
    return entry;
}

// One pre-sized growable typed-array buffer per category/bank. Upper/lower leaf
// surfaces have separate normals at shared physical margins; every blade is a
// closed outward-wound manifold. Vertex normals and bounds are computed inline
// over flat Float32Arrays without BufferGeometry.computeVertexNormals().
class Writer {
    constructor(initialVerts = 8192, initialIndices = 24576) {
        this.posCap = initialVerts * 3;
        this.idxCap = initialIndices;
        this.positions = new Float32Array(this.posCap);
        this.colors = new Float32Array(this.posCap);
        this.uvs = new Float32Array(initialVerts * 2);
        this.indices = new Uint32Array(this.idxCap);
        this.vertCount = 0;
        this.idxCount = 0;
        this.minX = Infinity; this.minY = Infinity; this.minZ = Infinity;
        this.maxX = -Infinity; this.maxY = -Infinity; this.maxZ = -Infinity;
    }

    ensureVerts(extra) {
        const needed = (this.vertCount + extra) * 3;
        if (needed <= this.posCap) return;
        let cap = this.posCap;
        while (cap < needed) cap *= 2;
        const pos = new Float32Array(cap);
        pos.set(this.positions.subarray(0, this.vertCount * 3));
        this.positions = pos;
        const col = new Float32Array(cap);
        col.set(this.colors.subarray(0, this.vertCount * 3));
        this.colors = col;
        const uv = new Float32Array((cap / 3) * 2);
        uv.set(this.uvs.subarray(0, this.vertCount * 2));
        this.uvs = uv;
        this.posCap = cap;
    }

    ensureIndices(extra) {
        const needed = this.idxCount + extra;
        if (needed <= this.idxCap) return;
        let cap = this.idxCap;
        while (cap < needed) cap *= 2;
        const idx = new Uint32Array(cap);
        idx.set(this.indices.subarray(0, this.idxCount));
        this.indices = idx;
        this.idxCap = cap;
    }

    // Emit a closed leaf blade directly into flat typed arrays (zero Vector3/Color allocs).
    leaf(bx, by, bz, dx, dy, dz, nx, ny, nz, width, length, rings, rgb, curl = .015, onGround = false, followsBank = false, sword = false) {
        const invD = 1 / (Math.hypot(dx, dy, dz) || 1);
        const alx = dx * invD, aly = dy * invD, alz = dz * invD;
        let acx = aly * nz - alz * ny;
        let acy = alz * nx - alx * nz;
        let acz = alx * ny - aly * nx;
        const invAc = 1 / (Math.hypot(acx, acy, acz) || 1);
        acx *= invAc; acy *= invAc; acz *= invAc;
        let frx = acy * alz - acz * aly;
        let fry = acz * alx - acx * alz;
        let frz = acx * aly - acy * alx;
        const invFr = 1 / (Math.hypot(frx, fry, frz) || 1);
        frx *= invFr; fry *= invFr; frz *= invFr;

        const thickness = width * .004 < .00035 ? width * .004 : .00035;
        const baseHeight = followsBank ? getWoodlandGroundHeight(bx, bz) : 0;
        const c0 = rgb[0], c1 = rgb[1], c2 = rgb[2];

        const vertsPerSide = 2 + rings * 3;
        const trisPerSide = 4 * rings;
        this.ensureVerts(vertsPerSide * 2);
        this.ensureIndices(trisPerSide * 6);

        const pos = this.positions, col = this.colors, uv = this.uvs, idx = this.indices;
        let v = this.vertCount, ic = this.idxCount;
        let minX = this.minX, minY = this.minY, minZ = this.minZ;
        let maxX = this.maxX, maxY = this.maxY, maxZ = this.maxZ;

        // Specialized ultra-fast path for rings === 1 (8-tri closed blades & sword pinnae).
        if (rings === 1) {
            const tMid = sword ? .38 : .5;
            const span = Math.sin(Math.PI * tMid);
            const profile = sword
                ? Math.pow(span, .65) * (1.18 - .48 * tMid)
                : Math.pow(span, .8);
            const half = width * .5 * profile;
            const acrossScale = half * (1 + .08 * Math.sin(tMid * 9));
            const midFrontBase = length * (.055 * span + curl * tMid * tMid);
            const midFrontEdge = midFrontBase - half * .12;
            const midThick = thickness * span;
            const tipFront = length * curl;

            // Compute shared margin coordinates once for both upper and lower surfaces.
            // 0: base (t=0, x=0)
            const p0x = bx, p0z = bz;
            const p0y = by + (onGround ? getWoodlandGroundHeight(p0x, p0z)
                : followsBank ? getWoodlandGroundHeight(p0x, p0z) - baseHeight : 0);

            // Mid centerline
            const mcx = bx + alx * (length * tMid);
            const mcy = by + aly * (length * tMid);
            const mcz = bz + alz * (length * tMid);

            // 1: left margin (t=tMid, x=-1)
            const p1x = mcx - acx * acrossScale + frx * midFrontEdge;
            const p1z = mcz - acz * acrossScale + frz * midFrontEdge;
            const p1y = mcy - acy * acrossScale + fry * midFrontEdge
                + (onGround ? getWoodlandGroundHeight(p1x, p1z)
                    : followsBank ? getWoodlandGroundHeight(p1x, p1z) - baseHeight : 0);

            // 3: right margin (t=tMid, x=+1)
            const p3x = mcx + acx * acrossScale + frx * midFrontEdge;
            const p3z = mcz + acz * acrossScale + frz * midFrontEdge;
            const p3y = mcy + acy * acrossScale + fry * midFrontEdge
                + (onGround ? getWoodlandGroundHeight(p3x, p3z)
                    : followsBank ? getWoodlandGroundHeight(p3x, p3z) - baseHeight : 0);

            // 2u / 2l: upper/lower midrib ridge (t=tMid, x=0)
            const p2ux = mcx + frx * (midFrontBase + midThick);
            const p2uz = mcz + frz * (midFrontBase + midThick);
            const p2uy = mcy + fry * (midFrontBase + midThick)
                + (onGround ? getWoodlandGroundHeight(p2ux, p2uz)
                    : followsBank ? getWoodlandGroundHeight(p2ux, p2uz) - baseHeight : 0);

            const p2lx = mcx + frx * (midFrontBase - midThick);
            const p2lz = mcz + frz * (midFrontBase - midThick);
            const p2ly = mcy + fry * (midFrontBase - midThick)
                + (onGround ? getWoodlandGroundHeight(p2lx, p2lz)
                    : followsBank ? getWoodlandGroundHeight(p2lx, p2lz) - baseHeight : 0);

            // 4: tip (t=1, x=0)
            const p4x = bx + alx * length + frx * tipFront;
            const p4z = bz + alz * length + frz * tipFront;
            const p4y = by + aly * length + fry * tipFront
                + (onGround ? getWoodlandGroundHeight(p4x, p4z)
                    : followsBank ? getWoodlandGroundHeight(p4x, p4z) - baseHeight : 0);

            const uLeft = sword ? .30 : 0;
            const uRight = sword ? .70 : 1;

            // Upper 5 vertices: base, left, ridge, right, tip
            const uBase = v;
            let p3 = v * 3, p2 = v * 2;
            pos[p3] = p0x; pos[p3 + 1] = p0y; pos[p3 + 2] = p0z;
            col[p3] = c0; col[p3 + 1] = c1; col[p3 + 2] = c2;
            uv[p2] = .5; uv[p2 + 1] = 0;

            pos[p3 + 3] = p1x; pos[p3 + 4] = p1y; pos[p3 + 5] = p1z;
            col[p3 + 3] = c0; col[p3 + 4] = c1; col[p3 + 5] = c2;
            uv[p2 + 2] = uLeft; uv[p2 + 3] = tMid;

            pos[p3 + 6] = p2ux; pos[p3 + 7] = p2uy; pos[p3 + 8] = p2uz;
            col[p3 + 6] = c0; col[p3 + 7] = c1; col[p3 + 8] = c2;
            uv[p2 + 4] = .5; uv[p2 + 5] = tMid;

            pos[p3 + 9] = p3x; pos[p3 + 10] = p3y; pos[p3 + 11] = p3z;
            col[p3 + 9] = c0; col[p3 + 10] = c1; col[p3 + 11] = c2;
            uv[p2 + 6] = uRight; uv[p2 + 7] = tMid;

            pos[p3 + 12] = p4x; pos[p3 + 13] = p4y; pos[p3 + 14] = p4z;
            col[p3 + 12] = c0; col[p3 + 13] = c1; col[p3 + 14] = c2;
            uv[p2 + 8] = .5; uv[p2 + 9] = 1;
            v += 5;

            // Lower 5 vertices (92% underside tint)
            const lBase = v;
            const lc0 = c0 * .92, lc1 = c1 * .92, lc2 = c2 * .92;
            p3 = v * 3; p2 = v * 2;
            pos[p3] = p0x; pos[p3 + 1] = p0y; pos[p3 + 2] = p0z;
            col[p3] = lc0; col[p3 + 1] = lc1; col[p3 + 2] = lc2;
            uv[p2] = .5; uv[p2 + 1] = 0;

            pos[p3 + 3] = p1x; pos[p3 + 4] = p1y; pos[p3 + 5] = p1z;
            col[p3 + 3] = lc0; col[p3 + 4] = lc1; col[p3 + 5] = lc2;
            uv[p2 + 2] = uLeft; uv[p2 + 3] = tMid;

            pos[p3 + 6] = p2lx; pos[p3 + 7] = p2ly; pos[p3 + 8] = p2lz;
            col[p3 + 6] = lc0; col[p3 + 7] = lc1; col[p3 + 8] = lc2;
            uv[p2 + 4] = .5; uv[p2 + 5] = tMid;

            pos[p3 + 9] = p3x; pos[p3 + 10] = p3y; pos[p3 + 11] = p3z;
            col[p3 + 9] = lc0; col[p3 + 10] = lc1; col[p3 + 11] = lc2;
            uv[p2 + 6] = uRight; uv[p2 + 7] = tMid;

            pos[p3 + 12] = p4x; pos[p3 + 13] = p4y; pos[p3 + 14] = p4z;
            col[p3 + 12] = lc0; col[p3 + 13] = lc1; col[p3 + 14] = lc2;
            uv[p2 + 8] = .5; uv[p2 + 9] = 1;
            v += 5;

            // 4 upper tris + 4 lower tris
            idx[ic++] = uBase; idx[ic++] = uBase + 2; idx[ic++] = uBase + 1;
            idx[ic++] = uBase; idx[ic++] = uBase + 3; idx[ic++] = uBase + 2;
            idx[ic++] = uBase + 4; idx[ic++] = uBase + 1; idx[ic++] = uBase + 2;
            idx[ic++] = uBase + 4; idx[ic++] = uBase + 2; idx[ic++] = uBase + 3;

            idx[ic++] = lBase; idx[ic++] = lBase + 1; idx[ic++] = lBase + 2;
            idx[ic++] = lBase; idx[ic++] = lBase + 2; idx[ic++] = lBase + 3;
            idx[ic++] = lBase + 4; idx[ic++] = lBase + 2; idx[ic++] = lBase + 1;
            idx[ic++] = lBase + 4; idx[ic++] = lBase + 3; idx[ic++] = lBase + 2;

            // Update bounds
            if (p0x < minX) minX = p0x; if (p0x > maxX) maxX = p0x;
            if (p0y < minY) minY = p0y; if (p0y > maxY) maxY = p0y;
            if (p0z < minZ) minZ = p0z; if (p0z > maxZ) maxZ = p0z;
            if (p1x < minX) minX = p1x; if (p1x > maxX) maxX = p1x;
            if (p1y < minY) minY = p1y; if (p1y > maxY) maxY = p1y;
            if (p1z < minZ) minZ = p1z; if (p1z > maxZ) maxZ = p1z;
            if (p2ux < minX) minX = p2ux; if (p2ux > maxX) maxX = p2ux;
            if (p2uy < minY) minY = p2uy; if (p2uy > maxY) maxY = p2uy;
            if (p2uz < minZ) minZ = p2uz; if (p2uz > maxZ) maxZ = p2uz;
            if (p2lx < minX) minX = p2lx; if (p2lx > maxX) maxX = p2lx;
            if (p2ly < minY) minY = p2ly; if (p2ly > maxY) maxY = p2ly;
            if (p2lz < minZ) minZ = p2lz; if (p2lz > maxZ) maxZ = p2lz;
            if (p3x < minX) minX = p3x; if (p3x > maxX) maxX = p3x;
            if (p3y < minY) minY = p3y; if (p3y > maxY) maxY = p3y;
            if (p3z < minZ) minZ = p3z; if (p3z > maxZ) maxZ = p3z;
            if (p4x < minX) minX = p4x; if (p4x > maxX) maxX = p4x;
            if (p4y < minY) minY = p4y; if (p4y > maxY) maxY = p4y;
            if (p4z < minZ) minZ = p4z; if (p4z > maxZ) maxZ = p4z;

            this.vertCount = v; this.idxCount = ic;
            this.minX = minX; this.minY = minY; this.minZ = minZ;
            this.maxX = maxX; this.maxY = maxY; this.maxZ = maxZ;
            return;
        }

        // Multi-ring path (used for broad bramble & ground-cover leaves).
        for (let side = 0; side < 2; side++) {
            const upper = side === 0;
            const sc0 = upper ? c0 : c0 * .92;
            const sc1 = upper ? c1 : c1 * .92;
            const sc2 = upper ? c2 : c2 * .92;
            const sign = upper ? 1 : -1;
            const sideBase = v;

            const pushV = (t, x) => {
                const span = Math.sin(Math.PI * t);
                const profile = sword ? Math.pow(span > 0 ? span : 0, .65) * (1.18 - .48 * t)
                    : Math.pow(span > 0 ? span : 0, .8);
                const half = width * .5 * profile;
                const acOff = x * half * (1 + .08 * Math.sin(t * 9));
                const frOff = length * (.055 * span + curl * t * t)
                    - half * .12 * x * x + sign * thickness * (1 - (x < 0 ? -x : x)) * span;
                const px = bx + alx * (length * t) + acx * acOff + frx * frOff;
                let py = by + aly * (length * t) + acy * acOff + fry * frOff;
                const pz = bz + alz * (length * t) + acz * acOff + frz * frOff;
                if (onGround) py += getWoodlandGroundHeight(px, pz);
                else if (followsBank) py += getWoodlandGroundHeight(px, pz) - baseHeight;
                const p3 = v * 3, p2 = v * 2;
                pos[p3] = px; pos[p3 + 1] = py; pos[p3 + 2] = pz;
                col[p3] = sc0; col[p3 + 1] = sc1; col[p3 + 2] = sc2;
                uv[p2] = sword ? .5 + x * .20 : (x + 1) * .5;
                uv[p2 + 1] = t;
                if (px < minX) minX = px; if (px > maxX) maxX = px;
                if (py < minY) minY = py; if (py > maxY) maxY = py;
                if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
                return v++;
            };

            const baseId = pushV(0, 0);
            for (let row = 1; row <= rings; row++) {
                const t = row / (rings + 1);
                pushV(t, -1); pushV(t, 0); pushV(t, 1);
            }
            const tip = pushV(1, 0);
            const r0 = sideBase + 1;
            if (upper) {
                idx[ic++] = baseId; idx[ic++] = r0 + 1; idx[ic++] = r0;
                idx[ic++] = baseId; idx[ic++] = r0 + 2; idx[ic++] = r0 + 1;
                for (let row = 0; row < rings - 1; row++) {
                    const rb = r0 + row * 3;
                    idx[ic++] = rb; idx[ic++] = rb + 1; idx[ic++] = rb + 4;
                    idx[ic++] = rb; idx[ic++] = rb + 4; idx[ic++] = rb + 3;
                    idx[ic++] = rb + 1; idx[ic++] = rb + 2; idx[ic++] = rb + 5;
                    idx[ic++] = rb + 1; idx[ic++] = rb + 5; idx[ic++] = rb + 4;
                }
                const last = r0 + (rings - 1) * 3;
                idx[ic++] = tip; idx[ic++] = last; idx[ic++] = last + 1;
                idx[ic++] = tip; idx[ic++] = last + 1; idx[ic++] = last + 2;
            } else {
                idx[ic++] = baseId; idx[ic++] = r0; idx[ic++] = r0 + 1;
                idx[ic++] = baseId; idx[ic++] = r0 + 1; idx[ic++] = r0 + 2;
                for (let row = 0; row < rings - 1; row++) {
                    const rb = r0 + row * 3;
                    idx[ic++] = rb; idx[ic++] = rb + 4; idx[ic++] = rb + 1;
                    idx[ic++] = rb; idx[ic++] = rb + 3; idx[ic++] = rb + 4;
                    idx[ic++] = rb + 1; idx[ic++] = rb + 5; idx[ic++] = rb + 2;
                    idx[ic++] = rb + 1; idx[ic++] = rb + 4; idx[ic++] = rb + 5;
                }
                const last = r0 + (rings - 1) * 3;
                idx[ic++] = tip; idx[ic++] = last + 1; idx[ic++] = last;
                idx[ic++] = tip; idx[ic++] = last + 2; idx[ic++] = last + 1;
            }
        }
        this.vertCount = v; this.idxCount = ic;
        this.minX = minX; this.minY = minY; this.minZ = minZ;
        this.maxX = maxX; this.maxY = maxY; this.maxZ = maxZ;
    }

    // Zero-allocation tapered closed tube from flat xyz polyline buffer.
    tubeFlat(pts, count, radius, endRadius, rgb, sides = 5) {
        this.ensureVerts(count * sides + 2);
        this.ensureIndices((count - 1) * sides * 6 + sides * 6);
        const first = this.vertCount;
        const pos = this.positions, col = this.colors, uv = this.uvs, idx = this.indices;
        const circle = tubeCircle(sides);
        const cCos = circle.cos, cSin = circle.sin, cU = circle.u;
        const c0 = rgb[0], c1 = rgb[1], c2 = rgb[2];
        let v = first, ic = this.idxCount;
        let minX = this.minX, minY = this.minY, minZ = this.minZ;
        let maxX = this.maxX, maxY = this.maxY, maxZ = this.maxZ;
        const invSegs = 1 / (count - 1);

        for (let i = 0; i < count; i++) {
            const oPrev = (i > 0 ? i - 1 : 0) * 3;
            const oNext = (i < count - 1 ? i + 1 : count - 1) * 3;
            let tx = pts[oNext] - pts[oPrev];
            let ty = pts[oNext + 1] - pts[oPrev + 1];
            let tz = pts[oNext + 2] - pts[oPrev + 2];
            const invT = 1 / (Math.hypot(tx, ty, tz) || 1);
            tx *= invT; ty *= invT; tz *= invT;
            let ux, uy, uz;
            if (Math.abs(ty) > .9) {
                // cross(tangent, (1, 0, 0)) = (0, tz, -ty)
                ux = 0; uy = tz; uz = -ty;
            } else {
                // cross(tangent, (0, 1, 0)) = (-tz, 0, tx)
                ux = -tz; uy = 0; uz = tx;
            }
            const invU = 1 / (Math.hypot(ux, uy, uz) || 1);
            ux *= invU; uy *= invU; uz *= invU;
            // v = cross(tangent, u)
            const vx = ty * uz - tz * uy;
            const vy = tz * ux - tx * uz;
            const vz = tx * uy - ty * ux;
            const r = radius + (endRadius - radius) * (i * invSegs);
            const oCur = i * 3;
            const cx = pts[oCur], cy = pts[oCur + 1], cz = pts[oCur + 2];
            for (let s = 0; s < sides; s++) {
                const rc = cCos[s] * r, rs = cSin[s] * r;
                const px = cx + ux * rc + vx * rs;
                const py = cy + uy * rc + vy * rs;
                const pz = cz + uz * rc + vz * rs;
                const p3 = v * 3, p2 = v * 2;
                pos[p3] = px; pos[p3 + 1] = py; pos[p3 + 2] = pz;
                col[p3] = c0; col[p3 + 1] = c1; col[p3 + 2] = c2;
                uv[p2] = cU[s]; uv[p2 + 1] = i;
                if (px < minX) minX = px; if (px > maxX) maxX = px;
                if (py < minY) minY = py; if (py > maxY) maxY = py;
                if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
                v++;
            }
        }
        for (let i = 0; i < count - 1; i++) {
            const r0 = first + i * sides;
            const r1 = r0 + sides;
            for (let j = 0; j < sides; j++) {
                const k = j + 1 < sides ? j + 1 : 0;
                idx[ic++] = r0 + j; idx[ic++] = r0 + k; idx[ic++] = r1 + j;
                idx[ic++] = r0 + k; idx[ic++] = r1 + k; idx[ic++] = r1 + j;
            }
        }
        const cap0 = v++;
        {
            const p3 = cap0 * 3, p2 = cap0 * 2;
            const px = pts[0], py = pts[1], pz = pts[2];
            pos[p3] = px; pos[p3 + 1] = py; pos[p3 + 2] = pz;
            col[p3] = c0; col[p3 + 1] = c1; col[p3 + 2] = c2;
            uv[p2] = 0; uv[p2 + 1] = 0;
            if (px < minX) minX = px; if (px > maxX) maxX = px;
            if (py < minY) minY = py; if (py > maxY) maxY = py;
            if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
        }
        const cap1 = v++;
        {
            const lastOff = (count - 1) * 3;
            const p3 = cap1 * 3, p2 = cap1 * 2;
            const px = pts[lastOff], py = pts[lastOff + 1], pz = pts[lastOff + 2];
            pos[p3] = px; pos[p3 + 1] = py; pos[p3 + 2] = pz;
            col[p3] = c0; col[p3 + 1] = c1; col[p3 + 2] = c2;
            uv[p2] = 0; uv[p2 + 1] = 0;
            if (px < minX) minX = px; if (px > maxX) maxX = px;
            if (py < minY) minY = py; if (py > maxY) maxY = py;
            if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
        }
        const lastRing = first + (count - 1) * sides;
        for (let j = 0; j < sides; j++) {
            const k = j + 1 < sides ? j + 1 : 0;
            idx[ic++] = cap0; idx[ic++] = first + k; idx[ic++] = first + j;
            idx[ic++] = cap1; idx[ic++] = lastRing + j; idx[ic++] = lastRing + k;
        }
        this.vertCount = v; this.idxCount = ic;
        this.minX = minX; this.minY = minY; this.minZ = minZ;
        this.maxX = maxX; this.maxY = maxY; this.maxZ = maxZ;
    }

    geometry() {
        const vCount = this.vertCount;
        const iCount = this.idxCount;
        const pos = this.positions.slice(0, vCount * 3);
        const col = this.colors.slice(0, vCount * 3);
        const uv = this.uvs.slice(0, vCount * 2);
        const idx = vCount > 65535
            ? this.indices.slice(0, iCount)
            : Uint16Array.from(this.indices.subarray(0, iCount));

        // Fast flat-array smooth vertex normals (eliminates BufferGeometry.computeVertexNormals overhead).
        const normals = new Float32Array(vCount * 3);
        for (let i = 0; i < iCount; i += 3) {
            const ia = idx[i] * 3, ib = idx[i + 1] * 3, ic = idx[i + 2] * 3;
            const ax = pos[ia], ay = pos[ia + 1], az = pos[ia + 2];
            const abx = pos[ib] - ax, aby = pos[ib + 1] - ay, abz = pos[ib + 2] - az;
            const acx = pos[ic] - ax, acy = pos[ic + 1] - ay, acz = pos[ic + 2] - az;
            const nx = aby * acz - abz * acy;
            const ny = abz * acx - abx * acz;
            const nz = abx * acy - aby * acx;
            normals[ia] += nx; normals[ia + 1] += ny; normals[ia + 2] += nz;
            normals[ib] += nx; normals[ib + 1] += ny; normals[ib + 2] += nz;
            normals[ic] += nx; normals[ic + 1] += ny; normals[ic + 2] += nz;
        }
        for (let i = 0; i < vCount * 3; i += 3) {
            const nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
            const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
            normals[i] = nx * inv;
            normals[i + 1] = ny * inv;
            normals[i + 2] = nz * inv;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geometry.setIndex(new THREE.BufferAttribute(idx, 1));
        geometry.boundingBox = new THREE.Box3(
            new THREE.Vector3(this.minX, this.minY, this.minZ),
            new THREE.Vector3(this.maxX, this.maxY, this.maxZ)
        );
        const cx = (this.minX + this.maxX) * .5;
        const cy = (this.minY + this.maxY) * .5;
        const cz = (this.minZ + this.maxZ) * .5;
        let maxR2 = 0;
        for (let i = 0; i < vCount * 3; i += 3) {
            const dx = pos[i] - cx, dy = pos[i + 1] - cy, dz = pos[i + 2] - cz;
            const r2 = dx * dx + dy * dy + dz * dz;
            if (r2 > maxR2) maxR2 = r2;
        }
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(maxR2));
        return geometry;
    }
}

// Reusable scratch polylines (zero heap allocations per plant).
const _canePts = new Float64Array(6 * 3);
const _petiolePts = new Float64Array(2 * 3);
const _rachisPts = new Float64Array(9 * 3);
const _runnerPts = new Float64Array(6 * 3);
const _logPts = new Float64Array(8 * 3);
const _branchPts = new Float64Array(4 * 3);
const _rootPts = new Float64Array(7 * 3);
const _twigPts = new Float64Array(4 * 3);
const CANE_TS = [0, .18, .38, .61, .82, 1];
const RUNNER_TS = [0, .20, .42, .64, .86, 1];

// Arching bramble canes carry compound groups of three leaves at real nodes.
function bramble(rx, ry, rz, random, leaves, wood) {
    for (let cane = 0; cane < 3; cane++) {
        const angle = cane * 2.4 + random() * .55;
        const radX = Math.cos(angle), radZ = Math.sin(angle);
        const latX = -radZ, latZ = radX;
        const reach = .9 + random() * .55, height = .70 + random() * .5;
        for (let i = 0; i < 6; i++) {
            const t = CANE_TS[i];
            const sway = .13 * Math.sin(t * Math.PI);
            const px = rx + radX * reach * t + latX * sway;
            const pz = rz + radZ * reach * t + latZ * sway;
            const o = i * 3;
            _canePts[o] = px;
            _canePts[o + 1] = getWoodlandGroundHeight(px, pz) - .012 + height * Math.sin(t * Math.PI * .95);
            _canePts[o + 2] = pz;
        }
        wood.tubeFlat(_canePts, 6, .012, .002, STEM, 4);
        for (let node = 1; node <= 4; node++) {
            const o = node * 3;
            const nx = _canePts[o], ny = _canePts[o + 1], nz = _canePts[o + 2];
            const hx = nx + radX * .045, hy = ny + .055, hz = nz + radZ * .045;
            _petiolePts[0] = nx; _petiolePts[1] = ny; _petiolePts[2] = nz;
            _petiolePts[3] = hx; _petiolePts[4] = hy; _petiolePts[5] = hz;
            wood.tubeFlat(_petiolePts, 2, .003, .0012, STEM, 3);
            const rgb = GREENS[(node + cane) % GREENS.length];
            for (let s = -1; s <= 1; s++) {
                const rf = s ? .36 : 1;
                const ddx = radX * rf + latX * s * .9;
                const ddy = .23 + random() * .22;
                const ddz = radZ * rf + latZ * s * .9;
                leaves.leaf(hx, hy, hz, ddx, ddy, ddz, 0, 1, 0,
                    .25 + random() * .11, .40 + random() * .20, 2, rgb, .03, false, true, false);
            }
        }
    }
}

const NEAR_RACHIS_SEGS = 4;
const FAR_RACHIS_SEGS = 3;
const NEAR_PAIRS = 14;
const FAR_PAIRS = 10;
const NEAR_PAIR_TS = Array.from({ length: NEAR_PAIRS }, (_, i) => .10 + i * .87 / (NEAR_PAIRS - 1));
const FAR_PAIR_TS = Array.from({ length: FAR_PAIRS }, (_, i) => .10 + i * .87 / (FAR_PAIRS - 1));

function fern(rx, ry, rz, random, leaves, wood, distant = false) {
    const spin = random() * TAU;
    const pairs = distant ? FAR_PAIRS : NEAR_PAIRS;
    const pairTs = distant ? FAR_PAIR_TS : NEAR_PAIR_TS;
    const rachisSegs = distant ? FAR_RACHIS_SEGS : NEAR_RACHIS_SEGS;
    const rachisPts = rachisSegs + 1;
    // Preserve exact random-stream consumption so plantRoots SHA-256 stays frozen.
    const varCount = distant ? 8 : 12;
    const shapes = new Array(6);
    for (let i = 0; i < 6; i++) {
        const jitter = (random() - .5) * .35;
        const reach = 1.15 + random() * .42;
        const arch = .72 + random() * .40;
        const v0 = random(), v1 = random();
        for (let k = 2; k < varCount; k++) random();
        shapes[i] = { jitter, reach, arch, v0, v1 };
    }
    const fronds = 8;
    for (let frond = 0; frond < fronds; frond++) {
        const shape = shapes[frond % 6];
        const angle = spin + frond * TAU / fronds + shape.jitter;
        const radX = Math.cos(angle), radZ = Math.sin(angle);
        const latX = -radZ, latZ = radX;
        const reach = shape.reach, arch = shape.arch;
        const pinnaLength = .262 + shape.v0 * .022;
        const pinnaWidth = .053 + shape.v1 * .005;
        const rgb = GREENS[frond % GREENS.length];

        for (let i = 0; i < rachisPts; i++) {
            const t = i / rachisSegs;
            const px = rx + radX * reach * t;
            const pz = rz + radZ * reach * t;
            const o = i * 3;
            _rachisPts[o] = px;
            _rachisPts[o + 1] = getWoodlandGroundHeight(px, pz) - .006 + .035 * t + arch * Math.sin(t * Math.PI * .93);
            _rachisPts[o + 2] = pz;
        }
        wood.tubeFlat(_rachisPts, rachisPts, .008, .0013, STEM, 3);

        for (let pair = 0; pair < pairs; pair++) {
            const t = pairTs[pair];
            // Interpolate directly on the rendered rachis segments so every pinna attaches cleanly.
            const seg = Math.min(rachisSegs - 1, Math.floor(t * rachisSegs));
            const frac = t * rachisSegs - seg;
            const s0 = seg * 3, s1 = s0 + 3;
            const px = _rachisPts[s0] + (_rachisPts[s1] - _rachisPts[s0]) * frac;
            const py = _rachisPts[s0 + 1] + (_rachisPts[s1 + 1] - _rachisPts[s0 + 1]) * frac;
            const pz = _rachisPts[s0 + 2] + (_rachisPts[s1 + 2] - _rachisPts[s0 + 2]) * frac;

            const taper = 1 - .84 * THREE.MathUtils.smoothstep(t, .58, .99);
            const basal = .88 + .12 * THREE.MathUtils.smoothstep(t, .10, .25);
            const length = pinnaLength * basal * taper;
            const width = pinnaWidth * basal * Math.pow(taper, .65);

            // Phototropic horizontal presentation opens the feathered blade upward.
            const fwd = .24;
            leaves.leaf(px, py, pz, -latX + radX * fwd, .06, -latZ + radZ * fwd,
                0, 1, 0, width, length, 1, rgb, .016, false, true, true);
            leaves.leaf(px, py, pz, latX + radX * fwd, .06, latZ + radZ * fwd,
                0, 1, 0, width, length, 1, rgb, .016, false, true, true);
        }
        const tipOff = rachisSegs * 3;
        leaves.leaf(_rachisPts[tipOff], _rachisPts[tipOff + 1], _rachisPts[tipOff + 2],
            radX, -.2, radZ, 0, 1, 0, .018, .09, 1, rgb, .016, false, true, true);
    }
    return fronds * (pairs * 2 + 1);
}

function groundCover(x, z, random, leaves, wood, litter) {
    const spin = random() * TAU;
    for (let runner = 0; runner < 3; runner++) {
        const angle = spin + runner * 2.3 + random() * .4;
        const radX = Math.cos(angle), radZ = Math.sin(angle);
        const latX = -radZ, latZ = radX;
        const reach = .8 + random() * .55;
        for (let i = 0; i < 6; i++) {
            const t = RUNNER_TS[i];
            const px = x + radX * reach * t, pz = z + radZ * reach * t;
            const o = i * 3;
            _runnerPts[o] = px;
            _runnerPts[o + 1] = getWoodlandGroundHeight(px, pz) - .003 + .021 * Math.sin(Math.PI * t);
            _runnerPts[o + 2] = pz;
        }
        wood.tubeFlat(_runnerPts, 6, .004, .002, STEM, 3);
        for (let node = 1; node <= 4; node++) {
            const o = node * 3;
            const nx = _runnerPts[o], ny = _runnerPts[o + 1], nz = _runnerPts[o + 2];
            const rgb = GREENS[(runner + node) % GREENS.length];
            for (const side of [-1, 1]) {
                let ddx = latX * side + radX * .32;
                let ddy = .18 + random() * .12;
                let ddz = latZ * side + radZ * .32;
                const invD = 1 / (Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz) || 1);
                ddx *= invD; ddy *= invD; ddz *= invD;
                const bx = nx + ddx * .025, by = ny + ddy * .025 + .033, bz = nz + ddz * .025;
                _petiolePts[0] = nx; _petiolePts[1] = ny; _petiolePts[2] = nz;
                _petiolePts[3] = bx; _petiolePts[4] = by; _petiolePts[5] = bz;
                wood.tubeFlat(_petiolePts, 2, .0018, .001, STEM, 3);
                leaves.leaf(bx, by, bz, ddx, ddy, ddz, 0, 1, 0,
                    .22 + random() * .10, .37 + random() * .17, 2, rgb, .035, false, true, false);
            }
        }
        for (let leaf = 0; leaf < 2; leaf++) {
            const o = (leaf + 2) * 3;
            const shift = (random() - .5) * .55;
            const lx = _runnerPts[o] + latX * shift;
            const lz = _runnerPts[o + 2] + latZ * shift;
            litter.leaf(lx, .0015, lz, radX, 0, radZ, 0, 1, 0,
                .09 + random() * .04, .16 + random() * .08, 1,
                BROWNS[(runner + leaf) % BROWNS.length], .05 + random() * .12, true, false, false);
        }
    }
}

// Fallen limbs have grounded lower surfaces and irregular offshoots.
function fallenWood(rx, rz, tanX, tanZ, random, wood) {
    const angle = (random() - .5) * .55;
    const c = Math.cos(angle), s = Math.sin(angle);
    // Rotate (tanX, 0, tanZ) around UP by angle: x' = x*c + z*s, z' = -x*s + z*c
    const dirX = tanX * c + tanZ * s;
    const dirZ = -tanX * s + tanZ * c;
    const length = 2.1 + random() * 1.5, radius = .11 + random() * .055;
    const startX = rx - dirX * length * .5, startZ = rz - dirZ * length * .5;
    for (let i = 0; i < 8; i++) {
        const t = i / 7;
        const px = startX + dirX * length * t, pz = startZ + dirZ * length * t;
        const o = i * 3;
        _logPts[o] = px;
        _logPts[o + 1] = getWoodlandGroundHeight(px, pz) + radius * .62 + .055 * Math.sin(t * Math.PI);
        _logPts[o + 2] = pz;
    }
    wood.tubeFlat(_logPts, 8, radius, radius * .54, TWIG, 7);
    for (let branch = 0; branch < 2; branch++) {
        const bo = (branch * 3 + 2) * 3;
        const ox = _logPts[bo], oy = _logPts[bo + 1], oz = _logPts[bo + 2];
        const sign = branch ? -1 : 1;
        const outX = -dirZ * sign, outZ = dirX * sign;
        const span = .45 + branch * .2;
        _branchPts[0] = ox; _branchPts[1] = oy; _branchPts[2] = oz;
        for (let i = 1; i < 4; i++) {
            const t = i / 3;
            const px = ox + outX * t * span, pz = oz + outZ * t * span;
            const o = i * 3;
            _branchPts[o] = px;
            _branchPts[o + 1] = getWoodlandGroundHeight(px, pz) + .025 + .12 * (1 - t);
            _branchPts[o + 2] = pz;
        }
        wood.tubeFlat(_branchPts, 4, .045, .008, TWIG, 5);
    }
    const p0x = _logPts[0], p0y = _logPts[1], p0z = _logPts[2];
    for (let rootIndex = 0; rootIndex < 5; rootIndex++) {
        const rAngle = rootIndex * 1.9 + random() * .55;
        const outX = Math.cos(rAngle), outZ = Math.sin(rAngle);
        const reach = 1.0 + random() * 1.1;
        _rootPts[0] = p0x; _rootPts[1] = p0y; _rootPts[2] = p0z;
        for (let i = 1; i < 7; i++) {
            const t = i / 6;
            const px = p0x + outX * reach * t + .11 * Math.sin(t * 6 + rootIndex) * Math.sin(t * Math.PI);
            const pz = p0z + outZ * reach * t;
            const o = i * 3;
            _rootPts[o] = px;
            _rootPts[o + 1] = getWoodlandGroundHeight(px, pz) + .027 * Math.sin(t * Math.PI) - .004;
            _rootPts[o + 2] = pz;
        }
        wood.tubeFlat(_rootPts, 7, .07, .006, TWIG, 5);
    }
}

const CHUNKS = [
    ...[-1, 1].flatMap(side => [[-48, -29], [-29, -10], [-10, 8]].map(([start, end], i) =>
        ({ name: `${side < 0 ? 'West' : 'East'} ${i + 1}`, side, start, end, endCap: false }))),
    { name: 'South end', side: -1, start: -9, end: 9, endCap: true },
    { name: 'North end', side: 1, start: -9, end: 9, endCap: true },
];

/** Dense, opaque geometry on all four sides: eight spatial sections / 24 draws.
 * Rebuild with the terrain when changing its height function. All data is static.
 * dispose() owns only this group's buffers/materials, never shared photo maps. */
export function createWoodlandUnderstory(scene) {
    if (!scene?.isObject3D) throw new TypeError('Woodland understory needs a Three.js scene/group.');
    const group = new THREE.Group();
    group.name = 'Dense terrain-attached woodland understory';
    const live = createBotanicalLeafMaterial(), dead = createBotanicalLeafMaterial();
    live.color.setHex(0xffffff);
    dead.color.setHex(0xffffff);
    dead.normalScale.set(.25, .25);
    dead.roughnessMap = null;
    dead.roughness = .96;
    const woody = new THREE.MeshStandardMaterial({
        color: 0xffffff, vertexColors: true,
        roughness: .98, metalness: 0, envMapIntensity: .4
    });
    const materials = [live, dead, woody], meshes = [], roots = [], sections = {};
    const stats = {
        drawCalls: 0, triangles: 0, shadowDrawCalls: 0, chunks: CHUNKS.length,
        shrubs: 0, brambles: 0, ferns: 0, fernFronds: 0, litterLeaves: 0, twigs: 0,
        groundCoverPatches: 0, groundCoverLeaves: 0, fallenLogs: 0, exposedRoots: 0,
        liveLeaves: 0, budget: { drawCalls: 29, triangles: 1800000 }, bounds: null, sections: {}
    };
    const bandDepths = [2.3, 3.95, 5.9, 8.4];

    for (let chunk = 0; chunk < CHUNKS.length; chunk++) {
        const spec = CHUNKS[chunk], random = randomSource(0x783a1 + chunk * 173);
        const leaves = new Writer(120000, 300000);
        const litter = new Writer(5200, 12800);
        const wood = new Writer(28000, 105000);
        const section = new THREE.Group();
        section.name = `Understory: ${spec.name}`;
        sections[spec.name] = section;
        group.add(section);
        const tanX = spec.endCap ? 1 : 0, tanZ = spec.endCap ? 0 : 1;
        const site = (i, count, depth) => {
            const along = THREE.MathUtils.lerp(spec.start, spec.end, (i + .25 + random() * .5) / count);
            const x = spec.endCap ? along : spec.side * (8.5 + depth);
            const z = spec.endCap ? (spec.side > 0 ? 5.5 + depth : -45.5 - depth) : along;
            return [x, getWoodlandGroundHeight(x, z), z];
        };
        const totals = { triangles: 0, drawCalls: 3, ferns: 0, brambles: 8, groundCoverPatches: 12 };

        for (let band = 0; band < 4; band++) {
            const depth = bandDepths[band];
            const count = Math.ceil((spec.end - spec.start) / (band < 2 ? 1.3 : 1.7));
            for (let i = 0; i < count; i++) {
                const root = site(i, count, depth + (random() - .5) * .28);
                stats.liveLeaves += fern(root[0], root[1], root[2], random, leaves, wood, band >= 2);
                roots.push({ kind: 'fern', point: root, section: spec.name, band });
                stats.ferns++; totals.ferns++; stats.fernFronds += 8;
            }
        }
        for (let i = 0; i < 8; i++) {
            const root = site(i, 8, 3.8 + (i % 2) * 2.3 + random() * .85);
            bramble(root[0], root[1], root[2], random, leaves, wood);
            roots.push({ kind: 'bramble', point: root, section: spec.name });
            stats.brambles++; stats.shrubs++; stats.liveLeaves += 36;
        }
        for (let i = 0; i < 12; i++) {
            const root = site(i, 12, (i % 3 ? 2.05 : 6.6) + random() * .25);
            groundCover(root[0], root[2], random, leaves, wood, litter);
            roots.push({ kind: 'creeper', point: root, section: spec.name });
            stats.groundCoverPatches++; stats.groundCoverLeaves += 24; stats.liveLeaves += 24; stats.litterLeaves += 6;
        }
        for (let i = 0; i < 400; i++) {
            const root = site(i, 400, .65 + (random() ** .7) * 9.2);
            const angle = random() * TAU;
            litter.leaf(root[0], .0015, root[2], Math.cos(angle), 0, Math.sin(angle), 0, 1, 0,
                .085 + random() * .065, .15 + random() * .17, 1,
                BROWNS[Math.floor(random() * BROWNS.length)], .04 + random() * .18, true, false, false);
            stats.litterLeaves++;
        }
        for (let i = 0; i < 4; i++) {
            const root = site(i, 4, 6.6 + random() * 1.8);
            fallenWood(root[0], root[2], tanX, tanZ, random, wood);
            stats.fallenLogs++; stats.exposedRoots += 5;
        }
        for (let i = 0; i < 24; i++) {
            const root = site(i, 24, 1.8 + random() * 6.5);
            const angle = random() * TAU, length = .3 + random() * .7;
            const ca = Math.cos(angle), sa = Math.sin(angle);
            for (let j = 0; j < 4; j++) {
                const t = j / 3, x = root[0] + ca * length * t, z = root[2] + sa * length * t;
                const o = j * 3;
                _twigPts[o] = x; _twigPts[o + 1] = getWoodlandGroundHeight(x, z) + .005; _twigPts[o + 2] = z;
            }
            wood.tubeFlat(_twigPts, 4, .012, .003, TWIG, 5);
            stats.twigs++;
        }

        for (const [writer, material, name] of [
            [leaves, live, 'Layered fern and bramble foliage'],
            [litter, dead, 'Curled leaf litter'],
            [wood, woody, 'Stems, deadwood and exposed roots']
        ]) {
            const geometry = writer.geometry(), mesh = new THREE.Mesh(geometry, material);
            mesh.name = `${spec.name}: ${name}`;
            mesh.castShadow = false;
            mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            mesh.updateMatrix();
            section.add(mesh); meshes.push(mesh);
            totals.triangles += geometry.index.count / 3;
            stats.drawCalls++;
        }
        stats.sections[spec.name] = totals;
        stats.triangles += totals.triangles;
    }
    const bounds = new THREE.Box3();
    for (const mesh of meshes) bounds.union(mesh.geometry.boundingBox);
    stats.bounds = { min: bounds.min.toArray(), max: bounds.max.toArray() };
    group.userData.understoryStats = stats;
    group.userData.plantRoots = roots;
    let disposed = false;
    function dispose() {
        if (disposed) return;
        disposed = true;
        group.removeFromParent();
        for (const mesh of meshes) mesh.geometry.dispose();
        for (const material of materials) material.dispose();
        for (const section of Object.values(sections)) section.clear();
        group.clear(); meshes.length = 0;
    }
    if (stats.triangles >= stats.budget.triangles || stats.drawCalls > stats.budget.drawCalls) {
        dispose();
        throw new Error(`Woodland understory exceeds budget: ${stats.triangles} triangles / ${stats.drawCalls} draws.`);
    }
    scene.add(group);
    return { group, sections, stats, dispose };
}
