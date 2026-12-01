import * as THREE from 'three';
import { getWoodlandGroundHeight } from './realism-terrain.js';

/**
 * Static, opaque botany for the greenhouse (Three.js r160+).
 *
 * Integration:
 *   const botany = createBotanicalEnvironment(scene);
 *   // No animation tick required. Call botany.dispose() when rebuilding.
 *   // Individual sections can be hidden with botany.sections.ivy.visible = false.
 *
 * Task leaves: cache ONE geometry/material, then clone the material when a task
 * needs its own health tint. The public geometry preserves app.js's centered XY
 * convention: base (0, -length/2, 0), tip toward +Y, upper surface toward +Z.
 * Use (.18, .22) for the old leaf dimensions; default length is deliberately .35.
 *
 * All foliage silhouettes are closed meshes, including the distant leaves.
 * Color/normal/bump textures are opaque surface detail, never silhouettes.
 * Task and forest-bark materials share identity-stable THREE.Texture objects
 * initialized with 1x1 neutral placeholders and upgraded in-place via async
 * img.decode() without 2D canvas readbacks or throwaway procedural fallbacks.
 */

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const FRONT = new THREE.Vector3(0, 0, 1);

// Asymmetric blade widths sampled from the photographed leaf, base to tip.
// Fractions of FULL width, coupled to assets/botany/potted-plant-02's UV unwrap.
// The basal heart lobes are omitted and the margins have shallow staggered teeth.
const PHOTO_LEAF_PROFILE = [
    [0, 0], [.086918, .084424], [.265960, .268974], [.466309, .416763],
    [.508143, .471785], [.522511, .440297], [.492045, .428599], [.490542, .387462],
    [.452508, .376488], [.448124, .338296], [.404749, .320941], [.363300, .269599],
    [.291465, .229645], [.238122, .158760], [.129688, .099543], [.044145, .047494],
    [.010986, .027195], [0, 0]
];

function randomSource(seed) {
    let state = seed >>> 0;
    return () => {
        state += 0x6d2b79f5;
        let n = Math.imul(state ^ (state >>> 15), state | 1);
        n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
}

function tissueHash(a, b) {
    let value = Math.imul(a, 374761393) + Math.imul(b, 668265263);
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function tissueNoise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const tx = x - ix, ty = y - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const h00 = tissueHash(ix, iy), h10 = tissueHash(ix + 1, iy);
    const h01 = tissueHash(ix, iy + 1), h11 = tissueHash(ix + 1, iy + 1);
    const a = h00 + (h10 - h00) * sx;
    const b = h01 + (h11 - h01) * sx;
    return a + (b - a) * sy;
}

function computeFastVertexNormals(positions, indices, vertexCount, indexCount) {
    const normals = new Float32Array(vertexCount * 3);
    for (let i = 0; i < indexCount; i += 3) {
        const ia = indices[i] * 3, ib = indices[i + 1] * 3, ic = indices[i + 2] * 3;
        const ax = positions[ia], ay = positions[ia + 1], az = positions[ia + 2];
        const abx = positions[ib] - ax, aby = positions[ib + 1] - ay, abz = positions[ib + 2] - az;
        const acx = positions[ic] - ax, acy = positions[ic + 1] - ay, acz = positions[ic + 2] - az;
        const nx = aby * acz - abz * acy;
        const ny = abz * acx - abx * acz;
        const nz = abx * acy - aby * acx;
        normals[ia] += nx; normals[ia + 1] += ny; normals[ia + 2] += nz;
        normals[ib] += nx; normals[ib + 1] += ny; normals[ib + 2] += nz;
        normals[ic] += nx; normals[ic + 1] += ny; normals[ic + 2] += nz;
    }
    for (let i = 0; i < vertexCount * 3; i += 3) {
        const nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (len > 0) {
            const inv = 1 / len;
            normals[i] = nx * inv;
            normals[i + 1] = ny * inv;
            normals[i + 2] = nz * inv;
        }
    }
    return normals;
}

function finishGeometry(positions, indices, colors, uvs, precomputedNormals = null) {
    const posArray = positions instanceof Float32Array ? positions : new Float32Array(positions);
    const colArray = colors instanceof Float32Array ? colors : new Float32Array(colors);
    const uvArray = uvs instanceof Float32Array ? uvs : new Float32Array(uvs);
    const vertexCount = posArray.length / 3;
    const idxArray = indices instanceof Uint32Array || indices instanceof Uint16Array
        ? indices
        : (vertexCount > 65535 ? new Uint32Array(indices) : new Uint16Array(indices));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colArray, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
    geometry.setIndex(new THREE.BufferAttribute(idxArray, 1));
    const normals = precomputedNormals
        ? (precomputedNormals instanceof Float32Array ? precomputedNormals : new Float32Array(precomputedNormals))
        : computeFastVertexNormals(posArray, idxArray, vertexCount, idxArray.length);
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0, len = posArray.length; i < len; i += 3) {
        const x = posArray[i], y = posArray[i + 1], z = posArray[i + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    geometry.boundingBox = new THREE.Box3(
        new THREE.Vector3(minX, minY, minZ),
        new THREE.Vector3(maxX, maxY, maxZ)
    );
    const cx = (minX + maxX) * .5, cy = (minY + maxY) * .5, cz = (minZ + maxZ) * .5;
    let maxR2 = 0;
    for (let i = 0, len = posArray.length; i < len; i += 3) {
        const dx = posArray[i] - cx, dy = posArray[i + 1] - cy, dz = posArray[i + 2] - cz;
        const r2 = dx * dx + dy * dy + dz * dz;
        if (r2 > maxR2) maxR2 = r2;
    }
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(maxR2));
    return geometry;
}

function samplePhotoProfile(profile, t) {
    const maxIndex = profile.length - 1;
    const scaled = t * maxIndex;
    const lo = Math.min(maxIndex, Math.max(0, Math.floor(scaled)));
    const hi = Math.min(maxIndex, lo + 1);
    const frac = scaled - lo;
    return [
        profile[lo][0] + (profile[hi][0] - profile[lo][0]) * frac,
        profile[lo][1] + (profile[hi][1] - profile[lo][1]) * frac
    ];
}

// Four/eight vertices around a thin lens section; the margins are shared by
// upper/lower surfaces, and the two pointed ends are capped without zero-area
// triangles. Every welded edge belongs to two faces, including 8-tri blades.
// The front/back shading seam duplicates margin normals, not physical surfaces.
function leafGeometry(width, length, seed, rings, detailed, lobed = false, photoProfile = null) {
    const random = randomSource(seed);
    const bend = .065 + random() * .055;
    const twist = (random() - .5) * .30;
    const asymmetry = (random() - .5) * .12;
    const perimeter = detailed ? [-1, -.5, 0, .5, 1, .5, 0, -.5] : [-1, 0, 1, 0];
    const sides = perimeter.length;
    const positions = [], indices = [], colors = [], uvs = [];
    const thickness = Math.min(width * .0015, .0003);
    const exactProfile = photoProfile && photoProfile.length === rings + 2;
    const center = t => new THREE.Vector3(
        width * asymmetry * Math.sin(Math.PI * t) * t,
        (t - .5) * length,
        length * (bend * Math.sin(Math.PI * t) - .075 * t * t)
    );
    function vertex(point, u, t, shade) {
        positions.push(point.x, point.y, point.z);
        if (photoProfile) colors.push(shade, shade, shade);
        else colors.push(shade * .96, shade, shade * .92);
        uvs.push(u, t);
    }
    vertex(center(0), .5, 0, photoProfile ? .98 : .72);
    for (let row = 1; row <= rings; row++) {
        const t = row / (rings + 1);
        let profile = Math.pow(Math.sin(Math.PI * t), .76) * (1.08 - .22 * t);
        if (lobed) profile *= 1 + .22 * Math.sin(t * Math.PI * 5) * Math.sin(t * Math.PI);
        const sampledPhoto = photoProfile ? (exactProfile ? photoProfile[row] : samplePhotoProfile(photoProfile, t)) : null;
        for (let j = 0; j < sides; j++) {
            const across = perimeter[j];
            const upper = j <= sides / 2;
            let halfWidth = sampledPhoto
                ? width * sampledPhoto[across < 0 ? 0 : 1]
                : width * .5 * profile;
            if (photoProfile) {
                halfWidth *= 1 + .11 * Math.sin(seed * .73 + t * 4.1) * Math.sin(Math.PI * t);
            }
            const point = center(t);
            point.x += across * halfWidth * (photoProfile ? 1 : 1 + asymmetry * across);
            const cup = -halfWidth * .13 * across * across;
            const ridge = thickness * (1 - Math.abs(across));
            point.z += cup + across * halfWidth * twist * t + (upper ? ridge : -ridge);
            point.z += Math.abs(across) * width * .015 * Math.sin(t * 19 + seed);
            const shade = photoProfile ? (upper ? 1 : .94)
                : (.84 + .10 * Math.sin(Math.PI * t) - .07 * Math.abs(across)) * (upper ? 1 : .83);
            vertex(point, (across + 1) * .5, t, shade);
        }
    }
    const tip = positions.length / 3;
    vertex(center(1), .5, 1, photoProfile ? .98 : .80);
    for (let j = 0; j < sides; j++) {
        const next = (j + 1) % sides;
        indices.push(0, 1 + next, 1 + j);
        for (let row = 0; row < rings - 1; row++) {
            const a = 1 + row * sides + j, b = 1 + row * sides + next;
            if (j < sides / 2) indices.push(a, b, b + sides, a, b + sides, a + sides);
            else indices.push(a, b, a + sides, b, b + sides, a + sides);
        }
        const last = 1 + (rings - 1) * sides;
        indices.push(tip, last + j, last + next);
    }
    // Averaging the top and underside normals across a paper-thin margin makes
    // a leaf shade like a thick rolled lip. Smooth each surface independently.
    const surfaceNormals = new Map();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let face = 0; face < indices.length / 3; face++) {
        const surface = Math.floor(face / (2 * rings)) < sides / 2 ? 0 : 1;
        const ids = indices.slice(face * 3, face * 3 + 3);
        a.fromArray(positions, ids[0] * 3);
        b.fromArray(positions, ids[1] * 3).sub(a);
        c.fromArray(positions, ids[2] * 3).sub(a);
        b.cross(c);
        for (const id of ids) {
            const key = id * 2 + surface;
            if (!surfaceNormals.has(key)) surfaceNormals.set(key, new THREE.Vector3());
            surfaceNormals.get(key).add(b);
        }
    }
    const splitPositions = [], splitColors = [], splitUvs = [], splitNormals = [], splitIndices = [];
    const vertexMap = new Map();
    for (let face = 0; face < indices.length / 3; face++) {
        const surface = Math.floor(face / (2 * rings)) < sides / 2 ? 0 : 1;
        for (const id of indices.slice(face * 3, face * 3 + 3)) {
            const key = id * 2 + surface;
            if (!vertexMap.has(key)) {
                vertexMap.set(key, splitPositions.length / 3);
                splitPositions.push(...positions.slice(id * 3, id * 3 + 3));
                splitColors.push(...colors.slice(id * 3, id * 3 + 3));
                splitUvs.push(...uvs.slice(id * 2, id * 2 + 2));
                surfaceNormals.get(key).normalize().toArray(splitNormals, splitNormals.length);
            }
            splitIndices.push(vertexMap.get(key));
        }
    }
    const geometry = finishGeometry(splitPositions, splitIndices, splitColors, splitUvs, splitNormals);
    geometry.name = photoProfile ? 'Closed pointed photographed blade'
        : lobed ? 'Solid lobed ivy leaf' : 'Solid curved botanical leaf';
    geometry.userData.botanical = {
        width, length, seed, base: [0, -length / 2, 0], triangles: indices.length / 3
    };
    return geometry;
}

/** Fresh caller-owned geometry, default 256 triangles (or 16 * rings via opts.rings). */
export function createBotanicalLeafGeometry(width = .18, length = .35, seed = 1, options = undefined) {
    if (!Number.isFinite(width) || !Number.isFinite(length) || width <= 0 || length <= 0) {
        throw new RangeError('Botanical leaf width and length must be positive finite numbers.');
    }
    if (!Number.isFinite(seed)) throw new RangeError('Botanical leaf seed must be finite.');
    const rings = options?.rings ?? (PHOTO_LEAF_PROFILE.length - 2);
    if (!Number.isInteger(rings) || rings < 1 || rings > 32) {
        throw new RangeError('Botanical leaf rings must be an integer between 1 and 32.');
    }
    return leafGeometry(width, length, seed, rings, true, false, PHOTO_LEAF_PROFILE);
}

function dataTexture(data, width, height, colorSpace = THREE.NoColorSpace) {
    const texture = new THREE.DataTexture(data, width, height);
    texture.colorSpace = colorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
}

function surfaceTexture(width, height, sample, colorSpace = THREE.NoColorSpace) {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const value = sample(x / (width - 1), y / (height - 1));
            const i = (y * width + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255);
            data[i + 3] = 255;
        }
    }
    return dataTexture(data, width, height, colorSpace);
}

// Fast 128x256 procedural ivy cuticle with hoisted row invariants, cached as
// immutable template bytes so repeated environment builds skip regeneration.
let cachedIvyTemplates = null;
function leafTextures() {
    const width = 128, height = 256;
    if (!cachedIvyTemplates) {
        const color = new Uint8Array(width * height * 4);
        const bump = new Uint8Array(width * height * 4);
        const roughness = new Uint8Array(width * height * 4);
        const random = randomSource(49271);
        const veins = [-1, 1].map(side => Array.from({ length: side < 0 ? 8 : 9 }, (_, i) => ({
            root: .075 + i * (side < 0 ? .106 : .093) + random() * .025,
            slope: .20 + random() * .21,
            curve: .18 + random() * .25,
            invWidth: 1 / (.0022 + random() * .0016),
            offset: .08 + random() * .08
        })));
        const invW = 1 / (width - 1), invH = 1 / (height - 1);
        const invBranchW = 1 / .0017;
        const invAlongSpan = Math.PI / .15;
        for (let y = 0; y < height; y++) {
            const v = y * invH;
            const center = .5 + .012 * Math.sin(v * 7.3) * Math.sin(v * Math.PI);
            const invMidribW = 1 / (.0055 * (1 - v * .70) + .0015);
            const vBroad = v * 7.1 + 19;
            const vMottle = v * 26.1 + 5;
            const vCuticle = v * 169.3;
            const rowOffset = y * width * 4;
            for (let x = 0; x < width; x++) {
                const u = x * invW;
                const across = u - center;
                const ax = across < 0 ? -across : across;
                const md = across * invMidribW;
                const midrib = md < 4 && md > -4 ? Math.exp(-(md * md)) : 0;
                const sideVeins = veins[across < 0 ? 0 : 1];
                const taper = ax < .55 ? 1 - ax * 1.6 : .12;
                const invTaper = 1 / taper;
                let primary = 0, tertiary = 0;
                for (let k = 0; k < sideVeins.length; k++) {
                    const vein = sideVeins[k];
                    const curveY = vein.root + ax * (vein.slope + vein.curve * ax);
                    const dv = (v - curveY) * vein.invWidth * invTaper;
                    if (dv > -4 && dv < 4) {
                        const p = Math.exp(-(dv * dv)) * taper;
                        if (p > primary) primary = p;
                    }
                    const a0 = ax - vein.offset;
                    if (a0 >= 0 && a0 <= .15) {
                        const dt = (v - (curveY + a0 * .22)) * invBranchW;
                        if (dt > -4 && dt < 4) {
                            const br = Math.exp(-(dt * dt)) * Math.sin(a0 * invAlongSpan);
                            if (br > tertiary) tertiary = br;
                        }
                    }
                    const a1 = a0 - .19;
                    if (a1 >= 0 && a1 <= .15) {
                        const dt = (v - (curveY + a1 * .34)) * invBranchW;
                        if (dt > -4 && dt < 4) {
                            const br = Math.exp(-(dt * dt)) * Math.sin(a1 * invAlongSpan);
                            if (br > tertiary) tertiary = br;
                        }
                    }
                }
                const broad = tissueNoise(u * 4.3 + 11, vBroad) - .5;
                const mottling = tissueNoise(u * 17.3 + 31, vMottle) - .5;
                const cuticle = tissueNoise(u * 103.7, vCuticle) - .5;
                const veinTone = .035 * midrib + .040 * primary + .016 * tertiary;
                const tissue = .865 + broad * .11 + mottling * .052 + cuticle * .012;
                const cr = tissue + veinTone;
                const cg = tissue + .016 + veinTone * .73;
                const cb = tissue - .018 + veinTone * .32;
                const h = .48 + midrib * .085 + primary * .050 + tertiary * .019 + cuticle * .035;
                const r = .946 + broad * .045 + mottling * .060 + cuticle * .016 - veinTone * .3;
                const i = rowOffset + x * 4;
                color[i] = cr <= 0 ? 0 : cr >= 1 ? 255 : Math.round(cr * 255);
                color[i + 1] = cg <= 0 ? 0 : cg >= 1 ? 255 : Math.round(cg * 255);
                color[i + 2] = cb <= 0 ? 0 : cb >= 1 ? 255 : Math.round(cb * 255);
                color[i + 3] = 255;
                const hb = h <= 0 ? 0 : h >= 1 ? 255 : Math.round(h * 255);
                bump[i] = bump[i + 1] = bump[i + 2] = hb;
                bump[i + 3] = 255;
                const rb = r <= 0 ? 0 : r >= 1 ? 255 : Math.round(r * 255);
                roughness[i] = roughness[i + 1] = roughness[i + 2] = rb;
                roughness[i + 3] = 255;
            }
        }
        cachedIvyTemplates = { color, bump, roughness };
    }
    return {
        map: dataTexture(new Uint8Array(cachedIvyTemplates.color), width, height, THREE.SRGBColorSpace),
        bumpMap: dataTexture(new Uint8Array(cachedIvyTemplates.bump), width, height),
        roughnessMap: dataTexture(new Uint8Array(cachedIvyTemplates.roughness), width, height)
    };
}

// The static environment retains its own procedural maps and original UVs.
function createProceduralFoliageMaterial() {
    const material = new THREE.MeshStandardMaterial({
        color: 0x739560,
        vertexColors: true,
        ...leafTextures(),
        bumpScale: .00025,
        roughness: .58, // Multiplied by the cuticle map: approximately .55.
        metalness: 0,
        envMapIntensity: .65,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0
    });
    material.name = 'Opaque botanical cuticle';
    return material;
}

// 1x1 neutral placeholder texture upgraded in-place to the decoded image while
// preserving the exact THREE.Texture identity/UUID for clones and PlantBatches.
// Switching minFilter/generateMipmaps on publish updates Three.js's texture
// cache key so WebGL2 allocates fresh full-size texStorage2D cleanly.
function makeNeutralPlaceholder(rgb) {
    const rgba = [rgb[0], rgb[1], rgb[2], 255];
    if (typeof ImageData === 'function') {
        return new ImageData(new Uint8ClampedArray(rgba), 1, 1);
    }
    return { data: new Uint8Array(rgba), width: 1, height: 1 };
}

function makePendingTexture(name, rgb, colorSpace, repeat = false) {
    const texture = new THREE.Texture(makeNeutralPlaceholder(rgb));
    texture.name = name;
    texture.colorSpace = colorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.flipY = true;
    if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
}

function publishDecodedImage(texture, image) {
    texture.image = image;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
}

async function loadImageSet(record, channels, basePath, expectedWidth, expectedHeight, timeoutMs, labels) {
    if (typeof document === 'undefined') {
        return { status: 'fallback', loaded: [], failed: [{ reason: labels.noDom }] };
    }
    const results = await Promise.all(channels.map(([key, file]) => {
        const url = new URL(`${basePath}${file}`, import.meta.url).href;
        return new Promise(resolve => {
            let settled = false;
            const finish = result => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                record.cancelLoads.delete(cancel);
                resolve({ key, url, ...result });
            };
            const cancel = () => finish({ error: labels.disposed });
            const timer = setTimeout(() => finish({ error: labels.timeout }), timeoutMs);
            record.cancelLoads.add(cancel);
            try {
                new THREE.ImageLoader().load(url, image => {
                    if (settled || record.cancelled) return;
                    const finalizeImage = () => {
                        if (settled || record.cancelled) return;
                        const w = image.naturalWidth || image.width;
                        const h = image.naturalHeight || image.height;
                        if (w !== expectedWidth || h !== expectedHeight) {
                            finish({ error: labels.dimensions });
                            return;
                        }
                        finish({ image });
                    };
                    if (typeof image.decode === 'function') {
                        image.decode().then(finalizeImage, () => finish({ error: labels.failed }));
                    } else {
                        finalizeImage();
                    }
                }, undefined, () => finish({ error: labels.failed }));
            } catch (error) {
                finish({ error: error.message });
            }
        });
    }));
    const failed = results.filter(result => result.error).map(({ url, error }) => ({ url, reason: error }));
    // Atomic set: a failed or cancelled channel leaves all three neutral fallbacks intact.
    if (record.cancelled || failed.length) {
        return { status: record.cancelled ? 'disposed' : 'fallback', loaded: [], failed };
    }
    for (const { key, image } of results) {
        publishDecodedImage(record.maps[key], image);
    }
    return { status: 'ready', loaded: results.map(result => result.url), failed: [] };
}

const PHOTO_SIZE = [512, 1024];
const PHOTO_CHANNELS = [
    ['map', 'leaf-diff.webp', [211, 211, 211], THREE.SRGBColorSpace],
    ['normalMap', 'leaf-nor_gl.webp', [128, 128, 255], THREE.NoColorSpace],
    ['roughnessMap', 'leaf-rough.webp', [145, 145, 145], THREE.NoColorSpace]
];
let sharedPhotoTextures = null;

function photoTextures() {
    if (sharedPhotoTextures) return sharedPhotoTextures;
    const record = { maps: {}, cancelled: false, cancelLoads: new Set(), ready: null };
    sharedPhotoTextures = record;
    for (const [key, file, rgb, colorSpace] of PHOTO_CHANNELS) {
        const texture = makePendingTexture(`Botanical photograph / ${file}`, rgb, colorSpace, false);
        texture.userData.shared = true;
        record.maps[key] = texture;
    }
    // Objects, formats and map slots exist BEFORE any clone or load.
    // Publish decoded images in place: app clones and PlantBatches clones keep
    // their UUIDs, shader variants, and material keys through async load.
    record.ready = loadImageSet(record, PHOTO_CHANNELS, './assets/botany/potted-plant-02/',
        PHOTO_SIZE[0], PHOTO_SIZE[1], 15000, {
            noDom: 'Image decoding requires a DOM.',
            disposed: 'Texture owner disposed.',
            timeout: 'Texture load exceeded 15 seconds.',
            dimensions: 'Unexpected texture dimensions.',
            failed: 'Texture request failed.'
        });
    return record;
}

/**
 * Fresh caller-owned stock material; clones share module-owned photo textures.
 * Diffuse is normalized in linear sRGB: KEEP the parent's healthy 0x819456 tint.
 * Do not replace map slots on clones or dispose their textures individually.
 * No shader hooks, alpha silhouettes, transmission or per-frame texture work.
 */
export function createBotanicalLeafMaterial() {
    const material = new THREE.MeshStandardMaterial({
        color: 0x819456,
        vertexColors: true,
        ...photoTextures().maps,
        normalScale: new THREE.Vector2(.45, .45),
        roughness: 1, // Photograph-derived roughness spans .42-.78 (baseline .57).
        metalness: 0,
        envMapIntensity: .65,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0
    });
    material.name = 'Opaque photographed botanical cuticle';
    return material;
}

const forestTextureSets = new Set();
const FOREST_BARK_CHANNELS = [
    ['map', 'tree_bark_03_diff_1k.webp', [96, 91, 80], THREE.SRGBColorSpace],
    ['normalMap', 'tree_bark_03_nor_gl_1k.webp', [128, 128, 255], THREE.NoColorSpace],
    ['roughnessMap', 'tree_bark_03_rough_1k.webp', [230, 230, 230], THREE.NoColorSpace]
];
let preloadedForestBark = null;

function createForestBarkRecord() {
    const record = { maps: {}, cancelled: false, cancelLoads: new Set(), ready: null };
    for (const [key, file, rgb, colorSpace] of FOREST_BARK_CHANNELS) {
        record.maps[key] = makePendingTexture(`Forest bark / ${file}`, rgb, colorSpace, true);
    }
    record.ready = loadImageSet(record, FOREST_BARK_CHANNELS, './assets/forest/', 1024, 1024, 90000, {
        noDom: 'Image decoding unavailable outside the browser.',
        disposed: 'Forest texture owner disposed.',
        timeout: 'Forest bark load exceeded 90 seconds.',
        dimensions: 'Unexpected forest bark dimensions.',
        failed: 'Forest bark texture request failed.'
    });
    return record;
}

/** Start fetching leaf and forest bark WebP textures before synchronous CPU builds. */
export function preloadBotanicalAssets() {
    const foliage = photoTextures().ready;
    if (!preloadedForestBark) preloadedForestBark = createForestBarkRecord();
    return Promise.all([foliage, preloadedForestBark.ready]);
}

/** Resolves once local photo maps are published, or reports the neutral fallback. */
export function texturesReady() {
    const foliage = photoTextures().ready;
    if (!forestTextureSets.size) return foliage;
    return Promise.all([foliage, ...Array.from(forestTextureSets, record => record.ready)]).then(results => ({
        status: results.every(result => result.status === 'ready') ? 'ready'
            : results.some(result => result.status === 'disposed') ? 'disposed' : 'fallback',
        loaded: results.flatMap(result => result.loaded), failed: results.flatMap(result => result.failed)
    }));
}

/** Call only after ALL task leaves, their cached material and batches are retired. */
export function disposeBotanicalLeafTextures() {
    if (!sharedPhotoTextures) return;
    const record = sharedPhotoTextures;
    record.cancelled = true;
    for (const cancel of record.cancelLoads) cancel();
    for (const texture of Object.values(record.maps)) texture.dispose();
    sharedPhotoTextures = null;
}

// Growable typed-array geometry writer avoiding JS array resizing and per-vertex
// Vector3 allocations. All tubes have tapered, closed ends.
class GeometryWriter {
    constructor(initialVerts = 256, initialIndices = 512) {
        this.posCap = initialVerts * 3;
        this.idxCap = initialIndices;
        this.positions = new Float32Array(this.posCap);
        this.colors = new Float32Array(this.posCap);
        this.uvs = new Float32Array(initialVerts * 2);
        this.indices = new Uint32Array(this.idxCap);
        this.vertCount = 0;
        this.idxCount = 0;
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

    tube(points, radiusStart, radiusEnd, sides = 5, tint = [1, 1, 1]) {
        const len = points.length;
        this.ensureVerts(len * sides + 2);
        this.ensureIndices((len - 1) * sides * 6 + sides * 6);
        const first = this.vertCount;
        let distance = 0;
        let ax = 0, ay = 0, az = 0, hasAxis = false;
        const t0 = tint[0], t1 = tint[1], t2 = tint[2];
        const pos = this.positions, col = this.colors, uv = this.uvs, idx = this.indices;
        let v = this.vertCount, ic = this.idxCount;
        for (let i = 0; i < len; i++) {
            const prev = points[i > 0 ? i - 1 : 0];
            const next = points[i < len - 1 ? i + 1 : len - 1];
            let tx = next.x - prev.x, ty = next.y - prev.y, tz = next.z - prev.z;
            const tLen = Math.hypot(tx, ty, tz) || 1;
            tx /= tLen; ty /= tLen; tz /= tLen;
            if (!hasAxis) {
                if (Math.abs(ty) < .9) { ax = 0; ay = 1; az = 0; }
                else { ax = 0; ay = 0; az = 1; }
                hasAxis = true;
            }
            const dot = ax * tx + ay * ty + az * tz;
            ax -= tx * dot; ay -= ty * dot; az -= tz * dot;
            const aLen = Math.hypot(ax, ay, az) || 1;
            ax /= aLen; ay /= aLen; az /= aLen;
            let ox = ty * az - tz * ay, oy = tz * ax - tx * az, oz = tx * ay - ty * ax;
            const oLen = Math.hypot(ox, oy, oz) || 1;
            ox /= oLen; oy /= oLen; oz /= oLen;
            const pt = points[i];
            if (i) {
                const pp = points[i - 1];
                distance += Math.hypot(pt.x - pp.x, pt.y - pp.y, pt.z - pp.z);
            }
            const t = i / (len - 1);
            const radius = radiusStart + (radiusEnd - radiusStart) * t;
            for (let j = 0; j < sides; j++) {
                const angle = j / sides * TAU;
                const ca = Math.cos(angle) * radius, sa = Math.sin(angle) * radius;
                const p3 = v * 3, p2 = v * 2;
                pos[p3] = pt.x + ax * ca + ox * sa;
                pos[p3 + 1] = pt.y + ay * ca + oy * sa;
                pos[p3 + 2] = pt.z + az * ca + oz * sa;
                const shade = .86 + .09 * Math.cos(angle * 3 + t * 2);
                col[p3] = t0 * shade; col[p3 + 1] = t1 * shade; col[p3 + 2] = t2 * shade;
                uv[p2] = j / sides; uv[p2 + 1] = distance;
                v++;
                if (i) {
                    const a = first + (i - 1) * sides + j;
                    const b = first + (i - 1) * sides + (j + 1) % sides;
                    idx[ic++] = a; idx[ic++] = b; idx[ic++] = b + sides;
                    idx[ic++] = a; idx[ic++] = b + sides; idx[ic++] = a + sides;
                }
            }
        }
        for (let e = 0; e < 2; e++) {
            const end = e === 0 ? 0 : len - 1;
            const centerIndex = v++;
            const pt = points[end];
            const p3 = centerIndex * 3, p2 = centerIndex * 2;
            pos[p3] = pt.x; pos[p3 + 1] = pt.y; pos[p3 + 2] = pt.z;
            col[p3] = t0; col[p3 + 1] = t1; col[p3 + 2] = t2;
            uv[p2] = .5; uv[p2 + 1] = end ? distance : 0;
            for (let j = 0; j < sides; j++) {
                const a = first + end * sides + j, b = first + end * sides + (j + 1) % sides;
                if (end === 0) { idx[ic++] = centerIndex; idx[ic++] = b; idx[ic++] = a; }
                else { idx[ic++] = centerIndex; idx[ic++] = a; idx[ic++] = b; }
            }
        }
        this.vertCount = v;
        this.idxCount = ic;
    }

    append(geometry, matrix, tint = [1, 1, 1]) {
        const p = geometry.attributes.position, color = geometry.attributes.color, uvAttr = geometry.attributes.uv;
        const gIdx = geometry.index.array;
        this.ensureVerts(p.count);
        this.ensureIndices(gIdx.length);
        const start = this.vertCount;
        const pos = this.positions, col = this.colors, uv = this.uvs, idx = this.indices;
        const e = matrix.elements;
        const m0 = e[0], m1 = e[1], m2 = e[2], m4 = e[4], m5 = e[5], m6 = e[6],
            m8 = e[8], m9 = e[9], m10 = e[10], m12 = e[12], m13 = e[13], m14 = e[14];
        const t0 = tint[0], t1 = tint[1], t2 = tint[2];
        let v = this.vertCount;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            const p3 = v * 3, p2 = v * 2;
            pos[p3] = m0 * x + m4 * y + m8 * z + m12;
            pos[p3 + 1] = m1 * x + m5 * y + m9 * z + m13;
            pos[p3 + 2] = m2 * x + m6 * y + m10 * z + m14;
            col[p3] = (color ? color.getX(i) : 1) * t0;
            col[p3 + 1] = (color ? color.getY(i) : 1) * t1;
            col[p3 + 2] = (color ? color.getZ(i) : 1) * t2;
            uv[p2] = uvAttr ? uvAttr.getX(i) : 0;
            uv[p2 + 1] = uvAttr ? uvAttr.getY(i) : 0;
            v++;
        }
        let ic = this.idxCount;
        for (let i = 0; i < gIdx.length; i++) idx[ic++] = start + gIdx[i];
        this.vertCount = v;
        this.idxCount = ic;
    }

    geometry(name) {
        const pos = this.positions.slice(0, this.vertCount * 3);
        const col = this.colors.slice(0, this.vertCount * 3);
        const uv = this.uvs.slice(0, this.vertCount * 2);
        const idx = this.vertCount > 65535
            ? this.indices.slice(0, this.idxCount)
            : Uint16Array.from(this.indices.subarray(0, this.idxCount));
        const geometry = finishGeometry(pos, idx, col, uv);
        geometry.name = name;
        return geometry;
    }
}

function curvePoints(curve, segments) {
    return Array.from({ length: segments + 1 }, (_, i) => curve.getPoint(i / segments));
}

// Attach to the sampled tube's actual centreline, not an ideal spline that can
// bow a few millimetres away from its rendered low-resolution segments.
function pathFrame(points, t) {
    const segment = Math.min(points.length - 2, Math.floor(t * (points.length - 1)));
    const fraction = t * (points.length - 1) - segment;
    return {
        point: points[segment].clone().lerp(points[segment + 1], fraction),
        tangent: new THREE.Vector3().subVectors(points[segment + 1], points[segment]).normalize()
    };
}

function leafMatrix(geometry, base, direction, scale = 1, roll = 0, surfaceNormal = UP) {
    const along = direction.clone().normalize();
    let normal = surfaceNormal.clone().addScaledVector(along, -surfaceNormal.dot(along));
    if (normal.lengthSq() < .001) {
        const fallback = Math.abs(along.z) < .9 ? FRONT : new THREE.Vector3(1, 0, 0);
        normal = fallback.clone().addScaledVector(along, -fallback.dot(along));
    }
    normal.normalize();
    const across = new THREE.Vector3().crossVectors(along, normal).normalize();
    const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, along, normal));
    rotation.multiply(new THREE.Quaternion().setFromAxisAngle(UP, roll));
    const position = base.clone().add(new THREE.Vector3(0, geometry.userData.botanical.length * scale / 2, 0)
        .applyQuaternion(rotation));
    return new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(scale, scale, scale));
}

function foliageTint(random, shade = 1) {
    const value = (.82 + random() * .18) * shade;
    return new THREE.Color().setRGB(value * (.96 + random() * .04), value, value * (.87 + random() * .09));
}

function makeFernFrond(seed) {
    const random = randomSource(seed);
    const writer = new GeometryWriter();
    const rachis = new THREE.CubicBezierCurve3(
        new THREE.Vector3(), new THREE.Vector3(0, .65, .05),
        new THREE.Vector3(.02, .84, .57), new THREE.Vector3(.06, .46, 1.03)
    );
    const rachisPath = curvePoints(rachis, 10);
    writer.tube(rachisPath, .008, .0014, 4, [.53, .62, .32]);
    const leaflet = leafGeometry(.047, .23, seed, 2, false);
    for (let pair = 0; pair < 12; pair++) {
        const t = .18 + pair / 12 * .77;
        const point = pathFrame(rachisPath, t).point;
        const scale = Math.pow(Math.sin(Math.PI * t), .72) * (.86 + random() * .18);
        for (const side of [-1, 1]) {
            const direction = new THREE.Vector3(side, .10 + random() * .16, .45 + t * .4);
            writer.append(leaflet, leafMatrix(leaflet, point, direction, scale, side * .17),
                [.89 + random() * .08, .95, .82]);
        }
    }
    const tip = pathFrame(rachisPath, 1);
    writer.append(leaflet, leafMatrix(leaflet, tip.point, tip.tangent, .40));
    leaflet.dispose();
    return writer.geometry('Fern frond: tapered rachis and 25 solid pinnae');
}

let cachedBarkTemplates = null;
function makeBarkMaterial() {
    if (!cachedBarkTemplates) {
        const w = 64, h = 128;
        const bump = new Uint8Array(w * h * 4), albedo = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) {
            const v = y / (h - 1);
            const sv17 = Math.sin(v * 17) * .8, sv21 = Math.sin(v * 21), sv13 = Math.sin(v * 13);
            for (let x = 0; x < w; x++) {
                const u = x / (w - 1);
                const grain = Math.sin(u * TAU * 17 + sv17);
                const b = Math.round(THREE.MathUtils.clamp(.60 + .14 * grain + .06 * Math.sin(u * TAU * 31 + v * 2), 0, 1) * 255);
                const a = Math.round(THREE.MathUtils.clamp(.73 + .09 * grain + .05 * Math.sin(u * 31 + sv21) * sv13, 0, 1) * 255);
                const i = (y * w + x) * 4;
                bump[i] = bump[i + 1] = bump[i + 2] = b; bump[i + 3] = 255;
                albedo[i] = albedo[i + 1] = albedo[i + 2] = a; albedo[i + 3] = 255;
            }
        }
        cachedBarkTemplates = { bump, albedo };
    }
    const bark = dataTexture(new Uint8Array(cachedBarkTemplates.bump), 64, 128);
    bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
    const albedo = dataTexture(new Uint8Array(cachedBarkTemplates.albedo), 64, 128, THREE.SRGBColorSpace);
    albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
    return new THREE.MeshStandardMaterial({
        name: 'Weathered bark and woody stems', color: 0x756d5f, vertexColors: true,
        map: albedo, bumpMap: bark, bumpScale: .017, roughness: .96, metalness: 0, envMapIntensity: .4
    });
}

// Forest bark starts with lightweight 1x1 neutral THREE.Texture placeholders and
// upgrades in place once tree_bark_03 WebP maps decode asynchronously.
function makeForestBarkMaterial() {
    const record = preloadedForestBark ?? createForestBarkRecord();
    preloadedForestBark = null;
    const material = new THREE.MeshStandardMaterial({
        name: 'Photographed tree_bark_03 / neutral fallback',
        color: 0xffffff, ...record.maps, normalScale: new THREE.Vector2(.72, .72),
        vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: .5
    });
    forestTextureSets.add(record);
    material.addEventListener('dispose', () => {
        record.cancelled = true;
        for (const cancel of record.cancelLoads) cancel();
        forestTextureSets.delete(record);
    });
    return material;
}

// Precomputed unit circles + trig harmonics for forestAxis sides (3..12) to
// eliminate per-vertex Math.sin/cos calls in inner rings.
const CIRCLE_CACHE = new Map();
function unitCircle(sides) {
    let entry = CIRCLE_CACHE.get(sides);
    if (entry) return entry;
    const cos = new Float64Array(sides + 1);
    const sin = new Float64Array(sides + 1);
    const uFrac = new Float64Array(sides + 1);
    const sin3 = new Float64Array(sides + 1);
    const cos3 = new Float64Array(sides + 1);
    const sin5 = new Float64Array(sides + 1);
    const cos5 = new Float64Array(sides + 1);
    for (let s = 0; s <= sides; s++) {
        const angle = s === sides ? 0 : s / sides * TAU;
        cos[s] = Math.cos(angle);
        sin[s] = Math.sin(angle);
        uFrac[s] = s / sides * TAU;
        sin3[s] = Math.sin(angle * 3);
        cos3[s] = Math.cos(angle * 3);
        sin5[s] = Math.sin(angle * 5);
        cos5[s] = Math.cos(angle * 5);
    }
    entry = { cos, sin, uFrac, sin3, cos3, sin5, cos5 };
    CIRCLE_CACHE.set(sides, entry);
    return entry;
}

// Zero-allocation variable-radius, slightly eccentric closed axis writer.
// Accepts flat xyz array (length = count * 3) and flat radii array (length = count).
function forestAxisFlat(writer, pts, count, radii, sides, seed, t0, t1, t2) {
    const stride = sides + 1;
    const first = writer.vertCount;
    const indexStart = writer.idxCount;
    writer.ensureVerts(count * stride + 2);
    writer.ensureIndices((count - 1) * sides * 6 + sides * 6);
    const pos = writer.positions, col = writer.colors, uv = writer.uvs, idx = writer.indices;
    const circle = unitCircle(sides);
    const cCos = circle.cos, cSin = circle.sin, cU = circle.uFrac;
    const cS3 = circle.sin3, cC3 = circle.cos3, cS5 = circle.sin5, cC5 = circle.cos5;
    const sinSeed = Math.sin(seed), cosSeed = Math.cos(seed);
    const yScale = 1 + .08 * sinSeed;
    const r0 = radii[0], uOffset = seed * .117;
    let distance = 0;
    let ax = 0, ay = 0, az = 0, hasAxis = false;
    let v = first, ic = indexStart;
    for (let row = 0; row < count; row++) {
        const pPrev = (row > 0 ? row - 1 : 0) * 3;
        const pNext = (row < count - 1 ? row + 1 : count - 1) * 3;
        let tx = pts[pNext] - pts[pPrev];
        let ty = pts[pNext + 1] - pts[pPrev + 1];
        let tz = pts[pNext + 2] - pts[pPrev + 2];
        const invT = 1 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
        tx *= invT; ty *= invT; tz *= invT;
        if (!hasAxis) {
            if (Math.abs(ty) > .9) { ax = 0; ay = 0; az = 1; }
            else { ax = 0; ay = 1; az = 0; }
            hasAxis = true;
        }
        const dot = ax * tx + ay * ty + az * tz;
        ax -= tx * dot; ay -= ty * dot; az -= tz * dot;
        const invA = 1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
        ax *= invA; ay *= invA; az *= invA;
        let ox = ty * az - tz * ay, oy = tz * ax - tx * az, oz = tx * ay - ty * ax;
        const invO = 1 / (Math.sqrt(ox * ox + oy * oy + oz * oz) || 1);
        ox *= invO; oy *= invO; oz *= invO;
        const pCur = row * 3;
        const cx = pts[pCur], cy = pts[pCur + 1], cz = pts[pCur + 2];
        if (row) {
            const pLast = pCur - 3;
            const ddx = cx - pts[pLast], ddy = cy - pts[pLast + 1], ddz = cz - pts[pLast + 2];
            distance += Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
        }
        const rad = radii[row];
        const radOther = rad * yScale;
        const rowSeed5 = -seed * .7 + row * .35;
        const sinR5 = Math.sin(rowSeed5), cosR5 = Math.cos(rowSeed5);
        const prevRowBase = first + (row - 1) * stride;
        for (let side = 0; side <= sides; side++) {
            const irregular = 1 + .10 * (cS3[side] * cosSeed + cC3[side] * sinSeed)
                + .055 * (cS5[side] * cosR5 + cC5[side] * sinR5);
            const rA = cCos[side] * rad * irregular;
            const rO = cSin[side] * radOther;
            const px = cx + ax * rA + ox * rO;
            const py = cy + ay * rA + oy * rO;
            const pz = cz + az * rA + oz * rO;
            const p3 = v * 3, p2 = v * 2;
            pos[p3] = px; pos[p3 + 1] = py; pos[p3 + 2] = pz;
            // Inline bilinear value noise for bark weathering (zero function call overhead).
            const nx = px * 1.3 + seed, ny = py * .55 + pz * .7;
            const ix = Math.floor(nx), iy = Math.floor(ny);
            const fx = nx - ix, fy = ny - iy;
            const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
            let h00 = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
            h00 = Math.imul(h00 ^ (h00 >>> 13), 1274126177);
            const n00 = ((h00 ^ (h00 >>> 16)) >>> 0) * 2.3283064365386963e-10;
            let h10 = Math.imul(ix + 1, 374761393) + Math.imul(iy, 668265263);
            h10 = Math.imul(h10 ^ (h10 >>> 13), 1274126177);
            const n10 = ((h10 ^ (h10 >>> 16)) >>> 0) * 2.3283064365386963e-10;
            let h01 = Math.imul(ix, 374761393) + Math.imul(iy + 1, 668265263);
            h01 = Math.imul(h01 ^ (h01 >>> 13), 1274126177);
            const n01 = ((h01 ^ (h01 >>> 16)) >>> 0) * 2.3283064365386963e-10;
            let h11 = Math.imul(ix + 1, 374761393) + Math.imul(iy + 1, 668265263);
            h11 = Math.imul(h11 ^ (h11 >>> 13), 1274126177);
            const n11 = ((h11 ^ (h11 >>> 16)) >>> 0) * 2.3283064365386963e-10;
            const na = n00 + (n10 - n00) * sx, nb = n01 + (n11 - n01) * sx;
            const weather = .80 + .14 * (na + (nb - na) * sy);
            col[p3] = t0 * weather; col[p3 + 1] = t1 * weather; col[p3 + 2] = t2 * weather;
            uv[p2] = cU[side] * r0 + uOffset; uv[p2 + 1] = distance;
            v++;
            if (row && side < sides) {
                const a = prevRowBase + side, b = a + 1;
                idx[ic++] = a; idx[ic++] = b; idx[ic++] = b + stride;
                idx[ic++] = a; idx[ic++] = b + stride; idx[ic++] = a + stride;
            }
        }
    }
    const c0 = v++;
    {
        const p3 = c0 * 3, p2 = c0 * 2;
        pos[p3] = pts[0]; pos[p3 + 1] = pts[1]; pos[p3 + 2] = pts[2];
        col[p3] = t0; col[p3 + 1] = t1; col[p3 + 2] = t2;
        uv[p2] = .5 + uOffset; uv[p2 + 1] = 0;
        for (let side = 0; side < sides; side++) {
            const a = first + side;
            idx[ic++] = c0; idx[ic++] = a + 1; idx[ic++] = a;
        }
    }
    const c1 = v++;
    {
        const lastOff = (count - 1) * 3;
        const p3 = c1 * 3, p2 = c1 * 2;
        pos[p3] = pts[lastOff]; pos[p3 + 1] = pts[lastOff + 1]; pos[p3 + 2] = pts[lastOff + 2];
        col[p3] = t0; col[p3 + 1] = t1; col[p3 + 2] = t2;
        uv[p2] = .5 + uOffset; uv[p2 + 1] = distance;
        const endBase = first + (count - 1) * stride;
        for (let side = 0; side < sides; side++) {
            const a = endBase + side;
            idx[ic++] = c1; idx[ic++] = a; idx[ic++] = a + 1;
        }
    }
    writer.vertCount = v;
    writer.idxCount = ic;
    return {
        first, count: v - first, indexStart, rings: count, sides,
        indexCount: ic - indexStart, centers: [c0, c1]
    };
}

// Work on the trunk's existing rings before normals/bounds are computed. The
// butt swells into uneven flutes; damp bark stays darkest in their hollows.
function finishTrunkBase(wood, part, centers, radius, seed, treeHeight) {
    const { sides, rings, first } = part;
    const { positions, colors } = wood;
    for (let row = 0; row < rings; row++) {
        const height = row * treeHeight / (rings - 1);
        const flare = Math.exp(-height / (radius * 2.8));
        if (flare < .005) break;
        for (let side = 0; side <= sides; side++) {
            const a = TAU * (side % sides) / sides;
            const rib = .5 + .5 * Math.cos(a * 3 + seed + .6 * Math.sin(a * 2 + seed));
            const i = 3 * (first + row * (sides + 1) + side);
            const swell = flare * (.06 + .46 * rib * rib);
            positions[i] += (positions[i] - centers[3 * row]) * swell;
            positions[i + 2] += (positions[i + 2] - centers[3 * row + 2]) * swell;
            const damp = flare * (.4 + .6 * (1 - rib));
            colors[i] *= 1 - .48 * damp;
            colors[i + 1] *= 1 - .20 * damp;
            colors[i + 2] *= 1 - .53 * damp;
        }
    }
}

function forestDistance(x, z) {
    return Math.hypot(Math.max(0, Math.abs(x) - 8), Math.max(0, Math.abs(z + 20) - 25));
}

function clearRoofY(x, y, z) {
    return (x > -10 && x < 10 && z > -47 && z < 7 && y < 13.6) ? 13.6 : y;
}

// Per-build staging buffers sized for the largest layer (285,120 near leaves)
// so addTree writes zero temporary cell arrays, each InstancedMesh allocates
// its exact final Float32Array once, and staging memory is freed on return.
const MAX_LAYER_LEAVES = 300000;

// Scratch buffers for forest tree generation (module-scoped, reused across calls).
const _trunkPts = new Float64Array(16 * 3);
const _trunkRad = new Float64Array(16);
const _rootPts = new Float64Array(4 * 3);
const _rootRad = new Float64Array(4);
const _branchPts = new Float64Array(12 * 3);
const _branchRad = new Float64Array(12);
const _forkPts = new Float64Array(3 * 3);
const _forkRad = new Float64Array(3);
const _twigPts = new Float64Array(3 * 3);
const _twigRad = new Float64Array(3);
const _snagPts = new Float64Array(3 * 3);
const _snagRad = new Float64Array(3);
const _spurPts = new Float64Array(2 * 3);
const _spurRad = new Float64Array(2);

function buildForest({ ownGeometry, ownMaterial, solid, register, section }) {
    const bark = ownMaterial(makeForestBarkMaterial());
    const foliage = ownMaterial(createBotanicalLeafMaterial());
    foliage.name = 'Forest foliage / shared opaque photographed cuticle';
    foliage.color.setHex(0x9cad7c);
    const farFoliage = ownMaterial(foliage.clone());
    farFoliage.name = 'Far forest foliage / diffuse-only opaque PBR';
    farFoliage.normalMap = null;
    farFoliage.roughnessMap = null;
    farFoliage.roughness = .62;
    // One center ridge ring keeps each instanced blade a closed 8-triangle solid.
    const leafShapes = [
        ownGeometry(leafGeometry(.128, .23, 617, 1, false)),
        ownGeometry(leafGeometry(.132, .24, 811, 1, false)),
        ownGeometry(leafGeometry(.105, .23, 953, 1, false))
    ];
    const leafMeta = leafShapes.map(geom => {
        const box = geom.boundingBox;
        const sph = geom.boundingSphere;
        return {
            length: geom.userData.botanical.length,
            bcx: (box.min.x + box.max.x) * .5,
            bcy: (box.min.y + box.max.y) * .5,
            bcz: (box.min.z + box.max.z) * .5,
            bex: (box.max.x - box.min.x) * .5,
            bey: (box.max.y - box.min.y) * .5,
            bez: (box.max.z - box.min.z) * .5,
            scx: sph.center.x, scy: sph.center.y, scz: sph.center.z,
            sr: sph.radius
        };
    });
    // A second generation of trees grows in the light below the mature crowns.
    // Share the middle band's wood sectors and leaf cells; no extra shadow pass.
    const saplingCount = 72;
    const layers = [
        { name: 'near', count: 32, min: 3.4, max: 7.4, sectors: 8, shadow: true, cell: [12, 10, 12] },
        { name: 'middle', count: 88, min: 10, max: 27, sectors: 8, shadow: false, cell: [20, 12, 20] },
        { name: 'far', count: 160, min: 28, max: 55, sectors: 12, shadow: false, cell: [32, 16, 32] }
    ];
    const trees = [], chunks = [], rootContacts = [];
    const architectures = ['spreading', 'forked', 'upright', 'crooked'];
    const stageMats = new Float32Array(MAX_LAYER_LEAVES * 16);
    const stageCols = new Float32Array(MAX_LAYER_LEAVES * 3);
    const stageCell = new Uint16Array(MAX_LAYER_LEAVES);

    function addTree(x, z, layer, ordinal, chunk, crownMap, cells, layerState, cellSize, meta) {
        const seed = 80123 + layer * 13037 + ordinal * 977;
        let rng = seed >>> 0;
        const random = () => {
            rng = (rng + 0x6d2b79f5) | 0;
            let n = Math.imul(rng ^ (rng >>> 15), rng | 1);
            n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
            return ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
        };
        const architecture = ordinal % architectures.length;
        const sapling = layer === 1 && ordinal >= layers[layer].count;
        const snag = !sapling && (ordinal + layer * 3) % 13 === 6;
        const ground = getWoodlandGroundHeight(x, z);
        const bx = x, by = ground - .065, bz = z;
        const height = sapling ? 3.2 + random() * 6.5 : (layer === 0 ? 21 : 18) + random() * (layer === 0 ? 8 : 15);
        const radius = sapling ? height * (.015 + random() * .008)
            : layer === 0 ? .48 + random() * .39 : layer === 1 ? .29 + random() * .34 : .18 + random() * .30;
        const lean = sapling ? height * .32 : 5.8;
        let leanX = (random() - .5) * lean, leanZ = (random() - .5) * lean;
        if (architecture === 3) { leanX *= 1.55; leanZ *= 1.55; }
        const reach = (sapling ? 1.2 + height * .28 : layer === 0 ? 9.5 : layer === 1 ? 6.6 : 5.7)
            * (.88 + random() * .28) * (architecture === 2 ? .80 : 1);
        const treeHeight = snag ? height * .65 : height;
        const tree = {
            id: trees.length, layer: layers[layer].name, architecture: architectures[architecture],
            sapling, snag, root: [bx, by, bz], height: treeHeight, radius,
            lean: [leanX, 0, leanZ], crownRadius: reach, chunk: chunk.id,
            leafStart: chunk.leafCount, leafCount: 0, contacts: [], parts: []
        };
        trees.push(tree);
        const wood = chunk.wood;
        function axis(pts, count, rads, sides, t0 = 1, t1 = 1, t2 = 1) {
            const part = forestAxisFlat(wood, pts, count, rads, sides, seed + tree.parts.length * 2.713, t0, t1, t2);
            tree.parts.push(part);
            return part;
        }
        const segments = layer === 0 ? 13 : layer === 1 ? 9 : 6;
        const trunkCount = segments + 1;
        const sinSeed = Math.sin(seed), cosSeed = Math.cos(seed);
        for (let row = 0; row <= segments; row++) {
            const t = row / segments;
            const dogleg = Math.sin(t * Math.PI * (architecture === 3 ? 2 : 1));
            const o = row * 3;
            _trunkPts[o] = bx + leanX * t * t + sinSeed * dogleg * .48;
            _trunkPts[o + 1] = by + treeHeight * t;
            _trunkPts[o + 2] = bz + leanZ * t * t + cosSeed * dogleg * .39;
            _trunkRad[row] = radius * (.085 + .915 * Math.pow(1 - t, .9)) * (1 + .38 * Math.exp(-t * 22));
        }
        const trunkSides = layer === 0 ? 12 : layer === 1 ? 9 : 6;
        const tr0 = snag ? 1.06 : .89 + random() * .12;
        const tr1 = snag ? 1.01 : .96;
        const tr2 = snag ? .92 : .87;
        const trunkPart = axis(_trunkPts, trunkCount, _trunkRad, trunkSides, tr0, tr1, tr2);
        if (layer < 2 && !sapling) finishTrunkBase(wood, trunkPart, _trunkPts, radius, seed, treeHeight);
        tree.contacts.push({ point: [bx, by, bz], vertex: trunkPart.centers[0], embed: .065 });

        const rootCount = layer === 0 ? 5 + ordinal % 3 : layer === 1 && !sapling ? 3 : 0;
        for (let root = 0; root < rootCount; root++) {
            const angle = root / rootCount * TAU + random() * .55;
            const ox = Math.cos(angle), oz = Math.sin(angle);
            const length = radius * (2.8 + random() * 1.8);
            _rootPts[0] = bx; _rootPts[1] = by + .85 + random() * .65; _rootPts[2] = bz;
            for (let node = 1; node <= 3; node++) {
                const t = node / 3;
                const px = bx + ox * length * t;
                const pz = bz + oz * length * t;
                const o = node * 3;
                _rootPts[o] = px;
                _rootPts[o + 1] = getWoodlandGroundHeight(px, pz) - .045 + .28 * (1 - t) * (1 - t);
                _rootPts[o + 2] = pz;
            }
            _rootRad[0] = radius * .43; _rootRad[1] = radius * .35; _rootRad[2] = radius * .18; _rootRad[3] = .026;
            const part = axis(_rootPts, 4, _rootRad, layer === 0 ? 6 : 4, .73, .79, .60);
            tree.contacts.push({ point: [_rootPts[9], _rootPts[10], _rootPts[11]], vertex: part.centers[1], embed: .045 });
        }

        if (snag) {
            const snagBranches = 4 + (ordinal % 3);
            for (let b = 0; b < snagBranches; b++) {
                const st = .28 + random() * .61;
                const seg = Math.min(segments - 1, Math.floor(st * segments));
                const frac = st * segments - seg;
                const s0 = seg * 3, s1 = s0 + 3;
                const sx = _trunkPts[s0] + (_trunkPts[s1] - _trunkPts[s0]) * frac;
                const sy = _trunkPts[s0 + 1] + (_trunkPts[s1 + 1] - _trunkPts[s0 + 1]) * frac;
                const sz = _trunkPts[s0 + 2] + (_trunkPts[s1 + 2] - _trunkPts[s0 + 2]) * frac;
                const angle = random() * TAU;
                const rDist = 1 + random() * 2.8;
                const tx = sx + Math.cos(angle) * rDist;
                const tz = sz + Math.sin(angle) * rDist;
                const ty = clearRoofY(tx, sy - .4 + random() * 2.1, tz);
                _snagPts[0] = sx; _snagPts[1] = sy; _snagPts[2] = sz;
                _snagPts[3] = sx + (tx - sx) * .51;
                _snagPts[4] = sy + (ty - sy) * .51 - .25;
                _snagPts[5] = sz + (tz - sz) * .51;
                _snagPts[6] = tx; _snagPts[7] = ty; _snagPts[8] = tz;
                _snagRad[0] = radius * .36; _snagRad[1] = radius * .19; _snagRad[2] = .023 + random() * .028;
                axis(_snagPts, 3, _snagRad, layer === 0 ? 6 : 4, 1.12, 1.07, .98);
            }
            const topOff = segments * 3;
            const topX = _trunkPts[topOff], topY = _trunkPts[topOff + 1], topZ = _trunkPts[topOff + 2];
            for (let spur = 0; spur < 3; spur++) {
                const sx = topX + (random() - .5) * .10;
                const sy = topY - .20;
                const sz = topZ + (random() - .5) * .10;
                _spurPts[0] = sx; _spurPts[1] = sy; _spurPts[2] = sz;
                _spurPts[3] = sx + (random() - .5) * .19;
                _spurPts[4] = sy + .25 + random() * .55;
                _spurPts[5] = sz + (random() - .5) * .19;
                _spurRad[0] = radius * .055; _spurRad[1] = .003;
                axis(_spurPts, 2, _spurRad, 3, 1.13, 1.08, .96);
            }
        } else {
            const limbCount = layer === 0 ? 10 + ordinal % 3 : layer === 1 ? 7 + ordinal % 3 : 4 + ordinal % 3;
            const branchSegs = layer === 0 ? 10 : layer === 1 ? 7 : 4;
            const branchSides = layer === 0 ? 8 : layer === 1 ? 6 : 4;
            const forks = sapling ? 4 : layer === 0 ? 8 : layer === 1 ? 5 : 3;
            const forkSides = layer === 0 ? 5 : 3;
            const forkR0 = sapling ? .024 : layer === 0 ? .050 : .033;
            const shoots = sapling ? 3 : layer === 0 ? 6 : layer === 1 ? 4 : 3;
            const nodes = sapling ? 12 : layer === 0 ? 18 : layer === 1 ? 14 : 8;
            if (layerState.count + limbCount * forks * shoots * nodes > MAX_LAYER_LEAVES) {
                throw new RangeError(`Forest ${layers[layer].name} foliage exceeds its staging capacity`);
            }
            // Lower boughs survive on these young trees. Shorter forks and broader
            // shade leaves produce overlapping sprays rather than a miniature pole.
            const crownBase = sapling ? .13 + .035 * architecture : .42;
            const forkScale = sapling ? .52 : 1;
            const bladeWidth = sapling ? 1.35 : 1;
            const archSizeScale = architecture === 2 ? .88 : 1;
            const archShade = sapling ? .92 + .16 * sinSeed : .81 + architecture * .035;
            const phase = random() * TAU;
            const invCellX = 1 / cellSize[0], invCellY = 1 / cellSize[1], invCellZ = 1 / cellSize[2];
            const metaLenHalf = meta.length * .5;
            const bcx = meta.bcx, bcy = meta.bcy, bcz = meta.bcz;
            const bex = meta.bex, bey = meta.bey, bez = meta.bez;
            let lastPacked = -1, lastCellId = 0, lastCellObj = null;
            let stageIdx = layerState.count;

            for (let limb = 0; limb < limbCount; limb++) {
                const fraction = limb / limbCount;
                const t = crownBase + fraction * (sapling ? .83 - crownBase : .45) + (random() - .5) * .04;
                const seg = Math.min(segments - 1, Math.floor(t * segments));
                const frac = t * segments - seg;
                const s0 = seg * 3, s1 = s0 + 3;
                const sx = _trunkPts[s0] + (_trunkPts[s1] - _trunkPts[s0]) * frac;
                const sy = _trunkPts[s0 + 1] + (_trunkPts[s1 + 1] - _trunkPts[s0 + 1]) * frac;
                const sz = _trunkPts[s0 + 2] + (_trunkPts[s1 + 2] - _trunkPts[s0 + 2]) * frac;
                let angle = phase + limb * 2.39996 + (random() - .5) * .85;
                if (limb < 2 && layer === 0) angle = Math.atan2(z + 20, x) + (random() - .5) * 1.5;
                let span = reach * (.90 - fraction * .45) * (.86 + random() * .27);
                if (layer === 0 && (limb === 2 || limb === 3 || limb === 5 || limb === 7 || limb === 9)) {
                    const targetX = (random() - .5) * 7;
                    const targetZ = THREE.MathUtils.clamp(z + (random() - .5) * 15, -40, 0);
                    angle = Math.atan2(targetZ - sz, targetX - sx);
                    span = Math.hypot(targetX - sx, targetZ - sz);
                }
                const outX = Math.cos(angle), outZ = Math.sin(angle);
                const latX = -outZ, latZ = outX;
                const forked = architecture === 1 && limb < 3;
                const rise = forked ? height * .31 : height * (.16 + random() * .065);
                const latShift = (random() - .5) * span * .42;
                const ex = sx + outX * span + latX * latShift;
                const ez = sz + outZ * span + latZ * latShift;
                const ey = clearRoofY(ex, sy + rise, ez);
                const c1x = sx + outX * span * .28 + latX * span * .11;
                const c1z = sz + outZ * span * .28 + latZ * span * .11;
                const c1y = clearRoofY(c1x, sy + rise * .34, c1z);
                const c2x = sx + (ex - sx) * .69 - latX * span * .10;
                const c2z = sz + (ez - sz) * .69 - latZ * span * .10;
                const c2y = clearRoofY(c2x, sy + (ey - sy) * .69 + rise * .20, c2z);
                const branchRadius = radius * (forked ? .65 : .48) * (1 - fraction * .65);
                for (let i = 0; i <= branchSegs; i++) {
                    const u = i / branchSegs, iu = 1 - u;
                    const w0 = iu * iu * iu, w1 = 3 * iu * iu * u, w2 = 3 * iu * u * u, w3 = u * u * u;
                    const px = w0 * sx + w1 * c1x + w2 * c2x + w3 * ex;
                    const pz = w0 * sz + w1 * c1z + w2 * c2z + w3 * ez;
                    const py = clearRoofY(px, w0 * sy + w1 * c1y + w2 * c2y + w3 * ey, pz);
                    const o = i * 3;
                    _branchPts[o] = px; _branchPts[o + 1] = py; _branchPts[o + 2] = pz;
                    _branchRad[i] = branchRadius + (.016 - branchRadius) * u;
                }
                axis(_branchPts, branchSegs + 1, _branchRad, branchSides, 1, 1, 1);

                for (let fork = 0; fork < forks; fork++) {
                    const ft = .20 + fork / (forks - 1) * .78;
                    const fSeg = Math.min(branchSegs - 1, Math.floor(ft * branchSegs));
                    const fFrac = ft * branchSegs - fSeg;
                    const fo0 = fSeg * 3, fo1 = fo0 + 3;
                    const fax = _branchPts[fo0] + (_branchPts[fo1] - _branchPts[fo0]) * fFrac;
                    const fay = _branchPts[fo0 + 1] + (_branchPts[fo1 + 1] - _branchPts[fo0 + 1]) * fFrac;
                    const faz = _branchPts[fo0 + 2] + (_branchPts[fo1 + 2] - _branchPts[fo0 + 2]) * fFrac;
                    const sign = fork % 2 ? 1 : -1;
                    const outDist = (.70 + random() * 1.2) * forkScale;
                    const latDist = sign * (.70 + random() * 2.15) * forkScale;
                    const ftx = fax + outX * outDist + latX * latDist;
                    const ftz = faz + outZ * outDist + latZ * latDist;
                    const fty = clearRoofY(ftx, fay - .9 + random() * 3.1, ftz);
                    const fmx = fax + (ftx - fax) * .48;
                    const fmz = faz + (ftz - faz) * .48;
                    const fmy = clearRoofY(fmx, fay + (fty - fay) * .48 + .23, fmz);
                    _forkPts[0] = fax; _forkPts[1] = fay; _forkPts[2] = faz;
                    _forkPts[3] = fmx; _forkPts[4] = fmy; _forkPts[5] = fmz;
                    _forkPts[6] = ftx; _forkPts[7] = fty; _forkPts[8] = ftz;
                    _forkRad[0] = forkR0; _forkRad[1] = .026; _forkRad[2] = .005;
                    axis(_forkPts, 3, _forkRad, forkSides, 1, 1, 1);

                    for (let shoot = 0; shoot < shoots; shoot++) {
                        const sht = .18 + shoot / (shoots - 1) * .80;
                        const shSeg = sht < .5 ? 0 : 1;
                        const shFrac = sht * 2 - shSeg;
                        const so0 = shSeg * 3, so1 = so0 + 3;
                        const rx = _forkPts[so0] + (_forkPts[so1] - _forkPts[so0]) * shFrac;
                        const ry = _forkPts[so0 + 1] + (_forkPts[so1 + 1] - _forkPts[so0 + 1]) * shFrac;
                        const rz = _forkPts[so0 + 2] + (_forkPts[so1 + 2] - _forkPts[so0 + 2]) * shFrac;
                        const heading = angle + sign * .65 + (shoot - 1) * 1.33 + (random() - .5) * .6;
                        const shAlx = Math.cos(heading), shAlz = Math.sin(heading);
                        const shAcx = -shAlz, shAcz = shAlx;
                        const twLen = .83 + random() * .74;
                        const twx = rx + shAlx * twLen;
                        const twz = rz + shAlz * twLen;
                        const twy = clearRoofY(twx, ry - .52 + random() * .91, twz);
                        const tmx = rx + (twx - rx) * .54;
                        const tmz = rz + (twz - rz) * .54;
                        const tmy = clearRoofY(tmx, ry + (twy - ry) * .54 + .16, tmz);
                        _twigPts[0] = rx; _twigPts[1] = ry; _twigPts[2] = rz;
                        _twigPts[3] = tmx; _twigPts[4] = tmy; _twigPts[5] = tmz;
                        _twigPts[6] = twx; _twigPts[7] = twy; _twigPts[8] = twz;
                        _twigRad[0] = .009; _twigRad[1] = .005; _twigRad[2] = .0015;
                        axis(_twigPts, 3, _twigRad, 3, 1, 1, 1);

                        const dx0 = tmx - rx, dy0 = tmy - ry, dz0 = tmz - rz;
                        const dx1 = twx - tmx, dy1 = twy - tmy, dz1 = twz - tmz;
                        const invNodes = .91 / nodes;
                        for (let node = 0; node < nodes; node++) {
                            let n;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r0 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r1 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r2 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r3 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r4 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r5 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r6 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r7 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;
                            rng = (rng + 0x6d2b79f5) | 0; n = Math.imul(rng ^ (rng >>> 15), rng | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                            const r8 = ((n ^ (n >>> 14)) >>> 0) * 2.3283064365386963e-10;

                            const nt = .055 + (node + r0 * .45) * invNodes;
                            let px, py, pz;
                            if (nt < .5) {
                                const f = nt * 2;
                                px = rx + dx0 * f; py = ry + dy0 * f; pz = rz + dz0 * f;
                            } else {
                                const f = nt * 2 - 1;
                                px = tmx + dx1 * f; py = tmy + dy1 * f; pz = tmz + dz1 * f;
                            }
                            const sideSign = (node & 1) ? -1 : 1;
                            const alBias = -.10 + r1 * .95;
                            const ddx = shAcx * sideSign + shAlx * alBias;
                            const ddy = -.7 + r2 * 1.3;
                            const ddz = shAcz * sideSign + shAlz * alBias;
                            const invD = 1 / Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
                            const alx = ddx * invD, aly = ddy * invD, alz = ddz * invD;
                            let lnx = -alx * aly, lny = 1 - aly * aly, lnz = -alz * aly;
                            let nLenSq = lnx * lnx + lny * lny + lnz * lnz;
                            if (nLenSq < .001) {
                                if (alz > -.9 && alz < .9) {
                                    lnx = -alx * alz; lny = -aly * alz; lnz = 1 - alz * alz;
                                } else {
                                    lnx = 1 - alx * alx; lny = -aly * alx; lnz = -alz * alx;
                                }
                                nLenSq = lnx * lnx + lny * lny + lnz * lnz;
                            }
                            const invN = 1 / Math.sqrt(nLenSq);
                            lnx *= invN; lny *= invN; lnz *= invN;
                            let lacx = aly * lnz - alz * lny;
                            let lacy = alz * lnx - alx * lnz;
                            let lacz = alx * lny - aly * lnx;
                            const invAc = 1 / Math.sqrt(lacx * lacx + lacy * lacy + lacz * lacz);
                            lacx *= invAc; lacy *= invAc; lacz *= invAc;

                            const size = (.82 + r3 * .36) * archSizeScale;
                            const roll = (r4 - .5) * 1.25;
                            const cosR = Math.cos(roll), sinR = Math.sin(roll);
                            const lsx = size * (.74 + r5 * .48) * bladeWidth;
                            const m0 = (lacx * cosR - lnx * sinR) * lsx;
                            const m1 = (lacy * cosR - lny * sinR) * lsx;
                            const m2 = (lacz * cosR - lnz * sinR) * lsx;
                            const m4 = alx * size, m5 = aly * size, m6 = alz * size;
                            const m8 = (lacx * sinR + lnx * cosR) * size;
                            const m9 = (lacy * sinR + lny * cosR) * size;
                            const m10 = (lacz * sinR + lnz * cosR) * size;
                            const halfL = metaLenHalf * size;
                            const ltx = px + alx * halfL;
                            const lty = py + aly * halfL;
                            const ltz = pz + alz * halfL;

                            const ix = Math.floor(ltx * invCellX);
                            const iy = Math.floor(lty * invCellY);
                            const iz = Math.floor(ltz * invCellZ);
                            const packed = ((ix + 512) << 20) | ((iy + 512) << 10) | (iz + 512);
                            let cellId, cell;
                            if (packed === lastPacked) {
                                cellId = lastCellId;
                                cell = lastCellObj;
                            } else {
                                cellId = crownMap.get(packed);
                                if (cellId === undefined) {
                                    cellId = cells.length;
                                    crownMap.set(packed, cellId);
                                    cell = {
                                        index: [ix, iy, iz], count: 0, cursor: 0,
                                        minX: Infinity, minY: Infinity, minZ: Infinity,
                                        maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity,
                                        mats: null, cols: null
                                    };
                                    cells.push(cell);
                                } else {
                                    cell = cells[cellId];
                                }
                                lastPacked = packed;
                                lastCellId = cellId;
                                lastCellObj = cell;
                            }
                            cell.count++;
                            stageCell[stageIdx] = cellId;
                            const mo = stageIdx << 4;
                            stageMats[mo] = m0; stageMats[mo + 1] = m1; stageMats[mo + 2] = m2; stageMats[mo + 3] = 0;
                            stageMats[mo + 4] = m4; stageMats[mo + 5] = m5; stageMats[mo + 6] = m6; stageMats[mo + 7] = 0;
                            stageMats[mo + 8] = m8; stageMats[mo + 9] = m9; stageMats[mo + 10] = m10; stageMats[mo + 11] = 0;
                            stageMats[mo + 12] = ltx; stageMats[mo + 13] = lty; stageMats[mo + 14] = ltz; stageMats[mo + 15] = 1;

                            const tintVal = (.82 + r6 * .18) * archShade * (node > nodes - 3 ? 1.055 : 1);
                            const co = stageIdx * 3;
                            stageCols[co] = tintVal * (.96 + r7 * .04);
                            stageCols[co + 1] = tintVal;
                            stageCols[co + 2] = tintVal * (.87 + r8 * .09);
                            stageIdx++;

                            const wcx = m0 * bcx + m4 * bcy + m8 * bcz + ltx;
                            const wcy = m1 * bcx + m5 * bcy + m9 * bcz + lty;
                            const wcz = m2 * bcx + m6 * bcy + m10 * bcz + ltz;
                            const wex = (m0 < 0 ? -m0 : m0) * bex + (m4 < 0 ? -m4 : m4) * bey + (m8 < 0 ? -m8 : m8) * bez;
                            const wey = (m1 < 0 ? -m1 : m1) * bex + (m5 < 0 ? -m5 : m5) * bey + (m9 < 0 ? -m9 : m9) * bez;
                            const wez = (m2 < 0 ? -m2 : m2) * bex + (m6 < 0 ? -m6 : m6) * bey + (m10 < 0 ? -m10 : m10) * bez;
                            if (wcx - wex < cell.minX) cell.minX = wcx - wex;
                            if (wcx + wex > cell.maxX) cell.maxX = wcx + wex;
                            if (wcy - wey < cell.minY) cell.minY = wcy - wey;
                            if (wcy + wey > cell.maxY) cell.maxY = wcy + wey;
                            if (wcz - wez < cell.minZ) cell.minZ = wcz - wez;
                            if (wcz + wez > cell.maxZ) cell.maxZ = wcz + wez;
                            chunk.leafCount++;
                        }
                    }
                }
                if (!sapling && limb < 2 && layer < 2) {
                    const rt = .22 + limb * .09;
                    const rSeg = Math.min(segments - 1, Math.floor(rt * segments));
                    const rFrac = rt * segments - rSeg;
                    const ro0 = rSeg * 3, ro1 = ro0 + 3;
                    const rx = _trunkPts[ro0] + (_trunkPts[ro1] - _trunkPts[ro0]) * rFrac;
                    const ry = _trunkPts[ro0 + 1] + (_trunkPts[ro1 + 1] - _trunkPts[ro0 + 1]) * rFrac;
                    const rz = _trunkPts[ro0 + 2] + (_trunkPts[ro1 + 2] - _trunkPts[ro0 + 2]) * rFrac;
                    // A shaded-out limb leaves a short, blunt elbow, not a spike.
                    const d = radius * (1.7 + random() * 1.45);
                    const tx = rx + outX * d, ty = ry + d * (.16 + .27 * sinSeed), tz = rz + outZ * d;
                    if (Math.abs(tx) > 10 || tz < -47 || tz > 7) {
                        _snagPts[0] = rx; _snagPts[1] = ry; _snagPts[2] = rz;
                        _snagPts[3] = rx + (tx - rx) * .6; _snagPts[4] = ry + d * .33; _snagPts[5] = rz + (tz - rz) * .6;
                        _snagPts[6] = tx; _snagPts[7] = ty; _snagPts[8] = tz;
                        _snagRad[0] = radius * .32; _snagRad[1] = radius * .20; _snagRad[2] = radius * .12;
                        axis(_snagPts, 3, _snagRad, 5, 1.08, 1.04, .95);
                    }
                }
            }
            layerState.count = stageIdx;
        }
        tree.leafCount = chunk.leafCount - tree.leafStart;
        for (const contact of tree.contacts) rootContacts.push({ ...contact, tree: tree.id, chunk: chunk.id });
        chunk.treeIds.push(tree.id);
    }

    for (let layer = 0; layer < layers.length; layer++) {
        const settings = layers[layer];
        const random = randomSource(52910 + layer * 3109);
        const initVerts = layer === 0 ? 48000 : layer === 1 ? 32000 : 12000;
        const sectorChunks = Array.from({ length: settings.sectors }, (_, sector) => ({
            id: `${settings.name}-${sector}`, layer: settings.name, sector,
            wood: new GeometryWriter(initVerts, initVerts * 4), leafCount: 0, treeIds: []
        }));
        const positions = [];
        if (layer === 0) {
            for (const side of [-1, 1]) for (let bay = 0; bay < 12; bay++) positions.push([
                side * (11.8 + random() * 2.8), -44 + bay * 4.30 + (random() - .5) * 2.0]);
            for (const end of [-1, 1]) for (let bay = 0; bay < 4; bay++) positions.push([
                -8 + bay * 5.2 + (random() - .5) * 2, -20 + end * (29.5 + random() * 2.5)]);
        } else {
            const target = settings.count + (layer === 1 ? saplingCount : 0);
            for (let attempt = 0; positions.length < target && attempt < 20000; attempt++) {
                const sapling = positions.length >= settings.count;
                const min = sapling ? 7.5 : settings.min, max = sapling ? 18 : settings.max;
                const x = (random() - .5) * (16 + 2 * max);
                const z = -20 + (random() - .5) * (50 + 2 * max);
                const distance = forestDistance(x, z);
                if (distance < min || distance > max || Math.abs(z) > 94) continue;
                if (sapling && trees.some(tree => Math.hypot(tree.root[0] - x, tree.root[2] - z) < 2)) continue;
                const minSep = sapling ? 2.1 : layer === 1 ? 3.5 : 4.0;
                const minSepSq = minSep * minSep;
                let tooClose = false;
                for (let k = 0; k < positions.length; k++) {
                    const dx = positions[k][0] - x, dz = positions[k][1] - z;
                    if (dx * dx + dz * dz < minSepSq) { tooClose = true; break; }
                }
                if (tooClose) continue;
                positions.push([x, z]);
            }
            if (positions.length !== target) throw new Error('Forest placement could not fill the depth band.');
        }

        const crownMap = new Map();
        const cells = [];
        const layerState = { count: 0 };
        const cellSize = settings.cell;
        const meta = leafMeta[layer];
        for (let ordinal = 0; ordinal < positions.length; ordinal++) {
            const [x, z] = positions[ordinal];
            const angle = (Math.atan2(z + 20, x) + TAU) % TAU;
            const chunk = sectorChunks[Math.floor(angle / TAU * settings.sectors)];
            addTree(x, z, layer, ordinal, chunk, crownMap, cells, layerState, cellSize, meta);
        }

        for (const chunk of sectorChunks) {
            const wood = solid(chunk.wood, bark, 'forest', `Forest ${chunk.id}: buttressed trunks and attached branches`);
            const normals = wood.geometry.attributes.normal.array;
            for (const id of chunk.treeIds) for (const part of trees[id].parts) {
                const stride = part.sides + 1;
                for (let row = 0; row < part.rings; row++) {
                    const i0 = (part.first + row * stride) * 3;
                    const i1 = i0 + part.sides * 3;
                    const nx = normals[i0] + normals[i1];
                    const ny = normals[i0 + 1] + normals[i1 + 1];
                    const nz = normals[i0 + 2] + normals[i1 + 2];
                    const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
                    normals[i0] = normals[i1] = nx * inv;
                    normals[i0 + 1] = normals[i1 + 1] = ny * inv;
                    normals[i0 + 2] = normals[i1 + 2] = nz * inv;
                }
            }
            wood.castShadow = settings.shadow;
            wood.receiveShadow = settings.shadow;
            wood.userData.forestChunk = chunk.id;
            wood.userData.forestLayer = settings.name;
            chunks.push({
                id: chunk.id, layer: settings.name, treeIds: chunk.treeIds,
                woodVertices: chunk.wood.vertCount, leaves: chunk.leafCount,
                triangles: chunk.wood.idxCount / 3 + chunk.leafCount * leafShapes[layer].index.count / 3
            });
        }

        // Allocate each cell's exact final instance buffers once, then scatter in one pass.
        const numCells = cells.length;
        for (let c = 0; c < numCells; c++) {
            const cell = cells[c];
            cell.mats = new Float32Array(cell.count * 16);
            cell.cols = new Float32Array(cell.count * 3);
            cell.cx = (cell.minX + cell.maxX) * .5;
            cell.cy = (cell.minY + cell.maxY) * .5;
            cell.cz = (cell.minZ + cell.maxZ) * .5;
            cell.maxR = 0;
        }
        const totalLeaves = layerState.count;
        const scx = meta.scx, scy = meta.scy, scz = meta.scz, sr = meta.sr;
        for (let i = 0; i < totalLeaves; i++) {
            const cell = cells[stageCell[i]];
            const k = cell.cursor++;
            const srcM = i << 4, dstM = k << 4;
            const dm = cell.mats;
            const m0 = stageMats[srcM], m1 = stageMats[srcM + 1], m2 = stageMats[srcM + 2];
            const m4 = stageMats[srcM + 4], m5 = stageMats[srcM + 5], m6 = stageMats[srcM + 6];
            const m8 = stageMats[srcM + 8], m9 = stageMats[srcM + 9], m10 = stageMats[srcM + 10];
            const m12 = stageMats[srcM + 12], m13 = stageMats[srcM + 13], m14 = stageMats[srcM + 14];
            dm[dstM] = m0; dm[dstM + 1] = m1; dm[dstM + 2] = m2; dm[dstM + 3] = 0;
            dm[dstM + 4] = m4; dm[dstM + 5] = m5; dm[dstM + 6] = m6; dm[dstM + 7] = 0;
            dm[dstM + 8] = m8; dm[dstM + 9] = m9; dm[dstM + 10] = m10; dm[dstM + 11] = 0;
            dm[dstM + 12] = m12; dm[dstM + 13] = m13; dm[dstM + 14] = m14; dm[dstM + 15] = 1;
            const srcC = i * 3, dstC = k * 3;
            const dc = cell.cols;
            dc[dstC] = stageCols[srcC]; dc[dstC + 1] = stageCols[srcC + 1]; dc[dstC + 2] = stageCols[srcC + 2];

            const sx = m0 * scx + m4 * scy + m8 * scz + m12 - cell.cx;
            const sy = m1 * scx + m5 * scy + m9 * scz + m13 - cell.cy;
            const sz = m2 * scx + m6 * scy + m10 * scz + m14 - cell.cz;
            const s0 = m0 * m0 + m1 * m1 + m2 * m2;
            const s1 = m4 * m4 + m5 * m5 + m6 * m6;
            const s2 = m8 * m8 + m9 * m9 + m10 * m10;
            const maxScaleSq = s0 > s1 ? (s0 > s2 ? s0 : s2) : (s1 > s2 ? s1 : s2);
            const r = Math.sqrt(sx * sx + sy * sy + sz * sz) + sr * Math.sqrt(maxScaleSq);
            if (r > cell.maxR) cell.maxR = r;
        }

        const leafGeom = leafShapes[layer];
        const leafMat = layer === 2 ? farFoliage : foliage;
        for (let c = 0; c < numCells; c++) {
            const cell = cells[c];
            const id = `${settings.name}-crown-${cell.index[0]},${cell.index[1]},${cell.index[2]}`;
            const mesh = new THREE.InstancedMesh(leafGeom, leafMat, 0);
            mesh.count = cell.count;
            mesh.instanceMatrix = new THREE.InstancedBufferAttribute(cell.mats, 16);
            mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.instanceColor = new THREE.InstancedBufferAttribute(cell.cols, 3);
            mesh.instanceColor.setUsage(THREE.StaticDrawUsage);
            mesh.instanceColor.needsUpdate = true;
            mesh.boundingBox = new THREE.Box3(
                new THREE.Vector3(cell.minX, cell.minY, cell.minZ),
                new THREE.Vector3(cell.maxX, cell.maxY, cell.maxZ)
            );
            mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(cell.cx, cell.cy, cell.cz), cell.maxR);
            register(mesh, 'forest', `Forest ${id}: individual closed leaves`);
            mesh.castShadow = settings.shadow;
            mesh.receiveShadow = settings.shadow;
            mesh.userData.forestChunk = id;
            mesh.userData.forestLayer = settings.name;
            mesh.userData.forestCell = { index: cell.index, size: cellSize };
        }
    }
    const stats = {
        trees: trees.length, livingTrees: trees.filter(tree => !tree.snag).length,
        snags: trees.filter(tree => tree.snag).length, leaves: trees.reduce((sum, tree) => sum + tree.leafCount, 0),
        triangles: chunks.reduce((sum, chunk) => sum + chunk.triangles, 0), drawCalls: section.children.length,
        shadowDrawCalls: section.children.filter(mesh => mesh.castShadow).length,
        layers: Object.fromEntries(layers.map(layer => [layer.name, {
            trees: trees.filter(tree => tree.layer === layer.name).length,
            triangles: chunks.filter(chunk => chunk.layer === layer.name).reduce((sum, chunk) => sum + chunk.triangles, 0),
            drawCalls: section.children.filter(mesh => mesh.userData.forestLayer === layer.name).length
        }])), budget: { triangles: 9000000, drawCalls: 256 }
    };
    section.userData.forest = { trees, chunks, rootContacts, stats };
    return stats;
}

/**
 * Adds a self-contained environment. scene should have identity world transform,
 * existing greenhouse lighting/fog, walls x=±8, ends z=-45/5, eaves y=6, ridge y=11.
 * Owns only its added group/resources. No mutation of parent fog/lights/renderer.
 * sections: forest, undergrowth, ivy, ferns, baskets, ground (visibility toggles).
 */
export function createBotanicalEnvironment(scene) {
    if (!scene || !scene.isObject3D) throw new TypeError('Botanical environment needs a Three.js scene/group.');
    const group = new THREE.Group();
    group.name = 'Solid botanical environment';
    const sections = {};
    for (const name of ['forest', 'undergrowth', 'ivy', 'ferns', 'baskets', 'ground']) {
        sections[name] = new THREE.Group();
        sections[name].name = `Botany: ${name}`;
        group.add(sections[name]);
    }
    const geometries = new Set(), materials = new Set(), meshes = [];
    const ownGeometry = geometry => (geometries.add(geometry), geometry);
    const ownMaterial = material => (materials.add(material), material);
    const leafMaterial = ownMaterial(createProceduralFoliageMaterial());
    const barkMaterial = ownMaterial(makeBarkMaterial());
    const stemMaterial = ownMaterial(new THREE.MeshStandardMaterial({
        name: 'Matte living vine stems', color: 0x626147, vertexColors: true,
        roughness: .91, metalness: 0, envMapIntensity: .4
    }));
    const earthMaterial = ownMaterial(new THREE.MeshStandardMaterial({
        name: 'Humus and basket soil', color: 0x675b43, vertexColors: true,
        roughness: 1, metalness: 0, envMapIntensity: .25
    }));
    const potMaterial = ownMaterial(new THREE.MeshStandardMaterial({
        name: 'Unglazed weathered basket clay', color: 0x806554, vertexColors: true,
        roughness: .94, metalness: 0, envMapIntensity: .45
    }));
    const ivyLeaf = ownGeometry(leafGeometry(.14, .18, 13, 7, false, true)); // 56 tris
    const frond = ownGeometry(makeFernFrond(97));

    function register(mesh, section, name) {
        mesh.name = name;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = true;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        sections[section].add(mesh);
        meshes.push(mesh);
        return mesh;
    }

    function instances(geometry, material, entries, section, name) {
        if (!entries.length) return;
        const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
        for (let i = 0; i < entries.length; i++) {
            mesh.setMatrixAt(i, entries[i].matrix);
            mesh.setColorAt(i, entries[i].color);
        }
        mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
        return register(mesh, section, name);
    }

    function solid(writer, material, section, name) {
        if (!writer.idxCount) return;
        return register(new THREE.Mesh(ownGeometry(writer.geometry(name)), material), section, name);
    }

    function fernClump(base, scale, random, entries) {
        for (let i = 0; i < 5; i++) {
            const angle = i * 2.39996 + random() * .34;
            const size = scale * (.64 + random() * .28);
            const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - .5) * .16, angle, 0, 'YXZ'));
            entries.push({ matrix: new THREE.Matrix4().compose(base, rotation,
                new THREE.Vector3(size, size * (.88 + random() * .17), size)), color: foliageTint(random) });
        }
    }

    const forest = buildForest({ ownGeometry, ownMaterial, solid, register, section: sections.forest });

    function vine(curve, random, stems, leaves, spacing = .21, scale = 1, surfaceNormal = FRONT) {
        const length = curve.getLength();
        const stemPath = curvePoints(curve, Math.max(4, Math.ceil(length * 3)));
        stems.tube(stemPath, .011, .002, 4);
        const count = Math.max(2, Math.floor(length / spacing));
        for (let node = 0; node < count; node++) {
            const t = (node + .35) / count;
            const { point, tangent } = pathFrame(stemPath, t);
            const outward = new THREE.Vector3().crossVectors(tangent, surfaceNormal);
            if (outward.lengthSq() < .01) outward.set(1, 0, 0);
            outward.normalize().multiplyScalar(node % 2 ? -1 : 1);
            const direction = outward.addScaledVector(tangent, .24);
            direction.addScaledVector(surfaceNormal, (random() - .5) * .45);
            direction.normalize();
            const end = point.clone().addScaledVector(direction, .035 * scale);
            stems.tube([point, end], .003, .0013, 3);
            leaves.push({ matrix: leafMatrix(ivyLeaf, end, direction,
                scale * (.72 + random() * .40) * (1 - t * .14), (random() - .5) * .75, surfaceNormal),
            color: foliageTint(random) });
        }
    }

    for (let bay = 0; bay < 4; bay++) {
        const random = randomSource(5600 + bay * 17);
        const z0 = -43 + bay * 12;
        const stems = new GeometryWriter(), ivy = [], ferns = [];
        for (const side of [-1, 1]) {
            const x = side * 7.52;
            const wallNormal = new THREE.Vector3(-side, 0, 0);
            const climbing = new THREE.CatmullRomCurve3([
                new THREE.Vector3(x, .04, z0 + 2), new THREE.Vector3(x - side * .12, 1.6, z0 + 2.3),
                new THREE.Vector3(x, 3.5, z0 + 1.8), new THREE.Vector3(x - side * .08, 5.70, z0 + 2.5)
            ]);
            vine(climbing, random, stems, ivy, .23, 1, wallNormal);
            const runner = new THREE.CatmullRomCurve3(Array.from({ length: 6 }, (_, i) =>
                new THREE.Vector3(side * (7.35 + Math.sin(i * 1.9) * .09),
                    5.77 + Math.sin(i * 2.1) * .065, z0 + i * 2.0)));
            vine(runner, random, stems, ivy, .27, 1.04, wallNormal);
            for (let drop = 0; drop < 2; drop++) {
                const anchor = runner.getPoint(.25 + drop * .47);
                vine(new THREE.CubicBezierCurve3(anchor,
                    anchor.clone().add(new THREE.Vector3(-side * .08, -.38, .16)),
                    anchor.clone().add(new THREE.Vector3(-side * .12, -1.2, -.15)),
                    anchor.clone().add(new THREE.Vector3(-side * .25, -1.7 - random() * .35, .12))),
                random, stems, ivy, .27, .85, wallNormal);
            }
            fernClump(new THREE.Vector3(side * 6.9, .02, z0 + 3.2), .85, random, ferns);
        }
        solid(stems, stemMaterial, 'ivy', `Interior bay ${bay}: ivy stems and attached petioles`);
        instances(ivyLeaf, leafMaterial, ivy, 'ivy', `Interior bay ${bay}: solid lobed ivy`);
        instances(frond, leafMaterial, ferns, 'ferns', `Interior bay ${bay}: five-frond edge ferns`);
    }

    const basketClay = new GeometryWriter(), basketSoil = new GeometryWriter();
    const basketStems = new GeometryWriter(), basketLeaves = [];
    const bowlProfile = [[0, -.23], [.10, -.23], [.19, -.15], [.26, -.02], [.265, .025],
        [.235, .025], [.225, -.025], [.16, -.14], [0, -.16]].map(([x, y]) => new THREE.Vector2(x, y));
    const bowl = new THREE.LatheGeometry(bowlProfile, 14);
    const soil = new THREE.CylinderGeometry(.222, .20, .028, 14);
    const spots = [[-3, -6], [3, -10], [-3, -18], [3, -26], [-3, -34]];
    spots.forEach(([x, z], index) => {
        const random = randomSource(7800 + index * 33);
        const base = new THREE.Vector3(x, 2.55, z);
        basketClay.append(bowl, new THREE.Matrix4().makeTranslation(x, base.y, z));
        basketSoil.append(soil, new THREE.Matrix4().makeTranslation(x, base.y - .045, z));
        for (let cord = 0; cord < 3; cord++) {
            const angle = cord / 3 * TAU;
            basketStems.tube([base.clone().add(new THREE.Vector3(Math.cos(angle) * .25, .02, Math.sin(angle) * .25)),
                new THREE.Vector3(x, 3, z)], .004, .004, 3, [.66, .61, .51]);
        }
        for (let strand = 0; strand < 8; strand++) {
            const angle = strand * 2.39996;
            const radial = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
            const start = base.clone().addScaledVector(radial, .05);
            start.y -= .028;
            const trail = strand < 5;
            const reach = trail ? .33 : .25;
            const end = base.clone().addScaledVector(radial, reach);
            end.y += trail ? -.55 - random() * .35 : .22 + random() * .12;
            vine(new THREE.CubicBezierCurve3(start,
                base.clone().addScaledVector(radial, .20).add(new THREE.Vector3(0, .25, 0)),
                base.clone().addScaledVector(radial, reach * 1.2).add(new THREE.Vector3(0, trail ? -.25 : .27, 0)), end),
            random, basketStems, basketLeaves, .12, .90, radial);
        }
    });
    bowl.dispose();
    soil.dispose();
    solid(basketClay, potMaterial, 'baskets', 'Five hollow terracotta hanging bowls');
    solid(basketSoil, earthMaterial, 'baskets', 'Hanging basket soil');
    solid(basketStems, stemMaterial, 'baskets', 'Basket suspension cords and rooted trailing vines');
    instances(ivyLeaf, leafMaterial, basketLeaves, 'baskets', 'Attached basket foliage');

    const ground = new GeometryWriter(512, 2400);
    for (const [x0, x1, z0, z1] of [[-64, -8, -96, 56], [8, 64, -96, 56], [-8, 8, -96, -45], [-8, 8, 5, 56]]) {
        const nx = 8, nz = 12, first = ground.vertCount;
        ground.ensureVerts((nx + 1) * (nz + 1));
        ground.ensureIndices(nx * nz * 6);
        const pos = ground.positions, col = ground.colors, uv = ground.uvs, idx = ground.indices;
        let v = ground.vertCount, ic = ground.idxCount;
        for (let j = 0; j <= nz; j++) {
            for (let i = 0; i <= nx; i++) {
                const x = x0 + (x1 - x0) * (i / nx), z = z0 + (z1 - z0) * (j / nz);
                const shade = .63 + .13 * Math.sin(x * .29 + Math.sin(z * .32)) * Math.sin(z * .41);
                const p3 = v * 3, p2 = v * 2;
                pos[p3] = x; pos[p3 + 1] = -.045; pos[p3 + 2] = z;
                col[p3] = shade * .91; col[p3 + 1] = shade; col[p3 + 2] = shade * .77;
                uv[p2] = x; uv[p2 + 1] = z;
                v++;
                if (i < nx && j < nz) {
                    const a = first + j * (nx + 1) + i;
                    idx[ic++] = a; idx[ic++] = a + nx + 1; idx[ic++] = a + 1;
                    idx[ic++] = a + 1; idx[ic++] = a + nx + 1; idx[ic++] = a + nx + 2;
                }
            }
        }
        ground.vertCount = v;
        ground.idxCount = ic;
    }
    solid(ground, earthMaterial, 'ground', 'Opaque woodland soil outside greenhouse rectangle');

    const stats = {
        triangles: 0, drawCalls: meshes.length, leafInstances: forest.leaves, fernFronds: 0, trees: forest.trees,
        forest, crownLeavesPerTree: forest.leaves / forest.livingTrees, shadowDrawCalls: meshes.filter(mesh => mesh.castShadow).length,
        sections: {}, budget: { triangles: 9100000, drawCalls: 273 }
    };
    for (const [name, section] of Object.entries(sections)) {
        const totals = { triangles: 0, drawCalls: 0 };
        section.traverse(mesh => {
            if (!mesh.isMesh) return;
            const count = mesh.isInstancedMesh ? mesh.count : 1;
            totals.triangles += mesh.geometry.index.count / 3 * count;
            totals.drawCalls++;
            if (mesh.geometry === frond) stats.fernFronds += count;
            if (mesh.geometry === ivyLeaf) stats.leafInstances += count;
        });
        stats.sections[name] = totals;
        stats.triangles += totals.triangles;
    }
    stats.leafInstances += stats.fernFronds * 25;
    group.userData.botanicalStats = stats;
    let disposed = false;
    function dispose() {
        if (disposed) return;
        disposed = true;
        group.removeFromParent();
        for (const mesh of meshes) if (mesh.isInstancedMesh) mesh.dispose();
        const textures = new Set();
        for (const material of materials) {
            for (const value of Object.values(material)) if (value && value.isTexture && !value.userData.shared) textures.add(value);
            material.dispose();
        }
        for (const texture of textures) texture.dispose();
        for (const geometry of geometries) geometry.dispose();
        for (const section of Object.values(sections)) section.clear();
        group.clear();
        meshes.length = 0;
        geometries.clear();
        materials.clear();
    }
    if (forest.triangles > forest.budget.triangles || forest.drawCalls > forest.budget.drawCalls
        || stats.triangles > stats.budget.triangles || stats.drawCalls > stats.budget.drawCalls) {
        dispose();
        throw new Error(`Botanical budget exceeded: ${stats.triangles} triangles, ${stats.drawCalls} draws.`);
    }
    scene.add(group);
    return { group, sections, stats, dispose };
}
