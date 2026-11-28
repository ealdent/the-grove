import * as THREE from 'three';

/**
 * Potted plant realism details, closed-manifold cultivar geometries, growth-stage
 * botanical logic, and zero-CPU GPU shader hooks for PlantBatches (Three.js r160+).
 *
 * Strictly compatible with PlantBatches:
 *  - Source materials remain 100% stock (never mutated).
 *  - Shaders are injected ONLY onto cloned batch materials via patchBatchMaterial().
 *  - Shared geometries carry userData.shared = true and stable userData.batchKey.
 */

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const RADIAL_SEGMENTS = 20;

export const CULTIVARS = Object.freeze(['broadleaf', 'lance', 'variegated', 'bushy']);

const SOIL_DRY_PEAT = new THREE.Color(0x8c765c);
const SOIL_WARM_LOAM = new THREE.Color(0x5a442d);
const SOIL_DAMP_HUMUS = new THREE.Color(0x342619);

const FOLIAGE_HEALTHY = new THREE.Color(0x819456);
const FOLIAGE_YELLOW = new THREE.Color(0x9a8443);
const FOLIAGE_BROWN = new THREE.Color(0x5a3a20);
const YOUNG_SHOOT_TINT = new THREE.Color(0xa6bd67);
const BUD_WARM_TINT = new THREE.Color(0xdcc99c);

// Scratch colors for zero-allocation update paths.
const _scratchColor = new THREE.Color();
const _scratchShoot = new THREE.Color();
const _scratchBud = new THREE.Color();

const sharedCache = new Map();

function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
}

function slotRandom(index, stream) {
    let h = (Math.imul(index | 0, 374761393) + Math.imul(stream | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = h ^ (h >>> 16);
    return ((h >>> 0) % 100000) / 100000;
}

function randomSource(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let n = Math.imul(state ^ (state >>> 15), state | 1);
        n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
}

function cachedGeometry(key, factory, externalCache = null) {
    if (typeof externalCache === 'function') {
        const g = externalCache(key, factory);
        g.userData.shared = true;
        g.userData.batchKey ||= key;
        return g;
    }
    if (!sharedCache.has(key)) {
        const g = factory();
        g.userData.shared = true;
        g.userData.batchKey ||= key;
        sharedCache.set(key, g);
    }
    return sharedCache.get(key);
}

/**
 * Dispose module-owned shared geometries (for clean teardown / test resets).
 */
export function disposePlantDetailResources() {
    for (const geom of sharedCache.values()) geom.dispose();
    sharedCache.clear();
}

/**
 * 5 authentic kiln-fired terracotta shades. High-value gentle tints calibrated so
 * multiplying against photographed clay preserves warm fired clay without muddying.
 */
export function getRealisticPotTints() {
    return [
        new THREE.Color(0xf8e9dc), // pale bisque buff
        new THREE.Color(0xf2d9c6), // classic Tuscan terracotta
        new THREE.Color(0xe4bfa6), // kiln-blushed salmon clay
        new THREE.Color(0xd9b59e), // iron-rich sienna firing
        new THREE.Color(0xe8cfc0), // weathered sun-faded rose
    ];
}

/**
 * Compute soil moisture color from health (0..100) and recent waterBoost (0..1).
 * Freshly watered dark damp humus (0x342619) -> warm loam -> pale dusty dry peat (0x8c765c).
 * Writes into `out` to allow zero-allocation updates.
 */
export function computeSoilMoistureColor(health, waterBoost = 0, out = new THREE.Color()) {
    const h = clamp(Number.isFinite(health) ? health / 100 : 1, 0, 1);
    const boost = clamp(Number.isFinite(waterBoost) ? waterBoost : 0, 0, 1);
    const moisture = clamp(h * 0.78 + boost * 0.42, 0, 1);
    if (moisture <= 0.5) {
        out.copy(SOIL_DRY_PEAT).lerp(SOIL_WARM_LOAM, moisture * 2);
    } else {
        out.copy(SOIL_WARM_LOAM).lerp(SOIL_DAMP_HUMUS, (moisture - 0.5) * 2);
    }
    return out;
}

// --- Closed 2-Manifold Geometry Builders ---

function buildClosedLatheGeometry({ name, batchKey, profile, radialSegments = RADIAL_SEGMENTS, colorFn = null, bumpFn = null }) {
    const rings = [];
    if (profile[0].r > 1e-6) rings.push({ r: 0, y: profile[0].y, v: profile[0].v });
    for (const p of profile) rings.push(p);
    const last = profile[profile.length - 1];
    if (last.r > 1e-6) rings.push({ r: 0, y: last.y, v: last.v });

    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];

    const sampleColor = (y, r, angle, v) => {
        if (!colorFn) return [1, 1, 1];
        const c = colorFn(y, r, angle, v);
        return [clamp(c[0], 0, 1), clamp(c[1], 0, 1), clamp(c[2], 0, 1)];
    };

    // Bottom pole (index 0)
    const botC = sampleColor(rings[0].y, 0, 0, rings[0].v);
    positions.push(0, rings[0].y, 0);
    colors.push(botC[0], botC[1], botC[2]);
    uvs.push(0.5, clamp(rings[0].v, 0, 1));

    const midCount = rings.length - 2;
    for (let ri = 0; ri < midCount; ri++) {
        const ring = rings[ri + 1];
        for (let j = 0; j < radialSegments; j++) {
            const a = (j / radialSegments) * TAU;
            const mod = bumpFn ? bumpFn(ring.y, ring.r, a, ring.v) : 0;
            const rr = Math.max(1e-4, ring.r + mod);
            positions.push(Math.cos(a) * rr, ring.y, Math.sin(a) * rr);
            const col = sampleColor(ring.y, rr, a, ring.v);
            colors.push(col[0], col[1], col[2]);
            uvs.push(j / radialSegments, clamp(ring.v, 0, 1));
        }
    }

    const topPole = positions.length / 3;
    const topRing = rings[rings.length - 1];
    const topC = sampleColor(topRing.y, 0, 0, topRing.v);
    positions.push(0, topRing.y, 0);
    colors.push(topC[0], topC[1], topC[2]);
    uvs.push(0.5, clamp(topRing.v, 0, 1));

    // Bottom cap (-Y outward)
    for (let j = 0; j < radialSegments; j++) {
        const curr = 1 + j;
        const next = 1 + ((j + 1) % radialSegments);
        indices.push(0, curr, next);
    }

    // Side quads (radially outward)
    for (let ri = 0; ri < midCount - 1; ri++) {
        const base = 1 + ri * radialSegments;
        const up = base + radialSegments;
        for (let j = 0; j < radialSegments; j++) {
            const nj = (j + 1) % radialSegments;
            const a = base + j;
            const b = base + nj;
            const c = up + j;
            const d = up + nj;
            indices.push(a, c, d, a, d, b);
        }
    }

    // Top cap (+Y outward)
    const lastBase = 1 + (midCount - 1) * radialSegments;
    for (let j = 0; j < radialSegments; j++) {
        const curr = lastBase + j;
        const next = lastBase + ((j + 1) % radialSegments);
        indices.push(topPole, next, curr);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = name;
    geometry.userData.batchKey = batchKey;
    geometry.userData.parts = [{
        name,
        vertexStart: 0,
        vertexCount: positions.length / 3,
        indexStart: 0,
        indexCount: indices.length,
    }];
    return geometry;
}

/**
 * Patina vertex-color helper for porous terracotta pots and saucers:
 * - Subtle chalky mineral efflorescence near upper rim
 * - Subtle damp darkening and olive-moss tint near base where water wicks
 */
function terracottaPatinaColor(normH, angle, isInterior = false) {
    const wave = 0.5 + 0.5 * Math.sin(angle * 3.0 + normH * 5.2);
    const micro = 0.5 + 0.5 * Math.sin(angle * 7.0 - normH * 9.0);
    const rimSalt = smoothstep(0.68, 0.98, normH) * (0.45 + 0.55 * wave) * (isInterior ? 0.35 : 1.0);
    const baseMoss = (1.0 - smoothstep(0.0, 0.36, normH)) * (0.55 + 0.45 * micro);

    // Base warm clay
    let r = 0.92 + (wave - 0.5) * 0.04;
    let g = 0.90 + (wave - 0.5) * 0.03;
    let b = 0.88 + (wave - 0.5) * 0.03;

    // Damp base + subtle olive moss patina
    r = r * (1.0 - baseMoss * 0.22);
    g = g * (1.0 - baseMoss * 0.14);
    b = b * (1.0 - baseMoss * 0.24);

    // Mineral hard-water salt efflorescence near rim
    r = r + (1.0 - r) * rimSalt * 0.72;
    g = g + (0.99 - g) * rimSalt * 0.72;
    b = b + (0.97 - b) * rimSalt * 0.68;

    if (isInterior) {
        r *= 0.86;
        g *= 0.85;
        b *= 0.83;
    }
    return [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
}

/**
 * Weathered terracotta drainage saucer (20 radial segs, closed manifold).
 * Rests cleanly on bench y = 0 beneath each pot (outer rim radius 0.148, height 0.025).
 */
export function createPotSaucerGeometry() {
    return buildClosedLatheGeometry({
        name: 'Weathered terracotta pot saucer',
        batchKey: 'patina-pot-saucer-20',
        radialSegments: RADIAL_SEGMENTS,
        profile: [
            { r: 0.0, y: 0.0, v: 0.02 },
            { r: 0.118, y: 0.0, v: 0.08 },
            { r: 0.145, y: 0.020, v: 0.38 },
            { r: 0.148, y: 0.025, v: 0.52 },
            { r: 0.140, y: 0.025, v: 0.62 },
            { r: 0.116, y: 0.007, v: 0.88 },
            { r: 0.0, y: 0.006, v: 0.98 },
        ],
        colorFn: (y, r, angle, v) => {
            const isInner = v > 0.58;
            const normH = clamp(y / 0.025, 0, 1);
            return terracottaPatinaColor(isInner ? normH * 0.45 : normH, angle, isInner);
        },
    });
}

/**
 * Patinated closed terracotta pot body (20 radial segs, height 0.20 centered at y = 0).
 * Drop-in compatible with app.js (`body.position.y = 0.1`, base at y = 0.0, top at y = 0.20).
 */
export function createPatinaPotBodyGeometry() {
    return buildClosedLatheGeometry({
        name: 'Patina terracotta pot body',
        batchKey: 'patina-pot-body-20',
        radialSegments: RADIAL_SEGMENTS,
        profile: [
            { r: 0.0, y: -0.098, v: 0.0 },
            { r: 0.105, y: -0.100, v: 0.03 },
            { r: 0.118, y: -0.048, v: 0.28 },
            { r: 0.136, y: 0.024, v: 0.62 },
            { r: 0.155, y: 0.100, v: 0.95 },
            { r: 0.143, y: 0.100, v: 0.98 },
            { r: 0.136, y: 0.064, v: 0.82 },
            { r: 0.0, y: 0.058, v: 0.50 },
        ],
        colorFn: (y, r, angle, v) => {
            const normH = clamp((y + 0.10) / 0.20, 0, 1);
            const isInterior = v >= 0.96 || (y > 0.04 && r < 0.140);
            return terracottaPatinaColor(normH, angle, isInterior);
        },
    });
}

/**
 * Patinated closed terracotta pot rim (20 radial segs x 8 tube segs).
 * Oriented in the XY plane like TorusGeometry(0.155, 0.012, 8, 20) so
 * `rim.rotation.x = Math.PI / 2; rim.position.y = 0.205` drops straight in.
 */
export function createPatinaPotRimGeometry() {
    const radialSegs = RADIAL_SEGMENTS;
    const tubeSegs = 8;
    const majorR = 0.155;
    const tubeR = 0.0125;

    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i < radialSegs; i++) {
        const u = i / radialSegs;
        const theta = u * TAU;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);
        for (let j = 0; j < tubeSegs; j++) {
            const v = j / tubeSegs;
            const phi = v * TAU;
            const cp = Math.cos(phi);
            const sp = Math.sin(phi);
            // Slightly hand-thrown oval lip profile (flatter top, fuller outer collar)
            const rOffset = cp * tubeR * 1.05;
            const zOffset = sp * tubeR * 0.92;
            const rad = majorR + rOffset;
            positions.push(ct * rad, st * rad, zOffset);

            // Mineral salt crust concentrated along upper-outer shoulder of the rim
            const saltAmt = clamp((0.55 - sp * 0.45) * (0.65 + 0.35 * Math.sin(theta * 3.0 + 0.8)), 0, 1);
            const col = terracottaPatinaColor(0.75 + saltAmt * 0.25, theta, cp < -0.35);
            colors.push(col[0], col[1], col[2]);
            uvs.push(u, v);
        }
    }

    // Outward winding for torus in XY plane:
    // dTheta = (-sin, cos, 0), dPhi = (-sin(phi)*cos(theta), -sin(phi)*sin(theta), cos(phi))
    // cross(dTheta, dPhi) = (cos(theta)*cos(phi), sin(theta)*cos(phi), sin(phi)) -> OUTWARD!
    for (let i = 0; i < radialSegs; i++) {
        const ni = (i + 1) % radialSegs;
        for (let j = 0; j < tubeSegs; j++) {
            const nj = (j + 1) % tubeSegs;
            const a = i * tubeSegs + j;
            const b = ni * tubeSegs + j;
            const c = i * tubeSegs + nj;
            const d = ni * tubeSegs + nj;
            indices.push(a, b, d, a, d, c);
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = 'Patina terracotta pot rim';
    geometry.userData.batchKey = 'patina-pot-rim-20';
    geometry.userData.parts = [{
        name: 'Patina terracotta pot rim',
        vertexStart: 0,
        vertexCount: positions.length / 3,
        indexStart: 0,
        indexCount: indices.length,
    }];
    return geometry;
}

/**
 * Gently mounded irregular organic soil surface with closed underside and 4 small
 * merged soil micro-clods (20 radial segs, planar UVs for createScannedSoilMaterial).
 */
export function createPatinaSoilGeometry() {
    const steps = RADIAL_SEGMENTS;
    const rings = 4;
    const radius = 0.143;

    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];
    const parts = [];

    const pushVert = (x, y, z, u, v, shade) => {
        positions.push(x, y, z);
        colors.push(clamp(shade, 0, 1), clamp(shade * 0.99, 0, 1), clamp(shade * 0.97, 0, 1));
        uvs.push(clamp(u, 0, 1), clamp(v, 0, 1));
    };

    // 1. Main mounded soil disc (closed solid: top dome + vertical plug skirt + bottom cap)
    // Index 0: top center
    pushVert(0, 0.066, 0, 0.5, 0.5, 0.88);
    for (let ring = 1; ring <= rings; ring++) {
        const t = ring / rings;
        for (let j = 0; j < steps; j++) {
            const a = (j / steps) * TAU;
            const cx = Math.cos(a) * t;
            const cz = Math.sin(a) * t;
            const micro = (Math.sin(a * 5 + t * 4.3) * 0.0024 + Math.cos(a * 9 - t * 6.1) * 0.0014) * t;
            const y = 0.066 - t * t * 0.033 + micro;
            const shade = 0.87 + 0.10 * t + micro * 8.0;
            pushVert(cx * radius, y, cz * radius, cx * 0.5 + 0.5, cz * 0.5 + 0.5, shade);
        }
    }

    // Vertical outer plug collar + bottom cap closes the soil mound cleanly without knife-edge normals
    const outerStart = 1 + (rings - 1) * steps;
    const botRingStart = positions.length / 3;
    for (let j = 0; j < steps; j++) {
        const oi = (outerStart + j) * 3;
        const ou = (outerStart + j) * 2;
        pushVert(positions[oi], 0.012, positions[oi + 2], uvs[ou], uvs[ou + 1], 0.76);
    }
    const botCenter = positions.length / 3;
    pushVert(0, 0.012, 0, 0.5, 0.5, 0.72);

    // Top surface (+Y outward: cos/sin runs +X -> +Z, so (0, next, curr) has +Y normal)
    for (let ring = 1; ring <= rings; ring++) {
        for (let j = 0; j < steps; j++) {
            const curr = 1 + (ring - 1) * steps + j;
            const next = 1 + (ring - 1) * steps + ((j + 1) % steps);
            if (ring === 1) {
                indices.push(0, next, curr);
            } else {
                const prevCurr = curr - steps;
                const prevNext = next - steps;
                indices.push(prevCurr, prevNext, next, prevCurr, next, curr);
            }
        }
    }

    // Outer vertical collar wall (radially outward)
    for (let j = 0; j < steps; j++) {
        const nj = (j + 1) % steps;
        const tA = outerStart + j;
        const tB = outerStart + nj;
        const bA = botRingStart + j;
        const bB = botRingStart + nj;
        indices.push(tA, tB, bB, tA, bB, bA);
    }

    // Bottom closing cap (-Y outward)
    for (let j = 0; j < steps; j++) {
        const nj = (j + 1) % steps;
        indices.push(botCenter, botRingStart + j, botRingStart + nj);
    }

    parts.push({
        name: 'mounded potting soil',
        vertexStart: 0,
        vertexCount: positions.length / 3,
        indexStart: 0,
        indexCount: indices.length,
    });

    // 2. Four tiny closed organic soil micro-clods resting on the mound
    const clodSpecs = [
        { a: 0.65, dist: 0.052, r: 0.010, h: 0.008 },
        { a: 2.35, dist: 0.078, r: 0.012, h: 0.009 },
        { a: 4.10, dist: 0.062, r: 0.009, h: 0.007 },
        { a: 5.45, dist: 0.088, r: 0.011, h: 0.008 },
    ];
    for (let ci = 0; ci < clodSpecs.length; ci++) {
        const spec = clodSpecs[ci];
        const t = spec.dist / radius;
        const baseY = 0.066 - t * t * 0.033 - 0.002;
        const cx = Math.cos(spec.a) * spec.dist;
        const cz = Math.sin(spec.a) * spec.dist;
        const sides = 6;
        const vStart = positions.length / 3;
        const iStart = indices.length;

        // Bottom pole
        pushVert(cx, baseY, cz, 0.5 + cx * 3, 0.5 + cz * 3, 0.80);
        // Equator ring
        for (let j = 0; j < sides; j++) {
            const a = (j / sides) * TAU;
            const rr = spec.r * (0.85 + 0.25 * Math.sin(a * 2 + ci));
            const px = cx + Math.cos(a) * rr;
            const pz = cz + Math.sin(a) * rr;
            pushVert(px, baseY + spec.h * 0.48, pz, 0.5 + px * 3, 0.5 + pz * 3, 0.94);
        }
        // Top pole
        const topId = positions.length / 3;
        pushVert(cx, baseY + spec.h, cz, 0.5 + cx * 3, 0.5 + cz * 3, 0.98);

        for (let j = 0; j < sides; j++) {
            const curr = vStart + 1 + j;
            const next = vStart + 1 + ((j + 1) % sides);
            indices.push(vStart, curr, next);
            indices.push(topId, next, curr);
        }

        parts.push({
            name: `soil micro-clod #${ci + 1}`,
            vertexStart: vStart,
            vertexCount: positions.length / 3 - vStart,
            indexStart: iStart,
            indexCount: indices.length - iStart,
        });
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = 'Mounded organic potting soil';
    geometry.userData.batchKey = 'patina-pot-soil-20';
    geometry.userData.parts = parts;
    return geometry;
}

// --- Botanical Leaf, Seedling Cotyledon, and Apical Flower Bud Geometries ---

function resolveCultivarName(cultivar) {
    if (typeof cultivar === 'number') {
        return CULTIVARS[((cultivar | 0) % CULTIVARS.length + CULTIVARS.length) % CULTIVARS.length];
    }
    if (typeof cultivar === 'string' && CULTIVARS.includes(cultivar)) return cultivar;
    return 'broadleaf';
}

/**
 * Closed outward-wound solid cultivar leaf geometry (96–144 tris per leaf).
 * Preserves app.js's centered XY convention: base (0, -length/2, 0), tip +Y, upper face +Z.
 * Splits top/bottom normals across thin margins so blades never shade like thick tubes.
 */
export function createCultivarLeafGeometry(cultivar = 'broadleaf', width = 0.16, length = 0.24, seed = 1) {
    if (!Number.isFinite(width) || !Number.isFinite(length) || width <= 0 || length <= 0) {
        throw new RangeError('Cultivar leaf width and length must be positive finite numbers.');
    }
    if (!Number.isFinite(seed)) {
        throw new RangeError('Cultivar leaf seed must be finite.');
    }

    const kind = resolveCultivarName(cultivar);
    const rand = randomSource(seed * 977 + CULTIVARS.indexOf(kind) * 313);

    // Geometry shape parameters per cultivar (triangle count = 16 * rings in [96, 144])
    const spec = {
        broadleaf: { rings: 8, widthMul: 1.06, lengthMul: 1.00, bend: 0.085, cup: 0.14, lobe: 0.06, ruffle: 0.015 },
        lance:     { rings: 8, widthMul: 0.56, lengthMul: 1.18, bend: 0.105, cup: 0.10, lobe: 0.00, ruffle: 0.008 },
        variegated:{ rings: 8, widthMul: 0.96, lengthMul: 1.02, bend: 0.075, cup: 0.13, lobe: 0.03, ruffle: 0.012 },
        bushy:     { rings: 7, widthMul: 0.94, lengthMul: 0.84, bend: 0.065, cup: 0.17, lobe: 0.18, ruffle: 0.022 },
    }[kind];

    const w = width * spec.widthMul;
    const l = length * spec.lengthMul;
    const rings = spec.rings; // 7 -> 112 tris, 8 -> 128 tris (strictly in 96..144)
    const bend = spec.bend + rand() * 0.035;
    const twist = (rand() - 0.5) * 0.26;
    const asymmetry = (rand() - 0.5) * 0.10;
    const perimeter = [-1, -0.5, 0, 0.5, 1, 0.5, 0, -0.5];
    const sides = perimeter.length;
    const thickness = Math.max(0.00055, Math.min(w * 0.006, 0.0014));

    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];

    const centerAt = (t) => ({
        x: w * asymmetry * Math.sin(Math.PI * t) * t,
        y: (t - 0.5) * l,
        z: l * (bend * Math.sin(Math.PI * t) - 0.075 * t * t),
    });

    const leafVertexColor = (across, t, upper) => {
        const edgeDist = Math.abs(across);
        const shade = (0.88 + 0.10 * Math.sin(Math.PI * t) - 0.05 * edgeDist) * (upper ? 1.0 : 0.86);
        if (kind === 'variegated') {
            // Subtle natural cream/pale-sage midrib + lateral chevron vein variegation & pale margin hint
            const midrib = Math.exp(-Math.pow(edgeDist / 0.18, 2));
            const chevron = Math.pow(0.5 + 0.5 * Math.sin((t * 7.5 - edgeDist * 2.8) * Math.PI), 3.0)
                * smoothstep(0.08, 0.35, t) * (1.0 - smoothstep(0.78, 0.98, t));
            const margin = smoothstep(0.74, 1.0, edgeDist) * 0.42;
            const cream = clamp(midrib * 0.55 + chevron * 0.42 + margin, 0, 0.82);
            const r = clamp((0.76 + 0.23 * cream) * shade, 0, 1);
            const g = clamp((0.88 + 0.11 * cream) * shade, 0, 1);
            const b = clamp((0.70 + 0.18 * cream) * shade, 0, 1);
            return [r, g, b];
        }
        if (kind === 'lance') {
            return [clamp(shade * 0.90, 0, 1), clamp(shade * 0.98, 0, 1), clamp(shade * 0.86, 0, 1)];
        }
        if (kind === 'bushy') {
            const tipBright = 1.0 + 0.08 * t;
            return [clamp(shade * 0.96 * tipBright, 0, 1), clamp(shade * tipBright, 0, 1), clamp(shade * 0.84 * tipBright, 0, 1)];
        }
        // Broadleaf
        return [clamp(shade * 0.95, 0, 1), clamp(shade, 0, 1), clamp(shade * 0.90, 0, 1)];
    };

    // Base point (0)
    const p0 = centerAt(0);
    const c0 = leafVertexColor(0, 0, true);
    positions.push(p0.x, p0.y, p0.z);
    colors.push(c0[0], c0[1], c0[2]);
    uvs.push(0.5, 0);

    for (let row = 1; row <= rings; row++) {
        const t = row / (rings + 1);
        let profile;
        if (kind === 'lance') {
            profile = Math.pow(Math.sin(Math.PI * t), 0.95) * (1.04 - 0.16 * t);
        } else if (kind === 'broadleaf') {
            // Fuller basal cordate shoulder tapering cleanly to acuminate apex
            profile = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.82)), 0.72) * (1.12 - 0.28 * t);
        } else if (kind === 'bushy') {
            profile = Math.pow(Math.sin(Math.PI * t), 0.66) * (1.0 + spec.lobe * Math.sin(t * Math.PI * 3.0) * Math.sin(t * Math.PI));
        } else {
            // Variegated: elliptic tropical blade
            profile = Math.pow(Math.sin(Math.PI * t), 0.78) * (1.06 - 0.18 * t);
        }
        if (spec.lobe > 0 && kind !== 'bushy') {
            profile *= 1.0 + spec.lobe * Math.sin(t * Math.PI * 5.0) * Math.sin(t * Math.PI);
        }

        const c = centerAt(t);
        for (let j = 0; j < sides; j++) {
            const across = perimeter[j];
            const upper = j <= sides / 2;
            const halfW = w * 0.5 * profile;
            const px = c.x + across * halfW * (1.0 + asymmetry * across);
            const cup = -halfW * spec.cup * across * across;
            const ridge = thickness * (1.0 - Math.abs(across) * 0.85);
            const ruffle = Math.abs(across) * w * spec.ruffle * Math.sin(t * 17.0 + seed);
            const pz = c.z + cup + across * halfW * twist * t + ruffle + (upper ? ridge : -ridge);
            positions.push(px, c.y, pz);
            const col = leafVertexColor(across, t, upper);
            colors.push(col[0], col[1], col[2]);
            uvs.push((across + 1) * 0.5, t);
        }
    }

    // Tip point
    const tip = positions.length / 3;
    const p1 = centerAt(1);
    const c1 = leafVertexColor(0, 1, true);
    positions.push(p1.x, p1.y, p1.z);
    colors.push(c1[0], c1[1], c1[2]);
    uvs.push(0.5, 1);

    // Closed outward winding around lens perimeter
    for (let j = 0; j < sides; j++) {
        const next = (j + 1) % sides;
        indices.push(0, 1 + next, 1 + j);
        for (let row = 0; row < rings - 1; row++) {
            const a = 1 + row * sides + j;
            const b = 1 + row * sides + next;
            if (j < sides / 2) indices.push(a, b, b + sides, a, b + sides, a + sides);
            else indices.push(a, b, a + sides, b, b + sides, a + sides);
        }
        const last = 1 + (rings - 1) * sides;
        indices.push(tip, last + j, last + next);
    }

    // Smooth upper and lower surfaces independently so thin leaf margins look crisp.
    const surfaceNormals = new Map();
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    const vc = new THREE.Vector3();
    const faceCount = indices.length / 3;
    for (let face = 0; face < faceCount; face++) {
        const surface = Math.floor(face / (2 * rings)) < sides / 2 ? 0 : 1;
        const i0 = indices[face * 3];
        const i1 = indices[face * 3 + 1];
        const i2 = indices[face * 3 + 2];
        va.fromArray(positions, i0 * 3);
        vb.fromArray(positions, i1 * 3).sub(va);
        vc.fromArray(positions, i2 * 3).sub(va);
        vb.cross(vc);
        for (const id of [i0, i1, i2]) {
            const key = id * 2 + surface;
            let acc = surfaceNormals.get(key);
            if (!acc) { acc = new THREE.Vector3(); surfaceNormals.set(key, acc); }
            acc.add(vb);
        }
    }

    const splitPos = [];
    const splitNorm = [];
    const splitCol = [];
    const splitUv = [];
    const splitIdx = [];
    const vertexMap = new Map();

    for (let face = 0; face < faceCount; face++) {
        const surface = Math.floor(face / (2 * rings)) < sides / 2 ? 0 : 1;
        for (let k = 0; k < 3; k++) {
            const id = indices[face * 3 + k];
            const key = id * 2 + surface;
            if (!vertexMap.has(key)) {
                vertexMap.set(key, splitPos.length / 3);
                splitPos.push(positions[id * 3], positions[id * 3 + 1], positions[id * 3 + 2]);
                splitCol.push(colors[id * 3], colors[id * 3 + 1], colors[id * 3 + 2]);
                splitUv.push(uvs[id * 2], uvs[id * 2 + 1]);
                const n = surfaceNormals.get(key).clone().normalize();
                splitNorm.push(n.x, n.y, n.z);
            }
            splitIdx.push(vertexMap.get(key));
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(splitPos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(splitNorm, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(splitCol, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(splitUv, 2));
    geometry.setIndex(splitIdx);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = `Closed cultivar leaf (${kind})`;
    geometry.userData.botanical = {
        cultivar: kind,
        width: w,
        length: l,
        seed,
        base: [0, -l * 0.5, 0],
        triangles: splitIdx.length / 3,
    };
    geometry.userData.parts = [{
        name: `${kind} leaf blade`,
        vertexStart: 0,
        vertexCount: splitPos.length / 3,
        indexStart: 0,
        indexCount: splitIdx.length,
    }];
    return geometry;
}

/**
 * Helper to merge multiple closed BufferGeometries while preserving exact per-part
 * ranges for strict manifold verification.
 */
function mergeClosedGeometries(name, batchKey, entries) {
    const positions = [];
    const normals = [];
    const colors = [];
    const uvs = [];
    const indices = [];
    const parts = [];
    const v = new THREE.Vector3();
    const nMat = new THREE.Matrix3();

    for (const entry of entries) {
        const g = entry.geometry;
        const m = entry.matrix;
        const vStart = positions.length / 3;
        const iStart = indices.length;
        const pAttr = g.attributes.position;
        const nAttr = g.attributes.normal;
        const cAttr = g.attributes.color;
        const uAttr = g.attributes.uv;
        if (m) nMat.getNormalMatrix(m);

        for (let i = 0; i < pAttr.count; i++) {
            v.fromBufferAttribute(pAttr, i);
            if (m) v.applyMatrix4(m);
            positions.push(v.x, v.y, v.z);

            v.fromBufferAttribute(nAttr, i);
            if (m) v.applyMatrix3(nMat).normalize();
            normals.push(v.x, v.y, v.z);

            const cr = cAttr ? cAttr.getX(i) : 1;
            const cg = cAttr ? cAttr.getY(i) : 1;
            const cb = cAttr ? cAttr.getZ(i) : 1;
            const tint = entry.tint || [1, 1, 1];
            colors.push(clamp(cr * tint[0], 0, 1), clamp(cg * tint[1], 0, 1), clamp(cb * tint[2], 0, 1));
            uvs.push(uAttr ? clamp(uAttr.getX(i), 0, 1) : 0.5, uAttr ? clamp(uAttr.getY(i), 0, 1) : 0.5);
        }
        const idxArr = g.index.array;
        for (let i = 0; i < idxArr.length; i++) indices.push(vStart + idxArr[i]);
        parts.push({
            name: entry.name,
            vertexStart: vStart,
            vertexCount: pAttr.count,
            indexStart: iStart,
            indexCount: idxArr.length,
        });
        if (entry.disposeAfter) g.dispose();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = name;
    geometry.userData.batchKey = batchKey;
    geometry.userData.parts = parts;
    return geometry;
}

/**
 * Paired embryonic seedling cotyledons + tiny unfurling central shoot tip rising
 * from damp soil. All sub-parts are closed outward-wound 2-manifold solids.
 */
export function createSeedlingCotyledonGeometry(seed = 1) {
    const entries = [];

    // 1. Short hypocotyl collar rising from soil
    const hypocotyl = buildClosedLatheGeometry({
        name: 'seedling hypocotyl',
        batchKey: 'tmp-hypocotyl',
        radialSegments: 8,
        profile: [
            { r: 0, y: -0.006, v: 0 },
            { r: 0.0042, y: -0.005, v: 0.08 },
            { r: 0.0032, y: 0.020, v: 0.92 },
            { r: 0, y: 0.023, v: 1.0 },
        ],
        colorFn: (y) => {
            const t = clamp((y + 0.006) / 0.029, 0, 1);
            return [0.80 + 0.12 * t, 0.88 + 0.10 * t, 0.68 + 0.10 * t];
        },
    });
    entries.push({ name: 'seedling hypocotyl', geometry: hypocotyl, matrix: null, disposeAfter: true });

    // 2. Two opposite plump oval cotyledon blades
    const makeOvalCotyledon = (side) => {
        const g = buildClosedLatheGeometry({
            name: `cotyledon lobe ${side > 0 ? 'R' : 'L'}`,
            batchKey: 'tmp-cot',
            radialSegments: 8,
            profile: [
                { r: 0, y: 0.0, v: 0.0 },
                { r: 0.005, y: 0.005, v: 0.16 },
                { r: 0.014, y: 0.018, v: 0.55 },
                { r: 0.011, y: 0.031, v: 0.86 },
                { r: 0, y: 0.036, v: 1.0 },
            ],
            colorFn: (_y, _r, _a, v) => [0.86 + 0.10 * v, 0.96 + 0.04 * v, 0.72 + 0.08 * v],
        });
        // Flatten gently along Z into a plump embryonic leaf (thickness ~4 mm)
        const m = new THREE.Matrix4()
            .makeTranslation(side * 0.002, 0.019, 0)
            .multiply(new THREE.Matrix4().makeRotationZ(-side * 1.18))
            .multiply(new THREE.Matrix4().makeRotationY(side * 0.14 + (seed % 3) * 0.04))
            .multiply(new THREE.Matrix4().makeScale(1.0, 1.0, 0.34));
        return { name: `seedling cotyledon ${side > 0 ? 'R' : 'L'}`, geometry: g, matrix: m, disposeAfter: true };
    };
    entries.push(makeOvalCotyledon(-1), makeOvalCotyledon(1));

    // 3. Tiny unfurling central plumule / apical shoot tip
    const shoot = buildClosedLatheGeometry({
        name: 'unfurling central shoot',
        batchKey: 'tmp-shoot',
        radialSegments: 6,
        profile: [
            { r: 0, y: 0.018, v: 0.0 },
            { r: 0.0046, y: 0.026, v: 0.40 },
            { r: 0.0032, y: 0.040, v: 0.82 },
            { r: 0, y: 0.048, v: 1.0 },
        ],
        colorFn: (_y, _r, _a, v) => [0.92 + 0.07 * v, 0.99, 0.74 + 0.10 * v],
    });
    const shootMat = new THREE.Matrix4().makeRotationZ(0.08);
    entries.push({ name: 'unfurling central shoot', geometry: shoot, matrix: shootMat, disposeAfter: true });

    return mergeClosedGeometries('Seedling paired cotyledons and shoot tip', `seedling-cotyledons-${seed}`, entries);
}

/**
 * Mature pre-bloom apical flower bud cupped by 5 green calyx sepals + swollen receptacle.
 * All components are closed outward-wound 2-manifold solids (~190 tris total).
 */
export function createFlowerBudGeometry(seed = 1) {
    const entries = [];

    // 1. Swollen green receptacle overlapping stem apex
    const receptacle = buildClosedLatheGeometry({
        name: 'bud receptacle',
        batchKey: 'tmp-recep',
        radialSegments: 8,
        profile: [
            { r: 0, y: -0.008, v: 0.0 },
            { r: 0.0052, y: -0.005, v: 0.15 },
            { r: 0.0125, y: 0.008, v: 0.72 },
            { r: 0.0105, y: 0.014, v: 0.94 },
            { r: 0, y: 0.015, v: 1.0 },
        ],
        colorFn: (_y, _r, _a, v) => [0.68 + 0.08 * v, 0.82 + 0.06 * v, 0.52 + 0.06 * v],
    });
    entries.push({ name: 'bud receptacle', geometry: receptacle, matrix: null, disposeAfter: true });

    // 2. Plump teardrop apical bud dome with subtle spiraled petal ribs
    const budDome = buildClosedLatheGeometry({
        name: 'apical flower bud dome',
        batchKey: 'tmp-bud-dome',
        radialSegments: 10,
        profile: [
            { r: 0, y: 0.006, v: 0.0 },
            { r: 0.0125, y: 0.014, v: 0.22 },
            { r: 0.0168, y: 0.027, v: 0.54 },
            { r: 0.0110, y: 0.042, v: 0.82 },
            { r: 0.0038, y: 0.052, v: 0.95 },
            { r: 0, y: 0.056, v: 1.0 },
        ],
        bumpFn: (y, r, angle, v) => r * 0.065 * Math.sin(angle * 5.0 + v * 3.8 + seed),
        colorFn: (_y, _r, _a, v) => [
            0.78 + 0.20 * smoothstep(0.25, 0.95, v),
            0.88 + 0.08 * smoothstep(0.25, 0.95, v),
            0.60 + 0.24 * smoothstep(0.35, 0.95, v),
        ],
    });
    entries.push({ name: 'apical flower bud dome', geometry: budDome, matrix: null, disposeAfter: true });

    // 3. Five slender green calyx sepals cupping the lower two-thirds of the bud
    for (let s = 0; s < 5; s++) {
        const ang = (s / 5) * TAU + seed * 0.37;
        const sepal = buildClosedLatheGeometry({
            name: `calyx sepal #${s + 1}`,
            batchKey: 'tmp-sepal',
            radialSegments: 6,
            profile: [
                { r: 0, y: 0.0, v: 0.0 },
                { r: 0.0062, y: 0.009, v: 0.25 },
                { r: 0.0046, y: 0.025, v: 0.65 },
                { r: 0.0018, y: 0.038, v: 0.92 },
                { r: 0, y: 0.042, v: 1.0 },
            ],
            colorFn: (_y, _r, _a, v) => [0.64 + 0.10 * v, 0.80 + 0.08 * v, 0.48 + 0.08 * v],
        });
        const m = new THREE.Matrix4()
            .makeRotationY(ang)
            .multiply(new THREE.Matrix4().makeTranslation(0.0135, 0.005, 0))
            .multiply(new THREE.Matrix4().makeRotationZ(-0.24))
            .multiply(new THREE.Matrix4().makeScale(0.32, 1.0, 0.95));
        entries.push({ name: `calyx sepal #${s + 1}`, geometry: sepal, matrix: m, disposeAfter: true });
    }

    return mergeClosedGeometries('Mature apical flower bud with calyx sepals', `apical-flower-bud-${seed}`, entries);
}

// --- GPU Batch Shader Controller ---

function classifyBatchMaterial(sourceMat) {
    const explicit = sourceMat?.userData?.plantRole;
    if (explicit === 'soil' || explicit === 'pot' || explicit === 'foliage' || explicit === 'stem') {
        return explicit;
    }
    const name = (sourceMat?.name || '').toLowerCase();
    const asset = (sourceMat?.userData?.scannedMaterial?.asset || '').toLowerCase();
    if (asset === 'brown_mud_02' || name.includes('soil') || name.includes('mud') || name.includes('humus')) {
        return 'soil';
    }
    if (asset === 'planter_pot_clay' || name.includes('pot') || name.includes('clay') || name.includes('terracotta') || name.includes('saucer')) {
        return 'pot';
    }
    if (name.includes('stem') || name.includes('calyx') || name.includes('pedicel') || name.includes('support')) {
        return 'stem';
    }
    if (name.includes('leaf') || name.includes('cuticle') || name.includes('petal') || name.includes('foliage')
        || name.includes('floret') || name.includes('bud') || name.includes('flower')) {
        return 'foliage';
    }
    // Heuristic fallback for anonymous MeshPhysicalMaterial stems vs MeshStandardMaterial foliage
    if (sourceMat?.isMeshPhysicalMaterial && (sourceMat.sheen ?? 0) > 0) return 'stem';
    if (sourceMat?.vertexColors) return 'foliage';
    return 'none';
}

const SWAY_VERTEX_COMMON = /* glsl */ `
uniform float uTime;
uniform float uSwayStrength;
uniform float uDraftAmp;
uniform float uAnchorY;
uniform float uTopY;
`;

function injectAirDraftSwayVertex(vertexShader, includeLeafFlutter) {
    let out = vertexShader.replace('#include <common>', `#include <common>\n${SWAY_VERTEX_COMMON}`);
    const flutterBlock = includeLeafFlutter
        ? /* glsl */ `
            #ifdef USE_UV
                float tipMask = uv.y * uv.y;
            #else
                float tipMask = clamp(transformed.y * 4.0 + 0.5, 0.0, 1.0);
            #endif
            float leafPhase = instSeed.x * 7.1 + instSeed.y * 11.3 + instSeed.z * 5.7;
            float flutter = sin(uTime * 2.35 + leafPhase) * 0.0024 * tipMask * swayH * uSwayStrength;
            swayWorld.x += flutter;
            swayWorld.z += cos(uTime * 1.95 + leafPhase) * 0.0018 * tipMask * swayH * uSwayStrength;
        `
        : '';

    out = out.replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_BATCHING
            mvPosition = batchingMatrix * mvPosition;
        #endif
        vec3 instSeed = vec3( 0.0 );
        #ifdef USE_INSTANCING
            instSeed = instanceMatrix[3].xyz;
            mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 swayWorld = modelMatrix * mvPosition;
        float swayH = smoothstep( uAnchorY, uTopY, swayWorld.y );
        if ( uSwayStrength > 0.0001 && swayH > 0.0001 ) {
            // Smooth world-field indoor convection draft keeps stems, petioles, and leaves welded at every joint.
            float draftPhase = swayWorld.x * 1.15 + swayWorld.z * 0.93 + instSeed.x * 0.08 + instSeed.z * 0.08;
            float healthFlex = 1.0;
            #if defined( USE_INSTANCING_COLOR )
                healthFlex = mix( 0.45, 1.0, clamp( instanceColor.g * 1.6, 0.0, 1.0 ) );
            #endif
            float amp = uDraftAmp * uSwayStrength * healthFlex * swayH * swayH;
            swayWorld.x += ( sin( uTime * 1.15 + draftPhase ) + 0.35 * sin( uTime * 2.1 - draftPhase * 0.7 ) ) * amp;
            swayWorld.z += ( cos( uTime * 0.92 + draftPhase * 1.1 ) + 0.30 * cos( uTime * 1.7 + draftPhase ) ) * amp * 0.85;
            ${flutterBlock}
        }
        mvPosition = viewMatrix * swayWorld;
        gl_Position = projectionMatrix * mvPosition;
        `
    );
    return out;
}

const FOLIAGE_FRAGMENT_COMMON = /* glsl */ `
uniform vec3 uSunDir;
uniform float uDayness;
uniform float uLampLevel;
uniform float uWetness;
`;

function injectFoliageOpticalFragment(fragmentShader) {
    let out = fragmentShader.replace('#include <common>', `#include <common>\n${FOLIAGE_FRAGMENT_COMMON}`);

    // Subtle cuticle dewdrop sheen reduces roughness gently when humid/recently watered.
    out = out.replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        if ( uWetness > 0.001 ) {
            roughnessFactor = clamp( roughnessFactor * mix( 1.0, 0.76, clamp( uWetness, 0.0, 1.0 ) ), 0.28, 0.98 );
        }
        `
    );

    // Restrained backlit organic translucency + grazing cuticle dew catchlight (non-emissive).
    out = out.replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        vec3 plantV = normalize( vViewPosition );
        vec3 sunView = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );
        float backView = pow( clamp( dot( plantV, -sunView ), 0.0, 1.0 ), 3.0 );
        float backWrap = clamp( dot( -normal, sunView ) * 0.5 + 0.5, 0.0, 1.0 );
        float sunTrans = backView * ( 0.35 + 0.65 * backWrap ) * clamp( uDayness, 0.0, 1.0 ) * 0.13;

        vec3 lampUpView = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
        float lampTrans = clamp( dot( -normal, lampUpView ) * 0.5 + 0.5, 0.0, 1.0 ) * clamp( uLampLevel, 0.0, 1.0 ) * 0.055;

        vec3 chloroTint = diffuseColor.rgb * vec3( 1.15, 1.22, 0.58 );
        reflectedLight.directDiffuse += chloroTint * ( sunTrans + lampTrans );

        if ( uWetness > 0.001 ) {
            float rimFresnel = pow( 1.0 - clamp( abs( dot( normal, plantV ) ), 0.0, 1.0 ), 4.0 );
            float dewLight = clamp( uDayness * 0.75 + uLampLevel * 0.45, 0.0, 1.0 );
            reflectedLight.directSpecular += vec3( 0.94, 0.98, 0.95 ) * rimFresnel * uWetness * dewLight * 0.065;
        }
        `
    );
    return out;
}

const SOIL_FRAGMENT_COMMON = /* glsl */ `
uniform float uWetness;
`;

function injectSoilMoistureFragment(fragmentShader) {
    let out = fragmentShader.replace('#include <common>', `#include <common>\n${SOIL_FRAGMENT_COMMON}`);
    out = out.replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
            float soilLum = dot( vColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
            float soilDry = smoothstep( 0.024, 0.175, soilLum );
            float moistureRough = mix( 0.38, 0.96, soilDry );
            float humidBoost = clamp( uWetness * ( 1.0 - soilDry * 0.65 ), 0.0, 0.35 );
            roughnessFactor = clamp( mix( moistureRough, 0.34, humidBoost ), 0.34, 0.98 );
        #endif
        `
    );
    return out;
}

/**
 * Creates a GPU shader controller for PlantBatches cloned materials.
 * Never mutates sourceMat; sets stable customProgramCacheKey per role so Three.js
 * shares compiled WebGL programs across all spatial chunks.
 */
export function createPlantShaderController({ prefersReducedMotion = false } = {}) {
    let reducedMotion = Boolean(prefersReducedMotion);
    const uniforms = {
        uTime: { value: 0 },
        uSwayStrength: { value: reducedMotion ? 0 : 1 },
        uDraftAmp: { value: reducedMotion ? 0 : 0.0085 },
        uSunDir: { value: new THREE.Vector3(0.35, 0.78, -0.52).normalize() },
        uDayness: { value: 1.0 },
        uLampLevel: { value: 0.0 },
        uWetness: { value: 0.16 },
        uAnchorY: { value: 1.22 },
        uTopY: { value: 1.85 },
    };

    function patchBatchMaterial(batchMat, sourceMat) {
        if (!batchMat || batchMat === sourceMat) return batchMat;
        const role = classifyBatchMaterial(sourceMat || batchMat);
        if (role === 'none' || role === 'pot') {
            batchMat.userData.plantShaderRole = role;
            return batchMat;
        }

        const matType = batchMat.isMeshPhysicalMaterial ? 'phys' : 'std';
        const cacheKey = `plant-batch-${role}-${matType}-v1`;
        batchMat.userData.plantShaderRole = role;
        batchMat.customProgramCacheKey = () => cacheKey;

        batchMat.onBeforeCompile = (shader) => {
            if (role === 'soil') {
                shader.uniforms.uWetness = uniforms.uWetness;
                shader.fragmentShader = injectSoilMoistureFragment(shader.fragmentShader);
            } else if (role === 'foliage') {
                shader.uniforms.uTime = uniforms.uTime;
                shader.uniforms.uSwayStrength = uniforms.uSwayStrength;
                shader.uniforms.uDraftAmp = uniforms.uDraftAmp;
                shader.uniforms.uAnchorY = uniforms.uAnchorY;
                shader.uniforms.uTopY = uniforms.uTopY;
                shader.uniforms.uSunDir = uniforms.uSunDir;
                shader.uniforms.uDayness = uniforms.uDayness;
                shader.uniforms.uLampLevel = uniforms.uLampLevel;
                shader.uniforms.uWetness = uniforms.uWetness;
                shader.vertexShader = injectAirDraftSwayVertex(shader.vertexShader, true);
                shader.fragmentShader = injectFoliageOpticalFragment(shader.fragmentShader);
            } else if (role === 'stem') {
                shader.uniforms.uTime = uniforms.uTime;
                shader.uniforms.uSwayStrength = uniforms.uSwayStrength;
                shader.uniforms.uDraftAmp = uniforms.uDraftAmp;
                shader.uniforms.uAnchorY = uniforms.uAnchorY;
                shader.uniforms.uTopY = uniforms.uTopY;
                shader.vertexShader = injectAirDraftSwayVertex(shader.vertexShader, false);
            }
            batchMat.userData.compiledShader = shader;
        };
        batchMat.needsUpdate = true;
        return batchMat;
    }

    function update(state = {}) {
        if (typeof state.prefersReducedMotion === 'boolean') {
            reducedMotion = state.prefersReducedMotion;
        }
        if (Number.isFinite(state.time)) {
            uniforms.uTime.value = state.time;
        } else if (Number.isFinite(state.dt)) {
            uniforms.uTime.value += state.dt;
        }
        if (Number.isFinite(state.dayness)) {
            uniforms.uDayness.value = clamp(state.dayness, 0, 1);
        }
        if (Number.isFinite(state.lampLevel)) {
            uniforms.uLampLevel.value = clamp(state.lampLevel, 0, 1);
        }
        if (state.sunDir && Number.isFinite(state.sunDir.x)) {
            uniforms.uSunDir.value.copy(state.sunDir).normalize();
        }
        const rain = Number.isFinite(state.rainIntensity) ? clamp(state.rainIntensity, 0, 1) : 0;
        if (Number.isFinite(state.wetness)) {
            uniforms.uWetness.value = clamp(state.wetness, 0, 1);
        } else if (Number.isFinite(state.rainIntensity)) {
            uniforms.uWetness.value = clamp(0.16 + rain * 0.58, 0, 1);
        }

        if (reducedMotion) {
            uniforms.uSwayStrength.value = 0;
            uniforms.uDraftAmp.value = 0;
        } else {
            uniforms.uSwayStrength.value = 0.85 + rain * 0.35;
            uniforms.uDraftAmp.value = 0.0085;
        }
    }

    return {
        uniforms,
        patchBatchMaterial,
        update,
    };
}

// --- Growth-Stage Growing Plant Builder & Visual Updater ---

const CULTIVAR_CONFIG = Object.freeze({
    broadleaf: { stemHeight: 0.34, nodes: 5, perNode: 2, leafW: 0.162, leafL: 0.24, pitchBase: -1.04, pitchStep: 0.08, scaleBase: 0.74, scaleStep: 0.055 },
    lance:     { stemHeight: 0.38, nodes: 6, perNode: 2, leafW: 0.145, leafL: 0.25, pitchBase: -0.82, pitchStep: 0.06, scaleBase: 0.76, scaleStep: 0.048 },
    variegated:{ stemHeight: 0.31, nodes: 5, perNode: 2, leafW: 0.168, leafL: 0.24, pitchBase: -1.06, pitchStep: 0.075, scaleBase: 0.75, scaleStep: 0.052 },
    bushy:     { stemHeight: 0.28, nodes: 7, perNode: 2, leafW: 0.148, leafL: 0.22, pitchBase: -0.98, pitchStep: 0.055, scaleBase: 0.66, scaleStep: 0.038 },
});

/**
 * Deterministic cultivar selection for a greenhouse bench slot.
 */
export function cultivarForSlot(positionIndex = 0) {
    const idx = Math.floor(slotRandom(positionIndex, 301) * CULTIVARS.length) % CULTIVARS.length;
    return CULTIVARS[idx];
}

/**
 * Builds rich multi-stage botanical details onto a growing task plantGroup:
 *  - Deterministic cultivar selection (broadleaf, lance, variegated, bushy)
 *  - Paired embryonic seedling cotyledons + unfurling central shoot tip (age < 0.35 d)
 *  - Multi-tier cultivar foliage in phyllotaxis spiral with petioles & fresh lighter young upper shoots
 *  - Mature pre-bloom apical flower bud cupped by green calyx sepals (age > 0.85 d && health > 50)
 *  - Two shed fallen leaves resting on the soil surface
 *
 * Shares all geometries cleanly across slots so PlantBatches instances everything
 * into minimal draw calls.
 */
export function buildGrowingPlantDetails({
    plantGroup = null,
    positionIndex = 0,
    soilY = 0.2,
    stemMaterial = null,
    leafMaterial = null,
    budMaterial = null,
    cultivar = null,
    sharedGeometry = null,
} = {}) {
    const group = plantGroup || new THREE.Group();
    const kind = cultivar ? resolveCultivarName(cultivar) : cultivarForSlot(positionIndex);
    const cfg = CULTIVAR_CONFIG[kind];

    const stemMat = stemMaterial || new THREE.MeshStandardMaterial({
        name: 'Growing plant stem',
        color: 0x55833f,
        roughness: 0.72,
        metalness: 0,
    });
    const baseLeafMat = leafMaterial || new THREE.MeshStandardMaterial({
        name: 'Growing plant leaf',
        color: 0x819456,
        vertexColors: true,
        roughness: 0.62,
        metalness: 0,
    });

    // Separate stock color clones for lighter young upper shoots and pre-bloom bud:
    // PlantBatches merges same-key materials automatically via instanceColor (0 extra batches!).
    const shootLeafMat = baseLeafMat.clone();
    shootLeafMat.userData = { ...baseLeafMat.userData, shared: false };
    const effectiveBudMat = budMaterial || baseLeafMat.clone();
    effectiveBudMat.userData = { ...effectiveBudMat.userData, shared: false };

    const stemGeom = cachedGeometry(`growing-stem-${kind}`, () => {
        const g = new THREE.CylinderGeometry(0.0042, 0.0084, cfg.stemHeight, 8).translate(0, cfg.stemHeight * 0.5, 0);
        g.userData.batchKey = `growing-stem-${kind}`;
        return g;
    }, sharedGeometry);

    const petioleGeom = cachedGeometry('plant-detail-petiole', () => {
        const g = new THREE.CylinderGeometry(0.0012, 0.0020, 0.034, 6).translate(0, 0.017, 0);
        g.userData.batchKey = 'plant-detail-petiole';
        return g;
    }, sharedGeometry);

    const leafGeom = cachedGeometry(`cultivar-leaf-${kind}`, () =>
        createCultivarLeafGeometry(kind, cfg.leafW, cfg.leafL, 17 + CULTIVARS.indexOf(kind) * 29),
        sharedGeometry
    );

    const cotyledonGeom = cachedGeometry('seedling-cotyledons', () =>
        createSeedlingCotyledonGeometry(1),
        sharedGeometry
    );

    const budGeom = cachedGeometry('apical-flower-bud', () =>
        createFlowerBudGeometry(1),
        sharedGeometry
    );

    // 1. Main stem
    const stem = new THREE.Mesh(stemGeom, stemMat);
    stem.position.y = soilY;
    stem.castShadow = true;
    stem.receiveShadow = true;
    stem.name = 'stem';
    stem.userData.healthyLean = (slotRandom(positionIndex, 71) - 0.5) * 0.11;
    stem.rotation.z = (slotRandom(positionIndex, 72) - 0.5) * 0.10;
    group.add(stem);

    // 2. Seedling cotyledons at soil collar (prominent at age < 0.35 d)
    const cotyledons = new THREE.Mesh(cotyledonGeom, shootLeafMat);
    cotyledons.name = 'seedlingCotyledons';
    cotyledons.position.y = soilY + 0.002;
    cotyledons.rotation.y = slotRandom(positionIndex, 311) * TAU;
    cotyledons.castShadow = true;
    cotyledons.receiveShadow = true;
    group.add(cotyledons);

    // 3. Multi-tier cultivar foliage in natural phyllotaxis spiral
    const plantTurn = slotRandom(positionIndex, 82) * TAU;
    const totalLeaves = cfg.nodes * cfg.perNode;
    const leafHalfLen = leafGeom.userData.botanical.length * 0.5;
    let leafCounter = 0;

    for (let node = 0; node < cfg.nodes; node++) {
        const tierFrac = node / Math.max(1, cfg.nodes - 1);
        const isUpperShoot = node >= cfg.nodes - 2;
        for (let side = 0; side < cfg.perNode; side++) {
            const idx = leafCounter++;
            const spiral = kind === 'lance' || kind === 'bushy'
                ? idx * GOLDEN_ANGLE
                : node * 1.48 + side * Math.PI;
            const ry = plantTurn + spiral + (slotRandom(positionIndex, 90 + idx) - 0.5) * 0.28;
            const rz = cfg.pitchBase + node * cfg.pitchStep + (slotRandom(positionIndex, 110 + idx) - 0.5) * 0.14;
            const scale = (cfg.scaleBase - node * cfg.scaleStep) * (0.88 + slotRandom(positionIndex, 140 + idx) * 0.22);
            const attachY = 0.048 + tierFrac * (cfg.stemHeight - 0.095) + (slotRandom(positionIndex, 170 + idx) - 0.5) * 0.012;
            const emergeAge = clamp(0.06 + tierFrac * 0.62, 0.06, 0.72);

            const branch = new THREE.Group();
            branch.position.y = attachY;
            branch.rotation.set(0.16, ry, rz);
            branch.scale.setScalar(scale);
            branch.userData.wilt = {
                baseRz: rz,
                baseRx: 0.16,
                baseScale: scale,
                idx: node,
                tier: tierFrac,
                emergeAge,
                attachmentY: attachY,
                petiole: true,
                isUpperShoot,
            };

            const petiole = new THREE.Mesh(petioleGeom, stemMat);
            petiole.castShadow = true;
            petiole.receiveShadow = true;
            branch.add(petiole);

            const leaf = new THREE.Mesh(leafGeom, isUpperShoot ? shootLeafMat : baseLeafMat);
            leaf.position.y = 0.034 + leafHalfLen;
            leaf.rotation.y = (slotRandom(positionIndex, 200 + idx) - 0.5) * 0.34;
            leaf.name = idx === 0 ? 'leaf1' : `leaf${idx + 1}`;
            leaf.castShadow = true;
            leaf.receiveShadow = true;
            branch.add(leaf);

            stem.add(branch);
        }
    }

    // 4. Mature pre-bloom apical flower bud cupped by calyx sepals (age > 0.85 d && health > 50)
    const flowerBud = new THREE.Mesh(budGeom, effectiveBudMat);
    flowerBud.name = 'flowerBud';
    flowerBud.position.y = cfg.stemHeight - 0.006;
    flowerBud.rotation.y = slotRandom(positionIndex, 323) * TAU;
    flowerBud.castShadow = true;
    flowerBud.receiveShadow = true;
    flowerBud.visible = false;
    stem.add(flowerBud);

    // 5. Two shed dead leaves resting on the soil surface
    for (let i = 0; i < 2; i++) {
        const dead = new THREE.Mesh(leafGeom, baseLeafMat);
        const a = slotRandom(positionIndex, 330 + i) * TAU;
        dead.position.set(Math.cos(a) * 0.068, soilY + 0.036, Math.sin(a) * 0.068);
        dead.rotation.set(-Math.PI / 2 + 0.18, slotRandom(positionIndex, 340 + i) * TAU, 0, 'YXZ');
        dead.scale.setScalar(0.52 + slotRandom(positionIndex, 350 + i) * 0.14);
        dead.name = `fallenLeaf${i + 1}`;
        dead.visible = false;
        group.add(dead);
    }

    const details = {
        cultivar: kind,
        stemHeight: cfg.stemHeight,
        leafCount: totalLeaves,
        stem,
        cotyledons,
        flowerBud,
        leafMaterial: baseLeafMat,
        shootLeafMaterial: shootLeafMat,
        budMaterial: effectiveBudMat,
    };
    group.userData.plantDetails = details;
    return { plantGroup: group, ...details };
}

/**
 * Updates growth-stage silhouettes, wilt droop/curl, leaf shedding, young shoot tinting,
 * apical flower bud emergence/swelling, and per-plant soil moisture color.
 * Zero per-call heap allocations.
 */
export function applyPlantGrowthAndHealthVisuals(todo, {
    now = Date.now(),
    growthScale = null,
    waterBoost = null,
    soilMesh = null,
    potSoilMaterial = null,
} = {}) {
    if (!todo || !todo.mesh) return null;
    const root = todo.mesh;
    const details = root.userData.plantDetails;
    const stem = details?.stem || root.getObjectByName('stem');
    if (!stem) return null;

    const health = Number.isFinite(todo.health) ? clamp(todo.health, 0, 100) : 100;
    const r = health / 100;
    const wiltAmount = 1 - r;

    // Determine plant age in days (supports explicit createdAt or fallback via growthScale)
    let ageDays;
    if (Number.isFinite(todo.createdAt)) {
        ageDays = Math.max(0, (now - todo.createdAt) / 86400000);
    } else if (Number.isFinite(growthScale)) {
        ageDays = clamp((growthScale - 0.7) / 0.3, 0, 1) * 1.5;
    } else {
        ageDays = 1.0;
    }

    // Smooth monotonic growth scale: early seedlings start compact and reach full size by 1.5 d
    const computedGrowth = ageDays < 0.35
        ? 0.52 + (ageDays / 0.35) * 0.25
        : 0.77 + 0.23 * clamp((ageDays - 0.35) / 1.15, 0, 1);
    const growth = Number.isFinite(growthScale) ? growthScale : computedGrowth;

    // Two-stop health color lerp (zero allocation): healthy green -> mustard yellow -> dry brown
    if (r > 0.5) {
        _scratchColor.copy(FOLIAGE_HEALTHY).lerp(FOLIAGE_YELLOW, (1 - r) * 2);
    } else {
        _scratchColor.copy(FOLIAGE_YELLOW).lerp(FOLIAGE_BROWN, (0.5 - r) * 2);
    }

    if (stem.material?.color) stem.material.color.copy(_scratchColor);
    const baseLeafMat = details?.leafMaterial || stem.getObjectByName('leaf1')?.material;
    if (baseLeafMat?.color) baseLeafMat.color.copy(_scratchColor);

    // Young upper shoots stay subtly fresher/lighter green while healthy
    if (details?.shootLeafMaterial?.color) {
        _scratchShoot.copy(_scratchColor).lerp(YOUNG_SHOOT_TINT, 0.26 * r);
        details.shootLeafMaterial.color.copy(_scratchShoot);
    }

    // Stem droop and uniform scale (uniform scale keeps instanced normals exact)
    stem.rotation.x = (stem.userData.healthyLean || 0) + wiltAmount * (Math.PI / 2.2);
    stem.scale.setScalar(growth * (0.78 + r * 0.22));

    // Stage 1: Seedling cotyledons (age < 0.35 d prominent, tapering gracefully 0.35..0.75 d)
    const cotyledons = details?.cotyledons || root.getObjectByName('seedlingCotyledons');
    let cotyledonsVisible = false;
    if (cotyledons) {
        cotyledonsVisible = ageDays < 0.75 && r > 0.12;
        cotyledons.visible = cotyledonsVisible;
        if (cotyledonsVisible) {
            const emerge = smoothstep(0.0, 0.14, ageDays) * 0.45 + 0.55;
            const senesce = 1.0 - smoothstep(0.35, 0.75, ageDays) * 0.65;
            cotyledons.scale.setScalar(emerge * senesce * (0.82 + 0.18 * r));
            cotyledons.rotation.x = wiltAmount * 0.45;
        }
    }

    // Stage 2: Multi-tier cultivar foliage emergence, droop, curl & shedding
    const dropThresholds = [0, 0.06, 0.14, 0.22, 0.32, 0.42, 0.52];
    for (let i = 0; i < stem.children.length; i++) {
        const child = stem.children[i];
        const w = child.userData?.wilt;
        if (!w) continue;

        const leafGrow = w.emergeAge !== undefined
            ? smoothstep(w.emergeAge, w.emergeAge + 0.30, ageDays)
            : 1.0;
        const dropThresh = dropThresholds[Math.min(w.idx, dropThresholds.length - 1)];
        const alive = r > dropThresh || w.idx < 2;
        child.visible = alive && leafGrow > 0.04;

        if (child.visible) {
            const stagger = 1.0 + w.idx * 0.16;
            const droop = wiltAmount * 0.84 * stagger;
            child.rotation.z = w.baseRz + (w.baseRz > 0 ? droop : -droop);
            child.rotation.x = (w.baseRx ?? 0.16) + wiltAmount * 0.36;
            const youngTilt = (1.0 - leafGrow) * 0.45;
            child.rotation.z += youngTilt; // Young emerging shoots point more upright before unfurling
            child.scale.setScalar(w.baseScale * (0.35 + 0.65 * leafGrow) * (1.0 - 0.30 * wiltAmount));
            child.position.set(0, w.attachmentY, 0);
        }
    }

    // Stage 3: Mature pre-bloom apical flower bud (age > 0.85 d && health > 50)
    const flowerBud = details?.flowerBud || stem.getObjectByName('flowerBud');
    let budVisible = false;
    let budMaturity = 0;
    if (flowerBud) {
        budVisible = ageDays > 0.85 && health > 50;
        flowerBud.visible = budVisible;
        if (budVisible) {
            budMaturity = clamp((ageDays - 0.85) / 0.65, 0, 1);
            const readiness = clamp((health - 50) / 50, 0, 1);
            const budScale = 0.42 + (0.72 * budMaturity) * (0.45 + 0.55 * readiness);
            flowerBud.scale.setScalar(budScale);
            if (details?.budMaterial?.color) {
                _scratchBud.copy(_scratchColor).lerp(BUD_WARM_TINT, 0.34 * budMaturity * readiness);
                details.budMaterial.color.copy(_scratchBud);
            }
        }
    }

    // Fallen dead leaves on soil when shedding foliage
    const fallen1 = root.getObjectByName('fallenLeaf1');
    const fallen2 = root.getObjectByName('fallenLeaf2');
    if (fallen1) fallen1.visible = r < 0.45 && ageDays >= 0.30;
    if (fallen2) fallen2.visible = r < 0.25 && ageDays >= 0.45;

    // Moisture-reactive soil color (only mutates non-shared per-plant soil material or explicit override)
    let effectiveWaterBoost;
    if (Number.isFinite(waterBoost)) {
        effectiveWaterBoost = clamp(waterBoost, 0, 1);
    } else if (Number.isFinite(todo.waterBoost)) {
        effectiveWaterBoost = clamp(todo.waterBoost, 0, 1);
    } else if (Number.isFinite(todo.lastUpdated)) {
        const hoursSinceTended = Math.max(0, (now - todo.lastUpdated) / 3600000);
        effectiveWaterBoost = Math.exp(-hoursSinceTended / 3.0);
    } else {
        effectiveWaterBoost = 0;
    }

    const targetSoilMat = potSoilMaterial
        || (soilMesh?.material && !soilMesh.material.userData?.shared ? soilMesh.material : null);
    if (targetSoilMat?.color) {
        computeSoilMoistureColor(health, effectiveWaterBoost, targetSoilMat.color);
    }

    const stage = budVisible ? 'budding' : ageDays < 0.35 ? 'seedling' : 'growing';
    return {
        ageDays,
        growth,
        healthRatio: r,
        stage,
        budVisible,
        budMaturity,
        cotyledonsVisible,
        waterBoost: effectiveWaterBoost,
    };
}
