// Live local weather controller and WMO/Open-Meteo mapper for the greenhouse.
// Non-blocking on startup, 15-minute cached, reuses same-origin Pixiecast
// location when present, and falls back gracefully to pleasant dry weather
// whenever location or network is unavailable (never nonstop rain).

export const WEATHER_CACHE_KEY = 'greenhouse-weather-cache:v1';
export const WEATHER_LOCATION_KEY = 'greenhouse-weather-location:v1';
export const PIXIECAST_STORAGE_KEY = 'pixiecast:v1';
export const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000;
export const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
export const OPEN_METEO_CURRENT_FIELDS =
    'temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,is_day';

const COORD_MATCH_EPS = 0.05;

const WMO_TABLE = Object.freeze({
    0:  { label: 'Clear sky',                   kind: 'clear',    tier: 0 },
    1:  { label: 'Mainly clear',                kind: 'clear',    tier: 0 },
    2:  { label: 'Partly cloudy',               kind: 'partly',   tier: 0 },
    3:  { label: 'Overcast',                    kind: 'overcast', tier: 0 },
    45: { label: 'Fog',                         kind: 'fog',      tier: 1 },
    48: { label: 'Rime fog',                    kind: 'fog',      tier: 2 },
    51: { label: 'Light drizzle',               kind: 'drizzle',  tier: 1 },
    53: { label: 'Moderate drizzle',            kind: 'drizzle',  tier: 2 },
    55: { label: 'Dense drizzle',               kind: 'drizzle',  tier: 3 },
    56: { label: 'Light freezing drizzle',      kind: 'drizzle',  tier: 1 },
    57: { label: 'Dense freezing drizzle',      kind: 'drizzle',  tier: 2 },
    61: { label: 'Light rain',                  kind: 'rain',     tier: 1 },
    63: { label: 'Moderate rain',               kind: 'rain',     tier: 2 },
    65: { label: 'Heavy rain',                  kind: 'rain',     tier: 3 },
    66: { label: 'Light freezing rain',         kind: 'rain',     tier: 1 },
    67: { label: 'Heavy freezing rain',         kind: 'rain',     tier: 3 },
    71: { label: 'Light snow',                  kind: 'snow',     tier: 1 },
    73: { label: 'Moderate snow',               kind: 'snow',     tier: 2 },
    75: { label: 'Heavy snow',                  kind: 'snow',     tier: 3 },
    77: { label: 'Snow grains',                 kind: 'snow',     tier: 1 },
    80: { label: 'Light rain showers',          kind: 'rain',     tier: 1 },
    81: { label: 'Moderate rain showers',       kind: 'rain',     tier: 2 },
    82: { label: 'Heavy rain showers',          kind: 'rain',     tier: 3 },
    85: { label: 'Light snow showers',          kind: 'snow',     tier: 1 },
    86: { label: 'Heavy snow showers',          kind: 'snow',     tier: 3 },
    95: { label: 'Thunderstorm',                kind: 'storm',    tier: 2 },
    96: { label: 'Thunderstorm with hail',      kind: 'storm',    tier: 3 },
    99: { label: 'Thunderstorm with heavy hail', kind: 'storm',   tier: 3 },
});

const PRESET_ALIASES = Object.freeze({
    clear: 'clear',
    sunny: 'clear',
    partly: 'partly',
    'partly-cloudy': 'partly',
    overcast: 'overcast',
    cloudy: 'overcast',
    fog: 'fog',
    foggy: 'fog',
    mist: 'fog',
    drizzle: 'drizzle',
    rain: 'rain',
    rainy: 'rain',
    showers: 'rain',
    storm: 'storm',
    thunderstorm: 'storm',
    thunder: 'storm',
    snow: 'snow',
    snowy: 'snow',
});

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function finiteOr(v, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function validCoords(lat, lon) {
    return typeof lat === 'number' && typeof lon === 'number'
        && Number.isFinite(lat) && Number.isFinite(lon)
        && lat >= -90 && lat <= 90
        && lon >= -180 && lon <= 180;
}

function coordsMatch(a, b) {
    if (!a || !b || !validCoords(a.lat, a.lon) || !validCoords(b.lat, b.lon)) return false;
    return Math.abs(a.lat - b.lat) <= COORD_MATCH_EPS && Math.abs(a.lon - b.lon) <= COORD_MATCH_EPS;
}

function windToVector(windSpeedKmh, windDirDeg) {
    const speed = Math.max(0, finiteOr(windSpeedKmh, 0));
    const deg = ((finiteOr(windDirDeg, 225) % 360) + 360) % 360;
    // Meteorological wind_direction_10m is where wind blows FROM (0°=N -> blows toward +Z South).
    // Greenhouse world axes: +X East, -X West, -Z North, +Z South.
    const towardRad = ((deg + 180) % 360) * (Math.PI / 180);
    const mag = speed <= 0.1 ? 0 : clamp(speed / 85, 0.02, 0.45);
    return {
        windDirDeg: deg,
        windDirX: Math.round(Math.sin(towardRad) * mag * 10000) / 10000,
        windDirZ: Math.round(-Math.cos(towardRad) * mag * 10000) / 10000,
    };
}

/**
 * Pure Open-Meteo / WMO weather mapper -> normalized greenhouse weather state.
 */
export function mapWmoToGreenhouseWeather(current = {}, meta = {}) {
    const src = current && typeof current === 'object' ? current : {};
    const rawCode = finiteOr(src.weather_code ?? src.code, 2);
    const code = Math.round(rawCode);
    const entry = WMO_TABLE[code] ?? { label: 'Partly cloudy', kind: 'partly', tier: 0 };

    const tempC = finiteOr(src.temperature_2m ?? src.tempC, 18);
    const humidity = clamp(finiteOr(src.relative_humidity_2m ?? src.humidity, 58), 0, 100);
    const cloudCover = clamp(finiteOr(src.cloud_cover ?? src.cloudCover, entry.kind === 'clear' ? 8 : 45), 0, 100);
    const precipMm = Math.max(0, finiteOr(src.precipitation ?? src.precipMm, 0));
    const windSpeedKmh = Math.max(0, finiteOr(src.wind_speed_10m ?? src.windSpeedKmh, 10));
    const { windDirDeg, windDirX, windDirZ } = windToVector(
        windSpeedKmh,
        src.wind_direction_10m ?? src.windDirDeg ?? 225
    );

    let rainIntensity = 0;
    let snowIntensity = 0;
    let fogDensity = 0.28;
    let condensation = 0.08;
    let puddleWetness = 0.0;
    let sunbeamScale = 0.88;
    let thunderProbability = 0;

    switch (entry.kind) {
        case 'clear':
            rainIntensity = 0;
            snowIntensity = 0;
            fogDensity = 0.14;
            condensation = 0.03;
            puddleWetness = 0.0;
            sunbeamScale = 1.25;
            thunderProbability = 0;
            break;

        case 'partly':
            rainIntensity = 0;
            snowIntensity = 0;
            fogDensity = 0.28;
            condensation = 0.08;
            // Subtle morning dew only when outdoor humidity is very high (> 85%).
            puddleWetness = humidity > 85 ? 0.04 : 0.0;
            sunbeamScale = 0.88;
            thunderProbability = 0;
            break;

        case 'overcast':
            rainIntensity = 0;
            snowIntensity = 0;
            fogDensity = 0.45;
            condensation = 0.16;
            puddleWetness = 0.08;
            sunbeamScale = 0.38;
            thunderProbability = 0;
            break;

        case 'fog':
            rainIntensity = 0;
            snowIntensity = 0;
            fogDensity = 1.0;
            condensation = 0.65;
            puddleWetness = 0.22;
            sunbeamScale = 0.42;
            thunderProbability = 0;
            break;

        case 'drizzle': {
            const base = code === 51 ? 0.24
                : code === 56 ? 0.28
                : code === 53 ? 0.34
                : code === 57 ? 0.38
                : 0.44;
            rainIntensity = clamp(base + Math.min(0.08, precipMm * 0.04), 0.24, 0.46);
            snowIntensity = 0;
            fogDensity = 0.62;
            condensation = 0.55;
            puddleWetness = 0.55;
            sunbeamScale = 0.22;
            thunderProbability = 0;
            break;
        }

        case 'rain': {
            const base = code === 80 ? 0.52
                : code === 61 ? 0.55
                : code === 66 ? 0.60
                : code === 81 ? 0.70
                : code === 63 ? 0.74
                : code === 67 ? 0.86
                : code === 65 ? 0.90
                : 0.93;
            rainIntensity = clamp(base + Math.min(0.12, precipMm * 0.025), 0.52, 0.95);
            snowIntensity = 0;
            fogDensity = 0.72;
            condensation = 0.78;
            const normRain = (rainIntensity - 0.52) / (0.95 - 0.52);
            puddleWetness = clamp(0.90 + normRain * 0.10, 0.90, 1.0);
            sunbeamScale = 0.12;
            thunderProbability = 0;
            break;
        }

        case 'snow': {
            const base = code === 77 ? 0.45
                : code === 71 ? 0.52
                : code === 85 ? 0.58
                : code === 73 ? 0.74
                : code === 75 ? 0.92
                : 0.95;
            rainIntensity = 0;
            snowIntensity = clamp(base + Math.min(0.12, precipMm * 0.04), 0.45, 1.0);
            fogDensity = 0.68;
            condensation = 0.45;
            puddleWetness = 0.05;
            sunbeamScale = 0.30;
            thunderProbability = 0;
            break;
        }

        case 'storm':
            rainIntensity = 1.0;
            snowIntensity = 0;
            fogDensity = 0.88;
            condensation = 0.92;
            puddleWetness = 1.0;
            sunbeamScale = 0.05;
            thunderProbability = 0.85;
            break;
    }

    const isLive = meta.isLive !== undefined
        ? Boolean(meta.isLive)
        : (src.isLive !== undefined ? Boolean(src.isLive) : true);
    const observedAt = meta.observedAt !== undefined
        ? meta.observedAt
        : (typeof src.time === 'string' ? src.time : (typeof src.observedAt === 'string' ? src.observedAt : null));

    return {
        kind: entry.kind,
        label: entry.label,
        code,
        tempC,
        humidity,
        cloudCover,
        precipMm,
        windSpeedKmh,
        windDirDeg,
        windDirX,
        windDirZ,
        rainIntensity,
        snowIntensity,
        fogDensity,
        condensation,
        puddleWetness,
        sunbeamScale,
        thunderProbability,
        isLive,
        observedAt,
    };
}

function makePreset(current) {
    return Object.freeze(mapWmoToGreenhouseWeather(current, { isLive: false, observedAt: null }));
}

export const WEATHER_PRESETS = Object.freeze({
    clear: makePreset({
        weather_code: 0, temperature_2m: 22, relative_humidity_2m: 44,
        cloud_cover: 6, precipitation: 0, wind_speed_10m: 8, wind_direction_10m: 215,
    }),
    partly: makePreset({
        weather_code: 2, temperature_2m: 19, relative_humidity_2m: 58,
        cloud_cover: 42, precipitation: 0, wind_speed_10m: 11, wind_direction_10m: 235,
    }),
    overcast: makePreset({
        weather_code: 3, temperature_2m: 15, relative_humidity_2m: 74,
        cloud_cover: 95, precipitation: 0, wind_speed_10m: 14, wind_direction_10m: 250,
    }),
    fog: makePreset({
        weather_code: 45, temperature_2m: 10, relative_humidity_2m: 97,
        cloud_cover: 100, precipitation: 0, wind_speed_10m: 4, wind_direction_10m: 190,
    }),
    drizzle: makePreset({
        weather_code: 53, temperature_2m: 13, relative_humidity_2m: 90,
        cloud_cover: 96, precipitation: 0.4, wind_speed_10m: 13, wind_direction_10m: 245,
    }),
    rain: makePreset({
        weather_code: 63, temperature_2m: 12, relative_humidity_2m: 92,
        cloud_cover: 98, precipitation: 2.8, wind_speed_10m: 18, wind_direction_10m: 255,
    }),
    storm: makePreset({
        weather_code: 95, temperature_2m: 20, relative_humidity_2m: 94,
        cloud_cover: 100, precipitation: 7.5, wind_speed_10m: 34, wind_direction_10m: 265,
    }),
    snow: makePreset({
        weather_code: 73, temperature_2m: -2, relative_humidity_2m: 86,
        cloud_cover: 100, precipitation: 1.4, wind_speed_10m: 14, wind_direction_10m: 330,
    }),
});

export function getWeatherPreset(name) {
    if (typeof name !== 'string') return null;
    const key = PRESET_ALIASES[name.trim().toLowerCase()];
    if (!key || !WEATHER_PRESETS[key]) return null;
    return { ...WEATHER_PRESETS[key] };
}

export const DEFAULT_DRY_FALLBACK = WEATHER_PRESETS.partly;
export const DEFAULT_BENCHMARK_WEATHER = WEATHER_PRESETS.partly;

export function buildOpenMeteoUrl(lat, lon) {
    const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        current: OPEN_METEO_CURRENT_FIELDS,
        timezone: 'auto',
    });
    return `${OPEN_METEO_ENDPOINT}?${params.toString()}`;
}

function parseSearchOverrides(search) {
    let raw = search;
    if (typeof raw !== 'string') {
        raw = typeof window !== 'undefined' && window.location ? (window.location.search || '') : '';
    }
    try {
        const params = new URLSearchParams(raw);
        const weatherName = params.get('weather');
        const preset = weatherName ? getWeatherPreset(weatherName) : null;
        const latStr = params.get('lat');
        const lonStr = params.get('lon');
        let coords = null;
        if (latStr !== null && lonStr !== null && latStr !== '' && lonStr !== '') {
            const lat = parseFloat(latStr);
            const lon = parseFloat(lonStr);
            if (validCoords(lat, lon)) {
                coords = { lat, lon };
            }
        }
        return { preset, coords };
    } catch {
        return { preset: null, coords: null };
    }
}

function readJsonStorage(storage, key) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function writeJsonStorage(storage, key, value) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
        storage.setItem(key, JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
}

function resolveSavedLocation(storage) {
    const own = readJsonStorage(storage, WEATHER_LOCATION_KEY);
    if (own && validCoords(own.lat, own.lon)) {
        return { lat: own.lat, lon: own.lon, source: 'greenhouse' };
    }
    const pixie = readJsonStorage(storage, PIXIECAST_STORAGE_KEY);
    if (pixie && pixie.place && validCoords(pixie.place.lat, pixie.place.lon)
        && (pixie.place.lat !== 0 || pixie.place.lon !== 0)) {
        return { lat: pixie.place.lat, lon: pixie.place.lon, source: 'pixiecast' };
    }
    return null;
}

function readFreshCache(storage, nowMs, targetCoords) {
    const cached = readJsonStorage(storage, WEATHER_CACHE_KEY);
    if (!cached || typeof cached !== 'object' || !cached.weather) return null;
    const savedAt = finiteOr(cached.savedAt, NaN);
    if (!Number.isFinite(savedAt)) return null;
    const age = nowMs - savedAt;
    if (age < 0 || age >= WEATHER_CACHE_TTL_MS) return null;
    if (targetCoords && !coordsMatch(cached, targetCoords)) return null;
    const w = cached.weather;
    if (!w || typeof w !== 'object' || typeof w.kind !== 'string' || !Number.isFinite(w.rainIntensity)) {
        return null;
    }
    return {
        weather: { ...w },
        coords: validCoords(cached.lat, cached.lon) ? { lat: cached.lat, lon: cached.lon } : null,
    };
}

function normalizeWeatherInput(nameOrState) {
    if (typeof nameOrState === 'string') {
        return getWeatherPreset(nameOrState);
    }
    if (nameOrState && typeof nameOrState === 'object') {
        if (typeof nameOrState.kind === 'string' && Number.isFinite(nameOrState.rainIntensity)) {
            return { ...DEFAULT_DRY_FALLBACK, ...nameOrState };
        }
        return mapWmoToGreenhouseWeather(nameOrState, { isLive: Boolean(nameOrState.isLive) });
    }
    return null;
}

/**
 * Non-blocking local weather controller with 15-min caching, Pixiecast location reuse,
 * URL overrides (?weather=, ?lat=&lon=), benchmark isolation (disabled: true), and
 * graceful dry fallback.
 */
export function createLocalWeatherController(options = {}) {
    const {
        onWeather,
        disabled = false,
        fetchFn,
        storage,
        geolocation,
        search,
        documentRef,
        nowFn = () => Date.now(),
        setIntervalFn,
        clearIntervalFn,
    } = options;

    const overrides = parseSearchOverrides(search);
    let current = { ...(overrides.preset ?? (disabled ? DEFAULT_BENCHMARK_WEATHER : DEFAULT_DRY_FALLBACK)) };
    let started = false;
    let stopped = false;
    let manualPinned = Boolean(overrides.preset);
    let activeCoords = overrides.coords ? { ...overrides.coords } : null;
    let refreshTimer = null;
    let generation = 0;

    function resolveStorage() {
        if (disabled) return null;
        if (storage !== undefined) return storage;
        try {
            return typeof window !== 'undefined' ? window.localStorage : null;
        } catch {
            return null;
        }
    }

    function resolveFetch() {
        if (disabled) return null;
        if (fetchFn !== undefined) return fetchFn;
        return typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
    }

    function resolveGeolocation() {
        if (disabled) return null;
        if (geolocation !== undefined) return geolocation;
        try {
            return typeof navigator !== 'undefined' && navigator.geolocation ? navigator.geolocation : null;
        } catch {
            return null;
        }
    }

    function resolveDoc() {
        if (documentRef !== undefined) return documentRef;
        return typeof document !== 'undefined' ? document : null;
    }

    function emit(nextWeather) {
        current = { ...nextWeather };
        if (typeof onWeather === 'function') {
            try {
                onWeather({ ...current });
            } catch {
                // Listener errors must never crash weather polling.
            }
        }
        return { ...current };
    }

    function clearTimer() {
        if (refreshTimer !== null) {
            const clearFn = clearIntervalFn ?? globalThis.clearInterval;
            if (typeof clearFn === 'function') clearFn(refreshTimer);
            refreshTimer = null;
        }
    }

    function ensureRefreshTimer() {
        if (disabled || stopped || manualPinned || refreshTimer !== null) return;
        const setFn = setIntervalFn ?? globalThis.setInterval;
        if (typeof setFn !== 'function') return;
        refreshTimer = setFn(() => {
            if (stopped || disabled || manualPinned) return;
            const doc = resolveDoc();
            if (doc && typeof doc.visibilityState === 'string' && doc.visibilityState !== 'visible') {
                return;
            }
            void refresh();
        }, WEATHER_CACHE_TTL_MS);
        // Avoid holding Node event loop open if unref exists in tests.
        if (refreshTimer && typeof refreshTimer.unref === 'function') {
            refreshTimer.unref();
        }
    }

    function requestBrowserCoords() {
        const geo = resolveGeolocation();
        if (!geo || typeof geo.getCurrentPosition !== 'function') {
            return Promise.resolve(null);
        }
        return new Promise(resolve => {
            let settled = false;
            const finish = val => {
                if (settled) return;
                settled = true;
                resolve(val);
            };
            try {
                geo.getCurrentPosition(
                    pos => {
                        const lat = pos?.coords?.latitude;
                        const lon = pos?.coords?.longitude;
                        if (validCoords(lat, lon)) finish({ lat, lon });
                        else finish(null);
                    },
                    () => finish(null),
                    { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }
                );
            } catch {
                finish(null);
            }
        });
    }

    async function fetchWeatherAt(coords, gen) {
        const fetcher = resolveFetch();
        if (!fetcher || !coords || !validCoords(coords.lat, coords.lon)) {
            if (stopped || gen !== generation) return getCurrent();
            return emit(DEFAULT_DRY_FALLBACK);
        }

        try {
            const url = buildOpenMeteoUrl(coords.lat, coords.lon);
            const res = await fetcher(url, { headers: { Accept: 'application/json' } });
            if (stopped || gen !== generation) return getCurrent();
            if (!res || !res.ok) {
                return emit(DEFAULT_DRY_FALLBACK);
            }
            const json = await res.json();
            if (stopped || gen !== generation) return getCurrent();
            if (!json || typeof json !== 'object' || !json.current) {
                return emit(DEFAULT_DRY_FALLBACK);
            }
            const mapped = mapWmoToGreenhouseWeather(json.current, { isLive: true });
            const st = resolveStorage();
            writeJsonStorage(st, WEATHER_CACHE_KEY, {
                savedAt: nowFn(),
                lat: coords.lat,
                lon: coords.lon,
                weather: mapped,
            });
            ensureRefreshTimer();
            return emit(mapped);
        } catch {
            if (stopped || gen !== generation) return getCurrent();
            return emit(DEFAULT_DRY_FALLBACK);
        }
    }

    async function resolveAndFetch(gen) {
        const st = resolveStorage();
        let coords = overrides.coords
            ? { ...overrides.coords }
            : (activeCoords ?? resolveSavedLocation(st));

        if (!coords) {
            const geoCoords = await requestBrowserCoords();
            if (stopped || gen !== generation) return getCurrent();
            if (geoCoords) {
                coords = geoCoords;
                writeJsonStorage(st, WEATHER_LOCATION_KEY, {
                    lat: coords.lat,
                    lon: coords.lon,
                    savedAt: nowFn(),
                });
            }
        }

        if (!coords) {
            return emit(DEFAULT_DRY_FALLBACK);
        }
        activeCoords = { lat: coords.lat, lon: coords.lon };
        return fetchWeatherAt(activeCoords, gen);
    }

    function start() {
        started = true;
        stopped = false;
        const gen = ++generation;

        if (overrides.preset) {
            manualPinned = true;
            clearTimer();
            return emit(overrides.preset);
        }

        if (disabled) {
            clearTimer();
            return emit(DEFAULT_BENCHMARK_WEATHER);
        }

        const st = resolveStorage();
        const savedCoords = overrides.coords ? { ...overrides.coords } : resolveSavedLocation(st);
        const cached = readFreshCache(st, nowFn(), savedCoords);
        if (cached) {
            activeCoords = savedCoords ?? cached.coords;
            const emitted = emit(cached.weather);
            ensureRefreshTimer();
            return emitted;
        }

        // Zero startup blocking: fetch asynchronously in the background.
        void resolveAndFetch(gen);
        return getCurrent();
    }

    async function refresh() {
        if (stopped || disabled || manualPinned) {
            return getCurrent();
        }
        const gen = ++generation;
        return resolveAndFetch(gen);
    }

    function getCurrent() {
        return { ...current };
    }

    function setPreset(nameOrState) {
        if (nameOrState === null || nameOrState === 'live') {
            manualPinned = false;
            if (started && !disabled && !stopped) {
                void refresh();
            }
            return getCurrent();
        }
        const normalized = normalizeWeatherInput(nameOrState);
        if (!normalized) return null;
        manualPinned = true;
        clearTimer();
        generation++;
        return emit(normalized);
    }

    function stop() {
        stopped = true;
        generation++;
        clearTimer();
    }

    return {
        start,
        refresh,
        getCurrent,
        setPreset,
        stop,
    };
}
