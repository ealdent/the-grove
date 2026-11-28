import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getWoodlandGroundHeight } from './realism-terrain.js';

const DEFAULT_ROOF_SHAPE = Object.freeze({
    wallTopY: 6.0,
    ridgeY: 11.0,
    halfWidth: 8.0,
    zMin: -45.0,
    zMax: 5.0,
});

const DEFAULT_FLICKER_INDEX = 7;
const SUNBEAM_COUNT = 20;
const MOTE_COUNT = 360;
const MIST_CURTAIN_COUNT = 16;
const MAX_SUNBEAM_OPACITY = 0.14;
const MAX_VEIL_OPACITY = 0.10;

// Deterministic Mulberry32 PRNG so atmospheric placement is repeatable across runs.
function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function normalizeRoofShape(roofShape) {
    const wallTopY = Number.isFinite(roofShape?.wallTopY) && roofShape.wallTopY > 0
        ? roofShape.wallTopY : DEFAULT_ROOF_SHAPE.wallTopY;
    const ridgeY = Number.isFinite(roofShape?.ridgeY) && roofShape.ridgeY > wallTopY
        ? roofShape.ridgeY : DEFAULT_ROOF_SHAPE.ridgeY;
    const halfWidth = Number.isFinite(roofShape?.halfWidth) && roofShape.halfWidth > 0
        ? roofShape.halfWidth : DEFAULT_ROOF_SHAPE.halfWidth;
    const zMin = Number.isFinite(roofShape?.zMin) ? roofShape.zMin : DEFAULT_ROOF_SHAPE.zMin;
    const zMax = Number.isFinite(roofShape?.zMax) && roofShape.zMax > zMin
        ? roofShape.zMax : DEFAULT_ROOF_SHAPE.zMax;
    return {
        wallTopY,
        ridgeY,
        halfWidth,
        zMin,
        zMax,
        slope: (ridgeY - wallTopY) / halfWidth,
    };
}

function defaultLampSlots(flickerLampIndex) {
    const slots = [];
    for (let i = 0; i < 20; i++) {
        const z = -Math.floor(i / 2) * 4;
        const x = (i % 2 === 0) ? -3 : 3;
        slots.push({ pos: new THREE.Vector3(x, 2.53, z), flicker: i === flickerLampIndex });
    }
    return slots;
}

function resolveLampSlots(lampSlots, flickerLampIndex) {
    if (!Array.isArray(lampSlots) || lampSlots.length === 0) {
        return defaultLampSlots(flickerLampIndex);
    }
    return lampSlots.map((slot, index) => {
        const p = slot?.pos ?? slot;
        const x = Number.isFinite(p?.x) ? p.x : ((index % 2 === 0) ? -3 : 3);
        const y = Number.isFinite(p?.y) ? p.y : 2.53;
        const z = Number.isFinite(p?.z) ? p.z : -Math.floor(index / 2) * 4;
        const flicker = typeof slot?.flicker === 'boolean' ? slot.flicker : index === flickerLampIndex;
        return { pos: new THREE.Vector3(x, y, z), flicker };
    });
}

function safeGroundHeight(getGroundHeight, x, z) {
    if (typeof getGroundHeight === 'function') {
        try {
            const h = getGroundHeight(x, z);
            if (Number.isFinite(h)) return h;
        } catch {
            // Fall through if outside heightfield domain
        }
    }
    if (Math.abs(x) <= 100 && Math.abs(z) <= 100) {
        try {
            return getWoodlandGroundHeight(x, z);
        } catch {
            return 0.6;
        }
    }
    return 0.8;
}

// Trace upward from a floor landing point (x, floorY, z) along +sunDir to intersect
// either pitched roof pane within the greenhouse roof bounds.
function traceBeamToRoof(x, z, sunDir, roof) {
    const floorY = 0.06;
    const { wallTopY, ridgeY, halfWidth, zMin, zMax, slope } = roof;
    let bestLen = -1;
    for (let sIdx = 0; sIdx < 2; sIdx++) {
        const sign = sIdx === 0 ? -1 : 1;
        const denom = sign * slope * sunDir.x + sunDir.y;
        if (Math.abs(denom) < 1e-4) continue;
        const dist = (ridgeY - (sign * slope * x + floorY)) / denom;
        if (dist <= 0.8) continue;
        const hx = x + sunDir.x * dist;
        const hy = floorY + sunDir.y * dist;
        const hz = z + sunDir.z * dist;
        if (sign * hx < -0.02 || sign * hx > halfWidth - 0.12) continue;
        if (hy < wallTopY - 0.02 || hy > ridgeY + 0.02) continue;
        if (hz < zMin + 0.4 || hz > zMax - 0.4) continue;
        if (bestLen < 0 || dist < bestLen) bestLen = dist;
    }
    return bestLen;
}

function createSunbeamMesh(roof) {
    const rng = makeRng(0x51a7b3e1);
    const geom = new THREE.PlaneGeometry(1, 1, 1, 1);

    const entryArr = new Float32Array(SUNBEAM_COUNT * 3);
    const axisLenArr = new Float32Array(SUNBEAM_COUNT * 4);
    const paramArr = new Float32Array(SUNBEAM_COUNT * 3);
    const beams = [];

    // Distribute 20 beams across the 8 roof glazing bays and 3 cross-aisle lanes.
    for (let i = 0; i < SUNBEAM_COUNT; i++) {
        const lane = i % 3; // left bench, center aisle, right bench
        const alongT = (Math.floor(i / 3) + 0.5) / Math.ceil(SUNBEAM_COUNT / 3);
        const bx = (lane - 1) * 3.65 + (rng() - 0.5) * 1.9;
        const bz = THREE.MathUtils.lerp(roof.zMin + 3.2, roof.zMax - 3.2, alongT) + (rng() - 0.5) * 2.4;
        const halfW = 0.58 + rng() * 0.52;
        const seed = rng();
        const weight = 0.72 + rng() * 0.28;
        beams.push({ x: bx, z: bz, halfW, seed, weight });
        paramArr[i * 3 + 0] = halfW;
        paramArr[i * 3 + 1] = seed;
        paramArr[i * 3 + 2] = weight;
    }

    const entryAttr = new THREE.InstancedBufferAttribute(entryArr, 3);
    const axisLenAttr = new THREE.InstancedBufferAttribute(axisLenArr, 4);
    const paramAttr = new THREE.InstancedBufferAttribute(paramArr, 3);
    geom.setAttribute('aEntry', entryAttr);
    geom.setAttribute('aAxisLen', axisLenAttr);
    geom.setAttribute('aBeamParam', paramAttr);

    const uniforms = {
        uTime: { value: 0 },
        uMotion: { value: 1 },
        uSunDir: { value: new THREE.Vector3(0.32, 0.82, 0.47).normalize() },
        uIntensity: { value: 0 },
        uColor: { value: new THREE.Color(0xfff0cf) },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            attribute vec3 aEntry;
            attribute vec4 aAxisLen;
            attribute vec3 aBeamParam;

            varying vec2 vUv;
            varying vec3 vWorldPos;
            varying float vSeed;
            varying float vWeight;

            void main() {
                vUv = uv;
                vSeed = aBeamParam.y;
                vWeight = aBeamParam.z;

                float beamLen = aAxisLen.w;
                if (beamLen <= 0.001) {
                    vWorldPos = vec3(0.0);
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    return;
                }

                // uv.y = 1 at roof glass entry, 0 near the greenhouse floor.
                float along = 1.0 - uv.y;
                vec3 dir = aAxisLen.xyz;
                vec3 axisPos = aEntry + dir * (along * beamLen);

                // Axial billboarding toward camera around the beam travel axis.
                vec3 toCam = cameraPosition - axisPos;
                vec3 right = cross(dir, toCam);
                float rLen = length(right);
                if (rLen < 0.0005) {
                    right = cross(dir, abs(dir.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0));
                    rLen = max(0.0005, length(right));
                }
                right /= rLen;

                float side = (uv.x - 0.5) * 2.0;
                float flare = mix(0.84, 1.24, along);
                vec3 worldPos = axisPos + right * (side * aBeamParam.x * flare);
                vWorldPos = worldPos;
                gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform float uMotion;
            uniform vec3 uSunDir;
            uniform float uIntensity;
            uniform vec3 uColor;

            varying vec2 vUv;
            varying vec3 vWorldPos;
            varying float vSeed;
            varying float vWeight;

            float hash21(vec2 p) {
                p = fract(p * vec2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return fract(p.x * p.y);
            }

            float vnoise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                float a = hash21(i);
                float b = hash21(i + vec2(1.0, 0.0));
                float c = hash21(i + vec2(0.0, 1.0));
                float d = hash21(i + vec2(1.0, 1.0));
                return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
            }

            void main() {
                // Soft Gaussian cross-section so shafts never show sharp quad edges.
                float xNorm = (vUv.x - 0.5) * 2.0;
                float gauss = exp(-3.5 * xNorm * xNorm) * smoothstep(1.0, 0.72, abs(xNorm));

                // Smooth dissolve below roof pane and above benches/floor.
                float along = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.76, 1.0, vUv.y));

                // Henyey-Greenstein forward scattering (g = 0.58) in humid greenhouse air.
                vec3 camToFrag = vWorldPos - cameraPosition;
                float camDist = length(camToFrag);
                vec3 viewDir = camToFrag / max(0.001, camDist);
                float cosTheta = dot(viewDir, uSunDir);
                float g = 0.58;
                float hgDenom = max(0.08, 1.0 + g * g - 2.0 * g * cosTheta);
                float hg = (1.0 - g * g) / (12.56637 * pow(hgDenom, 1.5));
                float scatter = clamp(0.32 + hg * 0.82, 0.32, 1.0);

                // Gentle drifting dust turbulence through the beam volume.
                float t = uTime * 0.12 * uMotion;
                vec2 nUv = vec2(vUv.x * 2.4 + vSeed * 7.3 + t * 0.65, vUv.y * 3.8 - t);
                float dust = 0.80 + 0.20 * vnoise(nUv);

                // Fade softly if the player walks directly inside a beam.
                float nearFade = smoothstep(0.65, 3.1, camDist);

                float alpha = clamp(uIntensity * gauss * along * scatter * dust * nearFade * vWeight, 0.0, 0.14);
                if (alpha < 0.0015) discard;
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
    });

    const mesh = new THREE.InstancedMesh(geom, material, SUNBEAM_COUNT);
    mesh.name = 'Volumetric greenhouse sunbeams';
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    const identity = new THREE.Matrix4();
    for (let i = 0; i < SUNBEAM_COUNT; i++) mesh.setMatrixAt(i, identity);
    mesh.instanceMatrix.needsUpdate = true;

    return { mesh, beams, entryAttr, axisLenAttr, uniforms };
}

function createDustMotesMesh(roof, flickerPos) {
    const rng = makeRng(0x28c9f417);
    const positions = new Float32Array(MOTE_COUNT * 3);
    const seeds = new Float32Array(MOTE_COUNT * 3);
    const innerHalfW = Math.max(1.0, roof.halfWidth - 0.65);
    const zMin = roof.zMin + 1.2;
    const zMax = roof.zMax - 1.0;

    for (let i = 0; i < MOTE_COUNT; i++) {
        const x = (rng() * 2 - 1) * innerHalfW;
        const ceiling = roof.ridgeY - Math.abs(x) * roof.slope - 0.55;
        const maxY = Math.min(ceiling, 5.8);
        const y = 0.35 + rng() * Math.max(0.5, maxY - 0.35);
        const z = zMin + rng() * (zMax - zMin);

        positions[i * 3 + 0] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;

        seeds[i * 3 + 0] = rng() * Math.PI * 2; // phase
        seeds[i * 3 + 1] = 0.55 + rng() * 0.9;  // convective drift rate
        seeds[i * 3 + 2] = 0.75 + rng() * 0.85; // point size scale
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    geom.computeBoundingSphere();

    const uniforms = {
        uTime: { value: 0 },
        uMotion: { value: 1 },
        uDayness: { value: 1 },
        uTwilight: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.32, 0.82, 0.47).normalize() },
        uLampLevel: { value: 0 },
        uLampFlicker: { value: 1 },
        uFlickerPos: { value: flickerPos.clone() },
        uSunColor: { value: new THREE.Color(0xfff1d4) },
        uLampColor: { value: new THREE.Color(0xffd29a) },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uMotion;
            uniform float uDayness;
            uniform float uTwilight;
            uniform vec3 uSunDir;
            uniform float uLampLevel;
            uniform float uLampFlicker;
            uniform vec3 uFlickerPos;
            uniform vec3 uSunColor;
            uniform vec3 uLampColor;

            attribute vec3 aSeed;

            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                float phase = aSeed.x;
                float speed = aSeed.y;
                float sizeScale = aSeed.z;
                float t = uTime * uMotion;

                // Gentle 100% GPU convective upward drift + slow horizontal swirl.
                vec3 p = position;
                float cycle = fract(t * 0.022 * speed + phase * 0.15915494);
                float liftFade = sin(cycle * 3.14159265);
                p.y += (cycle - 0.5) * 1.15;
                p.x += sin(t * 0.17 * speed + phase) * 0.28 + cos(t * 0.09 + p.z * 0.25) * 0.12;
                p.z += cos(t * 0.15 * speed + phase * 1.37) * 0.28;

                // Keep drifting motes strictly inside the interior volume.
                p.x = clamp(p.x, -7.45, 7.45);
                p.y = clamp(p.y, 0.22, 6.2);
                p.z = clamp(p.z, -44.2, 4.2);

                // Daytime sunlight catchlight modulated by slow roof-bay sunbeam bands.
                float sunGate = uDayness * smoothstep(0.08, 0.42, uSunDir.y);
                float bayWave = 0.55 + 0.45 * sin((p.z - p.y * (uSunDir.z / max(0.25, uSunDir.y))) * 0.72 + phase * 0.35);
                float glint = 0.75 + 0.25 * sin(t * 0.9 * speed + phase * 3.1);
                float sunLight = sunGate * bayWave * glint * 0.26;

                // Analytic nearest-pendant-lamp warm catchlight (lamps at x=+-3, y=2.53, z=0,-4..-36).
                float lx = p.x < 0.0 ? -3.0 : 3.0;
                float lz = clamp(floor(p.z * 0.25 + 0.5) * 4.0, -36.0, 0.0);
                vec3 lampPos = vec3(lx, 2.53, lz);
                vec3 rel = p - lampPos;
                float horizSq = rel.x * rel.x + rel.z * rel.z;
                float below = smoothstep(0.08, -0.25, rel.y) * smoothstep(-2.15, -0.35, rel.y);
                float coneSpread = 0.38 + max(0.0, -rel.y) * 0.62;
                float radial = exp(-horizSq / max(0.12, coneSpread * coneSpread));
                float isFlicker = step(dot(lampPos - uFlickerPos, lampPos - uFlickerPos), 0.05);
                float flick = mix(1.0, uLampFlicker, isFlicker);
                float lampLight = uLampLevel * below * radial * flick * 0.44;

                float totalLight = sunLight + lampLight;
                vColor = (uSunColor * sunLight + uLampColor * lampLight) / max(0.001, totalLight);

                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                float dist = max(0.4, -mv.z);
                float nearFade = smoothstep(0.45, 1.5, dist);
                float farFade = 1.0 - smoothstep(14.0, 28.0, dist);
                vAlpha = clamp(totalLight * liftFade * nearFade * farFade, 0.0, 0.42);

                gl_PointSize = clamp(sizeScale * (15.0 / dist), 1.0, 5.5);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                if (vAlpha < 0.004) discard;
                float d = length(gl_PointCoord - vec2(0.5));
                float falloff = smoothstep(0.5, 0.06, d);
                float alpha = falloff * falloff * vAlpha;
                if (alpha < 0.003) discard;
                gl_FragColor = vec4(vColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    });

    const points = new THREE.Points(geom, material);
    points.name = 'Sunlit greenhouse dust and pollen motes';
    points.frustumCulled = false;
    points.renderOrder = 3;

    return { points, uniforms };
}

function createExteriorMistMesh(roof, getGroundHeight) {
    const rng = makeRng(0x73e41b09);
    const centerZ = (roof.zMin + roof.zMax) * 0.5;
    const parts = [];

    // 16 curved mist curtains placed along the exterior wooded banks 10-34 m outside
    // the greenhouse footprint (never intersecting [-8.5, 8.5] x [-45.5, 5.5]).
    const placements = [
        // West wooded bank (x < -8.5)
        { x: -20.5, z: -38, rotY: Math.PI * 0.50, w: 18, h: 4.8, arch: 1.6 },
        { x: -24.5, z: -24, rotY: Math.PI * 0.47, w: 20, h: 5.4, arch: 2.0 },
        { x: -21.0, z: -10, rotY: Math.PI * 0.53, w: 18, h: 4.9, arch: 1.5 },
        { x: -29.0, z: -31, rotY: Math.PI * 0.48, w: 22, h: 6.0, arch: 2.2 },
        { x: -31.5, z: -15, rotY: Math.PI * 0.52, w: 22, h: 5.8, arch: 2.0 },
        // East wooded bank (x > +8.5)
        { x: 20.5, z: -36, rotY: -Math.PI * 0.50, w: 18, h: 4.8, arch: 1.6 },
        { x: 24.5, z: -22, rotY: -Math.PI * 0.47, w: 20, h: 5.4, arch: 2.0 },
        { x: 21.0, z: -8, rotY: -Math.PI * 0.53, w: 18, h: 4.9, arch: 1.5 },
        { x: 29.5, z: -29, rotY: -Math.PI * 0.48, w: 22, h: 6.0, arch: 2.2 },
        { x: 31.5, z: -13, rotY: -Math.PI * 0.52, w: 22, h: 5.8, arch: 2.0 },
        // North / rear wooded slope (z < -45.5)
        { x: -9.0, z: -59.5, rotY: 0.14, w: 19, h: 5.2, arch: 1.8 },
        { x: 8.5, z: -61.5, rotY: -0.15, w: 19, h: 5.4, arch: 1.8 },
        { x: 0.0, z: -68.5, rotY: 0.03, w: 24, h: 6.2, arch: 2.4 },
        // South / entrance wooded flanks (z > +5.5)
        { x: -10.5, z: 18.5, rotY: Math.PI - 0.18, w: 18, h: 4.8, arch: 1.6 },
        { x: 10.5, z: 19.5, rotY: Math.PI + 0.16, w: 18, h: 4.9, arch: 1.6 },
        { x: 0.0, z: 26.5, rotY: Math.PI + 0.04, w: 22, h: 5.6, arch: 2.0 },
    ];

    const halfFootprintX = roof.halfWidth + 1.5;
    const footZMin = roof.zMin - 1.5;
    const footZMax = roof.zMax + 1.5;

    for (let i = 0; i < MIST_CURTAIN_COUNT; i++) {
        const cfg = placements[i];
        const segX = 6;
        const segY = 2;
        const plane = new THREE.PlaneGeometry(cfg.w, cfg.h, segX, segY);
        const pos = plane.attributes.position;
        const uv = plane.attributes.uv;
        const layerAttr = new Float32Array(pos.count * 2);

        const phaseOffset = rng() * 17.0;
        const driftSign = (i % 2 === 0 ? 1 : -1) * (0.7 + rng() * 0.6);
        const cosR = Math.cos(cfg.rotY);
        const sinR = Math.sin(cfg.rotY);

        for (let v = 0; v < pos.count; v++) {
            const lx = pos.getX(v);
            const ly = pos.getY(v); // -h/2 .. +h/2
            const u = uv.getX(v);
            const vCoord = uv.getY(v);
            // Gentle curved arc + slight backward tilt for organic bank-hugging mist.
            const curveZ = -Math.sin(u * Math.PI) * cfg.arch - vCoord * 0.85;
            let wx = cfg.x + lx * cosR + curveZ * sinR;
            let wz = cfg.z - lx * sinR + curveZ * cosR;

            // Safety push if any curved wing edge ever approaches the footprint margin.
            if (Math.abs(wx) < halfFootprintX && wz > footZMin && wz < footZMax) {
                const dx = wx < 0 ? (-halfFootprintX - wx) : (halfFootprintX - wx);
                const dz = wz < centerZ ? (footZMin - wz) : (footZMax - wz);
                if (Math.abs(dx) < Math.abs(dz)) wx += dx;
                else wz += dz;
            }

            const groundY = safeGroundHeight(getGroundHeight, wx, wz);
            const wy = groundY - 0.35 + (ly + cfg.h * 0.5);
            pos.setXYZ(v, wx, wy, wz);
            layerAttr[v * 2 + 0] = phaseOffset;
            layerAttr[v * 2 + 1] = driftSign;
        }
        plane.setAttribute('aLayer', new THREE.BufferAttribute(layerAttr, 2));
        plane.computeVertexNormals();
        parts.push(plane);
    }

    const geometry = mergeGeometries(parts, false);
    parts.forEach(p => p.dispose());
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const uniforms = {
        uTime: { value: 0 },
        uMotion: { value: 1 },
        uDensity: { value: 0.16 },
        uColor: { value: new THREE.Color(0x6c7c72) },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            attribute vec2 aLayer;
            varying vec2 vUv;
            varying vec2 vLayer;
            varying vec3 vViewPos;
            varying vec3 vViewNormal;

            void main() {
                vUv = uv;
                vLayer = aLayer;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vViewPos = mv.xyz;
                vViewNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform float uMotion;
            uniform float uDensity;
            uniform vec3 uColor;

            varying vec2 vUv;
            varying vec2 vLayer;
            varying vec3 vViewPos;
            varying vec3 vViewNormal;

            float hash21(vec2 p) {
                p = fract(p * vec2(127.1, 311.7));
                p += dot(p, p + 19.19);
                return fract(p.x * p.y);
            }

            float vnoise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                float a = hash21(i);
                float b = hash21(i + vec2(1.0, 0.0));
                float c = hash21(i + vec2(0.0, 1.0));
                float d = hash21(i + vec2(1.0, 1.0));
                return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
            }

            void main() {
                float t = uTime * 0.028 * uMotion * vLayer.y;
                vec2 uv1 = vec2(vUv.x * 2.6 + vLayer.x + t, vUv.y * 1.6 - t * 0.25);
                vec2 uv2 = vec2(vUv.x * 5.8 - t * 1.45 + vLayer.x * 1.7, vUv.y * 3.1 + t * 0.35);
                float n = vnoise(uv1) * 0.65 + vnoise(uv2) * 0.35;
                float wisps = smoothstep(0.30, 0.88, n);

                // Soft feathered borders on all 4 edges + heavier pooling near the ground bank.
                float edgeX = smoothstep(0.0, 0.24, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));
                float edgeY = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.48, 1.0, vUv.y));
                float grazing = pow(abs(dot(normalize(vViewNormal), normalize(-vViewPos))), 0.72);
                float dist = length(vViewPos);
                float nearFade = smoothstep(4.5, 11.5, dist);
                float farFade = 1.0 - smoothstep(46.0, 74.0, dist);

                float alpha = clamp(uDensity * wisps * edgeX * edgeY * grazing * nearFade * farFade, 0.0, 0.34);
                if (alpha < 0.003) discard;
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Drifting exterior woodland mist';
    mesh.renderOrder = 2;

    return { mesh, uniforms };
}

function createLanternGlowMeshes(slots) {
    const count = slots.length;
    const flickerFlags = new Float32Array(count);
    const centers = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
        flickerFlags[i] = slots[i].flicker ? 1 : 0;
        centers[i * 3 + 0] = slots[i].pos.x;
        centers[i * 3 + 1] = slots[i].pos.y;
        centers[i * 3 + 2] = slots[i].pos.z;
    }

    // 1) Soft camera-facing radial Mie bulb halo (1 InstancedMesh).
    const haloGeom = new THREE.PlaneGeometry(0.64, 0.64);
    haloGeom.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
    haloGeom.setAttribute('aFlicker', new THREE.InstancedBufferAttribute(flickerFlags.slice(), 1));

    const haloUniforms = {
        uIntensity: { value: 0 },
        uFlicker: { value: 1 },
        uColor: { value: new THREE.Color(0xffd29a) },
    };

    const haloMat = new THREE.ShaderMaterial({
        uniforms: haloUniforms,
        vertexShader: /* glsl */ `
            attribute vec3 aCenter;
            attribute float aFlicker;

            varying vec2 vUv;
            varying float vFlicker;
            varying float vCamDist;

            void main() {
                vUv = uv;
                vFlicker = aFlicker;
                vec4 mvCenter = viewMatrix * vec4(aCenter, 1.0);
                vCamDist = max(0.2, -mvCenter.z);
                // Spherical billboard in view space centered on the Edison bulb.
                mvCenter.xy += position.xy;
                gl_Position = projectionMatrix * mvCenter;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uIntensity;
            uniform float uFlicker;
            uniform vec3 uColor;

            varying vec2 vUv;
            varying float vFlicker;
            varying float vCamDist;

            void main() {
                vec2 p = (vUv - 0.5) * 2.0;
                float r2 = dot(p, p);
                if (r2 > 1.0) discard;
                // Dual-lobe Mie glow: warm core + soft dusty scatter halo.
                float mie = exp(-r2 * 10.5) * 0.72 + exp(-r2 * 2.8) * 0.28;
                // Attenuate above the bulb center where the opaque metal hood shields it.
                float hoodMask = smoothstep(0.62, -0.18, p.y);
                float nearFade = smoothstep(0.35, 1.15, vCamDist);
                float flick = mix(1.0, uFlicker, vFlicker);
                float alpha = clamp(uIntensity * mie * hoodMask * nearFade * flick, 0.0, 0.42);
                if (alpha < 0.002) discard;
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
    });

    const haloMesh = new THREE.InstancedMesh(haloGeom, haloMat, count);
    haloMesh.name = 'Pendant lantern Mie glow halos';
    haloMesh.visible = false;
    haloMesh.frustumCulled = false;
    haloMesh.renderOrder = 4;

    // 2) Restrained downward lit-air glow veil with steep axial Fresnel fade (1 InstancedMesh).
    const veilHeight = 1.16;
    const veilGeom = new THREE.CylinderGeometry(0.27, 0.76, veilHeight, 20, 1, true);
    veilGeom.setAttribute('aFlicker', new THREE.InstancedBufferAttribute(flickerFlags.slice(), 1));

    const veilUniforms = {
        uIntensity: { value: 0 },
        uFlicker: { value: 1 },
        uColor: { value: new THREE.Color(0xffd7a6) },
    };

    const veilMat = new THREE.ShaderMaterial({
        uniforms: veilUniforms,
        vertexShader: /* glsl */ `
            attribute float aFlicker;
            varying vec2 vUv;
            varying vec3 vViewPos;
            varying vec3 vViewNormal;
            varying float vFlicker;

            void main() {
                vUv = uv;
                vFlicker = aFlicker;
                vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
                vViewPos = mvPos.xyz;
                vViewNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mvPos;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uIntensity;
            uniform float uFlicker;
            uniform vec3 uColor;

            varying vec2 vUv;
            varying vec3 vViewPos;
            varying vec3 vViewNormal;
            varying float vFlicker;

            void main() {
                vec3 n = normalize(vViewNormal);
                vec3 v = normalize(-vViewPos);
                // Steep axial Fresnel on FrontSide dissolves completely before the silhouette edge
                // so the lantern emits a soft misty air scatter instead of a hard cone outline.
                float ndotv = max(dot(n, v), 0.0);
                float facing = pow(ndotv, 5.0);
                float along = (1.0 - smoothstep(0.86, 1.0, vUv.y))
                            * pow(smoothstep(0.0, 0.78, vUv.y), 1.65);
                float nearFade = smoothstep(0.65, 2.2, length(vViewPos));
                float flick = mix(1.0, uFlicker, vFlicker);
                float alpha = clamp(uIntensity * facing * along * nearFade * flick, 0.0, 0.065);
                if (alpha < 0.0012) discard;
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.FrontSide,
    });

    const veilMesh = new THREE.InstancedMesh(veilGeom, veilMat, count);
    veilMesh.name = 'Pendant lantern lit-air veils';
    veilMesh.visible = false;
    veilMesh.renderOrder = 3;

    const m = new THREE.Matrix4();
    const hoodRimOffset = -0.05; // bulb sits 5 cm above hood rim (y=2.53 -> rim y=2.48)
    for (let i = 0; i < count; i++) {
        const p = slots[i].pos;
        m.makeTranslation(p.x, p.y, p.z);
        haloMesh.setMatrixAt(i, m);
        m.makeTranslation(p.x, p.y + hoodRimOffset - veilHeight * 0.5, p.z);
        veilMesh.setMatrixAt(i, m);
    }
    haloMesh.instanceMatrix.needsUpdate = true;
    veilMesh.instanceMatrix.needsUpdate = true;
    veilMesh.computeBoundingSphere?.();

    return { haloMesh, haloUniforms, veilMesh, veilUniforms };
}

export function createGreenhouseAtmosphere(scene, options = {}) {
    const roof = normalizeRoofShape(options.roofShape);
    const flickerLampIndex = Number.isInteger(options.flickerLampIndex)
        ? options.flickerLampIndex : DEFAULT_FLICKER_INDEX;
    const prefersReducedMotion = Boolean(options.prefersReducedMotion);
    const slots = resolveLampSlots(options.lampSlots, flickerLampIndex);
    const flickerSlot = slots.find(s => s.flicker) ?? slots[Math.min(flickerLampIndex, slots.length - 1)];

    const group = new THREE.Group();
    group.name = 'Greenhouse atmospheric layers';

    const sunbeams = createSunbeamMesh(roof);
    const motes = createDustMotesMesh(roof, flickerSlot.pos);
    const mist = createExteriorMistMesh(roof, options.getGroundHeight);
    const lanterns = createLanternGlowMeshes(slots);

    group.add(sunbeams.mesh, motes.points, mist.mesh, lanterns.haloMesh, lanterns.veilMesh);
    if (scene && typeof scene.add === 'function') scene.add(group);

    // Pre-allocated scratch objects: zero per-frame JS allocations in update().
    const _sunDir = new THREE.Vector3(0.32, 0.82, 0.47).normalize();
    const _lastBuiltSun = new THREE.Vector3(NaN, NaN, NaN);
    const _daySunColor = new THREE.Color(0xfff1d4);
    const _clearSunColor = new THREE.Color(0xfff3c8);
    const _coolSunColor = new THREE.Color(0xdbe8f2);
    const _twilightSunColor = new THREE.Color(0xffb56b);
    const _emberLampColor = new THREE.Color(0xff5a14);
    const _warmLampColor = new THREE.Color(0xffd7a4);
    const _defaultDayFog = new THREE.Color(0x667568);
    const _defaultNightFog = new THREE.Color(0x0b141b);
    const _snowMistTint = new THREE.Color(0xc8d8e6);
    const _lightningMistTint = new THREE.Color(0xcbdcff);
    const _mistColorScratch = new THREE.Color();

    let elapsed = 0;
    let activeBeams = 0;
    let disposed = false;

    const motionScale = prefersReducedMotion ? 0.0 : 1.0;
    sunbeams.uniforms.uMotion.value = motionScale;
    motes.uniforms.uMotion.value = motionScale;
    mist.uniforms.uMotion.value = motionScale;

    function rebuildSunbeams() {
        const { beams, entryAttr, axisLenAttr } = sunbeams;
        const entryArr = entryAttr.array;
        const axisArr = axisLenAttr.array;
        const dx = -_sunDir.x;
        const dy = -_sunDir.y;
        const dz = -_sunDir.z;
        let count = 0;

        for (let i = 0; i < beams.length; i++) {
            const b = beams[i];
            const len = _sunDir.y > 0.08 ? traceBeamToRoof(b.x, b.z, _sunDir, roof) : -1;
            if (len > 0) {
                entryArr[i * 3 + 0] = b.x + _sunDir.x * len;
                entryArr[i * 3 + 1] = 0.06 + _sunDir.y * len;
                entryArr[i * 3 + 2] = b.z + _sunDir.z * len;
                axisArr[i * 4 + 0] = dx;
                axisArr[i * 4 + 1] = dy;
                axisArr[i * 4 + 2] = dz;
                axisArr[i * 4 + 3] = len;
                count++;
            } else {
                entryArr[i * 3 + 0] = 0;
                entryArr[i * 3 + 1] = 0;
                entryArr[i * 3 + 2] = 0;
                axisArr[i * 4 + 0] = 0;
                axisArr[i * 4 + 1] = -1;
                axisArr[i * 4 + 2] = 0;
                axisArr[i * 4 + 3] = 0;
            }
        }
        activeBeams = count;
        entryAttr.needsUpdate = true;
        axisLenAttr.needsUpdate = true;
        _lastBuiltSun.copy(_sunDir);
    }

    function setSunDirection(sunDir) {
        if (disposed || !sunDir) return;
        const x = Number.isFinite(sunDir.x) ? sunDir.x : 0;
        const y = Number.isFinite(sunDir.y) ? sunDir.y : 1;
        const z = Number.isFinite(sunDir.z) ? sunDir.z : 0;
        const lenSq = x * x + y * y + z * z;
        if (lenSq < 1e-8) return;
        const inv = 1 / Math.sqrt(lenSq);
        _sunDir.set(x * inv, y * inv, z * inv);
        sunbeams.uniforms.uSunDir.value.copy(_sunDir);
        motes.uniforms.uSunDir.value.copy(_sunDir);
        if (_lastBuiltSun.distanceToSquared(_sunDir) > 1e-7) {
            rebuildSunbeams();
        }
    }

    // Initialize beam geometry for the default sun vector.
    rebuildSunbeams();

    function update(state = {}) {
        if (disposed) return;

        if (Number.isFinite(state.time)) {
            elapsed = state.time;
        } else if (Number.isFinite(state.dt)) {
            elapsed += Math.max(0, state.dt);
        }

        if (state.sunDir) setSunDirection(state.sunDir);

        const dayness = Number.isFinite(state.dayness)
            ? THREE.MathUtils.clamp(state.dayness, 0, 1) : 1;
        const nightness = Number.isFinite(state.nightness)
            ? THREE.MathUtils.clamp(state.nightness, 0, 1) : (1 - dayness);
        const twilight = Number.isFinite(state.twilight)
            ? THREE.MathUtils.clamp(state.twilight, 0, 1) : (1 - Math.abs(dayness * 2 - 1));
        const rainIntensity = Number.isFinite(state.rainIntensity)
            ? THREE.MathUtils.clamp(state.rainIntensity, 0, 1) : 0;
        const snowIntensity = Number.isFinite(state.snowIntensity)
            ? THREE.MathUtils.clamp(state.snowIntensity, 0, 1) : 0;
        const lightningFlash = Number.isFinite(state.lightningFlash)
            ? THREE.MathUtils.clamp(state.lightningFlash, 0, 1) : 0;
        const hasCloudCover = Number.isFinite(state.cloudCover);
        const cloudFrac = hasCloudCover
            ? THREE.MathUtils.clamp(state.cloudCover > 1 ? state.cloudCover / 100 : state.cloudCover, 0, 1)
            : null;
        const hasSunbeamScale = Number.isFinite(state.sunbeamScale);
        const hasFogDensity = Number.isFinite(state.fogDensity);

        const rawLampLevel = Number.isFinite(state.lampLevel)
            ? state.lampLevel
            : (Number.isFinite(state.lampState?.level) ? state.lampState.level : 0);
        const lampLevel = THREE.MathUtils.clamp(rawLampLevel, 0, 1);
        const rawFlicker = Number.isFinite(state.lampFlicker)
            ? state.lampFlicker
            : (Number.isFinite(state.lampState?.flicker) ? state.lampState.flicker : 1);
        const lampFlicker = THREE.MathUtils.clamp(rawFlicker, 0, 1.5);

        // 1) Volumetric sunbeams: crisp golden shafts on clear sunny days, diffused & muted under clouds/rain/storm.
        const elevGate = THREE.MathUtils.smoothstep(_sunDir.y, 0.14, 0.48);
        let weatherBeamFactor;
        if (hasSunbeamScale) {
            weatherBeamFactor = THREE.MathUtils.clamp(state.sunbeamScale, 0, 1.5);
        } else if (hasCloudCover) {
            weatherBeamFactor = (1.18 - cloudFrac * 0.78) * (1.0 - rainIntensity * 0.45 - snowIntensity * 0.35);
        } else {
            weatherBeamFactor = (1.0 - rainIntensity * 0.42) * (1.0 - snowIntensity * 0.35);
        }
        const beamBase = hasSunbeamScale ? 0.112 : 0.132;
        const beamIntensity = Math.min(MAX_SUNBEAM_OPACITY, Math.max(0, beamBase * dayness * elevGate * weatherBeamFactor));
        sunbeams.uniforms.uTime.value = elapsed;
        sunbeams.uniforms.uIntensity.value = beamIntensity;
        sunbeams.uniforms.uColor.value.copy(_daySunColor);
        if (weatherBeamFactor > 1.0) {
            sunbeams.uniforms.uColor.value.lerp(_clearSunColor, Math.min(1, (weatherBeamFactor - 1.0) * 2.5));
        } else if (snowIntensity > 0.05 || (hasCloudCover && cloudFrac > 0.65)) {
            const coolMix = Math.min(0.45, snowIntensity * 0.45 + (hasCloudCover ? Math.max(0, cloudFrac - 0.65) * 0.5 : 0));
            sunbeams.uniforms.uColor.value.lerp(_coolSunColor, coolMix);
        }
        sunbeams.uniforms.uColor.value.lerp(_twilightSunColor, twilight * 0.78);
        sunbeams.mesh.visible = beamIntensity > 0.0015 && activeBeams > 0;

        // 2) Floating sunlit & lamp-lit dust/pollen motes.
        motes.uniforms.uTime.value = elapsed;
        motes.uniforms.uDayness.value = dayness * THREE.MathUtils.clamp(weatherBeamFactor, 0.08, 1.25);
        motes.uniforms.uTwilight.value = twilight;
        motes.uniforms.uLampLevel.value = lampLevel;
        motes.uniforms.uLampFlicker.value = lampFlicker;
        motes.uniforms.uSunColor.value.copy(sunbeams.uniforms.uColor.value);
        motes.uniforms.uLampColor.value.copy(_emberLampColor).lerp(_warmLampColor, THREE.MathUtils.smoothstep(lampLevel, 0.05, 0.75));
        motes.points.visible = (dayness * elevGate * Math.max(0.1, weatherBeamFactor) > 0.01) || (lampLevel > 0.004);

        // 3) Exterior drifting woodland mist harmonized with scene fog/sky & local weather fogDensity.
        mist.uniforms.uTime.value = elapsed;
        const fogCol = state.fogColor ?? scene?.fog?.color;
        if (fogCol && fogCol.isColor) {
            _mistColorScratch.copy(fogCol);
        } else {
            _mistColorScratch.copy(_defaultDayFog).lerp(_defaultNightFog, nightness * nightness);
        }
        if (snowIntensity > 0.01) {
            _mistColorScratch.lerp(_snowMistTint, snowIntensity * 0.24 * (0.35 + 0.65 * dayness));
        }
        if (lightningFlash > 0.005) {
            _mistColorScratch.lerp(_lightningMistTint, lightningFlash * 0.55);
        }
        // Subtle lift so mist reads as illuminated humid air without glowing at night.
        const lift = 1.08 + twilight * 0.08 - nightness * 0.12 + lightningFlash * 0.35;
        mist.uniforms.uColor.value.copy(_mistColorScratch).multiplyScalar(lift);
        if (hasFogDensity) {
            const fd = THREE.MathUtils.clamp(state.fogDensity, 0, 1);
            // Clear (~0.14): light airy veil (~0.10); Fog (1.0): rich moody woodland layers (~0.34, no whiteout).
            mist.uniforms.uDensity.value = 0.065 + fd * 0.275 + twilight * 0.025 + nightness * 0.015;
        } else {
            mist.uniforms.uDensity.value = 0.13 + twilight * 0.045 + rainIntensity * 0.055 + snowIntensity * 0.04 + nightness * 0.02;
        }

        // 4) Warm volumetric lantern glow halos & downward lit-air veils (hidden cleanly in daylight).
        const lampsLit = lampLevel > 0.004;
        lanterns.haloMesh.visible = lampsLit;
        lanterns.veilMesh.visible = lampsLit;
        if (lampsLit) {
            const ramp = lampLevel * lampLevel;
            const duskBoost = 0.45 + 0.55 * nightness;
            lanterns.haloUniforms.uIntensity.value = 0.34 * ramp * duskBoost;
            lanterns.haloUniforms.uFlicker.value = lampFlicker;
            lanterns.haloUniforms.uColor.value.copy(motes.uniforms.uLampColor.value);

            lanterns.veilUniforms.uIntensity.value = Math.min(MAX_VEIL_OPACITY, 0.052 * ramp * duskBoost);
            lanterns.veilUniforms.uFlicker.value = lampFlicker;
            lanterns.veilUniforms.uColor.value.copy(motes.uniforms.uLampColor.value);
        } else {
            lanterns.haloUniforms.uIntensity.value = 0;
            lanterns.veilUniforms.uIntensity.value = 0;
        }
    }

    function countGeometryTriangles(geom) {
        if (!geom) return 0;
        if (geom.index) return geom.index.count / 3;
        return (geom.attributes.position?.count ?? 0) / 3;
    }

    function stats() {
        const meshes = [sunbeams.mesh, motes.points, mist.mesh, lanterns.haloMesh, lanterns.veilMesh];
        const visibleDraws = meshes.reduce((acc, obj) => acc + (obj.visible ? 1 : 0), 0);
        const triangles =
            countGeometryTriangles(sunbeams.mesh.geometry) * SUNBEAM_COUNT +
            countGeometryTriangles(mist.mesh.geometry) +
            countGeometryTriangles(lanterns.haloMesh.geometry) * slots.length +
            countGeometryTriangles(lanterns.veilMesh.geometry) * slots.length;
        return {
            drawCalls: meshes.length,
            visibleDrawCalls: visibleDraws,
            triangles: Math.round(triangles),
            sunbeamCount: SUNBEAM_COUNT,
            activeSunbeams: activeBeams,
            moteCount: MOTE_COUNT,
            mistCurtains: MIST_CURTAIN_COUNT,
            lampGlowCount: slots.length,
            flickerLampIndex,
            prefersReducedMotion,
            maxSunbeamOpacity: MAX_SUNBEAM_OPACITY,
            maxVeilOpacity: MAX_VEIL_OPACITY,
        };
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        sunbeams.mesh.geometry.dispose();
        sunbeams.mesh.material.dispose();
        motes.points.geometry.dispose();
        motes.points.material.dispose();
        mist.mesh.geometry.dispose();
        mist.mesh.material.dispose();
        lanterns.haloMesh.geometry.dispose();
        lanterns.haloMesh.material.dispose();
        lanterns.veilMesh.geometry.dispose();
        lanterns.veilMesh.material.dispose();
        group.removeFromParent();
    }

    return {
        group,
        update,
        setSunDirection,
        stats,
        dispose,
    };
}
