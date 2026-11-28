// The greenhouse's ears. Two looping ambient beds (day birdsong, night
// crickets) crossfade with the same dayness value that drives the lighting, a
// scheduler drops occasional one-shots on top (owls at varying distance,
// nightbirds, a far-off animal, the odd cicada after dark; songbird phrases
// and a woodpecker while the sun is up), and a solo violin plays a short
// phrase every minute or so with long silences in between.
//
// Everything hangs off two user-facing buses — music and ambience — so the
// soundtrack and the forest can be balanced independently. Layout:
//
//   phrase/one-shot → [lowpass] → gain → pan ─┐
//                                             ├→ ambienceGain ─┐
//   beds (day/night, each with own gain) ─────┘                ├→ masterGain → out
//   violin phrases → envelope gain ───────────→ musicGain ─────┘
//
// The AudioContext is created on the first "enter the greenhouse" gesture
// (autoplay policy forbids earlier), and suspends while the tab is hidden —
// a to-do list has no business hooting at you from a background tab.

const SETTINGS_KEY = 'greenhouse-audio-settings';

const BED_FILES = { day: 'audio/bed-day.mp3', night: 'audio/bed-night.mp3' };
const VIOLIN_FILES = [
    'audio/violin-1.mp3', 'audio/violin-2.mp3', 'audio/violin-3.mp3',
    'audio/violin-4.mp3', 'audio/violin-5.mp3', 'audio/violin-6.mp3',
    'audio/violin-7.mp3', 'audio/violin-8.mp3', 'audio/violin-9.mp3',
    'audio/violin-10.mp3'
];
const ONESHOT_FILES = {
    owl: 'audio/owl-hoot.mp3',
    owl2: 'audio/owl-2.mp3',
    nightbird: 'audio/nightbird.mp3',
    animalCall: 'audio/animal-call.mp3',
    cicada: 'audio/cicada.mp3',
    frogs: 'audio/frogs.mp3',
    nightRustle: 'audio/night-rustle.mp3',
    distantHowl: 'audio/distant-howl.mp3',
    breezeSwell: 'audio/breeze-swell.mp3',
    songbird1: 'audio/songbird-1.mp3',
    songbird2: 'audio/songbird-2.mp3',
    chickadee: 'audio/chickadee.mp3',
    dove: 'audio/dove.mp3',
    crow: 'audio/crow.mp3',
    squirrel: 'audio/squirrel.mp3',
    woodpecker: 'audio/woodpecker.mp3'
};
const PROP_SFX_FILES = {
    propPotBump: 'audio/prop-pot-bump.mp3',
    propPotClatter: 'audio/prop-pot-clatter.mp3',
    propShardScrape: 'audio/prop-shard-scrape.mp3',
    propCanClang: 'audio/prop-can-clang.mp3',
    propCanRoll: 'audio/prop-can-roll.mp3',
    propCrateThud: 'audio/prop-crate-thud.mp3',
    propCrateTumble: 'audio/prop-crate-tumble.mp3'
};
const PROP_CLIP_GAIN = {
    propPotBump: 0.52,
    propPotClatter: 0.56,
    propShardScrape: 0.48,
    propCanClang: 0.48,
    propCanRoll: 0.44,
    propCrateThud: 0.58,
    propCrateTumble: 0.62
};

// Both bed files are normalised to the same integrated loudness (-32.5 LUFS,
// ffmpeg loudnorm-measured), so these are the actual mix: crickets a touch
// closer to the ear than daytime birdsong, which is how a still night feels.
const BED_LEVEL = { day: 0.32, night: 0.38 };

// Where along dayness the beds trade places. Matches the lighting's own idea
// of dusk (isNight flips at 0.4 elsewhere), with enough width that the swap
// is a slow tide rather than a switch.
const XFADE_LO = 0.3;
const XFADE_HI = 0.65;

const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const smoothstep = (lo, hi, x) => {
    const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
};

const DEFAULT_RAIN_INTENSITY = 0;
const RAIN_BODY_LEVEL = 0.24;
const RAIN_SHEEN_LEVEL = 0.11;
const IMPACT_MIN_SPEED = 0.06;
const IMPACT_COOLDOWN_MS = 50;
const IMPACT_GLOBAL_COOLDOWN_MS = 28;
const PROP_MAX_VOICES = 6;
const CERAMIC_ALTERNATE_WINDOW_MS = 280;
const PROP_LP_MIN_HZ = 2600;
const PROP_LP_MAX_HZ = 14000;
const THUNDER_COOLDOWN_S = 3.0;

function getStorage() {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch (e) {
        return null;
    }
}

function loadSettings() {
    try {
        const storage = getStorage();
        if (!storage) {
            return { enabled: true, music: 0.45, ambience: 0.7 };
        }
        const s = JSON.parse(storage.getItem(SETTINGS_KEY));
        if (s && typeof s === 'object') {
            return {
                enabled: s.enabled !== false,
                music: Number.isFinite(s.music) ? Math.min(1, Math.max(0, s.music)) : 0.45,
                ambience: Number.isFinite(s.ambience) ? Math.min(1, Math.max(0, s.ambience)) : 0.7
            };
        }
    } catch (e) { /* corrupted settings are not worth surfacing; fall through */ }
    return { enabled: true, music: 0.45, ambience: 0.7 };
}

class GreenhouseAudio {
    constructor() {
        this.settings = loadSettings();
        this.ctx = null;
        this.ready = false;       // buffers decoded, beds running
        this.buffers = {};        // name → AudioBuffer (missing on decode failure)
        this.beds = null;         // { day: {src,gain}, night: {...} }
        this.events = [];         // one-shot scheduler entries
        this.music = { nextAt: 0, playingUntil: 0, lastIndex: -1 };
        this.lastDayness = 1;
        this._bedTargets = { day: -1, night: -1 };
        this.rainIntensity = DEFAULT_RAIN_INTENSITY;
        this.snowIntensity = 0;
        this.windSpeed = 0;
        this._rainTarget = -1;
        this._windTarget = -1;
        this._noiseBuffer = null;
        this._rainBed = null;
        this._windBed = null;
        this._nextRainTapAt = 0;
        this._lastThunderAt = -Infinity;
        this._lastImpactAt = { global: -Infinity, metal: -Infinity, ceramic: -Infinity, shard: -Infinity, wood: -Infinity };
        this._lastCeramicClip = null;
        this._lastCeramicAt = -Infinity;
        this._activePropVoices = [];

        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
            document.addEventListener('visibilitychange', () => {
                if (!this.ctx) return;
                if (document.hidden) {
                    this.ctx.suspend();
                } else if (this.settings.enabled) {
                    this.ctx.resume();
                }
            });
        }
    }

    // Idempotent; must be called from a user gesture. Returns immediately —
    // decoding happens in the background and the beds start when it's done.
    init() {
        const docHidden = typeof document !== 'undefined' && !!document.hidden;
        if (this.ctx) {
            // Later gestures double as resume() opportunities: Safari in
            // particular likes to hand out contexts already suspended.
            if (this.settings.enabled && this.ctx.state === 'suspended' && !docHidden) {
                this.ctx.resume();
            }
            return;
        }
        const globalObj = typeof window !== 'undefined' ? window : globalThis;
        const AC = globalObj.AudioContext || globalObj.webkitAudioContext;
        if (!AC) return; // no WebAudio, no sound — the app works fine silent

        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.settings.enabled ? 1 : 0;
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.settings.music;
        this.musicGain.connect(this.masterGain);

        this.ambienceGain = this.ctx.createGain();
        this.ambienceGain.gain.value = this.settings.ambience;
        this.ambienceGain.connect(this.masterGain);

        this._startRainAmbience();
        this._startWindAmbience();
        this._loadAll();
    }

    _ensureNoiseBuffer() {
        if (this._noiseBuffer || !this.ctx) return this._noiseBuffer;
        const sampleRate = this.ctx.sampleRate || 44100;
        const length = Math.max(1024, Math.floor(sampleRate * 3));
        const buffer = this.ctx.createBuffer(2, length, sampleRate);
        const fade = Math.min(2048, Math.floor(length * 0.05));
        for (let ch = 0; ch < 2; ch++) {
            const data = buffer.getChannelData(ch);
            let b0 = 0, b1 = 0, b2 = 0;
            for (let i = 0; i < length; i++) {
                const white = Math.random() * 2 - 1;
                // Gentle pink-tinted noise so rain on glass sounds warm rather than harsh hiss.
                b0 = 0.997 * b0 + white * 0.029;
                b1 = 0.985 * b1 + white * 0.032;
                b2 = 0.950 * b2 + white * 0.048;
                data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.45));
            }
            // Crossfade loop seam so looping never clicks.
            for (let i = 0; i < fade; i++) {
                const w = i / fade;
                const tailIdx = length - fade + i;
                data[i] = data[i] * w + data[tailIdx] * (1 - w);
            }
        }
        this._noiseBuffer = buffer;
        return buffer;
    }

    _createPanner(panValue) {
        const pan = Math.max(-1, Math.min(1, Number.isFinite(panValue) ? panValue : 0));
        if (typeof this.ctx.createStereoPanner === 'function') {
            const panner = this.ctx.createStereoPanner();
            panner.pan.value = pan;
            return panner;
        }
        const pass = this.ctx.createGain();
        pass.gain.value = 1;
        return pass;
    }

    _startRainAmbience() {
        if (!this.ctx || this._rainBed) return;
        const buf = this._ensureNoiseBuffer();
        if (!buf) return;

        const rainGain = this.ctx.createGain();
        const level = this._rainTargetLevel(this.rainIntensity);
        rainGain.gain.value = level;
        rainGain.connect(this.ambienceGain);
        this._rainTarget = level;

        // Dual-band stereo rain-on-glass: warm muffled body + airy glass drizzle sheen.
        const bodySrc = this.ctx.createBufferSource();
        bodySrc.buffer = buf;
        bodySrc.loop = true;
        const bodyFilter = this.ctx.createBiquadFilter();
        bodyFilter.type = 'bandpass';
        bodyFilter.frequency.value = 920;
        bodyFilter.Q.value = 0.65;
        const bodyGain = this.ctx.createGain();
        bodyGain.gain.value = RAIN_BODY_LEVEL;
        bodySrc.connect(bodyFilter).connect(bodyGain).connect(rainGain);

        const sheenSrc = this.ctx.createBufferSource();
        sheenSrc.buffer = buf;
        sheenSrc.loop = true;
        const sheenFilter = this.ctx.createBiquadFilter();
        sheenFilter.type = 'bandpass';
        sheenFilter.frequency.value = 3350;
        sheenFilter.Q.value = 0.85;
        const sheenGain = this.ctx.createGain();
        sheenGain.gain.value = RAIN_SHEEN_LEVEL;
        sheenSrc.connect(sheenFilter).connect(sheenGain).connect(rainGain);

        const dur = buf.duration || 3;
        bodySrc.start(0, Math.random() * dur);
        sheenSrc.start(0, (Math.random() * dur + dur * 0.37) % dur);

        this._rainBed = { rainGain, bodySrc, sheenSrc, bodyFilter, sheenFilter };
        this._nextRainTapAt = this.ctx.currentTime + rand(0.15, 0.55);
    }

    _startWindAmbience() {
        if (!this.ctx || this._windBed) return;
        const buf = this._ensureNoiseBuffer();
        if (!buf) return;

        const windGain = this.ctx.createGain();
        const level = this._windTargetLevel(this.snowIntensity, this.windSpeed);
        windGain.gain.value = level;
        windGain.connect(this.ambienceGain);
        this._windTarget = level;

        const windSrc = this.ctx.createBufferSource();
        windSrc.buffer = buf;
        windSrc.loop = true;

        // Soft airy winter wind whisper through eaves & glass panes.
        const windFilter = this.ctx.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.frequency.value = 390;
        windFilter.Q.value = 1.65;

        windSrc.connect(windFilter).connect(windGain);
        const dur = buf.duration || 3;
        windSrc.start(0, (Math.random() * dur + dur * 0.61) % dur);

        this._windBed = { windGain, windSrc, windFilter };
    }

    _windTargetLevel(snowIntensity, windSpeed) {
        const snowAmt = snowIntensity > 0.01 ? snowIntensity : 0;
        const windNorm = Math.min(1, Math.max(0, (windSpeed || 0) / 45));
        const snowWhisper = snowAmt > 0 ? snowAmt * (0.075 + windNorm * 0.085) : 0;
        const galeWhisper = windSpeed > 32 ? Math.min(0.06, ((windSpeed - 32) / 35) * 0.06) : 0;
        const total = Math.max(snowWhisper, galeWhisper);
        return total <= 0.004 ? 0 : total;
    }

    _rainTargetLevel(intensity) {
        if (intensity <= 0.005) return 0;
        return Math.pow(intensity, 1.15);
    }

    _playGlassRainTap(now) {
        if (!this.ctx || !this.settings.enabled || this.rainIntensity <= 0.06) return;
        const ctx = this.ctx;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const baseHz = rand(1850, 4100);
        osc.frequency.setValueAtTime(baseHz, now);
        osc.frequency.exponentialRampToValueAtTime(baseHz * 0.62, now + 0.022);

        const env = ctx.createGain();
        const peak = rand(0.006, 0.022) * this.rainIntensity;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(peak, now + 0.003);
        env.gain.exponentialRampToValueAtTime(0.0001, now + rand(0.016, 0.032));

        const panner = this._createPanner(rand(-0.82, 0.82));
        osc.connect(env).connect(panner).connect(this.ambienceGain);
        osc.start(now);
        osc.stop(now + 0.038);
        osc.onended = () => { try { panner.disconnect(); } catch (e) { /* already gone */ } };
    }

    setRainIntensity(v) {
        if (!Number.isFinite(v)) return this.rainIntensity;
        this.rainIntensity = Math.min(1, Math.max(0, v));
        if (this.ctx && this._rainBed) {
            const target = this._rainTargetLevel(this.rainIntensity);
            if (Math.abs(this._rainTarget - target) > 0.004 || (target === 0 && this._rainTarget !== 0)) {
                this._rainTarget = target;
                this._rainBed.rainGain.gain.setTargetAtTime(target, this.ctx.currentTime, target === 0 ? 0.25 : 0.35);
            }
        }
        return this.rainIntensity;
    }

    // Unified weather ambience control (rain on glass + winter wind whisper).
    setWeatherAudio(wx = {}) {
        if (!wx || typeof wx !== 'object') {
            return { rainIntensity: this.rainIntensity, snowIntensity: this.snowIntensity, windSpeed: this.windSpeed };
        }
        if (Number.isFinite(wx.rainIntensity)) {
            this.setRainIntensity(wx.rainIntensity);
        }
        if (Number.isFinite(wx.snowIntensity)) {
            this.snowIntensity = Math.min(1, Math.max(0, wx.snowIntensity));
        }
        const rawWind = Number.isFinite(wx.windSpeed) ? wx.windSpeed : wx.windSpeedKmh;
        if (Number.isFinite(rawWind)) {
            this.windSpeed = Math.min(160, Math.max(0, rawWind));
        }
        if (this.ctx && this._windBed) {
            const target = this._windTargetLevel(this.snowIntensity, this.windSpeed);
            if (Math.abs(this._windTarget - target) > 0.003 || (target === 0 && this._windTarget !== 0)) {
                this._windTarget = target;
                this._windBed.windGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.55);
            }
            const windNorm = Math.min(1, Math.max(0, this.windSpeed / 45));
            this._windBed.windFilter.frequency.setTargetAtTime(340 + windNorm * 260, this.ctx.currentTime, 0.65);
        }
        return { rainIntensity: this.rainIntensity, snowIntensity: this.snowIntensity, windSpeed: this.windSpeed };
    }

    // Subtle distant low-passed rolling thunder rumble routed through ambienceGain (zero assets).
    playThunder(intensity = 0.7) {
        if (!this.ctx || !this.settings.enabled || this.ctx.state !== 'running') return false;
        const buf = this._ensureNoiseBuffer();
        if (!buf) return false;

        const ctx = this.ctx;
        const now = ctx.currentTime;
        if (now - this._lastThunderAt < THUNDER_COOLDOWN_S) return false;
        this._lastThunderAt = now;

        const level = Math.min(1.0, Math.max(0.15, Number.isFinite(intensity) ? intensity : 0.7));
        const duration = rand(3.2, 4.4);
        const panner = this._createPanner(rand(-0.55, 0.55));
        panner.connect(this.ambienceGain);

        // Deep distant rolling lowpass thunder bed.
        const rumbleSrc = ctx.createBufferSource();
        rumbleSrc.buffer = buf;
        rumbleSrc.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 1.4;
        lp.frequency.setValueAtTime(145, now);
        lp.frequency.exponentialRampToValueAtTime(64, now + duration);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.28 * level, now + 0.22);
        env.gain.linearRampToValueAtTime(0.14 * level, now + 0.85);
        env.gain.linearRampToValueAtTime(0.21 * level, now + 1.35);
        env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        rumbleSrc.connect(lp).connect(env).connect(panner);
        rumbleSrc.start(now, Math.random() * Math.max(0.1, (buf.duration || 3) * 0.5));
        rumbleSrc.stop(now + duration + 0.06);
        rumbleSrc.onended = () => { try { panner.disconnect(); } catch (e) { /* already gone */ } };

        // Restrained muffled low-mid initial pressure swell.
        const crackSrc = ctx.createBufferSource();
        crackSrc.buffer = buf;
        crackSrc.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 0.9;
        bp.frequency.setValueAtTime(260, now);
        bp.frequency.exponentialRampToValueAtTime(105, now + 0.65);

        const cEnv = ctx.createGain();
        cEnv.gain.setValueAtTime(0.0001, now);
        cEnv.gain.linearRampToValueAtTime(0.12 * level, now + 0.06);
        cEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);

        crackSrc.connect(bp).connect(cEnv).connect(panner);
        crackSrc.start(now, Math.random() * Math.max(0.1, (buf.duration || 3) * 0.5));
        crackSrc.stop(now + 0.74);

        return true;
    }

    // Crisp organic water-pouring/sprinkling burst when tending a plant.
    playWatering(intensity = 1) {
        if (!this.ctx || !this.settings.enabled || this.ctx.state !== 'running') return false;
        const buf = this._ensureNoiseBuffer();
        if (!buf) return false;

        const ctx = this.ctx;
        const now = ctx.currentTime;
        const level = Math.min(1.5, Math.max(0.2, Number.isFinite(intensity) ? intensity : 1));
        const duration = 1.05;

        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.35;
        filter.frequency.setValueAtTime(2250, now);
        filter.frequency.exponentialRampToValueAtTime(1180, now + duration);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.16 * level, now + 0.07);
        env.gain.setValueAtTime(0.14 * level, now + 0.62);
        env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        const panner = this._createPanner(rand(-0.18, 0.18));
        src.connect(filter).connect(env).connect(panner).connect(this.ambienceGain);
        src.start(now, Math.random() * Math.max(0.1, (buf.duration || 3) - duration));
        src.stop(now + duration + 0.04);
        src.onended = () => { try { panner.disconnect(); } catch (e) { /* already gone */ } };

        // Subtle staggered water droplets hitting damp soil & terracotta rim.
        const dropCount = 7;
        for (let i = 0; i < dropCount; i++) {
            const t0 = now + 0.05 + i * 0.11 + rand(0, 0.06);
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            const f0 = rand(680, 1380);
            osc.frequency.setValueAtTime(f0, t0);
            osc.frequency.exponentialRampToValueAtTime(f0 * 1.48, t0 + 0.036);

            const dEnv = ctx.createGain();
            dEnv.gain.setValueAtTime(0.0001, t0);
            dEnv.gain.linearRampToValueAtTime(rand(0.022, 0.045) * level, t0 + 0.004);
            dEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.048);

            const dPan = this._createPanner(rand(-0.25, 0.25));
            osc.connect(dEnv).connect(dPan).connect(this.ambienceGain);
            osc.start(t0);
            osc.stop(t0 + 0.055);
            osc.onended = () => { try { dPan.disconnect(); } catch (e) { /* already gone */ } };
        }
        return true;
    }

    _prunePropVoices(now) {
        for (let i = this._activePropVoices.length - 1; i >= 0; i--) {
            const v = this._activePropVoices[i];
            if (v.ended || now >= v.endsAt) {
                v.ended = true;
                v.disconnect();
                this._activePropVoices.splice(i, 1);
            }
        }
    }

    _evictOldestPropVoice(now) {
        while (this._activePropVoices.length >= PROP_MAX_VOICES) {
            const oldest = this._activePropVoices.shift();
            if (!oldest || oldest.ended) continue;
            oldest.ended = true;
            oldest.stop(now);
            oldest.disconnect();
        }
    }

    _selectPropClip(kind, spd, detail, nowMs) {
        const propKind = detail && typeof detail.propKind === 'string' ? detail.propKind : null;
        const hitKind = detail && typeof detail.hitKind === 'string' ? detail.hitKind : null;

        if (propKind === 'shard' || kind === 'shard') {
            return this.buffers.propShardScrape ? 'propShardScrape' : null;
        }
        if (kind === 'metal' || propKind === 'metal') {
            const wantClang = spd >= 0.8 || hitKind === 'kick' || hitKind === 'wall';
            const primary = wantClang ? 'propCanClang' : 'propCanRoll';
            const secondary = wantClang ? 'propCanRoll' : 'propCanClang';
            if (this.buffers[primary]) return primary;
            if (this.buffers[secondary]) return secondary;
            return null;
        }
        if (kind === 'wood' || propKind === 'wood') {
            const wantTumble = hitKind === 'drop' || hitKind === 'topple' || (hitKind === 'floor' && spd >= 0.75);
            const primary = wantTumble ? 'propCrateTumble' : 'propCrateThud';
            const secondary = wantTumble ? 'propCrateThud' : 'propCrateTumble';
            if (this.buffers[primary]) return primary;
            if (this.buffers[secondary]) return secondary;
            return null;
        }

        // Ceramic (terracotta pots): prefer clatter on firm/cascade/prop hits and bump on
        // gentle nudges/settles, alternating within rapid cascades so knocks stay organic.
        const wantClatter = spd >= 0.85 || hitKind === 'prop' || hitKind === 'topple';
        let chosen = null;
        if (wantClatter) {
            if (
                this.buffers.propPotClatter
                && this.buffers.propPotBump
                && this._lastCeramicClip === 'propPotClatter'
                && (nowMs - this._lastCeramicAt) < CERAMIC_ALTERNATE_WINDOW_MS
            ) {
                chosen = 'propPotBump';
            } else if (this.buffers.propPotClatter) {
                chosen = 'propPotClatter';
            } else if (this.buffers.propPotBump) {
                chosen = 'propPotBump';
            }
        } else if (this.buffers.propPotBump) {
            chosen = 'propPotBump';
        } else if (this.buffers.propPotClatter) {
            chosen = 'propPotClatter';
        }

        if (chosen) {
            this._lastCeramicClip = chosen;
            this._lastCeramicAt = nowMs;
        }
        return chosen;
    }

    // Plays recorded ElevenLabs prop foley when decoded (with velocity-scaled gain,
    // lowpass warmth, subtle playbackRate jitter, stereo panning, and voice capping),
    // falling back seamlessly to Web Audio synth before buffers finish decoding.
    playPropImpact(kind = 'ceramic', speed = 0.5, pan = 0, detail = null) {
        if (!this.ctx || !this.settings.enabled || this.ctx.state !== 'running') return false;
        const spd = Number.isFinite(speed) ? Math.abs(speed) : 0;
        if (spd < IMPACT_MIN_SPEED) return false;

        const isShard = (detail && detail.propKind === 'shard') || kind === 'shard';
        const bucket = isShard ? 'shard' : (kind === 'metal' ? 'metal' : (kind === 'wood' ? 'wood' : 'ceramic'));
        const nowMs = this.ctx.currentTime * 1000;
        if (nowMs - this._lastImpactAt.global < IMPACT_GLOBAL_COOLDOWN_MS) return false;
        if (nowMs - this._lastImpactAt[bucket] < IMPACT_COOLDOWN_MS) return false;
        this._lastImpactAt.global = nowMs;
        this._lastImpactAt[bucket] = nowMs;

        const ctx = this.ctx;
        const now = ctx.currentTime;
        const strength = Math.min(1, Math.max(0.06, (spd - IMPACT_MIN_SPEED) / 2.4));

        this._prunePropVoices(now);
        this._evictOldestPropVoice(now);

        const clipName = this._selectPropClip(kind, spd, detail, nowMs);
        const sampleBuf = clipName ? this.buffers[clipName] : null;
        if (sampleBuf) {
            const src = ctx.createBufferSource();
            src.buffer = sampleBuf;
            const rate = rand(0.93, 1.08);
            if (src.playbackRate) src.playbackRate.value = rate;

            // Gentle nudges stay warm (~2600 Hz); firm kicks/topples open to full brightness (~14000 Hz).
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            const lpT = Math.min(1, Math.max(0, (strength - 0.06) / 0.94));
            lp.frequency.value = PROP_LP_MIN_HZ * Math.pow(PROP_LP_MAX_HZ / PROP_LP_MIN_HZ, lpT);
            lp.Q.value = 0.65;

            const baseGain = PROP_CLIP_GAIN[clipName] ?? 0.50;
            const gainCurve = Math.pow(strength, 0.75);
            const outGain = ctx.createGain();
            outGain.gain.value = baseGain * (0.24 + 0.76 * gainCurve);

            const panner = this._createPanner(pan);
            src.connect(lp).connect(outGain).connect(panner).connect(this.ambienceGain);

            const estDur = ((sampleBuf.duration || 0.8) / rate) + 0.05;
            const voice = {
                clipName,
                startedAt: now,
                endsAt: now + estDur,
                ended: false,
                stop: (t) => {
                    try {
                        if (outGain.gain && typeof outGain.gain.setTargetAtTime === 'function') {
                            outGain.gain.setTargetAtTime(0.0001, t, 0.006);
                        }
                        src.stop(t + 0.02);
                    } catch (e) { /* already stopped */ }
                },
                disconnect: () => {
                    try { panner.disconnect(); } catch (e) { /* already gone */ }
                }
            };
            this._activePropVoices.push(voice);

            src.onended = () => {
                if (voice.ended) return;
                voice.ended = true;
                const idx = this._activePropVoices.indexOf(voice);
                if (idx !== -1) this._activePropVoices.splice(idx, 1);
                voice.disconnect();
            };
            src.start(now);
            return true;
        }

        // Seamless Web Audio procedural synth fallback when MP3 buffers are not yet decoded.
        const synthBucket = bucket === 'shard' ? 'ceramic' : bucket;
        const panner = this._createPanner(pan);
        panner.connect(this.ambienceGain);

        const outGain = ctx.createGain();
        outGain.gain.value = (synthBucket === 'metal' ? 0.24 : (synthBucket === 'wood' ? 0.26 : 0.20)) * strength;
        outGain.connect(panner);

        const detune = rand(0.93, 1.07) * (bucket === 'shard' ? 1.32 : 1);
        const partials = synthBucket === 'metal'
            ? [
                { freq: 418 * detune, type: 'triangle', gain: 0.55, decay: 0.24 + strength * 0.14, drop: 0.96 },
                { freq: 792 * detune, type: 'sine', gain: 0.36, decay: 0.18 + strength * 0.11, drop: 0.96 },
                { freq: 1385 * detune, type: 'sine', gain: 0.22, decay: 0.11 + strength * 0.08, drop: 0.96 },
            ]
            : synthBucket === 'wood'
                ? [
                    { freq: 142 * detune, type: 'triangle', gain: 0.68, decay: 0.105 + strength * 0.055, drop: 0.80 },
                    { freq: 295 * detune, type: 'sine', gain: 0.38, decay: 0.068 + strength * 0.035, drop: 0.86 },
                    { freq: 540 * detune, type: 'sine', gain: 0.16, decay: 0.038 + strength * 0.020, drop: 0.90 },
                ]
                : [
                    { freq: 675 * detune, type: 'triangle', gain: 0.58, decay: 0.085 + strength * 0.045, drop: 0.96 },
                    { freq: 1490 * detune, type: 'sine', gain: 0.34, decay: 0.055 + strength * 0.035, drop: 0.96 },
                ];

        const oscList = [];
        let longestOsc = null;
        let maxDecay = 0;
        for (const p of partials) {
            const osc = ctx.createOscillator();
            osc.type = p.type;
            osc.frequency.setValueAtTime(p.freq, now);
            osc.frequency.exponentialRampToValueAtTime(p.freq * p.drop, now + p.decay);

            const env = ctx.createGain();
            env.gain.setValueAtTime(0.0001, now);
            env.gain.linearRampToValueAtTime(p.gain, now + 0.0025);
            env.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

            osc.connect(env).connect(outGain);
            osc.start(now);
            osc.stop(now + p.decay + 0.015);
            oscList.push(osc);
            if (p.decay >= maxDecay) {
                maxDecay = p.decay;
                longestOsc = osc;
            }
        }

        // Crisp strike/scrape/scuff transient from noise buffer.
        let nSrc = null;
        const buf = this._ensureNoiseBuffer();
        if (buf) {
            nSrc = ctx.createBufferSource();
            nSrc.buffer = buf;
            const nFilter = ctx.createBiquadFilter();
            nFilter.type = synthBucket === 'metal' ? 'highpass' : 'bandpass';
            nFilter.frequency.value = synthBucket === 'metal' ? 2350 : (synthBucket === 'wood' ? 480 : 1650);
            nFilter.Q.value = synthBucket === 'metal' ? 0.7 : (synthBucket === 'wood' ? 1.35 : 1.8);

            const nDur = synthBucket === 'metal'
                ? 0.032
                : (synthBucket === 'wood' ? (0.052 + strength * 0.035) : (0.045 + strength * 0.03));
            const nEnv = ctx.createGain();
            nEnv.gain.setValueAtTime(0.0001, now);
            nEnv.gain.linearRampToValueAtTime(synthBucket === 'metal' ? 0.42 : (synthBucket === 'wood' ? 0.48 : 0.36), now + 0.0025);
            nEnv.gain.exponentialRampToValueAtTime(0.0001, now + nDur);

            nSrc.connect(nFilter).connect(nEnv).connect(outGain);
            nSrc.start(now, Math.random() * Math.max(0.1, (buf.duration || 3) - nDur));
            nSrc.stop(now + nDur + 0.01);
        }

        const voice = {
            clipName: null,
            startedAt: now,
            endsAt: now + maxDecay + 0.03,
            ended: false,
            stop: (t) => {
                for (const o of oscList) {
                    try { o.stop(t); } catch (e) { /* already stopped */ }
                }
                if (nSrc) {
                    try { nSrc.stop(t); } catch (e) { /* already stopped */ }
                }
            },
            disconnect: () => {
                try { panner.disconnect(); } catch (e) { /* already gone */ }
            }
        };
        this._activePropVoices.push(voice);

        if (longestOsc) {
            longestOsc.onended = () => {
                if (voice.ended) return;
                voice.ended = true;
                const idx = this._activePropVoices.indexOf(voice);
                if (idx !== -1) this._activePropVoices.splice(idx, 1);
                voice.disconnect();
            };
        }
        return true;
    }

    async _loadAll() {
        const entries = [
            ['bedDay', BED_FILES.day], ['bedNight', BED_FILES.night],
            ...VIOLIN_FILES.map((f, i) => [`violin${i}`, f]),
            ...Object.entries(ONESHOT_FILES),
            ...Object.entries(PROP_SFX_FILES)
        ];
        await Promise.all(entries.map(async ([name, url]) => {
            try {
                const res = await fetch(url);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const raw = await res.arrayBuffer();
                this.buffers[name] = await this.ctx.decodeAudioData(raw);
            } catch (e) {
                // A missing clip silences that one sound, nothing else.
                console.warn(`greenhouse audio: could not load ${url}`, e);
            }
        }));
        if (!this.buffers.bedDay && !this.buffers.bedNight) return; // nothing to run

        this._startBeds();
        this._scheduleEvents();
        // First violin phrase comes soon after entering, so the player learns
        // the soundtrack exists; after that the between-phrase gaps take over.
        this.music.nextAt = this.ctx.currentTime + rand(4, 10);
        this.ready = true;
    }

    _startBeds() {
        this.beds = {};
        for (const key of ['day', 'night']) {
            const buf = this.buffers[key === 'day' ? 'bedDay' : 'bedNight'];
            if (!buf) continue;
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            const gain = this.ctx.createGain();
            gain.gain.value = 0; // update() fades in the right one for the hour
            src.connect(gain).connect(this.ambienceGain);
            // Staggered start offsets so the two beds don't share loop seams.
            src.start(0, Math.random() * buf.duration);
            this.beds[key] = { src, gain };
        }
    }

    // One entry per creature. `when` gates on the dayness at fire time, so an
    // owl due at 6pm simply waits for dusk: if the gate is closed the entry is
    // pushed back a little and tried again rather than skipped for a full gap.
    _scheduleEvents() {
        const t = this.ctx.currentTime;
        const night = d => d < 0.35;
        const day = d => d > 0.55;
        const always = () => true;
        const pick = (...names) => names[Math.floor(Math.random() * names.length)];
        this.events = [
            // The owl's distance is rolled fresh every call — see _playOwl.
            { name: 'owl', when: night, gapLo: 30, gapHi: 100, nextAt: t + rand(8, 40), play: () => this._playOwl() },
            { name: 'nightbird', when: night, gapLo: 40, gapHi: 130, nextAt: t + rand(20, 70), play: () => this._playOneShot('nightbird', { gainLo: 0.10, gainHi: 0.28 }) },
            { name: 'animalCall', when: night, gapLo: 110, gapHi: 280, nextAt: t + rand(60, 160), play: () => this._playOneShot('animalCall', { gainLo: 0.08, gainHi: 0.2, lowpassHz: 2200 }) },
            { name: 'cicada', when: night, gapLo: 70, gapHi: 200, nextAt: t + rand(30, 90), play: () => this._playOneShot('cicada', { gainLo: 0.07, gainHi: 0.18 }) },
            { name: 'frogs', when: night, gapLo: 70, gapHi: 180, nextAt: t + rand(25, 80), play: () => this._playOneShot('frogs', { gainLo: 0.1, gainHi: 0.24 }) },
            // Something small moving through the leaves — quiet, and never far
            // off to one side; it should feel like it's just past the glass.
            { name: 'nightRustle', when: night, gapLo: 90, gapHi: 240, nextAt: t + rand(40, 120), play: () => this._playOneShot('nightRustle', { gainLo: 0.12, gainHi: 0.24, pan: rand(-0.4, 0.4) }) },
            // The rarest sound in the forest. The clip is already recorded-distant,
            // so it gets no lowpass — just low gain and a long wait.
            { name: 'distantHowl', when: night, gapLo: 200, gapHi: 480, nextAt: t + rand(120, 300), play: () => this._playOneShot('distantHowl', { gainLo: 0.1, gainHi: 0.2 }) },
            { name: 'songbird', when: day, gapLo: 16, gapHi: 50, nextAt: t + rand(4, 15), play: () => this._playOneShot(pick('songbird1', 'songbird2', 'chickadee'), { gainLo: 0.12, gainHi: 0.3 }) },
            { name: 'dove', when: day, gapLo: 45, gapHi: 120, nextAt: t + rand(15, 60), play: () => this._playOneShot('dove', { gainLo: 0.1, gainHi: 0.24 }) },
            { name: 'crow', when: day, gapLo: 80, gapHi: 200, nextAt: t + rand(30, 100), play: () => this._playOneShot('crow', { gainLo: 0.08, gainHi: 0.2 }) },
            { name: 'squirrel', when: day, gapLo: 100, gapHi: 260, nextAt: t + rand(50, 140), play: () => this._playOneShot('squirrel', { gainLo: 0.07, gainHi: 0.16 }) },
            { name: 'woodpecker', when: day, gapLo: 70, gapHi: 200, nextAt: t + rand(25, 90), play: () => this._playOneShot('woodpecker', { gainLo: 0.08, gainHi: 0.2 }) },
            // Wind doesn't keep office hours — the breeze swell plays around
            // the clock, and wide, since it isn't a point source.
            { name: 'breezeSwell', when: always, gapLo: 50, gapHi: 130, nextAt: t + rand(15, 60), play: () => this._playOneShot('breezeSwell', { gainLo: 0.12, gainHi: 0.28, pan: rand(-0.3, 0.3) }) }
        ];
    }

    // Fire-and-forget playback with per-call variation. Every call rolls its
    // own gain, pan and a few cents of playback rate so the same clip never
    // lands twice the same way.
    _playOneShot(name, { gainLo, gainHi, lowpassHz = 0, rate = rand(0.95, 1.05), pan = rand(-0.75, 0.75) } = {}) {
        const buf = this.buffers[name];
        if (!buf || !this.settings.enabled) return;
        const ctx = this.ctx;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;

        let head = src;
        if (lowpassHz) {
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = lowpassHz;
            head.connect(lp);
            head = lp;
        }
        const gain = ctx.createGain();
        gain.gain.value = rand(gainLo, gainHi);
        const panner = ctx.createStereoPanner();
        panner.pan.value = pan;
        head.connect(gain).connect(panner).connect(this.ambienceGain);
        src.start();
        // Let GC take the chain when the clip ends.
        src.onended = () => { try { panner.disconnect(); } catch (e) { /* already gone */ } };
    }

    // The owl wanders. Distance is a single 0–1 roll (biased far — hearing it
    // close should be an event) that drives loudness and muffling together,
    // because a far-off hoot is not just quieter, the forest has eaten its
    // top end. A hair of playback-rate drift keeps one clip sounding like a
    // bird rather than a recording.
    _playOwl() {
        const d = Math.pow(Math.random(), 0.6); // 0 = on the roof, 1 = deep in the trees
        const gain = 0.45 * Math.pow(0.12, d);  // ~0.45 close → ~0.055 far
        // Two species share the forest: the great horned owl's double hoot and
        // the barred owl's who-cooks-for-you, at roughly two-to-one.
        this._playOneShot(Math.random() < 0.65 ? 'owl' : 'owl2', {
            gainLo: gain * 0.9, gainHi: gain * 1.1,
            lowpassHz: 5200 * Math.pow(0.16, d), // ~5200 Hz close → ~830 Hz far
            rate: rand(0.94, 1.04),
            pan: rand(-0.85, 0.85)
        });
    }

    // Solo violin, played sparsely: one phrase, then a stretch of forest
    // before the next. Phrases never repeat back-to-back. The clips cap out
    // around 14 s (the generator's limit), so "soundtrack" here means a
    // recurring presence rather than a continuous piece — but the gap is kept
    // short enough that it reads as intentional, not as the music dying.
    _updateMusic(now) {
        const m = this.music;
        if (now < m.nextAt || now < m.playingUntil) return;
        const available = VIOLIN_FILES.map((_, i) => i).filter(i => this.buffers[`violin${i}`] && i !== m.lastIndex);
        if (!available.length) return;
        const idx = available[Math.floor(Math.random() * available.length)];
        m.lastIndex = idx;
        const buf = this.buffers[`violin${idx}`];

        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const env = this.ctx.createGain();
        // Gentle ease in and out so a phrase surfaces out of the ambience
        // instead of starting like a cue.
        env.gain.setValueAtTime(0, now);
        env.gain.linearRampToValueAtTime(1, now + 1.8);
        env.gain.setValueAtTime(1, now + buf.duration - 2.0);
        env.gain.linearRampToValueAtTime(0, now + buf.duration);
        src.connect(env).connect(this.musicGain);
        src.start(now);
        src.onended = () => { try { env.disconnect(); } catch (e) { /* already gone */ } };

        m.playingUntil = now + buf.duration;
        m.nextAt = m.playingUntil + rand(14, 35);
    }

    // Called every frame from animate() with the lighting's dayness (1 = noon,
    // 0 = midnight) and optional rainIntensity (0..1) or weather state object.
    update(dayness, rainOrWeather) {
        this.lastDayness = dayness;
        if (rainOrWeather && typeof rainOrWeather === 'object') {
            this.setWeatherAudio(rainOrWeather);
        } else if (rainOrWeather !== undefined && Number.isFinite(rainOrWeather)) {
            this.setRainIntensity(rainOrWeather);
        }
        if (!this.ctx || !this.settings.enabled || this.ctx.state !== 'running') return;
        const now = this.ctx.currentTime;

        // Subtle randomized raindrop-on-glass micro-taps (runs whenever rain is active).
        if (this.rainIntensity > 0.08 && now >= this._nextRainTapAt) {
            this._playGlassRainTap(now);
            const rateScale = Math.max(0.15, this.rainIntensity);
            this._nextRainTapAt = now + rand(0.18, 0.52) / rateScale;
        }

        if (!this.ready) return;

        const dayAmt = smoothstep(XFADE_LO, XFADE_HI, dayness);
        const targets = { day: dayAmt * BED_LEVEL.day, night: (1 - dayAmt) * BED_LEVEL.night };
        for (const key of ['day', 'night']) {
            const bed = this.beds && this.beds[key];
            if (!bed) continue;
            if (Math.abs(this._bedTargets[key] - targets[key]) > 0.004) {
                this._bedTargets[key] = targets[key];
                // ~8 s to settle: dawn arrives in the ears at the same pace as in the sky.
                bed.gain.gain.setTargetAtTime(targets[key], now, 2.5);
            }
        }

        for (const ev of this.events) {
            if (now < ev.nextAt) continue;
            if (ev.when(dayness)) {
                ev.play();
                ev.nextAt = now + rand(ev.gapLo, ev.gapHi);
            } else {
                // Wrong time of day — poll again shortly instead of consuming
                // a whole gap, so the first owl isn't half a night late.
                ev.nextAt = now + rand(10, 25);
            }
        }

        this._updateMusic(now);
    }

    // --- User controls -----------------------------------------------------

    setEnabled(on) {
        this.settings.enabled = !!on;
        this._save();
        if (!this.ctx) return;
        const docHidden = typeof document !== 'undefined' && !!document.hidden;
        if (on) {
            if (this.ctx.state === 'suspended' && !docHidden) this.ctx.resume();
            this.masterGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.15);
        } else {
            this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
        }
    }

    toggle() { this.setEnabled(!this.settings.enabled); return this.settings.enabled; }

    setMusicVolume(v) {
        this.settings.music = Math.min(1, Math.max(0, v));
        this._save();
        if (this.musicGain) this.musicGain.gain.setTargetAtTime(this.settings.music, this.ctx.currentTime, 0.05);
    }

    setAmbienceVolume(v) {
        this.settings.ambience = Math.min(1, Math.max(0, v));
        this._save();
        if (this.ambienceGain) this.ambienceGain.gain.setTargetAtTime(this.settings.ambience, this.ctx.currentTime, 0.05);
    }

    _save() {
        try {
            const storage = getStorage();
            if (storage) {
                storage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
            }
        } catch (e) { /* private mode etc. — settings just won't persist */ }
    }

    // For the diagnostics panel and headless verification.
    state() {
        return {
            context: this.ctx ? this.ctx.state : 'uninitialised',
            ready: this.ready,
            enabled: this.settings.enabled,
            musicVolume: +this.settings.music.toFixed(2),
            ambienceVolume: +this.settings.ambience.toFixed(2),
            rainIntensity: +this.rainIntensity.toFixed(2),
            snowIntensity: +this.snowIntensity.toFixed(2),
            windSpeed: +this.windSpeed.toFixed(1),
            bedTargets: {
                day: +Math.max(0, this._bedTargets.day).toFixed(3),
                night: +Math.max(0, this._bedTargets.night).toFixed(3)
            },
            loaded: Object.keys(this.buffers),
            nextEvents: this.ctx ? this.events.map(e => ({
                name: e.name,
                dueIn: +(e.nextAt - this.ctx.currentTime).toFixed(1),
                gateOpen: e.when(this.lastDayness)
            })) : [],
            musicPlaying: this.ctx ? this.ctx.currentTime < this.music.playingUntil : false,
            nextPhraseIn: this.ctx && this.ready ? +(this.music.nextAt - this.ctx.currentTime).toFixed(1) : null
        };
    }
}

export { GreenhouseAudio, PROP_SFX_FILES };
export const greenhouseAudio = new GreenhouseAudio();
