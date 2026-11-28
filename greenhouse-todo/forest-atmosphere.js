import * as THREE from 'three';

/** Sky radiance above the modeled canopy. No photographed landscape or tree
 * silhouettes: distant forest depth comes exclusively from opaque geometry. */
export function createForestAtmosphere() {
    const uniforms = {
        horizon: { value: new THREE.Color(0x667568) },
        zenith: { value: new THREE.Color(0x9ca9a7) },
        sunlight: { value: new THREE.Vector3(0, 1, 0) },
        daylight: { value: 1 },
        sunClarity: { value: 1 },
    };
    const zenithOvercast = new THREE.Color(0x9ca9a7);
    const zenithClear = new THREE.Color(0x6b96bf);
    const zenithNight = new THREE.Color(0x101c29);
    const zenithBase = new THREE.Color();
    const material = new THREE.ShaderMaterial({
        uniforms, side: THREE.BackSide, depthWrite: false,
        vertexShader: `varying vec3 skyDirection;
            void main() {
                skyDirection = position;
                vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
                gl_Position = p.xyww;
            }`,
        fragmentShader: `
            uniform vec3 horizon, zenith, sunlight;
            uniform float daylight, sunClarity;
            varying vec3 skyDirection;
            float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
            float noise(vec2 p) {
                vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
                return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                           mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
            }
            void main() {
                vec3 d = normalize(skyDirection);
                float clarity = clamp(sunClarity, 0.0, 1.0);
                float altitude = smoothstep(0.0, 0.68, d.y);
                // Broad stationary cloud layers viewed from below, not a moving
                // screen-space overlay. The horizon matches the forest's fog.
                vec2 p = d.xz / max(0.18, d.y + 0.28);
                float cloud = 0.57*noise(p*2.1+4.7) + 0.28*noise(p*5.3-8.1)
                            + 0.15*noise(p*12.7+2.9);
                vec3 light = mix(horizon, zenith, altitude);
                float cloudContrast = mix(0.26, 0.10, clarity);
                light *= 1.0 + (cloud-0.5)*cloudContrast*altitude*daylight;

                float sunLen = length(sunlight);
                vec3 sDir = sunLen > 0.0001 ? sunlight / sunLen : vec3(0.0, 1.0, 0.0);
                float sunDot = max(0.0, dot(d, sDir));
                float aboveHorizon = smoothstep(-0.02, 0.14, sDir.y);
                float skyVis = smoothstep(-0.04, 0.03, d.y);
                float sunGate = daylight * aboveHorizon * skyVis;

                // Warm amber-gold near horizon/twilight, crisp pale warm-white at high noon.
                float lowSun = 1.0 - smoothstep(0.04, 0.42, sDir.y);
                vec3 discColor = mix(vec3(1.0, 0.97, 0.90), vec3(1.0, 0.76, 0.44), lowSun);
                vec3 coronaColor = mix(vec3(1.0, 0.92, 0.78), vec3(1.0, 0.58, 0.28), lowSun);

                // Soft-edged solar disc (~1.2-2.1 deg apparent radius so it peeks
                // naturally through canopy gaps & glass mullions) + Mie aureole.
                float sunDisc = smoothstep(0.99932, 0.99978, sunDot);
                float innerCorona = pow(sunDot, 220.0);
                float outerCorona = pow(sunDot, 32.0);
                float discVis = smoothstep(0.28, 0.85, clarity);
                float coronaVis = smoothstep(0.08, 0.72, clarity);
                float diffuseGlow = pow(sunDot, 10.0) * (1.0 - clarity) * 0.10 * altitude;

                light += coronaColor * (outerCorona * 0.32 + innerCorona * 0.95) * coronaVis * sunGate;
                light += discColor * (sunDisc * 3.8 * discVis) * sunGate;
                light += vec3(0.14, 0.13, 0.11) * diffuseGlow * sunGate;

                gl_FragColor = vec4(light,1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
    mesh.name = 'Overcast sky above the forest canopy';
    mesh.renderOrder = -3;
    mesh.frustumCulled = false;
    return {
        mesh,
        update(fogColor, dayness, nightness, sunDirection, clarity = 1) {
            const clearAmt = Number.isFinite(clarity) ? THREE.MathUtils.clamp(clarity, 0, 1) : 1;
            uniforms.horizon.value.copy(fogColor);
            zenithBase.copy(zenithOvercast).lerp(zenithClear, clearAmt);
            uniforms.zenith.value.copy(zenithBase).lerp(zenithNight, nightness);
            uniforms.daylight.value = dayness;
            uniforms.sunlight.value.copy(sunDirection);
            uniforms.sunClarity.value = clearAmt;
        },
        dispose() { mesh.geometry.dispose(); material.dispose(); mesh.removeFromParent(); },
    };
}

let cachedGain = NaN;
let halfFloatLut = null;

/** r160 has no Scene.environmentIntensity. Scale the linear radiance once
 * before PMREM, retaining the forest's indirect color without open-sky fill. */
export function attenuateWoodlandRadiance(texture, gain = 0.48) {
    const data = texture.image?.data;
    if (!data || !Number.isFinite(gain) || gain < 0) return;
    const len = data.length;
    if (texture.type === THREE.FloatType) {
        for (let i = 0; i < len; i += 4) {
            data[i] *= gain;
            data[i + 1] *= gain;
            data[i + 2] *= gain;
        }
        texture.needsUpdate = true;
        return;
    }
    if (texture.type !== THREE.HalfFloatType) return;
    const { fromHalfFloat, toHalfFloat } = THREE.DataUtils;
    if (len < 16384) {
        for (let i = 0; i < len; i += 4) {
            data[i] = toHalfFloat(fromHalfFloat(data[i]) * gain);
            data[i + 1] = toHalfFloat(fromHalfFloat(data[i + 1]) * gain);
            data[i + 2] = toHalfFloat(fromHalfFloat(data[i + 2]) * gain);
        }
        texture.needsUpdate = true;
        return;
    }
    if (cachedGain !== gain || !halfFloatLut) {
        if (!halfFloatLut) halfFloatLut = new Int32Array(65536);
        halfFloatLut.fill(-1);
        cachedGain = gain;
    }
    const lut = halfFloatLut;
    for (let i = 0; i < len; i += 4) {
        let h = data[i];
        let mapped = lut[h];
        if (mapped < 0) mapped = lut[h] = toHalfFloat(fromHalfFloat(h) * gain);
        data[i] = mapped;

        h = data[i + 1];
        mapped = lut[h];
        if (mapped < 0) mapped = lut[h] = toHalfFloat(fromHalfFloat(h) * gain);
        data[i + 1] = mapped;

        h = data[i + 2];
        mapped = lut[h];
        if (mapped < 0) mapped = lut[h] = toHalfFloat(fromHalfFloat(h) * gain);
        data[i + 2] = mapped;
    }
    texture.needsUpdate = true;
}

/** Smoothly compress baked HDR solar spikes above `knee` toward `maxRadiance`
 * with a C1 monotonic soft-knee curve while preserving RGB chromaticity,
 * alpha, and all normal woodland radiance <= `knee`. */
export function softClampWoodlandHotspots(texture, { knee = 1.8, maxRadiance = 3.2 } = {}) {
    const data = texture?.image?.data;
    if (!data || !Number.isFinite(knee) || !Number.isFinite(maxRadiance) || knee < 0 || maxRadiance <= knee) return;
    const span = maxRadiance - knee;
    const invSpan = 1 / span;
    const len = data.length;

    if (texture.type === THREE.FloatType) {
        for (let i = 0; i < len; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
                data[i] = Number.isFinite(r) ? Math.min(Math.max(r, 0), maxRadiance) : 0;
                data[i + 1] = Number.isFinite(g) ? Math.min(Math.max(g, 0), maxRadiance) : 0;
                data[i + 2] = Number.isFinite(b) ? Math.min(Math.max(b, 0), maxRadiance) : 0;
                continue;
            }
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            if (lum <= knee) continue;
            const newLum = knee + span * (1 - Math.exp(-(lum - knee) * invSpan));
            const scale = newLum / lum;
            data[i] = r * scale;
            data[i + 1] = g * scale;
            data[i + 2] = b * scale;
        }
        texture.needsUpdate = true;
        return;
    }

    if (texture.type !== THREE.HalfFloatType) return;
    const { fromHalfFloat, toHalfFloat } = THREE.DataUtils;
    for (let i = 0; i < len; i += 4) {
        const r = fromHalfFloat(data[i]);
        const g = fromHalfFloat(data[i + 1]);
        const b = fromHalfFloat(data[i + 2]);
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
            data[i] = toHalfFloat(Number.isFinite(r) ? Math.min(Math.max(r, 0), maxRadiance) : 0);
            data[i + 1] = toHalfFloat(Number.isFinite(g) ? Math.min(Math.max(g, 0), maxRadiance) : 0);
            data[i + 2] = toHalfFloat(Number.isFinite(b) ? Math.min(Math.max(b, 0), maxRadiance) : 0);
            continue;
        }
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum <= knee) continue;
        const newLum = knee + span * (1 - Math.exp(-(lum - knee) * invSpan));
        const scale = newLum / lum;
        data[i] = toHalfFloat(r * scale);
        data[i + 1] = toHalfFloat(g * scale);
        data[i + 2] = toHalfFloat(b * scale);
    }
    texture.needsUpdate = true;
}

// Only the greenhouse and its nearby canopy need directional shadow coverage.
// Fit in LIGHT space: a fixed world-Z-like orthographic offset clips the rear
// of the house when the sun moves east/west. Far forest batches do not cast.
export function fitForestShadow(light, direction) {
    light.target.position.set(0, 12, -20);
    light.position.copy(light.target.position).addScaledVector(direction, 100);
    light.target.updateMatrixWorld(true);
    light.updateMatrixWorld(true);
    light.shadow.updateMatrices(light);
    const camera = light.shadow.camera;
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    for (const x of [-30, 30]) for (const y of [-1, 36]) for (const z of [-65, 25]) {
        bounds.expandByPoint(point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse));
    }
    camera.left = bounds.min.x - 1;
    camera.right = bounds.max.x + 1;
    camera.bottom = bounds.min.y - 1;
    camera.top = bounds.max.y + 1;
    camera.near = Math.max(.1, -bounds.max.z - 1);
    camera.far = -bounds.min.z + 1;
    camera.updateProjectionMatrix();
    light.shadow.updateMatrices(light);
}
