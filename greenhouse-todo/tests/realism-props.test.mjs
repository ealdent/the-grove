import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createInteractiveFloorProps } from '../realism-props.js';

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
        // Quantize slightly to weld seam duplicates cleanly without merging distinct vertices.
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
        assert(area > 1e-14, `${part.name}: degenerate triangle (area=${area})`);

        const shadingNormal = ids.reduce((sum, id) => sum.add(
            new THREE.Vector3().fromBufferAttribute(nAttr, id)), new THREE.Vector3());
        assert(faceNormal.dot(shadingNormal) > 0, `${part.name}: shading normals oppose physical surface`);

        volume += a.dot(b.clone().cross(c)) / 6;

        const pts = ids.map(id => vertexIds.get(id));
        for (let j = 0; j < 3; j++) {
            const u = pts[j];
            const v = pts[(j + 1) % 3];
            assert.notEqual(u, v, `${part.name}: collapsed edge`);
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

test('floor props inventory, triangle budgets, and closed 2-manifold geometries', t => {
    const scene = new THREE.Scene();
    const system = createInteractiveFloorProps(scene);
    t.after(() => system.dispose());

    const s = system.stats();
    assert.equal(s.wateringCans, 4);
    assert.equal(s.brokenPotSites, 5);
    assert.equal(s.brokenPots, 5);
    assert.equal(s.shards, 15);
    assert.equal(s.dynamicProps, 24);
    assert(s.dynamicProps <= 24);
    assert.equal(s.sleepingProps, 24);
    assert.equal(s.activeProps, 0);
    assert.equal(s.drawCalls, 25); // 24 dynamic props + 1 merged static soil spill mesh

    const cans = system.props.filter(p => p.subtype === 'watering-can');
    assert.equal(cans.filter(c => c.variant === 'galvanized').length, 2);
    assert.equal(cans.filter(c => c.variant === 'copper').length, 2);
    for (const can of cans) {
        const tris = can.mesh.geometry.index.count / 3;
        assert(tris >= 280 && tris <= 480, `watering can tris ${tris} out of ~300-450 target`);
    }

    // Check every unique geometry in the prop group for strict closed 2-manifold topology
    const checked = new Set();
    system.group.traverse(obj => {
        if (!obj.isMesh) return;
        const g = obj.geometry;
        if (checked.has(g)) return;
        checked.add(g);

        for (const [name, attr] of Object.entries(g.attributes)) {
            assert(attr.array.every(Number.isFinite), `${g.name}: non-finite ${name}`);
        }
        assert(g.attributes.uv.array.every(v => v >= 0 && v <= 1), `${g.name}: UV out of [0,1]`);
        assert(g.attributes.color.array.every(v => v >= 0 && v <= 1), `${g.name}: color out of [0,1]`);

        const normal = new THREE.Vector3();
        for (let i = 0; i < g.attributes.normal.count; i++) {
            normal.fromBufferAttribute(g.attributes.normal, i);
            assert(Math.abs(normal.length() - 1) < 1e-4, `${g.name}: non-unit normal`);
        }

        assert(Array.isArray(g.userData.parts) && g.userData.parts.length > 0, `${g.name}: missing parts metadata`);
        for (const part of g.userData.parts) assertClosedComponent(g, part);
    });
    assert(checked.size >= 7, 'expected watering cans, broken pots, shards, and merged soil spills');
});

test('props rest cleanly on floor y=0 inside greenhouse walls and clear of bench legs', t => {
    const scene = new THREE.Scene();
    const system = createInteractiveFloorProps(scene);
    t.after(() => system.dispose());

    scene.updateMatrixWorld(true);
    const bounds = system.stats().bounds;
    const box = new THREE.Box3();

    for (const prop of system.props) {
        box.setFromObject(prop.mesh);
        assert(Math.abs(box.min.y) < 0.005, `${prop.mesh.name} not resting on floor: min.y=${box.min.y}`);
        assert(prop.x >= bounds.minX + prop.radius - 1e-6 && prop.x <= bounds.maxX - prop.radius + 1e-6);
        assert(prop.z >= bounds.minZ + prop.radius - 1e-6 && prop.z <= bounds.maxZ - prop.radius + 1e-6);

        // Verify no prop starts intersecting any of the 80 bench legs (tx +/- 0.89, tz +/- 1.36)
        for (let i = 0; i < 10; i++) {
            const tz = -i * 4;
            for (const tx of [-3, 3]) {
                for (const sx of [-1, 1]) {
                    for (const sz of [-1, 1]) {
                        const lx = tx + sx * 0.89;
                        const lz = tz + sz * 1.36;
                        const cx = Math.max(lx - 0.055, Math.min(prop.x, lx + 0.055));
                        const cz = Math.max(lz - 0.055, Math.min(prop.z, lz + 0.055));
                        const dist = Math.hypot(prop.x - cx, prop.z - cz);
                        assert(dist >= prop.radius - 1e-3, `${prop.mesh.name} overlaps bench leg (${lx},${lz})`);
                    }
                }
            }
        }
    }
});

test('sleep-when-idle: untouched props do not move or update transforms', t => {
    const scene = new THREE.Scene();
    const system = createInteractiveFloorProps(scene);
    t.after(() => system.dispose());

    const snapshot = system.props.map(p => ({
        x: p.x, y: p.y, z: p.z,
        px: p.mesh.position.x, py: p.mesh.position.y, pz: p.mesh.position.z,
        qx: p.mesh.quaternion.x, qy: p.mesh.quaternion.y, qz: p.mesh.quaternion.z, qw: p.mesh.quaternion.w,
    }));

    const farPlayer = new THREE.Vector3(0, 1.6, 3.8);
    const vel = new THREE.Vector3(0, 0, -2.5);
    const right = new THREE.Vector3(1, 0, 0);

    for (let f = 0; f < 120; f++) {
        system.update(farPlayer, vel, 1 / 60, f * 16.6, right);
    }

    assert.equal(system.stats().sleepingProps, 24);
    assert.equal(system.stats().activeProps, 0);
    system.props.forEach((p, i) => {
        const s = snapshot[i];
        assert.equal(p.sleeping, true);
        assert.equal(p.x, s.x);
        assert.equal(p.y, s.y);
        assert.equal(p.z, s.z);
        assert.equal(p.mesh.position.x, s.px);
        assert.equal(p.mesh.position.z, s.pz);
        assert.equal(p.mesh.quaternion.w, s.qw);
    });
});

test('player walking into a watering can wakes it, tips it onto its side, rolls, and settles', t => {
    const scene = new THREE.Scene();
    const impacts = [];
    const settled = [];
    const system = createInteractiveFloorProps(scene, {
        onImpact: (kind, speed, pan) => impacts.push({ kind, speed, pan }),
        onSettled: (prop) => settled.push(prop.id),
    });
    t.after(() => system.dispose());

    const can = system.props.find(p => p.subtype === 'watering-can');
    assert.equal(can.sleeping, true);
    assert.equal(can.tipped, false);
    const startX = can.x;
    const startZ = can.z;

    // Player walks into the can from -X toward +X at realistic walk speed (2.4 m/s)
    const playerPos = new THREE.Vector3(can.x - 0.36, 1.6, can.z);
    const playerVel = new THREE.Vector3(2.4, 0, 0.2);
    const cameraRight = new THREE.Vector3(0, 0, 1);

    system.update(playerPos, playerVel, 1 / 60, 1000, cameraRight);
    assert.equal(can.sleeping, false);
    assert.equal(can.tipped, true, 'firm player kick should tip the watering can');
    assert(Math.hypot(can.vx, can.vz) > 0.7, 'momentum should be transferred to the can');
    assert(impacts.some(e => e.kind === 'metal'), 'metal impact should fire');

    // Move player away and simulate until settled
    playerPos.set(0, 1.6, 3.5);
    playerVel.set(0, 0, 0);
    let now = 1000;
    for (let step = 0; step < 360; step++) {
        now += 16.666;
        system.update(playerPos, playerVel, 1 / 60, now, cameraRight);
    }

    const travel = Math.hypot(can.x - startX, can.z - startZ);
    assert(travel > 0.35 && travel < 3.2, `realistic travel distance expected, got ${travel.toFixed(2)} m`);
    assert(Math.abs(can.tiltAngle - Math.PI / 2) < 0.02, 'watering can should finish lying on its side');
    assert(Math.abs(can.rollAngle) > 0.5, 'tipped watering can should roll around its cylinder axis');
    assert.equal(can.sleeping, true, 'prop must go back to sleep after rolling to a stop');
    assert(settled.includes(can.id), 'onSettled should fire when prop sleeps');

    // Tipped can actual mesh vertices must rest flush on floor y=0 (within 8 mm)
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().expandByObject(can.mesh, true);
    assert(Math.abs(box.min.y) < 0.008, `tipped can floor contact out of bounds: min.y=${box.min.y}`);
});

test('wall containment and bench-leg collisions keep props in-bounds and allow rolling under benches', t => {
    const scene = new THREE.Scene();
    const bounds = { minX: -7.75, maxX: 7.75, minZ: -44.75, maxZ: 4.75 };
    const system = createInteractiveFloorProps(scene, { bounds });
    t.after(() => system.dispose());

    // 1. Place a shard right beside the right wall and kick hard into the wall
    const shard = system.props.find(p => p.subtype === 'shard');
    shard.x = bounds.maxX - shard.radius - 0.08;
    shard.z = -10.0;
    system.kickNearest({ x: shard.x - 0.05, z: shard.z }, { x: 1, z: 0 }, 2.6);

    let now = 2000;
    for (let i = 0; i < 120; i++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
        assert(shard.x <= bounds.maxX - shard.radius + 1e-6, 'shard escaped maxX wall');
        assert(shard.x >= bounds.minX + shard.radius - 1e-6, 'shard escaped minX wall');
        assert(shard.z <= bounds.maxZ - shard.radius + 1e-6, 'shard escaped maxZ wall');
        assert(shard.z >= bounds.minZ + shard.radius - 1e-6, 'shard escaped minZ wall');
    }
    assert(shard.x < bounds.maxX - shard.radius - 0.01, 'shard should bounce inward from wall');

    // 2. Kick a shard straight underneath bench (tx=3, tz=-4) between its front/back legs
    const underShard = system.props.filter(p => p.subtype === 'shard')[1];
    underShard.x = 1.9;
    underShard.z = -4.0; // midway between legs at z=-5.36 and z=-2.64
    underShard.sleeping = true;
    system.kickNearest({ x: 1.85, z: -4.0 }, { x: 1, z: 0 }, 2.5);
    for (let i = 0; i < 90; i++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
    }
    assert(underShard.x > 2.25, `shard should roll underneath bench tabletop, got x=${underShard.x.toFixed(2)}`);

    // 3. Kick a broken pot directly into bench leg at (2.11, -2.64) and verify leg blocks/reflects it
    const pot = system.props.find(p => p.subtype === 'broken-pot');
    const legX = 3 - 0.89; // 2.11
    const legZ = -4 + 1.36; // -2.64
    pot.x = legX - pot.radius - 0.25;
    pot.z = legZ;
    pot.sleeping = true;
    system.kickNearest({ x: pot.x - 0.05, z: pot.z }, { x: 1, z: 0 }, 2.2);

    let bouncedBack = false;
    for (let i = 0; i < 60; i++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
        const cx = Math.max(legX - 0.055, Math.min(pot.x, legX + 0.055));
        const cz = Math.max(legZ - 0.055, Math.min(pot.z, legZ + 0.055));
        assert(Math.hypot(pot.x - cx, pot.z - cz) >= pot.radius - 1e-3, 'prop penetrated bench leg');
        if (pot.vx < -0.05) bouncedBack = true;
    }
    assert(bouncedBack, 'prop should bounce off bench leg rather than passing through it');
});

test('pairwise prop collisions wake neighbors, onImpact debounces and computes stereo pan in [-1, 1]', t => {
    const scene = new THREE.Scene();
    const impacts = [];
    const system = createInteractiveFloorProps(scene, {
        onImpact: (kind, speed, pan) => impacts.push({ kind, speed, pan }),
    });
    t.after(() => system.dispose());

    const shards = system.props.filter(p => p.subtype === 'shard');
    const a = shards[0];
    const b = shards[1];
    a.x = 0.0; a.z = -5.0; a.sleeping = true;
    b.x = 0.26; b.z = -5.0; b.sleeping = true;

    // Player standing at (0, 1.6, -4.0) facing -Z -> cameraRight is +X (1, 0, 0).
    // Prop b at x > 0 should produce positive pan; a prop at x < 0 should produce negative pan.
    const playerPos = new THREE.Vector3(0, 1.6, -4.0);
    const cameraRight = new THREE.Vector3(1, 0, 0);

    // Kick a into sleeping b
    a.vx = 1.9;
    a.vz = 0;
    a.sleeping = false;
    let now = 5000;
    for (let i = 0; i < 40; i++) {
        now += 16.666;
        system.update(playerPos, null, 1 / 60, now, cameraRight);
    }

    assert(b.x > 0.30, `sleeping neighbor should be pushed by collision (b.x=${b.x})`);
    assert(impacts.length >= 1, 'ceramic collision should emit onImpact');
    for (const evt of impacts) {
        assert(evt.kind === 'metal' || evt.kind === 'ceramic');
        assert(evt.speed >= 0.18);
        assert(evt.pan >= -1 && evt.pan <= 1, `pan out of [-1,1]: ${evt.pan}`);
    }

    // Verify stereo pan sign for left vs right of cameraRight and debounce cooldown
    impacts.length = 0;
    const can = system.props.find(p => p.subtype === 'watering-can');
    can.x = -0.35; can.z = -4.0; can.sleeping = true;
    const walker = new THREE.Vector3(-0.05, 1.6, -4.0);
    const walkVel = new THREE.Vector3(-2.0, 0, 0);

    // Three rapid updates 10 ms apart (< 110 ms debounce cooldown)
    system.update(walker, walkVel, 0.01, 10000, cameraRight);
    const countAfterFirst = impacts.length;
    assert.equal(countAfterFirst, 1);
    assert.equal(impacts[0].kind, 'metal');
    assert(impacts[0].pan < 0, `prop to player's left should have negative pan, got ${impacts[0].pan}`);

    // Immediate next tick within cooldown must not spam another impact for the same prop
    can.x = -0.35;
    system.update(walker, walkVel, 0.01, 10015, cameraRight);
    assert.equal(impacts.length, 1, 'onImpact must debounce rapid contacts within cooldown window');
});

test('dispose removes group, frees owned resources once, and preserves caller materials', () => {
    const scene = new THREE.Scene();
    const callerPot = new THREE.MeshStandardMaterial({ color: 0xb56544 });
    const callerSoil = new THREE.MeshStandardMaterial({ color: 0x3b2c1e });
    const callerMetal = new THREE.MeshStandardMaterial({ color: 0x666666 });

    let callerDisposed = 0;
    callerPot.addEventListener('dispose', () => callerDisposed++);
    callerSoil.addEventListener('dispose', () => callerDisposed++);
    callerMetal.addEventListener('dispose', () => callerDisposed++);

    const system = createInteractiveFloorProps(scene, {
        potMaterial: callerPot,
        soilMaterial: callerSoil,
        metalMaterial: callerMetal,
    });

    const ownedGeoms = new Set();
    system.group.traverse(obj => { if (obj.isMesh) ownedGeoms.add(obj.geometry); });
    let geomsDisposed = 0;
    for (const g of ownedGeoms) g.addEventListener('dispose', () => geomsDisposed++);

    assert.equal(system.group.parent, scene);
    system.dispose();
    system.dispose(); // idempotent

    assert.equal(system.group.parent, null);
    assert.equal(geomsDisposed, ownedGeoms.size);
    assert.equal(callerDisposed, 0, 'dispose() must never dispose caller-owned materials');
    assert.equal(system.props.length, 0);

    callerPot.dispose();
    callerSoil.dispose();
    callerMetal.dispose();
});
