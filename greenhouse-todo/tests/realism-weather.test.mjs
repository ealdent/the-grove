import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
    createGreenhouseWeather,
    evaluateRainStreakWorldBounds,
    greenhouseRoofY,
    isInsideGreenhouseInterior,
} from '../realism-weather.js';
import { createThinGlazing, buildGreenhouseGroundDetails } from '../realism-architecture.js';
import { getWoodlandGroundHeight } from '../realism-terrain.js';
import { GreenhouseAudio } from '../audio.js';

function assertBalancedGlsl(source, label) {
    let curly = 0, paren = 0;
    for (const ch of source) {
        if (ch === '{') curly++;
        else if (ch === '}') curly--;
        else if (ch === '(') paren++;
        else if (ch === ')') paren--;
        assert.ok(curly >= 0, `${label}: unexpected closing brace`);
        assert.ok(paren >= 0, `${label}: unexpected closing paren`);
    }
    assert.equal(curly, 0, `${label}: unbalanced braces`);
    assert.equal(paren, 0, `${label}: unbalanced parentheses`);
    assert.ok(!source.includes('undefined'), `${label}: interpolated undefined`);
    assert.ok(!source.includes('NaN'), `${label}: interpolated NaN`);
    assert.ok(!/\b(?:float|int|vec2|vec3|vec4|bool)\s+(?:active|input|output|filter|common|partition|patch|sample|resource)\b/.test(source),
        `${label}: GLSL ES 3.00 reserved keyword used as identifier`);
}

function assertClosedManifold(geometry, label) {
    const pos = geometry.getAttribute('position');
    const idx = geometry.getIndex();
    assert.ok(pos && pos.count > 0, `${label}: missing position attribute`);
    assert.ok(idx && idx.count > 0 && idx.count % 3 === 0, `${label}: expected indexed triangles`);

    for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)),
            `${label}: non-finite vertex at ${i}`);
    }

    const halfEdges = new Map();
    let signedVolume = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), cross = new THREE.Vector3();
    for (let i = 0; i < idx.count; i += 3) {
        const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
        for (const [u, v] of [[i0, i1], [i1, i2], [i2, i0]]) {
            const key = `${u}:${v}`;
            halfEdges.set(key, (halfEdges.get(key) ?? 0) + 1);
        }
        a.fromBufferAttribute(pos, i0);
        b.fromBufferAttribute(pos, i1);
        c.fromBufferAttribute(pos, i2);
        signedVolume += a.dot(cross.crossVectors(b, c)) / 6;
    }

    assert.ok(signedVolume > 0, `${label}: expected outward-wound closed positive volume, got ${signedVolume}`);
    for (const [key, count] of halfEdges) {
        assert.equal(count, 1, `${label}: non-manifold duplicate half-edge ${key}`);
        const [u, v] = key.split(':');
        assert.equal(halfEdges.get(`${v}:${u}`), 1, `${label}: open boundary edge ${u}->${v}`);
    }
}

test('createGreenhouseWeather exposes shared uniforms, stays within 4 draws, and validates all shaders', () => {
    const scene = new THREE.Scene();
    const roofShape = { wallTopY: 6, ridgeY: 11, halfWidth: 8, zMin: -45, zMax: 5 };
    const weather = createGreenhouseWeather(scene, {
        roofShape,
        getGroundHeight: getWoodlandGroundHeight,
    });

    assert.equal(scene.children.includes(weather.group), true);
    assert.ok(weather.uniforms.uTime && weather.uniforms.uRainIntensity && weather.uniforms.uWetness && weather.uniforms.uWindDir);
    assert.ok(weather.getRainIntensity() > 0.3 && weather.getRainIntensity() <= 0.75);

    const s = weather.stats();
    assert.ok(s.drawCalls <= 4, `expected <= 4 draw calls, got ${s.drawCalls}`);
    assert.equal(weather.group.children.length, s.drawCalls);
    assert.equal(s.sprayActive, false);
    assert.equal(s.visibleDrawCalls, 3, 'water spray must be hidden when idle');

    // Clamp setRainIntensity cleanly
    assert.equal(weather.setRainIntensity(2.5), 1);
    assert.equal(weather.getRainIntensity(), 1);
    assert.equal(weather.setRainIntensity(-1), 0);
    assert.equal(weather.getRainIntensity(), 0);
    assert.equal(weather.stats().visibleDrawCalls, 1, 'rain & splashes hide at rainIntensity = 0');
    weather.setRainIntensity(0.6);

    // Check every ShaderMaterial + patched StandardMaterial
    for (const child of weather.group.children) {
        if (child.material.isShaderMaterial) {
            assertBalancedGlsl(child.material.vertexShader, `${child.name} vertex`);
            assertBalancedGlsl(child.material.fragmentShader, `${child.name} fragment`);
            const attrs = [...child.material.vertexShader.matchAll(/\battribute\s+(?:float|vec2|vec3|vec4)\s+(\w+)\s*;/g)];
            for (const [, name] of attrs) {
                assert.ok(child.geometry.getAttribute(name), `${child.name}: missing attribute ${name}`);
            }
            const unifs = [...(child.material.vertexShader + '\n' + child.material.fragmentShader)
                .matchAll(/\buniform\s+(?:float|int|vec2|vec3|vec4|mat3|mat4)\s+(\w+)\s*;/g)];
            for (const [, name] of unifs) {
                assert.ok(name in child.material.uniforms, `${child.name}: missing uniform ${name}`);
            }
        } else if (typeof child.material.onBeforeCompile === 'function') {
            const mockShader = {
                uniforms: {},
                vertexShader: THREE.ShaderLib.standard.vertexShader,
                fragmentShader: THREE.ShaderLib.standard.fragmentShader,
            };
            child.material.onBeforeCompile(mockShader);
            assertBalancedGlsl(mockShader.vertexShader, `${child.name} patched standard vertex`);
            assertBalancedGlsl(mockShader.fragmentShader, `${child.name} patched standard fragment`);
            assert.equal(mockShader.uniforms.uTime, weather.uniforms.uTime);
            assert.equal(mockShader.uniforms.uRainIntensity, weather.uniforms.uRainIntensity);
            assert.equal(mockShader.uniforms.uWetness, weather.uniforms.uWetness);
        }
    }

    let disposed = 0;
    for (const child of weather.group.children) {
        child.geometry.addEventListener('dispose', () => disposed++);
        child.material.addEventListener('dispose', () => disposed++);
    }
    weather.dispose();
    assert.equal(disposed, s.drawCalls * 2);
    assert.equal(scene.children.length, 0);
});

test('zero rain streaks or eave drips ever clip inside the greenhouse interior envelope', () => {
    const scene = new THREE.Scene();
    const roofShape = { wallTopY: 6, ridgeY: 11, halfWidth: 8, zMin: -45, zMax: 5 };
    const weather = createGreenhouseWeather(scene, { roofShape, getGroundHeight: getWoodlandGroundHeight });

    const rainMesh = weather.group.children.find(c => c.name.includes('rainfall'));
    const anchorAttr = rainMesh.geometry.getAttribute('aAnchor');
    const paramAttr = rainMesh.geometry.getAttribute('aParam');
    const metaAttr = rainMesh.geometry.getAttribute('aMeta');
    const env = weather.stats().envelope;

    let visibleChecked = 0;
    for (const time of [0, 0.37, 1.9, 5.4, 17.8]) {
        for (const [windX, windZ] of [[0.24, 0.12], [-0.22, -0.10], [0.0, 0.0]]) {
            for (let i = 0; i < anchorAttr.count; i++) {
                const res = evaluateRainStreakWorldBounds(
                    { x: anchorAttr.getX(i), y: anchorAttr.getY(i), z: anchorAttr.getZ(i) },
                    {
                        phase: paramAttr.getX(i),
                        speed: paramAttr.getY(i),
                        length: paramAttr.getZ(i),
                        rank: paramAttr.getW(i),
                        overhead: metaAttr.getX(i),
                    },
                    { time, rainIntensity: 1.0, windX, windZ },
                    env
                );
                if (!res.visible) continue;
                visibleChecked++;
                for (const pt of [res.top, res.bottom]) {
                    assert.equal(
                        isInsideGreenhouseInterior(pt.x, pt.y, pt.z, roofShape, 0),
                        false,
                        `rain streak ${i} at t=${time} clipped interior at (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}, ${pt.z.toFixed(2)}) vs roofY=${greenhouseRoofY(pt.x, roofShape).toFixed(2)}`
                    );
                }
            }
        }
    }
    assert.ok(visibleChecked > 5000, `expected thousands of visible rain streak checks, got ${visibleChecked}`);

    // Eave drips & splashes must also originate outside the greenhouse footprint
    const splashes = weather.group.children.find(c => c.name.includes('splashes'));
    const sPos = splashes.geometry.getAttribute('position');
    for (let i = 0; i < sPos.count; i++) {
        const x = sPos.getX(i), y = sPos.getY(i), z = sPos.getZ(i);
        assert.equal(isInsideGreenhouseInterior(x, y, z, roofShape, 0), false,
            `splash/eave point ${i} inside interior: (${x}, ${y}, ${z})`);
    }

    // Interior puddles must stay clear of bench footprints (|x| in [2.0, 4.0], z in [-37.5, 1.5])
    const puddles = weather.group.children.find(c => c.name.includes('puddles'));
    const pPos = puddles.geometry.getAttribute('position');
    const pData = puddles.geometry.getAttribute('aPuddle');
    for (let i = 0; i < pPos.count; i++) {
        const x = pPos.getX(i), y = pPos.getY(i), z = pPos.getZ(i);
        const exposure = pData.getY(i);
        if (exposure < 0.5) {
            const inBench = Math.abs(x) > 2.0 && Math.abs(x) < 4.0 && z > -37.5 && z < 1.5;
            assert.equal(inBench, false, `interior puddle vertex ${i} clips bench footprint (${x.toFixed(2)}, ${z.toFixed(2)})`);
            assert.ok(y > 0.008 && y < 0.02, `interior puddle height out of flush range: ${y}`);
        } else {
            const groundH = getWoodlandGroundHeight(x, z);
            assert.ok(Math.abs((y - groundH) - 0.0155) < 0.005,
                `exterior puddle vertex ${i} should hug terrain: y=${y}, ground=${groundH}`);
        }
    }

    weather.dispose();
});

test('watering spray activates cleanly on triggerWaterSpray and returns to idle hidden state', () => {
    const scene = new THREE.Scene();
    const weather = createGreenhouseWeather(scene);
    const spray = weather.group.children.find(c => c.name.includes('watering spray'));
    assert.equal(spray.visible, false);

    weather.triggerWaterSpray(new THREE.Vector3(-3, 1.15, -4), 1.0);
    assert.equal(spray.visible, true);
    assert.equal(weather.stats().sprayActive, true);
    assert.equal(spray.material.uniforms.uSprayOrigin.value.x, -3);

    for (let i = 0; i < 4; i++) weather.update({ dt: 0.1, dayness: 0.9 });
    assert.equal(spray.visible, true);
    assert.ok(spray.material.uniforms.uSprayTime.value >= 0.39);

    for (let i = 0; i < 10; i++) weather.update({ dt: 0.1, dayness: 0.9 });
    assert.equal(spray.visible, false);
    assert.equal(weather.stats().sprayActive, false);

    weather.dispose();
});

test('createThinGlazing preserves backwards compatibility and compiles world-space rain/condensation shader', () => {
    const scene = new THREE.Scene();
    const weather = createGreenhouseWeather(scene);

    // 0 args, 1 arg (false/true), and 2 args (with shared weatherUniforms)
    const wallDefault = createThinGlazing();
    const wallExplicit = createThinGlazing(false);
    const roofExplicit = createThinGlazing(true);
    const wallLinked = createThinGlazing(false, weather.uniforms);
    const roofLinked = createThinGlazing(true, weather.uniforms);

    for (const [label, mat, isRoof, shared] of [
        ['wallDefault', wallDefault, false, false],
        ['wallExplicit', wallExplicit, false, false],
        ['roofExplicit', roofExplicit, true, false],
        ['wallLinked', wallLinked, false, true],
        ['roofLinked', roofLinked, true, true],
    ]) {
        assert.equal(mat.transparent, true);
        assert.equal(mat.depthWrite, false);
        assert.ok(mat.userData.dayTint?.isColor, `${label}: missing dayTint`);
        assert.ok(Number.isFinite(mat.userData.dayRoughness), `${label}: missing dayRoughness`);
        assert.ok(Number.isFinite(mat.userData.nightRoughness), `${label}: missing nightRoughness`);
        assert.equal(mat.customProgramCacheKey(), 'thin-glazing-v3');

        const mockShader = {
            uniforms: {},
            vertexShader: THREE.ShaderLib.standard.vertexShader,
            fragmentShader: THREE.ShaderLib.standard.fragmentShader,
        };
        mat.onBeforeCompile(mockShader);
        assertBalancedGlsl(mockShader.vertexShader, `${label} vertex`);
        assertBalancedGlsl(mockShader.fragmentShader, `${label} fragment`);
        assert.ok(mockShader.fragmentShader.includes('ghGlassRivuletLayer'));
        assert.ok(mockShader.fragmentShader.includes('ghCondensation'));
        assert.ok(mockShader.uniforms.uTime && mockShader.uniforms.uRainIntensity && mockShader.uniforms.uWetness);
        assert.equal(mockShader.uniforms.uIsRoof?.value, isRoof ? 1 : 0);
        if (shared) {
            assert.equal(mockShader.uniforms.uTime, weather.uniforms.uTime);
            assert.equal(mockShader.uniforms.uRainIntensity, weather.uniforms.uRainIntensity);
            assert.equal(mockShader.uniforms.uWetness, weather.uniforms.uWetness);
            assert.equal(mockShader.uniforms.uWindDir, weather.uniforms.uWindDir);
        }
        mat.dispose();
    }

    weather.dispose();
});

test('buildGreenhouseGroundDetails builds <= 2 closed static solid draw calls within budget', () => {
    const scene = new THREE.Scene();
    const weather = createGreenhouseWeather(scene);
    const details = buildGreenhouseGroundDetails(scene, null, { weatherUniforms: weather.uniforms });

    const s = details.stats();
    assert.ok(s.drawCalls <= 2, `expected <= 2 draw calls, got ${s.drawCalls}`);
    assert.equal(details.group.children.length, 2);
    assert.ok(s.triangles >= 1500 && s.triangles <= 4500, `expected ~3k tris, got ${s.triangles}`);

    // Both flagstones and moss tufts must be closed outward-wound 3D solids (no alpha cards)
    assertClosedManifold(details.flagstones.geometry, 'flagstones');
    assertClosedManifold(details.mossTufts.geometry, 'mossTufts');
    assert.equal(details.flagstones.material.alphaTest, 0);
    assert.equal(details.mossTufts.material.alphaTest, 0);
    assert.equal(details.flagstones.receiveShadow, true);
    assert.equal(details.mossTufts.receiveShadow, true);

    // Flagstones stay strictly recessed flush (top <= 0.008 m, bottom < 0) in center aisle
    const fBox = details.flagstones.geometry.boundingBox;
    assert.ok(fBox.max.y <= 0.008, `flagstone relief ${fBox.max.y} exceeds 0.008 m`);
    assert.ok(fBox.min.y < 0, `flagstones should embed cleanly into soil, minY=${fBox.min.y}`);
    assert.ok(fBox.min.x > -1.9 && fBox.max.x < 1.9, `flagstones must stay in aisle: [${fBox.min.x}, ${fBox.max.x}]`);

    // Verify optional weather-linked flagstone shader compiles cleanly
    const mockShader = {
        uniforms: {},
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    details.flagstones.material.onBeforeCompile(mockShader);
    assertBalancedGlsl(mockShader.vertexShader, 'flagstone vertex');
    assertBalancedGlsl(mockShader.fragmentShader, 'flagstone fragment');

    let disposed = 0;
    details.flagstones.geometry.addEventListener('dispose', () => disposed++);
    details.flagstones.material.addEventListener('dispose', () => disposed++);
    details.mossTufts.geometry.addEventListener('dispose', () => disposed++);
    details.mossTufts.material.addEventListener('dispose', () => disposed++);
    details.dispose();
    assert.equal(disposed, 4);

    weather.dispose();
});

test('audio.js synthesizes rain-on-glass, watering bursts, and rate-limited panned prop impacts', () => {
    const events = { oscillators: [], sources: [], panners: [], targets: [] };

    function makeParam(initial = 0) {
        return {
            value: initial,
            setValueAtTime(v) { this.value = v; },
            linearRampToValueAtTime(v) { this.value = v; },
            exponentialRampToValueAtTime(v) { this.value = v; },
            setTargetAtTime(v) { this.value = v; events.targets.push(v); },
        };
    }

    function makeNode(extra = {}) {
        return {
            connect(dest) { return dest; },
            disconnect() {},
            ...extra,
        };
    }

    class MockAudioContext {
        constructor() {
            this.state = 'running';
            this.sampleRate = 44100;
            this.currentTime = 1.0;
            this.destination = makeNode();
        }
        createGain() { return makeNode({ gain: makeParam(1) }); }
        createBiquadFilter() { return makeNode({ type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1) }); }
        createStereoPanner() {
            const p = makeNode({ pan: makeParam(0) });
            events.panners.push(p);
            return p;
        }
        createOscillator() {
            const o = makeNode({
                type: 'sine',
                frequency: makeParam(440),
                start() {},
                stop() {},
            });
            events.oscillators.push(o);
            return o;
        }
        createBuffer(channels, length, sampleRate) {
            const data = Array.from({ length: channels }, () => new Float32Array(length));
            return {
                numberOfChannels: channels,
                length,
                sampleRate,
                duration: length / sampleRate,
                getChannelData: ch => data[ch],
            };
        }
        createBufferSource() {
            const s = makeNode({ buffer: null, loop: false, playbackRate: makeParam(1), start() {}, stop() {} });
            events.sources.push(s);
            return s;
        }
        suspend() { this.state = 'suspended'; }
        resume() { this.state = 'running'; }
    }

    const prevAC = globalThis.AudioContext;
    const prevFetch = globalThis.fetch;
    globalThis.AudioContext = MockAudioContext;
    globalThis.fetch = async () => ({ ok: false, status: 404 });

    try {
        const audio = new GreenhouseAudio();
        audio.init();
        assert.ok(audio._rainBed, 'rain ambience bed should start immediately on init()');
        assert.ok(audio.state().rainIntensity > 0);

        // setRainIntensity clamps [0, 1] and updates rain gain target
        assert.equal(audio.setRainIntensity(1.5), 1);
        assert.equal(audio.setRainIntensity(0), 0);
        assert.equal(audio.setRainIntensity(0.75), 0.75);

        // update(dayness, rainIntensity) updates rain & triggers glass tap when due
        audio.ctx.currentTime = 3.0;
        const oscBeforeTap = events.oscillators.length;
        audio.update(0.8, 0.85);
        assert.equal(audio.rainIntensity, 0.85);
        assert.ok(events.oscillators.length > oscBeforeTap, 'rain glass tap should schedule on update');

        // playWatering synthesizes noise stream + droplet oscillators
        const srcBeforeWater = events.sources.length;
        const oscBeforeWater = events.oscillators.length;
        assert.equal(audio.playWatering(1.0), true);
        assert.ok(events.sources.length > srcBeforeWater);
        assert.ok(events.oscillators.length >= oscBeforeWater + 7);

        // playPropImpact supports metal & ceramic with stereo pan clamping & rate limiting
        assert.equal(audio.playPropImpact('metal', 0.01, 0), false, 'sub-threshold speed ignored');
        const pannersBefore = events.panners.length;
        assert.equal(audio.playPropImpact('metal', 1.4, -2.5), true);
        assert.equal(events.panners[pannersBefore].pan.value, -1, 'pan clamped to [-1, 1]');

        // Immediate repeat within cooldown is suppressed
        assert.equal(audio.playPropImpact('metal', 1.2, 0.4), false, 'rate-limit prevents rolling spam');

        // After cooldown, ceramic impact succeeds
        audio.ctx.currentTime += 0.09;
        assert.equal(audio.playPropImpact('ceramic', 0.9, 0.65), true);
        assert.equal(events.panners[events.panners.length - 1].pan.value, 0.65);

        // Muting silences all procedural one-shots
        audio.setEnabled(false);
        audio.ctx.currentTime += 0.2;
        assert.equal(audio.playWatering(1.0), false);
        assert.equal(audio.playPropImpact('metal', 1.5, 0), false);
    } finally {
        if (prevAC === undefined) delete globalThis.AudioContext;
        else globalThis.AudioContext = prevAC;
        if (prevFetch === undefined) delete globalThis.fetch;
        else globalThis.fetch = prevFetch;
    }
});
