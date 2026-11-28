import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
    attenuateWoodlandRadiance,
    softClampWoodlandHotspots,
    createForestAtmosphere,
    fitForestShadow,
} from '../forest-atmosphere.js';

for (const type of [THREE.HalfFloatType, THREE.FloatType]) {
    test(`forest indirect-light attenuation preserves alpha and scales linear radiance (${type})`, () => {
        const half = type === THREE.HalfFloatType;
        const values = [2, .25, 12, 1, 0, 1, .125, .5];
        const data = half ? new Uint16Array(values.map(THREE.DataUtils.toHalfFloat)) : new Float32Array(values);
        const texture = new THREE.DataTexture(data, 2, 1, THREE.RGBAFormat, type);
        attenuateWoodlandRadiance(texture, .5);
        for (let i = 0; i < data.length; i++) {
            const actual = half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i];
            assert.equal(actual, values[i] * (i % 4 === 3 ? 1 : .5));
        }
        assert.ok(texture.version > 0);
        texture.dispose();
    });
}

test('sky follows fog/day clock without landscape imagery or depth occlusion', () => {
    const sky = createForestAtmosphere();
    const horizon = new THREE.Color(0x070d12), sun = new THREE.Vector3(1, 0, 0);
    sky.update(horizon, 0, 1, sun);
    assert.deepEqual(sky.mesh.material.uniforms.horizon.value, horizon);
    assert.deepEqual(sky.mesh.material.uniforms.sunlight.value, sun);
    assert.equal(sky.mesh.material.uniforms.daylight.value, 0);
    assert.equal(sky.mesh.material.depthWrite, false);
    assert.equal(sky.mesh.frustumCulled, false);
    assert.equal(sky.mesh.material.map, undefined);
    let disposed = 0;
    sky.mesh.geometry.addEventListener('dispose', () => disposed++);
    sky.mesh.material.addEventListener('dispose', () => disposed++);
    const scene = new THREE.Scene();
    scene.add(sky.mesh);
    sky.dispose();
    assert.equal(disposed, 2);
    assert.equal(scene.children.length, 0);
});


test('directional shadows cover the greenhouse and near canopy at every sun azimuth', () => {
    const light = new THREE.DirectionalLight();
    for (let azimuth = 0; azimuth < Math.PI * 2; azimuth += Math.PI / 4) {
        for (const elevation of [.025, .35, 1.56]) {
            const direction = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation),
                Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
            fitForestShadow(light, direction);
            const camera = light.shadow.camera;
            for (const x of [-30, 30]) for (const y of [-1, 36]) for (const z of [-65, 25]) {
                const clip = new THREE.Vector3(x, y, z).project(camera);
                assert.ok([clip.x, clip.y, clip.z].every(v => Math.abs(v) <= 1),
                    `clipped receiver/canopy ${x},${y},${z} at ${azimuth}/${elevation}`);
            }
        }
    }
});

for (const type of [THREE.HalfFloatType, THREE.FloatType]) {
    test(`softClampWoodlandHotspots compresses solar spikes while preserving normal radiance, hue, and alpha (${type})`, () => {
        const half = type === THREE.HalfFloatType;
        // 3 pixels: normal forest bounce (<1.8), mid sky (>1.8), baked 35.58-lum solar spike.
        const values = [
            0.55, 0.90, 0.35, 1.0,
            2.80, 3.00, 3.40, 0.5,
            40.0, 35.58, 25.0, 0.75,
        ];
        const data = half ? new Uint16Array(values.map(THREE.DataUtils.toHalfFloat)) : new Float32Array(values);
        const texture = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat, type);
        softClampWoodlandHotspots(texture, { knee: 1.8, maxRadiance: 3.2 });
        assert.ok(texture.version > 0);

        const readPx = idx => {
            const base = idx * 4;
            const out = [0, 1, 2, 3].map(k => (half ? THREE.DataUtils.fromHalfFloat(data[base + k]) : data[base + k]));
            for (const c of out) assert.ok(Number.isFinite(c), `non-finite channel in pixel ${idx}`);
            const lum = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
            return { r: out[0], g: out[1], b: out[2], a: out[3], lum };
        };

        const tol = half ? 1e-2 : 1e-5;
        const p0 = readPx(0);
        const p1 = readPx(1);
        const p2 = readPx(2);

        // Normal woodland pixel (< knee) stays completely untouched.
        assert.ok(Math.abs(p0.r - 0.55) < tol);
        assert.ok(Math.abs(p0.g - 0.90) < tol);
        assert.ok(Math.abs(p0.b - 0.35) < tol);
        assert.equal(p0.a, 1.0);

        // Mid sky and extreme 35.58 solar spike roll off monotonically below 3.5 (<= 3.2).
        assert.ok(p1.lum > 1.8 && p1.lum < p2.lum, `expected monotonic soft-knee: p1=${p1.lum}, p2=${p2.lum}`);
        assert.ok(p2.lum > 1.8 && p2.lum < 3.5 && p2.lum <= 3.21, `solar spike must clamp cleanly, got ${p2.lum}`);
        assert.equal(p1.a, 0.5);
        assert.equal(p2.a, 0.75);

        // Chromaticity / hue ratio preserved cleanly.
        assert.ok(Math.abs((p2.r / p2.g) - (40.0 / 35.58)) < (half ? 0.02 : 1e-4));
        assert.ok(Math.abs((p2.b / p2.g) - (25.0 / 35.58)) < (half ? 0.02 : 1e-4));

        texture.dispose();
    });
}

test('softClampWoodlandHotspots sanitizes non-finite channels with zero NaNs', () => {
    const data = new Float32Array([NaN, Infinity, -Infinity, 1.0]);
    const texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.FloatType);
    softClampWoodlandHotspots(texture);
    for (let i = 0; i < 4; i++) assert.ok(Number.isFinite(data[i]));
    assert.equal(data[3], 1.0);
    texture.dispose();
});

test('sky dome exposes sunClarity uniform, defaults to 1, and renders solar disc + Mie corona', () => {
    const sky = createForestAtmosphere();
    const fog = new THREE.Color(0x667568);
    const sun = new THREE.Vector3(0.4, 0.6, -0.7).normalize();

    // Backwards-compatible 4-arg call defaults clarity to 1.
    sky.update(fog, 1, 0, sun);
    assert.equal(sky.mesh.material.uniforms.sunClarity.value, 1);
    const clearZenithB = sky.mesh.material.uniforms.zenith.value.b;

    // Overcast clarity collapses cleanly and shifts zenith toward slate-grey.
    sky.update(fog, 1, 0, sun, 0);
    assert.equal(sky.mesh.material.uniforms.sunClarity.value, 0);
    assert.ok(clearZenithB > sky.mesh.material.uniforms.zenith.value.b, 'clear sky zenith should lean bluer than overcast');

    // Intermediate and out-of-range clarity values clamp cleanly.
    sky.update(fog, 0.8, 0.2, sun, 0.62);
    assert.equal(sky.mesh.material.uniforms.sunClarity.value, 0.62);
    sky.update(fog, 1, 0, sun, -0.5);
    assert.equal(sky.mesh.material.uniforms.sunClarity.value, 0);
    sky.update(fog, 1, 0, sun, 2.5);
    assert.equal(sky.mesh.material.uniforms.sunClarity.value, 1);

    // Shader includes solar disc + Mie corona and balanced GLSL.
    const frag = sky.mesh.material.fragmentShader;
    assert.ok(frag.includes('sunClarity'));
    assert.ok(frag.includes('sunDisc'));
    assert.ok(frag.includes('innerCorona') && frag.includes('outerCorona'));
    let curly = 0, paren = 0;
    for (const ch of sky.mesh.material.vertexShader + '\n' + frag) {
        if (ch === '{') curly++; else if (ch === '}') curly--;
        else if (ch === '(') paren++; else if (ch === ')') paren--;
        assert.ok(curly >= 0 && paren >= 0);
    }
    assert.equal(curly, 0);
    assert.equal(paren, 0);
    assert.ok(!/\b(?:float|int|vec2|vec3|vec4|bool)\s+(?:active|input|output|filter|common|partition|patch|sample|resource)\b/.test(frag));
    assert.equal(sky.mesh.renderOrder, -3);
    assert.equal(sky.mesh.material.depthWrite, false);
    sky.dispose();
});
