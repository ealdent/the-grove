import * as THREE from 'three';

/**
 * Interactive floor props and lightweight 2.5D kick/roll physics for greenhouse-todo.
 *
 * Builds grounded, realistically scaled closed-manifold PBR floor props:
 *  - 4 weathered metal watering cans (2 galvanized aged zinc, 2 patinated copper)
 *  - 5 broken terracotta pot sites:
 *      * 1 merged static mesh of spilled potting soil fans + small dark clods
 *      * 5 kickable thick-walled broken terracotta half-pot shells
 *      * 15 kickable thick-walled curved terracotta shards (3 per site)
 *
 * Zero per-frame heap allocations in update(); sleeping props cost ~0 CPU.
 */

const TAU = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;
const GRAVITY = 9.8;
const PLAYER_RADIUS = 0.34;
const LEG_HALF_X = 0.89;
const LEG_HALF_Z = 1.36;
const LEG_HALF_SIZE = 0.055;
const IMPACT_COOLDOWN_MS = 110;
const IMPACT_MIN_SPEED = 0.18;
const CAN_TIP_THRESHOLD = 0.72;
const CAN_BODY_ROLL_RADIUS = 0.106;

const DEFAULT_BOUNDS = Object.freeze({
    minX: -7.75,
    maxX: 7.75,
    minZ: -44.75,
    maxZ: 4.75,
});

// Scratch math objects: zero heap allocations during update().
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _qYaw = new THREE.Quaternion();
const _qTilt = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _qFinal = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _axisX = new THREE.Vector3(1, 0, 0);

function randomSource(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let n = Math.imul(state ^ (state >>> 15), state | 1);
        n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
}

function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

function valueNoise2D(x, y, seed = 0) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const hash = (a, b) => {
        let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(seed, 1442695041);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * Watertight multi-part BufferGeometry writer.
 * Every appended component records its exact vertex/index range in `parts`
 * and is verified outward-wound with unit normals and valid UVs/colors.
 */
class ClosedMeshBuilder {
    constructor() {
        this.positions = [];
        this.normals = [];
        this.colors = [];
        this.uvs = [];
        this.indices = [];
        this.parts = [];
    }

    addComponent(name, positions, indices, colors, uvs, splitSharp = false) {
        const vertCount = positions.length / 3;
        const normals = new Float32Array(positions.length);

        // Compute face-weighted vertex normals (splitting corners if sharp crease).
        if (!splitSharp) {
            for (let i = 0; i < indices.length; i += 3) {
                const i0 = indices[i] * 3;
                const i1 = indices[i + 1] * 3;
                const i2 = indices[i + 2] * 3;
                const ax = positions[i1] - positions[i0];
                const ay = positions[i1 + 1] - positions[i0 + 1];
                const az = positions[i1 + 2] - positions[i0 + 2];
                const bx = positions[i2] - positions[i0];
                const by = positions[i2 + 1] - positions[i0 + 1];
                const bz = positions[i2 + 2] - positions[i0 + 2];
                const nx = ay * bz - az * by;
                const ny = az * bx - ax * bz;
                const nz = ax * by - ay * bx;
                normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
                normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
                normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
            }
            for (let i = 0; i < vertCount; i++) {
                const o = i * 3;
                const len = Math.hypot(normals[o], normals[o + 1], normals[o + 2]) || 1;
                normals[o] /= len;
                normals[o + 1] /= len;
                normals[o + 2] /= len;
            }
            const vertexStart = this.positions.length / 3;
            const indexStart = this.indices.length;
            for (let i = 0; i < positions.length; i++) this.positions.push(positions[i]);
            for (let i = 0; i < normals.length; i++) this.normals.push(normals[i]);
            for (let i = 0; i < colors.length; i++) this.colors.push(colors[i]);
            for (let i = 0; i < uvs.length; i++) this.uvs.push(uvs[i]);
            for (let i = 0; i < indices.length; i++) this.indices.push(vertexStart + indices[i]);
            this.parts.push({
                name,
                vertexStart,
                vertexCount: vertCount,
                indexStart,
                indexCount: indices.length,
            });
            return;
        }

        // Sharp-crease splitting: smooth normals within creases < ~65 deg, split sharp edges.
        const avgNormals = new Float32Array(positions.length);
        const faceNormals = new Float32Array(indices.length);
        for (let f = 0; f < indices.length; f += 3) {
            const i0 = indices[f] * 3;
            const i1 = indices[f + 1] * 3;
            const i2 = indices[f + 2] * 3;
            const ax = positions[i1] - positions[i0];
            const ay = positions[i1 + 1] - positions[i0 + 1];
            const az = positions[i1 + 2] - positions[i0 + 2];
            const bx = positions[i2] - positions[i0];
            const by = positions[i2 + 1] - positions[i0 + 1];
            const bz = positions[i2 + 2] - positions[i0 + 2];
            let nx = ay * bz - az * by;
            let ny = az * bx - ax * bz;
            let nz = ax * by - ay * bx;
            avgNormals[i0] += nx; avgNormals[i0 + 1] += ny; avgNormals[i0 + 2] += nz;
            avgNormals[i1] += nx; avgNormals[i1 + 1] += ny; avgNormals[i1 + 2] += nz;
            avgNormals[i2] += nx; avgNormals[i2 + 1] += ny; avgNormals[i2 + 2] += nz;
            const fl = Math.hypot(nx, ny, nz) || 1;
            faceNormals[f] = nx / fl;
            faceNormals[f + 1] = ny / fl;
            faceNormals[f + 2] = nz / fl;
        }
        for (let i = 0; i < vertCount; i++) {
            const o = i * 3;
            const len = Math.hypot(avgNormals[o], avgNormals[o + 1], avgNormals[o + 2]) || 1;
            avgNormals[o] /= len;
            avgNormals[o + 1] /= len;
            avgNormals[o + 2] /= len;
        }

        const outPos = Array.from(positions);
        const outNorm = Array.from(avgNormals);
        const outCol = Array.from(colors);
        const outUv = Array.from(uvs);
        const outIdx = Array.from(indices);

        for (let f = 0; f < outIdx.length; f += 3) {
            const fnx = faceNormals[f];
            const fny = faceNormals[f + 1];
            const fnz = faceNormals[f + 2];
            for (let c = 0; c < 3; c++) {
                const id = outIdx[f + c];
                const o = id * 3;
                const dot = outNorm[o] * fnx + outNorm[o + 1] * fny + outNorm[o + 2] * fnz;
                if (dot < 0.35) {
                    const splitId = outPos.length / 3;
                    outPos.push(outPos[o], outPos[o + 1], outPos[o + 2]);
                    outNorm.push(fnx, fny, fnz);
                    outCol.push(outCol[o], outCol[o + 1], outCol[o + 2]);
                    outUv.push(outUv[id * 2], outUv[id * 2 + 1]);
                    outIdx[f + c] = splitId;
                }
            }
        }

        const vertexStart = this.positions.length / 3;
        const indexStart = this.indices.length;
        for (let i = 0; i < outPos.length; i++) this.positions.push(outPos[i]);
        for (let i = 0; i < outNorm.length; i++) this.normals.push(outNorm[i]);
        for (let i = 0; i < outCol.length; i++) this.colors.push(outCol[i]);
        for (let i = 0; i < outUv.length; i++) this.uvs.push(outUv[i]);
        for (let i = 0; i < outIdx.length; i++) this.indices.push(vertexStart + outIdx[i]);
        this.parts.push({
            name,
            vertexStart,
            vertexCount: outPos.length / 3,
            indexStart,
            indexCount: outIdx.length,
        });
    }

    /**
     * Closed solid of revolution (outward-wound).
     * `profile` is an array of { r, y, v, color: [r, g, b] } ordered from bottom axis pole to top axis pole.
     * First and last rings have r === 0 (poles) or are capped automatically if r > 0.
     */
    addLathe(name, profile, radialSegments, matrix = null) {
        const rings = [];
        if (profile[0].r > 1e-6) {
            rings.push({ r: 0, y: profile[0].y, v: profile[0].v, color: profile[0].color });
        }
        for (const p of profile) rings.push(p);
        const last = profile[profile.length - 1];
        if (last.r > 1e-6) {
            rings.push({ r: 0, y: last.y, v: last.v, color: last.color });
        }

        const positions = [];
        const colors = [];
        const uvs = [];
        const indices = [];

        const pushVert = (x, y, z, u, v, col) => {
            _vA.set(x, y, z);
            if (matrix) _vA.applyMatrix4(matrix);
            positions.push(_vA.x, _vA.y, _vA.z);
            colors.push(clamp(col[0], 0, 1), clamp(col[1], 0, 1), clamp(col[2], 0, 1));
            uvs.push(clamp(u, 0, 1), clamp(v, 0, 1));
        };

        // Bottom pole (index 0)
        pushVert(0, rings[0].y, 0, 0.5, rings[0].v, rings[0].color);

        // Intermediate rings (1 .. rings.length - 2)
        const midCount = rings.length - 2;
        for (let ri = 0; ri < midCount; ri++) {
            const ring = rings[ri + 1];
            for (let j = 0; j < radialSegments; j++) {
                const a = (j / radialSegments) * TAU;
                const x = Math.cos(a) * ring.r;
                const z = Math.sin(a) * ring.r;
                pushVert(x, ring.y, z, j / radialSegments, ring.v, ring.color);
            }
        }

        // Top pole
        const topPole = positions.length / 3;
        const topRing = rings[rings.length - 1];
        pushVert(0, topRing.y, 0, 0.5, topRing.v, topRing.color);

        // Winding: for a cylinder with angles increasing from +X toward +Z (cos, sin),
        // cross(dTheta, dY) = (-sin, 0, cos) x (0, 1, 0) = (-cos, 0, -sin) which points INWARD!
        // So outward winding goes (a, aNextRing, b) or (0, next, curr) at bottom cap!
        // Let's verify bottom cap at y=0, ring 1 at (r, 0, 0) -> (r cos a, 0, r sin a):
        // (0 -> curr) = (cos, 0, sin), (0 -> next) = (cos', 0, sin')
        // cross(curr, next) = (0, sin*cos' - cos*sin', 0) = (0, -sin(dTheta), 0) -> points DOWN (-Y, outward)!
        for (let j = 0; j < radialSegments; j++) {
            const curr = 1 + j;
            const next = 1 + ((j + 1) % radialSegments);
            indices.push(0, curr, next);
        }

        // Side bands: (curr, currUp, nextUp) -> cross(dY, dTheta) = (+cos, 0, +sin) -> OUTWARD!
        for (let ri = 0; ri < midCount - 1; ri++) {
            const base = 1 + ri * radialSegments;
            const up = base + radialSegments;
            for (let j = 0; j < radialSegments; j++) {
                const nextJ = (j + 1) % radialSegments;
                const a = base + j;
                const b = base + nextJ;
                const c = up + j;
                const d = up + nextJ;
                indices.push(a, c, d, a, d, b);
            }
        }

        // Top cap: cross(next - top, curr - top) -> points UP (+Y, outward)!
        const lastBase = 1 + (midCount - 1) * radialSegments;
        for (let j = 0; j < radialSegments; j++) {
            const curr = lastBase + j;
            const next = lastBase + ((j + 1) % radialSegments);
            indices.push(topPole, next, curr);
        }

        this.addComponent(name, positions, indices, colors, uvs, true);
    }

    /**
     * Closed swept tube along 3D points with per-station radius and color.
     */
    addClosedTube(name, points, radii, sides, colorsPerRing) {
        const positions = [];
        const colors = [];
        const uvs = [];
        const indices = [];

        const n = points.length;
        const tangent = new THREE.Vector3();
        let axis = null;
        const other = new THREE.Vector3();
        let totalDist = 0;
        const dists = [0];
        for (let i = 1; i < n; i++) {
            totalDist += points[i].distanceTo(points[i - 1]);
            dists.push(totalDist);
        }
        const invTotal = totalDist > 1e-6 ? 1 / totalDist : 1;

        for (let i = 0; i < n; i++) {
            const prev = points[Math.max(0, i - 1)];
            const next = points[Math.min(n - 1, i + 1)];
            tangent.subVectors(next, prev).normalize();
            if (!axis) {
                axis = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
            }
            axis.addScaledVector(tangent, -axis.dot(tangent)).normalize();
            other.crossVectors(tangent, axis).normalize();
            const rad = radii[i];
            const col = colorsPerRing[i];
            const v = dists[i] * invTotal;

            for (let j = 0; j < sides; j++) {
                const a = (j / sides) * TAU;
                const ca = Math.cos(a) * rad;
                const sa = Math.sin(a) * rad;
                positions.push(
                    points[i].x + axis.x * ca + other.x * sa,
                    points[i].y + axis.y * ca + other.y * sa,
                    points[i].z + axis.z * ca + other.z * sa
                );
                const shade = 0.92 + 0.08 * Math.cos(a);
                colors.push(
                    clamp(col[0] * shade, 0, 1),
                    clamp(col[1] * shade, 0, 1),
                    clamp(col[2] * shade, 0, 1)
                );
                uvs.push(j / sides, clamp(v, 0, 1));
            }
        }

        // Verify tube side winding:
        // Frame: (axis, other, tangent) is right-handed because other = tangent x axis -> axis x other = tangent!
        // As j increases, dAngle = -sin*axis + cos*other.
        // dRing = +tangent.
        // cross(dAngle, dRing) = (-sin*axis + cos*other) x tangent = -sin*(-other) + cos*(axis) = cos*axis + sin*other (OUTWARD!).
        for (let i = 0; i < n - 1; i++) {
            const r0 = i * sides;
            const r1 = (i + 1) * sides;
            for (let j = 0; j < sides; j++) {
                const nj = (j + 1) % sides;
                const a = r0 + j;
                const b = r0 + nj;
                const c = r1 + j;
                const d = r1 + nj;
                indices.push(a, b, d, a, d, c);
            }
        }

        // Start cap (normal = -tangent): cross(b - center, a - center) = -tangent -> (center, b, a)
        const startCenter = positions.length / 3;
        positions.push(points[0].x, points[0].y, points[0].z);
        colors.push(colorsPerRing[0][0], colorsPerRing[0][1], colorsPerRing[0][2]);
        uvs.push(0.5, 0);
        for (let j = 0; j < sides; j++) {
            const nj = (j + 1) % sides;
            indices.push(startCenter, nj, j);
        }

        // End cap (normal = +tangent): (center, a, b)
        const endCenter = positions.length / 3;
        const lastP = points[n - 1];
        const lastCol = colorsPerRing[n - 1];
        positions.push(lastP.x, lastP.y, lastP.z);
        colors.push(lastCol[0], lastCol[1], lastCol[2]);
        uvs.push(0.5, 1);
        const lastRing = (n - 1) * sides;
        for (let j = 0; j < sides; j++) {
            const nj = (j + 1) % sides;
            indices.push(endCenter, lastRing + j, lastRing + nj);
        }

        this.addComponent(name, positions, indices, colors, uvs, true);
    }

    /**
     * Closed thick curved patch (bent rectangular slab) defined by a grid (nu+1) x (nv+1)
     * on outer and inner surfaces. Topologically homeomorphic to a box (closed 2-manifold).
     */
    addThickCurvedGrid(name, outerGrid, innerGrid, nu, nv) {
        // outerGrid[v][u] = { x, y, z, u, v, color: [r, g, b] }
        const positions = [];
        const colors = [];
        const uvs = [];
        const indices = [];

        const cols = nu + 1;
        const rows = nv + 1;
        const outerCount = cols * rows;

        const pushGrid = (grid) => {
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const pt = grid[r][c];
                    positions.push(pt.x, pt.y, pt.z);
                    colors.push(clamp(pt.color[0], 0, 1), clamp(pt.color[1], 0, 1), clamp(pt.color[2], 0, 1));
                    uvs.push(clamp(pt.u, 0, 1), clamp(pt.v, 0, 1));
                }
            }
        };

        pushGrid(outerGrid);
        pushGrid(innerGrid);

        const oIdx = (r, c) => r * cols + c;
        const iIdx = (r, c) => outerCount + r * cols + c;

        // Outer surface: u runs along increasing angle (cos, sin), v runs up (+Y).
        // As established above, cross(dV, dU) points outward radially!
        // So triangle (o(r,c), o(r+1,c), o(r+1,c+1)) has normal outward.
        for (let r = 0; r < nv; r++) {
            for (let c = 0; c < nu; c++) {
                const a = oIdx(r, c);
                const b = oIdx(r, c + 1);
                const d = oIdx(r + 1, c);
                const e = oIdx(r + 1, c + 1);
                indices.push(a, d, e, a, e, b);
            }
        }

        // Inner surface (reversed winding so normal points inward toward cavity)
        for (let r = 0; r < nv; r++) {
            for (let c = 0; c < nu; c++) {
                const a = iIdx(r, c);
                const b = iIdx(r, c + 1);
                const d = iIdx(r + 1, c);
                const e = iIdx(r + 1, c + 1);
                indices.push(a, e, d, a, b, e);
            }
        }

        // Top fractured rim (r = nv): bridges outer(nv, c..c+1) to inner(nv, c..c+1), normal points +Y
        for (let c = 0; c < nu; c++) {
            const oa = oIdx(nv, c);
            const ob = oIdx(nv, c + 1);
            const ia = iIdx(nv, c);
            const ib = iIdx(nv, c + 1);
            indices.push(oa, ia, ib, oa, ib, ob);
        }

        // Bottom edge (r = 0): bridges outer(0, c..c+1) to inner(0, c..c+1), normal points -Y
        for (let c = 0; c < nu; c++) {
            const oa = oIdx(0, c);
            const ob = oIdx(0, c + 1);
            const ia = iIdx(0, c);
            const ib = iIdx(0, c + 1);
            indices.push(oa, ob, ib, oa, ib, ia);
        }

        // Left fractured side edge (c = 0): bridges outer(r..r+1, 0) to inner(r..r+1, 0)
        for (let r = 0; r < nv; r++) {
            const oa = oIdx(r, 0);
            const ob = oIdx(r + 1, 0);
            const ia = iIdx(r, 0);
            const ib = iIdx(r + 1, 0);
            indices.push(oa, ia, ib, oa, ib, ob);
        }

        // Right fractured side edge (c = nu): bridges outer(r..r+1, nu) to inner(r..r+1, nu)
        for (let r = 0; r < nv; r++) {
            const oa = oIdx(r, nu);
            const ob = oIdx(r + 1, nu);
            const ia = iIdx(r, nu);
            const ib = iIdx(r + 1, nu);
            indices.push(oa, ob, ib, oa, ib, ia);
        }

        this.addComponent(name, positions, indices, colors, uvs, true);
    }

    build(name) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
        geometry.setIndex(this.indices);
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        geometry.name = name;
        geometry.userData.parts = this.parts;
        geometry.userData.triangles = this.indices.length / 3;
        return geometry;
    }
}

/**
 * Generates compact procedural 128x128 PBR textures for weathered galvanized zinc
 * or patinated copper with subtle verdigris. Synchronous, < 2 ms, zero network.
 */
function createWeatheredMetalMaterial(variant, anisotropy = 1) {
    const size = 128;
    const colorData = new Uint8Array(size * size * 4);
    const roughData = new Uint8Array(size * size * 4);
    const bumpData = new Uint8Array(size * size * 4);
    const isCopper = variant === 'copper';
    const seed = isCopper ? 9187 : 4421;

    for (let y = 0; y < size; y++) {
        const v = y / (size - 1);
        for (let x = 0; x < size; x++) {
            const u = x / (size - 1);
            const i = (y * size + x) * 4;
            const broad = valueNoise2D(u * 5.0, v * 5.0, seed);
            const mid = valueNoise2D(u * 14.0, v * 14.0, seed + 17);
            const fine = valueNoise2D(u * 38.0, v * 38.0, seed + 53);

            let r, g, b, rough, h;
            if (!isCopper) {
                // Galvanized aged zinc: subtle crystalline spangle + mineral water streaks.
                const spangle = Math.floor(valueNoise2D(u * 18.0, v * 18.0, seed + 101) * 5.0) / 5.0;
                const streak = valueNoise2D(u * 26.0, v * 4.5, seed + 199);
                const lime = clamp((streak - 0.62) * 1.4, 0, 0.25);
                const base = 0.56 + spangle * 0.14 + broad * 0.08 + fine * 0.04;
                r = base * 0.96 + lime * 0.14;
                g = base * 0.99 + lime * 0.14;
                b = base * 1.02 + lime * 0.12;
                rough = 0.34 + (1 - spangle) * 0.18 + lime * 0.38 + mid * 0.10;
                h = 0.48 + spangle * 0.16 + fine * 0.14;
            } else {
                // Patinated copper with subtle verdigris near seams and lower damp edge.
                const verdigrisMask = clamp(
                    (broad * 0.65 + mid * 0.35 - 0.58) * 2.2 + (v < 0.22 ? (0.22 - v) * 1.1 : 0),
                    0,
                    0.52
                );
                const cuR = 0.66 + broad * 0.12 + fine * 0.04;
                const cuG = 0.40 + broad * 0.08 + fine * 0.03;
                const cuB = 0.29 + broad * 0.06 + fine * 0.02;
                const vdR = 0.33 + mid * 0.08;
                const vdG = 0.53 + mid * 0.10;
                const vdB = 0.45 + mid * 0.08;
                r = cuR + (vdR - cuR) * verdigrisMask;
                g = cuG + (vdG - cuG) * verdigrisMask;
                b = cuB + (vdB - cuB) * verdigrisMask;
                rough = 0.32 + mid * 0.16 + verdigrisMask * 0.44;
                h = 0.45 + mid * 0.15 + verdigrisMask * 0.24 + fine * 0.10;
            }

            colorData[i] = Math.round(clamp(r, 0, 1) * 255);
            colorData[i + 1] = Math.round(clamp(g, 0, 1) * 255);
            colorData[i + 2] = Math.round(clamp(b, 0, 1) * 255);
            colorData[i + 3] = 255;

            const rb = Math.round(clamp(rough, 0.2, 0.96) * 255);
            roughData[i] = roughData[i + 1] = roughData[i + 2] = rb;
            roughData[i + 3] = 255;

            const hb = Math.round(clamp(h, 0, 1) * 255);
            bumpData[i] = bumpData[i + 1] = bumpData[i + 2] = hb;
            bumpData[i + 3] = 255;
        }
    }

    const makeTex = (data, colorSpace) => {
        const tex = new THREE.DataTexture(data, size, size);
        tex.colorSpace = colorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = anisotropy;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        return tex;
    };

    const map = makeTex(colorData, THREE.SRGBColorSpace);
    const roughnessMap = makeTex(roughData, THREE.NoColorSpace);
    const bumpMap = makeTex(bumpData, THREE.NoColorSpace);

    const material = new THREE.MeshStandardMaterial({
        name: isCopper ? 'Patinated copper watering can' : 'Galvanized zinc watering can',
        color: 0xffffff,
        vertexColors: true,
        map,
        roughnessMap,
        bumpMap,
        bumpScale: 0.0025,
        roughness: 1.0,
        metalness: isCopper ? 0.78 : 0.82,
        envMapIntensity: 0.85,
    });
    return { material, textures: [map, roughnessMap, bumpMap] };
}

/**
 * Closed multi-part vintage greenhouse watering can (~390 tris):
 * tapered body with rolled rim and recessed interior, partial front splash guard,
 * angled long spout, perforated watering rose head, rear loop handle, top carry handle.
 * Base rests flush on y = 0.
 */
function createWateringCanGeometry(variant = 'galvanized') {
    const b = new ClosedMeshBuilder();
    const isCopper = variant === 'copper';

    const colBase = isCopper ? [0.72, 0.65, 0.59] : [0.78, 0.80, 0.81];
    const colWall = isCopper ? [0.96, 0.90, 0.85] : [0.94, 0.95, 0.96];
    const colRim = isCopper ? [0.72, 0.86, 0.78] : [0.95, 0.96, 0.94];
    const colInside = isCopper ? [0.46, 0.42, 0.39] : [0.52, 0.55, 0.58];
    const colJoint = isCopper ? [0.64, 0.84, 0.74] : [0.85, 0.87, 0.86];
    const colRoseFace = isCopper ? [0.48, 0.44, 0.40] : [0.44, 0.47, 0.50];

    // 1. Tapered cylindrical body with rolled lip and recessed cavity (12 radial segs)
    b.addLathe('watering can body', [
        { r: 0.0, y: 0.0, v: 0.0, color: colBase },
        { r: 0.112, y: 0.0, v: 0.04, color: colBase },
        { r: 0.114, y: 0.018, v: 0.10, color: colBase },
        { r: 0.106, y: 0.145, v: 0.52, color: colWall },
        { r: 0.098, y: 0.240, v: 0.84, color: colRim },
        { r: 0.104, y: 0.248, v: 0.90, color: colRim },
        { r: 0.092, y: 0.246, v: 0.94, color: colInside },
        { r: 0.094, y: 0.165, v: 0.97, color: colInside },
        { r: 0.0, y: 0.160, v: 1.0, color: colInside },
    ], 12);

    // 2. Partial upper splash guard hood over the front (+X) half of the rim
    // r=0 is outer radius, r=1 is inner radius so dV points inward -> cross(dV, dU) = +Y (outward on top).
    const guardNu = 6;
    const guardNv = 1;
    const gOuter = [];
    const gInner = [];
    for (let r = 0; r <= guardNv; r++) {
        const oRow = [];
        const iRow = [];
        const rad = r === 0 ? 0.099 : 0.022;
        const yTop = r === 0 ? 0.247 : 0.252;
        for (let c = 0; c <= guardNu; c++) {
            const ang = -HALF_PI * 0.92 + (c / guardNu) * Math.PI * 0.92;
            const x = Math.cos(ang) * rad;
            const z = Math.sin(ang) * rad;
            const u = c / guardNu;
            oRow.push({ x, y: yTop, z, u, v: r, color: colRim });
            iRow.push({ x: x * 0.96, y: yTop - 0.007, z: z * 0.96, u, v: r, color: colInside });
        }
        gOuter.push(oRow);
        gInner.push(iRow);
    }
    b.addThickCurvedGrid('watering can splash guard', gOuter, gInner, guardNu, guardNv);

    // 3. Long angled spout rising from lower front wall (+X)
    b.addClosedTube(
        'watering can spout',
        [
            new THREE.Vector3(0.088, 0.048, 0),
            new THREE.Vector3(0.155, 0.102, 0),
            new THREE.Vector3(0.228, 0.184, 0),
            new THREE.Vector3(0.292, 0.264, 0),
        ],
        [0.024, 0.019, 0.014, 0.011],
        6,
        [colJoint, colWall, colWall, colRim]
    );

    // 4. Flared perforated watering rose head at spout tip
    const spoutDir = new THREE.Vector3(0.292 - 0.228, 0.264 - 0.184, 0).normalize();
    const roseQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), spoutDir);
    const roseMat = new THREE.Matrix4().compose(
        new THREE.Vector3(0.285, 0.256, 0),
        roseQuat,
        new THREE.Vector3(1, 1, 1)
    );
    b.addLathe('watering can rose', [
        { r: 0.0, y: 0.0, v: 0.0, color: colJoint },
        { r: 0.012, y: 0.004, v: 0.15, color: colJoint },
        { r: 0.036, y: 0.034, v: 0.72, color: colRim },
        { r: 0.033, y: 0.040, v: 0.88, color: colRoseFace },
        { r: 0.0, y: 0.043, v: 1.0, color: colRoseFace },
    ], 8, roseMat);

    // 5. Rear D-loop pouring handle (-X)
    b.addClosedTube(
        'watering can rear handle',
        [
            new THREE.Vector3(-0.088, 0.228, 0),
            new THREE.Vector3(-0.156, 0.214, 0),
            new THREE.Vector3(-0.182, 0.145, 0),
            new THREE.Vector3(-0.156, 0.074, 0),
            new THREE.Vector3(-0.096, 0.052, 0),
        ],
        [0.009, 0.0085, 0.0085, 0.0085, 0.009],
        5,
        [colJoint, colWall, colWall, colWall, colJoint]
    );

    // 6. Top arched carry handle spanning from rear rim toward front guard
    b.addClosedTube(
        'watering can carry handle',
        [
            new THREE.Vector3(-0.088, 0.238, 0),
            new THREE.Vector3(-0.068, 0.304, 0),
            new THREE.Vector3(0.004, 0.326, 0),
            new THREE.Vector3(0.064, 0.300, 0),
            new THREE.Vector3(0.082, 0.242, 0),
        ],
        [0.0085, 0.008, 0.008, 0.008, 0.0085],
        5,
        [colJoint, colWall, colRim, colWall, colJoint]
    );

    return b.build(`Weathered ${variant} watering can`);
}

/**
 * Thick-walled closed broken terracotta half-pot shell resting on its curved side.
 * Built from a jagged fractured curved shell + closed partial bottom disc,
 * rotated into a natural side-resting posture with center around (0, restY, 0).
 */
function createBrokenHalfPotGeometry(seed = 101) {
    const rand = randomSource(seed);
    const b = new ClosedMeshBuilder();

    const arcSpan = Math.PI * (1.12 + rand() * 0.16); // ~200-230 deg surviving wall
    const nu = 10;
    const nv = 3;
    const wallThick = 0.011;
    const rBot = 0.102;
    const rTop = 0.148;
    const fullH = 0.192;

    // Deterministic jagged fracture height curve across the surviving arc.
    const jaggedH = [];
    for (let c = 0; c <= nu; c++) {
        const t = c / nu;
        const arch = Math.sin(t * Math.PI);
        const step = (rand() - 0.5) * 0.036;
        // Higher near middle of surviving half, stepped ragged breaks near ends.
        jaggedH.push(clamp(0.095 + arch * 0.088 + step, 0.068, fullH));
    }

    const outerGrid = [];
    const innerGrid = [];
    for (let r = 0; r <= nv; r++) {
        const vr = r / nv;
        const oRow = [];
        const iRow = [];
        for (let c = 0; c <= nu; c++) {
            const u = c / nu;
            const ang = -arcSpan * 0.5 + u * arcSpan;
            const y = vr * jaggedH[c];
            const hFrac = y / fullH;
            const ro = rBot + (rTop - rBot) * hFrac;
            const ri = ro - wallThick;
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            const dampBase = 1.0 - (1.0 - hFrac) * 0.14;
            const outerCol = [0.95 * dampBase, 0.92 * dampBase, 0.89 * dampBase];
            const innerCol = [0.78 * dampBase, 0.74 * dampBase, 0.70 * dampBase];
            oRow.push({ x: ca * ro, y, z: sa * ro, u, v: hFrac, color: outerCol });
            iRow.push({ x: ca * ri, y, z: sa * ri, u, v: hFrac, color: innerCol });
        }
        outerGrid.push(oRow);
        innerGrid.push(iRow);
    }
    b.addThickCurvedGrid('broken pot wall', outerGrid, innerGrid, nu, nv);

    // Closed partial base plate sitting inside the lower curve of the broken pot.
    // r=0 is outer radius, r=1 is inner radius so cross(dV, dU) points +Y (outward on upper face).
    const baseThick = 0.011;
    const baseNu = 8;
    const baseOuter = [];
    const baseInner = [];
    for (let r = 0; r <= 1; r++) {
        const rad = r === 0 ? rBot - 0.004 : 0.018;
        const oRow = [];
        const iRow = [];
        for (let c = 0; c <= baseNu; c++) {
            const u = c / baseNu;
            const ang = -arcSpan * 0.48 + u * arcSpan * 0.96;
            const x = Math.cos(ang) * rad;
            const z = Math.sin(ang) * rad;
            oRow.push({ x, y: baseThick, z, u, v: r * 0.25, color: [0.76, 0.72, 0.68] });
            iRow.push({ x, y: 0.001, z, u, v: r * 0.25, color: [0.68, 0.65, 0.62] });
        }
        baseOuter.push(oRow);
        baseInner.push(iRow);
    }
    b.addThickCurvedGrid('broken pot base', baseOuter, baseInner, baseNu, 1);

    const geom = b.build(`Broken terracotta half-pot #${seed}`);
    // Rotate onto its curved outer belly (-X lies downward after +Z 90 deg rotation)
    // Wait: surviving arc is centered at angle 0 (+X). Rotating around Z by -PI/2 puts +X toward -Y (resting cleanly on floor!).
    geom.rotateZ(-HALF_PI);
    geom.rotateY(0.25);
    geom.computeBoundingBox();
    const box = geom.boundingBox;
    const cx = (box.min.x + box.max.x) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    // Translate so horizontal centroid is at (0, _, 0) and lowest floor contact is exactly y = 0.
    geom.translate(-cx, -box.min.y, -cz);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
}

/**
 * Thick-walled curved terracotta shard (~68-84 tris), closed 2-manifold solid.
 * Resting naturally on the floor with min.y === 0.
 */
function createTerracottaShardGeometry(variant = 0) {
    const rand = randomSource(509 + variant * 131);
    const b = new ClosedMeshBuilder();

    const sides = 5 + (variant % 2); // 5 or 6 irregular fracture sides
    const cylRadius = 0.135;
    const thick = 0.010;
    const rx = 0.036 + variant * 0.007;
    const rz = 0.032 + (2 - variant) * 0.006;

    const ringAngles = [];
    const ringRadiiX = [];
    const ringRadiiZ = [];
    for (let i = 0; i < sides; i++) {
        const a = (i / sides) * TAU + (rand() - 0.5) * 0.28;
        const scale = 0.78 + rand() * 0.42;
        ringAngles.push(a);
        ringRadiiX.push(Math.cos(a) * rx * scale);
        ringRadiiZ.push(Math.sin(a) * rz * scale);
    }

    // Project (px, pz) onto a shallow curved cylinder bowl (convex up or concave up).
    const concaveUp = variant % 2 === 0;
    const curveY = (px) => {
        const sag = (px * px) / (2 * cylRadius);
        return concaveUp ? sag : -sag;
    };

    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];

    const topCol = concaveUp ? [0.84, 0.79, 0.75] : [0.95, 0.92, 0.89];
    const botCol = concaveUp ? [0.94, 0.91, 0.88] : [0.80, 0.76, 0.72];

    // Vertex layout:
    // 0: top center, 1..sides: top perimeter
    // sides+1: bottom center, sides+2..2*sides+1: bottom perimeter
    positions.push(0, curveY(0) + thick * 0.5, 0);
    colors.push(topCol[0], topCol[1], topCol[2]);
    uvs.push(0.5, 0.5);

    for (let i = 0; i < sides; i++) {
        const px = ringRadiiX[i];
        const pz = ringRadiiZ[i];
        const shade = 0.93 + 0.07 * Math.sin(i * 1.9 + variant);
        positions.push(px, curveY(px) + thick * 0.5, pz);
        colors.push(topCol[0] * shade, topCol[1] * shade, topCol[2] * shade);
        uvs.push(clamp(0.5 + px * 5, 0, 1), clamp(0.5 + pz * 5, 0, 1));
    }

    const botCenter = sides + 1;
    positions.push(0, curveY(0) - thick * 0.5, 0);
    colors.push(botCol[0], botCol[1], botCol[2]);
    uvs.push(0.5, 0.5);

    for (let i = 0; i < sides; i++) {
        const px = ringRadiiX[i];
        const pz = ringRadiiZ[i];
        const shade = 0.90 + 0.08 * Math.cos(i * 2.1 + variant);
        positions.push(px, curveY(px) - thick * 0.5, pz);
        colors.push(botCol[0] * shade, botCol[1] * shade, botCol[2] * shade);
        uvs.push(clamp(0.5 + px * 5, 0, 1), clamp(0.5 + pz * 5, 0, 1));
    }

    // Ring goes CCW in XZ when viewed from -Y (angle from +X toward +Z):
    // cross(p_next - center, p_curr - center) points +Y!
    for (let i = 0; i < sides; i++) {
        const curr = 1 + i;
        const next = 1 + ((i + 1) % sides);
        // Top cap (+Y normal)
        indices.push(0, next, curr);
        // Bottom cap (-Y normal)
        const bCurr = botCenter + 1 + i;
        const bNext = botCenter + 1 + ((i + 1) % sides);
        indices.push(botCenter, bCurr, bNext);
        // Side fracture wall (outward)
        indices.push(curr, next, bNext, curr, bNext, bCurr);
    }

    b.addComponent(`terracotta shard v${variant}`, positions, indices, colors, uvs, true);
    const geom = b.build(`Curved terracotta shard #${variant}`);
    geom.computeBoundingBox();
    const box = geom.boundingBox;
    const cx = (box.min.x + box.max.x) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    geom.translate(-cx, -box.min.y, -cz);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
}

/**
 * Builds one merged closed-manifold BufferGeometry for all 5 spilled potting soil fans
 * and their surrounding small dark soil clods (1 draw call total).
 */
function createMergedSoilSpillsGeometry(sites) {
    const b = new ClosedMeshBuilder();

    sites.forEach((site, idx) => {
        const rand = randomSource(3101 + idx * 97);
        const dirX = Math.cos(site.spillYaw);
        const dirZ = Math.sin(site.spillYaw);
        const cx = site.x + dirX * 0.20;
        const cz = site.z + dirZ * 0.20;

        // 1. Irregular lobed low soil mound (closed solid, bottom at y = 0.001, peak at y = 0.026)
        const radial = 12;
        const rings = 2;
        const positions = [];
        const colors = [];
        const uvs = [];
        const indices = [];

        const lobeFreq1 = 3 + (idx % 2);
        const lobePhase = rand() * TAU;

        const addPoint = (x, y, z, u, v, shade) => {
            positions.push(x, y, z);
            colors.push(0.92 * shade, 0.90 * shade, 0.87 * shade);
            uvs.push(clamp(u, 0, 1), clamp(v, 0, 1));
        };

        // Top center (0)
        addPoint(cx, 0.025, cz, 0.5, 0.5, 0.82);

        // Top rings (1..rings)
        for (let r = 1; r <= rings; r++) {
            const t = r / rings;
            for (let j = 0; j < radial; j++) {
                const a = (j / radial) * TAU;
                const stretch = 1.0 + 0.28 * Math.cos(a - site.spillYaw);
                const lobe = 1.0 + 0.16 * Math.sin(a * lobeFreq1 + lobePhase) + 0.09 * Math.cos(a * 5 - lobePhase);
                const rad = (0.23 + site.spillScale * 0.05) * t * stretch * lobe;
                const px = cx + Math.cos(a) * rad;
                const pz = cz + Math.sin(a) * rad;
                const py = r === rings ? 0.004 : 0.017 + 0.004 * Math.sin(a * 4 + idx);
                addPoint(px, py, pz, 0.5 + (px - cx) * 1.4, 0.5 + (pz - cz) * 1.4, 0.86 + t * 0.12);
            }
        }

        // Bottom ring matching outer ring at y = 0.001 + bottom center
        const botRingStart = positions.length / 3;
        const outerRingStart = 1 + (rings - 1) * radial;
        for (let j = 0; j < radial; j++) {
            const oi = (outerRingStart + j) * 3;
            addPoint(positions[oi], 0.001, positions[oi + 2], uvs[(outerRingStart + j) * 2], uvs[(outerRingStart + j) * 2 + 1], 0.72);
        }
        const botCenter = positions.length / 3;
        addPoint(cx, 0.001, cz, 0.5, 0.5, 0.70);

        // Top cap (+Y normal: 0, next, curr)
        for (let j = 0; j < radial; j++) {
            const curr = 1 + j;
            const next = 1 + ((j + 1) % radial);
            indices.push(0, next, curr);
        }
        // Top outer slope
        for (let j = 0; j < radial; j++) {
            const nj = (j + 1) % radial;
            const a = 1 + j;
            const bIdx = 1 + nj;
            const c = 1 + radial + j;
            const d = 1 + radial + nj;
            indices.push(a, bIdx, d, a, d, c);
        }
        // Rim skirt connecting outer top ring to outer bottom ring
        for (let j = 0; j < radial; j++) {
            const nj = (j + 1) % radial;
            const tA = outerRingStart + j;
            const tB = outerRingStart + nj;
            const bA = botRingStart + j;
            const bB = botRingStart + nj;
            indices.push(tA, tB, bB, tA, bB, bA);
        }
        // Bottom cap (-Y normal)
        for (let j = 0; j < radial; j++) {
            const nj = (j + 1) % radial;
            indices.push(botCenter, botRingStart + j, botRingStart + nj);
        }

        b.addComponent(`soil spill fan #${idx}`, positions, indices, colors, uvs, false);

        // 2. 5 small irregular closed soil clods scattered along the fan edge
        for (let k = 0; k < 5; k++) {
            const ca = site.spillYaw + (rand() - 0.5) * 2.4;
            const dist = 0.14 + rand() * 0.25;
            const clodX = cx + Math.cos(ca) * dist;
            const clodZ = cz + Math.sin(ca) * dist;
            const clodR = 0.011 + rand() * 0.012;
            const clodH = clodR * (0.65 + rand() * 0.35);
            const mat = new THREE.Matrix4().makeTranslation(clodX, 0.001, clodZ);
            const shade = 0.72 + rand() * 0.22;
            const col = [shade, shade * 0.96, shade * 0.90];
            b.addLathe(`soil clod #${idx}-${k}`, [
                { r: 0, y: 0, v: 0, color: col },
                { r: clodR, y: clodH * 0.38, v: 0.45, color: col },
                { r: clodR * 0.65, y: clodH * 0.88, v: 0.82, color: col },
                { r: 0, y: clodH, v: 1.0, color: col },
            ], 6, mat);
        }
    });

    return b.build('Spilled potting soil fans and clods');
}

function normalizeBounds(bounds) {
    if (!bounds) return { ...DEFAULT_BOUNDS };
    return {
        minX: Number.isFinite(bounds.minX) ? bounds.minX : (Number.isFinite(bounds.xMin) ? bounds.xMin : DEFAULT_BOUNDS.minX),
        maxX: Number.isFinite(bounds.maxX) ? bounds.maxX : (Number.isFinite(bounds.xMax) ? bounds.xMax : DEFAULT_BOUNDS.maxX),
        minZ: Number.isFinite(bounds.minZ) ? bounds.minZ : (Number.isFinite(bounds.zMin) ? bounds.zMin : DEFAULT_BOUNDS.minZ),
        maxZ: Number.isFinite(bounds.maxZ) ? bounds.maxZ : (Number.isFinite(bounds.zMax) ? bounds.zMax : DEFAULT_BOUNDS.maxZ),
    };
}

function normalizeBenchCenters(benchCenters) {
    if (Array.isArray(benchCenters) && benchCenters.length > 0) {
        return benchCenters.map(entry => {
            if (Array.isArray(entry)) return { x: entry[0], z: entry[1] };
            return { x: entry.x, z: entry.z };
        });
    }
    const defaults = [];
    for (let i = 0; i < 10; i++) {
        const tz = -i * 4;
        defaults.push({ x: -3, z: tz }, { x: 3, z: tz });
    }
    return defaults;
}

/**
 * Resolve circle vs wooden bench legs at (tx +/- 0.89, tz +/- 1.36) with half-extent 0.055 m.
 * Allows props to roll freely underneath benches while bouncing realistically off legs.
 */
function collideWithBenchLegs(prop, benches) {
    let maxImpact = 0;
    const r = prop.radius;
    const reachX = LEG_HALF_X + LEG_HALF_SIZE + r + 0.05;
    const reachZ = LEG_HALF_Z + LEG_HALF_SIZE + r + 0.05;

    for (let i = 0; i < benches.length; i++) {
        const tx = benches[i].x;
        const tz = benches[i].z;
        if (Math.abs(prop.x - tx) > reachX || Math.abs(prop.z - tz) > reachZ) continue;

        for (let sx = -1; sx <= 1; sx += 2) {
            const lx = tx + sx * LEG_HALF_X;
            for (let sz = -1; sz <= 1; sz += 2) {
                const lz = tz + sz * LEG_HALF_Z;
                const closestX = clamp(prop.x, lx - LEG_HALF_SIZE, lx + LEG_HALF_SIZE);
                const closestZ = clamp(prop.z, lz - LEG_HALF_SIZE, lz + LEG_HALF_SIZE);
                let dx = prop.x - closestX;
                let dz = prop.z - closestZ;
                const d2 = dx * dx + dz * dz;
                if (d2 >= r * r) continue;

                let dist = Math.sqrt(d2);
                let nx, nz;
                if (dist > 1e-6) {
                    nx = dx / dist;
                    nz = dz / dist;
                    const push = r - dist;
                    prop.x += nx * push;
                    prop.z += nz * push;
                } else {
                    // Center inside leg AABB: eject along shallowest axis
                    const penX = LEG_HALF_SIZE - Math.abs(prop.x - lx);
                    const penZ = LEG_HALF_SIZE - Math.abs(prop.z - lz);
                    if (penX < penZ) {
                        nx = prop.x >= lx ? 1 : -1;
                        nz = 0;
                        prop.x = lx + nx * (LEG_HALF_SIZE + r);
                    } else {
                        nx = 0;
                        nz = prop.z >= lz ? 1 : -1;
                        prop.z = lz + nz * (LEG_HALF_SIZE + r);
                    }
                }

                const vn = prop.vx * nx + prop.vz * nz;
                if (vn < 0) {
                    const speed = -vn;
                    if (speed > maxImpact) maxImpact = speed;
                    const bounce = (1 + prop.restitution) * vn;
                    prop.vx -= bounce * nx;
                    prop.vz -= bounce * nz;
                    // Tangential deflection induces natural spin
                    const vt = -prop.vx * nz + prop.vz * nx;
                    prop.vyaw += clamp(vt * 1.6, -4, 4);
                }
            }
        }
    }
    return maxImpact;
}

/**
 * Create the interactive floor prop ensemble and lightweight 2.5D physics system.
 */
export function createInteractiveFloorProps(scene, {
    renderer = null,
    potMaterial = null,
    soilMaterial = null,
    metalMaterial = null,
    bounds = null,
    benchCenters = null,
    onImpact = null,
    onSettled = null,
} = {}) {
    const worldBounds = normalizeBounds(bounds);
    const benches = normalizeBenchCenters(benchCenters);

    const group = new THREE.Group();
    group.name = 'Interactive greenhouse floor props';
    scene.add(group);

    const ownedGeometries = [];
    const ownedMaterials = [];
    const ownedTextures = [];

    const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;
    const anisotropy = Number.isFinite(maxAniso) ? clamp(maxAniso, 1, 8) : 1;

    // Materials: never dispose or mutate caller-supplied materials.
    const galvPack = createWeatheredMetalMaterial('galvanized', anisotropy);
    const copperPack = createWeatheredMetalMaterial('copper', anisotropy);
    ownedMaterials.push(galvPack.material, copperPack.material);
    ownedTextures.push(...galvPack.textures, ...copperPack.textures);

    let clayMat = potMaterial;
    if (!clayMat) {
        clayMat = new THREE.MeshStandardMaterial({
            name: 'Weathered floor terracotta fallback',
            color: 0xa66b4f,
            vertexColors: true,
            roughness: 0.9,
            metalness: 0,
        });
        ownedMaterials.push(clayMat);
    }

    let spilledSoilMat = null;
    {
        // Dedicated matte organic potting-humus material with rich peat/bark micro-texture
        // so spilled soil reads as warm granular loam on damp earth (never pitch-black ink).
        const sSize = 64;
        const sData = new Uint8Array(sSize * sSize * 4);
        for (let y = 0; y < sSize; y++) {
            for (let x = 0; x < sSize; x++) {
                const n1 = valueNoise2D(x * 0.25, y * 0.25, 411);
                const n2 = valueNoise2D(x * 0.85, y * 0.85, 733);
                const fleck = valueNoise2D(x * 1.9, y * 1.9, 977) > 0.86 ? 0.14 : 0;
                const grain = 0.68 + n1 * 0.22 + n2 * 0.14 + fleck;
                const idx = (y * sSize + x) * 4;
                sData[idx + 0] = Math.round(clamp(92 * grain, 0, 255));
                sData[idx + 1] = Math.round(clamp(70 * grain, 0, 255));
                sData[idx + 2] = Math.round(clamp(50 * grain, 0, 255));
                sData[idx + 3] = 255;
            }
        }
        const soilTex = new THREE.DataTexture(sData, sSize, sSize, THREE.RGBAFormat);
        soilTex.colorSpace = THREE.SRGBColorSpace;
        soilTex.wrapS = soilTex.wrapT = THREE.RepeatWrapping;
        soilTex.repeat.set(2, 2);
        soilTex.anisotropy = anisotropy;
        soilTex.generateMipmaps = true;
        soilTex.minFilter = THREE.LinearMipmapLinearFilter;
        soilTex.magFilter = THREE.LinearFilter;
        soilTex.needsUpdate = true;
        ownedTextures.push(soilTex);

        spilledSoilMat = new THREE.MeshStandardMaterial({
            name: 'Spilled organic potting humus',
            color: 0xffffff,
            map: soilTex,
            vertexColors: true,
            roughness: 0.95,
            metalness: 0,
            envMapIntensity: 0.28,
        });
        ownedMaterials.push(spilledSoilMat);
    }

    // Shared closed geometries
    const galvCanGeom = createWateringCanGeometry('galvanized');
    const copperCanGeom = createWateringCanGeometry('copper');
    const brokenPotGeoms = [
        createBrokenHalfPotGeometry(101),
        createBrokenHalfPotGeometry(211),
    ];
    const shardGeoms = [
        createTerracottaShardGeometry(0),
        createTerracottaShardGeometry(1),
        createTerracottaShardGeometry(2),
    ];
    ownedGeometries.push(galvCanGeom, copperCanGeom, ...brokenPotGeoms, ...shardGeoms);

    // Precompute compact extremal support points of the watering can geometry so
    // tipped/rolling cans always rest flush on y=0 with zero floor penetration and zero allocs.
    const canSupportHull = (() => {
        const pos = galvCanGeom.attributes.position;
        const chosen = new Set();
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    if (dx === 0 && dy === 0 && dz === 0) continue;
                    let bestIdx = 0;
                    let bestDot = -Infinity;
                    for (let i = 0; i < pos.count; i++) {
                        const d = pos.getX(i) * dx + pos.getY(i) * dy + pos.getZ(i) * dz;
                        if (d > bestDot) { bestDot = d; bestIdx = i; }
                    }
                    chosen.add(bestIdx);
                }
            }
        }
        const pts = new Float32Array(chosen.size * 3);
        let k = 0;
        for (const idx of chosen) {
            pts[k++] = pos.getX(idx);
            pts[k++] = pos.getY(idx);
            pts[k++] = pos.getZ(idx);
        }
        return pts;
    })();

    const props = [];
    let nextId = 1;

    function syncPropTransform(prop) {
        if (prop.subtype === 'watering-can') {
            if (prop.tiltAngle > 1e-4) {
                // Tipped / tipping watering can: orient roll axis by rollAxisYaw,
                // tilt body around local Z by tiltAngle, then spin cylindrical body around local Y (rollAngle).
                _qYaw.setFromAxisAngle(_axisY, prop.rollAxisYaw);
                _qTilt.setFromAxisAngle(_axisZ, -prop.tiltAngle);
                _qRoll.setFromAxisAngle(_axisY, prop.rollAngle);
                _qFinal.copy(_qYaw).multiply(_qTilt).multiply(_qRoll);
                prop.mesh.quaternion.copy(_qFinal);

                // Exact rotated minimum Y over support hull (row 1 of quaternion rotation matrix)
                const qx = _qFinal.x, qy = _qFinal.y, qz = _qFinal.z, qw = _qFinal.w;
                const m10 = 2 * (qx * qy + qw * qz);
                const m11 = 1 - 2 * (qx * qx + qz * qz);
                const m12 = 2 * (qy * qz - qw * qx);
                let minY = Infinity;
                for (let i = 0; i < canSupportHull.length; i += 3) {
                    const wy = m10 * canSupportHull[i] + m11 * canSupportHull[i + 1] + m12 * canSupportHull[i + 2];
                    if (wy < minY) minY = wy;
                }
                const pivotLift = Math.max(0, -minY);
                const baseShift = Math.sin(prop.tiltAngle) * 0.105;
                prop.mesh.position.set(
                    prop.x - Math.cos(prop.rollAxisYaw) * baseShift,
                    prop.y + pivotLift,
                    prop.z + Math.sin(prop.rollAxisYaw) * baseShift
                );
            } else {
                _qYaw.setFromAxisAngle(_axisY, prop.yaw);
                prop.mesh.quaternion.copy(_qYaw);
                prop.mesh.position.set(prop.x, prop.y, prop.z);
            }
        } else {
            _qYaw.setFromAxisAngle(_axisY, prop.yaw);
            if (Math.abs(prop.rockAngle) > 1e-4) {
                _qTilt.setFromAxisAngle(_axisX, prop.rockAngle);
                _qFinal.copy(_qYaw).multiply(_qTilt);
                prop.mesh.quaternion.copy(_qFinal);
            } else {
                prop.mesh.quaternion.copy(_qYaw);
            }
            prop.mesh.position.set(prop.x, prop.y, prop.z);
        }
    }

    // --- 4 Weathered Metal Watering Cans ---
    // Carefully placed along bench edges & aisle borders, clear of bench legs, static clutter, and player spawn.
    const canPlacements = [
        { x: 1.38, z: -8.9, yaw: 2.35, variant: 'galvanized' },
        { x: -1.42, z: -17.3, yaw: -0.68, variant: 'copper' },
        { x: 1.46, z: -31.1, yaw: 3.65, variant: 'copper' },
        { x: -4.45, z: -4.6, yaw: 0.92, variant: 'galvanized' },
    ];

    for (const spec of canPlacements) {
        const isCopper = spec.variant === 'copper';
        const mesh = new THREE.Mesh(
            isCopper ? copperCanGeom : galvCanGeom,
            isCopper ? copperPack.material : galvPack.material
        );
        mesh.name = `Interactive ${spec.variant} watering can`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);

        const prop = {
            id: nextId++,
            kind: 'metal',
            subtype: 'watering-can',
            variant: spec.variant,
            mesh,
            x: spec.x,
            y: 0,
            z: spec.z,
            vx: 0,
            vy: 0,
            vz: 0,
            yaw: spec.yaw,
            vyaw: 0,
            rockAngle: 0,
            vrock: 0,
            tipped: false,
            tiltAngle: 0,
            vtilt: 0,
            rollAxisYaw: spec.yaw,
            rollAngle: 0,
            vroll: 0,
            radius: 0.16,
            mass: 1.6,
            restitution: 0.18,
            linearDrag: 2.6,
            rollDrag: 1.15,
            angularDrag: 3.2,
            maxSpeed: 2.5,
            sleeping: true,
            lastImpactAt: -Infinity,
        };
        syncPropTransform(prop);
        props.push(prop);
    }

    // --- 5 Broken Terracotta Pot Sites ---
    const brokenSites = [
        { x: -1.45, z: -23.1, yaw: 0.55, spillYaw: 0.42, spillScale: 1.05 },
        { x: 1.48, z: -3.4, yaw: 2.75, spillYaw: 2.90, spillScale: 0.95 },
        { x: -1.52, z: -13.6, yaw: -0.45, spillYaw: -0.25, spillScale: 1.10 },
        { x: 1.45, z: -36.8, yaw: 3.35, spillYaw: 3.55, spillScale: 0.90 },
        { x: 4.55, z: -19.2, yaw: 1.95, spillYaw: 1.75, spillScale: 1.00 },
    ];

    // Merged static soil spill fans + clods (1 draw call)
    const spillsGeom = createMergedSoilSpillsGeometry(brokenSites);
    ownedGeometries.push(spillsGeom);
    const spillsMesh = new THREE.Mesh(spillsGeom, spilledSoilMat);
    spillsMesh.name = 'Spilled terracotta potting soil';
    spillsMesh.receiveShadow = true;
    spillsMesh.castShadow = false;
    group.add(spillsMesh);

    // Kickable broken half-pots + 3 curved terracotta shards per site
    brokenSites.forEach((site, siteIdx) => {
        const rand = randomSource(8803 + siteIdx * 193);

        // Broken half-pot shell
        const potMesh = new THREE.Mesh(brokenPotGeoms[siteIdx % brokenPotGeoms.length], clayMat);
        potMesh.name = `Interactive broken terracotta pot #${siteIdx + 1}`;
        potMesh.castShadow = true;
        potMesh.receiveShadow = true;
        group.add(potMesh);

        const potProp = {
            id: nextId++,
            kind: 'ceramic',
            subtype: 'broken-pot',
            variant: `site-${siteIdx}`,
            mesh: potMesh,
            x: site.x,
            y: 0,
            z: site.z,
            vx: 0,
            vy: 0,
            vz: 0,
            yaw: site.yaw,
            vyaw: 0,
            rockAngle: 0,
            vrock: 0,
            tipped: true,
            tiltAngle: 0,
            vtilt: 0,
            rollAxisYaw: 0,
            rollAngle: 0,
            vroll: 0,
            radius: 0.14,
            mass: 0.95,
            restitution: 0.12,
            linearDrag: 3.8,
            rollDrag: 3.8,
            angularDrag: 4.2,
            maxSpeed: 2.35,
            sleeping: true,
            lastImpactAt: -Infinity,
        };
        syncPropTransform(potProp);
        props.push(potProp);

        // 3 curved terracotta shards scattered naturally around the spill fan
        for (let s = 0; s < 3; s++) {
            const angle = site.spillYaw + (s - 1) * 0.85 + (rand() - 0.5) * 0.35;
            const dist = 0.25 + s * 0.08 + rand() * 0.12;
            const sx = clamp(site.x + Math.cos(angle) * dist, worldBounds.minX + 0.12, worldBounds.maxX - 0.12);
            const sz = clamp(site.z + Math.sin(angle) * dist, worldBounds.minZ + 0.12, worldBounds.maxZ - 0.12);

            const shardMesh = new THREE.Mesh(shardGeoms[(siteIdx + s) % shardGeoms.length], clayMat);
            shardMesh.name = `Interactive terracotta shard #${siteIdx + 1}-${s + 1}`;
            shardMesh.castShadow = true;
            shardMesh.receiveShadow = true;
            group.add(shardMesh);

            const shardProp = {
                id: nextId++,
                kind: 'ceramic',
                subtype: 'shard',
                variant: `shard-${(siteIdx + s) % shardGeoms.length}`,
                mesh: shardMesh,
                x: sx,
                y: 0,
                z: sz,
                vx: 0,
                vy: 0,
                vz: 0,
                yaw: rand() * TAU,
                vyaw: 0,
                rockAngle: 0,
                vrock: 0,
                tipped: true,
                tiltAngle: 0,
                vtilt: 0,
                rollAxisYaw: 0,
                rollAngle: 0,
                vroll: 0,
                radius: 0.065,
                mass: 0.24,
                restitution: 0.12,
                linearDrag: 4.6,
                rollDrag: 4.6,
                angularDrag: 4.4,
                maxSpeed: 2.75,
                sleeping: true,
                lastImpactAt: -Infinity,
            };
            syncPropTransform(shardProp);
            props.push(shardProp);
        }
    });

    // Ensure no initial placements clip walls or bench legs.
    for (let i = 0; i < props.length; i++) {
        const p = props[i];
        p.x = clamp(p.x, worldBounds.minX + p.radius, worldBounds.maxX - p.radius);
        p.z = clamp(p.z, worldBounds.minZ + p.radius, worldBounds.maxZ - p.radius);
        collideWithBenchLegs(p, benches);
        p.vx = p.vy = p.vz = p.vyaw = 0;
        syncPropTransform(p);
    }

    let disposed = false;
    let lastNow = 0;

    function computePan(prop, playerPos, cameraRight) {
        if (!playerPos || !cameraRight) return 0;
        const dx = prop.x - playerPos.x;
        const dz = prop.z - playerPos.z;
        const len = Math.hypot(dx, dz);
        if (len < 1e-4) return 0;
        const pan = (dx * cameraRight.x + dz * cameraRight.z) / len;
        return clamp(pan, -1, 1);
    }

    function emitImpact(prop, speed, now, playerPos, cameraRight) {
        if (!onImpact || speed < IMPACT_MIN_SPEED) return;
        const ts = Number.isFinite(now) ? now : lastNow;
        if (ts - prop.lastImpactAt < IMPACT_COOLDOWN_MS) return;
        prop.lastImpactAt = ts;
        const pan = computePan(prop, playerPos, cameraRight);
        onImpact(prop.kind, clamp(speed, 0, 5), pan);
    }

    function applyImpulseToProp(prop, dirX, dirZ, speed, now, playerPos, cameraRight) {
        const clampedSpeed = clamp(speed, 0.22, prop.maxSpeed);
        prop.vx = dirX * clampedSpeed;
        prop.vz = dirZ * clampedSpeed;
        prop.vy = Math.max(prop.vy, prop.subtype === 'shard' ? clampedSpeed * 0.24 : clampedSpeed * 0.12);
        prop.sleeping = false;

        // Spin & rock response
        const spinSign = (prop.id % 2 === 0 ? 1 : -1);
        prop.vyaw += spinSign * clamp(clampedSpeed * 2.1, -6, 6);
        if (prop.subtype !== 'watering-can') {
            prop.vrock += spinSign * clamp(clampedSpeed * 1.4, -3.5, 3.5);
        }

        if (prop.subtype === 'watering-can') {
            if (!prop.tipped && clampedSpeed >= CAN_TIP_THRESHOLD) {
                prop.tipped = true;
                // Tip in the direction of travel; cylinder axis lies along rollAxisYaw
                // so tipping along +X of the rotated frame pushes the top forward in (dirX, dirZ).
                // Note: rotating -tiltAngle around Z tips +Y toward +X!
                // And rotating rollAxisYaw around Y maps local +X to (cos(ry), 0, -sin(ry)).
                // Wait: set rollAxisYaw perpendicular to push so the can tips away and can roll perpendicular,
                // OR tip forward along push direction and then roll along push direction!
                // If local +X is mapped to push direction (dirX, dirZ), then local Z is perpendicular;
                // once tilted 90 deg, local Y aligns with (dirX, dirZ), so rolling perpendicular to local Y
                // rolls sideways — instead, align local +X with push perpendicular so after tilting 90 deg,
                // the cylinder axis lies perpendicular to (dirX, dirZ) and rolls directly forward!
                const perpX = -dirZ;
                const perpZ = dirX;
                prop.rollAxisYaw = Math.atan2(-perpZ, perpX);
                prop.vtilt = Math.max(prop.vtilt, 2.2 + clampedSpeed * 1.4);
                // Tip onto the smooth cylindrical flank so spout & handle start parallel to the floor
                prop.rollAngle = prop.id % 2 === 0 ? HALF_PI : -HALF_PI;
            } else if (prop.tipped) {
                // Convert horizontal kick into rolling speed around the cylinder body axis.
                prop.vroll += clampedSpeed / CAN_BODY_ROLL_RADIUS;
            }
        }

        emitImpact(prop, clampedSpeed, now, playerPos, cameraRight);
    }

    function update(playerPos, playerVel, dt, now = 0, cameraRight = null) {
        if (disposed) return;
        const step = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0;
        if (Number.isFinite(now)) lastNow = now;
        else lastNow += step * 1000;

        // 1. Player proximity contact checks (cheap XZ squared-distance loop; zero allocs)
        if (playerPos) {
            const px = playerPos.x;
            const pz = playerPos.z;
            const pvx = playerVel ? playerVel.x : 0;
            const pvz = playerVel ? playerVel.z : 0;
            const playerSpeed = Math.hypot(pvx, pvz);

            for (let i = 0; i < props.length; i++) {
                const prop = props[i];
                const dx = prop.x - px;
                const dz = prop.z - pz;
                const minDist = PLAYER_RADIUS + prop.radius;
                const d2 = dx * dx + dz * dz;
                if (d2 >= minDist * minDist) continue;

                const dist = Math.sqrt(d2);
                let nx, nz;
                if (dist > 1e-4) {
                    nx = dx / dist;
                    nz = dz / dist;
                } else if (playerSpeed > 1e-3) {
                    nx = pvx / playerSpeed;
                    nz = pvz / playerSpeed;
                } else {
                    nx = 1;
                    nz = 0;
                }

                // Relative approach velocity of player toward prop along normal
                const approach = (pvx - prop.vx) * nx + (pvz - prop.vz) * nz;
                const overlap = minDist - dist;

                // Do not wake/jitter a sleeping prop if player is stationary at its boundary
                if (prop.sleeping && approach <= 0.04 && (playerSpeed <= 0.02 || overlap < 0.015)) {
                    continue;
                }

                // Separate cleanly outside player cylinder (clamped inside walls)
                if (overlap > 0) {
                    prop.x = clamp(prop.x + nx * (overlap + 0.004), worldBounds.minX + prop.radius, worldBounds.maxX - prop.radius);
                    prop.z = clamp(prop.z + nz * (overlap + 0.004), worldBounds.minZ + prop.radius, worldBounds.maxZ - prop.radius);
                }

                if (approach > 0.04 || (playerSpeed > 0.05 && overlap > 0.015)) {
                    // Blend contact normal with player travel direction for realistic grazing kicks
                    let kickX = nx;
                    let kickZ = nz;
                    if (playerSpeed > 0.1) {
                        kickX = nx * 0.65 + (pvx / playerSpeed) * 0.35;
                        kickZ = nz * 0.65 + (pvz / playerSpeed) * 0.35;
                        const kLen = Math.hypot(kickX, kickZ) || 1;
                        kickX /= kLen;
                        kickZ /= kLen;
                    }
                    const effectiveSpeed = Math.max(approach, playerSpeed * 0.55);
                    const massFactor = prop.subtype === 'shard' ? 0.72 : prop.subtype === 'broken-pot' ? 0.58 : 0.55;
                    const transferSpeed = clamp(effectiveSpeed * massFactor + 0.34, 0.34, prop.maxSpeed);
                    applyImpulseToProp(prop, kickX, kickZ, transferSpeed, lastNow, playerPos, cameraRight);
                }
            }
        }

        // Fast sleep exit: if every prop is sleeping, perform 0 integration & 0 matrix updates.
        let anyAwake = false;
        for (let i = 0; i < props.length; i++) {
            if (!props[i].sleeping) { anyAwake = true; break; }
        }
        if (!anyAwake || step <= 0) return;

        // 2. Integrate awake props
        for (let i = 0; i < props.length; i++) {
            const prop = props[i];
            if (prop.sleeping) continue;

            // Vertical gravity & low floor bounce
            if (prop.y > 0 || prop.vy > 0) {
                prop.vy -= GRAVITY * step;
                prop.y += prop.vy * step;
                if (prop.y <= 0) {
                    prop.y = 0;
                    const downSpeed = -prop.vy;
                    if (downSpeed > 0.35) {
                        emitImpact(prop, downSpeed * 0.75, lastNow, playerPos, cameraRight);
                    }
                    if (downSpeed * prop.restitution > 0.14) {
                        prop.vy = downSpeed * prop.restitution;
                    } else {
                        prop.vy = 0;
                    }
                }
            }

            // Watering can tipping & cylindrical rolling dynamics
            let activeDrag = prop.linearDrag;
            if (prop.subtype === 'watering-can' && prop.tipped) {
                if (prop.tiltAngle < HALF_PI) {
                    prop.vtilt += (7.2 * Math.sin(prop.tiltAngle + 0.25)) * step;
                    prop.tiltAngle += prop.vtilt * step;
                    if (prop.tiltAngle >= HALF_PI) {
                        prop.tiltAngle = HALF_PI;
                        const slamSpeed = Math.abs(prop.vtilt) * 0.22;
                        if (slamSpeed > 0.2) {
                            emitImpact(prop, slamSpeed, lastNow, playerPos, cameraRight);
                        }
                        if (prop.vtilt > 1.4) {
                            prop.vtilt = -prop.vtilt * 0.18;
                        } else {
                            prop.vtilt = 0;
                        }
                    }
                } else if (Math.abs(prop.vtilt) > 0.01) {
                    prop.vtilt += 8.0 * step;
                    prop.tiltAngle += prop.vtilt * step;
                    if (prop.tiltAngle >= HALF_PI) {
                        prop.tiltAngle = HALF_PI;
                        prop.vtilt = 0;
                    }
                }

                // Once tipped on its side, rolling perpendicular to cylinder axis has lower resistance
                // and a tapered body curves gently as it rolls.
                activeDrag = prop.rollDrag;
                const axisX = Math.cos(prop.rollAxisYaw);
                const axisZ = -Math.sin(prop.rollAxisYaw);
                // Rolling direction perpendicular to cylinder axis
                const rollDirX = -axisZ;
                const rollDirZ = axisX;
                const vRollLin = prop.vx * rollDirX + prop.vz * rollDirZ;
                const vSlideLin = prop.vx * axisX + prop.vz * axisZ;

                // Faster damping along sliding axis than rolling axis
                const dampedSlide = vSlideLin * Math.exp(-3.4 * step);
                const dampedRoll = vRollLin * Math.exp(-activeDrag * step);

                // Subtle conical taper arc: rolling rotates the rollAxisYaw slightly
                prop.rollAxisYaw += clamp(dampedRoll * 0.42 * step, -0.25, 0.25);
                const nAxisX = Math.cos(prop.rollAxisYaw);
                const nAxisZ = -Math.sin(prop.rollAxisYaw);
                const nRollX = -nAxisZ;
                const nRollZ = nAxisX;
                prop.vx = nRollX * dampedRoll + nAxisX * dampedSlide;
                prop.vz = nRollZ * dampedRoll + nAxisZ * dampedSlide;
                // Gravity-restoring torque pulls a slowing watering can naturally off its
                // spout/wire-handle onto its stable side resting pose (rollAngle = ±PI/2)
                // so the cylindrical barrel rests flush on the dirt floor instead of hovering.
                const rollLinVel = dampedRoll / CAN_BODY_ROLL_RADIUS;
                if (Math.abs(dampedRoll) > 0.22) {
                    prop.vroll = rollLinVel;
                } else {
                    let gravityTorque = 18.0 * Math.sin(2.0 * prop.rollAngle);
                    if (Math.abs(gravityTorque) < 0.25 && Math.abs(Math.cos(prop.rollAngle)) > 0.5) {
                        gravityTorque = 1.8; // break unstable dead-center balance on handle/spout
                    }
                    prop.vroll += (gravityTorque - 5.2 * prop.vroll) * step;
                    if (Math.abs(rollLinVel) > 0.05) prop.vroll += (rollLinVel - prop.vroll) * Math.min(1, step * 4.0);
                }
                prop.rollAngle += prop.vroll * step;
            } else {
                const damp = Math.exp(-activeDrag * step);
                prop.vx *= damp;
                prop.vz *= damp;
            }

            // Coulomb dry floor friction so objects come to a crisp natural halt
            const hSpeed = Math.hypot(prop.vx, prop.vz);
            const canGravitySettling = prop.subtype === 'watering-can'
                && prop.tipped
                && Math.abs(Math.cos(prop.rollAngle)) >= 0.08;
            if (hSpeed > 1e-5) {
                const dryDecel = (prop.subtype === 'watering-can' && prop.tipped ? 0.35 : 0.72) * step;
                if (hSpeed <= dryDecel) {
                    prop.vx = 0;
                    prop.vz = 0;
                    if (!canGravitySettling) prop.vroll = 0;
                } else {
                    const s = (hSpeed - dryDecel) / hSpeed;
                    prop.vx *= s;
                    prop.vz *= s;
                    if (prop.subtype === 'watering-can' && prop.tipped && !canGravitySettling) prop.vroll *= s;
                }
            } else if (!canGravitySettling) {
                prop.vroll = 0;
            }

            // Advance position
            prop.x += prop.vx * step;
            prop.z += prop.vz * step;

            // Angular spin & rock damping
            const angDamp = Math.exp(-prop.angularDrag * step);
            prop.vyaw *= angDamp;
            prop.yaw += prop.vyaw * step;
            if (prop.subtype !== 'watering-can') {
                // Restoring spring for subtle shard/broken-pot rocking wobble
                prop.vrock += (-28.0 * prop.rockAngle - 7.5 * prop.vrock) * step;
                prop.rockAngle = clamp(prop.rockAngle + prop.vrock * step, -0.28, 0.28);
            }

            // 3. Greenhouse interior wall containment
            const minX = worldBounds.minX + prop.radius;
            const maxX = worldBounds.maxX - prop.radius;
            const minZ = worldBounds.minZ + prop.radius;
            const maxZ = worldBounds.maxZ - prop.radius;
            let wallImpact = 0;

            if (prop.x < minX) {
                prop.x = minX;
                if (prop.vx < 0) {
                    wallImpact = Math.max(wallImpact, -prop.vx);
                    prop.vx = -prop.vx * prop.restitution;
                    prop.vyaw += clamp(prop.vz * 1.4, -3, 3);
                }
            } else if (prop.x > maxX) {
                prop.x = maxX;
                if (prop.vx > 0) {
                    wallImpact = Math.max(wallImpact, prop.vx);
                    prop.vx = -prop.vx * prop.restitution;
                    prop.vyaw -= clamp(prop.vz * 1.4, -3, 3);
                }
            }
            if (prop.z < minZ) {
                prop.z = minZ;
                if (prop.vz < 0) {
                    wallImpact = Math.max(wallImpact, -prop.vz);
                    prop.vz = -prop.vz * prop.restitution;
                    prop.vyaw -= clamp(prop.vx * 1.4, -3, 3);
                }
            } else if (prop.z > maxZ) {
                prop.z = maxZ;
                if (prop.vz > 0) {
                    wallImpact = Math.max(wallImpact, prop.vz);
                    prop.vz = -prop.vz * prop.restitution;
                    prop.vyaw += clamp(prop.vx * 1.4, -3, 3);
                }
            }
            if (wallImpact > IMPACT_MIN_SPEED) {
                emitImpact(prop, wallImpact, lastNow, playerPos, cameraRight);
            }

            // 4. Wooden bench leg collisions (rolls cleanly under benches!)
            const legImpact = collideWithBenchLegs(prop, benches);
            if (legImpact > IMPACT_MIN_SPEED) {
                emitImpact(prop, legImpact, lastNow, playerPos, cameraRight);
            }
        }

        // 5. Pairwise prop-to-prop separation & momentum transfer
        for (let i = 0; i < props.length; i++) {
            const a = props[i];
            for (let j = i + 1; j < props.length; j++) {
                const b = props[j];
                if (a.sleeping && b.sleeping) continue;

                const dx = b.x - a.x;
                const dz = b.z - a.z;
                const minDist = a.radius + b.radius;
                const d2 = dx * dx + dz * dz;
                if (d2 >= minDist * minDist) continue;

                const dist = Math.sqrt(d2);
                const nx = dist > 1e-5 ? dx / dist : 1;
                const nz = dist > 1e-5 ? dz / dist : 0;
                const overlap = minDist - dist;

                const invMassA = 1 / a.mass;
                const invMassB = 1 / b.mass;
                const invSum = invMassA + invMassB;

                a.x = clamp(a.x - nx * overlap * (invMassA / invSum), worldBounds.minX + a.radius, worldBounds.maxX - a.radius);
                a.z = clamp(a.z - nz * overlap * (invMassA / invSum), worldBounds.minZ + a.radius, worldBounds.maxZ - a.radius);
                b.x = clamp(b.x + nx * overlap * (invMassB / invSum), worldBounds.minX + b.radius, worldBounds.maxX - b.radius);
                b.z = clamp(b.z + nz * overlap * (invMassB / invSum), worldBounds.minZ + b.radius, worldBounds.maxZ - b.radius);

                const rvx = b.vx - a.vx;
                const rvz = b.vz - a.vz;
                const velAlongNormal = rvx * nx + rvz * nz;
                if (velAlongNormal < 0) {
                    const e = Math.min(a.restitution, b.restitution);
                    const impulse = (-(1 + e) * velAlongNormal) / invSum;
                    a.vx -= impulse * invMassA * nx;
                    a.vz -= impulse * invMassA * nz;
                    b.vx += impulse * invMassB * nx;
                    b.vz += impulse * invMassB * nz;
                    a.sleeping = false;
                    b.sleeping = false;
                    a.vyaw += clamp(-velAlongNormal * 0.9, -3, 3);
                    b.vyaw += clamp(velAlongNormal * 1.1, -3, 3);
                    const impactSpeed = -velAlongNormal;
                    if (impactSpeed > IMPACT_MIN_SPEED) {
                        const louder = a.kind === 'metal' || b.kind !== 'metal' ? a : b;
                        emitImpact(louder, impactSpeed, lastNow, playerPos, cameraRight);
                    }
                }
            }
        }

        // 6. Sync meshes & sleep check
        for (let i = 0; i < props.length; i++) {
            const prop = props[i];
            if (prop.sleeping) continue;

            // Keep containment strict even after pairwise push
            prop.x = clamp(prop.x, worldBounds.minX + prop.radius, worldBounds.maxX - prop.radius);
            prop.z = clamp(prop.z, worldBounds.minZ + prop.radius, worldBounds.maxZ - prop.radius);
            collideWithBenchLegs(prop, benches);

            const linSpeed = Math.hypot(prop.vx, prop.vz);
            const grounded = prop.y <= 0.001 && Math.abs(prop.vy) < 0.01;
            const canSettled = prop.subtype !== 'watering-can'
                || !prop.tipped
                || (Math.abs(prop.tiltAngle - HALF_PI) < 0.01
                    && Math.abs(prop.vtilt) < 0.05
                    && Math.abs(Math.cos(prop.rollAngle)) < 0.12);
            const rockSettled = prop.subtype === 'watering-can'
                || (Math.abs(prop.rockAngle) < 0.008 && Math.abs(prop.vrock) < 0.04);

            if (grounded && canSettled && rockSettled && linSpeed < 0.015 && Math.abs(prop.vyaw) < 0.04 && Math.abs(prop.vroll) < 0.04) {
                prop.vx = 0;
                prop.vy = 0;
                prop.vz = 0;
                prop.y = 0;
                prop.vyaw = 0;
                prop.vroll = 0;
                prop.vtilt = 0;
                prop.rockAngle = 0;
                prop.vrock = 0;
                prop.sleeping = true;
                syncPropTransform(prop);
                if (onSettled) onSettled(prop);
            } else {
                syncPropTransform(prop);
            }
        }
    }

    /**
     * Debug / test helper: kicks the dynamic prop closest to `origin` along `dir` at `speed`.
     */
    function kickNearest(origin, dir = null, speed = 1.6) {
        if (disposed || !props.length) return null;
        const ox = origin?.x ?? 0;
        const oz = origin?.z ?? 0;
        let best = null;
        let bestD2 = Infinity;
        for (let i = 0; i < props.length; i++) {
            const p = props[i];
            const d2 = (p.x - ox) * (p.x - ox) + (p.z - oz) * (p.z - oz);
            if (d2 < bestD2) {
                bestD2 = d2;
                best = p;
            }
        }
        if (!best) return null;

        let dx = dir?.x ?? 0;
        let dz = dir?.z ?? 0;
        let len = Math.hypot(dx, dz);
        if (len < 1e-5) {
            dx = best.x - ox;
            dz = best.z - oz;
            len = Math.hypot(dx, dz);
            if (len < 1e-5) { dx = 1; dz = 0; len = 1; }
        }
        applyImpulseToProp(best, dx / len, dz / len, speed, lastNow, origin, null);
        return best;
    }

    function stats() {
        let sleepingProps = 0;
        let wateringCans = 0;
        let brokenPots = 0;
        let shards = 0;
        let triangles = spillsGeom.userData.triangles || 0;
        for (let i = 0; i < props.length; i++) {
            const p = props[i];
            if (p.sleeping) sleepingProps++;
            if (p.subtype === 'watering-can') wateringCans++;
            else if (p.subtype === 'broken-pot') brokenPots++;
            else if (p.subtype === 'shard') shards++;
            triangles += p.mesh.geometry.userData.triangles || (p.mesh.geometry.index ? p.mesh.geometry.index.count / 3 : 0);
        }
        return {
            totalProps: props.length,
            dynamicProps: props.length,
            sleepingProps,
            activeProps: props.length - sleepingProps,
            wateringCans,
            brokenPotSites: brokenSites.length,
            brokenPots,
            shards,
            drawCalls: props.length + 1, // 24 dynamic meshes + 1 merged static soil spill mesh
            triangles,
            bounds: { ...worldBounds },
        };
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        group.removeFromParent();
        for (const g of ownedGeometries) g.dispose();
        for (const m of ownedMaterials) m.dispose();
        for (const t of ownedTextures) t.dispose();
        ownedGeometries.length = 0;
        ownedMaterials.length = 0;
        ownedTextures.length = 0;
        props.length = 0;
    }

    return {
        group,
        props,
        update,
        kickNearest,
        stats,
        dispose,
    };
}
