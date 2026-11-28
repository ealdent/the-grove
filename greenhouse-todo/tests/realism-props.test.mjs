import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createInteractiveFloorProps } from '../realism-props.js';
import {
    createPatinaPotBodyGeometry,
    createPatinaPotRimGeometry,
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

function assertClearOfBenchLegs(x, z, radius, label = 'prop') {
    for (let i = 0; i < 10; i++) {
        const tz = -i * 4;
        for (const tx of [-3, 3]) {
            for (const sx of [-1, 1]) {
                for (const sz of [-1, 1]) {
                    const lx = tx + sx * 0.89;
                    const lz = tz + sz * 1.36;
                    const cx = Math.max(lx - 0.055, Math.min(x, lx + 0.055));
                    const cz = Math.max(lz - 0.055, Math.min(z, lz + 0.055));
                    const dist = Math.hypot(x - cx, z - cz);
                    assert(dist >= radius - 1e-3, `${label} overlaps bench leg (${lx},${lz}): dist=${dist}`);
                }
            }
        }
    }
}

function assertClearOfBenchFootprints(x, z, radius, label = 'prop') {
    for (let i = 0; i < 10; i++) {
        const tz = -i * 4;
        for (const tx of [-3, 3]) {
            const cx = Math.max(tx - 1.0, Math.min(x, tx + 1.0));
            const cz = Math.max(tz - 1.5, Math.min(z, tz + 1.5));
            const dist = Math.hypot(x - cx, z - cz);
            assert(dist >= radius - 1e-3, `${label} overlaps bench footprint (${tx},${tz}): dist=${dist}`);
        }
    }
}

function createMockStorage() {
    const map = new Map();
    const calls = { getItem: 0, setItem: 0, removeItem: 0 };
    return {
        calls,
        map,
        getItem(k) {
            calls.getItem++;
            return map.has(k) ? map.get(k) : null;
        },
        setItem(k, v) {
            calls.setItem++;
            map.set(k, String(v));
        },
        removeItem(k) {
            calls.removeItem++;
            map.delete(k);
        },
        clear() {
            map.clear();
        },
    };
}

test('floor props inventory, triangle budgets, shared materials, and closed 2-manifold geometries', t => {
    const scene = new THREE.Scene();
    const system = createInteractiveFloorProps(scene);
    t.after(() => system.dispose());

    const s = system.stats();
    assert.equal(s.wateringCans, 4);
    assert.equal(s.brokenPotSites, 5);
    assert.equal(s.brokenPots, 5);
    assert.equal(s.shards, 15);
    assert.equal(s.crates, 3);
    assert.equal(s.stackPots, 16);
    assert.equal(s.dynamicProps, 43);
    assert.equal(s.totalProps, 43);
    assert.equal(s.sleepingProps, 43);
    assert.equal(s.activeProps, 0);
    assert.equal(s.disturbedProps, 0);
    assert.equal(s.sweepsRun, 0);
    assert.equal(s.drawCalls, 44); // 43 dynamic props + 1 merged static soil spill mesh

    const cans = system.props.filter(p => p.subtype === 'watering-can');
    assert.equal(cans.filter(c => c.variant === 'galvanized').length, 2);
    assert.equal(cans.filter(c => c.variant === 'copper').length, 2);
    for (const can of cans) {
        const tris = can.mesh.geometry.index.count / 3;
        assert(tris >= 280 && tris <= 480, `watering can tris ${tris} out of ~300-450 target`);
    }

    // All 3 crates share 1 geometry and 1 material; all 16 stacked pots share 1 geometry and 1 material
    const crates = system.props.filter(p => p.subtype === 'crate');
    assert.equal(new Set(crates.map(c => c.mesh.geometry)).size, 1);
    assert.equal(new Set(crates.map(c => c.mesh.material)).size, 1);
    const stackPots = system.props.filter(p => p.subtype === 'stack-pot');
    assert.equal(new Set(stackPots.map(p => p.mesh.geometry)).size, 1);
    assert.equal(new Set(stackPots.map(p => p.mesh.material)).size, 1);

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
    assert(checked.size >= 9, 'expected cans, broken pots, shards, soil spills, crates, and stack pots');
});

test('props rest cleanly on floor or stack support inside greenhouse walls and clear of benches', t => {
    const scene = new THREE.Scene();
    const system = createInteractiveFloorProps(scene);
    t.after(() => system.dispose());

    scene.updateMatrixWorld(true);
    const bounds = system.stats().bounds;
    const box = new THREE.Box3();

    for (const prop of system.props) {
        box.setFromObject(prop.mesh);
        if (prop.subtype === 'crate' && prop.supportedBy !== null) {
            assert(Math.abs(box.min.y - 0.70) < 0.005, `${prop.mesh.name} not resting cleanly on lower crate: min.y=${box.min.y}`);
        } else if (prop.subtype === 'stack-pot' && prop.stacked && prop.stackIndex > 0) {
            const expectedBase = 0.045 * prop.stackIndex;
            assert(box.min.y > 0.01 && box.min.y <= expectedBase + 0.005,
                `${prop.mesh.name} unexpected nested height: min.y=${box.min.y}, expected <= ${expectedBase}`);
        } else {
            assert(Math.abs(box.min.y) < 0.005, `${prop.mesh.name} not resting on floor: min.y=${box.min.y}`);
        }

        assert(prop.x >= bounds.minX + prop.radius - 1e-6 && prop.x <= bounds.maxX - prop.radius + 1e-6);
        assert(prop.z >= bounds.minZ + prop.radius - 1e-6 && prop.z <= bounds.maxZ - prop.radius + 1e-6);

        if (prop.subtype === 'crate') {
            assertClearOfBenchFootprints(prop.x, prop.z, prop.radius, prop.mesh.name);
        } else {
            assertClearOfBenchLegs(prop.x, prop.z, prop.radius, prop.mesh.name);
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

    assert.equal(system.stats().sleepingProps, 43);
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

    const playerPos = new THREE.Vector3(can.x - 0.36, 1.6, can.z);
    const playerVel = new THREE.Vector3(2.4, 0, 0.2);
    const cameraRight = new THREE.Vector3(0, 0, 1);

    system.update(playerPos, playerVel, 1 / 60, 1000, cameraRight);
    assert.equal(can.sleeping, false);
    assert.equal(can.tipped, true, 'firm player kick should tip the watering can');
    assert(Math.hypot(can.vx, can.vz) > 0.7, 'momentum should be transferred to the can');
    assert(impacts.some(e => e.kind === 'metal'), 'metal impact should fire');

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

    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().expandByObject(can.mesh, true);
    assert(Math.abs(box.min.y) < 0.008, `tipped can floor contact out of bounds: min.y=${box.min.y}`);
});

test('wall containment and bench-leg collisions keep props in-bounds and allow rolling under benches', t => {
    const scene = new THREE.Scene();
    const bounds = { minX: -7.75, maxX: 7.75, minZ: -44.75, maxZ: 4.75 };
    const system = createInteractiveFloorProps(scene, { bounds });
    t.after(() => system.dispose());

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
        assert(shard.z >= bounds.minZ + shard.radius - 1e-6, 'shard escaped maxZ wall');
    }
    assert(shard.x < bounds.maxX - shard.radius - 0.01, 'shard should bounce inward from wall');

    const underShard = system.props.filter(p => p.subtype === 'shard')[1];
    underShard.x = 1.9;
    underShard.z = -4.0;
    underShard.sleeping = true;
    system.kickNearest({ x: 1.85, z: -4.0 }, { x: 1, z: 0 }, 2.5);
    for (let i = 0; i < 90; i++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
    }
    assert(underShard.x > 2.25, `shard should roll underneath bench tabletop, got x=${underShard.x.toFixed(2)}`);

    const pot = system.props.find(p => p.subtype === 'broken-pot');
    const legX = 3 - 0.89;
    const legZ = -4 + 1.36;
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

    const playerPos = new THREE.Vector3(0, 1.6, -4.0);
    const cameraRight = new THREE.Vector3(1, 0, 0);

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
        assert(evt.kind === 'metal' || evt.kind === 'ceramic' || evt.kind === 'wood');
        assert(evt.speed >= 0.18);
        assert(evt.pan >= -1 && evt.pan <= 1, `pan out of [-1,1]: ${evt.pan}`);
    }

    impacts.length = 0;
    const can = system.props.find(p => p.subtype === 'watering-can');
    can.x = -0.35; can.z = -4.0; can.sleeping = true;
    const walker = new THREE.Vector3(-0.05, 1.6, -4.0);
    const walkVel = new THREE.Vector3(-2.0, 0, 0);

    system.update(walker, walkVel, 0.01, 10000, cameraRight);
    assert.equal(impacts.length, 1);
    assert.equal(impacts[0].kind, 'metal');
    assert(impacts[0].pan < 0, `prop to player's left should have negative pan, got ${impacts[0].pan}`);

    can.x = -0.35;
    system.update(walker, walkVel, 0.01, 10015, cameraRight);
    assert.equal(impacts.length, 1, 'onImpact must debounce rapid contacts within cooldown window');
});

test('bumping corner crates slides bottom crate, topples stacked top crate onto floor with wood impact, and respects full bench footprints', t => {
    const scene = new THREE.Scene();
    const impacts = [];
    const system = createInteractiveFloorProps(scene, {
        onImpact: (kind, speed, pan) => impacts.push({ kind, speed, pan }),
    });
    t.after(() => system.dispose());

    const crates = system.props.filter(p => p.subtype === 'crate');
    assert.equal(crates.length, 3);
    const bottom = crates[0];
    const side = crates[1];
    const top = crates[2];

    assert.equal(bottom.y, bottom.halfSize);
    assert.equal(top.y, 0.99);
    assert.equal(top.supportedBy, bottom.id);

    // Player runs into bottom crate from -X pushing it toward +X (out from under top crate)
    const startBottomX = bottom.x;
    const playerPos = new THREE.Vector3(bottom.x - 0.62, 1.6, bottom.z);
    const playerVel = new THREE.Vector3(3.2, 0, 0.15);
    const camRight = new THREE.Vector3(0, 0, 1);

    let now = 1000;
    for (let f = 0; f < 14; f++) {
        playerPos.x += playerVel.x * (1 / 60);
        now += 16.666;
        system.update(playerPos, playerVel, 1 / 60, now, camRight);
    }

    // Move player away and simulate topple & landing until settled
    playerPos.set(0, 1.6, 3.5);
    playerVel.set(0, 0, 0);
    for (let f = 0; f < 300; f++) {
        now += 16.666;
        system.update(playerPos, playerVel, 1 / 60, now, camRight);
    }

    assert(bottom.x - startBottomX > 0.55, `bottom crate should slide significantly, moved ${(bottom.x - startBottomX).toFixed(2)} m`);
    assert.equal(top.supportedBy, null, 'top crate should topple off bottom crate');
    assert(Math.abs(top.y - top.halfSize) < 0.005, `top crate should land cleanly on y=halfSize (${top.halfSize}), got ${top.y}`);
    assert(Math.abs(top.pitch) < 0.01 && Math.abs(top.roll) < 0.01, 'top crate should flatten cleanly onto a face');
    assert.equal(top.sleeping, true);
    assert.equal(bottom.sleeping, true);
    assert(impacts.some(e => e.kind === 'wood'), 'wood impact callback must fire');

    scene.updateMatrixWorld(true);
    const topBox = new THREE.Box3().setFromObject(top.mesh);
    assert(Math.abs(topBox.min.y) < 0.006, `fallen top crate should rest flush on floor y=0, min.y=${topBox.min.y}`);

    // Verify full bench footprint collision blocks tall crate from clipping under bench (-3, -36)
    side.x = -3.0;
    side.z = -38.2; // just behind bench at (-3, -36) whose back edge is z = -37.5
    side.y = side.halfSize;
    side.vx = 0;
    side.vz = 2.4;
    side.sleeping = false;
    for (let f = 0; f < 90; f++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
        assertClearOfBenchFootprints(side.x, side.z, side.radius, 'moving crate');
    }
    assert(side.z <= -37.5 - side.radius + 0.005, `crate clipped into bench footprint: z=${side.z}`);
});

test('bumping a nested terracotta pot stack cascades, scatters, and rolls pots with ceramic impacts', t => {
    const scene = new THREE.Scene();
    const impacts = [];
    const system = createInteractiveFloorProps(scene, {
        onImpact: (kind, speed, pan) => impacts.push({ kind, speed, pan }),
    });
    t.after(() => system.dispose());

    const stack0 = system.props.filter(p => p.subtype === 'stack-pot' && p.variant === 'stack-0');
    assert.equal(stack0.length, 7);
    assert(stack0.every(p => p.stacked === true && p.sleeping === true));

    const basePot = stack0[0];
    const startX = basePot.x;
    const startZ = basePot.z;

    // Player walks firmly into the 7-pot stack
    const playerPos = new THREE.Vector3(startX - 0.36, 1.6, startZ);
    const playerVel = new THREE.Vector3(2.6, 0, 0.3);
    const camRight = new THREE.Vector3(0, 0, 1);

    let now = 2000;
    system.update(playerPos, playerVel, 1 / 60, now, camRight);
    assert(stack0.every(p => !p.stacked && !p.sleeping), 'entire bumped pot stack should wake and un-nest');

    playerPos.set(0, 1.6, 3.5);
    playerVel.set(0, 0, 0);
    for (let f = 0; f < 360; f++) {
        now += 16.666;
        system.update(playerPos, playerVel, 1 / 60, now, camRight);
    }

    assert(impacts.some(e => e.kind === 'ceramic'), 'ceramic impacts should fire when stack topples');

    const bounds = system.stats().bounds;
    scene.updateMatrixWorld(true);
    let maxSpread = 0;
    let tippedCount = 0;
    for (const p of stack0) {
        assert.equal(p.sleeping, true, `${p.key} should settle back to sleep`);
        assert(p.x >= bounds.minX + p.radius - 1e-5 && p.x <= bounds.maxX - p.radius + 1e-5);
        assert(p.z >= bounds.minZ + p.radius - 1e-5 && p.z <= bounds.maxZ - p.radius + 1e-5);
        assertClearOfBenchLegs(p.x, p.z, p.radius, p.key);
        const d = Math.hypot(p.x - startX, p.z - startZ);
        if (d > maxSpread) maxSpread = d;
        if (p.tipped) tippedCount++;

        const box = new THREE.Box3().expandByObject(p.mesh, true);
        assert(Math.abs(box.min.y) < 0.01, `${p.key} should rest flush on floor y=0, got min.y=${box.min.y}`);
    }
    assert(maxSpread > 0.55, `pots should scatter realistically, maxSpread=${maxSpread.toFixed(2)} m`);
    assert(tippedCount >= 5, `upper pots should tip onto their sides, tippedCount=${tippedCount}`);

    // Verify a moving crate colliding with an intact pot stack also topples it!
    const stack1 = system.props.filter(p => p.subtype === 'stack-pot' && p.variant === 'stack-1');
    assert(stack1.every(p => p.stacked === true));
    const crate = system.props.find(p => p.subtype === 'crate');
    crate.x = stack1[0].x - 0.85;
    crate.z = stack1[0].z;
    crate.y = crate.halfSize;
    crate.supportedBy = null;
    crate.vx = 2.4;
    crate.vz = 0;
    crate.sleeping = false;
    for (let f = 0; f < 60; f++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
    }
    assert(stack1.every(p => !p.stacked), 'crate colliding into pot stack should topple the pots');
});

test('sweeper test 1: all 3 crates pushed to opposite side of greenhouse re-stack neatly over there after 1 hour', t => {
    const scene = new THREE.Scene();
    let clock = 1_700_000_000_000;
    const system = createInteractiveFloorProps(scene, {
        nowFn: () => clock,
        sweepDelayMs: 3600_000,
    });
    t.after(() => system.dispose());

    const crates = system.props.filter(p => p.subtype === 'crate');
    const origX = crates[0].x;
    const origZ = crates[0].z;

    // Move all 3 crates to the opposite right side near (5.6, -16.0), within 2.6 m of each other, disturbed
    const targets = [
        { x: 5.5, z: -15.4 },
        { x: 6.1, z: -16.2 },
        { x: 5.1, z: -16.5 },
    ];
    crates.forEach((c, i) => {
        c.x = targets[i].x;
        c.z = targets[i].z;
        c.y = c.halfSize;
        c.supportedBy = null;
        c.stacked = false;
        c.sleeping = true;
        system.kickNearest({ x: c.x - 0.05, z: c.z }, { x: 0.4, z: 0 }, 0.35);
    });

    // Let them settle
    let simNow = 1000;
    for (let f = 0; f < 180; f++) {
        simNow += 16.666;
        system.update(null, null, 1 / 60, simNow, null);
    }
    assert(crates.every(c => c.sleeping && c.disturbed));

    // Advance only 30 minutes -> must NOT sweep yet
    clock += 1800_000;
    system.update(null, null, 1 / 60, simNow + 16.666, null);
    assert.equal(system.stats().sweepsRun, 0);
    assert(crates.every(c => c.disturbed));

    // Advance past 1 hour -> automatic sweeper tidies them neatly right on the opposite side!
    clock += 1805_000;
    system.update(null, null, 1 / 60, simNow + 33.333, null);
    assert.equal(system.stats().sweepsRun, 1);

    const floorCrates = crates.filter(c => c.supportedBy === null);
    const stackedCrates = crates.filter(c => c.supportedBy !== null);
    assert.equal(floorCrates.length, 2, '3-crate cluster should place 2 larger crates side-by-side on floor');
    assert.equal(stackedCrates.length, 1, '3-crate cluster should stack smallest crate on top');

    const topCrate = stackedCrates[0];
    const baseCrate = crates.find(c => c.id === topCrate.supportedBy);
    assert(Math.abs(topCrate.y - (baseCrate.y + baseCrate.halfSize + topCrate.halfSize)) < 0.002);

    for (const c of crates) {
        // Must stay on the opposite side near right wall (NOT teleported back to original (-6.6, -43.2)!)
        assert(c.x > 5.0, `crate should remain on opposite side near right wall, got x=${c.x.toFixed(2)}`);
        assert(Math.abs(c.z - (-16.0)) < 3.5, `crate should remain near z=-16, got z=${c.z.toFixed(2)}`);
        assert(Math.hypot(c.x - origX, c.z - origZ) > 20, 'crate must NEVER teleport back to original spawn');
        assert(Math.abs(c.x) >= 1.95, `crate must be clear of central aisle: x=${c.x}`);
        assertClearOfBenchFootprints(c.x, c.z, c.radius, c.key);
        assert.equal(c.disturbed, false);
        assert.equal(c.sleeping, true);
    }
});

test('sweeper test 2: 3 crates pushed to 3 separate places stay separate; 2-near + 1-far stacks the 2 and isolates the 3rd', t => {
    const scene = new THREE.Scene();
    let clock = 1_700_000_000_000;
    const system = createInteractiveFloorProps(scene, {
        nowFn: () => clock,
    });
    t.after(() => system.dispose());

    const crates = system.props.filter(p => p.subtype === 'crate');

    // Part A: 3 widely separated locations (> 2.6 m apart)
    const separateTargets = [
        { x: 5.4, z: -6.0 },
        { x: -5.4, z: -22.0 },
        { x: 3.4, z: -41.5 },
    ];
    crates.forEach((c, i) => {
        c.x = separateTargets[i].x;
        c.z = separateTargets[i].z;
        c.y = c.halfSize;
        c.supportedBy = null;
        c.stacked = false;
        c.sleeping = true;
        system.kickNearest({ x: c.x - 0.05, z: c.z }, { x: 0.2, z: 0 }, 0.3);
    });

    const resA = system.sweepNow({ forceAll: true });
    assert.equal(resA.sweptCount, 3);

    // All 3 remain non-stacked separate boxes tucked near their respective nearest walls
    for (const c of crates) {
        assert.equal(c.supportedBy, null, `${c.key} must not stack when isolated`);
        assert(Math.abs(c.y - c.halfSize) < 0.002);
        assert(Math.abs(c.x) >= 1.95, 'must stay out of central walkway');
        assertClearOfBenchFootprints(c.x, c.z, c.radius, c.key);
    }
    assert(crates[0].x > 6.5 && Math.abs(crates[0].z - (-6.0)) < 2.0, `crate 0 should tuck at right wall near z=-6, got (${crates[0].x},${crates[0].z})`);
    assert(crates[1].x < -6.5 && Math.abs(crates[1].z - (-22.0)) < 2.0, `crate 1 should tuck at left wall near z=-22, got (${crates[1].x},${crates[1].z})`);
    assert(crates[2].z < -43.5 && crates[2].x > 1.95, `crate 2 should tuck at back wall near x=3.4, got (${crates[2].x},${crates[2].z})`);

    // Part B: 2 crates near each other at (5.6, -24.0) and 1 crate isolated at (-5.5, -8.0)
    crates[0].x = 5.5; crates[0].z = -23.6;
    crates[1].x = 5.9; crates[1].z = -24.4;
    crates[2].x = -5.5; crates[2].z = -8.0;
    for (const c of crates) {
        c.y = c.halfSize;
        c.supportedBy = null;
        c.sleeping = true;
        system.kickNearest({ x: c.x - 0.05, z: c.z }, { x: 0.1, z: 0 }, 0.25);
    }
    // Let crates finish sliding to sleep before automatic sweep runs
    let simNow = 1000;
    for (let f = 0; f < 180; f++) {
        simNow += 16.666;
        system.update(null, null, 1 / 60, simNow, null);
    }
    assert(crates.every(c => c.sleeping));

    clock += 3600_000;
    system.sweepIfDue(clock);

    const stacked = crates.filter(c => c.supportedBy !== null);
    assert.equal(stacked.length, 1, 'pair of nearby crates should neatly stack 2-high');
    assert.equal(stacked[0].id, crates[1].id, 'smaller crate in pair should stack atop larger crate');
    assert.equal(stacked[0].supportedBy, crates[0].id);
    assert(crates[0].x > 6.5 && Math.abs(crates[0].z - (-24.0)) < 2.5);
    assert.equal(crates[2].supportedBy, null, 'isolated 3rd crate should remain alone on floor');
    assert(crates[2].x < -6.5 && Math.abs(crates[2].z - (-8.0)) < 2.5);
});

test('sweeper test 3: scattered pots re-stack upright near where they landed while isolated pot stands upright at its own wall/bench', t => {
    const scene = new THREE.Scene();
    let clock = 1_700_000_000_000;
    const system = createInteractiveFloorProps(scene, {
        nowFn: () => clock,
    });
    t.after(() => system.dispose());

    const stack0 = system.props.filter(p => p.subtype === 'stack-pot' && p.variant === 'stack-0');
    const stack1 = system.props.filter(p => p.subtype === 'stack-pot' && p.variant === 'stack-1');
    const stack1Snapshot = stack1.map(p => ({ x: p.x, y: p.y, z: p.z }));

    // Topple stack0 near (-6.2, -18.4)
    system.kickNearest({ x: stack0[0].x - 0.1, z: stack0[0].z }, { x: 0.8, z: 0.3 }, 1.8);
    let simNow = 1000;
    for (let f = 0; f < 300; f++) {
        simNow += 16.666;
        system.update(null, null, 1 / 60, simNow, null);
    }

    // Kick one pot far away to (5.3, -24.0) so it's isolated (> 2.2 m from the rest)
    const lonePot = stack0[6];
    lonePot.x = 5.3;
    lonePot.z = -24.0;
    lonePot.tipped = true;
    lonePot.tiltAngle = Math.PI / 2;
    lonePot.sleeping = true;
    system.kickNearest({ x: lonePot.x - 0.05, z: lonePot.z }, { x: 0.2, z: 0 }, 0.3);
    for (let f = 0; f < 180; f++) {
        simNow += 16.666;
        system.update(null, null, 1 / 60, simNow, null);
    }

    // Advance 1 hour and sweep
    clock += 3600_000;
    const res = system.sweepIfDue(clock);
    assert.equal(res.sweptCount, 7);

    const restacked = stack0.slice(0, 6);
    assert(restacked.every(p => p.stacked === true && p.tipped === false && p.tiltAngle === 0));
    const stackIds = new Set(restacked.map(p => p.stackId));
    assert.equal(stackIds.size, 1, 'clustered 6 pots should re-stack into one neat stack');
    for (const p of restacked) {
        assert(p.x < -3.5 && Math.abs(p.z - (-18.4)) < 3.5, `re-stacked pots should stay near scatter site, got (${p.x},${p.z})`);
        assert(Math.abs(p.x) >= 1.95);
        assertClearOfBenchFootprints(p.x, p.z, p.radius, p.key);
    }

    // Isolated pot stands upright near where it was kicked
    assert.equal(lonePot.stacked, false);
    assert.equal(lonePot.tipped, false);
    assert.equal(lonePot.tiltAngle, 0);
    assert.equal(lonePot.y, 0);
    assert(lonePot.x > 3.5 && Math.abs(lonePot.z - (-24.0)) < 3.0, `lone pot should tuck near (5.3,-24), got (${lonePot.x},${lonePot.z})`);
    assert(Math.abs(lonePot.x) >= 1.95);
    assertClearOfBenchLegs(lonePot.x, lonePot.z, lonePot.radius, lonePot.key);

    // Untouched stack1 must remain completely untouched
    stack1.forEach((p, i) => {
        assert.equal(p.x, stack1Snapshot[i].x);
        assert.equal(p.y, stack1Snapshot[i].y);
        assert.equal(p.z, stack1Snapshot[i].z);
    });
});

test('sweeper test 4: tipped watering can and disturbed broken pot/shards tidy upright out of walkway near where they ended up', t => {
    const scene = new THREE.Scene();
    let clock = 1_700_000_000_000;
    const system = createInteractiveFloorProps(scene, {
        nowFn: () => clock,
    });
    t.after(() => system.dispose());

    // Tip watering can and move it across the greenhouse to (-5.3, -27.0)
    const can = system.props.find(p => p.subtype === 'watering-can');
    const origX = can.x;
    const origZ = can.z;
    can.x = -5.3;
    can.z = -27.0;
    can.sleeping = true;
    system.kickNearest({ x: can.x - 0.1, z: can.z }, { x: 1, z: 0 }, 1.6);

    // Kick a broken pot & shard into the central aisle near (0.2, -23.0)
    const bpot = system.props.find(p => p.subtype === 'broken-pot');
    bpot.x = 0.2;
    bpot.z = -23.0;
    bpot.sleeping = true;
    system.kickNearest({ x: 0.1, z: -23.0 }, { x: 1, z: 0 }, 0.8);

    let simNow = 1000;
    for (let f = 0; f < 360; f++) {
        simNow += 16.666;
        system.update(null, null, 1 / 60, simNow, null);
    }
    assert.equal(can.tipped, true);
    assert.equal(can.sleeping, true);

    clock += 3600_000;
    system.sweepIfDue(clock);

    // Watering can stands back upright near (-5.3, -27.0), NEVER back at (1.38, -8.9)
    assert.equal(can.tipped, false, 'swept watering can must stand back upright');
    assert.equal(can.tiltAngle, 0);
    assert.equal(can.y, 0);
    assert(can.x < -3.5 && Math.abs(can.z - (-27.0)) < 3.5, `can should tuck near (-5.3,-27), got (${can.x},${can.z})`);
    assert(Math.hypot(can.x - origX, can.z - origZ) > 10, 'can must NEVER teleport back to original spawn');
    assert(Math.abs(can.x) >= 1.95);
    assertClearOfBenchLegs(can.x, can.z, can.radius, can.key);

    // Broken pot swept out of the central aisle near z=-23
    assert(Math.abs(bpot.x) >= 1.95, `broken pot must be tucked out of central aisle, got x=${bpot.x}`);
    assert(Math.abs(bpot.z - (-23.0)) < 3.5);
    assertClearOfBenchLegs(bpot.x, bpot.z, bpot.radius, bpot.key);
});

test('persistence: persist=false never touches storage; persist=true saves, restores, and auto-sweeps on reload after 1 hour', t => {
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const mockStorage = createMockStorage();
    Object.defineProperty(globalThis, 'localStorage', {
        value: mockStorage,
        configurable: true,
        writable: true,
    });
    t.after(() => {
        if (!prevDescriptor) {
            delete globalThis.localStorage;
        } else {
            Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
        }
    });

    // 1. persist: false (default) must NEVER read or write storage
    {
        const s0 = new THREE.Scene();
        const sys0 = createInteractiveFloorProps(s0);
        sys0.kickNearest({ x: -6.6, z: -43.2 }, { x: 1, z: 0 }, 1.5);
        sys0.sweepNow({ forceAll: true });
        sys0.dispose();
        assert.equal(mockStorage.calls.getItem, 0, 'persist:false must never call localStorage.getItem');
        assert.equal(mockStorage.calls.setItem, 0, 'persist:false must never call localStorage.setItem');
    }

    // 2. persist: true saves bumped props when settled
    let clock = 1_700_000_000_000;
    const storageKey = 'greenhouse-props:test-v1';
    {
        const s1 = new THREE.Scene();
        const sys1 = createInteractiveFloorProps(s1, {
            persist: true,
            storageKey,
            sweepDelayMs: 3600_000,
            nowFn: () => clock,
        });
        const crates = sys1.props.filter(p => p.subtype === 'crate');
        crates[0].x = 5.4; crates[0].z = -14.0; crates[0].y = crates[0].halfSize; crates[0].supportedBy = null;
        crates[1].x = 6.0; crates[1].z = -14.6; crates[1].y = crates[1].halfSize; crates[1].supportedBy = null;
        crates[2].x = 5.2; crates[2].z = -14.8; crates[2].y = crates[2].halfSize; crates[2].supportedBy = null;
        for (const c of crates) {
            sys1.kickNearest({ x: c.x - 0.05, z: c.z }, { x: 0.2, z: 0 }, 0.3);
        }
        const can = sys1.props.find(p => p.subtype === 'watering-can');
        can.x = -5.1; can.z = -20.0; can.sleeping = true;
        sys1.kickNearest({ x: can.x - 0.1, z: can.z }, { x: 1, z: 0 }, 1.5);

        let simNow = 1000;
        for (let f = 0; f < 360; f++) {
            simNow += 16.666;
            sys1.update(null, null, 1 / 60, simNow, null);
        }
        assert(mockStorage.map.has(storageKey), 'state should be saved to localStorage');
        sys1.dispose();
    }

    // 3. Reload after 10 minutes: restores exact disturbed/tipped state without sweeping yet
    clock += 10 * 60_000;
    {
        const s2 = new THREE.Scene();
        const sys2 = createInteractiveFloorProps(s2, {
            persist: true,
            storageKey,
            sweepDelayMs: 3600_000,
            nowFn: () => clock,
        });
        const state = sys2.getState();
        assert.equal(state.sweepsRun, 0);
        assert(state.disturbedCount >= 4);
        const restoredCan = sys2.props.find(p => p.subtype === 'watering-can');
        assert.equal(restoredCan.tipped, true);
        assert(restoredCan.x < -3.0 && Math.abs(restoredCan.z - (-20.0)) < 2.5);
        sys2.dispose();
    }

    // 4. Reload after 1 hour: immediately restores AND runs caretaker sweep near bumped locations!
    clock += 55 * 60_000; // total elapsed = 65 min >= 60 min
    {
        const s3 = new THREE.Scene();
        const sys3 = createInteractiveFloorProps(s3, {
            persist: true,
            storageKey,
            sweepDelayMs: 3600_000,
            nowFn: () => clock,
        });
        assert.equal(sys3.stats().sweepsRun, 1);
        assert.equal(sys3.stats().disturbedProps, 0);

        const crates = sys3.props.filter(p => p.subtype === 'crate');
        const stackedCrates = crates.filter(c => c.supportedBy !== null);
        assert.equal(stackedCrates.length, 1, 'crates restored after 1h should immediately re-stack near opposite wall');
        for (const c of crates) {
            assert(c.x > 5.0 && Math.abs(c.z - (-14.5)) < 3.5);
        }

        const can = sys3.props.find(p => p.subtype === 'watering-can');
        assert.equal(can.tipped, false, 'watering can restored after 1h should stand upright');
        assert(can.x < -3.5 && Math.abs(can.z - (-20.0)) < 3.5);
        sys3.dispose();
    }
});

test('dispose removes group, frees owned resources once, and preserves caller materials and geometries', () => {
    const scene = new THREE.Scene();
    const callerPot = new THREE.MeshStandardMaterial({ color: 0xb56544 });
    const callerSoil = new THREE.MeshStandardMaterial({ color: 0x3b2c1e });
    const callerMetal = new THREE.MeshStandardMaterial({ color: 0x666666 });
    const callerWood = new THREE.MeshStandardMaterial({ color: 0x8a6d4b });
    const callerPotBody = createPatinaPotBodyGeometry();
    const callerPotRim = createPatinaPotRimGeometry();

    let callerDisposed = 0;
    callerPot.addEventListener('dispose', () => callerDisposed++);
    callerSoil.addEventListener('dispose', () => callerDisposed++);
    callerMetal.addEventListener('dispose', () => callerDisposed++);
    callerWood.addEventListener('dispose', () => callerDisposed++);
    callerPotBody.addEventListener('dispose', () => callerDisposed++);
    callerPotRim.addEventListener('dispose', () => callerDisposed++);

    const system = createInteractiveFloorProps(scene, {
        potMaterial: callerPot,
        soilMaterial: callerSoil,
        metalMaterial: callerMetal,
        woodMaterial: callerWood,
        potBodyGeometry: callerPotBody,
        potRimGeometry: callerPotRim,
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
    assert.equal(callerDisposed, 0, 'dispose() must never dispose caller-owned materials or geometries');
    assert.equal(system.props.length, 0);

    callerPot.dispose();
    callerSoil.dispose();
    callerMetal.dispose();
    callerWood.dispose();
    callerPotBody.dispose();
    callerPotRim.dispose();
});
