import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
    createGreenhouseWeather,
    computeSunClarity,
    evaluateRainStreakWorldBounds,
    evaluateSnowFlakeWorldPos,
    greenhouseRoofY,
    isInsideGreenhouseInterior,
} from '../realism-weather.js';
import { getWeatherPreset } from '../local-weather.js';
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

test('createGreenhouseWeather starts dry (0 visible draws), exposes all shared uniforms, and validates all shaders', () => {
    const scene = new THREE.Scene();
    const roofShape = { wallTopY: 6, ridgeY: 11, halfWidth: 8, zMin: -45, zMax: 5 };
    const weather = createGreenhouseWeather(scene, {
        roofShape,
        getGroundHeight: getWoodlandGroundHeight,
    });

    assert.equal(scene.children.includes(weather.group), true);
    assert.ok(
        weather.uniforms.uTime &&
        weather.uniforms.uRainIntensity &&
        weather.uniforms.uSnowIntensity &&
        weather.uniforms.uWetness &&
        weather.uniforms.uCondensation &&
        weather.uniforms.uPuddleWetness &&
        weather.uniforms.uCloudCover &&
        weather.uniforms.uSunClarity &&
        weather.uniforms.uWindDir
    );
    // Dry by default so weather isn't nonstop rain until local weather/preset enables it.
    assert.equal(weather.getRainIntensity(), 0);

    const s = weather.stats();
    assert.ok(s.drawCalls <= 5, `expected <= 5 draw calls, got ${s.drawCalls}`);
    assert.equal(weather.group.children.length, s.drawCalls);
    assert.equal(s.sprayActive, false);
    assert.equal(s.visibleDrawCalls, 0, 'dry clear mode must hide rain, splashes, snow, puddles, and spray (0 GPU draws)');

    // Clamp setRainIntensity cleanly & derive wetness/condensation/puddles
    assert.equal(weather.setRainIntensity(2.5), 1);
    assert.equal(weather.getRainIntensity(), 1);
    assert.equal(weather.stats().visibleDrawCalls, 3, 'rain shows rain streaks, splashes, and puddles (snow & spray hidden)');
    assert.ok(weather.uniforms.uCondensation.value > 0.8);
    assert.ok(weather.uniforms.uPuddleWetness.value > 0.9);
    assert.equal(weather.setRainIntensity(-1), 0);
    assert.equal(weather.getRainIntensity(), 0);
    assert.equal(weather.stats().visibleDrawCalls, 0, 'rain, splashes, and puddles hide at rainIntensity = 0');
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
            assert.equal(mockShader.uniforms.uPuddleWetness, weather.uniforms.uPuddleWetness);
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

test('setWeatherState lerps smoothly across presets, hides dry meshes, and triggers storm lightning/thunder only in storms', () => {
    const scene = new THREE.Scene();
    const thunderEvents = [];
    const weather = createGreenhouseWeather(scene, {
        onThunder: intensity => thunderEvents.push(intensity),
    });

    const rainMesh = weather.group.children.find(c => c.name.includes('rainfall'));
    const splashMesh = weather.group.children.find(c => c.name.includes('splashes'));
    const puddleMesh = weather.group.children.find(c => c.name.includes('puddles'));
    const snowMesh = weather.group.children.find(c => c.name.includes('snowfall'));

    // Clear sunny: 0 precipitation & puddle draw calls
    weather.setWeatherState(getWeatherPreset('clear'), { immediate: true });
    assert.equal(rainMesh.visible, false);
    assert.equal(splashMesh.visible, false);
    assert.equal(puddleMesh.visible, false);
    assert.equal(snowMesh.visible, false);
    assert.equal(weather.stats().visibleDrawCalls, 0);

    // Smooth lerp transition into snow (~3 s)
    weather.setWeatherState(getWeatherPreset('snow'), { immediate: false });
    weather.update({ dt: 0.25, dayness: 0.7 });
    const midSnow = weather.getWeatherState().snowIntensity;
    assert.ok(midSnow > 0.05 && midSnow < 0.70, `expected smooth ramp, got ${midSnow}`);
    assert.equal(snowMesh.visible, true);
    assert.equal(rainMesh.visible, false);

    // Advance 6 s -> reaches full snow target
    for (let i = 0; i < 24; i++) weather.update({ dt: 0.25, dayness: 0.7 });
    assert.ok(Math.abs(weather.getWeatherState().snowIntensity - getWeatherPreset('snow').snowIntensity) < 0.01);
    assert.equal(weather.getLightningFlash(), 0);
    assert.equal(thunderEvents.length, 0);

    // Fog: humid condensation without rain or snow
    weather.setWeatherState(getWeatherPreset('fog'), { immediate: true });
    assert.equal(rainMesh.visible, false);
    assert.equal(snowMesh.visible, false);
    assert.ok(weather.uniforms.uCondensation.value >= 0.6);

    // Storm: enables lightning pulse & delayed thunder callback within 35 s window
    weather.setWeatherState(getWeatherPreset('storm'), { immediate: true });
    assert.equal(rainMesh.visible, true);
    assert.equal(puddleMesh.visible, true);
    assert.equal(snowMesh.visible, false);
    let maxFlash = 0;
    for (let i = 0; i < 360; i++) {
        weather.update({ dt: 0.1, dayness: 0.4 });
        maxFlash = Math.max(maxFlash, weather.getLightningFlash());
    }
    assert.ok(maxFlash > 0.4 && maxFlash <= 1.0, `expected restrained lightning flash in storm, got ${maxFlash}`);
    assert.ok(thunderEvents.length >= 1, 'storm should trigger delayed thunder callback');

    // Return to clear immediately -> lightning zeroes and all precipitation/puddles hide
    weather.setWeatherState(getWeatherPreset('clear'), { immediate: true });
    assert.equal(weather.getLightningFlash(), 0);
    assert.equal(weather.stats().visibleDrawCalls, 0);
    weather.dispose();

    // Reduced motion disables lightning flashes even in storms
    const reducedWeather = createGreenhouseWeather(scene, {
        prefersReducedMotion: true,
        weather: getWeatherPreset('storm'),
        onThunder: () => assert.fail('reduced motion must not trigger storm lightning/thunder'),
    });
    for (let i = 0; i < 350; i++) {
        reducedWeather.update({ dt: 0.1, dayness: 0.4 });
        assert.equal(reducedWeather.getLightningFlash(), 0);
    }
    reducedWeather.dispose();
});

test('zero snowflakes ever clip inside the greenhouse interior envelope', () => {
    const scene = new THREE.Scene();
    const roofShape = { wallTopY: 6, ridgeY: 11, halfWidth: 8, zMin: -45, zMax: 5 };
    const weather = createGreenhouseWeather(scene, { roofShape, getGroundHeight: getWoodlandGroundHeight });

    const snowMesh = weather.group.children.find(c => c.name.includes('snowfall'));
    const anchorAttr = snowMesh.geometry.getAttribute('aAnchor');
    const paramAttr = snowMesh.geometry.getAttribute('aParam');
    const metaAttr = snowMesh.geometry.getAttribute('aMeta');
    const env = weather.stats().envelope;
    assert.equal(weather.stats().snowFlakeCount, 1400);
    assert.equal(anchorAttr.count, 1400);

    // Confirm >= 65% of anchors sit in the closer exterior shell or overhead roof band for readability.
    let nearShellAnchors = 0;
    for (let i = 0; i < anchorAttr.count; i++) {
        const ax = anchorAttr.getX(i), az = anchorAttr.getZ(i);
        const overhead = metaAttr.getX(i) > 0.5;
        const nearWall = Math.abs(ax) <= env.halfWidth + 11.2
            && az >= env.zMin - 11.2 && az <= env.zMax + 11.2;
        if (overhead || nearWall) nearShellAnchors++;
    }
    assert.ok(nearShellAnchors / anchorAttr.count >= 0.65,
        `expected >= 65% snow anchors near glass/roof, got ${((nearShellAnchors / anchorAttr.count) * 100).toFixed(1)}%`);

    let visibleChecked = 0;
    for (const time of [0, 1.3, 6.7, 19.4, 42.1]) {
        for (const [windX, windZ] of [[0.30, 0.15], [-0.28, -0.18], [0.0, 0.0]]) {
            for (let i = 0; i < anchorAttr.count; i++) {
                const res = evaluateSnowFlakeWorldPos(
                    { x: anchorAttr.getX(i), y: anchorAttr.getY(i), z: anchorAttr.getZ(i) },
                    {
                        phase: paramAttr.getX(i),
                        speed: paramAttr.getY(i),
                        size: paramAttr.getZ(i),
                        rank: paramAttr.getW(i),
                        overhead: metaAttr.getX(i),
                        flutterAmp: metaAttr.getY(i),
                        flutterFreq: metaAttr.getZ(i),
                    },
                    { time, snowIntensity: 1.0, windX, windZ },
                    env
                );
                if (!res.visible) continue;
                visibleChecked++;
                const p = res.pos;
                const r = res.radius;
                // Check center and lowest/inward billboard extents stay strictly outside interior
                for (const pt of [
                    p,
                    { x: p.x, y: p.y - r, z: p.z },
                    { x: p.x - Math.sign(p.x) * r, y: p.y, z: p.z },
                ]) {
                    assert.equal(
                        isInsideGreenhouseInterior(pt.x, pt.y, pt.z, roofShape, 0),
                        false,
                        `snowflake ${i} at t=${time} clipped interior at (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}, ${pt.z.toFixed(2)})`
                    );
                }
            }
        }
    }
    assert.ok(visibleChecked > 3500, `expected thousands of visible snow checks, got ${visibleChecked}`);
    weather.dispose();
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
        assert.ok(mockShader.fragmentShader.includes('uCondensation'));
        assert.ok(mockShader.fragmentShader.includes('uSunClarity'));
        assert.ok(mockShader.fragmentShader.includes('ghOvercast'));
        assert.ok(mockShader.fragmentShader.includes('reflectedLight.indirectSpecular'));
        assert.ok(mat.envMapIntensity <= 0.60, `${label}: envMapIntensity should stay physically restrained, got ${mat.envMapIntensity}`);
        assert.ok(
            mockShader.uniforms.uTime &&
            mockShader.uniforms.uRainIntensity &&
            mockShader.uniforms.uWetness &&
            mockShader.uniforms.uCondensation &&
            mockShader.uniforms.uSunClarity &&
            mockShader.uniforms.uCloudCover
        );
        assert.equal(mockShader.uniforms.uIsRoof?.value, isRoof ? 1 : 0);
        if (shared) {
            assert.equal(mockShader.uniforms.uTime, weather.uniforms.uTime);
            assert.equal(mockShader.uniforms.uRainIntensity, weather.uniforms.uRainIntensity);
            assert.equal(mockShader.uniforms.uWetness, weather.uniforms.uWetness);
            assert.equal(mockShader.uniforms.uCondensation, weather.uniforms.uCondensation);
            assert.equal(mockShader.uniforms.uSunClarity, weather.uniforms.uSunClarity);
            assert.equal(mockShader.uniforms.uCloudCover, weather.uniforms.uCloudCover);
            assert.equal(mockShader.uniforms.uWindDir, weather.uniforms.uWindDir);
        }
        mat.dispose();
    }

    weather.dispose();
});

test('uSunClarity and uCloudCover synchronize cleanly across clear, partly, overcast, fog, rain, storm, and snow presets', () => {
    const scene = new THREE.Scene();
    const weather = createGreenhouseWeather(scene);

    weather.setWeatherState(getWeatherPreset('clear'), { immediate: true });
    assert.equal(weather.uniforms.uSunClarity.value, 1.0);
    assert.ok(weather.uniforms.uCloudCover.value < 0.15);

    weather.setWeatherState(getWeatherPreset('partly'), { immediate: true });
    assert.ok(weather.uniforms.uSunClarity.value >= 0.55 && weather.uniforms.uSunClarity.value <= 0.70,
        `expected partly clarity near 0.62, got ${weather.uniforms.uSunClarity.value}`);

    weather.setWeatherState(getWeatherPreset('overcast'), { immediate: true });
    assert.ok(weather.uniforms.uSunClarity.value >= 0.05 && weather.uniforms.uSunClarity.value <= 0.16,
        `expected overcast clarity near 0.12, got ${weather.uniforms.uSunClarity.value}`);
    assert.ok(weather.uniforms.uCloudCover.value >= 0.9);

    for (const kind of ['fog', 'drizzle', 'rain', 'storm', 'snow']) {
        const preset = getWeatherPreset(kind);
        weather.setWeatherState(preset, { immediate: true });
        assert.ok(
            weather.uniforms.uSunClarity.value >= 0 && weather.uniforms.uSunClarity.value <= 0.08,
            `${kind}: expected clarity in [0, 0.08], got ${weather.uniforms.uSunClarity.value}`
        );
        assert.equal(weather.uniforms.uSunClarity.value, computeSunClarity(preset));
    }

    // Smooth lerp from fog -> clear advances uSunClarity monotonically without snapping.
    weather.setWeatherState(getWeatherPreset('fog'), { immediate: true });
    weather.setWeatherState(getWeatherPreset('clear'), { immediate: false });
    weather.update({ dt: 0.25, dayness: 1 });
    const midClarity = weather.uniforms.uSunClarity.value;
    assert.ok(midClarity > 0.02 && midClarity < 0.9, `expected smooth clarity ramp, got ${midClarity}`);
    for (let i = 0; i < 24; i++) weather.update({ dt: 0.25, dayness: 1 });
    assert.equal(weather.uniforms.uSunClarity.value, 1.0);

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
        assert.ok(audio._rainBed, 'rain ambience bed should initialize on init()');
        assert.ok(audio._windBed, 'winter wind whisper bed should initialize on init()');
        assert.equal(audio.state().rainIntensity, 0, 'starts silent/dry until local weather or preset enables rain');
        assert.equal(audio._rainBed.rainGain.gain.value, 0);
        assert.equal(audio._windBed.windGain.gain.value, 0);

        // setRainIntensity clamps [0, 1] and fades cleanly to 0 silence
        assert.equal(audio.setRainIntensity(1.5), 1);
        assert.ok(audio._rainBed.rainGain.gain.value > 0.5);
        assert.equal(audio.setRainIntensity(0), 0);
        assert.equal(audio._rainBed.rainGain.gain.value, 0, 'rain fades cleanly to exact 0 silence');
        assert.equal(audio.setRainIntensity(0.75), 0.75);

        // setWeatherAudio drives winter wind whisper for snow & silences on clear dry days
        audio.setWeatherAudio({ rainIntensity: 0, snowIntensity: 0.8, windSpeed: 18 });
        assert.equal(audio.state().rainIntensity, 0);
        assert.equal(audio.state().snowIntensity, 0.8);
        assert.equal(audio._rainBed.rainGain.gain.value, 0);
        assert.ok(audio._windBed.windGain.gain.value > 0.04, 'snow activates subtle winter wind whisper');

        audio.setWeatherAudio({ rainIntensity: 0, snowIntensity: 0, windSpeed: 6 });
        assert.equal(audio._windBed.windGain.gain.value, 0, 'dry calm day silences winter wind');

        // update(dayness, rainIntensity) updates rain & triggers glass tap when due
        audio.ctx.currentTime = 3.0;
        const oscBeforeTap = events.oscillators.length;
        audio.update(0.8, 0.85);
        assert.equal(audio.rainIntensity, 0.85);
        assert.ok(events.oscillators.length > oscBeforeTap, 'rain glass tap should schedule on update');

        // playThunder synthesizes distant low-passed rolling thunder with cooldown
        const srcBeforeThunder = events.sources.length;
        assert.equal(audio.playThunder(0.8), true);
        assert.ok(events.sources.length >= srcBeforeThunder + 2);
        assert.equal(audio.playThunder(0.8), false, 'thunder cooldown suppresses stacked rumbles');
        audio.ctx.currentTime += 4.0;
        assert.equal(audio.playThunder(0.6), true);

        // playWatering synthesizes noise stream + droplet oscillators
        const srcBeforeWater = events.sources.length;
        const oscBeforeWater = events.oscillators.length;
        assert.equal(audio.playWatering(1.0), true);
        assert.ok(events.sources.length > srcBeforeWater);
        assert.ok(events.oscillators.length >= oscBeforeWater + 7);

        // playPropImpact supports metal, ceramic, and wood with stereo pan clamping & rate limiting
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

        // After cooldown, wood crate impact succeeds with low-mid resonant oscillators + scuff noise
        audio.ctx.currentTime += 0.09;
        const oscBeforeWood = events.oscillators.length;
        const srcBeforeWood = events.sources.length;
        assert.equal(audio.playPropImpact('wood', 1.1, -0.45), true);
        assert.equal(events.panners[events.panners.length - 1].pan.value, -0.45);
        assert.ok(events.oscillators.length >= oscBeforeWood + 3, 'wood impact synthesizes hollow timber partials');
        assert.ok(events.sources.length > srcBeforeWood, 'wood impact includes scuff noise transient');
        assert.equal(audio.playPropImpact('wood', 1.0, 0.2), false, 'wood impact obeys rate-limiting');

        // Muting silences all procedural one-shots
        audio.setEnabled(false);
        audio.ctx.currentTime += 5.0;
        assert.equal(audio.playWatering(1.0), false);
        assert.equal(audio.playPropImpact('metal', 1.5, 0), false);
        assert.equal(audio.playPropImpact('wood', 1.5, 0), false);
        assert.equal(audio.playThunder(0.8), false);
    } finally {
        if (prevAC === undefined) delete globalThis.AudioContext;
        else globalThis.AudioContext = prevAC;
        if (prevFetch === undefined) delete globalThis.fetch;
        else globalThis.fetch = prevFetch;
    }
});
