import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GreenhouseAudio, PROP_SFX_FILES } from '../audio.js';
import { createInteractiveFloorProps } from '../realism-props.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GREENHOUSE_DIR = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(GREENHOUSE_DIR, 'audio');

const EXPECTED_PROP_KEYS = [
    'propPotBump',
    'propPotClatter',
    'propShardScrape',
    'propCanClang',
    'propCanRoll',
    'propCrateThud',
    'propCrateTumble',
];

function createParam(initial = 0) {
    return {
        value: initial,
        calls: [],
        setValueAtTime(v, t) {
            this.value = v;
            this.calls.push({ fn: 'setValueAtTime', v, t });
        },
        linearRampToValueAtTime(v, t) {
            this.value = v;
            this.calls.push({ fn: 'linearRampToValueAtTime', v, t });
        },
        exponentialRampToValueAtTime(v, t) {
            this.value = v;
            this.calls.push({ fn: 'exponentialRampToValueAtTime', v, t });
        },
        setTargetAtTime(v, t, tc) {
            this.value = v;
            this.calls.push({ fn: 'setTargetAtTime', v, t, tc });
        },
    };
}

function createMockAudioContext() {
    const bufferSources = [];
    const oscillators = [];
    const filters = [];
    const gains = [];
    const panners = [];

    function makeNode(base) {
        base.connections = [];
        base.disconnected = false;
        base.connect = (dest) => {
            base.connections.push(dest);
            return dest;
        };
        base.disconnect = () => {
            base.disconnected = true;
        };
        return base;
    }

    const ctx = {
        state: 'running',
        currentTime: 1.0,
        sampleRate: 44100,
        destination: { kind: 'destination' },
        resume() { this.state = 'running'; return Promise.resolve(); },
        suspend() { this.state = 'suspended'; return Promise.resolve(); },
        createGain() {
            const node = makeNode({ kind: 'gain', gain: createParam(1) });
            gains.push(node);
            return node;
        },
        createBiquadFilter() {
            const node = makeNode({
                kind: 'filter',
                type: 'lowpass',
                frequency: createParam(1000),
                Q: createParam(1),
            });
            filters.push(node);
            return node;
        },
        createStereoPanner() {
            const node = makeNode({ kind: 'panner', pan: createParam(0) });
            panners.push(node);
            return node;
        },
        createBuffer(channels, length, sampleRate) {
            const data = Array.from({ length: channels }, () => new Float32Array(length));
            return {
                numberOfChannels: channels,
                length,
                sampleRate,
                duration: length / sampleRate,
                getChannelData: (ch) => data[ch],
            };
        },
        createBufferSource() {
            const node = makeNode({
                kind: 'bufferSource',
                buffer: null,
                loop: false,
                playbackRate: createParam(1),
                started: false,
                stopped: false,
                startArgs: null,
                stopArgs: null,
                onended: null,
                start(...args) {
                    this.started = true;
                    this.startArgs = args;
                },
                stop(...args) {
                    this.stopped = true;
                    this.stopArgs = args;
                },
            });
            bufferSources.push(node);
            return node;
        },
        createOscillator() {
            const node = makeNode({
                kind: 'oscillator',
                type: 'sine',
                frequency: createParam(440),
                started: false,
                stopped: false,
                onended: null,
                start() { this.started = true; },
                stop() { this.stopped = true; },
            });
            oscillators.push(node);
            return node;
        },
        async decodeAudioData(raw) {
            return { decodedBytes: raw.byteLength, duration: 0.7 };
        },
    };

    return { ctx, bufferSources, oscillators, filters, gains, panners };
}

function attachMockAudio(loadPropBuffers = true) {
    const audio = new GreenhouseAudio();
    const mock = createMockAudioContext();
    audio.ctx = mock.ctx;
    audio.masterGain = mock.ctx.createGain();
    audio.musicGain = mock.ctx.createGain();
    audio.ambienceGain = mock.ctx.createGain();
    audio.settings.enabled = true;

    if (loadPropBuffers) {
        for (const key of EXPECTED_PROP_KEYS) {
            audio.buffers[key] = { name: key, duration: 0.75 };
        }
    }
    return { audio, mock };
}

function hasValidMp3Header(buf) {
    if (buf.length < 4) return false;
    // ID3v2 tag header ("ID3")
    if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true;
    // Raw MPEG audio frame sync (11 set bits: 0xFF followed by 0xE0 mask)
    if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true;
    return false;
}

test('all 7 ElevenLabs prop MP3 files exist, are valid non-empty MP3s, and match PROP_SFX_FILES', () => {
    assert.deepEqual(Object.keys(PROP_SFX_FILES).sort(), [...EXPECTED_PROP_KEYS].sort());

    const mappedFiles = new Set();
    for (const [key, relPath] of Object.entries(PROP_SFX_FILES)) {
        assert.match(relPath, /^audio\/prop-[a-z-]+\.mp3$/, `${key} path should match audio/prop-*.mp3`);
        const fullPath = path.join(GREENHOUSE_DIR, relPath);
        assert.equal(fs.existsSync(fullPath), true, `Missing MP3 asset for ${key}: ${fullPath}`);

        const stat = fs.statSync(fullPath);
        assert(stat.size > 2048, `${relPath} is suspiciously small (${stat.size} bytes)`);

        const bytes = fs.readFileSync(fullPath);
        assert.equal(hasValidMp3Header(bytes), true, `${relPath} does not have a valid ID3/MPEG MP3 header`);
        mappedFiles.add(path.basename(relPath));
    }

    const diskPropFiles = fs.readdirSync(AUDIO_DIR).filter(f => /^prop-.*\.mp3$/.test(f));
    assert.deepEqual([...mappedFiles].sort(), diskPropFiles.sort(), 'Every prop-*.mp3 on disk must be mapped in PROP_SFX_FILES');
});

test('playPropImpact selects the right ElevenLabs clip across ceramic, shard, metal, and wood contexts', () => {
    const { audio, mock } = attachMockAudio(true);

    const trigger = (kind, speed, pan, detail, dt = 0.5) => {
        mock.ctx.currentTime += dt;
        const prevCount = mock.bufferSources.length;
        const played = audio.playPropImpact(kind, speed, pan, detail);
        assert.equal(played, true, `expected playPropImpact(${kind}, ${speed}) to play`);
        assert.equal(mock.bufferSources.length, prevCount + 1, 'expected exactly one sampled BufferSource');
        const src = mock.bufferSources[mock.bufferSources.length - 1];
        const filter = src.connections[0];
        const gain = filter.connections[0];
        const panner = gain.connections[0];
        return { src, filter, gain, panner, clip: src.buffer.name };
    };

    // 1. Shard via detail.propKind and via 3-arg kind='shard'
    assert.equal(trigger('ceramic', 0.6, 0, { propKind: 'shard', hitKind: 'kick' }).clip, 'propShardScrape');
    assert.equal(trigger('shard', 0.4, 0, null).clip, 'propShardScrape');

    // 2. Ceramic: gentle bump/floor -> propPotBump; high-speed / prop / topple -> propPotClatter
    assert.equal(trigger('ceramic', 0.4, 0, { propKind: 'ceramic', hitKind: 'floor' }).clip, 'propPotBump');
    assert.equal(trigger('ceramic', 0.45, 0, null).clip, 'propPotBump');
    assert.equal(trigger('ceramic', 1.1, 0, null).clip, 'propPotClatter');
    assert.equal(trigger('ceramic', 0.5, 0, { propKind: 'ceramic', hitKind: 'prop' }).clip, 'propPotClatter');
    assert.equal(trigger('ceramic', 0.5, 0, { propKind: 'ceramic', hitKind: 'topple' }).clip, 'propPotClatter');

    // Rapid cascade alternation (< 280ms apart): clatter -> bump -> clatter
    const hit1 = trigger('ceramic', 1.2, -0.3, { propKind: 'ceramic', hitKind: 'topple' }, 0.6);
    const hit2 = trigger('ceramic', 1.1, 0.2, { propKind: 'ceramic', hitKind: 'topple' }, 0.08);
    const hit3 = trigger('ceramic', 1.0, 0.4, { propKind: 'ceramic', hitKind: 'prop' }, 0.08);
    assert.equal(hit1.clip, 'propPotClatter');
    assert.equal(hit2.clip, 'propPotBump');
    assert.equal(hit3.clip, 'propPotClatter');

    // 3. Metal: firm kick / wall / high speed -> propCanClang; gentle floor/settle -> propCanRoll
    assert.equal(trigger('metal', 0.5, 0, { propKind: 'metal', hitKind: 'kick' }).clip, 'propCanClang');
    assert.equal(trigger('metal', 0.4, 0, { propKind: 'metal', hitKind: 'wall' }).clip, 'propCanClang');
    assert.equal(trigger('metal', 0.95, 0, { propKind: 'metal', hitKind: 'floor' }).clip, 'propCanClang');
    assert.equal(trigger('metal', 0.45, 0, { propKind: 'metal', hitKind: 'floor' }).clip, 'propCanRoll');
    assert.equal(trigger('metal', 0.4, 0, null).clip, 'propCanRoll');

    // 4. Wood: drop / topple / high-speed floor -> propCrateTumble; kick / gentle bump -> propCrateThud
    assert.equal(trigger('wood', 0.5, 0, { propKind: 'wood', hitKind: 'drop' }).clip, 'propCrateTumble');
    assert.equal(trigger('wood', 0.9, 0, { propKind: 'wood', hitKind: 'floor' }).clip, 'propCrateTumble');
    assert.equal(trigger('wood', 0.45, 0, { propKind: 'wood', hitKind: 'floor' }).clip, 'propCrateThud');
    assert.equal(trigger('wood', 1.2, 0, { propKind: 'wood', hitKind: 'kick' }).clip, 'propCrateThud');
    assert.equal(trigger('wood', 0.9, 0, null).clip, 'propCrateThud');

    // No synth oscillators should have been created while buffers are loaded
    assert.equal(mock.oscillators.length, 0);
});

test('playPropImpact applies stereo panning, velocity lowpass, gain scaling, playbackRate jitter, and voice cap', () => {
    const { audio, mock } = attachMockAudio(true);

    // Gentle bump on far left
    mock.ctx.currentTime = 2.0;
    assert.equal(audio.playPropImpact('ceramic', 0.2, -0.85, { propKind: 'ceramic', hitKind: 'floor' }), true);
    const softSrc = mock.bufferSources[0];
    const softFilter = softSrc.connections[0];
    const softGain = softFilter.connections[0];
    const softPanner = softGain.connections[0];

    // Firm kick on far right
    mock.ctx.currentTime = 3.0;
    assert.equal(audio.playPropImpact('ceramic', 2.4, 0.9, { propKind: 'ceramic', hitKind: 'floor' }), true);
    const hardSrc = mock.bufferSources[1];
    const hardFilter = hardSrc.connections[0];
    const hardGain = hardFilter.connections[0];
    const hardPanner = hardGain.connections[0];

    assert.equal(softPanner.pan.value, -0.85);
    assert.equal(hardPanner.pan.value, 0.9);
    assert.equal(softFilter.type, 'lowpass');
    assert.equal(hardFilter.type, 'lowpass');
    assert(softFilter.frequency.value >= 2599 && softFilter.frequency.value < 4000,
        `gentle bump lowpass should be warm near ~2600 Hz, got ${softFilter.frequency.value}`);
    assert(hardFilter.frequency.value > 11000 && hardFilter.frequency.value <= 14001,
        `firm impact lowpass should open near ~14000 Hz, got ${hardFilter.frequency.value}`);
    assert(hardGain.gain.value > softGain.gain.value,
        `firm impact gain (${hardGain.gain.value}) must exceed gentle nudge gain (${softGain.gain.value})`);
    assert(softSrc.playbackRate.value >= 0.93 && softSrc.playbackRate.value <= 1.08);
    assert(hardSrc.playbackRate.value >= 0.93 && hardSrc.playbackRate.value <= 1.08);

    // Rate-limiting: same-frame burst is suppressed
    assert.equal(audio.playPropImpact('ceramic', 1.2, 0, { propKind: 'ceramic', hitKind: 'topple' }), false);

    // Voice cap: fire 8 staggered impacts within 0.6s without invoking onended
    const { audio: capAudio, mock: capMock } = attachMockAudio(true);
    const spawned = [];
    for (let i = 0; i < 8; i++) {
        capMock.ctx.currentTime = 10.0 + i * 0.07;
        const ok = capAudio.playPropImpact('ceramic', 1.1, (i - 4) * 0.2, { propKind: 'ceramic', hitKind: 'topple' });
        assert.equal(ok, true, `staggered impact #${i} should play`);
        spawned.push(capMock.bufferSources[capMock.bufferSources.length - 1]);
        assert(capAudio._activePropVoices.length <= 6,
            `active prop voices must stay <= 6, got ${capAudio._activePropVoices.length}`);
    }
    assert.equal(capAudio._activePropVoices.length, 6);
    // The oldest 2 voices must have been evicted and stopped cleanly
    assert.equal(spawned[0].stopped, true, 'oldest voice #0 should be stopped when cap exceeded');
    assert.equal(spawned[1].stopped, true, 'oldest voice #1 should be stopped when cap exceeded');
    assert.equal(spawned[7].stopped, false, 'newest voice should still be playing');

    // Calling onended frees voice slot and disconnects panner
    const latestPanner = spawned[7].connections[0].connections[0].connections[0];
    spawned[7].onended();
    assert.equal(capAudio._activePropVoices.length, 5);
    assert.equal(latestPanner.disconnected, true);
});

test('playPropImpact falls back cleanly to Web Audio synth when MP3 buffers are unloaded and _loadAll fails soft', async () => {
    const { audio, mock } = attachMockAudio(false);

    mock.ctx.currentTime = 1.0;
    assert.equal(audio.playPropImpact('ceramic', 0.9, -0.2), true);
    mock.ctx.currentTime = 1.2;
    assert.equal(audio.playPropImpact('metal', 1.1, 0.3, { propKind: 'metal', hitKind: 'kick' }), true);
    mock.ctx.currentTime = 1.4;
    assert.equal(audio.playPropImpact('wood', 1.0, 0.1, { propKind: 'wood', hitKind: 'drop' }), true);
    mock.ctx.currentTime = 1.6;
    assert.equal(audio.playPropImpact('ceramic', 0.8, 0.0, { propKind: 'shard', hitKind: 'kick' }), true);

    // Synth creates multiple oscillators per impact
    assert(mock.oscillators.length >= 8, `expected oscillator synth fallback, got ${mock.oscillators.length}`);

    // Verify _loadAll fails soft on missing prop SFX clips without breaking beds/ready
    const prevFetch = globalThis.fetch;
    const prevWarn = console.warn;
    console.warn = () => {};
    globalThis.fetch = async (url) => {
        if (String(url).includes('bed-day.mp3')) {
            return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
        }
        return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    };
    try {
        const loaderAudio = new GreenhouseAudio();
        const loaderMock = createMockAudioContext();
        loaderAudio.ctx = loaderMock.ctx;
        loaderAudio.masterGain = loaderMock.ctx.createGain();
        loaderAudio.musicGain = loaderMock.ctx.createGain();
        loaderAudio.ambienceGain = loaderMock.ctx.createGain();
        await loaderAudio._loadAll();
        assert.equal(loaderAudio.ready, true, 'beds & ready must still succeed when prop MP3 fetches fail');
        assert.ok(loaderAudio.buffers.bedDay);
        assert.equal(loaderAudio.buffers.propPotBump, undefined);
    } finally {
        globalThis.fetch = prevFetch;
        console.warn = prevWarn;
    }
});

test('realism-props.js passes valid detail (propKind, hitKind) to onImpact without breaking 3-arg signature', (t) => {
    const scene = new THREE.Scene();
    const events = [];
    const detailRefs = new Set();

    const system = createInteractiveFloorProps(scene, {
        onImpact: (soundKind, speed, pan, detail) => {
            detailRefs.add(detail);
            events.push({
                soundKind,
                speed,
                pan,
                propKind: detail?.propKind,
                hitKind: detail?.hitKind,
            });
        },
    });
    t.after(() => system.dispose());

    const VALID_HIT_KINDS = new Set(['kick', 'topple', 'drop', 'floor', 'wall', 'bench', 'prop']);
    const VALID_PROP_KINDS = new Set(['ceramic', 'shard', 'metal', 'wood']);

    // 1. Kick a terracotta shard -> soundKind stays 'ceramic', detail.propKind === 'shard', hitKind === 'kick'
    const shard = system.props.find(p => p.subtype === 'shard');
    system.kickNearest({ x: shard.x - 0.02, z: shard.z }, { x: 1, z: 0 }, 1.5);
    assert(events.some(e => e.soundKind === 'ceramic' && e.propKind === 'shard' && e.hitKind === 'kick'),
        'kicking shard should emit ceramic soundKind with propKind=shard and hitKind=kick');

    // 2. Topple a nested terracotta pot stack -> emits 'topple' (plus subsequent 'floor'/'prop')
    const stack0 = system.props.filter(p => p.subtype === 'stack-pot' && p.variant === 'stack-0');
    const playerPos = new THREE.Vector3(stack0[0].x - 0.35, 1.6, stack0[0].z);
    const playerVel = new THREE.Vector3(2.4, 0, 0.2);
    const camRight = new THREE.Vector3(0, 0, 1);
    let now = 1000;
    system.update(playerPos, playerVel, 1 / 60, now, camRight);
    assert(events.some(e => e.soundKind === 'ceramic' && e.propKind === 'ceramic' && e.hitKind === 'topple'),
        'bumping pot stack should emit hitKind=topple');

    playerPos.set(0, 1.6, 3.5);
    playerVel.set(0, 0, 0);
    for (let f = 0; f < 120; f++) {
        now += 16.666;
        system.update(playerPos, playerVel, 1 / 60, now, camRight);
    }
    assert(events.some(e => e.soundKind === 'ceramic' && e.hitKind === 'floor'),
        'toppled pots landing should emit hitKind=floor');

    // 3. Push bottom crate out from under stacked top crate -> top crate lands with wood + 'drop'
    const crates = system.props.filter(p => p.subtype === 'crate');
    const bottom = crates[0];
    const cratePlayer = new THREE.Vector3(bottom.x - 0.62, 1.6, bottom.z);
    const crateVel = new THREE.Vector3(3.2, 0, 0.15);
    for (let f = 0; f < 14; f++) {
        cratePlayer.x += crateVel.x * (1 / 60);
        now += 16.666;
        system.update(cratePlayer, crateVel, 1 / 60, now, camRight);
    }
    for (let f = 0; f < 160; f++) {
        now += 16.666;
        system.update(playerPos, playerVel, 1 / 60, now, camRight);
    }
    assert(events.some(e => e.soundKind === 'wood' && e.propKind === 'wood' && e.hitKind === 'kick'),
        'bumped bottom crate should emit wood + kick');
    assert(events.some(e => e.soundKind === 'wood' && e.propKind === 'wood' && e.hitKind === 'drop'),
        'falling top crate should emit wood + drop');

    // 4. Wall collision -> hitKind === 'wall'
    const bounds = system.stats().bounds;
    const wallShard = system.props.filter(p => p.subtype === 'shard')[2];
    wallShard.x = bounds.maxX - wallShard.radius - 0.05;
    wallShard.z = -10;
    wallShard.vx = 2.4;
    wallShard.vz = 0;
    wallShard.sleeping = false;
    wallShard.lastImpactAt = -Infinity;
    for (let f = 0; f < 10; f++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
    }
    assert(events.some(e => e.propKind === 'shard' && e.hitKind === 'wall'),
        'wall bounce should emit hitKind=wall');

    // 5. Bench collision -> hitKind === 'bench'
    const can = system.props.find(p => p.subtype === 'watering-can');
    const legX = 3 - 0.89;
    const legZ = -4 + 1.36;
    can.x = legX - can.radius - 0.15;
    can.z = legZ;
    can.vx = 2.2;
    can.vz = 0;
    can.sleeping = false;
    can.lastImpactAt = -Infinity;
    for (let f = 0; f < 25; f++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
    }
    assert(events.some(e => e.soundKind === 'metal' && e.propKind === 'metal' && e.hitKind === 'bench'),
        'bench-leg hit should emit metal + bench');

    // 6. Pairwise prop collision -> hitKind === 'prop'
    const sA = system.props.filter(p => p.subtype === 'shard')[3];
    const sB = system.props.filter(p => p.subtype === 'shard')[4];
    sA.x = 0; sA.z = -12; sA.vx = 2.0; sA.vz = 0; sA.sleeping = false; sA.lastImpactAt = -Infinity;
    sB.x = 0.2; sB.z = -12; sB.vx = 0; sB.vz = 0; sB.sleeping = true; sB.lastImpactAt = -Infinity;
    for (let f = 0; f < 20; f++) {
        now += 16.666;
        system.update(null, null, 1 / 60, now, null);
    }
    assert(events.some(e => e.propKind === 'shard' && e.hitKind === 'prop'),
        'pairwise shard collision should emit propKind=shard + hitKind=prop');

    // 7. Every emitted event has valid 3-arg soundKind + valid detail + zero-alloc reused scratch object
    assert(events.length > 0);
    for (const ev of events) {
        assert(ev.soundKind === 'ceramic' || ev.soundKind === 'metal' || ev.soundKind === 'wood');
        assert(VALID_PROP_KINDS.has(ev.propKind), `unexpected propKind: ${ev.propKind}`);
        assert(VALID_HIT_KINDS.has(ev.hitKind), `unexpected hitKind: ${ev.hitKind}`);
        assert(ev.pan >= -1 && ev.pan <= 1);
    }
    assert.equal(detailRefs.size, 1, 'detail must reuse a single scratch object for zero per-frame allocations');
});
