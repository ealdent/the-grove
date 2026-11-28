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

const DEFAULT_RAIN_INTENSITY = 0;
const RAIN_STREAK_COUNT = 1200;
const SNOW_FLAKE_COUNT = 1400;
const SPLASH_DROP_COUNT = 220;
const WATER_SPRAY_COUNT = 48;
const WATER_SPRAY_DURATION = 1.22;
const EXTERIOR_MARGIN = 0.24;
const ROOF_CLEARANCE = 0.16;
const VISIBILITY_THRESHOLD = 0.01;
const WEATHER_LERP_TAU = 1.0; // ~3 s to reach 95% of new weather target

function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function normalizeEnvelope(bounds, roofShape) {
    const halfWidth = Number.isFinite(roofShape?.halfWidth) && roofShape.halfWidth > 0
        ? roofShape.halfWidth
        : (Number.isFinite(bounds?.maxX) && Number.isFinite(bounds?.minX)
            ? (bounds.maxX - bounds.minX) * 0.5 : DEFAULT_ROOF_SHAPE.halfWidth);
    const wallTopY = Number.isFinite(roofShape?.wallTopY) && roofShape.wallTopY > 0
        ? roofShape.wallTopY : DEFAULT_ROOF_SHAPE.wallTopY;
    const ridgeY = Number.isFinite(roofShape?.ridgeY) && roofShape.ridgeY > wallTopY
        ? roofShape.ridgeY : DEFAULT_ROOF_SHAPE.ridgeY;
    const zMin = Number.isFinite(roofShape?.zMin)
        ? roofShape.zMin : (Number.isFinite(bounds?.minZ) ? bounds.minZ : DEFAULT_ROOF_SHAPE.zMin);
    const zMax = Number.isFinite(roofShape?.zMax)
        ? roofShape.zMax : (Number.isFinite(bounds?.maxZ) ? bounds.maxZ : DEFAULT_ROOF_SHAPE.zMax);
    return {
        wallTopY,
        ridgeY,
        halfWidth,
        zMin,
        zMax,
        slope: (ridgeY - wallTopY) / halfWidth,
    };
}

function safeGroundY(getGroundHeight, x, z) {
    if (typeof getGroundHeight === 'function') {
        try {
            const h = getGroundHeight(x, z);
            if (Number.isFinite(h)) return h;
        } catch {
            // Fall through to shared terrain or flat fallback
        }
    }
    if (Math.abs(x) <= 100 && Math.abs(z) <= 100) {
        try {
            return getWoodlandGroundHeight(x, z);
        } catch {
            return 0;
        }
    }
    return 0;
}

/** Exact analytic gable roof height at world X. */
export function greenhouseRoofY(x, roofShape = DEFAULT_ROOF_SHAPE) {
    const env = normalizeEnvelope(null, roofShape);
    return env.ridgeY - Math.abs(x) * env.slope;
}

/** Exact analytic test for whether a world point lies inside the greenhouse interior prism. */
export function isInsideGreenhouseInterior(x, y, z, roofShape = DEFAULT_ROOF_SHAPE, margin = 0) {
    const env = normalizeEnvelope(null, roofShape);
    if (Math.abs(x) >= env.halfWidth + margin) return false;
    if (z <= env.zMin - margin || z >= env.zMax + margin) return false;
    const roofY = env.ridgeY - Math.abs(x) * env.slope + margin;
    return y >= -0.05 && y < roofY;
}

/** Mirror of the GPU raindrop kinematics used for deterministic unit-test verification. */
export function evaluateRainStreakWorldBounds(anchor, params, state, env) {
    const { x: ax, y: groundY, z: az } = anchor;
    const { phase, speed, length, rank, overhead } = params;
    const { time, rainIntensity, windX, windZ } = state;

    if (rainIntensity <= 0.005 || rank > rainIntensity) {
        return { visible: false, top: null, bottom: null };
    }

    const cycleHeight = overhead > 0.5 ? 12.5 : 19.0;
    const frac = ((time * speed) / cycleHeight + phase) % 1;
    const u = frac < 0 ? frac + 1 : frac;
    const fallDist = u * cycleHeight;

    const driftX = windX * 2.1;
    const driftZ = windZ * 2.1;
    const vLen = Math.hypot(driftX, -1.0, driftZ);
    const vx = driftX / vLen;
    const vy = -1.0 / vLen;
    const vz = driftZ / vLen;

    let baseY;
    if (overhead > 0.5) {
        const rx = env.ridgeY - Math.abs(ax) * env.slope + ROOF_CLEARANCE;
        baseY = rx + (1.0 - u) * cycleHeight;
    } else {
        baseY = groundY + (1.0 - u) * cycleHeight;
    }

    const cx = ax + (fallDist - cycleHeight * 0.5) * (windX * 0.16);
    const cz = az + (fallDist - cycleHeight * 0.5) * (windZ * 0.16);

    const halfLen = length * 0.5;
    let tx = cx - vx * halfLen;
    let ty = baseY - vy * halfLen;
    let tz = cz - vz * halfLen;
    let bx = cx + vx * halfLen;
    let by = baseY + vy * halfLen;
    let bz = cz + vz * halfLen;

    // Exact analytic clipping against the greenhouse glass footprint and pitched roof.
    const inFootprintTop = Math.abs(tx) < env.halfWidth + EXTERIOR_MARGIN
        && tz > env.zMin - EXTERIOR_MARGIN && tz < env.zMax + EXTERIOR_MARGIN;
    const inFootprintBot = Math.abs(bx) < env.halfWidth + EXTERIOR_MARGIN
        && bz > env.zMin - EXTERIOR_MARGIN && bz < env.zMax + EXTERIOR_MARGIN;

    if (inFootprintTop || inFootprintBot) {
        const roofTop = env.ridgeY - Math.abs(tx) * env.slope + ROOF_CLEARANCE;
        const roofBot = env.ridgeY - Math.abs(bx) * env.slope + ROOF_CLEARANCE;
        if (overhead < 0.5) {
            if (by < roofBot || ty < roofTop) {
                return { visible: false, top: null, bottom: null };
            }
        } else {
            if (ty <= roofTop) {
                return { visible: false, top: null, bottom: null };
            }
            if (by < roofBot) {
                by = roofBot;
            }
        }
    }

    if (by < groundY) {
        if (ty <= groundY) return { visible: false, top: null, bottom: null };
        by = groundY;
    }

    return {
        visible: true,
        top: { x: tx, y: ty, z: tz },
        bottom: { x: bx, y: by, z: bz },
    };
}

/** Mirror of the GPU exterior snowfall kinematics used for deterministic interior-exclusion verification. */
export function evaluateSnowFlakeWorldPos(anchor, params, state, env) {
    const { x: ax, y: groundY, z: az } = anchor;
    const { phase, speed, size, rank, overhead, flutterAmp, flutterFreq } = params;
    const { time, snowIntensity, windX, windZ, motion = 1 } = state;

    if (snowIntensity < VISIBILITY_THRESHOLD || rank > snowIntensity) {
        return { visible: false, pos: null, radius: size };
    }

    const cycleHeight = overhead > 0.5 ? 9.0 : 12.0;
    const t = time * (0.10 + 0.90 * motion);
    const frac = ((t * speed) / cycleHeight + phase) % 1;
    const u = frac < 0 ? frac + 1 : frac;
    const fallDist = u * cycleHeight;

    const roofAtAnchor = env.ridgeY - Math.abs(ax) * env.slope + ROOF_CLEARANCE + size;
    const baseY = (overhead > 0.5 ? roofAtAnchor : groundY) + (1.0 - u) * cycleHeight;

    const wobbleT = t * flutterFreq + phase * Math.PI * 2;
    const cx = ax + (fallDist - cycleHeight * 0.5) * (windX * 0.48) + Math.sin(wobbleT) * flutterAmp;
    const cz = az + (fallDist - cycleHeight * 0.5) * (windZ * 0.48) + Math.cos(wobbleT * 0.83 + phase * 3.1) * flutterAmp;

    const margin = EXTERIOR_MARGIN + size;
    const clearance = ROOF_CLEARANCE + size;
    const inFoot = Math.abs(cx) < env.halfWidth + margin
        && cz > env.zMin - margin && cz < env.zMax + margin;

    if (inFoot) {
        const roofAtPos = env.ridgeY - Math.abs(cx) * env.slope + clearance;
        if (baseY <= roofAtPos) {
            return { visible: false, pos: null, radius: size };
        }
    }

    if (baseY <= groundY + size * 0.5) {
        return { visible: false, pos: null, radius: size };
    }

    return {
        visible: true,
        pos: { x: cx, y: baseY, z: cz },
        radius: size,
    };
}

function createRainStreaksMesh(env, getGroundHeight, sharedUniforms) {
    const rng = makeRng(0x9a41c23d);
    const geom = new THREE.PlaneGeometry(1, 1, 1, 1);

    const anchorArr = new Float32Array(RAIN_STREAK_COUNT * 3); // x, groundY, z
    const paramArr = new Float32Array(RAIN_STREAK_COUNT * 4);  // phase, speed, length, rank
    const metaArr = new Float32Array(RAIN_STREAK_COUNT * 2);   // overheadFlag (0|1), width

    const overheadCount = Math.floor(RAIN_STREAK_COUNT * 0.25); // 300 overhead streaks
    const padX = env.halfWidth + 0.55;
    const padZMin = env.zMin - 0.55;
    const padZMax = env.zMax + 0.55;

    for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
        let ax, az, overhead;
        if (i < overheadCount) {
            // Overhead band falling directly onto the pitched glass roof panels.
            ax = (rng() * 2 - 1) * (env.halfWidth + 1.2);
            az = env.zMin - 1.0 + rng() * (env.zMax - env.zMin + 2.0);
            overhead = 1.0;
        } else {
            // Surrounding woodland/exterior perimeter strictly outside the walls.
            for (let tries = 0; tries < 24; tries++) {
                ax = (rng() * 2 - 1) * 23.0;
                az = (env.zMin - 13.0) + rng() * ((env.zMax + 13.0) - (env.zMin - 13.0));
                const insidePad = Math.abs(ax) < padX && az > padZMin && az < padZMax;
                if (!insidePad) break;
            }
            // Guarantee outside pad even in worst RNG draw.
            if (Math.abs(ax) < padX && az > padZMin && az < padZMax) {
                ax = ax < 0 ? -padX - 0.5 - rng() * 6 : padX + 0.5 + rng() * 6;
            }
            overhead = 0.0;
        }

        const groundY = safeGroundY(getGroundHeight, ax, az);
        anchorArr[i * 3 + 0] = ax;
        anchorArr[i * 3 + 1] = groundY;
        anchorArr[i * 3 + 2] = az;

        paramArr[i * 4 + 0] = rng();                       // phase 0..1
        paramArr[i * 4 + 1] = 11.5 + rng() * 5.0;          // speed m/s
        paramArr[i * 4 + 2] = 0.44 + rng() * 0.36;         // streak length m
        paramArr[i * 4 + 3] = (i + rng() * 0.85) / RAIN_STREAK_COUNT; // progressive density rank

        metaArr[i * 2 + 0] = overhead;
        metaArr[i * 2 + 1] = 0.0085 + rng() * 0.0055;      // thin natural streak width m
    }

    geom.setAttribute('aAnchor', new THREE.InstancedBufferAttribute(anchorArr, 3));
    geom.setAttribute('aParam', new THREE.InstancedBufferAttribute(paramArr, 4));
    geom.setAttribute('aMeta', new THREE.InstancedBufferAttribute(metaArr, 2));

    const uniforms = {
        uTime: sharedUniforms.uTime,
        uRainIntensity: sharedUniforms.uRainIntensity,
        uWindDir: sharedUniforms.uWindDir,
        uMotion: { value: 1 },
        uColor: { value: new THREE.Color(0xc4d4dc) },
        uDayness: { value: 1 },
        uHalfWidth: { value: env.halfWidth },
        uZMin: { value: env.zMin },
        uZMax: { value: env.zMax },
        uRoofRidgeY: { value: env.ridgeY },
        uRoofSlope: { value: env.slope },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uRainIntensity;
            uniform vec2 uWindDir;
            uniform float uMotion;
            uniform float uHalfWidth;
            uniform float uZMin;
            uniform float uZMax;
            uniform float uRoofRidgeY;
            uniform float uRoofSlope;

            attribute vec3 aAnchor;
            attribute vec4 aParam;
            attribute vec2 aMeta;

            varying vec2 vUv;
            varying float vAlpha;

            void main() {
                vUv = uv;
                float phase = aParam.x;
                float speed = aParam.y;
                float streakLen = aParam.z;
                float rank = aParam.w;
                float overhead = aMeta.x;
                float streakWidth = aMeta.y;

                if (uRainIntensity <= 0.005 || rank > uRainIntensity) {
                    vAlpha = 0.0;
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    return;
                }

                float cycleHeight = mix(19.0, 12.5, overhead);
                float t = uTime * mix(0.12, 1.0, uMotion);
                float u = fract((t * speed) / cycleHeight + phase);
                float fallDist = u * cycleHeight;

                vec3 vel = normalize(vec3(uWindDir.x * 2.1, -1.0, uWindDir.y * 2.1));

                float roofAtAnchor = uRoofRidgeY - abs(aAnchor.x) * uRoofSlope + 0.16;
                float baseY = mix(aAnchor.y, roofAtAnchor, overhead) + (1.0 - u) * cycleHeight;

                float cx = aAnchor.x + (fallDist - cycleHeight * 0.5) * (uWindDir.x * 0.16);
                float cz = aAnchor.z + (fallDist - cycleHeight * 0.5) * (uWindDir.y * 0.16);

                float halfLen = streakLen * 0.5;
                vec3 pTop = vec3(cx, baseY, cz) - vel * halfLen;
                vec3 pBot = vec3(cx, baseY, cz) + vel * halfLen;

                // Exact analytic roof & glass-wall envelope clipping so ZERO rain enters interior.
                float margin = 0.24;
                bool inTop = abs(pTop.x) < (uHalfWidth + margin) && pTop.z > (uZMin - margin) && pTop.z < (uZMax + margin);
                bool inBot = abs(pBot.x) < (uHalfWidth + margin) && pBot.z > (uZMin - margin) && pBot.z < (uZMax + margin);

                if (inTop || inBot) {
                    float roofTop = uRoofRidgeY - abs(pTop.x) * uRoofSlope + 0.16;
                    float roofBot = uRoofRidgeY - abs(pBot.x) * uRoofSlope + 0.16;
                    if (overhead < 0.5) {
                        if (pBot.y < roofBot || pTop.y < roofTop) {
                            vAlpha = 0.0;
                            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                            return;
                        }
                    } else {
                        if (pTop.y <= roofTop) {
                            vAlpha = 0.0;
                            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                            return;
                        }
                        pBot.y = max(pBot.y, roofBot);
                    }
                }

                if (pTop.y <= aAnchor.y) {
                    vAlpha = 0.0;
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    return;
                }
                pBot.y = max(pBot.y, aAnchor.y);

                vec3 axisPos = mix(pBot, pTop, uv.y);
                vec3 toCam = cameraPosition - axisPos;
                float camDist = length(toCam);
                vec3 right = cross(vel, toCam);
                float rLen = length(right);
                if (rLen < 0.0005) {
                    right = cross(vel, vec3(1.0, 0.0, 0.0));
                    rLen = max(0.0005, length(right));
                }
                right /= rLen;

                // Gently widen distant streaks sub-pixel so they don't alias out cleanly.
                float distW = streakWidth * clamp(1.0 + camDist * 0.035, 1.0, 2.2);
                vec3 worldPos = axisPos + right * ((uv.x - 0.5) * 2.0 * distW);

                float nearFade = smoothstep(0.6, 2.2, camDist);
                float farFade = 1.0 - smoothstep(20.0, 34.0, camDist);
                float densityFade = smoothstep(rank, min(1.0, rank + 0.12), uRainIntensity);
                vAlpha = nearFade * farFade * densityFade * mix(0.18, 0.34, uRainIntensity);

                gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying vec2 vUv;
            varying float vAlpha;

            void main() {
                if (vAlpha < 0.004) discard;
                float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
                float radial = smoothstep(0.0, 0.85, across);
                // Motion-blurred drop: crisper leading bead at bottom (vUv.y ~ 0.12), wispy tail up top.
                float along = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.16, 1.0, vUv.y));
                float alpha = vAlpha * radial * along;
                if (alpha < 0.003) discard;
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
    });

    const mesh = new THREE.InstancedMesh(geom, material, RAIN_STREAK_COUNT);
    mesh.name = 'Angled exterior rainfall';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    const identity = new THREE.Matrix4();
    for (let i = 0; i < RAIN_STREAK_COUNT; i++) mesh.setMatrixAt(i, identity);
    mesh.instanceMatrix.needsUpdate = true;

    return { mesh, uniforms, anchorArr, paramArr, metaArr };
}

function createSnowflakesMesh(env, getGroundHeight, sharedUniforms) {
    const rng = makeRng(0x52c87f19);
    const geom = new THREE.PlaneGeometry(1, 1, 1, 1);

    const anchorArr = new Float32Array(SNOW_FLAKE_COUNT * 3); // x, groundY, z
    const paramArr = new Float32Array(SNOW_FLAKE_COUNT * 4);  // phase, fallSpeed, size, rank
    const metaArr = new Float32Array(SNOW_FLAKE_COUNT * 4);   // overheadFlag, flutterAmp, flutterFreq, spinRate

    const overheadCount = Math.floor(SNOW_FLAKE_COUNT * 0.30);
    const nearShellCount = Math.floor(SNOW_FLAKE_COUNT * 0.48); // overhead + nearShell = 78% close to glass
    const padX = env.halfWidth + 0.85;
    const padZMin = env.zMin - 0.85;
    const padZMax = env.zMax + 0.85;

    for (let i = 0; i < SNOW_FLAKE_COUNT; i++) {
        let ax, az, overhead;
        if (i < overheadCount) {
            // Overhead snow tumbling directly above the pitched glass roof panels.
            ax = (rng() * 2 - 1) * (env.halfWidth + 1.4);
            az = env.zMin - 1.5 + rng() * (env.zMax - env.zMin + 3.0);
            overhead = 1.0;
        } else if (i < overheadCount + nearShellCount) {
            // Concentrated near exterior shell (0.85–11.0 m outside glass walls) for crisp readability.
            const sidePick = rng();
            const band = 0.85 + Math.pow(rng(), 1.35) * 10.15;
            if (sidePick < 0.40) {
                ax = -(env.halfWidth + band);
                az = env.zMin - 3.5 + rng() * (env.zMax - env.zMin + 7.0);
            } else if (sidePick < 0.80) {
                ax = env.halfWidth + band;
                az = env.zMin - 3.5 + rng() * (env.zMax - env.zMin + 7.0);
            } else if (sidePick < 0.91) {
                ax = (rng() * 2 - 1) * (env.halfWidth + 8.5);
                az = env.zMin - band;
            } else {
                ax = (rng() * 2 - 1) * (env.halfWidth + 8.5);
                az = env.zMax + band;
            }
            overhead = 0.0;
        } else {
            // Outer woodland depth layer (11–21 m outside greenhouse) for layered parallax.
            for (let tries = 0; tries < 24; tries++) {
                ax = (rng() * 2 - 1) * 28.0;
                az = (env.zMin - 18.0) + rng() * ((env.zMax + 18.0) - (env.zMin - 18.0));
                const insidePad = Math.abs(ax) < padX && az > padZMin && az < padZMax;
                if (!insidePad) break;
            }
            if (Math.abs(ax) < padX && az > padZMin && az < padZMax) {
                ax = ax < 0 ? -padX - 1.2 - rng() * 8 : padX + 1.2 + rng() * 8;
            }
            overhead = 0.0;
        }

        const groundY = safeGroundY(getGroundHeight, ax, az);
        anchorArr[i * 3 + 0] = ax;
        anchorArr[i * 3 + 1] = groundY;
        anchorArr[i * 3 + 2] = az;

        paramArr[i * 4 + 0] = rng();                                     // phase 0..1
        paramArr[i * 4 + 1] = 1.05 + rng() * 1.15;                       // gentle snow fall m/s
        paramArr[i * 4 + 2] = 0.022 + rng() * 0.018;                     // flake radius 0.022..0.040 m
        paramArr[i * 4 + 3] = (i + rng() * 0.85) / SNOW_FLAKE_COUNT;     // progressive density rank

        metaArr[i * 4 + 0] = overhead;
        metaArr[i * 4 + 1] = 0.14 + rng() * 0.24;                        // flutter amplitude m
        metaArr[i * 4 + 2] = 0.65 + rng() * 0.80;                        // flutter frequency rad/s
        metaArr[i * 4 + 3] = (rng() * 2 - 1) * 1.65;                     // tumble spin rad/s
    }

    geom.setAttribute('aAnchor', new THREE.InstancedBufferAttribute(anchorArr, 3));
    geom.setAttribute('aParam', new THREE.InstancedBufferAttribute(paramArr, 4));
    geom.setAttribute('aMeta', new THREE.InstancedBufferAttribute(metaArr, 4));

    const uniforms = {
        uTime: sharedUniforms.uTime,
        uSnowIntensity: sharedUniforms.uSnowIntensity,
        uWindDir: sharedUniforms.uWindDir,
        uMotion: { value: 1 },
        uColor: { value: new THREE.Color(0xeef5fb) },
        uHalfWidth: { value: env.halfWidth },
        uZMin: { value: env.zMin },
        uZMax: { value: env.zMax },
        uRoofRidgeY: { value: env.ridgeY },
        uRoofSlope: { value: env.slope },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uSnowIntensity;
            uniform vec2 uWindDir;
            uniform float uMotion;
            uniform float uHalfWidth;
            uniform float uZMin;
            uniform float uZMax;
            uniform float uRoofRidgeY;
            uniform float uRoofSlope;

            attribute vec3 aAnchor;
            attribute vec4 aParam;
            attribute vec4 aMeta;

            varying vec2 vUv;
            varying float vAlpha;
            varying float vSpin;

            void main() {
                vUv = uv;
                float phase = aParam.x;
                float speed = aParam.y;
                float flakeSize = aParam.z;
                float rank = aParam.w;
                float overhead = aMeta.x;
                float flutterAmp = aMeta.y;
                float flutterFreq = aMeta.z;
                float spinRate = aMeta.w;

                if (uSnowIntensity < 0.01 || rank > uSnowIntensity) {
                    vAlpha = 0.0;
                    vSpin = 0.0;
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    return;
                }

                float cycleHeight = mix(12.0, 9.0, overhead);
                float t = uTime * mix(0.10, 1.0, uMotion);
                float u = fract((t * speed) / cycleHeight + phase);
                float fallDist = u * cycleHeight;

                float roofAtAnchor = uRoofRidgeY - abs(aAnchor.x) * uRoofSlope + 0.16 + flakeSize;
                float baseY = mix(aAnchor.y, roofAtAnchor, overhead) + (1.0 - u) * cycleHeight;

                float wobbleT = t * flutterFreq + phase * 6.2831853;
                float cx = aAnchor.x + (fallDist - cycleHeight * 0.5) * (uWindDir.x * 0.48) + sin(wobbleT) * flutterAmp;
                float cz = aAnchor.z + (fallDist - cycleHeight * 0.5) * (uWindDir.y * 0.48) + cos(wobbleT * 0.83 + phase * 3.1) * flutterAmp;

                // Exact analytic roof and glass-wall envelope clipping so ZERO flakes enter interior.
                float margin = 0.24 + flakeSize;
                float clearance = 0.16 + flakeSize;
                bool inFoot = abs(cx) < (uHalfWidth + margin) && cz > (uZMin - margin) && cz < (uZMax + margin);
                if (inFoot) {
                    float roofAtPos = uRoofRidgeY - abs(cx) * uRoofSlope + clearance;
                    if (baseY <= roofAtPos) {
                        vAlpha = 0.0;
                        vSpin = 0.0;
                        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                        return;
                    }
                }

                if (baseY <= aAnchor.y + flakeSize * 0.5) {
                    vAlpha = 0.0;
                    vSpin = 0.0;
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    return;
                }

                vec3 center = vec3(cx, baseY, cz);
                float camDist = length(cameraPosition - center);
                vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
                vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
                float distScale = flakeSize * clamp(1.0 + camDist * 0.030, 1.0, 2.2);
                vec3 worldPos = center + (camRight * (uv.x - 0.5) + camUp * (uv.y - 0.5)) * (2.0 * distScale);

                float nearFade = smoothstep(0.55, 1.9, camDist);
                float farFade = 1.0 - smoothstep(22.0, 36.0, camDist);
                float densityFade = smoothstep(rank, min(1.0, rank + 0.12), uSnowIntensity);
                float cycleFade = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.93, 1.0, u));
                vAlpha = nearFade * farFade * densityFade * cycleFade * mix(0.60, 0.90, uSnowIntensity);
                vSpin = phase * 6.2831853 + t * spinRate;

                gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying vec2 vUv;
            varying float vAlpha;
            varying float vSpin;

            void main() {
                if (vAlpha < 0.005) discard;
                vec2 p = vUv - vec2(0.5);
                float r = length(p);
                if (r > 0.5) discard;
                float cs = cos(vSpin);
                float sn = sin(vSpin);
                vec2 rp = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
                float ang = atan(rp.y, rp.x);
                float petals = 0.88 + 0.12 * cos(ang * 6.0);
                float disc = smoothstep(0.5 * petals, 0.16, r);
                float alpha = disc * vAlpha;
                if (alpha < 0.004) discard;
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
    });

    const mesh = new THREE.InstancedMesh(geom, material, SNOW_FLAKE_COUNT);
    mesh.name = 'Exterior drifting snowfall';
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    const identity = new THREE.Matrix4();
    for (let i = 0; i < SNOW_FLAKE_COUNT; i++) mesh.setMatrixAt(i, identity);
    mesh.instanceMatrix.needsUpdate = true;

    return { mesh, uniforms, anchorArr, paramArr, metaArr };
}

function createEaveSplashMesh(env, getGroundHeight, sharedUniforms) {
    const rng = makeRng(0x61b238e5);
    const positions = new Float32Array(SPLASH_DROP_COUNT * 3);
    const splashData = new Float32Array(SPLASH_DROP_COUNT * 4); // phase, speed, kind(0=eave drip,1=ground splash), angle
    const groundYArr = new Float32Array(SPLASH_DROP_COUNT);

    const eaveDripCount = Math.floor(SPLASH_DROP_COUNT * 0.45);
    for (let i = 0; i < SPLASH_DROP_COUNT; i++) {
        let x, y, z, kind;
        if (i < eaveDripCount) {
            // Dripping directly off exterior east/west eaves (strictly outside glass walls).
            const side = (i % 2 === 0) ? -1 : 1;
            x = side * (env.halfWidth + 0.18 + rng() * 0.14);
            z = env.zMin + 0.8 + rng() * (env.zMax - env.zMin - 1.6);
            y = env.wallTopY - 0.04;
            kind = 0.0;
        } else {
            // Fine splash micro-droplets dancing off exterior eave drip line & entrance apron.
            const zone = i % 5;
            if (zone < 2) {
                x = -(env.halfWidth + 0.45 + rng() * 2.2);
                z = env.zMin + rng() * (env.zMax - env.zMin);
            } else if (zone < 4) {
                x = env.halfWidth + 0.45 + rng() * 2.2;
                z = env.zMin + rng() * (env.zMax - env.zMin);
            } else {
                x = (rng() * 2 - 1) * 3.5;
                z = env.zMax + 0.55 + rng() * 3.0;
            }
            y = safeGroundY(getGroundHeight, x, z) + 0.02;
            kind = 1.0;
        }

        const gy = safeGroundY(getGroundHeight, x, z);
        positions[i * 3 + 0] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;
        groundYArr[i] = gy;

        splashData[i * 4 + 0] = rng();
        splashData[i * 4 + 1] = kind < 0.5 ? (0.55 + rng() * 0.45) : (1.6 + rng() * 1.4);
        splashData[i * 4 + 2] = kind;
        splashData[i * 4 + 3] = rng() * Math.PI * 2;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSplash', new THREE.BufferAttribute(splashData, 4));
    geom.setAttribute('aGroundY', new THREE.BufferAttribute(groundYArr, 1));
    geom.computeBoundingSphere();

    const uniforms = {
        uTime: sharedUniforms.uTime,
        uRainIntensity: sharedUniforms.uRainIntensity,
        uMotion: { value: 1 },
        uColor: { value: new THREE.Color(0xcde0ea) },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uRainIntensity;
            uniform float uMotion;

            attribute vec4 aSplash;
            attribute float aGroundY;

            varying float vAlpha;

            void main() {
                float phase = aSplash.x;
                float rate = aSplash.y;
                float isGroundSplash = aSplash.z;
                float angle = aSplash.w;

                float t = uTime * mix(0.1, 1.0, uMotion);
                float cycle = fract(t * rate + phase);
                vec3 p = position;
                float fade = 1.0;

                if (isGroundSplash < 0.5) {
                    // Eave drip falling cleanly under gravity from roof gutter to exterior ground.
                    float dropSpan = max(0.5, position.y - aGroundY);
                    float fall = cycle * cycle * dropSpan;
                    p.y = position.y - fall;
                    fade = smoothstep(0.0, 0.08, cycle) * (1.0 - smoothstep(0.90, 1.0, cycle));
                } else {
                    // Tiny ballistic splash crown bouncing 0.04..0.24 m off exterior ground/puddles.
                    float life = cycle;
                    float arcY = max(0.0, 0.72 * life - 0.72 * life * life);
                    float spread = life * 0.18;
                    p.x += cos(angle) * spread;
                    p.z += sin(angle) * spread;
                    p.y = aGroundY + 0.02 + arcY;
                    fade = sin(life * 3.14159265);
                }

                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                float dist = max(0.5, -mv.z);
                float nearFade = smoothstep(0.5, 1.8, dist);
                float farFade = 1.0 - smoothstep(18.0, 32.0, dist);
                vAlpha = fade * nearFade * farFade * uRainIntensity * 0.55;

                float basePx = mix(22.0, 15.0, isGroundSplash);
                gl_PointSize = clamp(basePx / dist, 1.0, 4.5);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying float vAlpha;

            void main() {
                if (vAlpha < 0.005) discard;
                float d = length(gl_PointCoord - vec2(0.5));
                float alpha = smoothstep(0.5, 0.1, d) * vAlpha;
                if (alpha < 0.004) discard;
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        blending: THREE.NormalBlending,
        depthWrite: false,
    });

    const points = new THREE.Points(geom, material);
    points.name = 'Eave drips and exterior rain splashes';
    points.frustumCulled = false;
    points.renderOrder = 3;

    return { points, uniforms };
}

function buildFeatheredPuddlePatch(cx, cz, rx, rz, exposure, seed, getGroundHeight, yOffset) {
    const rng = makeRng(seed);
    const angularSegs = 16;
    const rings = 3;
    const lobeRadii = new Float32Array(angularSegs);
    for (let a = 0; a < angularSegs; a++) {
        const theta = (a / angularSegs) * Math.PI * 2;
        const harmonic = 0.84
            + 0.12 * Math.sin(theta * 2 + seed * 0.7)
            + 0.08 * Math.cos(theta * 3 - seed * 1.1)
            + (rng() - 0.5) * 0.09;
        lobeRadii[a] = Math.max(0.58, harmonic);
    }

    const vertCount = 1 + angularSegs * rings;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const puddleAttr = new Float32Array(vertCount * 2); // x: edge mask (1 center -> 0 rim), y: rain exposure

    const isExterior = exposure > 0.5;
    const centerY = isExterior ? safeGroundY(getGroundHeight, cx, cz) + yOffset : yOffset;
    positions[0] = cx;
    positions[1] = centerY;
    positions[2] = cz;
    normals[0] = 0; normals[1] = 1; normals[2] = 0;
    uvs[0] = 0.5; uvs[1] = 0.5;
    puddleAttr[0] = 1.0;
    puddleAttr[1] = exposure;

    const ringFracs = [0.42, 0.78, 1.0];
    const ringMasks = [0.95, 0.58, 0.0];
    let vIdx = 1;
    for (let r = 0; r < rings; r++) {
        const frac = ringFracs[r];
        const mask = ringMasks[r];
        for (let a = 0; a < angularSegs; a++) {
            const theta = (a / angularSegs) * Math.PI * 2;
            const lobe = lobeRadii[a];
            const wx = cx + Math.cos(theta) * rx * frac * lobe;
            const wz = cz + Math.sin(theta) * rz * frac * lobe;
            const wy = isExterior ? safeGroundY(getGroundHeight, wx, wz) + yOffset : yOffset;
            positions[vIdx * 3 + 0] = wx;
            positions[vIdx * 3 + 1] = wy;
            positions[vIdx * 3 + 2] = wz;
            normals[vIdx * 3 + 0] = 0;
            normals[vIdx * 3 + 1] = 1;
            normals[vIdx * 3 + 2] = 0;
            uvs[vIdx * 2 + 0] = 0.5 + Math.cos(theta) * 0.5 * frac;
            uvs[vIdx * 2 + 1] = 0.5 + Math.sin(theta) * 0.5 * frac;
            puddleAttr[vIdx * 2 + 0] = mask;
            puddleAttr[vIdx * 2 + 1] = exposure;
            vIdx++;
        }
    }

    const indices = [];
    // Inner fan
    for (let a = 0; a < angularSegs; a++) {
        const next = (a + 1) % angularSegs;
        indices.push(0, 1 + next, 1 + a);
    }
    // Outer rings
    for (let r = 0; r < rings - 1; r++) {
        const base0 = 1 + r * angularSegs;
        const base1 = 1 + (r + 1) * angularSegs;
        for (let a = 0; a < angularSegs; a++) {
            const next = (a + 1) % angularSegs;
            indices.push(base0 + a, base0 + next, base1 + next);
            indices.push(base0 + a, base1 + next, base1 + a);
        }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setAttribute('aPuddle', new THREE.BufferAttribute(puddleAttr, 2));
    geom.setIndex(indices);
    return geom;
}

function createPuddlesMesh(env, getGroundHeight, sharedUniforms) {
    // Exterior puddles along eaves & entrance threshold (exposure = 1.0)
    // plus subtle interior bench-drip & seepage puddles kept strictly clear of
    // benches (|x| in [2.0, 4.0], z in [-37.5, 1.5]) and recessed flagstones (y <= 0.0075).
    const specs = [
        // Exterior eave drip puddles
        { x: -(env.halfWidth + 1.35), z: -6.0, rx: 1.05, rz: 1.85, exp: 1.0, yOff: 0.016 },
        { x: -(env.halfWidth + 1.40), z: -18.5, rx: 1.15, rz: 2.10, exp: 1.0, yOff: 0.016 },
        { x: -(env.halfWidth + 1.30), z: -32.0, rx: 1.00, rz: 1.90, exp: 1.0, yOff: 0.016 },
        { x: env.halfWidth + 1.35, z: -10.0, rx: 1.10, rz: 2.00, exp: 1.0, yOff: 0.016 },
        { x: env.halfWidth + 1.45, z: -24.5, rx: 1.15, rz: 2.15, exp: 1.0, yOff: 0.016 },
        { x: env.halfWidth + 1.30, z: -37.0, rx: 0.95, rz: 1.75, exp: 1.0, yOff: 0.016 },
        // Exterior entrance apron & rear eave puddles
        { x: -0.95, z: env.zMax + 1.65, rx: 1.20, rz: 0.95, exp: 1.0, yOff: 0.015 },
        { x: 1.25, z: env.zMax + 2.55, rx: 1.05, rz: 1.15, exp: 1.0, yOff: 0.015 },
        { x: 0.30, z: env.zMin - 1.45, rx: 1.65, rz: 0.95, exp: 1.0, yOff: 0.016 },

        // Subtle interior damp seepage / bench-drip puddles along aisle edges (|x| ~ 1.62, clear of benches >= 2.0)
        // and outer wall-drip lanes (|x| ~ 5.65, clear of benches <= 4.0 and dado walls >= 7.85).
        { x: -1.66, z: -2.2, rx: 0.30, rz: 0.92, exp: 0.28, yOff: 0.0095 },
        { x: 1.66, z: -9.8, rx: 0.29, rz: 1.05, exp: 0.28, yOff: 0.0095 },
        { x: -1.65, z: -18.2, rx: 0.30, rz: 1.12, exp: 0.28, yOff: 0.0095 },
        { x: 1.65, z: -26.4, rx: 0.29, rz: 0.98, exp: 0.28, yOff: 0.0095 },
        { x: -1.66, z: -34.2, rx: 0.28, rz: 0.90, exp: 0.28, yOff: 0.0095 },
        { x: -5.75, z: -13.5, rx: 0.95, rz: 1.35, exp: 0.32, yOff: 0.0095 },
        { x: 5.80, z: -22.8, rx: 1.05, rz: 1.45, exp: 0.32, yOff: 0.0095 },
        { x: -5.65, z: -31.2, rx: 0.88, rz: 1.25, exp: 0.32, yOff: 0.0095 },
    ];

    const geoms = specs.map((s, idx) =>
        buildFeatheredPuddlePatch(s.x, s.z, s.rx, s.rz, s.exp, 1009 + idx * 97, getGroundHeight, s.yOff));
    const merged = mergeGeometries(geoms, false);
    geoms.forEach(g => g.dispose());
    merged.computeBoundingBox();
    merged.computeBoundingSphere();

    const material = new THREE.MeshStandardMaterial({
        color: 0x0a1012,
        roughness: 0.055,
        metalness: 0.10,
        envMapIntensity: 0.95,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
    });
    material.name = 'Rain-rippled damp greenhouse puddles';

    const motionUniform = { value: 1 };
    material.userData.weatherUniforms = sharedUniforms;
    material.userData.motionUniform = motionUniform;
    material.customProgramCacheKey = () => 'greenhouse-rippled-puddles-v1';

    material.onBeforeCompile = shader => {
        shader.uniforms.uTime = sharedUniforms.uTime;
        shader.uniforms.uRainIntensity = sharedUniforms.uRainIntensity;
        shader.uniforms.uWetness = sharedUniforms.uWetness;
        shader.uniforms.uPuddleWetness = sharedUniforms.uPuddleWetness;
        shader.uniforms.uMotion = motionUniform;

        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', /* glsl */ `
                #include <common>
                attribute vec2 aPuddle;
                varying vec3 vPuddleWorldPos;
                varying vec2 vPuddleData;
            `)
            .replace('#include <begin_vertex>', /* glsl */ `
                #include <begin_vertex>
                vPuddleWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vPuddleData = aPuddle;
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', /* glsl */ `
                #include <common>
                uniform float uTime;
                uniform float uRainIntensity;
                uniform float uWetness;
                uniform float uPuddleWetness;
                uniform float uMotion;
                varying vec3 vPuddleWorldPos;
                varying vec2 vPuddleData;

                vec2 ghPuddleHash22(vec2 p) {
                    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
                    p3 += dot(p3, p3.yzx + 33.33);
                    return fract((p3.xx + p3.yz) * p3.zy);
                }

                // Compact 2x2 nearest-cell procedural concentric raindrop ripples
                // (55% less unrolled Metal IR than 3x3 while preserving seamless rings).
                vec2 ghRippleGrad(vec2 wp, float timeSec, float scale, float speed) {
                    vec2 p = wp * scale - 0.5;
                    vec2 cell = floor(p);
                    vec2 f = fract(p);
                    vec2 grad = vec2(0.0);
                    for (int j = 0; j <= 1; j++) {
                        for (int i = 0; i <= 1; i++) {
                            vec2 g = vec2(float(i), float(j));
                            vec2 h = ghPuddleHash22(cell + g);
                            vec2 center = g + 0.25 + h * 0.50;
                            vec2 d = f - center;
                            float dist = length(d);
                            float phase = fract(timeSec * speed + h.x * 1.9 + h.y * 0.7);
                            float rad = phase * 0.48;
                            float delta = dist - rad;
                            float env = exp(-delta * delta * 64.0) * (1.0 - phase) * smoothstep(0.0, 0.08, phase);
                            float wave = cos(delta * 40.0) * env;
                            grad += (d / max(0.012, dist)) * wave;
                        }
                    }
                    return grad;
                }
            `)
            .replace('#include <normal_fragment_maps>', /* glsl */ `
                #include <normal_fragment_maps>
                float ghMask = vPuddleData.x;
                float ghExposure = vPuddleData.y;
                float ghRippleStrength = uRainIntensity * ghExposure * mix(0.2, 1.0, uMotion);
                vec2 ghGrad = vec2(0.0);
                if (ghRippleStrength > 0.01) {
                    float rt = uTime * mix(0.15, 1.0, uMotion);
                    ghGrad += ghRippleGrad(vPuddleWorldPos.xz, rt, 2.35, 0.92) * 0.65;
                    ghGrad += ghRippleGrad(vPuddleWorldPos.xz + vec2(4.7, -3.1), rt, 3.85, 1.25) * 0.45;
                }
                vec3 ghWorldPerturb = vec3(ghGrad.x, 0.0, ghGrad.y) * (0.28 * ghRippleStrength);
                vec3 ghViewPerturb = (viewMatrix * vec4(ghWorldPerturb, 0.0)).xyz;
                normal = normalize(normal + ghViewPerturb);

                float ghPuddleAmt = clamp(uPuddleWetness, 0.0, 1.0);
                float ghWetTrim = mix(0.68, 0.02, ghPuddleAmt);
                float ghEdgeAlpha = smoothstep(ghWetTrim, 0.88, ghMask);
                float ghCosV = abs(dot(normal, normalize(vViewPosition)));
                float ghFresnel = 0.04 + 0.96 * pow(1.0 - ghCosV, 4.5);
                float ghEvap = smoothstep(0.01, 0.82, ghPuddleAmt);
                diffuseColor.a = clamp(ghEdgeAlpha * (0.48 + ghFresnel * 0.44) * ghEvap * 0.92, 0.0, 0.90);
                if (diffuseColor.a < 0.01) discard;
            `);
    };

    const mesh = new THREE.Mesh(merged, material);
    mesh.name = 'Damp puddles with rain ripples';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 1;

    return { mesh, specs, motionUniform };
}

function createWaterSprayMesh() {
    const rng = makeRng(0x3f84d12b);
    const positions = new Float32Array(WATER_SPRAY_COUNT * 3);
    const velArr = new Float32Array(WATER_SPRAY_COUNT * 3);
    const paramArr = new Float32Array(WATER_SPRAY_COUNT * 3); // delay, lifeScale, sizeScale

    for (let i = 0; i < WATER_SPRAY_COUNT; i++) {
        // Pour starts ~0.46 m above and slightly offset from the plant pot like a watering can rose.
        const angle = rng() * Math.PI * 2;
        const nozzleR = rng() * 0.045;
        positions[i * 3 + 0] = -0.14 + Math.cos(angle) * nozzleR;
        positions[i * 3 + 1] = 0.48 + (rng() - 0.5) * 0.03;
        positions[i * 3 + 2] = 0.10 + Math.sin(angle) * nozzleR;

        // Arcing spray velocity aiming into the pot soil radius (~0.16 m).
        const spread = 0.06 + rng() * 0.22;
        velArr[i * 3 + 0] = 0.34 + Math.cos(angle) * spread;
        velArr[i * 3 + 1] = -0.18 + rng() * 0.28;
        velArr[i * 3 + 2] = -0.24 + Math.sin(angle) * spread;

        paramArr[i * 3 + 0] = rng() * 0.55;         // launch stagger (0..0.55 s)
        paramArr[i * 3 + 1] = 0.52 + rng() * 0.22;  // droplet flight duration
        paramArr[i * 3 + 2] = 0.85 + rng() * 0.65;  // droplet point size multiplier
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aVel', new THREE.BufferAttribute(velArr, 3));
    geom.setAttribute('aSprayParam', new THREE.BufferAttribute(paramArr, 3));

    const uniforms = {
        uSprayOrigin: { value: new THREE.Vector3(0, 1.2, 0) },
        uSprayTime: { value: 0 },
        uSprayIntensity: { value: 1 },
        uColor: { value: new THREE.Color(0xdaf1ff) },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            uniform vec3 uSprayOrigin;
            uniform float uSprayTime;
            uniform float uSprayIntensity;

            attribute vec3 aVel;
            attribute vec3 aSprayParam;

            varying float vAlpha;

            void main() {
                float delay = aSprayParam.x;
                float dur = aSprayParam.y;
                float sizeMul = aSprayParam.z;

                float localT = uSprayTime - delay;
                if (localT <= 0.0 || localT >= dur) {
                    vAlpha = 0.0;
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    gl_PointSize = 1.0;
                    return;
                }

                float frac = localT / dur;
                vec3 p = uSprayOrigin + position + aVel * localT + vec3(0.0, -2.35 * localT * localT, 0.0);
                // Keep droplets above pot soil level with tiny sparkle hover as they land.
                p.y = max(uSprayOrigin.y + 0.04, p.y);

                vec4 mv = viewMatrix * vec4(p, 1.0);
                float dist = max(0.3, -mv.z);
                float fade = smoothstep(0.0, 0.12, frac) * (1.0 - smoothstep(0.75, 1.0, frac));
                vAlpha = clamp(fade * uSprayIntensity * 0.82, 0.0, 0.9);
                gl_PointSize = clamp(sizeMul * (16.0 / dist), 1.5, 6.5);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying float vAlpha;

            void main() {
                if (vAlpha < 0.005) discard;
                vec2 p = gl_PointCoord - vec2(0.5);
                // Slightly elongated glistening water droplet with bright specular highlight.
                p.x *= 1.25;
                float d = length(p);
                float core = smoothstep(0.5, 0.1, d);
                float glint = smoothstep(0.22, 0.02, length(p - vec2(-0.1, -0.12)));
                vec3 col = mix(uColor, vec3(1.0), glint * 0.55);
                float alpha = core * vAlpha;
                if (alpha < 0.004) discard;
                gl_FragColor = vec4(col, alpha);
            }
        `,
        transparent: true,
        blending: THREE.NormalBlending,
        depthWrite: false,
    });

    const points = new THREE.Points(geom, material);
    points.name = 'Plant watering spray droplets';
    points.visible = false;
    points.frustumCulled = false;
    points.renderOrder = 5;

    return { points, uniforms };
}

function defaultWeatherRecord() {
    return {
        kind: 'clear',
        label: 'Clear sky',
        code: 0,
        tempC: 20,
        humidity: 50,
        cloudCover: 10,
        precipMm: 0,
        windSpeedKmh: 8,
        windDirDeg: 225,
        windDirX: 0.08,
        windDirZ: 0.04,
        rainIntensity: DEFAULT_RAIN_INTENSITY,
        snowIntensity: 0,
        fogDensity: 0.14,
        condensation: 0.03,
        puddleWetness: 0,
        sunbeamScale: 1.25,
        thunderProbability: 0,
        isLive: false,
        observedAt: null,
    };
}

function deriveRainWetness(rain) {
    return rain >= VISIBILITY_THRESHOLD ? THREE.MathUtils.clamp(0.24 + rain * 0.76, 0, 1) : 0.03;
}

function deriveRainCondensation(rain) {
    return rain >= VISIBILITY_THRESHOLD ? THREE.MathUtils.clamp(0.30 + rain * 0.62, 0, 1) : 0.03;
}

function deriveRainPuddleWetness(rain) {
    return rain >= VISIBILITY_THRESHOLD ? THREE.MathUtils.clamp(0.35 + rain * 0.65, 0, 1) : 0.0;
}

/** Direct-sun optical clarity [0..1] derived from cloud cover, fog, rain, and snow:
 * clear -> 1.0, partly -> ~0.62, overcast -> ~0.12, fog/rain/storm/snow -> 0.0-0.08. */
export function computeSunClarity(wx) {
    if (!wx || typeof wx !== 'object') return 0.62;
    const cloudFrac = THREE.MathUtils.clamp((wx.cloudCover ?? 42) / 100, 0, 1);
    const fog = THREE.MathUtils.clamp(wx.fogDensity ?? 0.28, 0, 1);
    const rain = THREE.MathUtils.clamp(wx.rainIntensity ?? 0, 0, 1);
    const snow = THREE.MathUtils.clamp(wx.snowIntensity ?? 0, 0, 1);

    const cloudTrans = THREE.MathUtils.clamp(1.0 - Math.max(0, cloudFrac - 0.08) / 0.92 * 0.88, 0.08, 1.0);
    const fogTrans = THREE.MathUtils.clamp(1.0 - Math.max(0, fog - 0.22) / 0.78 * 0.96, 0.04, 1.0);
    const precipTrans = THREE.MathUtils.clamp(1.0 - rain * 0.92 - snow * 0.88, 0.0, 1.0);

    const raw = cloudTrans * fogTrans * precipTrans;
    if (raw >= 0.96) return 1.0;
    if (raw < 0.015) return 0.0;
    return THREE.MathUtils.clamp(raw, 0, 1);
}

function lerpScalar(cur, target, alpha) {
    const next = cur + (target - cur) * alpha;
    return Math.abs(target - next) < 0.001 ? target : next;
}

export function createGreenhouseWeather(scene, options = {}) {
    const env = normalizeEnvelope(options.bounds, options.roofShape);
    const getGroundHeight = options.getGroundHeight ?? getWoodlandGroundHeight;
    const prefersReducedMotion = Boolean(options.prefersReducedMotion);
    const onThunder = typeof options.onThunder === 'function' ? options.onThunder : null;

    const cur = defaultWeatherRecord();
    const target = defaultWeatherRecord();

    // Shared uniforms exposed so glazing & surfaces stay 100% synchronized.
    const uniforms = {
        uTime: { value: 0 },
        uRainIntensity: { value: cur.rainIntensity },
        uSnowIntensity: { value: cur.snowIntensity },
        uWetness: { value: deriveRainWetness(cur.rainIntensity) },
        uCondensation: { value: cur.condensation },
        uPuddleWetness: { value: cur.puddleWetness },
        uCloudCover: { value: THREE.MathUtils.clamp(cur.cloudCover / 100, 0, 1) },
        uSunClarity: { value: computeSunClarity(cur) },
        uWindDir: { value: new THREE.Vector2(cur.windDirX, cur.windDirZ) },
    };

    const group = new THREE.Group();
    group.name = 'Greenhouse weather and water';

    const rain = createRainStreaksMesh(env, getGroundHeight, uniforms);
    const splashes = createEaveSplashMesh(env, getGroundHeight, uniforms);
    const puddles = createPuddlesMesh(env, getGroundHeight, uniforms);
    const snow = createSnowflakesMesh(env, getGroundHeight, uniforms);
    const spray = createWaterSprayMesh();

    const motionVal = prefersReducedMotion ? 0.0 : 1.0;
    rain.uniforms.uMotion.value = motionVal;
    splashes.uniforms.uMotion.value = motionVal;
    puddles.motionUniform.value = motionVal;
    snow.uniforms.uMotion.value = motionVal;

    group.add(rain.mesh, splashes.points, puddles.mesh, snow.mesh, spray.points);
    if (scene && typeof scene.add === 'function') scene.add(group);

    // Pre-allocated scratch colors: zero per-frame JS allocations.
    const _dayRainColor = new THREE.Color(0xc6d6de);
    const _nightRainColor = new THREE.Color(0x4b6070);
    const _twilightRainColor = new THREE.Color(0xb8aea8);
    const _lightningTint = new THREE.Color(0xdceaff);
    const _daySnowColor = new THREE.Color().setRGB(1.35, 1.42, 1.50);
    const _nightSnowColor = new THREE.Color().setRGB(0.28, 0.36, 0.48);
    const _twilightSnowColor = new THREE.Color().setRGB(0.95, 0.86, 0.82);

    const lightningRng = makeRng(0x4c91e7a3);

    let elapsed = 0;
    let lastUpdateTime = null;
    let sprayActive = false;
    let sprayElapsed = 0;
    let lightningFlash = 0;
    let strikeAge = -1;
    let strikePeak = 0;
    let nextStrikeIn = 12 + lightningRng() * 16;
    let thunderDelay = -1;
    let pendingThunderIntensity = 0;
    let disposed = false;

    function syncUniformsAndVisibility() {
        uniforms.uRainIntensity.value = cur.rainIntensity;
        uniforms.uSnowIntensity.value = cur.snowIntensity;
        uniforms.uCondensation.value = cur.condensation;
        uniforms.uPuddleWetness.value = cur.puddleWetness;
        uniforms.uCloudCover.value = THREE.MathUtils.clamp(cur.cloudCover / 100, 0, 1);
        uniforms.uSunClarity.value = computeSunClarity(cur);
        uniforms.uWetness.value = THREE.MathUtils.clamp(
            Math.max(cur.rainIntensity, cur.puddleWetness * 0.92, cur.condensation * 0.65),
            0,
            1
        );

        // Hide precipitation & puddle layers cleanly below 0.01 -> 0 GPU draw calls on dry sunny days.
        rain.mesh.visible = cur.rainIntensity >= VISIBILITY_THRESHOLD;
        splashes.points.visible = cur.rainIntensity >= VISIBILITY_THRESHOLD;
        puddles.mesh.visible = cur.puddleWetness >= VISIBILITY_THRESHOLD;
        snow.mesh.visible = cur.snowIntensity >= VISIBILITY_THRESHOLD;
    }

    function copyScalarsTargetToCur() {
        cur.kind = target.kind;
        cur.label = target.label;
        cur.code = target.code;
        cur.tempC = target.tempC;
        cur.humidity = target.humidity;
        cur.cloudCover = target.cloudCover;
        cur.precipMm = target.precipMm;
        cur.windSpeedKmh = target.windSpeedKmh;
        cur.windDirDeg = target.windDirDeg;
        cur.windDirX = target.windDirX;
        cur.windDirZ = target.windDirZ;
        cur.rainIntensity = target.rainIntensity;
        cur.snowIntensity = target.snowIntensity;
        cur.fogDensity = target.fogDensity;
        cur.condensation = target.condensation;
        cur.puddleWetness = target.puddleWetness;
        cur.sunbeamScale = target.sunbeamScale;
        cur.thunderProbability = target.thunderProbability;
        cur.isLive = target.isLive;
        cur.observedAt = target.observedAt;
        uniforms.uWindDir.value.set(cur.windDirX, cur.windDirZ);
        syncUniformsAndVisibility();
    }

    function setWeatherState(wx, { immediate = false } = {}) {
        if (!wx || typeof wx !== 'object') return getWeatherState();

        if (typeof wx.kind === 'string') target.kind = wx.kind;
        if (typeof wx.label === 'string') target.label = wx.label;
        if (Number.isFinite(wx.code)) target.code = wx.code;
        if (Number.isFinite(wx.tempC)) target.tempC = wx.tempC;
        if (Number.isFinite(wx.humidity)) target.humidity = THREE.MathUtils.clamp(wx.humidity, 0, 100);
        if (Number.isFinite(wx.cloudCover)) target.cloudCover = THREE.MathUtils.clamp(wx.cloudCover, 0, 100);
        if (Number.isFinite(wx.precipMm)) target.precipMm = Math.max(0, wx.precipMm);
        if (Number.isFinite(wx.windSpeedKmh)) target.windSpeedKmh = Math.max(0, wx.windSpeedKmh);
        if (Number.isFinite(wx.windDirDeg)) target.windDirDeg = ((wx.windDirDeg % 360) + 360) % 360;
        if (Number.isFinite(wx.windDirX)) target.windDirX = THREE.MathUtils.clamp(wx.windDirX, -0.5, 0.5);
        if (Number.isFinite(wx.windDirZ)) target.windDirZ = THREE.MathUtils.clamp(wx.windDirZ, -0.5, 0.5);
        if (Number.isFinite(wx.rainIntensity)) target.rainIntensity = THREE.MathUtils.clamp(wx.rainIntensity, 0, 1);
        if (Number.isFinite(wx.snowIntensity)) target.snowIntensity = THREE.MathUtils.clamp(wx.snowIntensity, 0, 1);
        if (Number.isFinite(wx.fogDensity)) target.fogDensity = THREE.MathUtils.clamp(wx.fogDensity, 0, 1);
        if (Number.isFinite(wx.condensation)) target.condensation = THREE.MathUtils.clamp(wx.condensation, 0, 1);
        if (Number.isFinite(wx.puddleWetness)) target.puddleWetness = THREE.MathUtils.clamp(wx.puddleWetness, 0, 1);
        if (Number.isFinite(wx.sunbeamScale)) target.sunbeamScale = THREE.MathUtils.clamp(wx.sunbeamScale, 0, 1.5);
        if (Number.isFinite(wx.thunderProbability)) target.thunderProbability = THREE.MathUtils.clamp(wx.thunderProbability, 0, 1);
        if (wx.isLive !== undefined) target.isLive = Boolean(wx.isLive);
        if (wx.observedAt !== undefined) target.observedAt = wx.observedAt;

        // Keep descriptive metadata up to date immediately; continuous fields lerp smoothly unless immediate.
        cur.kind = target.kind;
        cur.label = target.label;
        cur.code = target.code;
        cur.isLive = target.isLive;
        cur.observedAt = target.observedAt;

        if (immediate) {
            copyScalarsTargetToCur();
            if (cur.thunderProbability <= 0.2 || prefersReducedMotion) {
                lightningFlash = 0;
                strikeAge = -1;
                thunderDelay = -1;
            }
        }
        return getWeatherState();
    }

    function getWeatherState() {
        return { ...cur };
    }

    function setRainIntensity(v) {
        if (!Number.isFinite(v)) return cur.rainIntensity;
        const clamped = THREE.MathUtils.clamp(v, 0, 1);
        cur.rainIntensity = clamped;
        target.rainIntensity = clamped;

        // Automatically derive wetness/condensation/puddles when driven directly via setRainIntensity.
        const wet = deriveRainWetness(clamped);
        const cond = clamped >= VISIBILITY_THRESHOLD
            ? deriveRainCondensation(clamped)
            : (cur.snowIntensity >= VISIBILITY_THRESHOLD ? cur.condensation : 0.03);
        const puddle = deriveRainPuddleWetness(clamped);

        cur.condensation = cond;
        target.condensation = cond;
        cur.puddleWetness = puddle;
        target.puddleWetness = puddle;

        if (clamped >= VISIBILITY_THRESHOLD) {
            cur.snowIntensity = 0;
            target.snowIntensity = 0;
            cur.kind = clamped > 0.48 ? 'rain' : 'drizzle';
            target.kind = cur.kind;
        } else if (cur.snowIntensity < VISIBILITY_THRESHOLD) {
            cur.kind = 'clear';
            target.kind = 'clear';
            cur.thunderProbability = 0;
            target.thunderProbability = 0;
            lightningFlash = 0;
            strikeAge = -1;
            thunderDelay = -1;
        }

        syncUniformsAndVisibility();
        uniforms.uWetness.value = wet;
        return cur.rainIntensity;
    }

    function getRainIntensity() {
        return cur.rainIntensity;
    }

    function getLightningFlash() {
        return lightningFlash;
    }

    // Apply initial options (explicit weather object or explicit numeric rainIntensity; otherwise dry clear).
    if (options.weather && typeof options.weather === 'object') {
        setWeatherState(options.weather, { immediate: true });
    }
    if (Number.isFinite(options.rainIntensity)) {
        setRainIntensity(options.rainIntensity);
    } else if (!options.weather) {
        syncUniformsAndVisibility();
    }

    function triggerWaterSpray(worldPos, intensity = 1) {
        if (disposed || !worldPos) return false;
        const x = Number.isFinite(worldPos.x) ? worldPos.x : 0;
        const y = Number.isFinite(worldPos.y) ? worldPos.y : 1.1;
        const z = Number.isFinite(worldPos.z) ? worldPos.z : 0;
        spray.uniforms.uSprayOrigin.value.set(x, y, z);
        spray.uniforms.uSprayIntensity.value = THREE.MathUtils.clamp(
            Number.isFinite(intensity) ? intensity : 1, 0.25, 1.5
        );
        spray.uniforms.uSprayTime.value = 0;
        sprayElapsed = 0;
        sprayActive = true;
        spray.points.visible = true;
        return true;
    }

    function updateLightning(dt) {
        if (prefersReducedMotion || cur.thunderProbability <= 0.2) {
            lightningFlash = 0;
            strikeAge = -1;
            thunderDelay = -1;
            return;
        }
        if (dt <= 0) return;

        if (strikeAge >= 0) {
            strikeAge += dt;
            if (strikeAge >= 0.65) {
                strikeAge = -1;
                lightningFlash = 0;
            } else {
                const p1 = Math.exp(-Math.pow((strikeAge - 0.045) / 0.042, 2));
                const p2 = 0.62 * Math.exp(-Math.pow((strikeAge - 0.21) / 0.062, 2));
                const tail = strikeAge > 0.21 ? 0.22 * Math.exp(-(strikeAge - 0.21) * 7.5) : 0;
                lightningFlash = THREE.MathUtils.clamp(strikePeak * Math.max(p1, p2 + tail), 0, 1);
            }
        } else {
            nextStrikeIn -= dt;
            if (nextStrikeIn <= 0) {
                strikeAge = 0;
                strikePeak = 0.68 + lightningRng() * 0.32;
                lightningFlash = THREE.MathUtils.clamp(strikePeak * 0.85, 0, 1);
                thunderDelay = 0.9 + lightningRng() * 1.9;
                pendingThunderIntensity = 0.50 + strikePeak * 0.45;
                nextStrikeIn = 12 + lightningRng() * 16;
            }
        }

        if (thunderDelay >= 0) {
            thunderDelay -= dt;
            if (thunderDelay <= 0) {
                thunderDelay = -1;
                if (onThunder) {
                    try {
                        onThunder(pendingThunderIntensity);
                    } catch {
                        // Never let audio callback disrupt frame update.
                    }
                }
            }
        }
    }

    function update(state = {}) {
        if (disposed) return;

        let dt = 0;
        if (Number.isFinite(state.dt)) {
            dt = Math.max(0, Math.min(0.25, state.dt));
            elapsed = Number.isFinite(state.time) ? state.time : (elapsed + dt);
        } else if (Number.isFinite(state.time)) {
            dt = lastUpdateTime === null ? 0 : Math.max(0, Math.min(0.25, state.time - lastUpdateTime));
            elapsed = state.time;
        }
        lastUpdateTime = elapsed;

        if (state.weather && typeof state.weather === 'object') {
            setWeatherState(state.weather, { immediate: dt <= 0 });
        }
        if (Number.isFinite(state.rainIntensity)) {
            setRainIntensity(state.rainIntensity);
        }

        uniforms.uTime.value = elapsed;

        // Smooth ~3 s transition across weather regimes (instant when dt <= 0).
        if (dt > 0) {
            const alpha = 1 - Math.exp(-dt / WEATHER_LERP_TAU);
            cur.rainIntensity = lerpScalar(cur.rainIntensity, target.rainIntensity, alpha);
            cur.snowIntensity = lerpScalar(cur.snowIntensity, target.snowIntensity, alpha);
            cur.fogDensity = lerpScalar(cur.fogDensity, target.fogDensity, alpha);
            cur.condensation = lerpScalar(cur.condensation, target.condensation, alpha);
            cur.puddleWetness = lerpScalar(cur.puddleWetness, target.puddleWetness, alpha);
            cur.sunbeamScale = lerpScalar(cur.sunbeamScale, target.sunbeamScale, alpha);
            cur.thunderProbability = lerpScalar(cur.thunderProbability, target.thunderProbability, alpha);
            cur.windDirX = lerpScalar(cur.windDirX, target.windDirX, alpha);
            cur.windDirZ = lerpScalar(cur.windDirZ, target.windDirZ, alpha);
            cur.windSpeedKmh = lerpScalar(cur.windSpeedKmh, target.windSpeedKmh, alpha);
            cur.cloudCover = lerpScalar(cur.cloudCover, target.cloudCover, alpha);
            cur.tempC = lerpScalar(cur.tempC, target.tempC, alpha);
            cur.humidity = lerpScalar(cur.humidity, target.humidity, alpha);
            syncUniformsAndVisibility();
        } else {
            copyScalarsTargetToCur();
        }

        // Restrained distant storm lightning pulse & delayed thunder callback.
        updateLightning(dt);

        // Organic wind gust sway centered around live horizontal wind vector.
        const wt = elapsed * (prefersReducedMotion ? 0.02 : 0.18);
        const windMag = Math.hypot(cur.windDirX, cur.windDirZ);
        const gust = prefersReducedMotion ? 0.0 : (0.025 + windMag * 0.18);
        uniforms.uWindDir.value.set(
            cur.windDirX + (Math.sin(wt * 0.71) * 0.7 + Math.cos(wt * 0.29) * 0.3) * gust,
            cur.windDirZ + Math.cos(wt * 0.53) * gust * 0.75
        );

        // Lighting harmony for rain streaks, splashes, and snowfall.
        const dayness = Number.isFinite(state.dayness)
            ? THREE.MathUtils.clamp(state.dayness, 0, 1) : 1;
        const nightness = Number.isFinite(state.nightness)
            ? THREE.MathUtils.clamp(state.nightness, 0, 1) : (1 - dayness);
        const twilight = Number.isFinite(state.twilight)
            ? THREE.MathUtils.clamp(state.twilight, 0, 1) : (1 - Math.abs(dayness * 2 - 1));

        rain.uniforms.uDayness.value = dayness;
        rain.uniforms.uColor.value
            .copy(_dayRainColor)
            .lerp(_twilightRainColor, twilight * 0.45)
            .lerp(_nightRainColor, nightness * 0.85);
        if (lightningFlash > 0.005) {
            rain.uniforms.uColor.value.lerp(_lightningTint, lightningFlash * 0.45);
        }
        splashes.uniforms.uColor.value.copy(rain.uniforms.uColor.value);

        snow.uniforms.uColor.value
            .copy(_daySnowColor)
            .lerp(_twilightSnowColor, twilight * 0.35)
            .lerp(_nightSnowColor, nightness * 0.72);

        // Advance tactile watering spray burst and deactivate cleanly at end.
        if (sprayActive) {
            const sprayStep = dt > 0 ? dt : (1 / 60);
            sprayElapsed += prefersReducedMotion ? sprayStep * 1.4 : sprayStep;
            spray.uniforms.uSprayTime.value = sprayElapsed;
            if (sprayElapsed >= WATER_SPRAY_DURATION) {
                sprayActive = false;
                spray.points.visible = false;
            }
        }
    }

    function countTriangles(geom) {
        if (!geom) return 0;
        if (geom.index) return geom.index.count / 3;
        return (geom.attributes.position?.count ?? 0) / 3;
    }

    function stats() {
        const meshes = [rain.mesh, splashes.points, puddles.mesh, snow.mesh, spray.points];
        const visibleDraws = meshes.reduce((acc, obj) => acc + (obj.visible ? 1 : 0), 0);
        const triangles =
            countTriangles(rain.mesh.geometry) * RAIN_STREAK_COUNT +
            countTriangles(snow.mesh.geometry) * SNOW_FLAKE_COUNT +
            countTriangles(puddles.mesh.geometry);
        return {
            drawCalls: meshes.length,
            visibleDrawCalls: visibleDraws,
            triangles: Math.round(triangles),
            rainStreakCount: RAIN_STREAK_COUNT,
            snowFlakeCount: SNOW_FLAKE_COUNT,
            splashDropCount: SPLASH_DROP_COUNT,
            puddleCount: puddles.specs.length,
            waterSprayCount: WATER_SPRAY_COUNT,
            sprayActive,
            weatherKind: cur.kind,
            rainIntensity: cur.rainIntensity,
            snowIntensity: cur.snowIntensity,
            condensation: cur.condensation,
            puddleWetness: cur.puddleWetness,
            cloudCover: cur.cloudCover,
            sunClarity: uniforms.uSunClarity.value,
            wetness: uniforms.uWetness.value,
            lightningFlash,
            prefersReducedMotion,
            envelope: { ...env },
        };
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        sprayActive = false;
        lightningFlash = 0;
        rain.mesh.geometry.dispose();
        rain.mesh.material.dispose();
        splashes.points.geometry.dispose();
        splashes.points.material.dispose();
        puddles.mesh.geometry.dispose();
        puddles.mesh.material.dispose();
        snow.mesh.geometry.dispose();
        snow.mesh.material.dispose();
        spray.points.geometry.dispose();
        spray.points.material.dispose();
        group.removeFromParent();
    }

    return {
        group,
        uniforms,
        setRainIntensity,
        getRainIntensity,
        setWeatherState,
        getWeatherState,
        getLightningFlash,
        triggerWaterSpray,
        update,
        stats,
        dispose,
    };
}
