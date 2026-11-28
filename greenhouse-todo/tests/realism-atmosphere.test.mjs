import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGreenhouseAtmosphere } from '../realism-atmosphere.js';

function assertBalancedDelimiters(source, label) {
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
    assert.ok(!source.includes('undefined'), `${label}: interpolated undefined in GLSL`);
    assert.ok(!source.includes('NaN'), `${label}: interpolated NaN in GLSL`);
    assert.ok(!/\bround\s*\(/.test(source), `${label}: avoid GLSL 300-only round() for WebGL compatibility`);
}

function assertShaderMaterialValid(obj) {
    const mat = obj.material;
    assert.ok(mat.isShaderMaterial, `${obj.name} should use ShaderMaterial`);
    assertBalancedDelimiters(mat.vertexShader, `${obj.name} vertexShader`);
    assertBalancedDelimiters(mat.fragmentShader, `${obj.name} fragmentShader`);
    assert.equal(mat.depthWrite, false, `${obj.name} must not write depth`);

    // Every declared uniform in GLSL must exist in material.uniforms
    const uniformMatches = [...(mat.vertexShader + '\n' + mat.fragmentShader)
        .matchAll(/\buniform\s+(?:float|int|vec2|vec3|vec4|mat3|mat4|sampler2D)\s+(\w+)\s*;/g)];
    for (const [, name] of uniformMatches) {
        assert.ok(name in mat.uniforms, `${obj.name}: missing uniform '${name}' in material.uniforms`);
    }

    // Every custom vertex attribute declared in GLSL must exist on geometry
    const attrMatches = [...mat.vertexShader
        .matchAll(/\battribute\s+(?:float|vec2|vec3|vec4)\s+(\w+)\s*;/g)];
    for (const [, name] of attrMatches) {
        assert.ok(obj.geometry.getAttribute(name), `${obj.name}: missing attribute '${name}' on geometry`);
    }

    // Every fragment varying must be declared in the vertex shader
    const vertVaryings = new Set([...mat.vertexShader.matchAll(/\bvarying\s+\w+\s+(\w+)\s*;/g)].map(m => m[1]));
    const fragVaryings = [...mat.fragmentShader.matchAll(/\bvarying\s+\w+\s+(\w+)\s*;/g)].map(m => m[1]);
    for (const v of fragVaryings) {
        assert.ok(vertVaryings.has(v), `${obj.name}: fragment varying '${v}' not declared in vertex shader`);
    }
}

test('createGreenhouseAtmosphere stays within draw budget and compiles structurally clean shaders', () => {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x667568, 0.02);

    const roofShape = { wallTopY: 6, ridgeY: 11, halfWidth: 8, zMin: -45, zMax: 5 };
    const lampSlots = Array.from({ length: 20 }, (_, i) => ({
        pos: new THREE.Vector3(i % 2 ? 3 : -3, 2.53, -Math.floor(i / 2) * 4),
        flicker: i === 7,
    }));

    const atm = createGreenhouseAtmosphere(scene, {
        roofShape,
        lampSlots,
        flickerLampIndex: 7,
        prefersReducedMotion: false,
    });

    assert.equal(scene.children.includes(atm.group), true);
    const s = atm.stats();
    assert.ok(s.drawCalls <= 5, `expected <= 5 draw calls, got ${s.drawCalls}`);
    assert.equal(atm.group.children.length, s.drawCalls);
    assert.ok(s.sunbeamCount >= 18 && s.sunbeamCount <= 20);
    assert.equal(s.moteCount, 360);
    assert.equal(s.mistCurtains, 16);
    assert.equal(s.lampGlowCount, 20);

    for (const child of atm.group.children) {
        assertShaderMaterialValid(child);
    }

    atm.dispose();
    assert.equal(scene.children.length, 0);
});

test('sunbeams obey restrained opacity ceiling, track sun direction, and fade cleanly at night/low sun', () => {
    const scene = new THREE.Scene();
    const atm = createGreenhouseAtmosphere(scene);
    const sunbeams = atm.group.children.find(c => c.name.includes('sunbeams'));
    assert.ok(sunbeams);

    // High midday sun
    atm.setSunDirection(new THREE.Vector3(0.25, 0.90, 0.35).normalize());
    atm.update({ time: 10, dayness: 1, nightness: 0, twilight: 0, lampLevel: 0 });
    assert.equal(sunbeams.visible, true);
    assert.ok(sunbeams.material.uniforms.uIntensity.value > 0.04);
    assert.ok(sunbeams.material.uniforms.uIntensity.value <= 0.14,
        `sunbeam opacity ${sunbeams.material.uniforms.uIntensity.value} must be <= 0.14`);
    assert.ok(atm.stats().activeSunbeams > 0);

    // Redundant same-direction call should not force unnecessary attribute uploads
    const verBefore = sunbeams.geometry.getAttribute('aEntry').version;
    atm.setSunDirection(new THREE.Vector3(0.25, 0.90, 0.35).normalize());
    assert.equal(sunbeams.geometry.getAttribute('aEntry').version, verBefore);

    // Sun near/below horizon at night hides sunbeams completely
    atm.setSunDirection(new THREE.Vector3(0.95, -0.2, 0.2).normalize());
    atm.update({ time: 11, dayness: 0, nightness: 1, twilight: 0, lampLevel: 1 });
    assert.equal(sunbeams.visible, false);
    assert.equal(sunbeams.material.uniforms.uIntensity.value, 0);

    atm.dispose();
});

test('dust motes stay inside interior bounds and exterior mist stays outside the greenhouse footprint', () => {
    const scene = new THREE.Scene();
    const roofShape = { wallTopY: 6, ridgeY: 11, halfWidth: 8, zMin: -45, zMax: 5 };
    const atm = createGreenhouseAtmosphere(scene, { roofShape });

    const motes = atm.group.children.find(c => c.isPoints);
    const mPos = motes.geometry.getAttribute('position');
    assert.equal(mPos.count, 360);
    for (let i = 0; i < mPos.count; i++) {
        const x = mPos.getX(i), y = mPos.getY(i), z = mPos.getZ(i);
        assert.ok(Math.abs(x) < roofShape.halfWidth, `mote ${i} outside X walls: ${x}`);
        assert.ok(z > roofShape.zMin && z < roofShape.zMax, `mote ${i} outside Z walls: ${z}`);
        const maxRoofY = roofShape.ridgeY - Math.abs(x) * ((roofShape.ridgeY - roofShape.wallTopY) / roofShape.halfWidth);
        assert.ok(y > 0 && y < maxRoofY, `mote ${i} outside vertical bounds: ${y} vs ${maxRoofY}`);
    }

    const mist = atm.group.children.find(c => c.name.includes('mist'));
    const mistPos = mist.geometry.getAttribute('position');
    for (let i = 0; i < mistPos.count; i++) {
        const x = mistPos.getX(i), y = mistPos.getY(i), z = mistPos.getZ(i);
        assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
        const insideFootprint = Math.abs(x) < 8.5 && z > -45.5 && z < 5.5;
        assert.equal(insideFootprint, false, `mist vertex ${i} (${x.toFixed(2)}, ${z.toFixed(2)}) clips greenhouse footprint`);
    }

    // Mist harmonizes with scene fog color
    const fogColor = new THREE.Color(0x3a4a42);
    atm.update({ time: 5, dayness: 0.6, fogColor });
    assert.ok(mist.material.uniforms.uColor.value.g >= mist.material.uniforms.uColor.value.r);

    atm.dispose();
});

test('lantern glow halos and veils hide in daylight, follow flickerLampIndex at night, and respect reduced motion', () => {
    const scene = new THREE.Scene();
    const atm = createGreenhouseAtmosphere(scene, { flickerLampIndex: 7, prefersReducedMotion: true });

    const halo = atm.group.children.find(c => c.name.includes('halos'));
    const veil = atm.group.children.find(c => c.name.includes('veils'));
    const mist = atm.group.children.find(c => c.name.includes('mist'));
    const motes = atm.group.children.find(c => c.isPoints);

    // Reduced motion freezes drift cleanly
    assert.equal(mist.material.uniforms.uMotion.value, 0);
    assert.equal(motes.material.uniforms.uMotion.value, 0);

    // Flicker attribute marks only index 7
    const haloFlicker = halo.geometry.getAttribute('aFlicker');
    const veilFlicker = veil.geometry.getAttribute('aFlicker');
    for (let i = 0; i < 20; i++) {
        assert.equal(haloFlicker.getX(i), i === 7 ? 1 : 0);
        assert.equal(veilFlicker.getX(i), i === 7 ? 1 : 0);
    }

    // Daylight: lamps off -> glow layers hidden
    atm.update({ time: 1, dayness: 1, nightness: 0, lampState: { level: 0, flicker: 1 } });
    assert.equal(halo.visible, false);
    assert.equal(veil.visible, false);

    // Night: lamps warm -> glow layers visible with restrained veil alpha and synced flicker
    atm.update({ time: 2, dayness: 0, nightness: 1, lampState: { level: 0.9, flicker: 0.42 } });
    assert.equal(halo.visible, true);
    assert.equal(veil.visible, true);
    assert.ok(veil.material.uniforms.uIntensity.value > 0);
    assert.ok(veil.material.uniforms.uIntensity.value <= 0.10);
    assert.ok(Math.abs(halo.material.uniforms.uFlicker.value - 0.42) < 1e-6);
    assert.ok(Math.abs(veil.material.uniforms.uFlicker.value - 0.42) < 1e-6);

    // Dispose frees every geometry and material
    let disposedCount = 0;
    for (const child of atm.group.children) {
        child.geometry.addEventListener('dispose', () => disposedCount++);
        child.material.addEventListener('dispose', () => disposedCount++);
    }
    atm.dispose();
    assert.equal(disposedCount, atm.stats().drawCalls * 2);
});

test('atmosphere responds smoothly to weather sunbeamScale, fogDensity, cloudCover, snowIntensity, and lightningFlash', () => {
    const scene = new THREE.Scene();
    const atm = createGreenhouseAtmosphere(scene);
    const sunbeams = atm.group.children.find(c => c.name.includes('sunbeams'));
    const mist = atm.group.children.find(c => c.name.includes('mist'));

    atm.setSunDirection(new THREE.Vector3(0.25, 0.88, 0.38).normalize());

    // Clear sunny day: bright crisp sunbeams (<= 0.14), delicate light exterior mist
    atm.update({ time: 1, dayness: 1, nightness: 0, twilight: 0, sunbeamScale: 1.25, cloudCover: 5, fogDensity: 0.14, rainIntensity: 0 });
    const clearBeam = sunbeams.material.uniforms.uIntensity.value;
    const clearMist = mist.material.uniforms.uDensity.value;
    assert.ok(clearBeam > 0.11 && clearBeam <= 0.14, `clear sunbeam should be strong and <= 0.14, got ${clearBeam}`);
    assert.ok(clearMist < 0.14, `clear mist should stay delicate, got ${clearMist}`);

    // Overcast: muted diffused beams, thicker exterior mist
    atm.update({ time: 2, dayness: 1, nightness: 0, twilight: 0, sunbeamScale: 0.38, cloudCover: 95, fogDensity: 0.45, rainIntensity: 0 });
    const overcastBeam = sunbeams.material.uniforms.uIntensity.value;
    const overcastMist = mist.material.uniforms.uDensity.value;
    assert.ok(overcastBeam < clearBeam * 0.5);
    assert.ok(overcastMist > clearMist * 1.4);

    // Foggy day: lush exterior mist without whiteout
    atm.update({ time: 3, dayness: 1, nightness: 0, twilight: 0, sunbeamScale: 0.42, cloudCover: 100, fogDensity: 1.0, rainIntensity: 0 });
    const fogMist = mist.material.uniforms.uDensity.value;
    assert.ok(fogMist > overcastMist && fogMist <= 0.40, `fog mist should be rich without whiteout, got ${fogMist}`);

    // Storm with lightning flash: very muted sunbeam + illuminated storm mist
    const baseMistCol = new THREE.Color(0x2a3538);
    atm.update({ time: 4, dayness: 0.6, nightness: 0.4, twilight: 0, sunbeamScale: 0.05, fogDensity: 0.88, rainIntensity: 1.0, fogColor: baseMistCol, lightningFlash: 0 });
    const stormMistBlueCalm = mist.material.uniforms.uColor.value.b;
    const stormBeam = sunbeams.material.uniforms.uIntensity.value;
    assert.ok(stormBeam < overcastBeam * 0.3);

    atm.update({ time: 4.1, dayness: 0.6, nightness: 0.4, twilight: 0, sunbeamScale: 0.05, fogDensity: 0.88, rainIntensity: 1.0, fogColor: baseMistCol, lightningFlash: 0.9 });
    assert.ok(mist.material.uniforms.uColor.value.b > stormMistBlueCalm, 'lightning flash briefly illuminates exterior mist');

    // Snow cools the exterior mist subtly and keeps draw count unchanged at 5
    atm.update({ time: 5, dayness: 0.8, nightness: 0.2, twilight: 0, sunbeamScale: 0.30, fogDensity: 0.68, snowIntensity: 0.85, fogColor: baseMistCol });
    assert.equal(atm.stats().drawCalls, 5, 'weather reactivity adds zero extra draw calls');

    atm.dispose();
});
