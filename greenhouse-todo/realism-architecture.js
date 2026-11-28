import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createScannedWoodMaterial } from './realism-materials.js';

// Planar metre-scale projection for the thin rectangular glazing bars. A UV
// square stretched over a 50 m rail would turn small corrosion into long stripes.
export function metalUV(geometry) {
    const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) {
        const axis = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
        const face = axis.indexOf(Math.max(...axis));
        const coords = [p.getX(i), p.getY(i), p.getZ(i)];
        const [u, v] = [0, 1, 2].filter(a => a !== face);
        uv.setXY(i, coords[u] / 1.3 + .37, coords[v] / 1.3 + .63);
    }
    uv.needsUpdate = true;
    return geometry;
}

// Select the interior of a single photographed board. Mapping a full sheet of
// planks onto a chair leg paints false joints across the leg every few cm.
export function timberUV(geometry, board = 0, grain) {
    geometry.computeBoundingBox();
    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    const center = geometry.boundingBox.getCenter(new THREE.Vector3()).toArray();
    const extents = size.toArray();
    const along = { x: 0, y: 1, z: 2 }[grain] ??
        (size.y > size.x && size.y > size.z ? 1 : size.x > size.z ? 0 : 2);
    const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
    const starts = [0.183, 0.302, 0.414, 0.528, 0.64, 0.75, 0.865];
    // Box faces have separate vertices and groups (+X, -X, +Y, -Y, +Z, -Z).
    // Keep one projection across each face's bevels: vertex-normal ties at the
    // rounded corners otherwise switch axes inside a triangle and smear grain.
    const faces = new Int8Array(p.count).fill(-1);
    if (geometry.type === 'BoxGeometry' || geometry.type === 'RoundedBoxGeometry') {
        for (const group of geometry.groups) {
            for (let i = group.start; i < group.start + group.count; i++) {
                faces[geometry.index ? geometry.index.getX(i) : i] = Math.floor(group.materialIndex / 2);
            }
        }
    }
    for (let i = 0; i < p.count; i++) {
        const coords = [p.getX(i) - center[0], p.getY(i) - center[1], p.getZ(i) - center[2]];
        const norms = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
        const face = faces[i] >= 0 ? faces[i] : norms.indexOf(Math.max(...norms));
        const across = [0, 1, 2].filter(axis => axis !== face);
        // V follows the photographed grain. On an end face, the length axis is
        // constant; use its wider in-plane axis instead of collapsing V to a row.
        // This is a small patch of the real scan, not a fabricated endgrain map.
        const vAxis = face === along ? (extents[across[0]] > extents[across[1]] ? across[0] : across[1]) : along;
        const uAxis = across.find(axis => axis !== vAxis);
        // Preserve two-metre scan scale on narrow rails/edges; only wider faces
        // compress U enough to remain within the same photographed board.
        const uScale = Math.min(0.5, 0.085 / Math.max(extents[uAxis], 0.001));
        uv.setXY(i, starts[board % starts.length] + 0.0425 + coords[uAxis] * uScale,
            coords[vAxis] / 2 + 0.5);
    }
    uv.needsUpdate = true;
    return geometry;
}

// Small edge radii catch highlights; actual gaps and apron joinery carry depth
// at oblique views. Texture UVs are metres / a two-metre scanned tile.
export function buildPottingBenches(scene, renderer) {
    const timber = createScannedWoodMaterial(renderer, [1, 1], { organicWeathering: true });
    const pieces = [];
    function piece(w, h, d, x, y, z, grain = 'z') {
        const g = new RoundedBoxGeometry(w, h, d, 1, Math.min(0.009, h / 5));
        timberUV(g, pieces.length, grain);
        g.translate(x, y, z);
        pieces.push(g);
    }
    // Seven individual 28 cm boards, 5 mm expansion gaps.
    for (let k = 0; k < 7; k++) piece(0.281, 0.10, 3, -0.857 + k * 0.286, 1, 0);
    for (const x of [-0.89, 0.89]) {
        for (const z of [-1.36, 1.36]) piece(0.11, 0.95, 0.11, x, 0.475, z, 'y');
        piece(0.08, 0.16, 2.83, x, 0.84, 0);
        piece(0.075, 0.09, 2.83, x, 0.27, 0);
    }
    for (const z of [-1.36, 1.36]) piece(1.78, 0.16, 0.07, 0, 0.84, z, 'x');
    const geometry = mergeGeometries(pieces);
    pieces.forEach(g => g.dispose());
    const mesh = new THREE.InstancedMesh(geometry, timber, 20);
    mesh.name = 'Solid timber potting benches';
    mesh.castShadow = mesh.receiveShadow = true;
    const m = new THREE.Matrix4(), tint = new THREE.Color();
    for (let i = 0; i < 20; i++) {
        mesh.setMatrixAt(i, m.makeTranslation(i % 2 ? 3 : -3, 0, -Math.floor(i / 2) * 4));
        const shade = 0.90 + ((i * 17) % 11) / 100;
        mesh.setColorAt(i, tint.setRGB(shade, shade * 0.986, shade * 0.96));
    }
    scene.add(mesh);

    // Dark countersunk screws are actual small metal heads, 4 per board.
    const metal = new THREE.MeshStandardMaterial({ color: 0x6c6960, metalness: 0.78, roughness: 0.55 });
    const screws = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.005, 0.005, 0.0015, 7), metal, 560);
    screws.name = 'Bench fasteners';
    let j = 0;
    for (let t = 0; t < 20; t++) for (let k = 0; k < 7; k++) {
        for (const dx of [-0.07, 0.07]) for (const z of [-1.33, 1.33]) {
            screws.setMatrixAt(j++, m.makeTranslation((t % 2 ? 3 : -3) - 0.857 + k * 0.286 + dx,
                1.0508, -Math.floor(t / 2) * 4 + z));
        }
    }
    scene.add(screws);
}

// Thin glazing has negligible image displacement at this room scale. Schlick
// reflectance composites the reflection over the view without another full
// scene transmission render. World-space procedural raindrops, slender rivulets,
// and lower-pane humid condensation share one unified WebGL program across wall
// and roof glazing via uIsRoof (cutting shader compilation and pipeline switches).
export function createThinGlazing(roof = false, weatherUniforms = null) {
    const uniforms = {
        uTime: weatherUniforms?.uTime ?? { value: 0 },
        uRainIntensity: weatherUniforms?.uRainIntensity ?? { value: 0.0 },
        uWetness: weatherUniforms?.uWetness ?? { value: 0.03 },
        uCondensation: weatherUniforms?.uCondensation ?? weatherUniforms?.uWetness ?? { value: 0.03 },
        uWindDir: weatherUniforms?.uWindDir ?? { value: new THREE.Vector2(0.18, 0.08) },
        uSunClarity: weatherUniforms?.uSunClarity ?? { value: 0.7 },
        uCloudCover: weatherUniforms?.uCloudCover ?? { value: 0.3 },
        uIsRoof: { value: roof ? 1.0 : 0.0 },
    };

    const mat = new THREE.MeshStandardMaterial({
        color: roof ? 0xd2dfd4 : 0xe2e9df, metalness: 1,
        roughness: roof ? 0.20 : 0.13, envMapIntensity: 0.58,
        transparent: true, depthWrite: false, side: THREE.FrontSide,
    });
    mat.name = roof ? 'Weathered roof glazing' : 'Thin horticultural glazing';
    mat.userData.weatherUniforms = uniforms;
    mat.onBeforeCompile = shader => {
        shader.uniforms.uTime = uniforms.uTime;
        shader.uniforms.uRainIntensity = uniforms.uRainIntensity;
        shader.uniforms.uWetness = uniforms.uWetness;
        shader.uniforms.uCondensation = uniforms.uCondensation;
        shader.uniforms.uWindDir = uniforms.uWindDir;
        shader.uniforms.uSunClarity = uniforms.uSunClarity;
        shader.uniforms.uCloudCover = uniforms.uCloudCover;
        shader.uniforms.uIsRoof = uniforms.uIsRoof;

        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', /* glsl */ `
                #include <common>
                varying vec3 vGhWorldPos;
                varying vec3 vGhWorldNormal;
            `)
            .replace('#include <begin_vertex>', /* glsl */ `
                #include <begin_vertex>
                vGhWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vGhWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', /* glsl */ `
                #include <common>
                uniform float uTime;
                uniform float uRainIntensity;
                uniform float uWetness;
                uniform float uCondensation;
                uniform vec2 uWindDir;
                uniform float uSunClarity;
                uniform float uCloudCover;
                uniform float uIsRoof;
                varying vec3 vGhWorldPos;
                varying vec3 vGhWorldNormal;

                float ghGlassHash12(vec2 p) {
                    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
                    p3 += dot(p3, p3.yzx + 33.33);
                    return fract((p3.x + p3.y) * p3.z);
                }

                vec2 ghGlassHash22(vec2 p) {
                    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
                    p3 += dot(p3, p3.yzx + 33.33);
                    return fract((p3.xx + p3.yz) * p3.zy);
                }

                float ghGlassNoise(vec2 p) {
                    vec2 i = floor(p);
                    vec2 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    float a = ghGlassHash12(i);
                    float b = ghGlassHash12(i + vec2(1.0, 0.0));
                    float c = ghGlassHash12(i + vec2(0.0, 1.0));
                    float d = ghGlassHash12(i + vec2(1.0, 1.0));
                    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
                }

                // Realistic ~8-15 mm sliding raindrop & slender rivulet trail:
                // returns (gradX, gradY, dropMask, trailClear).
                vec4 ghGlassRivuletLayer(vec2 paneUV, float timeSec, vec2 scale, float speed, float rainAmt) {
                    vec2 st = paneUV * scale;
                    vec2 colId = floor(st);
                    vec2 f = fract(st);
                    float h = ghGlassHash12(colId * vec2(17.3, 31.7));
                    float rivActive = step(1.0 - clamp(rainAmt * 1.10, 0.0, 0.94), h);
                    if (rivActive < 0.5) return vec4(0.0);

                    // Stick-slip downward travel along -paneV with subtle organic meander.
                    float phase = timeSec * speed * (0.74 + h * 0.52) + h * 19.3;
                    float slip = phase + sin(phase * 2.0) * 0.24;
                    float dropY = 1.0 - fract(slip * 0.28);
                    float sway = sin(paneUV.y * 9.5 + h * 6.2831) * 0.11
                               + sin(paneUV.y * 23.0 - h * 4.1) * 0.04;
                    float dropX = clamp(0.5 + (h - 0.5) * 0.42 + sway, 0.15, 0.85);

                    vec2 toDrop = (f - vec2(dropX, dropY)) * vec2(1.0, 2.25);
                    float r2 = dot(toDrop, toDrop);
                    float headMask = smoothstep(0.014, 0.0012, r2);
                    vec2 headGrad = -toDrop * headMask * 5.4;

                    // Fine slender wet trail wiped behind the sliding drop head.
                    float above = fract(f.y - dropY);
                    float trailWidth = mix(0.036, 0.012, above);
                    float xDist = abs(f.x - dropX);
                    float trailMask = smoothstep(trailWidth, trailWidth * 0.20, xDist)
                                    * smoothstep(0.0, 0.04, above)
                                    * (1.0 - smoothstep(0.20, 0.82, above));

                    // Tiny residual micro-beads clinging along the cleared streak.
                    float beadCell = fract(paneUV.y * scale.y * 5.0 + h * 7.1) - 0.5;
                    vec2 toBead = vec2((f.x - dropX) * 4.2, beadCell * 1.45);
                    float beadMask = smoothstep(0.032, 0.004, dot(toBead, toBead)) * trailMask;
                    vec2 beadGrad = -toBead * beadMask * 2.4;

                    return vec4(headGrad + beadGrad, clamp(headMask + beadMask * 0.55, 0.0, 1.0), clamp(trailMask + headMask, 0.0, 1.0));
                }

                // Fine static clinging raindrop micro-beads (~4-8 mm across the glazing).
                vec3 ghGlassBeads(vec2 paneUV, float rainAmt) {
                    vec2 st = paneUV * 44.0;
                    vec2 cell = floor(st);
                    vec2 f = fract(st);
                    vec2 h = ghGlassHash22(cell);
                    float present = smoothstep(0.88 - rainAmt * 0.55, 0.96 - rainAmt * 0.55, h.x);
                    vec2 center = 0.22 + h * 0.56;
                    vec2 d = (f - center) * vec2(1.0, 1.25);
                    float rad = 0.11 + h.y * 0.09;
                    float mask = smoothstep(rad, rad * 0.22, length(d)) * present;
                    return vec3(-d * mask * 3.8, mask);
                }
            `)
            .replace('#include <roughnessmap_fragment>', /* glsl */ `
                #include <roughnessmap_fragment>
                vec3 ghWN = normalize(vGhWorldNormal);
                vec3 ghAbsN = abs(ghWN);
                vec2 ghPaneUV;
                vec3 ghPaneT;
                vec3 ghPaneB;
                float ghCondBand;
                if (uIsRoof > 0.5 || ghAbsN.y > 0.35) {
                    // Pitched roof pane: U runs along Z, V runs up-slope from eave to ridge.
                    float slopeSign = vGhWorldPos.x >= 0.0 ? -1.0 : 1.0;
                    ghPaneT = vec3(0.0, 0.0, 1.0);
                    ghPaneB = normalize(vec3(slopeSign * 0.848, 0.530, 0.0));
                    ghPaneUV = vec2(vGhWorldPos.z, -abs(vGhWorldPos.x) * 1.179);
                    ghCondBand = smoothstep(4.6, 7.9, abs(vGhWorldPos.x));
                } else if (ghAbsN.x > ghAbsN.z) {
                    // West/East glass walls.
                    ghPaneT = vec3(0.0, 0.0, 1.0);
                    ghPaneB = vec3(0.0, 1.0, 0.0);
                    ghPaneUV = vec2(vGhWorldPos.z + uWindDir.y * 0.14 * vGhWorldPos.y, vGhWorldPos.y);
                    ghCondBand = 1.0 - smoothstep(1.35, 3.05, vGhWorldPos.y);
                } else {
                    // North/South walls and gables.
                    ghPaneT = vec3(1.0, 0.0, 0.0);
                    ghPaneB = vec3(0.0, 1.0, 0.0);
                    ghPaneUV = vec2(vGhWorldPos.x + uWindDir.x * 0.14 * vGhWorldPos.y, vGhWorldPos.y);
                    ghCondBand = 1.0 - smoothstep(1.35, 3.05, vGhWorldPos.y);
                }

                float ghRainAmt = clamp(uRainIntensity, 0.0, 1.0);
                float ghCondAmt = clamp(uCondensation, 0.0, 1.0);
                float ghCondGate = smoothstep(0.05, 0.15, ghCondAmt);

                // Humid lower-pane condensation / cool frost film: zero on clear dry days (uCondensation <= 0.05),
                // soft misting on foggy/snowy days, and wiped clean by falling rain rivulets when raining.
                float ghCondensation = 0.0;
                if (ghCondGate > 0.001) {
                    float ghMistNoise = ghGlassNoise(ghPaneUV * 1.55) * 0.62 + ghGlassNoise(ghPaneUV * 4.6 + 5.7) * 0.38;
                    ghCondensation = ghCondBand * smoothstep(0.24, 0.86, ghMistNoise) * ghCondAmt * ghCondGate;
                }

                // Dual-scale realistic ~8-15 mm sliding rivulets + fine clinging raindrop beads:
                // strictly gated off when rainIntensity == 0 so dry/foggy/snowy panes never show stray streaks.
                float ghTrailClear = 0.0;
                float ghDropMask = 0.0;
                vec2 ghWaterGrad = vec2(0.0);
                if (ghRainAmt > 0.005) {
                    float ghRivSpeed1 = mix(0.84, 1.02, uIsRoof);
                    float ghRivSpeed2 = mix(0.60, 0.76, uIsRoof);
                    vec4 ghRiv1 = ghGlassRivuletLayer(ghPaneUV, uTime, vec2(8.5, 2.2), ghRivSpeed1, ghRainAmt);
                    vec4 ghRiv2 = ghGlassRivuletLayer(ghPaneUV + vec2(3.7, 1.9), uTime, vec2(15.5, 3.6), ghRivSpeed2, ghRainAmt);
                    vec3 ghBeads = ghGlassBeads(ghPaneUV, ghRainAmt);
                    float ghRainFade = smoothstep(0.005, 0.10, ghRainAmt);
                    ghTrailClear = clamp(ghRiv1.w + ghRiv2.w * 0.80, 0.0, 1.0) * ghRainFade;
                    ghDropMask = clamp(ghRiv1.z + ghRiv2.z * 0.80 + ghBeads.z * 0.60, 0.0, 1.0) * ghRainFade;
                    ghWaterGrad = (ghRiv1.xy + ghRiv2.xy * 0.70 + ghBeads.xy * 0.45) * ghRainFade;
                }

                // Sliding rivulets wipe crisp glossy paths through misty condensation.
                ghCondensation *= (1.0 - ghTrailClear * 0.85);
                // Soften diffuse sky/woodland glazing sheen under overcast, fog, rain, or snow
                // (~0.13-0.21 walls, ~0.20-0.26 roof) while keeping rain beads & wiped streaks crisp.
                float ghOvercast = clamp(max(1.0 - clamp(uSunClarity, 0.0, 1.0), clamp(uCloudCover, 0.0, 1.0) * 0.85), 0.0, 1.0);
                float ghOvercastRough = mix(0.08, 0.06, uIsRoof) * ghOvercast;
                roughnessFactor = clamp(roughnessFactor + ghOvercastRough + ghCondensation * 0.36, 0.04, 0.62);
                roughnessFactor = mix(roughnessFactor, 0.04, clamp(ghDropMask + ghTrailClear * 0.50, 0.0, 1.0));
            `)
            .replace('#include <normal_fragment_maps>', /* glsl */ `
                #include <normal_fragment_maps>
                // Subtle meniscus refraction + upward sky/lamp bias only when raindrops are present.
                if (ghDropMask > 0.001 || dot(ghWaterGrad, ghWaterGrad) > 0.0001) {
                    vec3 ghWorldPerturb = (ghPaneT * ghWaterGrad.x + ghPaneB * (ghWaterGrad.y + ghDropMask * 0.35)) * (0.065 + 0.075 * ghRainAmt);
                    vec3 ghViewPerturb = (viewMatrix * vec4(ghWorldPerturb, 0.0)).xyz;
                    normal = normalize(normal + ghViewPerturb);
                }

                float cosView = abs(dot(normal, normalize(vViewPosition)));
                float fresnel = 0.04 + 0.96 * pow(1.0 - cosView, 5.0);
                float humidVeil = ghCondensation * mix(0.105, 0.078, uIsRoof) + ghDropMask * 0.042;
                diffuseColor.a = clamp(fresnel + mix(0.012, 0.025, uIsRoof) + humidVeil, 0.0, 0.76);
            `)
            .replace('#include <lights_fragment_end>', /* glsl */ `
                #include <lights_fragment_end>
                // Restrain indirect sky/woodland IBL sheen under overcast skies (~0.58 -> ~0.42)
                // without dimming direct warm interior Edison lamp reflections.
                reflectedLight.indirectSpecular *= mix(1.0, 0.72, ghOvercast);
            `);
    };
    mat.customProgramCacheKey = () => 'thin-glazing-v3';
    mat.userData.dayTint = mat.color.clone();
    mat.userData.dayRoughness = mat.roughness;
    mat.userData.nightRoughness = roof ? 0.19 : 0.12;
    return mat;
}

function makeDetailRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function tileableNoise2D(u, v, period, seed) {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const hash = (a, b) => {
        const wa = ((a % period) + period) % period;
        const wb = ((b % period) + period) % period;
        let h = Math.imul(wa, 374761393) ^ Math.imul(wb, 668265263) ^ Math.imul(seed, 1442695041);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

// Tileable procedural quarried slate PBR texture pack (albedo, tangent normal, roughness)
// so flagstones share the stock MeshStandardMaterial program with zero custom shader compile.
function createProceduralSlateTextures(anisotropy = 4) {
    const size = 128;
    const height = new Float32Array(size * size);
    const albedo = new Uint8Array(size * size * 4);
    const normal = new Uint8Array(size * size * 4);
    const rough = new Uint8Array(size * size * 4);

    for (let y = 0; y < size; y++) {
        const v = y / size;
        for (let x = 0; x < size; x++) {
            const u = x / size;
            const n1 = tileableNoise2D(u, v, 4, 101);
            const n2 = tileableNoise2D(u, v, 8, 211);
            const n3 = tileableNoise2D(u, v, 16, 307);
            const n4 = tileableNoise2D(u, v, 32, 419);
            // Stratified cleft ridges characteristic of split Yorkshire/bluestone flagstones.
            const strata = Math.abs(tileableNoise2D(u * 1.0, v * 0.5, 6, 521) - 0.5) * 2.0;
            const cleft = 1.0 - Math.pow(strata, 0.65);
            const h = n1 * 0.34 + n2 * 0.26 + n3 * 0.22 + n4 * 0.18 + cleft * 0.22;
            height[y * size + x] = h;

            const idx = (y * size + x) * 4;
            const mossSpot = n1 * 0.55 + n2 * 0.45 > 0.66 ? (n1 * 0.55 + n2 * 0.45 - 0.66) * 2.1 : 0;
            const earthDust = n2 * 0.6 + n3 * 0.4 < 0.36 ? (0.36 - (n2 * 0.6 + n3 * 0.4)) * 1.5 : 0;
            const shade = 0.72 + (h - 0.52) * 0.68;
            let r = 178 * shade + earthDust * 28 - mossSpot * 36;
            let g = 180 * shade + earthDust * 18 + mossSpot * 24;
            let b = 174 * shade - earthDust * 6 - mossSpot * 42;
            albedo[idx + 0] = Math.max(0, Math.min(255, Math.round(r)));
            albedo[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
            albedo[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
            albedo[idx + 3] = 255;

            // Damp recessed grooves are glossier; exposed mineral grit stays matte.
            const roughVal = Math.max(0.56, Math.min(0.96, 0.84 - cleft * 0.16 + (n4 - 0.5) * 0.16 + mossSpot * 0.12));
            const rv = Math.round(roughVal * 255);
            rough[idx + 0] = rv;
            rough[idx + 1] = rv;
            rough[idx + 2] = rv;
            rough[idx + 3] = 255;
        }
    }

    // Crisp tangent-space normal map from heightfield Sobel differences.
    const strength = 3.4;
    for (let y = 0; y < size; y++) {
        const ym = (y - 1 + size) % size;
        const yp = (y + 1) % size;
        for (let x = 0; x < size; x++) {
            const xm = (x - 1 + size) % size;
            const xp = (x + 1) % size;
            const dhx = (height[y * size + xp] - height[y * size + xm]) * strength;
            const dhy = (height[yp * size + x] - height[ym * size + x]) * strength;
            let nx = -dhx, ny = -dhy, nz = 1.0;
            const inv = 1 / Math.hypot(nx, ny, nz);
            nx *= inv; ny *= inv; nz *= inv;
            const idx = (y * size + x) * 4;
            normal[idx + 0] = Math.round((nx * 0.5 + 0.5) * 255);
            normal[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            normal[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            normal[idx + 3] = 255;
        }
    }

    const wrapTex = (data, colorSpace) => {
        const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
        tex.colorSpace = colorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = anisotropy;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        return tex;
    };

    return {
        map: wrapTex(albedo, THREE.SRGBColorSpace),
        normalMap: wrapTex(normal, THREE.NoColorSpace),
        roughnessMap: wrapTex(rough, THREE.NoColorSpace),
    };
}

// Tileable procedural velvet moss albedo + micro-tuft normal pack (stock PBR program).
function createProceduralMossTextures(anisotropy = 4) {
    const size = 64;
    const height = new Float32Array(size * size);
    const albedo = new Uint8Array(size * size * 4);
    const normal = new Uint8Array(size * size * 4);

    for (let y = 0; y < size; y++) {
        const v = y / size;
        for (let x = 0; x < size; x++) {
            const u = x / size;
            const n1 = tileableNoise2D(u, v, 8, 701);
            const n2 = tileableNoise2D(u, v, 16, 809);
            const n3 = tileableNoise2D(u, v, 32, 911);
            const h = n1 * 0.35 + n2 * 0.35 + n3 * 0.30;
            height[y * size + x] = h;
            const shade = 0.65 + h * 0.62;
            const idx = (y * size + x) * 4;
            albedo[idx + 0] = Math.max(0, Math.min(255, Math.round(186 * shade)));
            albedo[idx + 1] = Math.max(0, Math.min(255, Math.round(205 * shade)));
            albedo[idx + 2] = Math.max(0, Math.min(255, Math.round(170 * shade)));
            albedo[idx + 3] = 255;
        }
    }

    const strength = 2.6;
    for (let y = 0; y < size; y++) {
        const ym = (y - 1 + size) % size;
        const yp = (y + 1) % size;
        for (let x = 0; x < size; x++) {
            const xm = (x - 1 + size) % size;
            const xp = (x + 1) % size;
            const dhx = (height[y * size + xp] - height[y * size + xm]) * strength;
            const dhy = (height[yp * size + x] - height[ym * size + x]) * strength;
            let nx = -dhx, ny = -dhy, nz = 1.0;
            const inv = 1 / Math.hypot(nx, ny, nz);
            nx *= inv; ny *= inv; nz *= inv;
            const idx = (y * size + x) * 4;
            normal[idx + 0] = Math.round((nx * 0.5 + 0.5) * 255);
            normal[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            normal[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            normal[idx + 3] = 255;
        }
    }

    const wrapTex = (data, colorSpace) => {
        const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
        tex.colorSpace = colorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = anisotropy;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        return tex;
    };

    return {
        map: wrapTex(albedo, THREE.SRGBColorSpace),
        normalMap: wrapTex(normal, THREE.NoColorSpace),
    };
}

// Watertight outward-wound beveled irregular quarried flagstone slab embedded flush in the floor.
// Vertex colors are authored in TRUE LINEAR RGB (Three.js r160+) to harmonize with damp earth.
function buildBeveledFlagstone(cx, cz, rx, rz, yaw, topY, seed) {
    const rng = makeDetailRng(seed);
    const sides = 8;
    const baseY = -0.008;
    const crownY = Math.min(0.0076, topY + 0.0010);
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);

    // Organic quarried rectangular/trapezoidal slab silhouette (4 irregular sides with chamfered corners)
    const cornerJitter = [
        { x:  1.00, z: -0.62 },
        { x:  0.64, z: -1.00 },
        { x: -0.62, z: -0.98 },
        { x: -1.00, z: -0.58 },
        { x: -0.98, z:  0.62 },
        { x: -0.60, z:  1.00 },
        { x:  0.64, z:  0.98 },
        { x:  1.00, z:  0.58 },
    ];
    const skewX = (rng() - 0.5) * 0.22;
    const skewZ = (rng() - 0.5) * 0.22;

    // 1 top center + 8 top bevel rim + 8 embedded base rim + 1 bottom center = 18 verts, 32 tris.
    const vertCount = 1 + sides * 2 + 1;
    const pos = new Float32Array(vertCount * 3);
    const col = new Float32Array(vertCount * 3);
    const uv = new Float32Array(vertCount * 2);

    // True linear weathered warm grey-brown garden slate (~0.044..0.076 linear -> natural antique stone).
    const tone = 0.046 + rng() * 0.030;
    const warm = (rng() - 0.36) * 0.012;
    const mossTint = rng() > 0.50 ? (rng() * 0.012) : 0;
    const topR = Math.max(0.032, tone + warm);
    const topG = Math.max(0.034, tone + 0.003 + mossTint);
    const topB = Math.max(0.028, tone - 0.003 - warm * 0.5);
    const edgeShade = 0.56;
    const uvScale = 0.85;

    const topCenterIdx = 0;
    const topRingStart = 1;
    const botRingStart = 1 + sides;
    const botCenterIdx = 1 + sides * 2;

    pos[topCenterIdx * 3 + 0] = cx;
    pos[topCenterIdx * 3 + 1] = crownY;
    pos[topCenterIdx * 3 + 2] = cz;
    col[topCenterIdx * 3 + 0] = topR * 1.10;
    col[topCenterIdx * 3 + 1] = topG * 1.08;
    col[topCenterIdx * 3 + 2] = topB * 1.06;
    uv[topCenterIdx * 2 + 0] = cx * uvScale;
    uv[topCenterIdx * 2 + 1] = cz * uvScale;

    pos[botCenterIdx * 3 + 0] = cx;
    pos[botCenterIdx * 3 + 1] = baseY;
    pos[botCenterIdx * 3 + 2] = cz;
    col[botCenterIdx * 3 + 0] = topR * 0.45;
    col[botCenterIdx * 3 + 1] = topG * 0.45;
    col[botCenterIdx * 3 + 2] = topB * 0.45;
    uv[botCenterIdx * 2 + 0] = cx * uvScale;
    uv[botCenterIdx * 2 + 1] = cz * uvScale;

    for (let k = 0; k < sides; k++) {
        // Ordered CCW in XZ when viewed from +Y.
        const basePt = cornerJitter[k];
        const radVar = 0.86 + rng() * 0.24;
        const lx = (basePt.x * radVar + basePt.z * skewX) * rx;
        const lz = (basePt.z * radVar + basePt.x * skewZ) * rz;
        const wx = cx + lx * cosY - lz * sinY;
        const wz = cz + lx * sinY + lz * cosY;

        const bevelInset = 0.89;
        const tWx = cx + (lx * bevelInset) * cosY - (lz * bevelInset) * sinY;
        const tWz = cz + (lx * bevelInset) * sinY + (lz * bevelInset) * cosY;
        const cornerY = Math.min(0.0074, topY + (rng() - 0.5) * 0.0014);

        const ti = topRingStart + k;
        pos[ti * 3 + 0] = tWx;
        pos[ti * 3 + 1] = cornerY;
        pos[ti * 3 + 2] = tWz;
        const rimVar = 0.78 + rng() * 0.20;
        col[ti * 3 + 0] = topR * rimVar;
        col[ti * 3 + 1] = topG * rimVar + mossTint * 0.55;
        col[ti * 3 + 2] = topB * rimVar;
        uv[ti * 2 + 0] = tWx * uvScale;
        uv[ti * 2 + 1] = tWz * uvScale;

        const bi = botRingStart + k;
        pos[bi * 3 + 0] = wx;
        pos[bi * 3 + 1] = baseY;
        pos[bi * 3 + 2] = wz;
        col[bi * 3 + 0] = topR * edgeShade;
        col[bi * 3 + 1] = topG * edgeShade + mossTint * 0.35;
        col[bi * 3 + 2] = topB * edgeShade;
        uv[bi * 2 + 0] = wx * uvScale;
        uv[bi * 2 + 1] = wz * uvScale;
    }

    const indices = [];
    for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides;
        const t0 = topRingStart + k;
        const t1 = topRingStart + next;
        const b0 = botRingStart + k;
        const b1 = botRingStart + next;
        // Top cap (+Y outward)
        indices.push(topCenterIdx, t0, t1);
        // Beveled side skirt (outward radial)
        indices.push(t1, t0, b0);
        indices.push(t1, b0, b1);
        // Closed bottom cap (-Y outward)
        indices.push(botCenterIdx, b1, b0);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
}

// Watertight outward-wound 3D organic moss/lichen pillow (closed solid, zero alpha cards).
// True linear botanical RGB tones calibrated to read as lush forest moss even in shadow.
function buildMossCushion(cx, cz, rx, rz, height, seed, isLichen = false) {
    const rng = makeDetailRng(seed);
    const sides = 7;
    const baseY = -0.005;

    // 1 apex + 7 upper shoulder + 7 base rim + 1 base center = 16 verts, 28 tris.
    const vertCount = 1 + sides * 2 + 1;
    const pos = new Float32Array(vertCount * 3);
    const col = new Float32Array(vertCount * 3);
    const uv = new Float32Array(vertCount * 2);
    const uvScale = 2.8;

    const apexIdx = 0;
    const midStart = 1;
    const baseStart = 1 + sides;
    const botCenterIdx = 1 + sides * 2;

    // Lush damp woodland moss or weathered sage lichen (linear RGB).
    const rTip = isLichen ? (0.062 + rng() * 0.018) : (0.025 + rng() * 0.018);
    const gTip = isLichen ? (0.074 + rng() * 0.020) : (0.056 + rng() * 0.032);
    const bTip = isLichen ? (0.052 + rng() * 0.016) : (0.016 + rng() * 0.011);

    const ax = cx + (rng() - 0.5) * rx * 0.24;
    const az = cz + (rng() - 0.5) * rz * 0.24;
    pos[apexIdx * 3 + 0] = ax;
    pos[apexIdx * 3 + 1] = height;
    pos[apexIdx * 3 + 2] = az;
    col[apexIdx * 3 + 0] = rTip * 1.22;
    col[apexIdx * 3 + 1] = gTip * 1.25;
    col[apexIdx * 3 + 2] = bTip * 1.12;
    uv[apexIdx * 2 + 0] = ax * uvScale;
    uv[apexIdx * 2 + 1] = az * uvScale;

    pos[botCenterIdx * 3 + 0] = cx;
    pos[botCenterIdx * 3 + 1] = baseY;
    pos[botCenterIdx * 3 + 2] = cz;
    col[botCenterIdx * 3 + 0] = rTip * 0.52;
    col[botCenterIdx * 3 + 1] = gTip * 0.52;
    col[botCenterIdx * 3 + 2] = bTip * 0.50;
    uv[botCenterIdx * 2 + 0] = cx * uvScale;
    uv[botCenterIdx * 2 + 1] = cz * uvScale;

    const rot = rng() * Math.PI * 2;
    for (let k = 0; k < sides; k++) {
        const a = rot + (k / sides) * Math.PI * 2 + (rng() - 0.5) * 0.28;
        const lobe = 0.70 + rng() * 0.48;
        const dx = Math.cos(a) * rx * lobe;
        const dz = -Math.sin(a) * rz * lobe;

        const mi = midStart + k;
        const mx = cx + dx * 0.66;
        const mz = cz + dz * 0.66;
        pos[mi * 3 + 0] = mx;
        pos[mi * 3 + 1] = height * (0.50 + rng() * 0.26);
        pos[mi * 3 + 2] = mz;
        const midShade = 0.84 + rng() * 0.22;
        col[mi * 3 + 0] = rTip * midShade;
        col[mi * 3 + 1] = gTip * midShade;
        col[mi * 3 + 2] = bTip * midShade;
        uv[mi * 2 + 0] = mx * uvScale;
        uv[mi * 2 + 1] = mz * uvScale;

        const bi = baseStart + k;
        const bx = cx + dx;
        const bz = cz + dz;
        pos[bi * 3 + 0] = bx;
        pos[bi * 3 + 1] = baseY;
        pos[bi * 3 + 2] = bz;
        col[bi * 3 + 0] = rTip * 0.60;
        col[bi * 3 + 1] = gTip * 0.62;
        col[bi * 3 + 2] = bTip * 0.58;
        uv[bi * 2 + 0] = bx * uvScale;
        uv[bi * 2 + 1] = bz * uvScale;
    }

    const indices = [];
    for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides;
        const m0 = midStart + k;
        const m1 = midStart + next;
        const b0 = baseStart + k;
        const b1 = baseStart + next;
        indices.push(apexIdx, m0, m1);
        indices.push(m1, m0, b0);
        indices.push(m1, b0, b1);
        indices.push(botCenterIdx, b1, b0);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
}

/** Modeled damp weathered flagstone aisle pavers + sculpted 3D closed-geometry moss & lichen
 * clusters tucked along plinth edges and beside bench legs (2 static merged draw calls, stock PBR). */
export function buildGreenhouseGroundDetails(scene, renderer = null, options = {}) {
    const rng = makeDetailRng(0x4b7d22a9);
    const weatherUniforms = options.weatherUniforms ?? null;
    const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? 4;
    const anisotropy = Number.isFinite(maxAniso) ? Math.max(1, Math.min(8, maxAniso)) : 4;
    const group = new THREE.Group();
    group.name = 'Greenhouse ground details';

    // 1) Irregular weathered slate stepping flagstones in a natural staggered garden path
    // down the central aisle (x in [-1.45, 1.45], z in [-43.4, 4.1], relief <= 0.008 m).
    const stoneParts = [];
    let stoneSeed = 3101;
    let z = 3.55;
    let rowIdx = 0;
    while (z > -42.6) {
        const pattern = rowIdx % 3;
        const rowAdvance = 1.08 + rng() * 0.34;
        if (pattern === 0) {
            const splitX = (rng() - 0.5) * 0.16;
            const leftW = 0.44 + rng() * 0.12;
            const rightW = 0.42 + rng() * 0.12;
            stoneParts.push(buildBeveledFlagstone(
                splitX - 0.56 - rng() * 0.08,
                z + (rng() - 0.5) * 0.16,
                leftW,
                0.38 + rng() * 0.12,
                (rng() - 0.5) * 0.14,
                0.0044 + rng() * 0.0018,
                stoneSeed++
            ));
            stoneParts.push(buildBeveledFlagstone(
                splitX + 0.56 + rng() * 0.08,
                z - 0.14 + (rng() - 0.5) * 0.18,
                rightW,
                0.36 + rng() * 0.12,
                (rng() - 0.5) * 0.14,
                0.0042 + rng() * 0.0018,
                stoneSeed++
            ));
        } else if (pattern === 1) {
            const wideSide = (rowIdx % 2 === 0) ? -1 : 1;
            stoneParts.push(buildBeveledFlagstone(
                wideSide * (0.22 + rng() * 0.10),
                z + (rng() - 0.5) * 0.12,
                0.56 + rng() * 0.14,
                0.42 + rng() * 0.12,
                (rng() - 0.5) * 0.12,
                0.0046 + rng() * 0.0018,
                stoneSeed++
            ));
            if (rng() > 0.30) {
                stoneParts.push(buildBeveledFlagstone(
                    -wideSide * (0.86 + rng() * 0.12),
                    z + (rng() - 0.5) * 0.24,
                    0.26 + rng() * 0.08,
                    0.30 + rng() * 0.09,
                    (rng() - 0.5) * 0.20,
                    0.0038 + rng() * 0.0016,
                    stoneSeed++
                ));
            }
        } else {
            const shift = (rng() - 0.5) * 0.24;
            stoneParts.push(buildBeveledFlagstone(
                -0.64 + shift,
                z + (rng() - 0.5) * 0.18,
                0.38 + rng() * 0.10,
                0.36 + rng() * 0.11,
                (rng() - 0.5) * 0.16,
                0.0043 + rng() * 0.0017,
                stoneSeed++
            ));
            stoneParts.push(buildBeveledFlagstone(
                0.54 + shift,
                z + 0.08 + (rng() - 0.5) * 0.18,
                0.44 + rng() * 0.11,
                0.38 + rng() * 0.11,
                (rng() - 0.5) * 0.16,
                0.0044 + rng() * 0.0017,
                stoneSeed++
            ));
        }
        z -= rowAdvance;
        rowIdx++;
    }

    const flagstoneGeom = mergeGeometries(stoneParts, false);
    stoneParts.forEach(g => g.dispose());
    flagstoneGeom.computeBoundingBox();
    flagstoneGeom.computeBoundingSphere();

    // Stock MeshStandardMaterial with procedural slate map + normalMap + roughnessMap:
    // shares the standard PBR shader program (zero extra Metal compile overhead!).
    const slateTex = createProceduralSlateTextures(anisotropy);
    const flagstoneMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: slateTex.map,
        normalMap: slateTex.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughnessMap: slateTex.roughnessMap,
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.42,
    });
    flagstoneMat.name = 'Weathered damp aisle flagstones';
    flagstoneMat.userData.weatherUniforms = weatherUniforms;

    const flagstones = new THREE.Mesh(flagstoneGeom, flagstoneMat);
    flagstones.name = 'Damp flagstone aisle pavers';
    flagstones.receiveShadow = true;
    flagstones.castShadow = false;
    group.add(flagstones);

    // 2) Compound multi-lobe 3D moss & lichen clusters tucked against foundation dado plinths
    // and wrapping beside wooden bench leg corners (positioned outside post footprints so
    // bench legs never crush them into dark shadow spots).
    const mossParts = [];
    let mossSeed = 7207;

    function addMossCluster(cx, cz, baseR, baseH, lobes, lichenChance = 0.12) {
        for (let l = 0; l < lobes; l++) {
            const ang = (l / lobes) * Math.PI * 2 + rng() * 1.1;
            const spread = l === 0 ? 0 : baseR * (0.42 + rng() * 0.45);
            const lx = cx + Math.cos(ang) * spread;
            const lz = cz + Math.sin(ang) * spread;
            const scale = l === 0 ? 1.0 : (0.52 + rng() * 0.36);
            const rx = baseR * scale * (0.85 + rng() * 0.30);
            const rz = baseR * scale * (0.85 + rng() * 0.30);
            const h = baseH * scale * (0.80 + rng() * 0.35);
            mossParts.push(buildMossCushion(lx, lz, rx, rz, h, mossSeed++, rng() < lichenChance));
        }
    }

    // 2a. Foundation dado plinth crevices (west/east walls x = +-7.78, rear wall z = -44.74)
    for (let i = 0; i < 10; i++) {
        const zPos = 2.6 - i * 4.6 + (rng() - 0.5) * 1.4;
        const side = i % 2 === 0 ? -1 : 1;
        const xPos = side * (7.74 - rng() * 0.12);
        addMossCluster(xPos, zPos, 0.16 + rng() * 0.07, 0.030 + rng() * 0.018, 2, 0.16);
    }
    for (const rx of [-5.6, -2.2, 2.4, 5.8]) {
        addMossCluster(rx, -44.72, 0.17 + rng() * 0.06, 0.028 + rng() * 0.016, 2, 0.12);
    }

    // 2b. Potting bench leg shoulders (tucked beside outer/aisle corner of wooden posts, clear of post center)
    for (let row = 0; row < 10; row++) {
        const bz = -row * 4;
        const side = row % 2 === 0 ? -1 : 1;
        const zSign = row % 3 === 0 ? 1 : -1;
        const legX = side * 3 + (side < 0 ? 0.89 : -0.89);
        const legZ = bz + zSign * 1.36;
        // Offset beside the 0.11 m wooden post so it wraps the base naturally without sinking underneath.
        addMossCluster(legX - side * 0.10, legZ + zSign * 0.075, 0.088 + rng() * 0.032, 0.022 + rng() * 0.010, 2, 0.10);
        if (row % 2 === 1) {
            const oppX = -side * 3 + (side < 0 ? 0.89 : -0.89);
            addMossCluster(oppX + side * 0.10, bz + 1.36 + 0.075, 0.082 + rng() * 0.028, 0.020 + rng() * 0.009, 2, 0.14);
        }
    }

    const mossGeom = mergeGeometries(mossParts, false);
    mossParts.forEach(g => g.dispose());
    mossGeom.computeBoundingBox();
    mossGeom.computeBoundingSphere();

    const mossTex = createProceduralMossTextures(anisotropy);
    const mossMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: mossTex.map,
        normalMap: mossTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.28,
    });
    mossMat.name = 'Sculpted greenhouse moss and lichen tufts';

    const mossTufts = new THREE.Mesh(mossGeom, mossMat);
    mossTufts.name = 'Sculpted 3D moss and lichen tufts';
    mossTufts.receiveShadow = true;
    mossTufts.castShadow = false;
    group.add(mossTufts);

    if (scene && typeof scene.add === 'function') scene.add(group);

    let disposed = false;
    function stats() {
        const stoneTris = Math.round(flagstoneGeom.index.count / 3);
        const mossTris = Math.round(mossGeom.index.count / 3);
        return {
            drawCalls: 2,
            triangles: stoneTris + mossTris,
            flagstoneTriangles: stoneTris,
            mossTriangles: mossTris,
            flagstoneCount: stoneParts.length,
            mossTuftCount: mossParts.length,
        };
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        flagstoneGeom.dispose();
        flagstoneMat.dispose();
        slateTex.map.dispose();
        slateTex.normalMap.dispose();
        slateTex.roughnessMap.dispose();
        mossGeom.dispose();
        mossMat.dispose();
        mossTex.map.dispose();
        mossTex.normalMap.dispose();
        group.removeFromParent();
    }

    return { group, flagstones, mossTufts, stats, dispose };
}

// Merge static structural members once, retaining lights and animated details.
// Material, shadow flags and attribute layouts remain separate batches.
export function mergeStaticArchitecture(group) {
    group.updateMatrixWorld(true);
    const buckets = new Map();
    group.traverse(mesh => {
        if (!mesh.isMesh || mesh.isInstancedMesh || mesh.userData.detail || mesh.material.transparent
            || Array.isArray(mesh.material) || mesh.material.isShaderMaterial) return;
        const key = [mesh.material.uuid, mesh.castShadow, mesh.receiveShadow,
            Object.keys(mesh.geometry.attributes).sort().join(',')].join('/');
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(mesh);
    });
    const inverse = group.matrixWorld.clone().invert();
    for (const meshes of buckets.values()) {
        if (meshes.length < 2) continue;
        const copies = meshes.map(mesh => {
            const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
            return g.applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
        });
        const geometry = mergeGeometries(copies);
        copies.forEach(g => g.dispose());
        if (!geometry) continue;
        const merged = new THREE.Mesh(geometry, meshes[0].material);
        merged.name = 'Batched greenhouse joinery';
        merged.castShadow = meshes[0].castShadow;
        merged.receiveShadow = meshes[0].receiveShadow;
        meshes.forEach(mesh => mesh.removeFromParent());
        group.add(merged);
    }
}
