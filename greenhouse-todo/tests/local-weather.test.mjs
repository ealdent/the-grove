import assert from 'node:assert/strict';
import test from 'node:test';
import {
    WEATHER_CACHE_KEY,
    WEATHER_LOCATION_KEY,
    PIXIECAST_STORAGE_KEY,
    WEATHER_CACHE_TTL_MS,
    WEATHER_PRESETS,
    DEFAULT_DRY_FALLBACK,
    DEFAULT_BENCHMARK_WEATHER,
    mapWmoToGreenhouseWeather,
    getWeatherPreset,
    buildOpenMeteoUrl,
    createLocalWeatherController,
} from '../local-weather.js';

function createMemoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    const ops = { get: 0, set: 0, remove: 0 };
    return {
        ops,
        getItem(k) { ops.get++; return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { ops.set++; map.set(k, String(v)); },
        removeItem(k) { ops.remove++; map.delete(k); },
        dump() { return Object.fromEntries(map.entries()); },
    };
}

function flushMicrotasks() {
    return new Promise(resolve => setTimeout(resolve, 0));
}

test('mapWmoToGreenhouseWeather faithfully maps all 8 weather kinds and wind vectors', () => {
    // 1. Clear (0, 1)
    for (const code of [0, 1]) {
        const wx = mapWmoToGreenhouseWeather({
            weather_code: code, temperature_2m: 23, relative_humidity_2m: 45,
            cloud_cover: 5, precipitation: 0, wind_speed_10m: 9, wind_direction_10m: 180,
            time: '2026-06-14T13:00',
        });
        assert.equal(wx.kind, 'clear');
        assert.equal(wx.code, code);
        assert.equal(wx.rainIntensity, 0);
        assert.equal(wx.snowIntensity, 0);
        assert.equal(wx.fogDensity, 0.14);
        assert.equal(wx.condensation, 0.03);
        assert.equal(wx.puddleWetness, 0);
        assert.equal(wx.sunbeamScale, 1.25);
        assert.equal(wx.thunderProbability, 0);
        assert.equal(wx.isLive, true);
        assert.equal(wx.observedAt, '2026-06-14T13:00');
        // Wind FROM South (180 deg) blows toward North (-Z)
        assert.ok(Math.abs(wx.windDirX) < 1e-4);
        assert.ok(wx.windDirZ < -0.05);
    }

    // 2. Partly cloudy (2): dry floor unless humidity > 85 (morning dew)
    const partlyDry = mapWmoToGreenhouseWeather({ weather_code: 2, relative_humidity_2m: 62 });
    assert.equal(partlyDry.kind, 'partly');
    assert.equal(partlyDry.rainIntensity, 0);
    assert.equal(partlyDry.snowIntensity, 0);
    assert.equal(partlyDry.fogDensity, 0.28);
    assert.equal(partlyDry.condensation, 0.08);
    assert.equal(partlyDry.puddleWetness, 0);
    assert.equal(partlyDry.sunbeamScale, 0.88);

    const partlyDew = mapWmoToGreenhouseWeather({ weather_code: 2, relative_humidity_2m: 91 });
    assert.equal(partlyDew.kind, 'partly');
    assert.equal(partlyDew.puddleWetness, 0.04);

    // 3. Overcast (3)
    const overcast = mapWmoToGreenhouseWeather({ weather_code: 3, cloud_cover: 96 });
    assert.equal(overcast.kind, 'overcast');
    assert.equal(overcast.rainIntensity, 0);
    assert.equal(overcast.snowIntensity, 0);
    assert.equal(overcast.fogDensity, 0.45);
    assert.equal(overcast.condensation, 0.16);
    assert.equal(overcast.puddleWetness, 0.08);
    assert.equal(overcast.sunbeamScale, 0.38);

    // 4. Fog / Rime fog (45, 48): steamy condensation without rain streaks
    for (const code of [45, 48]) {
        const fog = mapWmoToGreenhouseWeather({ weather_code: code, relative_humidity_2m: 98 });
        assert.equal(fog.kind, 'fog');
        assert.equal(fog.rainIntensity, 0);
        assert.equal(fog.snowIntensity, 0);
        assert.equal(fog.fogDensity, 1.0);
        assert.equal(fog.condensation, 0.65);
        assert.equal(fog.puddleWetness, 0.22);
        assert.equal(fog.sunbeamScale, 0.42);
    }

    // 5. Drizzle (51, 53, 55, 56, 57)
    for (const code of [51, 53, 55, 56, 57]) {
        const dr = mapWmoToGreenhouseWeather({ weather_code: code, precipitation: 0.3 });
        assert.equal(dr.kind, 'drizzle');
        assert.ok(dr.rainIntensity >= 0.24 && dr.rainIntensity <= 0.46, `code ${code}: ${dr.rainIntensity}`);
        assert.equal(dr.snowIntensity, 0);
        assert.equal(dr.fogDensity, 0.62);
        assert.equal(dr.condensation, 0.55);
        assert.equal(dr.puddleWetness, 0.55);
        assert.equal(dr.sunbeamScale, 0.22);
    }

    // 6. Rain & showers (61, 63, 65, 66, 67, 80, 81, 82)
    for (const code of [61, 63, 65, 66, 67, 80, 81, 82]) {
        const rn = mapWmoToGreenhouseWeather({ weather_code: code, precipitation: 2.0 });
        assert.equal(rn.kind, 'rain');
        assert.ok(rn.rainIntensity >= 0.52 && rn.rainIntensity <= 0.95, `code ${code}: ${rn.rainIntensity}`);
        assert.equal(rn.snowIntensity, 0);
        assert.equal(rn.fogDensity, 0.72);
        assert.equal(rn.condensation, 0.78);
        assert.ok(rn.puddleWetness >= 0.90 && rn.puddleWetness <= 1.0);
        assert.equal(rn.sunbeamScale, 0.12);
    }
    // Scaling by code and precipMm
    const lightRain = mapWmoToGreenhouseWeather({ weather_code: 61, precipitation: 0.2 });
    const heavyRain = mapWmoToGreenhouseWeather({ weather_code: 65, precipitation: 6.0 });
    assert.ok(heavyRain.rainIntensity > lightRain.rainIntensity);

    // 7. Snow & snow showers (71, 73, 75, 77, 85, 86)
    for (const code of [71, 73, 75, 77, 85, 86]) {
        const sn = mapWmoToGreenhouseWeather({ weather_code: code, temperature_2m: -3, precipitation: 1.0 });
        assert.equal(sn.kind, 'snow');
        assert.equal(sn.rainIntensity, 0);
        assert.ok(sn.snowIntensity >= 0.45 && sn.snowIntensity <= 1.0, `code ${code}: ${sn.snowIntensity}`);
        assert.equal(sn.fogDensity, 0.68);
        assert.equal(sn.condensation, 0.45);
        assert.equal(sn.puddleWetness, 0.05);
        assert.equal(sn.sunbeamScale, 0.30);
    }

    // 8. Thunderstorm (95, 96, 99)
    for (const code of [95, 96, 99]) {
        const st = mapWmoToGreenhouseWeather({ weather_code: code, precipitation: 8.0, wind_speed_10m: 42, wind_direction_10m: 270 });
        assert.equal(st.kind, 'storm');
        assert.equal(st.rainIntensity, 1.0);
        assert.equal(st.snowIntensity, 0);
        assert.equal(st.fogDensity, 0.88);
        assert.equal(st.condensation, 0.92);
        assert.equal(st.puddleWetness, 1.0);
        assert.equal(st.sunbeamScale, 0.05);
        assert.equal(st.thunderProbability, 0.85);
        // Wind FROM West (270 deg) blows toward East (+X)
        assert.ok(st.windDirX > 0.35 && st.windDirX <= 0.45);
        assert.ok(Math.abs(st.windDirZ) < 1e-4);
    }
});

test('WEATHER_PRESETS, getWeatherPreset, and dry fallbacks cover all 8 canonical kinds', () => {
    const expected = ['clear', 'partly', 'overcast', 'fog', 'drizzle', 'rain', 'storm', 'snow'];
    assert.deepEqual(Object.keys(WEATHER_PRESETS), expected);
    for (const key of expected) {
        const p = getWeatherPreset(key);
        assert.equal(p.kind, key);
        assert.equal(p.isLive, false);
        assert.notEqual(p, WEATHER_PRESETS[key], 'returns a fresh clone');
    }
    assert.equal(getWeatherPreset('sunny').kind, 'clear');
    assert.equal(getWeatherPreset('thunderstorm').kind, 'storm');
    assert.equal(getWeatherPreset('invalid-kind'), null);

    // Defaults must be pleasant dry weather (never nonstop rain)
    assert.equal(DEFAULT_DRY_FALLBACK.kind, 'partly');
    assert.equal(DEFAULT_DRY_FALLBACK.rainIntensity, 0);
    assert.equal(DEFAULT_DRY_FALLBACK.snowIntensity, 0);
    assert.equal(DEFAULT_DRY_FALLBACK.puddleWetness, 0);
    assert.equal(DEFAULT_BENCHMARK_WEATHER.rainIntensity, 0);
});

test('reuses same-origin pixiecast:v1 location with zero geolocation prompt and fetches Open-Meteo', async () => {
    const storage = createMemoryStorage({
        [PIXIECAST_STORAGE_KEY]: JSON.stringify({
            place: { name: 'Asheville', lat: 35.5951, lon: -82.5515 },
            unit: 'f',
            pixie: 'wisp',
        }),
    });

    let geoCalled = 0;
    const fetchedUrls = [];
    const received = [];

    const controller = createLocalWeatherController({
        storage,
        geolocation: { getCurrentPosition() { geoCalled++; } },
        fetchFn: async url => {
            fetchedUrls.push(url);
            return {
                ok: true,
                async json() {
                    return {
                        current: {
                            time: '2026-11-28T14:00',
                            temperature_2m: 16.5,
                            relative_humidity_2m: 54,
                            precipitation: 0,
                            weather_code: 0,
                            cloud_cover: 8,
                            wind_speed_10m: 12,
                            wind_direction_10m: 270,
                            is_day: 1,
                        },
                    };
                },
            };
        },
        nowFn: () => 1_700_000_000_000,
        onWeather: wx => received.push(wx),
    });

    // start() returns immediately (non-blocking)
    const initial = controller.start();
    assert.equal(initial.rainIntensity, 0);
    await flushMicrotasks();

    assert.equal(geoCalled, 0, 'pixiecast:v1 reuse avoids geolocation permission prompt');
    assert.equal(fetchedUrls.length, 1);
    assert.equal(fetchedUrls[0], buildOpenMeteoUrl(35.5951, -82.5515));
    assert.equal(received.length, 1);
    assert.equal(received[0].kind, 'clear');
    assert.equal(received[0].isLive, true);
    assert.equal(controller.getCurrent().kind, 'clear');

    // Weather cache persisted cleanly
    const cached = JSON.parse(storage.dump()[WEATHER_CACHE_KEY]);
    assert.equal(cached.lat, 35.5951);
    assert.equal(cached.lon, -82.5515);
    assert.equal(cached.weather.kind, 'clear');

    controller.stop();
});

test('fresh 15-minute cache hit emits synchronously with zero network or geolocation calls', () => {
    const nowMs = 1_700_000_500_000;
    const cachedWx = mapWmoToGreenhouseWeather({ weather_code: 73, temperature_2m: -1, precipitation: 1.5 }, { isLive: true });
    const storage = createMemoryStorage({
        [WEATHER_LOCATION_KEY]: JSON.stringify({ lat: 42.36, lon: -71.06 }),
        [WEATHER_CACHE_KEY]: JSON.stringify({
            savedAt: nowMs - 5 * 60 * 1000, // 5 min old (< 15 min TTL)
            lat: 42.36,
            lon: -71.06,
            weather: cachedWx,
        }),
    });

    let fetchCalls = 0;
    let geoCalls = 0;
    const received = [];

    const controller = createLocalWeatherController({
        storage,
        nowFn: () => nowMs,
        fetchFn: async () => { fetchCalls++; throw new Error('should not fetch'); },
        geolocation: { getCurrentPosition() { geoCalls++; } },
        onWeather: wx => received.push(wx),
    });

    const returned = controller.start();
    assert.equal(received.length, 1, 'emits synchronously on fresh cache hit');
    assert.equal(returned.kind, 'snow');
    assert.equal(received[0].kind, 'snow');
    assert.equal(fetchCalls, 0);
    assert.equal(geoCalls, 0);

    controller.stop();
});

test('stale cache (>= 15 min) fetches fresh live weather', async () => {
    const nowMs = 1_700_002_000_000;
    const oldWx = mapWmoToGreenhouseWeather({ weather_code: 63 }, { isLive: true });
    const storage = createMemoryStorage({
        [WEATHER_LOCATION_KEY]: JSON.stringify({ lat: 37.77, lon: -122.42 }),
        [WEATHER_CACHE_KEY]: JSON.stringify({
            savedAt: nowMs - WEATHER_CACHE_TTL_MS - 1000,
            lat: 37.77,
            lon: -122.42,
            weather: oldWx,
        }),
    });

    let fetchCalls = 0;
    const received = [];
    const controller = createLocalWeatherController({
        storage,
        nowFn: () => nowMs,
        fetchFn: async () => {
            fetchCalls++;
            return { ok: true, async json() { return { current: { weather_code: 45, relative_humidity_2m: 98 } }; } };
        },
        onWeather: wx => received.push(wx),
    });

    controller.start();
    await flushMicrotasks();
    assert.equal(fetchCalls, 1);
    assert.equal(received.at(-1).kind, 'fog');
    controller.stop();
});

test('?weather= and ?lat=&lon= URL overrides work as expected', async () => {
    let fetchCalls = 0;
    let geoCalls = 0;
    const storage = createMemoryStorage();
    const received = [];

    // 1. ?weather=storm skips network & storage completely
    const cPreset = createLocalWeatherController({
        search: '?weather=storm',
        storage,
        fetchFn: async () => { fetchCalls++; },
        geolocation: { getCurrentPosition() { geoCalls++; } },
        onWeather: wx => received.push(wx),
    });
    const out = cPreset.start();
    await flushMicrotasks();
    assert.equal(out.kind, 'storm');
    assert.equal(out.rainIntensity, 1.0);
    assert.equal(out.thunderProbability, 0.85);
    assert.equal(received.length, 1);
    assert.equal(fetchCalls, 0);
    assert.equal(geoCalls, 0);
    assert.equal(storage.ops.get, 0);
    assert.equal(storage.ops.set, 0);
    cPreset.stop();

    // 2. ?lat=&lon= overrides saved pixiecast location
    const urls = [];
    const storageWithPixie = createMemoryStorage({
        [PIXIECAST_STORAGE_KEY]: JSON.stringify({ place: { lat: 10, lon: 10 } }),
    });
    const cCoords = createLocalWeatherController({
        search: '?lat=47.6062&lon=-122.3321',
        storage: storageWithPixie,
        fetchFn: async url => {
            urls.push(url);
            return { ok: true, async json() { return { current: { weather_code: 51, precipitation: 0.2 } }; } };
        },
        geolocation: { getCurrentPosition() { geoCalls++; } },
    });
    cCoords.start();
    await flushMicrotasks();
    assert.equal(urls.length, 1);
    assert.ok(urls[0].includes('latitude=47.6062') && urls[0].includes('longitude=-122.3321'));
    assert.equal(cCoords.getCurrent().kind, 'drizzle');
    assert.equal(geoCalls, 0);
    cCoords.stop();
});

test('disabled: true (benchmark mode) performs 0 fetches, 0 storage calls, 0 geolocation calls', async () => {
    const storage = createMemoryStorage({
        [WEATHER_LOCATION_KEY]: JSON.stringify({ lat: 33.75, lon: -84.39 }),
    });
    let fetchCalls = 0;
    let geoCalls = 0;
    let timerCalls = 0;
    const received = [];

    const controller = createLocalWeatherController({
        disabled: true,
        storage,
        fetchFn: async () => { fetchCalls++; },
        geolocation: { getCurrentPosition() { geoCalls++; } },
        setIntervalFn: () => { timerCalls++; return 1; },
        onWeather: wx => received.push(wx),
    });

    const wx = controller.start();
    await controller.refresh();
    await flushMicrotasks();

    assert.equal(wx.kind, 'partly');
    assert.equal(wx.rainIntensity, 0);
    assert.equal(received.length, 1);
    assert.equal(fetchCalls, 0);
    assert.equal(geoCalls, 0);
    assert.equal(timerCalls, 0);
    assert.equal(storage.ops.get, 0);
    assert.equal(storage.ops.set, 0);
    controller.stop();
});

test('declined geolocation or offline fetch falls back silently to dry weather (never nonstop rain)', async () => {
    const errors = [];
    const origError = console.error;
    const origWarn = console.warn;
    console.error = (...a) => errors.push(a);
    console.warn = (...a) => errors.push(a);

    try {
        // 1. Declined geolocation
        const received1 = [];
        const c1 = createLocalWeatherController({
            storage: createMemoryStorage(),
            geolocation: {
                getCurrentPosition(_ok, err) {
                    err({ code: 1, message: 'User denied' });
                },
            },
            fetchFn: async () => { throw new Error('should not fetch without coords'); },
            onWeather: wx => received1.push(wx),
        });
        c1.start();
        await flushMicrotasks();
        assert.equal(received1.at(-1).kind, 'partly');
        assert.equal(received1.at(-1).rainIntensity, 0);
        assert.equal(received1.at(-1).isLive, false);
        c1.stop();

        // 2. Geolocation succeeds -> saves coords -> Open-Meteo network failure -> dry fallback
        const storage2 = createMemoryStorage();
        const received2 = [];
        const c2 = createLocalWeatherController({
            storage: storage2,
            geolocation: {
                getCurrentPosition(ok) {
                    ok({ coords: { latitude: 40.7128, longitude: -74.006 } });
                },
            },
            fetchFn: async () => { throw new Error('offline'); },
            onWeather: wx => received2.push(wx),
        });
        c2.start();
        await flushMicrotasks();
        const savedLoc = JSON.parse(storage2.dump()[WEATHER_LOCATION_KEY]);
        assert.equal(savedLoc.lat, 40.7128);
        assert.equal(savedLoc.lon, -74.006);
        assert.equal(received2.at(-1).kind, 'partly');
        assert.equal(received2.at(-1).rainIntensity, 0);
        c2.stop();

        assert.equal(errors.length, 0, 'fallback paths must produce zero console errors/warnings');
    } finally {
        console.error = origError;
        console.warn = origWarn;
    }
});

test('periodic 15-min refresh respects visibilityState and stop() cancels cleanly', async () => {
    let intervalCb = null;
    let clearedId = null;
    let fetchCalls = 0;
    const doc = { visibilityState: 'hidden' };

    const storage = createMemoryStorage({
        [WEATHER_LOCATION_KEY]: JSON.stringify({ lat: 51.5074, lon: -0.1278 }),
    });

    const controller = createLocalWeatherController({
        storage,
        documentRef: doc,
        setIntervalFn(fn) { intervalCb = fn; return 42; },
        clearIntervalFn(id) { clearedId = id; },
        fetchFn: async () => {
            fetchCalls++;
            return { ok: true, async json() { return { current: { weather_code: fetchCalls === 1 ? 3 : 63 } }; } };
        },
    });

    controller.start();
    await flushMicrotasks();
    assert.equal(fetchCalls, 1);
    assert.equal(controller.getCurrent().kind, 'overcast');
    assert.ok(typeof intervalCb === 'function');

    // Hidden tab skips refresh
    intervalCb();
    await flushMicrotasks();
    assert.equal(fetchCalls, 1);

    // Visible tab triggers refresh
    doc.visibilityState = 'visible';
    intervalCb();
    await flushMicrotasks();
    assert.equal(fetchCalls, 2);
    assert.equal(controller.getCurrent().kind, 'rain');

    // Manual preset pins weather & clears timer
    const snow = controller.setPreset('snow');
    assert.equal(snow.kind, 'snow');
    assert.equal(clearedId, 42);

    controller.stop();
});
