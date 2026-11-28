import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { PlantBatches } from '../plant-batches.js';
import {
    CULTIVARS,
    cultivarForSlot,
    createPlantShaderController,
    createPotSaucerGeometry,
    createPatinaPotBodyGeometry,
    createPatinaPotRimGeometry,
    createPatinaSoilGeometry,
    getRealisticPotTints,
    computeSoilMoistureColor,
    createSeedlingCotyledonGeometry,
    createFlowerBudGeometry,
    createCultivarLeafGeometry,
    buildGrowingPlantDetails,
    applyPlantGrowthAndHealthVisuals,
    disposePlantDetailResources,
} from '../realism-plant-details.js';

function assertClosedComponent(geometry, part) {
    const p = geometry.attributes.position;
    const nAttr = geometry.attributes.normal;
    const indices = geometry.index.array;
    const canonical = new Map();
    const vertexIds = new Map();
    const edges = new Map();
    const center = new THREE.Vector3();

    for (let i = part.vertexStart; i < part.vertexStart + part.vertexCount; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(p, i);
        center.add(point);
        const key = `${Math.round(point.x * 1e6)}:${Math.round(point.y * 1e6)}:${Math.round(point.z * 1e6)}`;
        if (!canonical.has(key)) canonical.set(key, canonical.size);
        vertexIds.set(i, canonical.get(key));
    }
    center.divideScalar(part.vertexCount);

    let volume = 0;
    for (let i = part.indexStart; i < part.indexStart + part.indexCount; i += 3) {
        const ids = [indices[i], indices[i + 1], indices[i + 2]];
        const [a, b, c] = ids.map(id => new THREE.Vector3().fromBufferAttribute(p, id).sub(center));
        const faceNormal = b.clone().sub(a).cross(c.clone().sub(a));
        const area = faceNormal.length();
        assert(area > 1e-16, `${part.name}: degenerate triangle`);

        const shadingNormal = ids.reduce((sum, id) => sum.add(
            new THREE.Vector3().fromBufferAttribute(nAttr, id)), new THREE.Vector3());
        assert(faceNormal.dot(shadingNormal) > 0, `${part.name}: shading normals oppose physical surface`);

        volume += a.dot(b.clone().cross(c)) / 6;

        const pts = ids.map(id => vertexIds.get(id));
        for (let j = 0; j < 3; j++) {
            const u = pts[j];
            const v = pts[(j + 1) % 3];
            assert.notEqual(u, v, `${part.name}: zero-length edge`);
            const key = u < v ? `${u}:${v}` : `${v}:${u}`;
            const pair = edges.get(key) || [0, 0];
            pair[0]++;
            pair[1] += u < v ? 1 : -1;
            edges.set(key, pair);
        }
    }

    assert(volume > 0, `${part.name}: inverted or zero-volume component (${volume})`);
    for (const [edgeKey, [count, balance]] of edges.entries()) {
        assert.equal(count, 2, `${part.name}: non-manifold edge ${edgeKey} shared by ${count} faces`);
        assert.equal(balance, 0, `${part.name}: inconsistent winding on edge ${edgeKey} (balance=${balance})`);
    }
}

function assertValidClosedGeometry(geometry) {
    for (const [name, attr] of Object.entries(geometry.attributes)) {
        assert(attr.array.every(Number.isFinite), `${geometry.name}: non-finite ${name}`);
    }
    assert(geometry.attributes.uv.array.every(v => v >= 0 && v <= 1), `${geometry.name}: UV out of [0,1]`);
    assert(geometry.attributes.color.array.every(v => v >= 0 && v <= 1), `${geometry.name}: color out of [0,1]`);
    const n = new THREE.Vector3();
    for (let i = 0; i < geometry.attributes.normal.count; i++) {
        n.fromBufferAttribute(geometry.attributes.normal, i);
        assert(Math.abs(n.length() - 1) < 1e-4, `${geometry.name}: non-unit normal`);
    }
    assert(Array.isArray(geometry.userData.parts) && geometry.userData.parts.length > 0);
    for (const part of geometry.userData.parts) assertClosedComponent(geometry, part);
}

test('all pot, saucer, soil, cotyledon, bud, and cultivar leaf geometries are closed outward-wound solids', () => {
    const geometries = [
        createPotSaucerGeometry(),
        createPatinaPotBodyGeometry(),
        createPatinaPotRimGeometry(),
        createPatinaSoilGeometry(),
        createSeedlingCotyledonGeometry(1),
        createFlowerBudGeometry(1),
        ...CULTIVARS.map((c, i) => createCultivarLeafGeometry(c, 0.16, 0.24, 11 + i * 7)),
    ];

    try {
        for (const g of geometries) {
            assertValidClosedGeometry(g);
        }

        // Verify pot saucer rests on bench y=0 and pot body keeps drop-in height [-0.10, +0.10]
        const saucer = geometries[0];
        const potBody = geometries[1];
        assert(Math.abs(saucer.boundingBox.min.y) < 1e-4, 'saucer base must rest at y=0');
        assert(Math.abs(potBody.boundingBox.min.y + 0.10) < 1e-3, 'pot body bottom should sit at y=-0.10');
        assert(Math.abs(potBody.boundingBox.max.y - 0.10) < 1e-3, 'pot body top should sit at y=+0.10');

        // Verify patina efflorescence near pot rim is brighter than damp moss base
        const pPos = potBody.attributes.position;
        const pCol = potBody.attributes.color;
        let rimLum = 0, rimN = 0, baseLum = 0, baseN = 0;
        for (let i = 0; i < pPos.count; i++) {
            const y = pPos.getY(i);
            const lum = (pCol.getX(i) + pCol.getY(i) + pCol.getZ(i)) / 3;
            if (y > 0.09) { rimLum += lum; rimN++; }
            else if (y < -0.09) { baseLum += lum; baseN++; }
        }
        assert(rimLum / rimN > baseLum / baseN, 'patina pot rim efflorescence should be brighter than damp base');

        // Verify soil mound includes micro-clod sub-components
        const soil = geometries[3];
        assert(soil.userData.parts.length >= 5, 'patina soil should include mound + micro-clods');
    } finally {
        geometries.forEach(g => g.dispose());
    }
});

test('four deterministic cultivars have distinct shapes, 96-144 tris per leaf, and variegated vein color', () => {
    assert.deepEqual([...CULTIVARS], ['broadleaf', 'lance', 'variegated', 'bushy']);

    // Deterministic slot cultivar mapping covers all 4 cultivars across 120 bench slots
    const seen = new Set();
    for (let slot = 0; slot < 120; slot++) {
        const a = cultivarForSlot(slot);
        const b = cultivarForSlot(slot);
        assert.equal(a, b);
        seen.add(a);
    }
    assert.equal(seen.size, 4);

    const leaves = CULTIVARS.map(c => createCultivarLeafGeometry(c, 0.16, 0.24, 19));
    try {
        for (const leaf of leaves) {
            const tris = leaf.index.count / 3;
            assert(tris >= 96 && tris <= 144, `${leaf.name}: expected 96-144 tris, got ${tris}`);
            // Centered XY convention: base near -length/2, tip near +length/2
            const len = leaf.userData.botanical.length;
            assert(Math.abs(leaf.boundingBox.min.y + len / 2) < 1e-3);
            assert(Math.abs(leaf.boundingBox.max.y - len / 2) < 1e-3);
        }

        const [broad, lance, variegated, bushy] = leaves;
        const widthOf = g => g.boundingBox.max.x - g.boundingBox.min.x;
        const lengthOf = g => g.boundingBox.max.y - g.boundingBox.min.y;
        assert(widthOf(lance) < widthOf(broad) * 0.72, 'lance leaf must be noticeably narrower than broadleaf');
        assert(lengthOf(lance) > lengthOf(bushy) * 1.25, 'lance leaf must be longer than compact bushy leaf');

        // Variegated cultivar must exhibit meaningful vertex-color contrast between cream midrib/veins and lamina
        const col = variegated.attributes.color;
        let minR = 1, maxR = 0;
        for (let i = 0; i < col.count; i++) {
            const r = col.getX(i);
            if (r < minR) minR = r;
            if (r > maxR) maxR = r;
        }
        assert(maxR - minR > 0.15, `variegated leaf expected visible cream/emerald vertex color range, got ${(maxR - minR).toFixed(3)}`);
    } finally {
        leaves.forEach(g => g.dispose());
    }
});

test('realistic pot tints and soil moisture color interpolation across health and waterBoost', () => {
    const tints = getRealisticPotTints();
    assert.equal(tints.length, 5);
    const hexes = new Set(tints.map(c => c.getHex()));
    assert.equal(hexes.size, 5, 'expected 5 distinct kiln terracotta tints');

    const wet = computeSoilMoistureColor(100, 1);
    const healthy = computeSoilMoistureColor(100, 0);
    const mid = computeSoilMoistureColor(50, 0);
    const dry = computeSoilMoistureColor(0, 0);
    const wateredWilting = computeSoilMoistureColor(25, 1);

    const lum = c => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    assert.equal(wet.getHex(), 0x342619, 'freshly watered healthy soil should reach dark damp humus');
    assert.equal(dry.getHex(), 0x8c765c, 'neglected dry soil should reach pale dry peat');
    assert(lum(wet) < lum(healthy), 'freshly watered soil must be darker than unboosted healthy soil');
    assert(lum(healthy) < lum(mid), 'healthy soil must be darker than drying soil');
    assert(lum(mid) < lum(dry), 'drying soil must be darker than dry peat');
    assert(lum(wateredWilting) < lum(mid), 'recent waterBoost must visibly darken dry soil');

    // Out-parameter reuse (zero allocation)
    const scratch = new THREE.Color();
    const returned = computeSoilMoistureColor(60, 0.25, scratch);
    assert.equal(returned, scratch);
});

test('plant shader controller preserves stock source materials, sets stable cache keys, and honors reduced motion', () => {
    const controller = createPlantShaderController({ prefersReducedMotion: false });
    const leafSource = new THREE.MeshStandardMaterial({ name: 'Opaque photographed botanical cuticle', color: 0x819456, vertexColors: true });
    const stemSource = new THREE.MeshPhysicalMaterial({ name: 'Growing plant stem', color: 0x55833f, sheen: 0.3 });
    const soilSource = new THREE.MeshStandardMaterial({ name: 'Scanned brown_mud_02', color: 0x59442e });
    soilSource.userData.scannedMaterial = { asset: 'brown_mud_02' };
    const potSource = new THREE.MeshStandardMaterial({ name: 'Scanned planter_pot_clay', color: 0xffffff });
    potSource.userData.scannedMaterial = { asset: 'planter_pot_clay' };

    const leafBatch = leafSource.clone();
    const leafBatch2 = leafSource.clone();
    const stemBatch = stemSource.clone();
    const soilBatch = soilSource.clone();
    const potBatch = potSource.clone();

    controller.patchBatchMaterial(leafBatch, leafSource);
    controller.patchBatchMaterial(leafBatch2, leafSource);
    controller.patchBatchMaterial(stemBatch, stemSource);
    controller.patchBatchMaterial(soilBatch, soilSource);
    controller.patchBatchMaterial(potBatch, potSource);

    // Source materials MUST stay 100% stock for PlantBatches materialKey() validation
    for (const src of [leafSource, stemSource, soilSource, potSource]) {
        assert.equal(src.onBeforeCompile, THREE.Material.prototype.onBeforeCompile);
        assert.equal(src.customProgramCacheKey, THREE.Material.prototype.customProgramCacheKey);
    }

    // Patched batch materials get unique, stable customProgramCacheKey per role
    assert.equal(leafBatch.customProgramCacheKey(), leafBatch2.customProgramCacheKey());
    assert.notEqual(leafBatch.customProgramCacheKey(), stemBatch.customProgramCacheKey());
    assert.notEqual(leafBatch.customProgramCacheKey(), soilBatch.customProgramCacheKey());
    assert.equal(potBatch.onBeforeCompile, THREE.Material.prototype.onBeforeCompile, 'pots stay solid without sway');

    // Simulate Three.js shader compilation on real ShaderLib.standard sources
    const compile = (mat) => {
        const shader = {
            uniforms: {},
            vertexShader: THREE.ShaderLib.standard.vertexShader,
            fragmentShader: THREE.ShaderLib.standard.fragmentShader,
        };
        mat.onBeforeCompile(shader);
        return shader;
    };

    const leafShader = compile(leafBatch);
    assert(leafShader.vertexShader.includes('uSwayStrength'));
    assert(leafShader.vertexShader.includes('smoothstep( uAnchorY, uTopY, swayWorld.y )'));
    assert(leafShader.fragmentShader.includes('chloroTint'));
    assert(leafShader.fragmentShader.includes('uWetness'));
    assert.equal(leafShader.uniforms.uTime, controller.uniforms.uTime);

    const stemShader = compile(stemBatch);
    assert(stemShader.vertexShader.includes('uSwayStrength'));
    assert(!stemShader.fragmentShader.includes('chloroTint'));

    const soilShader = compile(soilBatch);
    assert(soilShader.fragmentShader.includes('soilLum'));
    assert(soilShader.fragmentShader.includes('mix( 0.38, 0.96, soilDry )'));

    // Reduced motion zeroes sway immediately and stays zero across update()
    const reduced = createPlantShaderController({ prefersReducedMotion: true });
    assert.equal(reduced.uniforms.uSwayStrength.value, 0);
    assert.equal(reduced.uniforms.uDraftAmp.value, 0);
    reduced.update({ time: 12.5, rainIntensity: 1.0, dayness: 1.0 });
    assert.equal(reduced.uniforms.uSwayStrength.value, 0);
    assert.equal(reduced.uniforms.uDraftAmp.value, 0);

    // Normal controller updates uniforms smoothly
    controller.update({ time: 4.5, dayness: 0.7, lampLevel: 0.4, rainIntensity: 0.8, sunDir: new THREE.Vector3(1, 2, -1) });
    assert.equal(controller.uniforms.uTime.value, 4.5);
    assert(controller.uniforms.uSwayStrength.value > 0.8);
    assert(controller.uniforms.uWetness.value > 0.5);
    assert(Math.abs(controller.uniforms.uSunDir.value.length() - 1) < 1e-5);

    for (const m of [leafSource, stemSource, soilSource, potSource, leafBatch, leafBatch2, stemBatch, soilBatch, potBatch]) {
        m.dispose();
    }
});

test('growth-stage botanical visuals progress from seedling cotyledons -> cultivar foliage -> apical flower bud and batch cleanly in PlantBatches', t => {
    const scene = new THREE.Scene();
    const batches = new PlantBatches(scene);
    t.after(() => {
        batches.dispose();
        disposePlantDetailResources();
    });

    const DAY = 86400000;
    const now = 10 * DAY;

    const soilMat = new THREE.MeshStandardMaterial({ name: 'Per-plant soil', color: 0x59442e });
    const built = buildGrowingPlantDetails({ positionIndex: 7, soilY: 0.2 });
    const soilMesh = new THREE.Mesh(createPatinaSoilGeometry(), soilMat);
    soilMesh.position.y = 0.18;
    built.plantGroup.add(soilMesh);
    built.plantGroup.userData.positionIndex = 7;
    scene.add(built.plantGroup);

    // 1. Early seedling (age = 0.10 d < 0.35 d): cotyledons visible, bud hidden
    const todo = { id: 1, mesh: built.plantGroup, health: 100, createdAt: now - 0.10 * DAY, lastUpdated: now };
    const s1 = applyPlantGrowthAndHealthVisuals(todo, { now, soilMesh });
    assert.equal(s1.stage, 'seedling');
    assert.equal(built.cotyledons.visible, true);
    assert.equal(built.flowerBud.visible, false);

    // 2. Mid growth (age = 0.60 d): multi-tier foliage active, bud still hidden
    todo.createdAt = now - 0.60 * DAY;
    const s2 = applyPlantGrowthAndHealthVisuals(todo, { now, soilMesh });
    assert.equal(s2.stage, 'growing');
    assert.equal(built.flowerBud.visible, false);
    const visibleBranches = built.stem.children.filter(c => c.userData?.wilt && c.visible);
    assert(visibleBranches.length >= 6, 'mid-growth plant should display multi-tier cultivar foliage');
    // Young upper shoots should be slightly brighter green than lower mature foliage
    assert(built.shootLeafMaterial.color.g > built.leafMaterial.color.g, 'young upper shoots should tint lighter green');

    // 3. Mature pre-bloom (age = 1.25 d > 0.85 d, health = 95 > 50): apical flower bud visible & swelling
    todo.createdAt = now - 1.25 * DAY;
    todo.health = 95;
    const s3 = applyPlantGrowthAndHealthVisuals(todo, { now, soilMesh });
    assert.equal(s3.stage, 'budding');
    assert.equal(built.flowerBud.visible, true);
    assert.equal(built.cotyledons.visible, false);
    const budScaleEarly = built.flowerBud.scale.x;

    todo.createdAt = now - 1.55 * DAY;
    applyPlantGrowthAndHealthVisuals(todo, { now, soilMesh });
    assert(built.flowerBud.scale.x > budScaleEarly, 'apical bud should swell as task nears completion');

    // 4. Wilting plant (health = 20): bud hides, stem droops, fallen leaves show, soil dries lighter
    const wetSoilLum = soilMat.color.r + soilMat.color.g + soilMat.color.b;
    todo.health = 20;
    todo.lastUpdated = now - 2 * DAY;
    applyPlantGrowthAndHealthVisuals(todo, { now, soilMesh });
    assert.equal(built.flowerBud.visible, false);
    assert(built.stem.rotation.x > 0.9, 'wilting stem should droop substantially');
    assert.equal(built.plantGroup.getObjectByName('fallenLeaf1').visible, true);
    assert.equal(built.plantGroup.getObjectByName('fallenLeaf2').visible, true);
    const drySoilLum = soilMat.color.r + soilMat.color.g + soilMat.color.b;
    assert(drySoilLum > wetSoilLum, 'neglected dry soil should lighten compared to freshly watered soil');

    // 5. Batch 24 multi-cultivar plants in PlantBatches with zero errors and compact draw calls
    const roots = [];
    for (let i = 0; i < 24; i++) {
        const p = buildGrowingPlantDetails({ positionIndex: i, soilY: 0.2 });
        p.plantGroup.userData.positionIndex = i;
        p.plantGroup.position.set(i % 2 ? 3 : -3, 1.05, -Math.floor(i / 2) * 4);
        applyPlantGrowthAndHealthVisuals({ mesh: p.plantGroup, health: 90, createdAt: now - 1.3 * DAY, lastUpdated: now }, { now });
        scene.add(p.plantGroup);
        roots.push(p.plantGroup);
    }
    batches.rebuild(roots);
    const stats = batches.stats();
    assert.equal(stats.roots, 24);
    assert.equal(stats.chunks, 1);
    assert(stats.drawCalls <= 12, `24 plants across 4 cultivars should share compact batches, got ${stats.drawCalls} draw calls`);

    soilMesh.geometry.dispose();
    soilMat.dispose();
});
