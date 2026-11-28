import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import Stats from 'three/addons/libs/stats.module.js';
// N8AO — screen-space ambient occlusion. It renders the beauty pass itself, so it
// stands in for RenderPass rather than following one.
import { N8AOPass } from 'n8ao';
// Ambient beds, creature one-shots and the solo-violin soundtrack. Created on
// the first "enter" gesture; fed dayness every frame from animate().
import { greenhouseAudio } from './audio.js';
import { createScannedMetalMaterial, createScannedWoodMaterial, createScannedGroundMaterial, createScannedForestFloorMaterial, createScannedPotMaterial, createScannedSoilMaterial, preloadAllSurfaceAssets, texturesReady } from './realism-materials.js';
import { buildPottingBenches, buildGreenhouseGroundDetails, createThinGlazing, mergeStaticArchitecture, timberUV, metalUV } from './realism-architecture.js';
import { createBotanicalEnvironment, createBotanicalLeafGeometry, createBotanicalLeafMaterial, preloadBotanicalAssets, texturesReady as botanicalTexturesReady } from './realism-botany.js';
import { PlantBatches } from './plant-batches.js';
import { FrameProfiler } from './frame-profiler.js';
import { warmRenderer } from './warm-renderer.js';
import { createWoodlandGroundGeometry, getWoodlandGroundHeight } from './realism-terrain.js';
import { createForestAtmosphere, attenuateWoodlandRadiance, softClampWoodlandHotspots, fitForestShadow } from './forest-atmosphere.js';
import { createWoodlandUnderstory } from './realism-understory.js';
import { createFlowerPrototype } from './realism-flowers.js';
import { createGreenhouseAtmosphere } from './realism-atmosphere.js';
import { createGreenhouseWeather, computeSunClarity } from './realism-weather.js';
import { createLocalWeatherController, getWeatherPreset, DEFAULT_BENCHMARK_WEATHER } from './local-weather.js';
import { createInteractiveFloorProps } from './realism-props.js';
import {
    createPlantShaderController,
    createPotSaucerGeometry,
    createPatinaPotBodyGeometry,
    createPatinaPotRimGeometry,
    createPatinaSoilGeometry,
    getRealisticPotTints,
    computeSoilMoistureColor,
    buildGrowingPlantDetails,
    applyPlantGrowthAndHealthVisuals
} from './realism-plant-details.js';

// This separate QA route never reads or writes the user's tasks.
const benchmarkMode = new URLSearchParams(location.search).get('benchmark') === '1';
let renderingReady = false;
let firstRenderReady = false;
let plantBatches = null, plantBatchesDirty = false, botanicalEnvironment = null;
let lastDecayUpdate = -Infinity, lastHoverUpdate = -Infinity;
let frameProfiler = null;
let woodlandEnvRT = null;
let woodlandReady = Promise.resolve({ loaded: [], failed: [] });
let forestAtmosphere = null;
let greenhouseAtmosphere = null;
let greenhouseWeather = null;
let localWeather = null;
let pendingWeatherImmediate = null;
let greenhouseGroundDetails = null;
let floorProps = null;
let plantShaderController = null;
let cachedIntersectables = null, intersectablesDirty = true, lastHoverKey = '';
let lastRattleSyncedId = null;
const _prevPlayerPos = new THREE.Vector3();
let _hasPrevPlayerPos = false;
const _playerVel = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _hoverSlotPt = new THREE.Vector3();
const _hoverCandidates = [];
const _sprayPos = new THREE.Vector3();
// Base weather-neutral solar lighting & scratch colors/state for zero-GC weather updates.
const baseLighting = {
    sunIntensity: 0,
    skyFillIntensity: 0,
    skyFillColor: new THREE.Color(0xb6dbff),
    fogDensity: 0.020,
    fogColor: new THREE.Color(0x667568)
};
const _lastLightingWx = { cloudFrac: NaN, rainAmt: NaN, snowAmt: NaN, wxFog: NaN, flash: NaN };
const _skyNightTint = new THREE.Color(0xaeb9c9);
const _fogTwilightTint = new THREE.Color(0x716e68);
const _fogNightTint = new THREE.Color(0x070d12);
const _wxOvercastFog = new THREE.Color(0x5e696d);
const _wxSnowFog = new THREE.Color(0x8899a6);
const _wxStormFog = new THREE.Color(0x3b4852);
const _wxSnowSkyTint = new THREE.Color(0xd2e0ec);
const _wxStormSkyTint = new THREE.Color(0x6b7c8a);
const _wxLightningColor = new THREE.Color(0xd8e8ff);
const _wxWeatherStep = { time: 0, dt: 0, dayness: 1, nightness: 0, twilight: 0 };
const _wxPlantStep = { time: 0, dt: 0, dayness: 1, lampLevel: 0, sunDir: null, rainIntensity: 0, wetness: 0 };
const _wxAtmoState = {
    time: 0,
    dt: 0,
    dayness: 1,
    nightness: 0,
    twilight: 0,
    sunDir: null,
    lampLevel: 0,
    lampFlicker: 1,
    fogColor: null,
    rainIntensity: 0,
    snowIntensity: 0,
    sunbeamScale: 0.88,
    cloudCover: 42,
    fogDensity: 0.28,
    lightningFlash: 0
};
const _wxAudioState = { rainIntensity: 0, snowIntensity: 0, windSpeed: 0 };
const frameMetrics = { cpuMs: 0, calls: 0, triangles: 0, pixelRatio: 1, frameMs: 0 };
const slowFrames = [];
const quality = { pixelRatio: Math.min(window.devicePixelRatio || 1, 1) };


THREE.Cache.enabled = true;

let camera, scene, renderer, controls;
let raycaster, mouse;
let composer; // post-processing composer
let aoPass;   // N8AO — renders the beauty pass and multiplies in ambient occlusion
let fxaaPass; // single-pass FXAA antialiasing after tone mapping
let sharedLeafMat; // shared leaf material across plants
const textureLoader = new THREE.TextureLoader();
const sharedAssets = {}; // shared textures / materials

// Sun + lighting (updated each tick)
let sky, sunLight, skyFill, warmFill;
let moonLight;   // pale blue directional at the real lunar position
let pmremGen, envScene, envSky, envRT; // sky-driven IBL, refreshed with the sun
let envGroundMat; // lower hemisphere of the IBL scene — dimmed after dark
const bulbLights = []; // PointLights standing in for the lamp bulbs
const bulbMeshes = []; // bulb glass meshes for emissive control
const SUN_LOCATION = { lat: 40.7128, lng: -74.0060 }; // NYC — Eastern Time
let lastSunUpdate = 0;

// Hooded pendant lamps. `lampSlots` is the fixed list of fixture positions;
// `bulbLights` is a pool of point lights that gets *reassigned* to those slots
// every so often by distance to the camera, so the few shadow-casting lights are
// always the ones you are standing under. See assignLampLights().
const lampSlots = [];        // { pos: Vector3, flicker: bool }
let lampShadowCount = 0;     // how many of bulbLights[] cast shadows (3–4)
// Filament state. The lamps do not snap on: `on` flips with hysteresis around
// +2°/+3.5° solar elevation and `level` chases it over a few seconds, which is
// what a cold tungsten filament actually does.
const lampState = { on: false, level: 0, flicker: 1 };
const LAMP_ON_ELEV = 2.0;    // degrees — switch on below this
const LAMP_OFF_ELEV = 3.5;   // degrees — switch off above this (hysteresis gap)
const LAMP_WARMUP = 3.4;     // seconds from cold to full
const LAMP_COOLDOWN = 1.6;   // seconds to fade back out

// Debug clock. updateSunAndLighting reads this instead of the wall clock when it
// is set, which is the only practical way to screenshot noon, dusk and midnight
// in one sitting. Driven from window.greenhouseDebug — see setupDebugHooks().
let sunClockOverride = null;
const sunClockNow = () => (sunClockOverride ? new Date(sunClockOverride) : new Date());

// Last computed sky state, for the diagnostics overlay.
const skyState = { altDeg: 0, twilight: 0, moonAltDeg: 0, moonPhase: 0 };

// Instanced empty pots — one InstancedMesh per pot piece, hidden per-slot when planted
let emptyPotInstances = null;
const emptyPotOccupied = [];

// Forest + atmosphere
const shaftMeshes = [];      // kept for updateLamps compatibility
const sunDir = new THREE.Vector3(0, 1, 0); // unit vector from origin toward the sun
let currentDayness = 1;      // 1 = full day, 0 = full night (set by updateSunAndLighting)
const GREENHOUSE_BOUNDS = { xMin: -8, xMax: 8, zMin: -45, zMax: 5 };
const _WHITE = new THREE.Color(0xffffff); // scratch constant for colour lerps
// Roof plane geometry, filled in by buildGreenhouse() from the same locals it
// uses to place the panes. realism-atmosphere.js reads it to trace sunbeams.
const roofShape = { wallTopY: 0, ridgeY: 0, halfWidth: 0, zMin: 0, zMax: 0 };

// FPS / stats overlay (toggled with F)
let stats = null;
let diagPanel = null;
let diagLastUpdate = 0;
// Getting back into pointer lock after an Escape keypress. Chrome refuses
// requestPointerLock for ~1.25 s after Escape, and — worse — sometimes grants it
// and then immediately releases it again, which fires 'unlock' and used to put the
// pause overlay up. So resuming is a short campaign rather than a single call:
// `resumeUntil` is a deadline, during which the pause overlay stays suppressed and
// the lock is retried; if the deadline passes without success the overlay comes up
// so the player has something to click rather than being stranded unlocked.
let resumeUntil = 0;
let resumeTimer = 0;
// When Escape was last pressed. Chrome refuses requestPointerLock for ~1.25 s
// afterwards, and PointerLockControls logs an error on every refusal — so rather
// than hammering it and filling the console, we simply don't ask until the
// cooldown has passed.
let lastEscapeAt = -Infinity;
const ESCAPE_COOLDOWN = 1350;

// True while either to-do dialog is on screen.
function anyModalOpen() {
    return todoModal.style.display !== 'none' || addTodoModal.style.display !== 'none';
}

// Does this element take typed text? Used to keep world hotkeys out of the way:
// typing "Fix the shed" should not toggle the FPS overlay on the f and walk the
// player forward on the w.
function isTextEntry(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const objects = []; // Interactable objects (plants)
let todos = []; // Data for todos

// Time tracking
let simulatedTimeOffset = 0; // Fast forward offset in ms

// Local Storage keys
const STORAGE_KEY = 'greenhouse-todos-data';

// Touch device detection (coarse pointer = primary input is touch)
const isTouchDevice = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
// Read once and honoured by every attention cue. Someone who has asked the OS to
// stop animations has not asked for a plant to start shaking at them.
const prefersReducedMotion = !!(window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
let mobileActive = false; // True when exploring on a touch device

function saveTodosToLocal() {
    if (benchmarkMode) return;
    // Only save the data, not the THREE.js meshes
    const dataToSave = todos.map(t => {
        const { mesh, ...rest } = t;
        return rest;
    });
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            todos: dataToSave,
            simulatedTimeOffset: simulatedTimeOffset
        }));
    } catch (e) {
        console.error('Failed to save todos', e);
    }
}

function loadTodosFromLocal() {
    if (benchmarkMode) return;
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
        try {
            const data = JSON.parse(saved);
            todos = data.todos || [];
            simulatedTimeOffset = data.simulatedTimeOffset || 0;

            // Rebuild plants for each loaded todo
            todos.forEach(todo => {
                createPlant(todo, true);
            });
        } catch (e) {
            console.error("Failed to parse saved data:", e);
        }
    }
}

// Movement state
let moveForward = false;
let moveBackward = false;
let moveLeft = false;
let moveRight = false;
let prevTime = performance.now();
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();

// DOM Elements
const blocker = document.getElementById('blocker');
const instructions = document.getElementById('instructions');
const uiContainer = document.getElementById('ui-container');
const pauseWeather = document.getElementById('pause-weather');
const todoModal = document.getElementById('todo-modal');
const addTodoModal = document.getElementById('add-todo-modal');
const hoverTooltip = document.getElementById('hover-tooltip');
const closeAddModal = document.getElementById('close-add-modal');
const closeModal = document.getElementById('close-modal');
const btnCheckin = document.getElementById('btn-checkin');
const btnComplete = document.getElementById('btn-complete');
const mobileControls = document.getElementById('mobile-controls');
const joystick = document.getElementById('joystick');
const stick = document.getElementById('stick');
const lookZone = document.getElementById('look-zone');
const menuBtn = document.getElementById('mobile-menu-btn');

// Modal Elements
const modalTitle = document.getElementById('modal-title');
const modalDesc = document.getElementById('modal-desc');
const modalHealth = document.getElementById('modal-health');
const modalHealthLabel = document.getElementById('modal-health-label');
const modalUrgency = document.getElementById('modal-urgency');
const modalTended = document.getElementById('modal-tended');
const modalDecay = document.getElementById('modal-decay');
const modalMeter = document.getElementById('modal-meter');
const modalMeterFill = document.getElementById('modal-meter-fill');
const modalMeterGhost = document.getElementById('modal-meter-ghost');
const statusChips = document.getElementById('status-chips');
const checkinPreview = document.getElementById('checkin-preview');
const ghToast = document.getElementById('gh-toast');

// Form Elements
const addTodoForm = document.getElementById('add-todo-form');
const todoTitle = document.getElementById('todo-title');
const todoDesc = document.getElementById('todo-desc');
const titleCount = document.getElementById('title-count');
const descCount = document.getElementById('desc-count');
const titleError = document.getElementById('title-error');
const btnPlant = document.getElementById('btn-plant');

// What each urgency level actually means. This lived only in the decay function
// before, which is why the old urgency dropdown could not explain itself.
const URGENCY = {
    1: { name: 'Patient', halfLifeDays: 4 },
    2: { name: 'Steady', halfLifeDays: 2 },
    3: { name: 'Thirsty', halfLifeDays: 1 }
};

// Health bands. Named, because "62%" tells you a number and "Wilting" tells you
// what to do about it.
const HEALTH_BANDS = [
    { min: 85, label: 'Thriving', cls: '' },
    { min: 60, label: 'Healthy', cls: '' },
    { min: 35, label: 'Wilting', cls: 'is-wilting' },
    { min: 15, label: 'Struggling', cls: 'is-wilting' },
    { min: -1, label: 'Nearly gone', cls: 'is-dying' }
];

function healthBand(health) {
    return HEALTH_BANDS.find(b => health >= b.min) || HEALTH_BANDS[HEALTH_BANDS.length - 1];
}

// Coarse relative time. Deliberately vague at the long end — "6 days ago" is
// actionable, "5 days 14 hours ago" is noise.
function relativeTime(then) {
    const ms = getCurrentSimulatedTime() - then;
    if (!Number.isFinite(ms) || ms < 0) return 'just now';
    const mins = Math.floor(ms / 60000);
    if (mins < 2) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
    const days = Math.floor(hours / 24);
    return days === 1 ? 'yesterday' : `${days} days ago`;
}

let toastTimer = 0;
function showToast(message) {
    if (!ghToast) return;
    ghToast.textContent = message;
    ghToast.classList.add('is-up');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ghToast.classList.remove('is-up'), 2600);
}

// --- Dialog focus management ---
//
// A modal dialog has to keep the keyboard inside itself, or Tab walks out into
// the page behind and the user is typing into something they cannot see. Focus is
// also restored to nothing in particular on close, because the element that
// opened these dialogs is the 3D canvas.
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])';
let trapPanel = null;

function focusablesIn(panel) {
    return Array.from(panel.querySelectorAll(FOCUSABLE))
        .filter(el => el.offsetParent !== null || el.getClientRects().length);
}

function onTrapKeydown(event) {
    if (event.key !== 'Tab' || !trapPanel) return;
    const items = focusablesIn(trapPanel);
    if (!items.length) return;
    // A radio group is one tab stop, not four: Tab should land on whichever
    // option is checked and then leave the group entirely.
    const stops = items.filter(el => el.type !== 'radio' || el.checked
        || !items.some(o => o.type === 'radio' && o.name === el.name && o.checked));
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !trapPanel.contains(active))) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
    }
}

function trapFocus(panel, initial) {
    trapPanel = panel;
    document.addEventListener('keydown', onTrapKeydown, true);
    // Deferred a frame: the panel is display:flex'd in the same tick, and focus()
    // on an element whose ancestor is still display:none is a no-op.
    requestAnimationFrame(() => {
        const target = initial || focusablesIn(panel)[0];
        if (target) target.focus();
    });
}

function releaseFocus() {
    document.removeEventListener('keydown', onTrapKeydown, true);
    trapPanel = null;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

// Plain glass panels keep task forms readable without illustrated vine overlays
// or additional WebGL contexts. Preserve the optional decoration interface.
const vineFrames = new WeakMap();
function vinesFor() {
    return null;
}

function setupScene() {
    scene = new THREE.Scene();
    // The scene transform is identity and never moves. Re-composing it every
    // renderer pass forces r160 to update even our frozen, hidden task trees.
    scene.matrixAutoUpdate = false;
    scene.fog = new THREE.FogExp2(0x667568, 0.020); // depth within the surrounding forest
}

function setupCamera() {
    camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 260);
    camera.position.y = 1.6;
}

function setupRenderer() {
    // Offscreen EffectComposer (N8AO + FXAA) owns rendering & antialiasing;
    // disabling backbuffer MSAA avoids allocating an unused swap-chain multisample buffer.
    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(quality.pixelRatio);
    renderer.info.autoReset = false;
    frameProfiler = new FrameProfiler(renderer);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.setClearColor(0x05070a, 1); // night-friendly background when sky mesh is hidden
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);
}

function setupLighting() {
    // 4. Image-based lighting from the actual sky — reflections and ambient
    // color match the outdoors instead of a studio room (whose discrete light
    // panels showed up as fake white blobs in the wet floor and glossy petals).
    pmremGen = new THREE.PMREMGenerator(renderer);
    pmremGen.compileEquirectangularShader();
    envScene = new THREE.Scene();
    envSky = new Sky();
    envSky.scale.setScalar(100);
    envSky.material.uniforms.mieCoefficient.value = 0.005;
    envSky.material.uniforms.mieDirectionalG.value = 0.85;
    envScene.add(envSky);
    // Dark mossy ground fills the lower hemisphere so floors/undersides aren't
    // lit sky-blue from below.
    const envGround = new THREE.Mesh(
        new THREE.PlaneGeometry(500, 500),
        new THREE.MeshBasicMaterial({ color: 0x1a2018 })
    );
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -1;
    envScene.add(envGround);
    envGroundMat = envGround.material;

    // 5. Sky shader for outdoor backdrop
    sky = new Sky();
    sky.scale.setScalar(1500);
    sky.material.uniforms.mieCoefficient.value = 0.005;
    sky.material.uniforms.mieDirectionalG.value = 0.85;
    // Everything celestial is ordered explicitly rather than by distance. Three
    // sorts the opaque list by the object's origin, and the Sky box and the star
    // dome are both centred on the viewer, so their sort keys are both ~0 and the
    // order between them would be arbitrary. Drawing them first, with depthWrite
    // off, makes them a true background: the forest and the greenhouse paint over
    // them afterwards, which is also what gives correct occlusion.
    sky.renderOrder = -3;
    forestAtmosphere = createForestAtmosphere();
    scene.add(forestAtmosphere.mesh);

    // 6. Lighting — sun (directional) + soft fill from sky
    sunLight = new THREE.DirectionalLight(0xfff0d6, 0); // intensity set by updateSunAndLighting
    sunLight.castShadow = true;
    // 2048 on a pointer device: the thing the sun shadow has to draw is the
    // window frame — mullions 4 cm wide thrown 8 m across the floor — and at
    // 1024 over a 50 m frustum a mullion is under a texel wide and dissolves.
    const sunShadowRes = isTouchDevice ? 1024 : 2048;
    sunLight.shadow.mapSize.set(sunShadowRes, sunShadowRes);
    sunLight.shadow.camera.left = -25;
    sunLight.shadow.camera.right = 25;
    sunLight.shadow.camera.top = 15;
    sunLight.shadow.camera.bottom = -55;
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = 120;
    sunLight.shadow.bias = -0.00004;
    sunLight.shadow.normalBias = 0.006;
    // Hard-edged. The sun subtends half a degree; a bar of window frame two
    // metres up casts an edge only ~2 cm soft, which at this scale is a crisp
    // line. The old radius of 4 was blurring the frame pattern into a smear.
    sunLight.shadow.radius = 1;
    // Every shadow in this scene is re-rendered on demand rather than every
    // frame. Nothing that casts one ever moves: the house, the benches and the
    // pots are static, and the only animated things — moths, dust, the swaying
    // vine, the drips — all have castShadow off. So a shadow map only has to be
    // rebuilt when the sun or moon moves (the 30 s tick), when a lamp light is
    // reassigned to a different fixture, or when a plant is added or removed.
    // Left on autoUpdate this scene renders 25 shadow passes per frame for
    // results identical to the last one.
    sunLight.shadow.autoUpdate = false;
    scene.add(sunLight);

    // Moonlight. A real directional light at the real lunar position, scaled by
    // the illuminated fraction — a waxing crescent barely registers, a full moon
    // throws a legible pattern of frame shadows across the floor. Deliberately
    // its own light rather than a re-coloured sun: the two are up together for
    // hours, they come from different directions, and this one wants soft edges
    // (the moon is as wide as the sun but a thousand times dimmer, so what you
    // actually see of a moon shadow is its penumbra).
    moonLight = new THREE.DirectionalLight(0xbcd0f2, 0);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.set(1024, 1024);
    moonLight.shadow.camera.left = -25;
    moonLight.shadow.camera.right = 25;
    moonLight.shadow.camera.top = 15;
    moonLight.shadow.camera.bottom = -55;
    moonLight.shadow.camera.near = 1;
    moonLight.shadow.camera.far = 120;
    moonLight.shadow.bias = -0.00008;
    moonLight.shadow.normalBias = 0.01;
    moonLight.shadow.radius = 7;
    moonLight.shadow.autoUpdate = false;
    moonLight.visible = false;
    scene.add(moonLight);

    skyFill = new THREE.HemisphereLight(0xb6dbff, 0x5c4935, 0);
    scene.add(skyFill);

    // Warm night lamp bounce — active only at dusk/night with lit lamps so no
    // floating daytime point light reflects as phantom orbs on the glass walls.
    warmFill = new THREE.PointLight(0xffd9a0, 0, 30, 1.6);
    warmFill.position.set(0, 3.5, -20);
    scene.add(warmFill);
}

function setupControls() {
    // 5. Controls
    controls = new PointerLockControls(camera, document.body);

    instructions.addEventListener('click', startExploring);
    // Click anywhere on the pause overlay → resume.
    uiContainer.addEventListener('click', startExploring);

    controls.addEventListener('lock', function () {
        // Deliberately does NOT cancel the resume window. If it did, a lock that
        // Chrome immediately takes back would fall straight through to the unlock
        // handler below and raise the pause screen — the exact bug this replaced.
        // attemptLock stops itself once the window expires.
        blocker.style.display = 'none';
        uiContainer.style.display = 'none';
    });

    controls.addEventListener('unlock', function () {
        // Mid-resume, an unlock means "Chrome took it back", not "the player wants
        // to pause". Say nothing and let attemptLock have another go.
        if (performance.now() < resumeUntil) return;
        if (anyModalOpen()) return;
        uiContainer.style.display = 'flex';
        blocker.style.display = 'none';
    });

    scene.add(controls.getObject());

    // 6. Movement Event Listeners
    const onKeyDown = function (event) {
        // World hotkeys are inert while a dialog is up or a field has focus.
        // Without this, naming a to-do "Fix the shed" toggles the FPS overlay on
        // the f and walks the player forward on the w, and the arrow keys move the
        // player instead of the caret. Escape is handled by its own listener below,
        // so it still gets through.
        if (anyModalOpen() || isTextEntry(event.target)) return;
        // A modifier means the key belongs to the browser or the OS, not to us.
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        switch (event.code) {
            case 'ArrowUp':
            case 'KeyW':
                moveForward = true;
                break;
            case 'ArrowLeft':
            case 'KeyA':
                moveLeft = true;
                break;
            case 'ArrowDown':
            case 'KeyS':
                moveBackward = true;
                break;
            case 'ArrowRight':
            case 'KeyD':
                moveRight = true;
                break;
            case 'KeyF': {
                // Toggle the stats.js FPS graph and our diagnostics panel together.
                const currentlyShown = stats && stats.dom.style.display !== 'none';
                const next = currentlyShown ? 'none' : 'block';
                if (stats) stats.dom.style.display = next;
                if (diagPanel) diagPanel.style.display = next;
                break;
            }
            case 'KeyM': {
                const on = greenhouseAudio.toggle();
                syncAudioControls();
                showToast(on ? 'Sound on.' : 'Sound off.');
                break;
            }
        }
    };

    // Deliberately NOT guarded the way onKeyDown is. This only ever clears
    // movement flags, and a "stop moving" event must never be swallowed — hold W,
    // open a dialog, release W, and a guarded keyup would leave the player walking
    // into a wall forever once the dialog closed.
    const onKeyUp = function (event) {
        switch (event.code) {
            case 'ArrowUp':
            case 'KeyW':
                moveForward = false;
                break;
            case 'ArrowLeft':
            case 'KeyA':
                moveLeft = false;
                break;
            case 'ArrowDown':
            case 'KeyS':
                moveBackward = false;
                break;
            case 'ArrowRight':
            case 'KeyD':
                moveRight = false;
                break;
        }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    // Global Escape behaviour:
    //   - If a dialog is open, close it and go straight back to walking. Escape on
    //     a to-do means "I'm done here", not "pause the game" — anything already
    //     changed stays changed.
    //   - If pointer-lock is engaged (walking), let the browser release it; the
    //     'unlock' event shows the pause overlay.
    //   - If pause overlay or home blocker is showing, resume walking.
    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape') return;
        // Note it before anything else reacts: everything downstream that wants
        // pointer lock back has to wait out Chrome's cooldown from this moment.
        lastEscapeAt = performance.now();
        if (todoModal.style.display !== 'none') {
            closeTodoModal();
            return;
        }
        if (addTodoModal.style.display !== 'none') {
            closeAddTodoModal();
            return;
        }
        if (controls.isLocked) return; // browser will release lock and unlock fires
        // Otherwise we're on the pause overlay or home blocker — resume.
        startExploring();
    });

    // 7. Raycaster
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2(0, 0); // Always center for crosshair

    // Refusals need no handling of their own — attemptLock is already on a timer
    // and keeps trying until its deadline. (PointerLockControls registers its own
    // 'pointerlockerror' listener in its constructor, before this one, so its
    // console.error cannot be suppressed from here. Not asking during the cooldown
    // is what actually keeps the console quiet; see attemptLock.)
}

function setupDiagnostics() {
    // 7b. FPS / stats overlay (hidden by default; F toggles)
    stats = new Stats();
    stats.dom.style.position = 'fixed';
    stats.dom.style.top = 'auto';
    stats.dom.style.bottom = '0px';
    stats.dom.style.left = '0px';
    stats.dom.style.zIndex = '100';
    stats.dom.style.display = 'none';
    document.body.appendChild(stats.dom);

    // Detailed diagnostics panel — text stats updated ~4×/sec
    diagPanel = document.createElement('div');
    diagPanel.id = 'diag-panel';
    diagPanel.style.cssText = [
        'position: fixed',
        'left: 0',
        'bottom: 52px',
        'padding: 10px 14px',
        "font-family: 'Menlo', 'Consolas', monospace",
        'font-size: 11px',
        'line-height: 1.5',
        'color: #c4dcc8',
        'background: rgba(8, 14, 10, 0.78)',
        'border: 1px solid rgba(120, 180, 130, 0.25)',
        'border-radius: 0 4px 0 0',
        'z-index: 100',
        'pointer-events: none',
        'display: none',
        'white-space: pre',
        'letter-spacing: 0.02em',
        'min-width: 220px'
    ].join('; ');
    document.body.appendChild(diagPanel);
}

// Sound settings on the pause card: an on/off toggle and independent volume
// sliders for the violin soundtrack and the forest ambience. The pause overlay
// is click-to-resume everywhere else, so this section swallows its own clicks.
function setupAudioControls() {
    const panel = document.getElementById('pause-audio');
    const toggle = document.getElementById('audio-toggle');
    const musicVol = document.getElementById('audio-music-vol');
    const ambienceVol = document.getElementById('audio-ambience-vol');
    if (!panel) return;

    // A click on a slider or the toggle means "adjust the sound", never
    // "resume walking" — stop it before uiContainer's click handler sees it.
    panel.addEventListener('click', (e) => e.stopPropagation());

    toggle.addEventListener('click', () => {
        greenhouseAudio.toggle();
        syncAudioControls();
    });
    musicVol.addEventListener('input', () => greenhouseAudio.setMusicVolume(musicVol.value / 100));
    ambienceVol.addEventListener('input', () => greenhouseAudio.setAmbienceVolume(ambienceVol.value / 100));

    syncAudioControls();
}

// Push the engine's (persisted) settings into the controls — on load, and after
// the M hotkey changes state behind the pause card's back.
function syncAudioControls() {
    const toggle = document.getElementById('audio-toggle');
    const musicVol = document.getElementById('audio-music-vol');
    const ambienceVol = document.getElementById('audio-ambience-vol');
    if (!toggle) return;
    const s = greenhouseAudio.settings;
    toggle.textContent = s.enabled ? 'On' : 'Off';
    toggle.setAttribute('aria-pressed', String(s.enabled));
    toggle.classList.toggle('is-off', !s.enabled);
    musicVol.value = Math.round(s.music * 100);
    ambienceVol.value = Math.round(s.ambience * 100);
}

function updatePauseWeatherLabel(wx) {
    if (!pauseWeather) return;
    if (benchmarkMode || !wx || typeof wx.label !== 'string' || !wx.label) {
        pauseWeather.style.display = 'none';
        pauseWeather.textContent = '';
        return;
    }
    if (Number.isFinite(wx.tempC)) {
        const tempF = Math.round((wx.tempC * 9) / 5 + 32);
        pauseWeather.textContent = `${wx.label} · ${tempF}°F`;
    } else {
        pauseWeather.textContent = wx.label;
    }
    pauseWeather.style.display = '';
}

function applyWeatherLighting(wx, lightning = 0, force = false) {
    if (!wx) return;
    const cloudFrac = THREE.MathUtils.clamp((wx.cloudCover ?? 42) / 100, 0, 1);
    const rainAmt = THREE.MathUtils.clamp(wx.rainIntensity ?? 0, 0, 1);
    const snowAmt = THREE.MathUtils.clamp(wx.snowIntensity ?? 0, 0, 1);
    const wxFog = THREE.MathUtils.clamp(wx.fogDensity ?? 0.28, 0, 1);
    const flash = THREE.MathUtils.clamp(lightning || 0, 0, 1);

    if (!force
        && Math.abs(cloudFrac - _lastLightingWx.cloudFrac) < 1e-4
        && Math.abs(rainAmt - _lastLightingWx.rainAmt) < 1e-4
        && Math.abs(snowAmt - _lastLightingWx.snowAmt) < 1e-4
        && Math.abs(wxFog - _lastLightingWx.wxFog) < 1e-4
        && Math.abs(flash - _lastLightingWx.flash) < 1e-4) {
        return;
    }
    _lastLightingWx.cloudFrac = cloudFrac;
    _lastLightingWx.rainAmt = rainAmt;
    _lastLightingWx.snowAmt = snowAmt;
    _lastLightingWx.wxFog = wxFog;
    _lastLightingWx.flash = flash;

    const dayness = currentDayness;
    const nightness = 1 - dayness;
    const clarity = computeSunClarity(wx);

    if (sunLight) {
        const cloudScale = cloudFrac <= 0.42
            ? THREE.MathUtils.lerp(1.14, 1.0, cloudFrac / 0.42)
            : THREE.MathUtils.lerp(1.0, 0.22, (cloudFrac - 0.42) / 0.58);
        const precipDim = Math.max(0.55, 1.0 - rainAmt * 0.42 - snowAmt * 0.28);
        const fogDim = 1.0 - Math.max(0, wxFog - 0.35) * 0.42;
        sunLight.intensity = baseLighting.sunIntensity * cloudScale * precipDim * fogDim;
    }

    if (skyFill) {
        const overcastAmt = Math.max(0, cloudFrac - 0.42) / 0.58;
        const fogLift = Math.max(0, wxFog - 0.45) * 0.14;
        const overcastLift = (overcastAmt * 0.20 + snowAmt * 0.16 + fogLift) * dayness;
        const stormDim = rainAmt * 0.12 * dayness;
        const flashLift = flash * (0.55 + 0.45 * nightness);
        skyFill.intensity = Math.max(0.08, baseLighting.skyFillIntensity + overcastLift - stormDim + flashLift);
        skyFill.color.copy(baseLighting.skyFillColor);
        if (snowAmt > 0.05) {
            skyFill.color.lerp(_wxSnowSkyTint, snowAmt * 0.25 * dayness);
        } else if (rainAmt > 0.1) {
            skyFill.color.lerp(_wxStormSkyTint, rainAmt * 0.22 * dayness);
        }
        if (flash > 0.002) {
            skyFill.color.lerp(_wxLightningColor, flash * 0.55);
        }
    }

    if (scene && scene.fog) {
        const fogDelta = wxFog < 0.28
            ? (wxFog - 0.28) * 0.018
            : (wxFog - 0.28) * 0.0165;
        scene.fog.density = Math.max(0.012, baseLighting.fogDensity + fogDelta);
        scene.fog.color.copy(baseLighting.fogColor);
        if (rainAmt > 0.05) {
            scene.fog.color.lerp(_wxStormFog, rainAmt * 0.36 * dayness);
        } else if (snowAmt > 0.05) {
            scene.fog.color.lerp(_wxSnowFog, snowAmt * 0.32 * dayness);
        } else if (cloudFrac > 0.65) {
            scene.fog.color.lerp(_wxOvercastFog, (cloudFrac - 0.65) * 0.42 * dayness);
        }
        if (flash > 0.002) {
            scene.fog.color.lerp(_wxLightningColor, flash * (0.15 + 0.15 * nightness));
        }
        forestAtmosphere?.update(scene.fog.color, dayness, nightness, sunDir, clarity);
    } else {
        forestAtmosphere?.update(baseLighting.fogColor, dayness, nightness, sunDir, clarity);
    }
}

function syncWeatherSceneImmediate() {
    const nowSec = performance.now() * 0.001;
    if (greenhouseWeather) {
        _wxWeatherStep.time = nowSec;
        _wxWeatherStep.dt = 0;
        _wxWeatherStep.dayness = currentDayness;
        _wxWeatherStep.nightness = 1 - currentDayness;
        _wxWeatherStep.twilight = skyState.twilight;
        greenhouseWeather.update(_wxWeatherStep);
    }
    const wx = greenhouseWeather ? greenhouseWeather.getWeatherState() : DEFAULT_BENCHMARK_WEATHER;
    const lightning = greenhouseWeather ? greenhouseWeather.getLightningFlash() : 0;
    applyWeatherLighting(wx, lightning, true);
    if (greenhouseAtmosphere) {
        _wxAtmoState.time = nowSec;
        _wxAtmoState.dt = 0;
        _wxAtmoState.dayness = currentDayness;
        _wxAtmoState.nightness = 1 - currentDayness;
        _wxAtmoState.twilight = skyState.twilight;
        _wxAtmoState.sunDir = sunDir;
        _wxAtmoState.lampLevel = lampState.level;
        _wxAtmoState.lampFlicker = lampState.flicker;
        _wxAtmoState.fogColor = scene?.fog?.color;
        _wxAtmoState.rainIntensity = wx.rainIntensity;
        _wxAtmoState.snowIntensity = wx.snowIntensity;
        _wxAtmoState.sunbeamScale = wx.sunbeamScale;
        _wxAtmoState.cloudCover = wx.cloudCover;
        _wxAtmoState.fogDensity = wx.fogDensity;
        _wxAtmoState.lightningFlash = lightning;
        greenhouseAtmosphere.update(_wxAtmoState);
    }
    if (greenhouseAudio) {
        _wxAudioState.rainIntensity = wx.rainIntensity;
        _wxAudioState.snowIntensity = wx.snowIntensity;
        _wxAudioState.windSpeed = wx.windSpeedKmh;
        greenhouseAudio.setWeatherAudio(_wxAudioState);
    }
}

// Everything in this scene is driven by the real position of the sun, which makes
// it awkward to look at: you cannot see dusk at eleven in the morning. This
// exposes a settable clock plus a couple of read-backs, which is also how the
// day/twilight/night screenshots in the commit history were taken.
function setupDebugHooks() {
    window.greenhouseDebug = {
        frameMetrics: () => ({ ...frameMetrics }),
        slowFrames: () => slowFrames.slice(),
        texturesReady: async () => {
            const [surfaces, woodland, leaves] = await Promise.all([texturesReady(), woodlandReady, botanicalTexturesReady()]);
            return { loaded: [...surfaces.loaded, ...woodland.loaded, ...leaves.loaded],
                failed: [...surfaces.failed, ...woodland.failed, ...leaves.failed] };
        },
        async prepare() {
            const assets = await this.texturesReady();
            if (typeof syncPlantedMaterials === 'function' && syncPlantedMaterials()) {
                plantBatchesDirty = true;
            }
            if (plantBatchesDirty) { plantBatches.rebuild(objects); plantBatchesDirty = false; }
            firstRenderReady = true;
            if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
            const warmup = await warmRenderer(renderer, scene, () => {
                invalidateShadows(false);
                composer.render();
            });
            if (warmup.status !== 'complete') throw new Error(`GPU preparation ${warmup.status}`);
            return { ...assets, warmup };
        },
        seedBenchmark(count = 120, mix = 'mixed') {
            if (!benchmarkMode) throw new Error('Open benchmark.html to use synthetic tasks. Your saved tasks are protected.');
            for (const root of objects) { scene.remove(root); disposeHierarchy(root); }
            objects.length = 0;
            todos = [];
            for (let slot = 0; slot < tablePositions.length; slot++) setEmptyPotOccupied(slot, false);
            const now = getCurrentSimulatedTime();
            for (let slot = 0; slot < Math.max(0, Math.min(120, count | 0)); slot++) {
                const completed = mix === 'flowers' || (mix === 'mixed' && slot % 3 === 0);
                const health = mix === 'growing' ? 100 : 48 + ((slot * 17) % 53);
                const todo = { id: slot + 1, positionIndex: slot, title: `Benchmark plant ${slot + 1}`,
                    desc: 'Synthetic task held in memory only.', createdAt: now - 3 * 86400000,
                    lastUpdated: now, health, healthAtLastUpdate: health, urgency: 1 + slot % 3,
                    status: 'In Progress', completed, flowerVariant: Math.floor(slot / 3) % 5 };
                todos.push(todo);
                createPlant(todo, true);
            }
            attentionRanked = [];
            attentionSweep = 0;
            if (typeof intersectablesDirty !== 'undefined') intersectablesDirty = true;
            plantBatches.rebuild(objects);
            plantBatchesDirty = false;
            invalidateShadows(true);
            return { count: todos.length, mix, persistence: 'memory only', batches: plantBatches.stats() };
        },
        // Pass an ISO string / Date / ms to freeze the astro clock there, or null
        // to hand it back to the wall clock. Snaps the lamps to their steady
        // state so a screenshot isn't caught mid warm-up.
        setSunTime(when) {
            sunClockOverride = when === null || when === undefined ? null : new Date(when).getTime();
            updateSunAndLighting();
            lastSunUpdate = performance.now();
            lampState.level = lampState.on ? 1 : 0;
            updateLamps(performance.now(), 0);
            if (typeof syncWeatherSceneImmediate === 'function') {
                syncWeatherSceneImmediate();
            }
            return this.state();
        },
        // Warm the lamps from cold, to watch the filament ramp.
        restartLamps() {
            lampState.level = 0;
            return this.state();
        },
        // Drive the filament ramp by hand, in `dt`-second steps. The ramp is the
        // one thing here that is a function of elapsed real time, and headless
        // Chrome under a virtual-time budget hands requestAnimationFrame a delta
        // of zero — so without this the warm-up cannot be observed at all outside
        // an interactive browser. Returns one row per step.
        advanceLamps(dt = 0.25, steps = 20) {
            const rows = [];
            let clock = performance.now();
            for (let i = 0; i < steps; i++) {
                clock += dt * 1000;
                updateLamps(clock, dt);
                rows.push({
                    t: +(i * dt).toFixed(2),
                    level: +lampState.level.toFixed(3),
                    intensity: +bulbLights[0].intensity.toFixed(3),
                    color: '#' + bulbLights[0].color.getHexString(),
                    flicker: +lampState.flicker.toFixed(3),
                    flickerLamp: lampState.flickerLight,
                    flickerIntensity: lampState.flickerLight >= 0
                        ? +bulbLights[lampState.flickerLight].intensity.toFixed(3) : null
                });
            }
            return rows;
        },
        // Open either dialog without having to aim and click, which is not
        // something a headless browser can do. Also the only way to inspect the
        // tend dialog for a to-do in a specific state.
        openAdd(slot = -1) {
            activePotIndex = slot >= 0 ? slot : nearestFreeSlot();
            openAddTodoModal();
            return { slot: activePotIndex };
        },
        openTend(id) {
            const todo = id === undefined
                ? todos.find(t => !t.completed)
                : todos.find(t => t.id === id);
            if (!todo) return { error: 'no such to-do' };
            openTodoModal(todo);
            return { id: todo.id, health: Math.round(todo.health) };
        },
        // Force a to-do's health so the wilting cues can be inspected without
        // waiting days for the decay to get there.
        setHealth(id, health) {
            const todo = todos.find(t => t.id === id);
            if (!todo) return { error: 'no such to-do' };
            todo.health = health;
            todo.healthAtLastUpdate = health;
            todo.lastUpdated = getCurrentSimulatedTime();
            suppressedAttention.delete(id);
            updatePlantVisual(todo);
            return { id, health };
        },
        // Drive the attention cues by hand. Same reason as advanceLamps: both the
        // idle hint's fade and the rattle envelope are integrated over elapsed
        // time, and headless Chrome under a virtual-time budget hands
        // requestAnimationFrame a delta of zero, so neither one ever advances.
        // Returns one row per step rather than just the end state: the rattle is a
        // burst with a decaying envelope, so sampling only after the fact reliably
        // catches it at zero and reports "no rattle".
        advanceCues(dt = 0.1, steps = 20) {
            const rows = [];
            // Same refresh as edgeOf: the rattle reads screen-space position, and a
            // caller who moves the camera and steps immediately would otherwise be
            // measuring against the previous frame's projection.
            camera.updateMatrixWorld(true);
            camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
            let clock = performance.now();
            for (let i = 0; i < steps; i++) {
                clock += dt * 1000;
                updatePlantHint(clock, dt);
                updateAttention(clock, dt);
                for (const entry of attentionRanked) plantBatches?.sync(entry.todo.mesh);
                const shaking = attentionRanked.find(e => e.todo.id === rattleState.id);
                rows.push({
                    t: +(i * dt).toFixed(2),
                    hint: plantHint ? +plantHint.level.toFixed(3) : null,
                    hintSlot: plantHint ? plantHint.slot : null,
                    rattleId: rattleState.id,
                    // The rattling plant's OWN screen position — the amplitude is
                    // scaled by this, so reporting any other plant's is useless.
                    rattleEdge: shaking ? +edgeProminence(shaking.todo.mesh).toFixed(3) : null,
                    stemZ: shaking
                        ? +(shaking.todo.mesh.getObjectByName('stem')?.rotation.z ?? 0).toFixed(4)
                        : 0
                });
            }
            return rows;
        },
        // Pretend the player is walking around. Pointer lock cannot be acquired in
        // a headless browser, and the idle hint deliberately only shows while
        // exploring — so without this it can never be observed.
        setExploring(on = true) {
            controls.isLocked = !!on;
            return { isLocked: controls.isLocked };
        },
        // Movement flags, for checking that a keystroke meant for a text field did
        // not also walk the player forward.
        movement() {
            return { fwd: moveForward, back: moveBackward, left: moveLeft, right: moveRight };
        },
        // Where an object sits in the frame, 0 dead centre and 1 in the periphery.
        // The rattle amplitude is scaled by this, so it is the thing to verify.
        // The camera matrices are refreshed first: normally the renderer does that
        // once a frame, but a caller who moves the camera and measures immediately
        // would otherwise read the previous frame's projection.
        edgeOf(id) {
            camera.updateMatrixWorld(true);
            camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
            const todo = todos.find(t => t.id === id);
            return todo && todo.mesh ? +edgeProminence(todo.mesh).toFixed(3) : null;
        },
        // Clear the rattle cooldown so a burst starts on the next step. Without it
        // the wait between bursts is up to 5 s, which a short trace just misses.
        armRattle() {
            rattleState.id = null;
            rattleState.next = 0;
            return true;
        },
        // Vine border state, and a way to hold the grow-in animation at a given
        // point. The reveal takes about a second, which a capture at the end of a
        // headless run has always missed — and "the vines didn't appear" is
        // otherwise a hard thing to tell apart from a CSS stacking problem.
        vines(pin) {
            const report = [];
            for (const scrim of [addTodoModal, todoModal]) {
                const panel = scrim.querySelector('.gh-panel');
                const frame = panel && vineFrames.get(panel);
                if (!frame) { report.push({ dialog: scrim.id, built: false }); continue; }
                if (pin !== undefined) frame.pin(pin);
                report.push({
                    dialog: scrim.id, built: true, glOk: frame.ok,
                    reveal: +frame.reveal.toFixed(3),
                    canvas: [frame.canvas.width, frame.canvas.height],
                    overflowPx: frame.overflow,
                    running: !!frame.raf,
                    reducedMotion: frame.reduced
                });
            }
            return report;
        },
        // What the attention system currently thinks, for verifying the cues.
        attention() {
            return {
                idleMs: Math.round(performance.now() - lastTaskActivity),
                hint: plantHint
                    ? { slot: plantHint.slot, level: +plantHint.level.toFixed(3),
                        visible: plantHint.group.visible,
                        at: plantHint.group.position.toArray().map(v => +v.toFixed(2)) }
                    : null,
                ranked: attentionRanked.map(e => ({
                    id: e.todo.id,
                    title: e.todo.title,
                    health: Math.round(e.todo.health),
                    stale: +e.stale.toFixed(3),
                    edge: +edgeProminence(e.todo.mesh).toFixed(3),
                    rattling: e.todo.id === rattleState.id,
                    stemZ: +(e.todo.mesh.getObjectByName('stem')?.rotation.z ?? 0).toFixed(4)
                })),
                halosVisible: attentionPool.filter(h => h.visible).length
            };
        },
        // Live handles. Worth exposing: "which mesh is that pale blob on the
        // floor" is otherwise unanswerable without rebuilding the page, and
        // toggling a candidate's visibility answers it in one render.
        get scene() { return scene; },
        get camera() { return camera; },
        get renderer() { return renderer; },
        get controls() { return controls; },
        // The AO pass answers "is that mottling occlusion or geometry" in one
        // toggle: aoPass.configuration.intensity = 0 and re-render.
        get aoPass() { return aoPass; },
        // Is a resume campaign in flight? Nothing else can tell you whether an
        // unlock is about to raise the pause screen or be swallowed and retried.
        get resuming() { return performance.now() < resumeUntil; },
        // The audio engine — .state() for a snapshot, or poke the schedulers
        // and volumes directly. init() must still come from a real gesture.
        get audio() { return greenhouseAudio; },
        get lights() { return { sunLight, moonLight, skyFill, warmFill, bulbLights }; },
        get weather() { return typeof greenhouseWeather !== 'undefined' ? greenhouseWeather : null; },
        get localWeather() { return typeof localWeather !== 'undefined' ? localWeather : null; },
        get atmosphere() { return typeof greenhouseAtmosphere !== 'undefined' ? greenhouseAtmosphere : null; },
        get floorProps() { return typeof floorProps !== 'undefined' ? floorProps : null; },
        setWeather(nameOrState, { immediate = true } = {}) {
            if (typeof greenhouseWeather === 'undefined' || !greenhouseWeather) return null;
            if (typeof localWeather !== 'undefined' && localWeather) {
                let applied = null;
                pendingWeatherImmediate = immediate;
                try {
                    applied = localWeather.setPreset(nameOrState);
                } finally {
                    pendingWeatherImmediate = null;
                }
                if (applied === null) return null;
                return greenhouseWeather.getWeatherState();
            }
            const resolved = typeof nameOrState === 'string' && typeof getWeatherPreset === 'function'
                ? getWeatherPreset(nameOrState)
                : nameOrState;
            if (!resolved || typeof resolved !== 'object') return null;
            greenhouseWeather.setWeatherState(resolved, { immediate });
            if (typeof updatePauseWeatherLabel === 'function') updatePauseWeatherLabel(resolved);
            if (immediate && typeof syncWeatherSceneImmediate === 'function') {
                syncWeatherSceneImmediate();
            }
            return greenhouseWeather.getWeatherState();
        },
        getWeather() {
            if (typeof greenhouseWeather !== 'undefined' && greenhouseWeather) {
                return greenhouseWeather.getWeatherState();
            }
            if (typeof localWeather !== 'undefined' && localWeather) {
                return localWeather.getCurrent();
            }
            return null;
        },
        setRainIntensity(v) {
            if (typeof greenhouseWeather === 'undefined' || !greenhouseWeather) return null;
            const applied = greenhouseWeather.setRainIntensity(v);
            if (typeof syncWeatherSceneImmediate === 'function') {
                syncWeatherSceneImmediate();
            } else if (typeof greenhouseAudio !== 'undefined' && greenhouseAudio) {
                greenhouseAudio.setRainIntensity(applied);
            }
            return applied;
        },
        state() {
            return {
                sunAltDeg: +skyState.altDeg.toFixed(2),
                dayness: +currentDayness.toFixed(3),
                twilight: +skyState.twilight.toFixed(3),
                moonAltDeg: +skyState.moonAltDeg.toFixed(2),
                moonPhase: +skyState.moonPhase.toFixed(3),
                moonIntensity: moonLight ? +moonLight.intensity.toFixed(3) : null,
                moonShadow: moonLight ? moonLight.castShadow && moonLight.visible : null,
                sunIntensity: sunLight ? +sunLight.intensity.toFixed(3) : null,
                lampsOn: lampState.on,
                lampLevel: +lampState.level.toFixed(3),
                lampShadowCasters: lampShadowCount,
                exposure: +renderer.toneMappingExposure.toFixed(3),
                fogDensity: scene.fog ? +scene.fog.density.toFixed(5) : null,
                weatherKind: typeof greenhouseWeather !== 'undefined' && greenhouseWeather
                    ? greenhouseWeather.getWeatherState().kind : null,
                drawCalls: renderer.info.render.calls,
                programs: renderer.info.programs ? renderer.info.programs.length : null
            };
        }
    };
}

function setupPostProcessing() {
    // Contact occlusion, one display conversion, and fast single-pass FXAA.
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(quality.pixelRatio);
    composer.setSize(window.innerWidth, window.innerHeight);

    // N8AO renders the scene into its own beauty buffer and multiplies the
    // result by the occlusion it derives from that buffer's depth, so it takes
    // the place of RenderPass instead of following one.
    aoPass = new N8AOPass(scene, camera, window.innerWidth, window.innerHeight);
    aoPass.configuration.aoRadius = 0.28;
    aoPass.configuration.halfRes = true;
    aoPass.configuration.distanceFalloff = 0.8;
    aoPass.configuration.intensity = 1.35;
    aoPass.configuration.aoSamples = 6;
    aoPass.configuration.denoiseSamples = 3;
    aoPass.configuration.denoiseRadius = 5;
    aoPass.configuration.color = new THREE.Color(0x0b1712);
    aoPass.configuration.gammaCorrection = false;
    aoPass.autoDetectTransparency = false;
    aoPass.configuration.transparencyAware = false;
    composer.addPass(aoPass);

    composer.addPass(new OutputPass());
    // Single-pass FXAA after tone mapping replaces 3-pass SMAA (~4.4 ms GPU saved
    // per frame and fewer cold pipeline compiles) while keeping glazing bars crisp.
    fxaaPass = new ShaderPass(FXAAShader);
    const pr = renderer.getPixelRatio();
    fxaaPass.material.uniforms.resolution.value.set(1 / (window.innerWidth * pr), 1 / (window.innerHeight * pr));
    composer.addPass(fxaaPass);
}

function init() {
    // Kick off all surface & botanical WebP fetches and off-thread decodes immediately
    // so network transfer and decode overlap synchronous scene/geometry construction.
    void preloadAllSurfaceAssets();
    void preloadBotanicalAssets();

    // 1. Scene
    setupScene();

    // 2. Camera
    setupCamera();

    // 3. Renderer (PBR pipeline)
    setupRenderer();

    // 4. Lighting
    setupLighting();

    // Start HDR download immediately so network transfer & browser decode overlap
    // the synchronous procedural builds below instead of waiting 1.3+ seconds.
    woodlandReady = loadWoodlandEnvironment();
    void woodlandReady.then(result => {
        if (result.failed.length && !woodlandEnvRT) updateSunAndLighting();
    });

    // 5. Controls
    setupControls();

    // 6. Diagnostics
    setupDiagnostics();

    // 6b. Sound settings on the pause card
    setupAudioControls();

    // 7. Weather system (created before glazing so roof/wall glass shares live uniforms)
    greenhouseWeather = createGreenhouseWeather(scene, {
        bounds: GREENHOUSE_BOUNDS,
        roofShape: { wallTopY: 6, ridgeY: 11, halfWidth: 8, zMin: -45, zMax: 5 },
        getGroundHeight: getWoodlandGroundHeight,
        prefersReducedMotion,
        weather: DEFAULT_BENCHMARK_WEATHER,
        onThunder: (intensity) => greenhouseAudio.playThunder(intensity)
    });

    // 8. Build Greenhouse Environment
    buildGreenhouse();

    // 8b. Volumetric atmosphere (sunbeams, sunlit/lamp motes, woodland mist, lantern halos)
    greenhouseAtmosphere = createGreenhouseAtmosphere(scene, {
        roofShape,
        lampSlots,
        flickerLampIndex: sharedAssets._lampFlickerIndex,
        prefersReducedMotion,
        getGroundHeight: getWoodlandGroundHeight
    });

    // Every visible plant has a modeled silhouette, including the exterior trees.
    botanicalEnvironment = createBotanicalEnvironment(scene);
    buildClutter();

    // 8c. Interactive floor props (wooden crates, nested pot stacks, watering cans, broken pots/shards)
    floorProps = createInteractiveFloorProps(scene, {
        renderer,
        potMaterial: getPotMaterial(),
        soilMaterial: getSoilMaterial(),
        metalMaterial: getGlazingFrameMaterial(),
        woodMaterial: makeWoodMaterial({ repeat: [1, 1] }),
        potBodyGeometry: sharedGeometry('pot-body', createPatinaPotBodyGeometry),
        potRimGeometry: sharedGeometry('pot-rim', createPatinaPotRimGeometry),
        persist: !benchmarkMode,
        bounds: { minX: -7.75, maxX: 7.75, minZ: -44.75, maxZ: 4.75 },
        onImpact: (kind, speed, pan, detail) => greenhouseAudio.playPropImpact(kind, speed, pan, detail),
        onSettled: () => invalidateShadows(false)
    });

    // 8e. Stars + moon, so the roof isn't a black void after dark
    buildNightSky();

    // Attention uses the real plant's subtle motion and wilt, without glow cards.
    lastTaskActivity = performance.now();

    // 8f. Debug hooks — a settable astro clock, so any hour of the day can be
    // inspected without waiting for it.
    setupDebugHooks();

    // 9. Initial sun + lighting (uses real Eastern Time)
    updateSunAndLighting();
    lastSunUpdate = performance.now();
    // Lamps start already at their steady state rather than warming up on load —
    // walking into a dark greenhouse and waiting four seconds is not the effect.
    lampState.level = lampState.on ? 1 : 0;
    updateLamps(performance.now(), 0);
    syncWeatherSceneImmediate();

    // 9b. Live local weather (strictly non-blocking; disabled in benchmark mode)
    localWeather = createLocalWeatherController({
        disabled: benchmarkMode,
        search: window.location.search,
        onWeather: (wx) => {
            const immediate = pendingWeatherImmediate !== null ? pendingWeatherImmediate : !firstRenderReady;
            greenhouseWeather?.setWeatherState(wx, { immediate });
            updatePauseWeatherLabel(wx);
            if (immediate) {
                syncWeatherSceneImmediate();
            }
        }
    });
    const initialWx = localWeather.start();
    updatePauseWeatherLabel(initialWx);

    // 10. Load Saved Data + GPU-sway plant batch controller
    plantShaderController = createPlantShaderController({ prefersReducedMotion });
    loadTodosFromLocal();
    plantBatches = new PlantBatches(scene, {
        onBatchMaterial: plantShaderController.patchBatchMaterial
    });
    // Async surface factories acquire map identities after loading. Sync cloned
    // pot/soil materials and rebuild source batches once so the active save receives them.
    void texturesReady().then(() => {
        syncPlantedMaterials();
        plantBatchesDirty = true;
        invalidateShadows(false);
    });
    plantBatches.rebuild(objects);
    plantBatchesDirty = false;

    // 11. Post-processing
    setupPostProcessing();

    // Window resize handler
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('orientationchange', onWindowResize);

    // Mobile touch controls
    if (isTouchDevice) {
        document.body.classList.add('touch');
        setupTouchControls();
    }

    if (!benchmarkMode) {
        const loading = document.createElement('p');
        loading.id = 'render-status';
        loading.setAttribute('role', 'status');
        loading.textContent = 'Preparing the greenhouse…';
        instructions.append(loading);
        instructions.setAttribute('aria-busy', 'true');
        void window.greenhouseDebug.prepare().then(result => {
            renderingReady = true;
            firstRenderReady = true;
            instructions.removeAttribute('aria-busy');
            if (result.failed.length) loading.textContent = 'Some surface maps could not load. You can enter with fallback materials.';
            else loading.remove();
        }).catch(error => {
            renderingReady = true;
            firstRenderReady = true;
            instructions.removeAttribute('aria-busy');
            loading.textContent = 'Graphics preparation was interrupted. You can enter and try the scene.';
            console.warn('Greenhouse preparation:', error.message);
        });
    } else {
        // Defer first live render in benchmark mode until real textures finish loading
        // (or prepare() runs) so throwaway pre-texture fallback shaders are never compiled.
        void window.greenhouseDebug.texturesReady().then(() => { firstRenderReady = true; });
    }
}

function loadWoodlandEnvironment() {
    const url = new URL('./assets/environment/forest_slope_512.hdr', import.meta.url).href;
    loadWoodlandEnvironment.failed = false;
    return new Promise(resolve => {
        let settled = false;
        const failed = reason => {
            if (settled) return;
            settled = true;
            loadWoodlandEnvironment.failed = true;
            clearTimeout(timer);
            resolve({ loaded: [], failed: [{ url, reason }] });
        };
        // The 512x256 RGBE source supplies indirect IBL only; no photograph is drawn behind the forest.
        const timer = setTimeout(() => failed('Woodland HDR exceeded 120 seconds; using analytic sky.'), 120000);
        new RGBELoader().load(url, texture => {
            if (settled) { texture.dispose(); return; }
            settled = true;
            clearTimeout(timer);
            texture.mapping = THREE.EquirectangularReflectionMapping;
            attenuateWoodlandRadiance(texture);
            softClampWoodlandHotspots(texture);
            woodlandEnvRT = pmremGen.fromEquirectangular(texture);
            texture.dispose(); // PMREM owns its result; no visible panorama retains the source.
            updateSunAndLighting();
            resolve({ loaded: [url], failed: [] });
        }, undefined, () => failed('Woodland HDR could not load; using analytic sky.'));
    });
}

// --- PBR Texture / Material Helpers ---

function makeWoodMaterial({ repeat = [1, 1] } = {}) {
    return createScannedWoodMaterial(renderer, repeat);
}

// Vertical wall glazing — thin Fresnel glazing with shared live rain/condensation uniforms.
function getWallGlassMaterial() {
    return sharedAssets.wallGlass ||= createThinGlazing(false, greenhouseWeather?.uniforms ?? null);
}

// Roof glazing — weathered diffusing horticultural glass with roof-slope rivulets.
function getRoofGlassMaterial() {
    return sharedAssets.roofGlass ||= createThinGlazing(true, greenhouseWeather?.uniforms ?? null);
}

// Scanned corrosion and real metallic coverage on the glazing bars.
function getGlazingFrameMaterial() {
    return sharedAssets.glazingFrame ||= createScannedMetalMaterial(renderer);
}

// Edison-style bulb glass with controllable emissive (off during day, glowing at night)
function makeBulbMaterial() {
    return new THREE.MeshStandardMaterial({
        color: 0xffd29a,
        emissive: 0xffaa55,
        emissiveIntensity: 0,
        roughness: 0.25,
        metalness: 0,
        transparent: true,
        opacity: 0.85
    });
}

function getMetalFrameMaterial() {
    if (sharedAssets.frame) return sharedAssets.frame;
    sharedAssets.frame = new THREE.MeshStandardMaterial({
        color: 0x2c3a30,
        metalness: 0.85,
        roughness: 0.45,
        envMapIntensity: 0.9
    });
    return sharedAssets.frame;
}

function getDoorHandleMaterial() {
    if (sharedAssets.handle) return sharedAssets.handle;
    sharedAssets.handle = new THREE.MeshStandardMaterial({
        color: 0xc8b870,
        metalness: 0.95,
        roughness: 0.18,
        envMapIntensity: 1.2
    });
    return sharedAssets.handle;
}

function getPotMaterial() {
    if (!sharedAssets.pot) {
        sharedAssets.pot = createScannedPotMaterial(renderer);
        sharedAssets.pot.vertexColors = true;
        sharedAssets.pot.userData.plantRole = 'pot';
    }
    return sharedAssets.pot;
}

function getSoilMaterial() {
    if (!sharedAssets.soil) {
        sharedAssets.soil = createScannedSoilMaterial(renderer);
        sharedAssets.soil.vertexColors = true;
        sharedAssets.soil.userData.plantRole = 'soil';
    }
    return sharedAssets.soil;
}

function getFlatSoilMaterial() {
    if (!sharedAssets.flatSoil) {
        sharedAssets.flatSoil = createScannedSoilMaterial(renderer);
        sharedAssets.flatSoil.vertexColors = false;
    }
    return sharedAssets.flatSoil;
}

function syncPlantedMaterials() {
    let changed = false;
    const potSrc = sharedAssets.pot;
    if (potSrc && potSrc.map && sharedAssets.potVariants) {
        for (const variant of sharedAssets.potVariants) {
            if (variant.map === potSrc.map) continue;
            variant.map = potSrc.map;
            variant.normalMap = potSrc.normalMap;
            variant.roughnessMap = potSrc.roughnessMap;
            variant.normalScale.copy(potSrc.normalScale);
            variant.roughness = potSrc.roughness;
            variant.needsUpdate = true;
            changed = true;
        }
    }
    const src = sharedAssets.soil;
    if (!src || !src.map) return changed;
    for (const root of objects) {
        const soil = root.getObjectByName('potSoil');
        if (!soil || !soil.material || soil.material === src) continue;
        if (soil.material.map === src.map) continue;
        soil.material.map = src.map;
        soil.material.normalMap = src.normalMap;
        soil.material.roughnessMap = src.roughnessMap;
        soil.material.normalScale.copy(src.normalScale);
        soil.material.roughness = src.roughness;
        soil.material.needsUpdate = true;
        changed = true;
    }
    return changed;
}

// --- Static clutter props (hose, soil bags, tabletop stains) ---
// Interactive wooden crates, nested terracotta pot stacks, watering cans,
// and broken terracotta pots/shards live in realism-props.js.

function buildClutter() {
    const soilMat = getFlatSoilMaterial();
    const _m = new THREE.Matrix4();
    const _q = new THREE.Quaternion();
    const _e = new THREE.Euler();

    // --- Coiled garden hose by the door ---
    const galvMat = new THREE.MeshStandardMaterial({ color: 0x8a9298, metalness: 0.85, roughness: 0.4 });
    const hoseMat = new THREE.MeshStandardMaterial({ color: 0x274d2a, roughness: 0.6, metalness: 0 });
    const hose = new THREE.Group();
    hose.position.set(6.7, 0, 3.5);
    for (let h = 0; h < 3; h++) {
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.32 - h * 0.015, 0.028, 8, 20), hoseMat);
        loop.rotation.x = -Math.PI / 2 + (Math.random() - 0.5) * 0.12;
        loop.position.y = 0.035 + h * 0.055;
        loop.castShadow = true;
        hose.add(loop);
    }
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.16, 8), galvMat);
    nozzle.position.set(0.34, 0.05, 0.12);
    nozzle.rotation.z = Math.PI / 2.4;
    hose.add(nozzle);
    scene.add(hose);

    // --- Bags of potting soil slumped against the bases ---
    const bagMat = new THREE.MeshStandardMaterial({ color: 0x33281c, roughness: 1, metalness: 0 });
    const bags = [
        { p: [7.45, 0.3, -12.3], rot: [0, 0, 0.42], s: [1, 0.85, 0.6], spill: [7.1, -12.0] },
        { p: [7.3, 0.18, -13.4], rot: [0, 0.6, Math.PI / 2], s: [1, 0.8, 0.65], spill: null },
        { p: [-7.4, 0.31, -30.6], rot: [0, -0.3, -0.38], s: [1, 0.9, 0.6], spill: [-7.05, -30.2] }
    ];
    for (const b of bags) {
        const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.36, 4, 10), bagMat);
        bag.scale.set(b.s[0], b.s[1], b.s[2]);
        bag.position.set(b.p[0], b.p[1], b.p[2]);
        bag.rotation.set(b.rot[0], b.rot[1], b.rot[2]);
        bag.castShadow = true;
        bag.receiveShadow = true;
        scene.add(bag);
        if (!b.spill) continue;
        const bagSpill = new THREE.Mesh(new THREE.CircleGeometry(0.3, 12), soilMat);
        bagSpill.rotation.x = -Math.PI / 2;
        bagSpill.position.set(b.spill[0], 0.017, b.spill[1]);
        bagSpill.scale.set(1.3, 1, 0.9);
        scene.add(bagSpill);
    }

    // --- Water rings and dirt smudges staining the tabletops ---
    const stainCanvas = document.createElement('canvas');
    stainCanvas.width = stainCanvas.height = 128;
    const sctx = stainCanvas.getContext('2d');
    sctx.clearRect(0, 0, 128, 128);
    sctx.strokeStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < 3; i++) {
        sctx.lineWidth = 3 + Math.random() * 4;
        sctx.beginPath();
        sctx.arc(64, 64, 44 - i * 3, Math.random() * 2, Math.random() * 2 + Math.PI * (1.4 + Math.random() * 0.6));
        sctx.stroke();
    }
    sctx.fillStyle = 'rgba(255,255,255,0.22)';
    sctx.beginPath();
    sctx.arc(64, 64, 38, 0, Math.PI * 2);
    sctx.fill();
    const stainTex = new THREE.CanvasTexture(stainCanvas);
    const stainMat = new THREE.MeshBasicMaterial({
        color: 0x241608,
        alphaMap: stainTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2
    });
    const stainGeom = new THREE.PlaneGeometry(1, 1);
    stainGeom.rotateX(-Math.PI / 2);
    const STAINS = 60;
    const stains = new THREE.InstancedMesh(stainGeom, stainMat, STAINS);
    for (let i = 0; i < STAINS; i++) {
        const x = (Math.random() < 0.5 ? -3 : 3) + (Math.random() - 0.5) * 1.7;
        const z = -Math.floor(Math.random() * 10) * 4 + (Math.random() - 0.5) * 2.7;
        _e.set(0, Math.random() * Math.PI * 2, 0);
        _q.setFromEuler(_e);
        const s = 0.14 + Math.random() * 0.26;
        _m.compose(new THREE.Vector3(x, 1.0515, z), _q, new THREE.Vector3(s, 1, s));
        stains.setMatrixAt(i, _m);
    }
    stains.instanceMatrix.needsUpdate = true;
    stains.frustumCulled = false;
    scene.add(stains);
}

// Permanent saved species indices: daisy, sunflower, rose, tulip, hydrangea.
const NUM_FLOWER_VARIANTS = 5;

function buildFlowerByVariant(variantIdx) {
    return createFlowerPrototype(variantIdx);
}

function addFlowerFoliage(stem, variantIdx, positionIndex, stemMaterial) {
    const variant = ((variantIdx | 0) % 5 + 5) % 5;
    const tulip = variant === 3;
    const length = tulip ? .23 : .14;
    const width = tulip ? .052 : variant === 4 ? .092 : .066;
    const geometry = sharedGeometry(`flower-leaf-${variant}`, () =>
        createBotanicalLeafGeometry(width, length, 317 + variant * 13, { rings: 8 }));
    if (!sharedLeafMat) {
        sharedLeafMat = createBotanicalLeafMaterial();
        sharedLeafMat.userData.plantRole = 'foliage';
    }
    const leafMaterial = sharedLeafMat.clone();
    leafMaterial.userData = { ...sharedLeafMat.userData, shared: false, plantRole: 'foliage' };
    const petioleGeometry = sharedGeometry('flower-leaf-petiole', () =>
        new THREE.CylinderGeometry(.0011, .0017, .02, 6).translate(0, .01, 0));
    const count = tulip ? 3 : variant === 4 ? 6 : 5;
    const turn = slotRandom(positionIndex, 241) * Math.PI * 2;
    for (let i = 0; i < count; i++) {
        const branch = new THREE.Group();
        branch.position.y = .022 + i * (tulip ? .025 : .022);
        branch.rotation.set(.10, turn + i * 2.40, tulip ? -.42 - i * .13 : -.86 - i * .065);
        branch.scale.setScalar((tulip ? 1 : .93 - i * .06)
            * (.92 + slotRandom(positionIndex, 250 + i) * .16));
        const petiole = new THREE.Mesh(petioleGeometry, stemMaterial);
        const leaf = new THREE.Mesh(geometry, leafMaterial);
        leaf.position.y = .02 + length * .5;
        leaf.rotation.y = (slotRandom(positionIndex, 260 + i) - .5) * .32;
        leaf.name = 'Flowering plant leaf';
        petiole.castShadow = petiole.receiveShadow = leaf.castShadow = leaf.receiveShadow = true;
        branch.add(petiole, leaf);
        stem.add(branch);
    }
}

function createLeafGeometry(variant = 0) {
    sharedAssets.leafGeometries ||= new Map();
    const index = Math.abs(variant | 0) % 3;
    if (!sharedAssets.leafGeometries.has(index)) {
        const geometry = createBotanicalLeafGeometry([.152, .16, .168][index], .24, [3, 19, 41][index], { rings: 8 });
        geometry.userData.shared = true;
        sharedAssets.leafGeometries.set(index, geometry);
    }
    return sharedAssets.leafGeometries.get(index);
}

// Stem surface: faint vertical fiber streaks so stems read as plant tissue
// instead of extruded plastic. Texture is shared; the material is fresh per
// plant because updatePlantVisual tints `material.color` as health changes.
function getStemTexture() {
    if (sharedAssets.stemTex) return sharedAssets.stemTex;
    const W = 64, H = 128;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#9fb37a';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) {
        const x = Math.random() * W;
        const light = Math.random() < 0.5;
        ctx.strokeStyle = light
            ? `rgba(205, 225, 160, ${0.15 + Math.random() * 0.3})`
            : `rgba(70, 95, 45, ${0.15 + Math.random() * 0.3})`;
        ctx.lineWidth = 0.6 + Math.random() * 1.6;
        ctx.beginPath();
        ctx.moveTo(x, -4);
        ctx.lineTo(x + (Math.random() - 0.5) * 6, H + 4);
        ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    sharedAssets.stemTex = tex;
    return tex;
}

function makeStemMaterial() {
    const mat = new THREE.MeshStandardMaterial({
        color: 0x55833f,
        map: getStemTexture(),
        roughness: 0.72,
        metalness: 0
    });
    mat.userData.plantRole = 'stem';
    return mat;
}

// --- Plant Generation Logic ---
const tablePositions = []; // To track where to put next plant

function buildGreenhouse() {
    // Collect table positions for plant placement
    for (let i = 0; i < 10; i++) {
        const zPos = -i * 4;

        // Define grid points on left table (2x3 grid)
        for(let xOffset = -0.5; xOffset <= 0.5; xOffset += 1.0) {
            for(let zOffset = -1.0; zOffset <= 1.0; zOffset += 1.0) {
                tablePositions.push(new THREE.Vector3(-3 + xOffset, 1.05, zPos + zOffset));
            }
        }

        // Define grid points on right table (2x3 grid)
        for(let xOffset = -0.5; xOffset <= 0.5; xOffset += 1.0) {
            for(let zOffset = -1.0; zOffset <= 1.0; zOffset += 1.0) {
                tablePositions.push(new THREE.Vector3(3 + xOffset, 1.05, zPos + zOffset));
            }
        }
    }

    // Empty pots — InstancedMesh (one per pot piece) for all 120 positions
    createEmptyPotsInstanced();

    // Floor (interior dirt carries rising damp & moss; exterior forest floor is covered by understory)
    const floorGeometry = createWoodlandGroundGeometry();
    const floorMaterial = createScannedGroundMaterial(renderer, { organicWeathering: true });
    const forestFloorMaterial = createScannedForestFloorMaterial(renderer);
    floorMaterial.vertexColors = forestFloorMaterial.vertexColors = true;
    const floor = new THREE.Mesh(floorGeometry, [floorMaterial, forestFloorMaterial]);
    floor.name = "Scanned woodland earth";
    floor.receiveShadow = true;
    scene.add(floor);
    createWoodlandUnderstory(scene);
    greenhouseGroundDetails = buildGreenhouseGroundDetails(scene, renderer, {
        weatherUniforms: greenhouseWeather?.uniforms ?? null
    });

    buildPottingBenches(scene, renderer);
    const numTables = 10;
    const tableSpacing = 4;

    // Greenhouse Structure
    const glassMat = getWallGlassMaterial();
    const roofGlassMat = getRoofGlassMaterial();
    const glazingFrameMat = getGlazingFrameMaterial();

    const ghGroup = new THREE.Group();

    const woodMat = makeWoodMaterial();
    // Weathered wood for the rafters/trusses — darker, more saturated
    const rafterMat = makeWoodMaterial();

    // Waist-level Wood Bases
    const baseHeight = 1.2;
    const wallHeight = 4.8; // glass section height (top of glass at y=6)
    const totalLength = 50;
    const totalWidth = 16;
    const zCenter = -20;
    const wallTopY = baseHeight + wallHeight; // 6
    const ridgeY = wallTopY + 5;               // 11 — peak of gable roof
    const halfWidth = totalWidth / 2;          // 8
    const slopeRise = ridgeY - wallTopY;       // 5
    const slopeRun = halfWidth;                // 8
    const slopeLength = Math.hypot(slopeRun, slopeRise); // ~9.434
    const slopeAngle = Math.atan2(slopeRise, slopeRun);  // ~32°

    // Publish the roof planes for buildSunShafts()
    roofShape.wallTopY = wallTopY;
    roofShape.ridgeY = ridgeY;
    roofShape.halfWidth = halfWidth;
    roofShape.zMin = -45;
    roofShape.zMax = -45 + totalLength;

    // Individual weatherboards carry real joints and physical grain scale.
    // The old 50 m box stretched one wood image across the entire wall.
    const doorWidth = 2.0;
    const backBaseLeftWidth = (totalWidth - doorWidth) / 2;
    const dadoMat = createScannedWoodMaterial(renderer, [1, 1], { organicWeathering: true });
    function dadoRun(length, x, z, angle = 0) {
        const run = new THREE.Group();
        run.position.set(x, 0, z);
        run.rotation.y = angle;
        const sections = Math.ceil(length / 2.5), span = length / sections;
        for (let row = 0; row < 6; row++) for (let col = 0; col < sections; col++) {
            const g = timberUV(new THREE.BoxGeometry(span - .003, .197, .11), row + col);
            const plank = new THREE.Mesh(g, dadoMat);
            plank.position.set(-length / 2 + span * (col + .5), .1 + row * .2, (row % 2) * .002);
            plank.castShadow = plank.receiveShadow = true;
            run.add(plank);
        }
        const cap = new THREE.Mesh(timberUV(new THREE.BoxGeometry(length, .045, .21)), dadoMat);
        cap.position.y = 1.19;
        cap.castShadow = cap.receiveShadow = true;
        run.add(cap);
        ghGroup.add(run);
    }
    dadoRun(totalLength, -8, zCenter, Math.PI / 2);
    dadoRun(totalLength, 8, zCenter, Math.PI / 2);
    dadoRun(totalWidth, 0, -45);
    dadoRun(backBaseLeftWidth, -doorWidth / 2 - backBaseLeftWidth / 2, 5);
    dadoRun(backBaseLeftWidth, doorWidth / 2 + backBaseLeftWidth / 2, 5);

    // Glass Walls (above the wood base). The panes are slightly thinner than
    // the bases and sunk 3 cm into them: if the glass bottom face sits exactly
    // on the base top face the two coplanar surfaces z-fight, which showed up
    // as violent flickering along the ledge whenever the camera moved nearby.
    const glassSink = 0.03;
    const glassWallH = wallHeight + glassSink;
    const glassWallY = baseHeight - glassSink + glassWallH / 2;
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.008, glassWallH, totalLength), glassMat);
    leftWall.position.set(-8, glassWallY, zCenter);
    leftWall.castShadow = false;
    leftWall.receiveShadow = true;
    ghGroup.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.008, glassWallH, totalLength), glassMat);
    rightWall.position.set(8, glassWallY, zCenter);
    rightWall.castShadow = false;
    rightWall.receiveShadow = true;
    ghGroup.add(rightWall);

    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(totalWidth, glassWallH, 0.008), glassMat);
    frontWall.position.set(0, glassWallY, -45);
    frontWall.castShadow = false;
    frontWall.receiveShadow = true;
    ghGroup.add(frontWall);

    // Back Wall Glass (also with a gap for the door)
    const backWallLeft = new THREE.Mesh(new THREE.BoxGeometry(backBaseLeftWidth, glassWallH, 0.008), glassMat);
    backWallLeft.position.set(-doorWidth / 2 - backBaseLeftWidth / 2, glassWallY, 5);
    backWallLeft.castShadow = false;
    backWallLeft.receiveShadow = true;
    ghGroup.add(backWallLeft);

    const backWallRight = new THREE.Mesh(new THREE.BoxGeometry(backBaseLeftWidth, glassWallH, 0.008), glassMat);
    backWallRight.position.set(doorWidth / 2 + backBaseLeftWidth / 2, glassWallY, 5);
    backWallRight.castShadow = false;
    backWallRight.receiveShadow = true;
    ghGroup.add(backWallRight);

    // Top glass above the door — offset 16 cm behind the wall plane so its side
    // faces sit at the same x=±1 planes as the wall-glass end faces but in a
    // disjoint z range (coplanar-but-overlapping faces z-fight), and its bottom
    // edge is buried inside the oversized door-frame header below.
    const doorHeight = 4.0;
    if (baseHeight + wallHeight > doorHeight) {
        const topGlass = new THREE.Mesh(
            new THREE.BoxGeometry(doorWidth, wallTopY - (doorHeight + 0.06), 0.1),
            glassMat
        );
        topGlass.position.set(0, (doorHeight + 0.06 + wallTopY) / 2, 5.16);
        topGlass.castShadow = false;
        topGlass.receiveShadow = true;
        ghGroup.add(topGlass);
    }

    // ---- Steeple (gable) roof: two flat panels meeting at the ridge ----
    const roofGeomBox = new THREE.BoxGeometry(slopeLength, 0.008, totalLength);

    const leftRoof = new THREE.Mesh(roofGeomBox, roofGlassMat);
    leftRoof.position.set(-halfWidth / 2, (wallTopY + ridgeY) / 2, zCenter);
    leftRoof.rotation.z = slopeAngle;
    leftRoof.castShadow = false;
    leftRoof.receiveShadow = true;
    ghGroup.add(leftRoof);

    const rightRoof = new THREE.Mesh(roofGeomBox, roofGlassMat);
    rightRoof.position.set(halfWidth / 2, (wallTopY + ridgeY) / 2, zCenter);
    rightRoof.rotation.z = -slopeAngle;
    rightRoof.castShadow = false;
    rightRoof.receiveShadow = true;
    ghGroup.add(rightRoof);

    // Triangular gable ends (front and back) — glass panes filling the gable
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-halfWidth, 0);
    gableShape.lineTo(halfWidth, 0);
    gableShape.lineTo(0, slopeRise);
    gableShape.closePath();
    const gableGeom = new THREE.ExtrudeGeometry(gableShape, { depth: 0.1, bevelEnabled: false });

    const frontGable = new THREE.Mesh(gableGeom, glassMat);
    frontGable.position.set(0, wallTopY, -45);
    frontGable.rotation.y = Math.PI; // face inward
    frontGable.castShadow = false;
    frontGable.receiveShadow = true;
    ghGroup.add(frontGable);

    const backGable = new THREE.Mesh(gableGeom, glassMat);
    backGable.position.set(0, wallTopY, 5);
    backGable.castShadow = false;
    backGable.receiveShadow = true;
    ghGroup.add(backGable);

    // ---- Verdigris copper mullions (vertical bars dividing each glass wall into panes) ----
    const mullionThickness = 0.06;
    const mullionDepth = 0.08;

    // Long-wall mullions (left & right). 8 panes per wall → 9 mullions each.
    const longPanes = 8;
    const longMullionGeom = new THREE.BoxGeometry(mullionDepth, wallHeight, mullionThickness);
    for (let i = 0; i <= longPanes; i++) {
        const z = -45 + (totalLength / longPanes) * i;
        for (const x of [-halfWidth - 0.04, halfWidth + 0.04]) {
            const m = new THREE.Mesh(longMullionGeom, glazingFrameMat);
            m.position.set(x, wallTopY - wallHeight / 2, z);
            m.userData.noShadow = true;
            ghGroup.add(m);
        }
    }

    // Short-wall mullions (front & back). 4 panes per wall → 5 mullions, but skip door area on back.
    const shortPanes = 4;
    const shortMullionGeom = new THREE.BoxGeometry(mullionThickness, wallHeight, mullionDepth);
    for (let i = 0; i <= shortPanes; i++) {
        const x = -halfWidth + (totalWidth / shortPanes) * i;
        // Front wall (z = -45)
        const fm = new THREE.Mesh(shortMullionGeom, glazingFrameMat);
        fm.position.set(x, wallTopY - wallHeight / 2, -45 - 0.04);
        fm.userData.noShadow = true;
        ghGroup.add(fm);
        // Back wall (z = 5) — skip if mullion would land in the door gap
        if (Math.abs(x) > 1.05) {
            const bm = new THREE.Mesh(shortMullionGeom, glazingFrameMat);
            bm.position.set(x, wallTopY - wallHeight / 2, 5 + 0.04);
            bm.userData.noShadow = true;
            ghGroup.add(bm);
        }
    }

    // Horizontal mid-rail along all four walls (one long rail per wall)
    const midY = wallTopY - wallHeight / 2;
    const longRailGeom = new THREE.BoxGeometry(mullionDepth, mullionThickness, totalLength);
    for (const x of [-halfWidth - 0.04, halfWidth + 0.04]) {
        const rail = new THREE.Mesh(longRailGeom, glazingFrameMat);
        rail.position.set(x, midY, zCenter);
        rail.userData.noShadow = true;
        ghGroup.add(rail);
    }
    const frontRail = new THREE.Mesh(
        new THREE.BoxGeometry(totalWidth, mullionThickness, mullionDepth),
        glazingFrameMat
    );
    frontRail.position.set(0, midY, -45 - 0.04);
    frontRail.userData.noShadow = true;
    ghGroup.add(frontRail);

    // Cap rail at top of glass walls (along all four walls) — copper
    const longCapGeom = new THREE.BoxGeometry(0.12, 0.1, totalLength);
    for (const x of [-halfWidth, halfWidth]) {
        const cap = new THREE.Mesh(longCapGeom, glazingFrameMat);
        cap.position.set(x, wallTopY, zCenter);
        cap.userData.noShadow = true;
        ghGroup.add(cap);
    }
    const shortCapGeom = new THREE.BoxGeometry(totalWidth, 0.1, 0.12);
    const frontCap = new THREE.Mesh(shortCapGeom, glazingFrameMat);
    frontCap.position.set(0, wallTopY, -45);
    frontCap.userData.noShadow = true;
    ghGroup.add(frontCap);
    const backCap = new THREE.Mesh(shortCapGeom, glazingFrameMat);
    backCap.position.set(0, wallTopY, 5);
    backCap.userData.noShadow = true;
    ghGroup.add(backCap);

    // Glass Door at the back wall (entrance)
    const doorGroup = new THREE.Group();
    doorGroup.position.set(0, doorHeight / 2, 5.05); // Slightly offset from back wall

    // Door Frame — deliberately oversized. The uprights are centered exactly on
    // the x=±1 planes where the back-wall glass ends, and the header is
    // centered on the y=4 plane where the transom glass starts, so every
    // glass edge terminates INSIDE opaque frame volume. Edge-to-edge contact
    // (coplanar faces) is what caused the flickering along the door frame.
    const doorFrameMat = getMetalFrameMaterial();
    const doorFrameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, doorHeight + 0.18, 0.35), doorFrameMat);
    doorFrameLeft.position.set(-doorWidth / 2, 0.07, 0);
    doorGroup.add(doorFrameLeft);

    const doorFrameRight = new THREE.Mesh(new THREE.BoxGeometry(0.16, doorHeight + 0.18, 0.35), doorFrameMat);
    doorFrameRight.position.set(doorWidth / 2, 0.07, 0);
    doorGroup.add(doorFrameRight);

    const doorFrameTop = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 0.5, 0.16, 0.35), doorFrameMat);
    doorFrameTop.position.set(0, doorHeight / 2, 0);
    doorGroup.add(doorFrameTop);

    // Glass Pane — floats 2 cm above the floor and tucks its top edge into the
    // header so neither edge touches another surface exactly.
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(doorWidth - 0.2, doorHeight - 0.08, 0.1), glassMat);
    doorGlass.position.set(0, -0.02, 0);
    doorGlass.castShadow = false;
    doorGlass.receiveShadow = true;
    doorGroup.add(doorGlass);

    // Door handle
    const handleMat = getDoorHandleMaterial();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4), handleMat);
    handle.position.set(doorWidth / 2 - 0.2, 0, 0.15);
    doorGroup.add(handle);

    ghGroup.add(doorGroup);

    // ---- Gable trusses (weathered wood) running across the width at intervals ----
    const trussCount = 9;
    const trussSpacing = totalLength / (trussCount - 1);
    const trussBeamThickness = 0.08;
    const trussBeamGeom = new THREE.BoxGeometry(slopeLength, trussBeamThickness, trussBeamThickness);
    const tieBeamGeom = new THREE.BoxGeometry(totalWidth, trussBeamThickness, trussBeamThickness);

    for (let i = 0; i < trussCount; i++) {
        const z = -45 + i * trussSpacing;
        // Left slope beam
        const leftBeam = new THREE.Mesh(trussBeamGeom, rafterMat);
        leftBeam.position.set(-halfWidth / 2, (wallTopY + ridgeY) / 2 - 0.06, z);
        leftBeam.rotation.z = slopeAngle;
        ghGroup.add(leftBeam);
        // Right slope beam
        const rightBeam = new THREE.Mesh(trussBeamGeom, rafterMat);
        rightBeam.position.set(halfWidth / 2, (wallTopY + ridgeY) / 2 - 0.06, z);
        rightBeam.rotation.z = -slopeAngle;
        ghGroup.add(rightBeam);
        // Horizontal tie beam at wall top
        const tieBeam = new THREE.Mesh(tieBeamGeom, rafterMat);
        tieBeam.position.set(0, wallTopY - 0.05, z);
        ghGroup.add(tieBeam);
    }

    // Ridge beam along the roof apex
    const ridge = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.12, totalLength),
        rafterMat
    );
    ridge.position.set(0, ridgeY - 0.06, zCenter);
    ghGroup.add(ridge);

    // ---- Trellis: one above each row of tables (over x = ±3) ----
    const trellisY = 3.0;
    const trellisHalfWidth = 0.7;
    const trellisLengthZ = 42;          // covers tables (z 0 to -36) plus margin
    const trellisCenterZ = -18;
    const trellisStartZ = trellisCenterZ - trellisLengthZ / 2;
    const trellisLongBeamGeom = new THREE.BoxGeometry(0.07, 0.09, trellisLengthZ);
    const trellisSlatGeom = new THREE.BoxGeometry(trellisHalfWidth * 2 + 0.1, 0.04, 0.04);
    const tslatSpacing = 2;
    const tslatCount = Math.floor(trellisLengthZ / tslatSpacing);

    for (const trellisX of [-3, 3]) {
        for (const dx of [-trellisHalfWidth, trellisHalfWidth]) {
            const beam = new THREE.Mesh(trellisLongBeamGeom, rafterMat);
            beam.position.set(trellisX + dx, trellisY, trellisCenterZ);
            beam.userData.noShadow = true;
            ghGroup.add(beam);
        }
        for (let i = 0; i <= tslatCount; i++) {
            const z = trellisStartZ + i * tslatSpacing;
            const slat = new THREE.Mesh(trellisSlatGeom, rafterMat);
            slat.position.set(trellisX, trellisY + 0.05, z);
            slat.userData.noShadow = true;
            ghGroup.add(slat);
        }
    }

    // Wide wall-to-wall connector beams perpendicular to the main axis — one per
    // lamp row, so each lamp cord visibly attaches to a beam.
    const crossBeamGeom = new THREE.BoxGeometry(totalWidth - 0.2, 0.12, 0.12);
    for (let i = 0; i < numTables; i++) {
        const zPos = -i * tableSpacing;
        const beam = new THREE.Mesh(crossBeamGeom, rafterMat);
        beam.position.set(0, trellisY, zPos);
        beam.userData.noShadow = true;
        ghGroup.add(beam);
    }

    // ---- Hooded Edison pendant lamps: one over each table (20 total) ----
    // Lamp components are instanced by piece — 6 InstancedMesh draws total
    // covering all 20 lamps.
    const numLamps = numTables * 2; // 20
    const lampPositions = [];
    for (let i = 0; i < numTables; i++) {
        const zPos = -i * tableSpacing;
        for (const lx of [-3, 3]) lampPositions.push(new THREE.Vector3(lx, 0, zPos));
    }

    // Geometry / position constants
    const cordHeight = 0.3;
    const cordCenterY = trellisY - cordHeight / 2;
    const cordBottomY = trellisY - cordHeight;
    const hoodHeight = 0.22;
    const hoodRimR = 0.3;
    const hoodCenterY = cordBottomY - hoodHeight / 2;
    const hoodBottomY = cordBottomY - hoodHeight;
    // Bulb nests up inside the shade at the reflector's focus (only the tip of
    // the glass peeks below the rim) instead of dangling under it.
    const bulbY = hoodBottomY + 0.05;

    // Shared materials — keep ONE per piece so `bulbMat.emissiveIntensity = ...`
    // updates all 20 bulbs in a single write.
    const cordMat = new THREE.MeshBasicMaterial({ color: 0x1f140b });
    const socketMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.55, metalness: 0.7 });
    // Painted metal, and metal does not glow. It had a warm emissive before,
    // which lit the *outside* of the shade too and turned every lamp into a
    // floating ember. The bulb is the only thing here that emits; the shade's job
    // is to be opaque and aim the light down, which the geometry already does —
    // the bulb sits 5 cm up inside the rim, and on the few lamps that cast
    // shadows the hood genuinely occludes the upward half of the bulb's output.
    const hoodMat = new THREE.MeshStandardMaterial({
        color: 0x3a2515,
        roughness: 0.4,
        metalness: 0.7,
        side: THREE.DoubleSide
    });
    const filamentMat = new THREE.MeshBasicMaterial({ color: 0xffaa55 });
    const bulbMat = makeBulbMaterial();
    bulbMeshes.length = 0; // reset (in case of any re-init)

    // Geometries
    const cordGeom = new THREE.CylinderGeometry(0.008, 0.008, cordHeight, 6);
    const socketGeom = new THREE.CylinderGeometry(0.038, 0.046, 0.07, 12);
    // Parabolic shade: radius widens from the socket neck to the rim while the
    // profile drops quadratically — a wide reflector dish with the bulb at its
    // focus, throwing the light down across the whole table.
    const hoodProfile = [];
    const HOOD_SEGS = 10;
    for (let s = 0; s <= HOOD_SEGS; s++) {
        const t = s / HOOD_SEGS;
        hoodProfile.push(new THREE.Vector2(
            0.045 + (hoodRimR - 0.045) * t,
            hoodHeight * (1 - t * t)
        ));
    }
    const hoodGeom = new THREE.LatheGeometry(hoodProfile, 24);
    hoodGeom.translate(0, -hoodHeight / 2, 0); // center on origin like the other pieces
    const bulbGeom = new THREE.SphereGeometry(0.05, 12, 10);
    bulbGeom.scale(1, 1.25, 1);
    const filamentGeom = new THREE.TorusGeometry(0.012, 0.002, 4, 10);

    const cordsMesh = new THREE.InstancedMesh(cordGeom, cordMat, numLamps);
    const socketsMesh = new THREE.InstancedMesh(socketGeom, socketMat, numLamps);
    const hoodsMesh = new THREE.InstancedMesh(hoodGeom, hoodMat, numLamps);
    const bulbsMesh = new THREE.InstancedMesh(bulbGeom, bulbMat, numLamps);
    const filamentsMesh = new THREE.InstancedMesh(filamentGeom, filamentMat, numLamps);
    [cordsMesh, socketsMesh, hoodsMesh, bulbsMesh, filamentsMesh].forEach(m => {
        m.userData.detail = true;
    });

    // Volumetric lantern glow halos & soft lit-air veils live in realism-atmosphere.js.
    shaftMeshes.length = 0;

    // The one bad fixture. Fixed index rather than random so it is always the
    // same lamp between reloads — a flicker that moves house every session reads
    // as a rendering glitch, not as a fixture that needs replacing.
    const FLICKER_LAMP = 7;

    const _lm = new THREE.Matrix4();
    const _lq = new THREE.Quaternion();
    const _ls = new THREE.Vector3(1, 1, 1);
    lampSlots.length = 0;
    for (let i = 0; i < numLamps; i++) {
        const p = lampPositions[i];
        const flickers = i === FLICKER_LAMP;
        _lm.compose(new THREE.Vector3(p.x, cordCenterY,             p.z), _lq, _ls);
        cordsMesh.setMatrixAt(i, _lm);
        _lm.compose(new THREE.Vector3(p.x, cordBottomY + 0.03,      p.z), _lq, _ls);
        socketsMesh.setMatrixAt(i, _lm);
        _lm.compose(new THREE.Vector3(p.x, hoodCenterY,             p.z), _lq, _ls);
        hoodsMesh.setMatrixAt(i, _lm);
        // The flickering lamp's bulb is built separately below with its own
        // material, so that its glass can dim with the light. The instanced bulbs
        // all share one material and cannot be varied per instance.
        _lm.compose(
            new THREE.Vector3(p.x, bulbY, p.z), _lq,
            flickers ? new THREE.Vector3(0, 0, 0) : _ls
        );
        bulbsMesh.setMatrixAt(i, _lm);
        filamentsMesh.setMatrixAt(i, _lm);

        lampSlots.push({ pos: new THREE.Vector3(p.x, bulbY, p.z), flicker: flickers });
    }

    // Its own bulb + filament, at full scale where the instanced pair is zeroed.
    const soloBulbMat = makeBulbMaterial();
    const soloFilamentMat = new THREE.MeshBasicMaterial({ color: 0xffaa55 });
    const soloBulb = new THREE.Mesh(bulbGeom, soloBulbMat);
    const soloFilament = new THREE.Mesh(filamentGeom, soloFilamentMat);
    const fp = lampPositions[FLICKER_LAMP];
    soloBulb.position.set(fp.x, bulbY, fp.z);
    soloFilament.position.copy(soloBulb.position);
    soloBulb.userData.detail = true;
    soloFilament.userData.detail = true;
    ghGroup.add(soloBulb, soloFilament);

    // Hooded lamps are spotlights: one cached shadow view instead of six cube
    // faces. A tight 4-light pool follows the camera (halving fragment lighting
    // loops on every PBR surface); the nearest two cast tight bench shadows.
    lampShadowCount = 2;
    for (let i = 0; i < 4; i++) {
        // 2700 K tungsten. Decay 2 is the physical inverse square; with it the
        // pool of light on the bench falls off fast enough that the aisle between
        // two lamps stays genuinely dim.
        const light = new THREE.SpotLight(0xffa957, 0, 11, 1.12, 0.72, 2);
        light.target.position.copy(lampSlots[i].pos).add(new THREE.Vector3(0, -3, 0));
        ghGroup.add(light.target);
        light.userData.slot = i;
        light.position.copy(lampSlots[i].pos);
        if (i < lampShadowCount) {
            light.castShadow = true;
            light.shadow.mapSize.set(512, 512);
            light.shadow.camera.near = 0.18;
            // Tight frustum covering bulb (y=2.53) down to floor (y=0) with margin.
            light.shadow.camera.far = 3.6;
            light.shadow.bias = -0.00006;
            light.shadow.normalBias = 0.004;
            light.shadow.radius = 3;
            // Rebuild only when lamps are actually lit and after reassignment/changes.
            light.shadow.autoUpdate = false;
            light.shadow.needsUpdate = false;
        }
        ghGroup.add(light);
        bulbLights.push(light);
    }

    // Module-shared references for night-mode updates.
    sharedAssets._bulbMat = bulbMat;
    sharedAssets._soloBulbMat = soloBulbMat;
    sharedAssets._shaftMat = null;
    sharedAssets._lampFlickerIndex = FLICKER_LAMP;

    [cordsMesh, socketsMesh, hoodsMesh, bulbsMesh, filamentsMesh].forEach(m => {
        m.instanceMatrix.needsUpdate = true;
        ghGroup.add(m);
    });

    // Selectively set shadow casting/receiving:
    // - Skip detail & noShadow meshes (mullions, slats, bulbs) for shadows;
    //   transparent glazing never casts shadows (0 extra shadow-map draws) but
    //   always receives shadows so trees and rafters block phantom sun glare.
    // - Opaque structural meshes still cast and receive shadows.
    ghGroup.traverse(obj => {
        if (!obj.isMesh) return;
        const isDetail = obj.userData.detail === true;
        const noShadow = isDetail || obj.userData.noShadow === true;
        const isGlass = obj.material === glassMat || obj.material === roofGlassMat;
        if (obj.material === woodMat || obj.material === rafterMat) timberUV(obj.geometry);
        if (obj.material === glazingFrameMat) metalUV(obj.geometry);
        obj.castShadow = !noShadow && !isGlass;
        obj.receiveShadow = isGlass || !noShadow;
    });

    mergeStaticArchitecture(ghGroup);
    scene.add(ghGroup);
}

// --- Lamps: the shadow-caster pool and the filament ramp ---
let lampMotes = null;
let lampMoths = null;

// Hand the shadow-casting lights to the fixtures nearest the camera. The lamps
// are identical, so which light object sits in which fixture is unobservable —
// what matters is that the pool's members never change their castShadow flag,
// because that would alter numSpotLightShadows and recompile every material.
const _lampOrder = [];
let lastLampAssign = 0;
function assignLampLights(now) {
    if (!bulbLights.length || !lampSlots.length) return;
    if (now - lastLampAssign < 300) return;
    lastLampAssign = now;
    if (_lampOrder.length !== lampSlots.length) {
        _lampOrder.length = 0;
        for (let i = 0; i < lampSlots.length; i++) _lampOrder.push(i);
    }
    const scratch = assignLampLights._scratch || (assignLampLights._scratch = {
        dists: [],
        desired0: new Set(),
        desired1: new Set(),
        avail0: [],
        avail1: []
    });
    const dists = scratch.dists;
    const cam = camera.position;
    for (let i = 0; i < lampSlots.length; i++) {
        dists[i] = lampSlots[i].pos.distanceToSquared(cam);
    }
    _lampOrder.sort((a, b) => dists[a] - dists[b]);

    // Reserve the nearest fixtures for shadow casters with 0.5 m² hysteresis
    // so walking across a bench midpoint never flaps shadow maps back and forth.
    let shadowCount = 0;
    for (let i = 0; i < bulbLights.length; i++) {
        if (bulbLights[i].castShadow) shadowCount++;
    }
    const desired0 = scratch.desired0;
    const desired1 = scratch.desired1;
    desired0.clear();
    desired1.clear();
    const cutoffDist = shadowCount > 0 && shadowCount <= _lampOrder.length
        ? dists[_lampOrder[shadowCount - 1]]
        : -1;
    for (let i = 0; i < bulbLights.length && desired0.size < shadowCount; i++) {
        const light = bulbLights[i];
        if (!light.castShadow) continue;
        const slotIdx = light.userData.slot;
        if (slotIdx >= 0 && slotIdx < lampSlots.length && dists[slotIdx] <= cutoffDist + 0.5) {
            desired0.add(slotIdx);
        }
    }
    for (let i = 0; i < _lampOrder.length && desired0.size < shadowCount; i++) {
        desired0.add(_lampOrder[i]);
    }
    const nonShadowCount = bulbLights.length - shadowCount;
    for (let i = 0; i < _lampOrder.length && desired1.size < nonShadowCount; i++) {
        const slotIdx = _lampOrder[i];
        if (!desired0.has(slotIdx)) desired1.add(slotIdx);
    }

    const avail0 = scratch.avail0;
    const avail1 = scratch.avail1;
    avail0.length = 0;
    avail1.length = 0;
    for (const slotIdx of desired0) {
        let kept = false;
        for (let i = 0; i < bulbLights.length; i++) {
            if (bulbLights[i].castShadow && bulbLights[i].userData.slot === slotIdx) { kept = true; break; }
        }
        if (!kept) avail0.push(slotIdx);
    }
    for (const slotIdx of desired1) {
        let kept = false;
        for (let i = 0; i < bulbLights.length; i++) {
            if (!bulbLights[i].castShadow && bulbLights[i].userData.slot === slotIdx) { kept = true; break; }
        }
        if (!kept) avail1.push(slotIdx);
    }

    // Skip rendering spotlight shadows while lamps are dark in daylight.
    const lampsLit = lampState.level === undefined || lampState.level > 0.004;
    let a0 = 0, a1 = 0;
    lampState.flickerLight = -1;
    for (let i = 0; i < bulbLights.length; i++) {
        const light = bulbLights[i];
        const isShadow = light.castShadow;
        const desired = isShadow ? desired0 : desired1;
        if (!desired.has(light.userData.slot)) {
            light.userData.slot = isShadow ? avail0[a0++] : avail1[a1++];
        }
        const slot = lampSlots[light.userData.slot];
        if (isShadow && lampsLit && !light.position.equals(slot.pos)) {
            light.shadow.needsUpdate = true;
        }
        light.position.copy(slot.pos);
        light.target.position.copy(slot.pos);
        light.target.position.y -= 3;
        if (slot.flicker) lampState.flickerLight = i;
    }
}

// Something that casts a shadow has appeared, moved or gone. Shadow maps here are
// on-demand (see setupLighting), so only active lights are marked dirty unless forced.
function invalidateShadows(force = false) {
    if (sunLight && (force || sunLight.intensity > 0.001)) sunLight.shadow.needsUpdate = true;
    if (moonLight && (force || moonLight.intensity > 0.001)) moonLight.shadow.needsUpdate = true;
    const lampsActive = force || typeof lampState === 'undefined' || lampState.level === undefined || lampState.level > 0.004;
    if (lampsActive) {
        for (const light of bulbLights) {
            if (light.castShadow) light.shadow.needsUpdate = true;
        }
    }
}

// Peak candela per bulb. Decay 2 is a true inverse square, so this is the value
// at one metre — the bench sits 1.5 m under the bulb and gets about half of it.
const LAMP_PEAK = 7.5;
const _lampColor = new THREE.Color();
const _lampWarm = new THREE.Color(0xffd5ad); // warm-white horticultural fixtures

// Filament ramp. A cold tungsten bulb does not snap on: it glows dull red, then
// climbs to colour over a couple of seconds. `level` chases the switch state and
// everything the lamps drive is derived from it.
function updateLamps(now, delta) {
    const target = lampState.on ? 1 : 0;
    const rate = delta / (lampState.on ? LAMP_WARMUP : LAMP_COOLDOWN);
    lampState.level = target > lampState.level
        ? Math.min(target, lampState.level + rate)
        : Math.max(target, lampState.level - rate);

    const lvl = lampState.level;
    // Indirect lamp bounce follows the filament, including snapped debug clocks.
    // Zero during full daytime / when lamps are off so no invisible floating
    // point light reflects as phantom orbs on the left and right glass walls.
    warmFill.intensity = 2.4 * (1 - currentDayness) * lvl;
    const lit = lvl > 0.004;
    const wasLit = !!lampState._wasLit;
    lampState._wasLit = lit;
    // Radiant output climbs far faster than temperature, so the perceived
    // brightness curve is steep while the colour is still crawling up from ember.
    const glow = Math.pow(lvl, 2.2);
    const t = now / 1000;

    // The bad fixture. Two beat frequencies plus a rare deeper dip, so it reads
    // as a loose connection rather than a sine wave.
    const jitter = 0.5 + 0.5 * Math.sin(t * 11.3) * Math.sin(t * 4.7 + 1.3);
    const dip = Math.max(0, Math.sin(t * 0.83) - 0.93) * 9; // ~0 most of the time
    lampState.flicker = Math.max(0.35, 1 - 0.14 * jitter - 0.4 * dip);

    // Colour: dull orange ember at the bottom of the ramp to 2700 K at the top.
    _lampColor.setHex(0xff4a08).lerp(_lampWarm, THREE.MathUtils.smoothstep(lvl, 0.05, 0.75));

    for (let i = 0; i < bulbLights.length; i++) {
        const light = bulbLights[i];
        light.visible = true;
        if (!lit) { light.intensity = 0; continue; }
        if (!wasLit && light.castShadow) light.shadow.needsUpdate = true;
        const f = i === lampState.flickerLight ? lampState.flicker : 1;
        light.intensity = LAMP_PEAK * glow * f;
        light.color.copy(_lampColor);
    }

    // 19 bulbs share one material, so this is a single write.
    if (sharedAssets._bulbMat) sharedAssets._bulbMat.emissiveIntensity = glow * 1.8;
    if (sharedAssets._soloBulbMat) {
        sharedAssets._soloBulbMat.emissiveIntensity = glow * 1.8 * lampState.flicker;
    }
    if (sharedAssets._shaftMat) {
        sharedAssets._shaftMat.uniforms.uIntensity.value = glow * 0.035;
        sharedAssets._shaftMat.uniforms.uFlicker.value = lampState.flicker;
    }
    for (const mesh of shaftMeshes) mesh.visible = lit;
    if (lampMotes) {
        lampMotes.visible = lit;
        const u = sharedAssets._moteMat.uniforms;
        u.uTime.value = t;
        u.uLevel.value = glow;
        u.uFlicker.value = lampState.flicker;
    }
    if (lampMoths) {
        lampMoths.visible = lit;
        const u = sharedAssets._mothMat.uniforms;
        u.uTime.value = t;
        u.uLevel.value = THREE.MathUtils.smoothstep(lvl, 0.35, 1.0);
    }
}

// --- Per-slot pot character ---
//
// 120 pots on identical 1 m centres is the single most artificial thing about a
// room like this; a real bench has them shoved about, turned any which way, in
// three sizes and four firings, with gaps where someone took one away. This table
// gives every slot a fixed personality.
//
// It is hashed from the slot index rather than drawn from Math.random() on
// purpose. Only positionIndex survives in localStorage, so a random table would
// re-roll every reload and a pot you planted yesterday would be a different size
// and colour today; a hash means slot 47 is the same slightly-large pinkish pot
// leaning north-east forever.
const POT_HUE_VARIANTS = 5;
const potJitter = [];

// Cheap integer hash → [0,1). Three decorrelated streams per slot from one seed.
function slotRandom(index, stream) {
    let h = (index * 374761393 + stream * 668265263) | 0;
    h = (h ^ (h >>> 13)) * 1274126177 | 0;
    h = h ^ (h >>> 16);
    return ((h >>> 0) % 100000) / 100000;
}

function buildPotJitter(count) {
    potJitter.length = 0;
    for (let i = 0; i < count; i++) {
        const r = (s) => slotRandom(i, s);
        // Every 11th slot or so is bare bench — someone took that pot away. The
        // gap is what makes the rest look placed rather than tiled.
        const missing = r(6) < 0.085;
        potJitter.push({
            // ±10 % of the 1 m grid pitch.
            dx: (r(1) - 0.5) * 0.2,
            dz: (r(2) - 0.5) * 0.2,
            ry: r(3) * Math.PI * 2,
            // ±15 % on scale. Applied to the pot only, so a small pot does not
            // also mean a small plant.
            s: 1 + (r(4) - 0.5) * 0.3,
            hue: Math.floor(r(5) * POT_HUE_VARIANTS),
            missing,
            // Exactly one pot has been knocked over and left there.
            tipped: false
        });
    }
    // Pick the tipped one from the slots that have a pot, near the front of the
    // house where it will actually be seen. It is not plantable — a pot lying on
    // its side is not a pot you put a seed in.
    for (let i = 6; i < Math.min(count, 40); i++) {
        if (!potJitter[i].missing) { potJitter[i].tipped = true; break; }
    }
    return potJitter;
}

// Terracotta comes out of the kiln a different colour every firing. Five tinted
// clones of the one pot material, so the variation costs five materials rather
// than 120 — and the instanced empty pots can reach the same five colours through
// instanceColor, which keeps a planted pot the same colour as the empty one it
// replaced.
function getPotVariantColors() {
    if (!sharedAssets.potTints) sharedAssets.potTints = getRealisticPotTints();
    return sharedAssets.potTints;
}

function getPotVariantMaterial(hue = 0) {
    if (!sharedAssets.potVariants) {
        const base = getPotMaterial();
        const tints = getPotVariantColors();
        sharedAssets.potVariants = tints.map(tint => {
            const m = base.clone();
            m.color.copy(tint);
            m.userData = { ...base.userData, shared: true, plantRole: 'pot' };
            return m;
        });
    }
    const idx = ((hue | 0) % sharedAssets.potVariants.length + sharedAssets.potVariants.length) % sharedAssets.potVariants.length;
    return sharedAssets.potVariants[idx];
}

function sharedGeometry(key, create) {
    sharedAssets.geometryCache ||= new Map();
    if (!sharedAssets.geometryCache.has(key)) {
        const geometry = create();
        geometry.userData.shared = true;
        sharedAssets.geometryCache.set(key, geometry);
    }
    return sharedAssets.geometryCache.get(key);
}

function buildPotMeshes(group, jitter) {
    const potMat = jitter ? getPotVariantMaterial(jitter.hue) : getPotMaterial();
    const baseSoil = getSoilMaterial();
    const soilMat = baseSoil.clone();
    soilMat.userData = { ...baseSoil.userData, shared: false, plantRole: 'soil' };
    potMat.userData.shared = true;

    // Sub-group so the pot can be scaled and turned without touching the plant
    // growing out of it. gatherIntersectables looks inside groups flagged this way
    // so the pot stays clickable.
    const pot = new THREE.Group();
    pot.userData.isPotGroup = true;
    if (jitter) {
        pot.rotation.y = jitter.ry;
        pot.scale.setScalar(jitter.s);
    }
    group.add(pot);

    const saucer = new THREE.Mesh(
        sharedGeometry('pot-saucer', createPotSaucerGeometry),
        potMat
    );
    saucer.position.y = 0;
    saucer.castShadow = true;
    saucer.receiveShadow = true;
    pot.add(saucer);

    const body = new THREE.Mesh(
        sharedGeometry('pot-body', createPatinaPotBodyGeometry),
        potMat
    );
    body.position.y = 0.1;
    body.castShadow = true;
    body.receiveShadow = true;
    pot.add(body);

    const rim = new THREE.Mesh(
        sharedGeometry('pot-rim', createPatinaPotRimGeometry),
        potMat
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.205;
    rim.castShadow = true;
    rim.receiveShadow = true;
    pot.add(rim);

    // Organic mounded soil with per-plant moisture-reactive tinting
    const soil = new THREE.Mesh(
        sharedGeometry('pot-soil', createPatinaSoilGeometry),
        soilMat
    );
    soil.name = 'potSoil';
    soil.position.y = 0.18;
    soil.scale.y = 0.45;
    soil.receiveShadow = true;
    soil.castShadow = true;
    pot.add(soil);
}

function createEmptyPotsInstanced() {
    const count = tablePositions.length;
    const potMat = getPotMaterial();
    const soilMat = getSoilMaterial();
    const jitter = buildPotJitter(count);
    const tints = getPotVariantColors();

    const saucerGeom = sharedGeometry('pot-saucer', createPotSaucerGeometry);
    const bodyGeom = sharedGeometry('pot-body', createPatinaPotBodyGeometry);
    const rimGeom = sharedGeometry('pot-rim', createPatinaPotRimGeometry);
    const soilGeom = sharedGeometry('pot-soil', createPatinaSoilGeometry);

    const saucers = new THREE.InstancedMesh(saucerGeom, potMat, count);
    const bodies = new THREE.InstancedMesh(bodyGeom, potMat, count);
    const rims = new THREE.InstancedMesh(rimGeom, potMat, count);
    const soils = new THREE.InstancedMesh(soilGeom, soilMat, count);

    [saucers, bodies, rims, soils].forEach(m => {
        m.castShadow = true;
        m.receiveShadow = true;
        m.userData.isEmptyPotMesh = true;
    });

    for (let i = 0; i < count; i++) {
        emptyPotOccupied.push(false);
        writeEmptyPotMatrices(bodies, rims, soils, saucers, i);
        // Firing colour. The clay itself is one texture; this is the per-pot tint
        // the plant's own material will match when the slot gets planted.
        const c = tints[jitter[i].hue];
        saucers.setColorAt(i, c);
        bodies.setColorAt(i, c);
        rims.setColorAt(i, c);
    }
    saucers.instanceMatrix.needsUpdate = true;
    bodies.instanceMatrix.needsUpdate = true;
    rims.instanceMatrix.needsUpdate = true;
    soils.instanceMatrix.needsUpdate = true;
    if (saucers.instanceColor) saucers.instanceColor.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    if (rims.instanceColor) rims.instanceColor.needsUpdate = true;

    scene.add(saucers);
    scene.add(bodies);
    scene.add(rims);
    scene.add(soils);

    emptyPotInstances = { saucers, bodies, rims, soils };
    buildTippedBenchPot();
}

const _potTmpMatrix = new THREE.Matrix4();
const _potNoRot = new THREE.Quaternion();
const _potRimRot = new THREE.Quaternion();
const _potJitRot = new THREE.Quaternion();
const _potZeroScale = new THREE.Matrix4().makeScale(0, 0, 0);
const _potYAxis = new THREE.Vector3(0, 1, 0);
const _potXAxis = new THREE.Vector3(1, 0, 0);
const _potScale = new THREE.Vector3();
const _potSoilScale = new THREE.Vector3();
const _potTmpVec = new THREE.Vector3();

// One place that knows where an unoccupied pot sits, so createEmptyPotsInstanced
// and setEmptyPotOccupied cannot drift apart on the jitter.
function writeEmptyPotMatrices(bodies, rims, soils, saucers, index) {
    const j = potJitter[index];
    // Missing and tipped slots have no upright instanced pot. The tipped one is a
    // separate little group; the missing ones are bare bench. Both are excluded
    // from planting for free, because a zero-scale instance cannot be hit by the
    // raycast that opens the "plant a seed here" prompt.
    if (j.missing || j.tipped) {
        bodies.setMatrixAt(index, _potZeroScale);
        rims.setMatrixAt(index, _potZeroScale);
        soils.setMatrixAt(index, _potZeroScale);
        if (saucers) saucers.setMatrixAt(index, _potZeroScale);
        return;
    }
    const p = tablePositions[index];
    const x = p.x + j.dx;
    const z = p.z + j.dz;
    _potJitRot.setFromAxisAngle(_potYAxis, j.ry);
    _potScale.setScalar(j.s);
    _potSoilScale.set(j.s, j.s * 0.45, j.s);
    if (saucers) {
        _potTmpMatrix.compose(_potTmpVec.set(x, p.y, z), _potJitRot, _potScale);
        saucers.setMatrixAt(index, _potTmpMatrix);
    }
    // Scaling a pot about its own base, not its middle, or a big pot sinks into
    // the bench and a small one floats above it.
    _potTmpMatrix.compose(_potTmpVec.set(x, p.y + 0.1 * j.s, z), _potJitRot, _potScale);
    bodies.setMatrixAt(index, _potTmpMatrix);
    _potRimRot.setFromAxisAngle(_potXAxis, Math.PI / 2).premultiply(_potJitRot);
    _potTmpMatrix.compose(_potTmpVec.set(x, p.y + 0.205 * j.s, z), _potRimRot, _potScale);
    rims.setMatrixAt(index, _potTmpMatrix);
    _potTmpMatrix.compose(_potTmpVec.set(x, p.y + 0.18 * j.s, z), _potJitRot, _potSoilScale);
    soils.setMatrixAt(index, _potTmpMatrix);
}

function setEmptyPotOccupied(index, occupied) {
    if (!emptyPotInstances) return;
    emptyPotOccupied[index] = occupied;

    const { saucers, bodies, rims, soils } = emptyPotInstances;
    if (occupied) {
        // Hide via zero-scale matrix
        if (saucers) saucers.setMatrixAt(index, _potZeroScale);
        bodies.setMatrixAt(index, _potZeroScale);
        rims.setMatrixAt(index, _potZeroScale);
        soils.setMatrixAt(index, _potZeroScale);
    } else {
        writeEmptyPotMatrices(bodies, rims, soils, saucers, index);
    }
    // A saved to-do from before pots had personalities can land on the slot that
    // now holds the tipped pot. The plant wins; the wreckage gets tidied away.
    if (tippedPot && tippedPot.userData.slot === index) tippedPot.visible = !occupied;
    if (saucers) saucers.instanceMatrix.needsUpdate = true;
    bodies.instanceMatrix.needsUpdate = true;
    rims.instanceMatrix.needsUpdate = true;
    soils.instanceMatrix.needsUpdate = true;
}

// The one pot somebody knocked over and never picked up, lying on the bench in
// its own slot with its soil tipped out beside it.
let tippedPot = null;
function buildTippedBenchPot() {
    const index = potJitter.findIndex(j => j.tipped);
    if (index < 0) return;
    const p = tablePositions[index];
    const j = potJitter[index];
    const g = new THREE.Group();
    g.userData.slot = index;
    g.position.set(p.x + j.dx, p.y, p.z + j.dz);
    g.rotation.y = j.ry;

    const potMat = getPotVariantMaterial(j.hue);
    const soilMat = getFlatSoilMaterial();

    const body = new THREE.Mesh(
        sharedGeometry('pot-body', createPatinaPotBodyGeometry), potMat);
    body.rotation.z = Math.PI / 2;
    body.position.set(0, 0.155, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const rim = new THREE.Mesh(
        sharedGeometry('pot-rim', createPatinaPotRimGeometry), potMat);
    rim.rotation.y = Math.PI / 2;
    rim.position.set(0.1, 0.155, 0);
    g.add(rim);

    // The soil that came out of it, in a fan away from the mouth.
    const spill = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), soilMat);
    spill.rotation.x = -Math.PI / 2;
    spill.position.set(0.22, 0.006, 0);
    spill.scale.set(1.5, 1, 0.85);
    g.add(spill);
    for (let i = 0; i < 5; i++) {
        const r = slotRandom(index, 20 + i);
        const crumb = new THREE.Mesh(new THREE.SphereGeometry(0.012 + r * 0.014, 5, 4), soilMat);
        crumb.position.set(0.18 + r * 0.3, 0.012, (slotRandom(index, 30 + i) - 0.5) * 0.28);
        g.add(crumb);
    }
    scene.add(g);
    tippedPot = g;
}

function createPlant(todoData, isLoad = false) {
    let positionIndex = todoData.positionIndex;
    if (positionIndex === undefined) {
        console.error("No position index provided for plant.");
        return false;
    }

    const pos = tablePositions[positionIndex];

    // Hide the instanced empty pot at this slot (the plant brings its own pot meshes)
    setEmptyPotOccupied(positionIndex, true);

    // If a plant already lives here, dispose of it before creating the replacement
    const existingObjIndex = objects.findIndex(obj => obj.userData.positionIndex === positionIndex);
    if (existingObjIndex > -1) {
        const existingObj = objects[existingObjIndex];
        scene.remove(existingObj);
        disposeHierarchy(existingObj);
        objects.splice(existingObjIndex, 1);
    }

    // Plant Group. The slot's jitter moves the whole plant, so a planted pot sits
    // exactly where the empty one it replaced was standing.
    const jitter = potJitter[positionIndex];
    const plantGroup = new THREE.Group();
    plantGroup.position.copy(pos);
    if (jitter) plantGroup.position.x += jitter.dx, plantGroup.position.z += jitter.dz;
    plantGroup.userData = {
        id: todoData.id,
        positionIndex: positionIndex,
        isEmpty: false
    };

    // 1. Pot + saucer + moisture-reactive soil
    buildPotMeshes(plantGroup, jitter);
    // Soil surface rises and falls with the pot's scale, so the stem has to
    // follow it or a big pot buries its seedling and a small one floats it.
    const soilY = 0.2 * (jitter ? jitter.s : 1);

    if (todoData.completed) {
        // Short thin stem — flower is the star, not the stalk.
        const stemHeight = 0.18;
        const stemGeom = sharedGeometry('flower-stem', () => new THREE.CylinderGeometry(0.006, 0.009, stemHeight, 10).translate(0, stemHeight / 2, 0));
        const plantMat = makeStemMaterial();
        const stem = new THREE.Mesh(stemGeom, plantMat);
        stem.position.y = soilY;
        stem.castShadow = true;
        // Keep the age-based growth the plant had when it was completed — without
        // this, completing a mature plant would shrink it back to seedling size.
        stem.scale.setScalar(growthScaleFor(todoData));
        plantGroup.add(stem);

        // Pick a flower variant. New completions get an explicit random pick saved to
        // todoData.flowerVariant; legacy completions without one fall back to a
        // deterministic pick keyed off the todo id, so the chosen flower is permanent.
        const variantIdx = (typeof todoData.flowerVariant === 'number')
            ? todoData.flowerVariant
            : Math.abs(todoData.id || 0);
        const flower = buildFlowerByVariant(variantIdx);
        flower.position.y = stemHeight + 0.015;
        flower.scale.setScalar(1.7);
        stem.add(flower);
        addFlowerFoliage(stem, variantIdx, positionIndex, plantMat);

        // Slight bend
        stem.rotation.x = Math.PI / 14;
        stem.rotation.z = (slotRandom(positionIndex, 240) - 0.5) * 0.12;

        // Completed blooming pots sit in rich, well-tended damp soil.
        const soilMesh = plantGroup.getObjectByName('potSoil');
        if (soilMesh?.material?.color) computeSoilMoistureColor(100, 0.45, soilMesh.material.color);
    } else {
        if (!sharedLeafMat) {
            sharedLeafMat = createBotanicalLeafMaterial();
            sharedLeafMat.userData.plantRole = 'foliage';
        }
        const plantMat = makeStemMaterial();
        const perPlantLeafMat = sharedLeafMat.clone();
        perPlantLeafMat.userData = { ...sharedLeafMat.userData, shared: false, plantRole: 'foliage' };
        buildGrowingPlantDetails({
            plantGroup,
            positionIndex,
            soilY,
            stemMaterial: plantMat,
            leafMaterial: perPlantLeafMat,
            sharedGeometry
        });
    }

    // Save reference for interaction and updates
    objects.push(plantGroup);
    intersectablesDirty = true;
    scene.add(plantGroup);

    // Bind mesh to data
    todoData.mesh = plantGroup;

    if (!todoData.completed) {
        updatePlantVisual(todoData);
    }

    plantBatchesDirty = true;

    // A new shadow caster on the bench — the on-demand shadow maps need to know.
    invalidateShadows(false);

    return true;
}

// --- Sky positions (SunCalc algorithms) and day/night lighting ---
//
// Shared celestial plumbing. These were local to computeSunPosition until the moon
// needed the same right-ascension/declination/sidereal-time chain; keeping one copy
// means the sun and the moon can never drift out of the same coordinate frame.
const ASTRO = (() => {
    const rad = Math.PI / 180;
    const J1970 = 2440588;
    const J2000 = 2451545;
    const e = rad * 23.4397; // obliquity of the Earth

    const toDays = (d) => (d.getTime() / 86400000 - 0.5 + J1970) - J2000;

    const rightAsc = (l, b) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
    const decl = (l, b) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
    const azimuthFn = (H, phi, dec) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
    const altitudeFn = (H, phi, dec) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
    const sidereal = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;

    // Geocentric ecliptic coordinates of the sun.
    const sunCoords = (d) => {
        const M = rad * (357.5291 + 0.98560028 * d);                       // mean anomaly
        const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M)
                       + 0.0003 * Math.sin(3 * M));                        // equation of the centre
        const L = M + C + rad * 102.9372 + Math.PI;                        // ecliptic longitude
        return { ra: rightAsc(L, 0), dec: decl(L, 0) };
    };

    // Geocentric ecliptic coordinates of the moon, plus its distance in km.
    const moonCoords = (d) => {
        const L = rad * (218.316 + 13.176396 * d);                         // ecliptic longitude
        const M = rad * (134.963 + 13.064993 * d);                         // mean anomaly
        const F = rad * (93.272 + 13.229350 * d);                          // mean distance
        const l = L + rad * 6.289 * Math.sin(M);
        const b = rad * 5.128 * Math.sin(F);
        return { ra: rightAsc(l, b), dec: decl(l, b), dist: 385001 - 20905 * Math.cos(M) };
    };

    return { rad, toDays, azimuthFn, altitudeFn, sidereal, sunCoords, moonCoords };
})();

function computeSunPosition(date, lat, lng) {
    const { rad, toDays, sidereal, sunCoords, azimuthFn, altitudeFn } = ASTRO;
    const d = toDays(date);
    const c = sunCoords(d);
    const lw = rad * -lng;
    const phi = rad * lat;
    const H = sidereal(d, lw) - c.ra;

    return {
        altitude: altitudeFn(H, phi, c.dec),      // radians; >0 means above horizon
        azimuth: azimuthFn(H, phi, c.dec) + Math.PI // radians from north (0=N, π/2=E, π=S, 3π/2=W)
    };
}

function computeMoonPosition(date, lat, lng) {
    const { rad, toDays, sidereal, moonCoords, azimuthFn, altitudeFn } = ASTRO;
    const d = toDays(date);
    const c = moonCoords(d);
    const lw = rad * -lng;
    const phi = rad * lat;
    const H = sidereal(d, lw) - c.ra;
    return {
        altitude: altitudeFn(H, phi, c.dec),
        azimuth: azimuthFn(H, phi, c.dec) + Math.PI,
        distance: c.dist
    };
}

// Illuminated fraction, and the roll angle of the bright limb on screen. Without
// the angle a gibbous moon looks wrong — the terminator has to tilt with the
// sun's direction relative to the moon, not sit vertically.
function computeMoonIllumination(date) {
    const { toDays, sunCoords, moonCoords } = ASTRO;
    const d = toDays(date);
    const s = sunCoords(d);
    const m = moonCoords(d);
    const SUN_DIST = 149598000; // km
    const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec)
              + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
    const inc = Math.atan2(SUN_DIST * Math.sin(phi), m.dist - SUN_DIST * Math.cos(phi));
    const angle = Math.atan2(
        Math.cos(s.dec) * Math.sin(s.ra - m.ra),
        Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra)
    );
    return { fraction: (1 + Math.cos(inc)) / 2, angle };
}

// --- Night sky: stars and the moon, seen through the roof glass ---
//
// The overcast sky fills canopy gaps. Stars add restrained radiance over it;
// the opaque moon disc and modeled forest occlude them through thin glazing.
// Celestial materials bypass distance fog, which would otherwise swallow
// everything at the 1.4 km sky-dome distance.
const STAR_COUNT = 1600;
const STAR_RADIUS = 200;
let nightSky = null, starField = null, starRig = null, moonDisc = null;

function buildNightSky() {
    nightSky = new THREE.Group();
    nightSky.userData.detail = true;

    // ---- Stars ----
    // A random catalogue, not a real one, so absolute orientation is meaningless;
    // what matters is that it turns about the true celestial pole at the true rate.
    const pos = new Float32Array(STAR_COUNT * 3);
    const mag = new Float32Array(STAR_COUNT);
    const phase = new Float32Array(STAR_COUNT);
    const tint = new Float32Array(STAR_COUNT * 3);
    const c = new THREE.Color();
    for (let i = 0; i < STAR_COUNT; i++) {
        // Uniform on the sphere, but skip most of the lower hemisphere — it is
        // under the floor and behind the tree line either way.
        const y = Math.pow(Math.random(), 0.75) * 1.1 - 0.1;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const a = Math.random() * Math.PI * 2;
        pos[i * 3] = Math.cos(a) * r * STAR_RADIUS;
        pos[i * 3 + 1] = y * STAR_RADIUS;
        pos[i * 3 + 2] = Math.sin(a) * r * STAR_RADIUS;
        // Magnitude distribution: a great many faint ones, a handful of bright.
        mag[i] = Math.pow(Math.random(), 2.6);
        phase[i] = Math.random();
        // Mostly blue-white, a minority warm — real star colours are subtle.
        const t = Math.random();
        if (t < 0.7) c.setHSL(0.58, 0.18, 0.94);
        else if (t < 0.9) c.setHSL(0.11, 0.30, 0.92);
        else c.setHSL(0.05, 0.45, 0.88);
        tint[i * 3] = c.r; tint[i * 3 + 1] = c.g; tint[i * 3 + 2] = c.b;
    }
    const starGeom = new THREE.BufferGeometry();
    starGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeom.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
    starGeom.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    starGeom.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));

    const starMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uNight: { value: 0 },
            uPixelRatio: { value: 1 }
        },
        vertexShader: `
            attribute float aMag;
            attribute float aPhase;
            attribute vec3 aTint;
            uniform float uTime;
            uniform float uNight;
            uniform float uPixelRatio;
            varying float vBright;
            varying vec3 vTint;
            void main() {
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                // Brighter stars scintillate faster; the phase offset stops the
                // whole sky pulsing in unison.
                float twinkle = 0.78 + 0.22 * sin(uTime * (0.7 + aMag * 2.2) + aPhase * 6.2832);
                vBright = (0.12 + aMag) * twinkle * uNight;
                vTint = aTint;
                // Fixed screen size — these are at infinity, so no attenuation —
                // and hard-clamped: an unclamped point that drifts near the camera
                // rasterises as a screen-filling quad on ANGLE/Metal.
                gl_PointSize = clamp((0.85 + aMag * 2.4) * uPixelRatio, 1.0, 6.0);
            }
        `,
        fragmentShader: `
            varying float vBright;
            varying vec3 vTint;
            void main() {
                vec2 p = gl_PointCoord - 0.5;
                float r2 = dot(p, p);
                if (r2 > 0.25) discard;
                // Soft core so the bigger stars don't read as flat discs.
                float core = 1.0 - smoothstep(0.01, 0.25, r2);
                float b = vBright * core;
                if (b < 0.004) discard;
                // Add radiance over the cloud sky; never replace it with dark pixels.
                gl_FragColor = vec4(vTint * b, 1.0);
            }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false
    });

    starField = new THREE.Points(starGeom, starMat);
    starField.frustumCulled = false;
    starField.renderOrder = -2; // first transparent layer; solid forest depth still occludes it
    // Own group so the sidereal rotation applies to the stars only, not the moon.
    starRig = new THREE.Group();
    starRig.add(starField);
    nightSky.add(starRig);

    // ---- Moon ----
    // Physical apparent diameter: 0.52 degrees at the 200 m celestial dome distance.
    const moonGeom = new THREE.PlaneGeometry(1.75, 1.75);
    const moonMat = new THREE.ShaderMaterial({
        uniforms: {
            uFraction: { value: 1 },     // illuminated fraction, 0 new .. 1 full
            uLimbAngle: { value: 0 },    // roll of the bright limb, radians
            uNight: { value: 0 },
            uColor: { value: new THREE.Color(0xfff6e2).multiplyScalar(3.1) }
        },
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uFraction;
            uniform float uLimbAngle;
            uniform float uNight;
            uniform vec3 uColor;
            varying vec2 vUv;
            float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            void main() {
                vec2 p = (vUv - 0.5) * 2.0;
                float r2 = dot(p, p);
                if (r2 > 1.0) discard;
                // Rotate so the bright limb lies on +x, then cut the terminator.
                float ca = cos(-uLimbAngle), sa = sin(-uLimbAngle);
                vec2 q = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
                // Terminator is an ellipse: at full it sits off the left edge, at
                // half it runs down the middle, at new it clears the right edge.
                float halfW = sqrt(max(0.0, 1.0 - q.y * q.y));
                float term = (1.0 - 2.0 * uFraction) * halfW;
                float lit = smoothstep(term - 0.07, term + 0.07, q.x);
                // Earthshine: the dark limb is never truly black, and it shows most
                // when there is least sunlit disc to overpower it.
                lit = max(lit, 0.045 * (1.0 - uFraction));
                float limb = sqrt(max(0.0, 1.0 - r2));
                float shade = mix(0.70, 1.0, pow(limb, 0.45));         // limb darkening
                float mare = 0.87 + 0.13 * hash(floor(p * 6.0));       // hint of maria
                float b = lit * shade * mare * uNight;
                if (b < 0.002) discard;
                gl_FragColor = vec4(uColor * b, 1.0);
            }
        `,
        transparent: false,
        depthWrite: true, // the visible disc occludes additive stars behind it
        fog: false
    });
    moonDisc = new THREE.Mesh(moonGeom, moonMat);
    moonDisc.frustumCulled = false;
    moonDisc.renderOrder = -1; // last of the background, still before the world
    nightSky.add(moonDisc);

    nightSky.visible = false;
    scene.add(nightSky);
}

const _polarAxis = new THREE.Vector3();
const _moonDir = new THREE.Vector3();

// Positions the sky. Cheap enough for the 30 s sun tick — stars move 0.125° in
// that time — so this rides along with updateSunAndLighting.
function placeNightSky(date, nightness) {
    if (!nightSky) return;
    // The modeled canopy writes depth and naturally occludes the celestial sky.
    nightSky.visible = nightness > 0.01;
    if (!nightSky.visible) return;

    // Overcast gaps reveal a restrained star field only after dusk.
    starField.material.uniforms.uNight.value = Math.pow(nightness, 4) * 0.3;
    starField.material.uniforms.uPixelRatio.value = renderer.getPixelRatio();

    // Turn the catalogue about the true north celestial pole, which sits due
    // north at an altitude equal to the latitude, at the true sidereal rate.
    const lat = SUN_LOCATION.lat * Math.PI / 180;
    _polarAxis.set(0, Math.sin(lat), -Math.cos(lat)).normalize();
    const lst = ASTRO.sidereal(ASTRO.toDays(date), ASTRO.rad * -SUN_LOCATION.lng);
    starRig.quaternion.setFromAxisAngle(_polarAxis, -lst);

    const moon = computeMoonPosition(date, SUN_LOCATION.lat, SUN_LOCATION.lng);
    const lit = computeMoonIllumination(date);
    // Below the horizon it is simply not there.
    const up = moon.altitude > 0;
    moonDisc.visible = up;
    if (up) {
        _moonDir.set(
            Math.sin(moon.azimuth) * Math.cos(moon.altitude),
            Math.sin(moon.altitude),
            -Math.cos(moon.azimuth) * Math.cos(moon.altitude)
        );
        moonDisc.position.copy(_moonDir).multiplyScalar(STAR_RADIUS * 0.96);
        moonDisc.lookAt(nightSky.position); // the group sits on the camera
        moonDisc.material.uniforms.uFraction.value = lit.fraction;
        moonDisc.material.uniforms.uLimbAngle.value = lit.angle;
        // Fade out through dawn along with the stars, and dim it near the horizon
        // the way real extinction does.
        const lowFade = THREE.MathUtils.smoothstep(moon.altitude, 0.0, 0.22);
        moonDisc.material.uniforms.uNight.value = nightness * lowFade;
    }
}

// Per-frame: keep the dome centred on the camera so the stars sit at infinity
// instead of parallaxing across a 50 m greenhouse, and advance the twinkle.
function updateNightSky(time) {
    if (!nightSky || !nightSky.visible) return;
    nightSky.position.copy(camera.position);
    starField.material.uniforms.uTime.value = time * 0.001;
}

function updateSunAndLighting() {
    if (!sky || !sunLight) return;

    const now = sunClockNow();
    const sun = computeSunPosition(now, SUN_LOCATION.lat, SUN_LOCATION.lng);
    const elev = sun.altitude;
    const azim = sun.azimuth;
    const altDeg = elev * 180 / Math.PI;

    // World convention: north = -Z, east = +X.
    const dir = new THREE.Vector3(
        Math.sin(azim) * Math.cos(elev),
        Math.sin(elev),
        -Math.cos(azim) * Math.cos(elev)
    );

    sky.material.uniforms.sunPosition.value.copy(dir);
    fitForestShadow(sunLight, dir);
    sunDir.copy(dir);
    greenhouseAtmosphere?.setSunDirection(dir);

    // Three bands, keyed off solar elevation:
    //   day      >= +10°  full sun, hard frame shadows
    //   twilight  -6°..+10°  sun ramps out, blue hour, lamps come up
    //   night    <= -6°   civil twilight is over; ambient is near-black
    // The ramp is deliberately wide. The old one finished at +5°, which put the
    // whole of golden hour in "full day" and made sunset happen all at once.
    const dayness = THREE.MathUtils.clamp((altDeg + 6) / 16, 0, 1);
    const nightness = 1 - dayness;
    currentDayness = dayness;
    // Peaks at 1 in the middle of the twilight band, 0 at either end — the dial
    // for anything that should only happen while the sun is on the horizon.
    const twilight = 1 - Math.abs(dayness * 2 - 1);

    // Canopy-filtered daylight: muted sun, cool skylight and local warm lamps.
    baseLighting.sunIntensity = 1.65 * dayness;
    sunLight.intensity = baseLighting.sunIntensity;
    // Keep the light configuration stable; intensity changes do not compile
    // new shader variants. Shadow maps remain cached between invalidations.
    sunLight.visible = true;
    // Sunlight reddens as it goes through more atmosphere. This is the
    // difference between "the sun got dimmer" and sunset.
    sunLight.color.setHex(0xfff0d6).lerp(new THREE.Color(0xff9d52), twilight * 0.85);

    // --- Moon: real position, brightness by phase ---
    const moon = computeMoonPosition(now, SUN_LOCATION.lat, SUN_LOCATION.lng);
    const moonLit = computeMoonIllumination(now);
    if (moonLight) {
        // Extinction near the horizon, same as the disc gets.
        const moonLow = THREE.MathUtils.smoothstep(moon.altitude, 0.0, 0.22);
        // Phase response is deliberately non-linear: a half moon is nowhere near
        // half as bright as a full one (roughly a tenth), because at full phase
        // the surface backscatters straight at you with no shadows on it.
        const phase = Math.pow(moonLit.fraction, 2.4);
        const moonStrength = nightness * moonLow * phase;
        // Wildly exaggerated against reality — full moonlight is about a
        // hundred-thousandth of sunlight — but the point of it here is that the
        // tree line and the far end of the house stay readable after dark, and
        // that a full moon throws a faint pattern of frame shadows on the floor.
        moonLight.intensity = 1.15 * moonStrength;
        moonLight.visible = true;
        // Retain the cached shadow configuration across the solar cycle.
        moonLight.castShadow = true;
        if (moonLight.visible) {
            fitForestShadow(moonLight, new THREE.Vector3(
                Math.sin(moon.azimuth) * Math.cos(moon.altitude),
                Math.sin(moon.altitude),
                -Math.cos(moon.azimuth) * Math.cos(moon.altitude)
            ));
        }
    }

    // A restrained approximation of light bouncing through the room keeps
    // nighttime timber readable instead of crushing every unlit face to black.
    baseLighting.skyFillIntensity = 0.25 * dayness + 0.24 * nightness;
    baseLighting.skyFillColor.setHex(0xb6dbff).lerp(_skyNightTint, nightness);
    skyFill.intensity = baseLighting.skyFillIntensity;
    skyFill.color.copy(baseLighting.skyFillColor);
    // Warm daytime wood/floor bounce lives in skyFill.groundColor so the
    // hemisphere light lifts interior timber with zero pinpoint glass orbs.
    skyFill.groundColor.setHex(0x5c4935).lerp(new THREE.Color(0x554431), nightness);
    // updateLamps() keeps the warm interior bounce in step with the filament.


    // Renderer exposure dips at night, but not as far as it used to. Raising the
    // hemisphere and IBL floors alone barely moved the room — 3x on skyFill was
    // almost invisible — because at night almost every surface is lit by the lamp
    // spots rather than by ambient, and those are already exposed correctly.
    // Exposure is the dial that actually lifts the shadows here, and ACES rolls
    // the highlights off, so the lamp pools do not blow out as it comes up.
    // Ambient is near-black now, so exposure has to come up further than before
    // to keep the room navigable — ACES rolls the highlights off, so the lamp
    // pools do not blow out as it does.
    renderer.toneMappingExposure = 1.02 * dayness + 1.35 * nightness;

    // Atmosphere. Rayleigh is what makes the sky blue, so it goes *up* through
    // twilight rather than straight down — that is the blue hour, a deep
    // saturated blue overhead once the sun is a few degrees under. Turbidity
    // (haze) peaks with it and holds the orange band low on the horizon.
    // Then both collapse for true night and the Sky mesh is hidden outright: its
    // residual pre-dawn glow used to leak through the windows, and the stars and
    // moon take over from it, so the roof is not a black void.
    sky.material.uniforms.rayleigh.value = 1.4 * dayness + 2.6 * twilight * (0.35 + 0.65 * dayness);
    sky.material.uniforms.turbidity.value = 6 * dayness + 5 * twilight + 0.6 * nightness;
    // The HDR is lighting only. All surrounding trees and ground have world depth.
    sky.visible = false;
    scene.background = null;
    placeNightSky(now, nightness);

    // --- Lamp switch, with hysteresis ---
    // A photocell has a dead band or it chatters. Below +2° they come on, and
    // they do not go off again until +3.5°, so the flip happens once per dawn and
    // once per dusk instead of oscillating around a single threshold. `level`
    // (the filament warm-up) is chased per frame in updateLamps().
    if (altDeg < LAMP_ON_ELEV) lampState.on = true;
    else if (altDeg > LAMP_OFF_ELEV) lampState.on = false;

    // Rebuild the IBL from the sky in its current state (runs at the same 30 s
    // cadence as this function — a few ms of GPU work). Collapsing rayleigh and
    // turbidity above already darkens the sky dome; the ground plane is a flat
    // colour, so it has to be dimmed by hand or it keeps up-lighting every
    // surface with daytime mossy green long after dark.
    if (woodlandEnvRT && dayness > 0.15) {
        // The photographed environment is static. Rebuilding an unused analytic
        // PMREM every solar tick introduces GPU work without changing a pixel.
        scene.environment = woodlandEnvRT.texture;
    } else if (dayness > 0.15 && !woodlandEnvRT && !loadWoodlandEnvironment.failed) {
        // Skip throwaway analytic PMREM generation while the photographed HDR
        // is already in flight; loadWoodlandEnvironment() refreshes on arrival.
    } else if (pmremGen && envSky) {
        envSky.material.uniforms.sunPosition.value.copy(dir);
        envSky.material.uniforms.rayleigh.value = sky.material.uniforms.rayleigh.value;
        envSky.material.uniforms.turbidity.value = sky.material.uniforms.turbidity.value;
        // setHex, not setRGB — setRGB writes the working (linear) space, which
        // would make this ~10x brighter than the 0x1a2018 it is meant to match.
        // The night floor is deliberately not near-zero: this ground plane is the
        // only thing filling the lower hemisphere of the IBL, so it is what keeps
        // undersides and the far end of the house from going to flat black.
        if (envGroundMat) envGroundMat.color.setHex(0x1a2018).multiplyScalar(0.28 + 0.72 * dayness);
        const old = envRT;
        envRT = pmremGen.fromScene(envScene, 0.04);
        scene.environment = woodlandEnvRT && dayness > 0.15 ? woodlandEnvRT.texture : envRT.texture;
        if (old) old.dispose();
    }

    // Lamp brightness, bulb emissive and the atmospheric halos follow lampState.level,
    // which is ramped per frame — see updateLamps().

    for (const mat of [sharedAssets.wallGlass, sharedAssets.roofGlass]) {
        if (!mat) continue;
        mat.color.copy(mat.userData.dayTint).lerp(_WHITE, nightness * 0.22 + twilight * 0.34);
        mat.roughness = THREE.MathUtils.lerp(
            mat.userData.dayRoughness, mat.userData.nightRoughness, nightness);
    }

    // Humid haze. Densest through twilight — cool air over a warm wet floor is
    // exactly when a greenhouse fogs.
    if (scene.fog) {
        baseLighting.fogDensity = 0.020 + nightness * 0.006 + twilight * 0.003;
        baseLighting.fogColor
            .setHex(0x667568)
            .lerp(_fogTwilightTint, twilight * 0.3)
            .lerp(_fogNightTint, nightness * nightness);
        scene.fog.density = baseLighting.fogDensity;
        scene.fog.color.copy(baseLighting.fogColor);
    }

    // Layer live weather modulation (sun clarity, fog density, storm lightning) over solar base.
    const currentWx = greenhouseWeather ? greenhouseWeather.getWeatherState() : DEFAULT_BENCHMARK_WEATHER;
    const currentFlash = greenhouseWeather ? greenhouseWeather.getLightningFlash() : 0;
    applyWeatherLighting(currentWx, currentFlash, true);

    // Only redraw active directional shadow maps when their light contributes.
    if (sunLight.intensity > 0.001) sunLight.shadow.needsUpdate = true;
    if (moonLight && moonLight.intensity > 0.001) moonLight.shadow.needsUpdate = true;

    // Snapshot for the diagnostics overlay.
    skyState.altDeg = altDeg;
    skyState.twilight = twilight;
    skyState.moonAltDeg = moon.altitude * 180 / Math.PI;
    skyState.moonPhase = moonLit.fraction;
}

// --- Attention: an idle nudge toward an empty pot, and a nag from a wilting one ---
//
// Both of these exist because the room is big and quiet. A greenhouse with a
// hundred identical pots gives you no idea where to start, and a plant dying
// twenty metres behind you is a thing you find out about a week later.

let lastTaskActivity = 0;          // performance.now() of the last deliberate act
const IDLE_HINT_DELAY = 6000;      // ms of not gardening before the nudge appears
const HINT_RANGE = 16;             // m — beyond this, pointing at a pot is noise

let plantHint = null;              // kept null; real plants use subtle motion instead of glow cards

// Nearest slot that has a pot in it and nothing planted. Missing and tipped slots
// are excluded for the same reason they are unclickable: you cannot plant there.
function nearestFreeSlot() {
    let best = -1, bestD = HINT_RANGE * HINT_RANGE;
    const cam = camera.position;
    for (let i = 0; i < tablePositions.length; i++) {
        if (emptyPotOccupied[i]) continue;
        const j = potJitter[i];
        if (!j || j.missing || j.tipped) continue;
        const p = tablePositions[i];
        const dx = p.x + j.dx - cam.x, dy = p.y - cam.y, dz = p.z + j.dz - cam.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
    }
    return best;
}

function updatePlantHint(now, delta) {
    if (!plantHint) return;
    const exploring = controls.isLocked || mobileActive;
    const idle = now - lastTaskActivity;
    const wants = exploring && idle > IDLE_HINT_DELAY && !prefersReducedMotion;

    const h = plantHint;
    // Re-target only while faded out, so the ring never appears to teleport
    // between benches as you walk.
    if (wants && h.level < 0.02) {
        const slot = nearestFreeSlot();
        if (slot >= 0) {
            h.slot = slot;
            const p = tablePositions[slot];
            const j = potJitter[slot];
            // Just clear of the soil mound, whose top sits about 0.24 of a pot
            // height above the bench. Level with the soil, the plane's centre is
            // buried and the ring only appears once it has spread past the rim.
            h.group.position.set(p.x + j.dx, p.y + 0.30 * j.s + 0.02, p.z + j.dz);
        } else {
            h.slot = -1;
        }
    }
    // Drop the hint if the pot it is pointing at just got planted, or if the
    // player has wandered out of range of it.
    if (h.slot >= 0 && (emptyPotOccupied[h.slot]
        || h.group.position.distanceToSquared(camera.position) > HINT_RANGE * HINT_RANGE * 1.5)) {
        h.target = 0;
    } else {
        h.target = wants && h.slot >= 0 ? 1 : 0;
    }
    // Fades in over ~0.9 s and out over ~0.35 s: an invitation should arrive
    // gently and get out of the way promptly.
    const rate = h.target > h.level ? delta / 0.9 : delta / 0.35;
    h.level = h.target > h.level
        ? Math.min(h.target, h.level + rate)
        : Math.max(h.target, h.level - rate);

    h.group.visible = h.level > 0.005;
    if (!h.group.visible) return;
    const t = now / 1000;
    h.ringMat.uniforms.uTime.value = t;
    h.ringMat.uniforms.uLevel.value = h.level;
    h.moteMat.uniforms.uTime.value = t;
    h.moteMat.uniforms.uLevel.value = h.level;
}

// --- Wilting plants asking to be noticed ---

const ATTENTION_SLOTS = 6;         // how many plants can glow at once
const attentionPool = [];          // pooled halo meshes, reassigned every second
const rattleState = { id: null, until: 0, next: 0 };
const suppressedAttention = new Set();  // ids tended this session; nag cleared
let attentionRanked = [];               // cache of the sweep below
let attentionSweep = 0;

// How badly a to-do needs looking at. Health is the right input rather than
// elapsed time, because health is the thing the player can already see: the cue
// and the plant are telling the same story.
function stalenessOf(todo) {
    if (todo.completed) return 0;
    if (suppressedAttention.has(todo.id)) return 0;
    return THREE.MathUtils.clamp((72 - todo.health) / 46, 0, 1);
}

function clearAttention(id) {
    suppressedAttention.add(id);
    if (rattleState.id === id) rattleState.id = null;
}

const _attnPos = new THREE.Vector3();

function updateAttention(now, delta) {

    // Rank the active to-dos by how much they need attention. Cheap enough at
    // this scale to do every second; there are at most 120 of them.
    let ranked = null;
    if (now - attentionSweep > 1000) {
        attentionSweep = now;
        ranked = todos
            .filter(t => !t.completed && t.mesh)
            .map(t => ({ todo: t, stale: stalenessOf(t) }))
            .filter(e => e.stale > 0.02)
            .sort((a, b) => b.stale - a.stale)
            .slice(0, ATTENTION_SLOTS);
        attentionRanked = ranked;
    }
    ranked = attentionRanked;

    for (let i = 0; i < attentionPool.length; i++) {
        const halo = attentionPool[i];
        const entry = ranked[i];
        if (!entry) { halo.visible = false; continue; }
        const mesh = entry.todo.mesh;
        halo.visible = true;
        // Centred on the plant, a little above the rim, and sized so it reads as
        // light around the plant rather than a disc behind it.
        halo.position.set(mesh.position.x, mesh.position.y + 0.24, mesh.position.z);
        const s = 0.62 + entry.stale * 0.22;
        halo.scale.set(s, s, s);
        halo.quaternion.copy(camera.quaternion);
        const u = halo.material.uniforms;
        u.uTime.value = now / 1000 + i * 1.7;   // out of step with each other
        u.uLevel.value = prefersReducedMotion ? entry.stale * 0.5 : entry.stale;
        u.uHue.value = THREE.MathUtils.smoothstep(entry.stale, 0.45, 1.0);
    }

    if (prefersReducedMotion) return;

    // --- Rattle ---
    // One plant at a time. Two plants shaking at once reads as a physics glitch;
    // one reads as something moving over there.
    if (!rattleState.id && now > rattleState.next && ranked.length) {
        // Prefer whichever candidate is closest to the edge of the frame. Motion
        // in peripheral vision is what actually turns a head — a plant rattling
        // dead centre is just a plant you were already looking at.
        let bestId = null, bestScore = -1;
        for (const e of ranked) {
            const edge = edgeProminence(e.todo.mesh);
            const score = e.stale * (0.35 + edge);
            if (score > bestScore) { bestScore = score; bestId = e.todo.id; }
        }
        rattleState.id = bestId;
        rattleState.until = now + 850;
    }

    for (const e of ranked) {
        const stem = e.todo.mesh.getObjectByName('stem');
        if (!stem) continue;
        if (e.todo.id !== rattleState.id) { stem.rotation.z = 0; continue; }
        if (now > rattleState.until) {
            stem.rotation.z = 0;
            rattleState.id = null;
            // A gap long enough that the next one is a fresh event rather than a
            // continuous twitch. Randomised so it never becomes a rhythm.
            rattleState.next = now + 2600 + Math.random() * 2600;
            continue;
        }
        const k = (rattleState.until - now) / 850;        // 1 → 0 over the burst
        const envelope = Math.sin(Math.PI * k) * k;        // quick attack, long tail
        // Centred, this is about a degree — a twitch you notice only if you happen
        // to be looking. Out at the edge of the frame it reaches nearly seven,
        // which is what actually turns a head.
        const amp = 0.07 * (0.5 + e.stale) * (0.5 + edgeProminence(e.todo.mesh) * 2.2);
        stem.rotation.z = Math.sin(now * 0.055) * envelope * amp;
    }
}

// How close to the edge of the frame this object sits, 0 in the middle and 1 in
// the periphery, falling back to 0 once it is off screen entirely (nothing is
// gained by shaking something nobody can see).
function edgeProminence(mesh) {
    _attnPos.copy(mesh.position);
    _attnPos.y += 0.3;
    _attnPos.project(camera);
    if (_attnPos.z > 1) return 0;                       // behind the camera
    const m = Math.max(Math.abs(_attnPos.x), Math.abs(_attnPos.y));
    return THREE.MathUtils.smoothstep(m, 0.35, 0.92)
         * (1 - THREE.MathUtils.smoothstep(m, 0.95, 1.25));
}

// --- Raycasting helpers — handle both regular Plant Groups and InstancedMesh empty pots ---
const _NO_HIT = Object.freeze({ kind: null });

function gatherIntersectables() {
    if (!intersectablesDirty && cachedIntersectables) return cachedIntersectables;
    const list = [];
    for (const group of objects) {
        for (const child of group.children) {
            // The pot sits in its own sub-group so per-slot rotation and scale can
            // be applied to it without also turning the plant. Reach one level in
            // for its meshes — deliberately not a full traverse, which would add
            // every petal of every flower to the per-frame raycast.
            if (child.userData && child.userData.isPotGroup) {
                for (const piece of child.children) list.push(piece);
            } else {
                list.push(child);
            }
        }
    }
    if (emptyPotInstances) {
        if (emptyPotInstances.saucers) list.push(emptyPotInstances.saucers);
        list.push(emptyPotInstances.bodies);
        list.push(emptyPotInstances.rims);
        list.push(emptyPotInstances.soils);
    }
    cachedIntersectables = list;
    intersectablesDirty = false;
    return list;
}

// Pre-filter hover raycasts by bounding sphere so looking around never walks
// 600+ meshes on the CPU while turning or walking.
function queryHoverHit() {
    raycaster.setFromCamera(mouse, camera);
    const ray = raycaster.ray;
    const ox = ray.origin.x, oy = ray.origin.y, oz = ray.origin.z;
    const dx = ray.direction.x, dy = ray.direction.y, dz = ray.direction.z;
    _hoverCandidates.length = 0;

    for (let i = 0; i < objects.length; i++) {
        const group = objects[i];
        const vx = group.position.x - ox;
        const vy = group.position.y + 0.34 - oy;
        const vz = group.position.z - oz;
        const t = vx * dx + vy * dy + vz * dz;
        if (t < -0.65) continue;
        const cx = vx - dx * t, cy = vy - dy * t, cz = vz - dz * t;
        if (cx * cx + cy * cy + cz * cz > 0.4225) continue; // 0.65 m radius
        for (let c = 0; c < group.children.length; c++) {
            const child = group.children[c];
            if (child.userData && child.userData.isPotGroup) {
                for (let p = 0; p < child.children.length; p++) _hoverCandidates.push(child.children[p]);
            } else {
                _hoverCandidates.push(child);
            }
        }
    }

    if (emptyPotInstances) {
        let nearEmpty = false;
        for (let i = 0; i < tablePositions.length; i++) {
            if (emptyPotOccupied[i]) continue;
            const j = potJitter[i];
            if (j && (j.missing || j.tipped)) continue;
            const p = tablePositions[i];
            const vx = p.x + (j ? j.dx : 0) - ox;
            const vy = p.y + 0.14 - oy;
            const vz = p.z + (j ? j.dz : 0) - oz;
            const t = vx * dx + vy * dy + vz * dz;
            if (t < -0.35) continue;
            const cx = vx - dx * t, cy = vy - dy * t, cz = vz - dz * t;
            if (cx * cx + cy * cy + cz * cz <= 0.1225) { // 0.35 m radius
                nearEmpty = true;
                break;
            }
        }
        if (nearEmpty) {
            if (emptyPotInstances.saucers) _hoverCandidates.push(emptyPotInstances.saucers);
            _hoverCandidates.push(emptyPotInstances.bodies, emptyPotInstances.rims, emptyPotInstances.soils);
        }
    }

    if (_hoverCandidates.length === 0) return _NO_HIT;
    const intersects = raycaster.intersectObjects(_hoverCandidates, false);
    return classifyHit(intersects[0]);
}

// Classify the first raycast hit. Returns { kind: 'empty'|'plant'|null, ... }
function classifyHit(hit) {
    if (!hit || !hit.object) return _NO_HIT;
    const obj = hit.object;
    if (obj.userData && obj.userData.isEmptyPotMesh) {
        const idx = hit.instanceId;
        if (idx === undefined || emptyPotOccupied[idx]) return { kind: null };
        return { kind: 'empty', index: idx };
    }
    let target = obj;
    while (target && target.userData && target.userData.id === undefined) {
        target = target.parent;
        if (!target || target === scene) return { kind: null };
    }
    if (target.userData && target.userData.id) {
        const todo = todos.find(t => t.id === target.userData.id);
        if (todo) return { kind: 'plant', todo };
    }
    return { kind: null };
}

// Table collision — block walking into or through any of the 20 tables.
// Tables are 2m (x) × 3m (z) tops centered at x = ±3, z = 0, -4, ..., -36.
// AABB is tight to the actual table edge (no player-radius buffer), so the 1m
// gaps between adjacent tables in the same row are fully walkable.
const TABLE_HALF_X = 1.0;
const TABLE_HALF_Z = 1.5;
function collidesWithTable(x, z) {
    // Quick reject outside the band that any table could occupy.
    if (z > TABLE_HALF_Z || z < -36 - TABLE_HALF_Z) return false;
    if (Math.abs(x) > 3 + TABLE_HALF_X) return false;
    for (let i = 0; i < 10; i++) {
        const tz = -i * 4;
        const dz = Math.abs(z - tz);
        if (dz >= TABLE_HALF_Z) continue;
        for (const tx of [-3, 3]) {
            if (Math.abs(x - tx) < TABLE_HALF_X) return true;
        }
    }
    return false;
}

// Helper to clean up 3D objects
function disposeHierarchy(node) {
    if (!node) return;

    if (node.children) {
        for (let i = node.children.length - 1; i >= 0; i--) {
            disposeHierarchy(node.children[i]);
        }
    }

    if (node.geometry && !node.geometry.userData.shared) {
        node.geometry.dispose();
    }

    if (node.material && !node.material.userData?.shared) {
        if (Array.isArray(node.material)) {
            node.material.forEach(mat => mat.dispose());
        } else {
            node.material.dispose();
        }
    }
}

// UI Event Listeners for adding todos
addTodoForm.addEventListener('submit', function(e) {
    e.preventDefault();

    // Validated here rather than by the `required` attribute: the native bubble
    // is positioned by the browser and lands over the 3D canvas outside the
    // dialog, where it looks like a rendering fault.
    if (!validateTitle(true)) return;

    const title = todoTitle.value.trim();
    const desc = todoDesc.value.trim();
    const urgency = currentUrgency();

    if (activePotIndex === null) {
        console.error("No pot selected to plant seed.");
        return;
    }

    const newTodo = {
        id: Date.now(),
        title: title,
        desc: desc,
        urgency: urgency,
        createdAt: Date.now(),
        lastUpdated: Date.now(),
        health: 100,
        healthAtLastUpdate: 100, // anchor for half-life decay
        positionIndex: activePotIndex,
        status: "Not Started",
        completed: false
    };

    if (createPlant(newTodo)) {
        todos.push(newTodo);
        saveTodosToLocal();
        showToast(`“${title}” planted.`);
        this.reset();
        closeAddTodoModal();
    }
});

function onWindowResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // A resize to zero area has to be ignored, not forwarded. Passing 0 through
    // composer.setSize() makes N8AO allocate 0×0 render targets, which raises
    // GL_INVALID_VALUE and leaves the AO pass permanently broken — it has no
    // reason to resize itself again once a later event brings the real size
    // back. Keeping the last good size is both harmless and self-correcting.
    if (w === 0 || h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    // composer.setSize forwards the pixel-ratio-scaled size to every pass,
    // including N8AO's beauty/depth/AO targets.
    if (composer) composer.setSize(w, h);
    if (fxaaPass) {
        const pr = renderer.getPixelRatio();
        fxaaPass.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    }
}

function animate() {
    requestAnimationFrame(animate);

    const time = performance.now();
    frameMetrics.frameMs = time - prevTime;
    renderer.info.reset();
    // Clamp so a backgrounded tab doesn't produce a giant catch-up step
    const delta = Math.min(0.1, (time - prevTime) / 1000);

    if (controls.isLocked === true || mobileActive) {
        velocity.x -= velocity.x * 10.0 * delta;
        velocity.z -= velocity.z * 10.0 * delta;

        direction.z = Number(moveForward) - Number(moveBackward);
        direction.x = Number(moveRight) - Number(moveLeft);
        direction.normalize(); // this ensures consistent movements in all directions

        if (moveForward || moveBackward) velocity.z -= direction.z * 40.0 * delta;
        if (moveLeft || moveRight) velocity.x -= direction.x * 40.0 * delta;

        // moveRight / moveForward update both x AND z when the camera faces
        // diagonally, so we can't selectively revert a single axis. Revert both
        // when a step would land inside a table — player simply stops at the wall.
        const pos = controls.getObject().position;
        const startX = pos.x;
        const startZ = pos.z;
        controls.moveRight(-velocity.x * delta);
        if (collidesWithTable(pos.x, pos.z)) {
            pos.x = startX;
            pos.z = startZ;
        }
        const midX = pos.x;
        const midZ = pos.z;
        controls.moveForward(-velocity.z * delta);
        if (collidesWithTable(pos.x, pos.z)) {
            pos.x = midX;
            pos.z = midZ;
        }

        // Greenhouse wall boundary
        if (pos.x < -7.5) pos.x = -7.5;
        if (pos.x > 7.5) pos.x = 7.5;
        if (pos.z < -44.5) pos.z = -44.5;
        if (pos.z > 4.5) pos.z = 4.5;

        // 20 Hz spatially pre-filtered hover probing; clicks always raycast immediately.
        if (time - lastHoverUpdate >= 50) {
            lastHoverUpdate = time;
            const hit = queryHoverHit();
            if (hit.kind) markTaskActivity();
            let hoverKey = '';
            let hoverText = '';
            if (hit.kind === 'empty') {
                hoverKey = 'empty';
                hoverText = 'Click to plant a new to-do';
            } else if (hit.kind === 'plant') {
                const todo = hit.todo;
                hoverKey = `p:${todo.id}:${todo.completed ? 1 : 0}:${todo.status || ''}`;
                hoverText = todo.completed
                    ? `Completed: ${todo.title}`
                    : `${todo.title}\n[${todo.status || 'Not Started'}]`;
            }
            if (hoverKey !== lastHoverKey) {
                lastHoverKey = hoverKey;
                if (hoverKey) {
                    hoverTooltip.textContent = hoverText;
                    hoverTooltip.style.display = 'block';
                } else {
                    hoverTooltip.style.display = 'none';
                }
            }
        }
    } else if (lastHoverKey !== '') {
        lastHoverKey = '';
        hoverTooltip.style.display = 'none';
    }

    // Track player ground velocity & right axis for interactive floor prop kicks.
    // Ignore instant camera teleports (> 1.5 m in one frame) so pose snaps don't launch props.
    const playerPos = controls.getObject().position;
    if (_hasPrevPlayerPos && delta > 1e-4) {
        const dx = playerPos.x - _prevPlayerPos.x;
        const dz = playerPos.z - _prevPlayerPos.z;
        if (dx * dx + dz * dz <= 2.25) {
            _playerVel.set(dx / delta, 0, dz / delta);
        } else {
            _playerVel.set(0, 0, 0);
        }
    } else {
        _playerVel.set(0, 0, 0);
        _hasPrevPlayerPos = true;
    }
    _prevPlayerPos.copy(playerPos);

    const afterInput = performance.now();
    // Update plant decay
    if (time - lastDecayUpdate >= 1000) {
        lastDecayUpdate = time;
        updateDecay();
    }

    // Refresh the real solar clock every two minutes; shadow maps are cached.
    if (!sunClockOverride && time - lastSunUpdate > 120000) {
        lastSunUpdate = time;
        updateSunAndLighting();
    }

    // Lamps run per frame, not on the solar tick: the filament warm-up is a
    // few seconds long and the shadow-caster assignment follows the camera.
    assignLampLights(time);
    updateLamps(time, delta);

    // Attention cues. Only sync the single actively rattling plant (plus one reset frame).
    updatePlantHint(time, delta);
    updateAttention(time, delta);

    if (plantBatchesDirty) { plantBatches.rebuild(objects); plantBatchesDirty = false; }
    const activeRattleId = rattleState.id;
    if (activeRattleId !== null || lastRattleSyncedId !== null) {
        for (let i = 0; i < attentionRanked.length; i++) {
            const todo = attentionRanked[i].todo;
            if (todo.id === activeRattleId || todo.id === lastRattleSyncedId) {
                plantBatches?.sync(todo.mesh);
            }
        }
        lastRattleSyncedId = activeRattleId;
    }

    const timeSec = time * 0.001;
    botanicalEnvironment?.update?.(timeSec);

    // Zero-CPU GPU plant air-draft sway, live weather, volumetric atmosphere, and floor prop physics.
    _wxWeatherStep.time = timeSec;
    _wxWeatherStep.dt = delta;
    _wxWeatherStep.dayness = currentDayness;
    _wxWeatherStep.nightness = 1 - currentDayness;
    _wxWeatherStep.twilight = skyState.twilight;
    greenhouseWeather?.update(_wxWeatherStep);

    const wx = greenhouseWeather ? greenhouseWeather.getWeatherState() : DEFAULT_BENCHMARK_WEATHER;
    const lightning = greenhouseWeather ? greenhouseWeather.getLightningFlash() : 0;
    applyWeatherLighting(wx, lightning, false);

    _wxPlantStep.time = timeSec;
    _wxPlantStep.dt = delta;
    _wxPlantStep.dayness = currentDayness;
    _wxPlantStep.lampLevel = lampState.level;
    _wxPlantStep.sunDir = sunDir;
    _wxPlantStep.rainIntensity = wx.rainIntensity;
    _wxPlantStep.wetness = greenhouseWeather?.uniforms?.uWetness?.value;
    plantShaderController?.update(_wxPlantStep);

    _wxAtmoState.time = timeSec;
    _wxAtmoState.dt = delta;
    _wxAtmoState.dayness = currentDayness;
    _wxAtmoState.nightness = 1 - currentDayness;
    _wxAtmoState.twilight = skyState.twilight;
    _wxAtmoState.sunDir = sunDir;
    _wxAtmoState.lampLevel = lampState.level;
    _wxAtmoState.lampFlicker = lampState.flicker;
    _wxAtmoState.fogColor = scene.fog?.color;
    _wxAtmoState.rainIntensity = wx.rainIntensity;
    _wxAtmoState.snowIntensity = wx.snowIntensity;
    _wxAtmoState.sunbeamScale = wx.sunbeamScale;
    _wxAtmoState.cloudCover = wx.cloudCover;
    _wxAtmoState.fogDensity = wx.fogDensity;
    _wxAtmoState.lightningFlash = lightning;
    greenhouseAtmosphere?.update(_wxAtmoState);
    if (floorProps) {
        const m = camera.matrixWorld.elements;
        _camRight.set(m[0], m[1], m[2]);
        floorProps.update(playerPos, _playerVel, delta, time, _camRight);
    }

    // Star dome tracks the camera; twinkle needs a per-frame clock.
    updateNightSky(time);

    // Ambient beds + rain-on-glass + winter wind whisper follow dayness & live weather.
    _wxAudioState.rainIntensity = wx.rainIntensity;
    _wxAudioState.snowIntensity = wx.snowIntensity;
    _wxAudioState.windSpeed = wx.windSpeedKmh;
    greenhouseAudio.update(currentDayness, _wxAudioState);

    prevTime = time;

    // Defer live frames until textures and GPU warmup complete so throwaway
    // pre-texture shaders are never compiled during startup.
    if (!renderingReady && (!benchmarkMode || !firstRenderReady)) return;

    const beforeRender = performance.now();
    frameProfiler.begin();
    const afterGpuQuery = performance.now();
    if (composer) {
        composer.render();
    } else {
        renderer.render(scene, camera);
    }
    frameProfiler.end();

    frameMetrics.cpuMs = performance.now() - time;
    frameMetrics.calls = renderer.info.render.calls;
    frameMetrics.triangles = renderer.info.render.triangles;
    frameMetrics.pixelRatio = renderer.getPixelRatio();
    frameMetrics.gpuMs = frameProfiler.gpuMs;
    if (benchmarkMode && frameMetrics.cpuMs > 20) {
        slowFrames.push({ at: time, cpuMs: frameMetrics.cpuMs, inputMs: afterInput - time,
            updateMs: beforeRender - afterInput, queryMs: afterGpuQuery - beforeRender,
            renderMs: performance.now() - afterGpuQuery, calls: frameMetrics.calls,
            programs: renderer.info.programs.length, camera: camera.position.toArray() });
        if (slowFrames.length > 30) slowFrames.shift();
    }
    if (stats && stats.dom.style.display !== 'none') stats.update();
    updateDiagPanel(time);
}

function updateDiagPanel(time) {
    if (!diagPanel || diagPanel.style.display === 'none') return;
    if (time - diagLastUpdate < 250) return;
    diagLastUpdate = time;

    const info = renderer.info;
    const lights = { dir: 0, spot: 0, point: 0, hemi: 0 };
    scene.traverse(obj => {
        if (!obj.isLight || !obj.visible) return;
        if (obj.isDirectionalLight) lights.dir++;
        else if (obj.isSpotLight) lights.spot++;
        else if (obj.isPointLight) lights.point++;
        else if (obj.isHemisphereLight) lights.hemi++;
    });

    const sunVec = sky && sky.material && sky.material.uniforms.sunPosition.value;
    const sunAlt = sunVec
        ? Math.round(Math.asin(Math.max(-1, Math.min(1, sunVec.y))) * 180 / Math.PI)
        : '-';

    const cam = controls.getObject().position;
    const activeCount = todos.filter(t => !t.completed).length;
    const completedCount = todos.length - activeCount;
    const bulbsOn = `${lampState.on ? 'ON' : 'off'} ${lampState.level.toFixed(2)}`;
    const wxDiag = greenhouseWeather ? greenhouseWeather.getWeatherState() : null;
    const weatherText = wxDiag
        ? `${wxDiag.kind}${wxDiag.rainIntensity >= 0.01 ? ` · rain ${Math.round(wxDiag.rainIntensity * 100)}%` : ''}${wxDiag.snowIntensity >= 0.01 ? ` · snow ${Math.round(wxDiag.snowIntensity * 100)}%` : ''}`
        : '-';
    const propStats = floorProps ? floorProps.stats() : null;
    const propsText = propStats ? `${propStats.activeProps}/${propStats.totalProps} awake` : '-';
    const programs = info.programs ? info.programs.length : '-';

    diagPanel.textContent = [
        '── GPU ─────────────',
        `Draw calls   ${info.render.calls}`,
        `Triangles    ${info.render.triangles.toLocaleString()}`,
        `Geometries   ${info.memory.geometries}`,
        `Textures     ${info.memory.textures}`,
        `Programs     ${programs}`,
        '',
        '── Lights ──────────',
        `Directional  ${lights.dir}`,
        `Spot         ${lights.spot}`,
        `Point        ${lights.point}`,
        `Hemisphere   ${lights.hemi}`,
        `Lamps        ${bulbsOn}`,
        `Lamp shadows ${lampShadowCount}`,
        '',
        '── World ───────────',
        `Sun alt      ${sunAlt}°`,
        `Dayness      ${currentDayness.toFixed(2)}`,
        `Twilight     ${skyState.twilight.toFixed(2)}`,
        `Moon         ${skyState.moonAltDeg.toFixed(0)}° ${(skyState.moonPhase * 100).toFixed(0)}%`
            + (moonLight && moonLight.visible ? ` ${moonLight.intensity.toFixed(2)}` : ' —'),
        `Exposure     ${renderer.toneMappingExposure.toFixed(2)}`,
        `Weather      ${weatherText}`,
        `Props        ${propsText}`,
        `Pos          ${cam.x.toFixed(1)}, ${cam.y.toFixed(1)}, ${cam.z.toFixed(1)}`,
        `Todos        ${activeCount} active · ${completedCount} done`
    ].join('\n');
}

// --- Decay Logic ---

function getCurrentSimulatedTime() {
    return Date.now() + simulatedTimeOffset;
}

// Half-life decay: every `halfLifeDays` since the last check-in, the plant's
// health is cut in half. Urgency picks the half-life:
//   high   (3) -> 1 day
//   medium (2) -> 2 days
//   low    (1) -> 4 days
function halfLifeDaysFor(urgency) {
    if (urgency === 3) return 1;
    if (urgency === 1) return 4;
    return 2;
}

function updateDecay() {
    const currentTime = getCurrentSimulatedTime();

    todos.forEach(todo => {
        if (todo.completed) return;

        const daysElapsed = (currentTime - todo.lastUpdated) / 86400000;
        if (daysElapsed < 0) return;

        // Health at the last update (creation or check-in). Fall back to 100 for
        // legacy todos that predate this field.
        const baseHealth = typeof todo.healthAtLastUpdate === 'number'
            ? todo.healthAtLastUpdate
            : 100;
        const decay = Math.pow(0.5, daysElapsed / halfLifeDaysFor(todo.urgency));
        todo.health = Math.max(0, baseHealth * decay);

        if (todo._lastVisualHealth !== undefined
            && Math.abs(todo.health - todo._lastVisualHealth) < 0.25
            && Math.abs(growthScaleFor(todo) - todo._lastVisualGrowth) < 0.004) {
            return;
        }
        updatePlantVisual(todo);
    });
}

// Age-based growth scale: seedlings start at 70% and reach full size over ~1.5 days.
// Shared by active plants (updatePlantVisual) and the completed-flower rebuild.
function growthScaleFor(todo) {
    const ageDays = Math.max(0, (getCurrentSimulatedTime() - (todo.createdAt || 0)) / 86400000);
    return 0.7 + 0.3 * Math.min(1, ageDays / 1.5);
}

function updatePlantVisual(todo) {
    if (!todo.mesh) return;

    const stem = todo.mesh.getObjectByName("stem");
    if (!stem) return;

    const growth = growthScaleFor(todo);

    if (typeof applyPlantGrowthAndHealthVisuals === 'function' && todo.mesh.userData?.plantDetails) {
        const now = typeof getCurrentSimulatedTime === 'function' ? getCurrentSimulatedTime() : Date.now();
        applyPlantGrowthAndHealthVisuals(todo, {
            now,
            growthScale: growth,
            soilMesh: todo.mesh.getObjectByName('potSoil')
        });
    } else {
        const r = Math.max(0, Math.min(1, todo.health / 100));
        const scratch = updatePlantVisual._scratch || (updatePlantVisual._scratch = {
            greenC: new THREE.Color(0x819456),
            yellowC: new THREE.Color(0x9a8443),
            brownC: new THREE.Color(0x5a3a20),
            color: new THREE.Color(),
            offset: new THREE.Vector3()
        });
        if (r > 0.5) {
            scratch.color.copy(scratch.greenC).lerp(scratch.yellowC, (1 - r) * 2);
        } else {
            scratch.color.copy(scratch.yellowC).lerp(scratch.brownC, (0.5 - r) * 2);
        }

        stem.material.color.copy(scratch.color);
        const anyLeaf = stem.getObjectByName("leaf1");
        if (anyLeaf) anyLeaf.material.color.copy(scratch.color);

        stem.rotation.x = (stem.userData.healthyLean || 0) + (1 - r) * (Math.PI / 2.2);
        stem.scale.setScalar(growth * (0.78 + r * 0.22));

        const wiltAmount = 1 - r;
        const dropThresholds = [0, 0.06, 0.14, 0.24, 0.34, 0.44, 0.52];
        for (const child of stem.children) {
            const w = child.userData && child.userData.wilt;
            if (!w) continue;
            const stagger = 1 + w.idx * 0.18;
            const droop = wiltAmount * 0.85 * stagger;
            child.rotation.z = w.baseRz + (w.baseRz > 0 ? droop : -droop);
            child.scale.set(
                w.baseScale * (1 - 0.4 * wiltAmount),
                w.baseScale * (1 - 0.2 * wiltAmount),
                w.baseScale * (1 - 0.4 * wiltAmount)
            );
            if (w.petiole) child.scale.setScalar(w.baseScale * (1 - .3 * wiltAmount));
            child.position.set(0, w.attachmentY, 0);
            if (!w.petiole) child.position.add(
                scratch.offset.set(0, 0.12 * child.scale.y, 0).applyEuler(child.rotation));
            child.visible = r > dropThresholds[w.idx] || w.idx < 2;
        }

        const fallen1 = todo.mesh.getObjectByName("fallenLeaf1");
        const fallen2 = todo.mesh.getObjectByName("fallenLeaf2");
        if (fallen1) fallen1.visible = r < 0.45;
        if (fallen2) fallen2.visible = r < 0.25;
    }

    todo._lastVisualHealth = todo.health;
    todo._lastVisualGrowth = growth;

    plantBatches?.sync(todo.mesh);
    const shadow = todo.mesh.userData.shadowState;
    if (!shadow || Math.abs(shadow.health - todo.health) >= 2 || Math.abs(shadow.growth - growth) >= .015) {
        todo.mesh.userData.shadowState = { health: todo.health, growth };
        invalidateShadows(false);
    }
}

// Console-accessible debug helpers (UI buttons were removed from the pause overlay):
//   greenhouseDev.fastForwardDays(n)  — jump n days into the future
//   greenhouseDev.clearSave()         — wipe local save and reload
window.greenhouseDev = {
    fastForwardDays(n = 1) {
        simulatedTimeOffset += n * 86400000;
    },
    // Move the player and aim the camera (yaw around Y, pitch on the camera).
    teleport(x = 0, y = 1.6, z = 0, yaw = 0, pitch = 0) {
        controls.getObject().position.set(x, y, z);
        controls.getObject().rotation.y = yaw;
        camera.rotation.x = pitch;
    },
    // Snapshot of live todo state (id, health, completed, slot) for debugging.
    dump() {
        return todos.map(t => ({
            id: t.id, health: Math.round(t.health), completed: !!t.completed,
            slot: t.positionIndex
        }));
    },
    clearSave() {
        if (benchmarkMode) { location.reload(); return; }
        localStorage.removeItem(STORAGE_KEY);
        location.reload();
    }
};

// --- Interaction Logic ---
let activeTodo = null;
let activePotIndex = null;

// Add click listener for raycasting
document.addEventListener('click', function() {
    if (!controls.isLocked) return;
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(gatherIntersectables(), false);
    const hit = classifyHit(intersects[0]);
    if (hit.kind === 'empty') {
        activePotIndex = hit.index;
        openAddTodoModal();
    } else if (hit.kind === 'plant' && !hit.todo.completed) {
        openTodoModal(hit.todo);
    }
});

// Any deliberate act of gardening. Resets the idle timer that eventually points
// out an empty pot — see updatePlantHint.
function markTaskActivity() {
    lastTaskActivity = performance.now();
}

function openAddTodoModal() {
    markTaskActivity();
    // Display the modal BEFORE releasing pointer-lock so the unlock-event handler
    // sees a modal is open and doesn't briefly flash the pause overlay underneath.
    addTodoModal.style.display = 'flex';
    uiContainer.style.display = 'none';
    pauseForModal();

    addTodoForm.reset();
    setUrgency(2);
    titleError.textContent = '';
    todoTitle.removeAttribute('aria-invalid');
    syncCounts();
    validateTitle(false);
    const frame = vinesFor(addTodoModal);
    if (frame) frame.open();
    trapFocus(addTodoModal.querySelector('.gh-panel'), todoTitle);
}

function closeAddTodoModal() {
    addTodoModal.style.display = 'none';
    activePotIndex = null;
    uiContainer.style.display = 'none'; // paranoid: ensure pause overlay isn't lingering
    const frame = vinesFor(addTodoModal);
    if (frame) frame.close();
    releaseFocus();
    markTaskActivity();
    startExploring();
}

closeAddModal.addEventListener('click', closeAddTodoModal);

function setUrgency(level) {
    const el = addTodoModal.querySelector(`input[name="urgency"][value="${level}"]`);
    if (el) el.checked = true;
}

function currentUrgency() {
    const el = addTodoModal.querySelector('input[name="urgency"]:checked');
    return el ? parseInt(el.value, 10) : 2;
}

function currentEffort() {
    const el = todoModal.querySelector('input[name="effort"]:checked');
    return el ? parseInt(el.value, 10) : 0;
}

// Character counters stay invisible until they matter. A counter that is always
// on reads as a limit you are being warned about; one that appears at 80 % reads
// as help.
function syncCounts() {
    const pairs = [[todoTitle, titleCount, 70], [todoDesc, descCount, 280]];
    for (const [input, out, max] of pairs) {
        if (!input || !out) continue;
        const left = max - input.value.length;
        out.textContent = `${left} left`;
        out.classList.toggle('is-near', input.value.length > max * 0.8);
    }
}

// `announce` is false while typing — nagging on every keystroke before the user
// has finished is the classic inline-validation mistake. The message only appears
// once they try to submit.
function validateTitle(announce) {
    const ok = todoTitle.value.trim().length > 0;
    btnPlant.disabled = !ok;
    if (announce && !ok) {
        titleError.textContent = 'Give it a name and it can be planted.';
        todoTitle.setAttribute('aria-invalid', 'true');
        todoTitle.focus();
    } else if (ok) {
        titleError.textContent = '';
        todoTitle.removeAttribute('aria-invalid');
    }
    return ok;
}

todoTitle.addEventListener('input', () => { syncCounts(); validateTitle(false); });
todoDesc.addEventListener('input', syncCounts);
// Cmd/Ctrl+Enter submits from the notes field, where a bare Enter has to stay a
// newline.
todoDesc.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        addTodoForm.requestSubmit ? addTodoForm.requestSubmit() : btnPlant.click();
    }
});

function openTodoModal(todo) {
    activeTodo = todo;
    markTaskActivity();
    // Show the modal BEFORE releasing pointer-lock; see openAddTodoModal for why.
    todoModal.style.display = 'flex';
    uiContainer.style.display = 'none';
    pauseForModal();

    modalTitle.textContent = todo.title;
    modalDesc.textContent = todo.desc || '';

    const urgency = URGENCY[todo.urgency] || URGENCY[2];
    modalUrgency.textContent = urgency.name;
    modalTended.textContent = todo.lastUpdated
        ? `tended ${relativeTime(todo.lastUpdated)}`
        : 'just planted';
    const days = urgency.halfLifeDays;
    modalDecay.textContent = days === 1
        ? 'Loses half its health every day it goes untended.'
        : `Loses half its health every ${days} days it goes untended.`;

    setStatusChip(todo.status || 'Not Started');
    const zero = todoModal.querySelector('input[name="effort"][value="0"]');
    if (zero) zero.checked = true;
    renderVitals(todo.health);
    syncCheckinPreview();

    const frame = vinesFor(todoModal);
    if (frame) frame.open();
    trapFocus(todoModal.querySelector('.gh-panel'), btnCheckin);
}

function closeTodoModal() {
    // Flush before dropping the reference. Status changes already save on click, so
    // this is belt-and-braces — but "close the dialog and keep my changes" should
    // not depend on every individual control having remembered to save itself.
    if (activeTodo) saveTodosToLocal();
    todoModal.style.display = 'none';
    activeTodo = null;
    uiContainer.style.display = 'none'; // paranoid: ensure pause overlay isn't lingering
    const frame = vinesFor(todoModal);
    if (frame) frame.close();
    releaseFocus();
    markTaskActivity();
    startExploring();
}

closeModal.addEventListener('click', closeTodoModal);

// Clicking the backdrop dismisses. Guarded on the target being the scrim itself,
// so a drag that starts inside the panel and ends outside it does not close.
for (const scrim of [addTodoModal, todoModal]) {
    scrim.addEventListener('mousedown', (e) => {
        if (e.target !== scrim) return;
        (scrim === todoModal ? closeTodoModal : closeAddTodoModal)();
    });
}

function renderVitals(health) {
    const h = Math.max(0, Math.min(100, health));
    const band = healthBand(h);
    modalHealth.textContent = Math.round(h) + '%';
    modalHealthLabel.textContent = band.label;
    modalMeterFill.style.width = h + '%';
    modalMeterFill.classList.remove('is-wilting', 'is-dying');
    if (band.cls) modalMeterFill.classList.add(band.cls);
    modalMeter.setAttribute('aria-valuenow', String(Math.round(h)));
    modalMeter.setAttribute('aria-valuetext', `${Math.round(h)} percent, ${band.label}`);
}

// The ghost bar and the button's suffix both show where this watering lands, so
// the choice is made against its outcome rather than against a label.
function syncCheckinPreview() {
    if (!activeTodo) return;
    const boost = currentEffort();
    const target = Math.min(100, activeTodo.health + boost);
    modalMeterGhost.style.width = target + '%';
    checkinPreview.textContent = boost > 0
        ? `${Math.round(activeTodo.health)}% → ${Math.round(target)}%`
        : '';
}

todoModal.querySelectorAll('input[name="effort"]').forEach(el => {
    el.addEventListener('change', syncCheckinPreview);
});

// --- Status chips ---
function setStatusChip(status) {
    for (const chip of statusChips.querySelectorAll('.gh-chip')) {
        const on = chip.dataset.status === status;
        chip.setAttribute('aria-checked', on ? 'true' : 'false');
        chip.setAttribute('role', 'radio');
        chip.tabIndex = on ? 0 : -1;
    }
}

statusChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.gh-chip');
    if (!chip || !activeTodo) return;
    activeTodo.status = chip.dataset.status;
    setStatusChip(activeTodo.status);
    saveTodosToLocal();
    markTaskActivity();
});

// Arrow keys move through a radio group; that is what a radiogroup promises.
statusChips.addEventListener('keydown', (e) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const chips = Array.from(statusChips.querySelectorAll('.gh-chip'));
    const at = chips.findIndex(c => c.getAttribute('aria-checked') === 'true');
    const step = (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 1;
    const next = chips[(at + step + chips.length) % chips.length];
    next.click();
    next.focus();
});

btnCheckin.addEventListener('click', function() {
    if (!activeTodo) return;
    const effortBoost = currentEffort();
    const oldHealth = activeTodo.health;
    const newHealth = Math.min(100, activeTodo.health + effortBoost);

    // Apply health + anchor decay base to the new value, then save.
    activeTodo.health = newHealth;
    activeTodo.healthAtLastUpdate = newHealth;
    activeTodo.lastUpdated = getCurrentSimulatedTime();
    updatePlantVisual(activeTodo);
    if (effortBoost > 0) {
        const sprayStrength = Math.min(1.2, Math.max(0.45, effortBoost / 40));
        if (greenhouseWeather && activeTodo.mesh) {
            _sprayPos.copy(activeTodo.mesh.position);
            _sprayPos.y += 0.24;
            greenhouseWeather.triggerWaterSpray(_sprayPos, sprayStrength);
        }
        greenhouseAudio.playWatering(sprayStrength);
    }
    saveTodosToLocal();
    markTaskActivity();
    // Tending it is the whole point of the nagging, so stop nagging.
    clearAttention(activeTodo.id);

    const checkinBtn = this;
    checkinBtn.disabled = true;
    modalTended.textContent = 'tended just now';
    modalMeterGhost.style.width = '0%';
    checkinPreview.textContent = '';
    showToast(effortBoost > 0
        ? `Watered. ${healthBand(newHealth).label.toLowerCase()} at ${Math.round(newHealth)}%.`
        : 'Noted. It will keep for now.');

    // Count the meter up rather than snapping it — the number moving is the
    // feedback that the check-in registered.
    const ANIM_MS = 900;
    const t0 = performance.now();
    (function tickHealth(now) {
        const t = Math.min((now - t0) / ANIM_MS, 1);
        const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
        renderVitals(oldHealth + (newHealth - oldHealth) * eased);
        if (t < 1) requestAnimationFrame(tickHealth);
    })(performance.now());

    setTimeout(() => {
        checkinBtn.disabled = false;
        closeTodoModal();
    }, 1700);
});

// Only initialize if not in test environment
if (typeof window === 'undefined' || !window.__TEST_ENV__) {
    if (typeof process === 'undefined' || process.env.NODE_ENV !== 'test') {
        init();
        requestAnimationFrame(animate);
    }
}

btnComplete.addEventListener('click', function() {
    if (!activeTodo) return;
    const title = activeTodo.title;
    activeTodo.completed = true;
    activeTodo.health = 100;
    activeTodo.status = "Completed";
    // Lock in a random flower variant — saved with the todo so it's permanent.
    if (typeof activeTodo.flowerVariant !== 'number') {
        activeTodo.flowerVariant = Math.floor(Math.random() * NUM_FLOWER_VARIANTS);
    }

    saveTodosToLocal();
    clearAttention(activeTodo.id);

    // Recreate the plant visually to show the flower
    createPlant(activeTodo);

    showToast(`“${title}” is flowering.`);
    closeTodoModal();
});

// --- Mobile / touch helpers ---

function resetMovement() {
    moveForward = false;
    moveBackward = false;
    moveLeft = false;
    moveRight = false;
}

function startExploring() {
    if (!renderingReady && !benchmarkMode) return;
    // Every route into the greenhouse is a user gesture, which is exactly when
    // the browser will allow an AudioContext to start.
    greenhouseAudio.init();
    if (isTouchDevice) {
        mobileActive = true;
        blocker.style.display = 'none';
        uiContainer.style.display = 'none';
        mobileControls.classList.add('active');
    } else {
        requestResume();
    }
}

// Keep asking for pointer lock until we get it or three seconds run out. A single
// controls.lock() is enough when it follows a click, but not when it follows
// Escape — see the note on resumeUntil.
function requestResume() {
    resumeUntil = performance.now() + 3000;
    attemptLock();
}

function attemptLock() {
    clearTimeout(resumeTimer);
    if (anyModalOpen()) { resumeUntil = 0; return; }
    const now = performance.now();
    if (now > resumeUntil) {
        resumeUntil = 0;
        // Gave up. Show the pause overlay rather than leaving the player unlocked
        // with nothing to click.
        if (!controls.isLocked) {
            blocker.style.display = 'none';
            uiContainer.style.display = 'flex';
        }
        return;
    }
    // Wait out Chrome's post-Escape cooldown instead of asking and being refused;
    // every refusal is a console error from PointerLockControls.
    const cooling = ESCAPE_COOLDOWN - (now - lastEscapeAt);
    if (cooling <= 0 && !controls.isLocked) controls.lock();
    // The timer keeps running for the rest of the window even once we are locked,
    // because Chrome will sometimes grant the lock and take it straight back — and
    // then this is what re-acquires it instead of the player getting a pause screen.
    resumeTimer = setTimeout(attemptLock, cooling > 0 ? cooling + 40 : 400);
}

function cancelResume() {
    resumeUntil = 0;
    clearTimeout(resumeTimer);
}

function pauseForModal() {
    cancelResume();
    // Always, not just on touch: a key held down when the dialog opened would
    // otherwise stay held, because onKeyDown is suppressed while a dialog is up.
    resetMovement();
    if (isTouchDevice) {
        mobileActive = false;
        mobileControls.classList.remove('active');
    } else {
        controls.unlock();
    }
}

function showMobileMenu() {
    mobileActive = false;
    resetMovement();
    mobileControls.classList.remove('active');
    uiContainer.style.display = 'flex';
}

function setupTouchControls() {
    const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const JOY_RADIUS = 50;
    const TAP_THRESHOLD_PX = 10;
    const LOOK_SENSITIVITY = 0.005;

    // ----- Joystick -----
    let joyTouchId = null;
    let joyCenterX = 0;
    let joyCenterY = 0;

    joystick.addEventListener('touchstart', (e) => {
        if (joyTouchId !== null) return;
        e.preventDefault();
        const touch = e.changedTouches[0];
        joyTouchId = touch.identifier;
        const rect = joystick.getBoundingClientRect();
        joyCenterX = rect.left + rect.width / 2;
        joyCenterY = rect.top + rect.height / 2;
    }, { passive: false });

    joystick.addEventListener('touchmove', (e) => {
        for (const touch of e.changedTouches) {
            if (touch.identifier !== joyTouchId) continue;
            e.preventDefault();
            const dx = touch.clientX - joyCenterX;
            const dy = touch.clientY - joyCenterY;
            const dist = Math.min(JOY_RADIUS, Math.hypot(dx, dy));
            const angle = Math.atan2(dy, dx);
            const sx = Math.cos(angle) * dist;
            const sy = Math.sin(angle) * dist;
            stick.style.transform = `translate(${sx}px, ${sy}px)`;
            const nx = sx / JOY_RADIUS;
            const ny = sy / JOY_RADIUS;
            moveLeft = nx < -0.3;
            moveRight = nx > 0.3;
            moveForward = ny < -0.3;
            moveBackward = ny > 0.3;
        }
    }, { passive: false });

    function endJoystick(e) {
        for (const touch of e.changedTouches) {
            if (touch.identifier !== joyTouchId) continue;
            e.preventDefault();
            joyTouchId = null;
            stick.style.transform = '';
            resetMovement();
        }
    }
    joystick.addEventListener('touchend', endJoystick, { passive: false });
    joystick.addEventListener('touchcancel', endJoystick, { passive: false });

    // ----- Look zone (drag to rotate, tap to interact) -----
    let lookTouchId = null;
    let lookLastX = 0;
    let lookLastY = 0;
    let lookMoved = 0;

    lookZone.addEventListener('touchstart', (e) => {
        if (lookTouchId !== null) return;
        e.preventDefault();
        const touch = e.changedTouches[0];
        lookTouchId = touch.identifier;
        lookLastX = touch.clientX;
        lookLastY = touch.clientY;
        lookMoved = 0;
    }, { passive: false });

    lookZone.addEventListener('touchmove', (e) => {
        for (const touch of e.changedTouches) {
            if (touch.identifier !== lookTouchId) continue;
            e.preventDefault();
            const dx = touch.clientX - lookLastX;
            const dy = touch.clientY - lookLastY;
            lookLastX = touch.clientX;
            lookLastY = touch.clientY;
            lookMoved += Math.abs(dx) + Math.abs(dy);

            lookEuler.setFromQuaternion(camera.quaternion);
            lookEuler.y -= dx * LOOK_SENSITIVITY;
            lookEuler.x -= dy * LOOK_SENSITIVITY;
            lookEuler.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, lookEuler.x));
            camera.quaternion.setFromEuler(lookEuler);
        }
    }, { passive: false });

    function endLook(e) {
        for (const touch of e.changedTouches) {
            if (touch.identifier !== lookTouchId) continue;
            const tappedX = touch.clientX;
            const tappedY = touch.clientY;
            const wasTap = lookMoved < TAP_THRESHOLD_PX;
            lookTouchId = null;
            if (wasTap && mobileActive) {
                performTapInteraction(tappedX, tappedY);
            }
        }
    }
    lookZone.addEventListener('touchend', endLook, { passive: false });
    lookZone.addEventListener('touchcancel', endLook, { passive: false });

    // ----- Menu button -----
    menuBtn.addEventListener('click', showMobileMenu);
}

function performTapInteraction(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    const tapMouse = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(tapMouse, camera);
    const intersects = raycaster.intersectObjects(gatherIntersectables(), false);
    const hit = classifyHit(intersects[0]);
    if (hit.kind === 'empty') {
        activePotIndex = hit.index;
        openAddTodoModal();
    } else if (hit.kind === 'plant' && !hit.todo.completed) {
        openTodoModal(hit.todo);
    }
}

// Export for tests
export { saveTodosToLocal };
