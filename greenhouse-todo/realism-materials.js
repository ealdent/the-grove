import * as THREE from 'three';

// Original CC0 photographs/scans are preserved unchanged; runtime loads compact
// derived WebP equivalents. See assets/MATERIALS.md and
// assets/materials/planter_pot_clay/README.md for full provenance.
const DEFINITIONS = {
    wood: { asset: 'weathered_planks', resolution: '2k', fallback: 0x827467, normalScale: 0.5, tileMeters: 2 },
    ground: { asset: 'brown_mud_02', fallback: 0x4d4437, tint: 0xb7a889, normalScale: 0.65, tileMeters: 1.3 },
    forest: { asset: 'forest_leaves_02', resolution: '1k', fallback: 0x494e34, normalScale: 0.8, tileMeters: 3.001,
        channels: { map: 'diffuse', normalMap: 'nor_gl', roughnessMap: 'rough' } },
    pot: {
        asset: 'planter_pot_clay', fallback: 0xa56d51, normalScale: 0.35,
        // A model atlas, not a square tile. Use only the red exterior-wall strip.
        tileMeters: null, offset: [0, 0.015], clampV: true, uniformRoughness: 0.9,
    },
    soil: {
        asset: 'brown_mud_02', fallback: 0x30251c, tint: 0x59442e, normalScale: 0.8,
        tileMeters: 1.3, detailTileMeters: 0.25, offset: [-0.3, -0.3],
    },
    metal: {
        asset: 'rusty_metal_05', fallback: 0x57574d, normalScale: .22, tileMeters: 1.3,
        metalness: 1,
        channels: { map: 'diff', normalMap: 'nor_gl', roughnessMap: 'arm', metalnessMap: 'arm' },
    },
};
const CHANNELS = { map: 'diff', normalMap: 'nor_gl', roughnessMap: 'rough' };
const loader = new THREE.TextureLoader();
const sources = new Map();
const pendingMaterials = new Set();
// Allow the scanned 2K surfaces to finish on slower connections.
const LOAD_TIMEOUT_MS = 90000;

function activeChannels(definition) {
    return Object.entries(definition.channels ?? CHANNELS).filter(([slot]) =>
        slot !== 'roughnessMap' || definition.uniformRoughness === undefined);
}

function canUseImageBitmapDecode() {
    return typeof window !== 'undefined' && typeof fetch === 'function' && typeof createImageBitmap === 'function';
}

function loadSource(asset, channel, resolution = '1k') {
    const url = new URL(`./assets/materials/${asset}/${asset}_${channel}_${resolution}.webp`, import.meta.url).href;
    if (sources.has(url)) return sources.get(url).promise;

    const record = { url, status: 'loading', error: null, promise: null };
    sources.set(url, record);
    record.promise = new Promise(resolve => {
        let settled = false;
        let texture = null;
        let controller = null;
        const finish = (loaded, error = null) => {
            if (settled) {
                if (loaded) {
                    if (typeof ImageBitmap !== 'undefined' && loaded.image instanceof ImageBitmap) loaded.image.close();
                    loaded.dispose();
                }
                return;
            }
            settled = true;
            clearTimeout(timer);
            record.status = loaded ? 'loaded' : 'failed';
            record.error = error;
            if (!loaded) {
                controller?.abort();
                texture?.dispose();
            }
            resolve(loaded);
        };
        const timer = setTimeout(() => finish(null, 'Texture load exceeded 90 seconds'), LOAD_TIMEOUT_MS);

        if (canUseImageBitmapDecode()) {
            controller = typeof AbortController === 'function' ? new AbortController() : null;
            fetch(url, controller ? { signal: controller.signal } : undefined)
                .then(response => {
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    return response.blob();
                })
                .then(blob => createImageBitmap(blob, {
                    // Match HTMLImageElement + Texture.flipY = true without main-thread row flipping
                    // or browser ICC conversion on linear normal/roughness/ARM channels.
                    imageOrientation: 'flipY',
                    premultiplyAlpha: 'none',
                    colorSpaceConversion: 'none',
                }))
                .then(bitmap => {
                    if (settled) {
                        bitmap.close();
                        return;
                    }
                    const loaded = new THREE.Texture(bitmap);
                    loaded.flipY = false;
                    finish(loaded);
                })
                .catch(error => {
                    if (!settled) finish(null, error?.message || 'Texture could not be loaded or decoded');
                });
            return;
        }

        try {
            texture = loader.load(url, loaded => {
                if (settled) {
                    loaded.dispose();
                    return;
                }
                if (typeof loaded.image?.decode === 'function') {
                    loaded.image.decode().then(() => finish(loaded), () => finish(null, 'Texture could not be decoded'));
                } else {
                    finish(loaded);
                }
            }, undefined, () => finish(null, 'Texture could not be loaded or decoded'));
        } catch (error) {
            finish(null, error.message);
        }
    });
    return record.promise;
}

/** Kick off all runtime surface texture fetches and off-thread decodes early.
 * Deduplicated against subsequent createScanned*Material() calls; does not add
 * unused materials to texturesReady(). */
export function preloadAllSurfaceAssets() {
    const promises = [];
    for (const definition of Object.values(DEFINITIONS)) {
        for (const [, channel] of activeChannels(definition)) {
            promises.push(loadSource(definition.asset, channel, definition.resolution));
        }
    }
    return Promise.all(promises);
}

// Lightweight world-space rising damp and olive-emerald moss/lichen weathering.
// Non-emissive, zero extra textures, stable cache key per material kind.
function applyOrganicWeathering(material, kind) {
    const isGround = kind === 'ground' || kind === 'forest';
    const isWood = kind === 'wood';
    material.customProgramCacheKey = () => `organic-weathering-v1:${kind}`;
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
varying vec3 vWeatherWorldPos;
varying vec3 vWeatherWorldNormal;`)
            .replace('#include <project_vertex>', `#include <project_vertex>
vec4 weatherWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
    weatherWp = instanceMatrix * weatherWp;
#endif
weatherWp = modelMatrix * weatherWp;
vWeatherWorldPos = weatherWp.xyz;
vec3 weatherWn = objectNormal;
#ifdef USE_INSTANCING
    weatherWn = mat3( instanceMatrix ) * weatherWn;
#endif
vWeatherWorldNormal = normalize( mat3( modelMatrix ) * weatherWn );`);

        const colorBlock = isGround ? `
vec2 wpXZ = vWeatherWorldPos.xz;
float wBroad = weatherNoise( wpXZ * 0.65 + vec2( 3.1, 7.4 ) );
float wDetail = weatherNoise( wpXZ * 2.85 + vec2( 11.7, 2.3 ) );
float wMicro = weatherNoise( wpXZ * 11.5 );
float wEdge = smoothstep( 1.2, 6.8, abs( vWeatherWorldPos.x ) );
float wDamp = ( 1.0 - smoothstep( 0.02, 0.36, vWeatherWorldPos.y ) )
    * clamp( 0.32 + 0.45 * wBroad + 0.25 * wEdge, 0.0, 1.0 );
float wMoss = smoothstep( 0.46, 0.78, wBroad * 0.58 + wDetail * 0.32 + wMicro * 0.10 + wEdge * 0.22 )
    * ( 1.0 - smoothstep( 0.05, 0.42, vWeatherWorldPos.y ) )
    * smoothstep( 0.35, 0.85, vWeatherWorldNormal.y );
diffuseColor.rgb *= mix( 1.0, 0.74, wDamp );
vec3 wMossCol = mix( vec3( 0.058, 0.102, 0.034 ), vec3( 0.118, 0.168, 0.054 ), wDetail );
diffuseColor.rgb = mix( diffuseColor.rgb, wMossCol, wMoss * 0.56 );` : isWood ? `
vec2 wpA = vWeatherWorldPos.xz + vWeatherWorldPos.y * 0.85;
float wBroad = weatherNoise( wpA * 0.85 + vec2( 4.3, 1.9 ) );
float wDetail = weatherNoise( wpA * 4.2 + vec2( 9.1, 6.7 ) );
float wMicro = weatherNoise( wpA * 15.0 );
float wLow = 1.0 - smoothstep( 0.02, 0.35, vWeatherWorldPos.y );
float wBenchJoint = exp( -pow( ( vWeatherWorldPos.y - 0.92 ) / 0.14, 2.0 ) ) * 0.45;
float wDamp = wLow * ( 0.52 + 0.48 * wBroad );
float wCrevice = max( wLow * 0.95, wBenchJoint * smoothstep( 0.2, 0.85, vWeatherWorldNormal.y ) );
float wMoss = smoothstep( 0.44, 0.76, wBroad * 0.52 + wDetail * 0.34 + wMicro * 0.14 ) * wCrevice;
float wLichen = smoothstep( 0.74, 0.89, wDetail * 0.65 + wMicro * 0.35 )
    * smoothstep( 0.25, 0.90, vWeatherWorldNormal.y ) * ( 1.0 - wLow );
diffuseColor.rgb *= mix( 1.0, 0.70, wDamp );
vec3 wMossCol = mix( vec3( 0.062, 0.108, 0.036 ), vec3( 0.122, 0.172, 0.056 ), wDetail );
diffuseColor.rgb = mix( diffuseColor.rgb, wMossCol, wMoss * 0.62 );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.20, 0.22, 0.155 ), wLichen * 0.16 );` : `
vec2 wpA = vWeatherWorldPos.xz + vWeatherWorldPos.y * 0.7;
float wBroad = weatherNoise( wpA * 0.9 );
float wDetail = weatherNoise( wpA * 4.5 );
float wDamp = ( 1.0 - smoothstep( 0.02, 0.35, vWeatherWorldPos.y ) ) * ( 0.45 + 0.55 * wBroad );
float wMoss = smoothstep( 0.52, 0.82, wBroad * 0.6 + wDetail * 0.4 ) * wDamp;
diffuseColor.rgb *= mix( 1.0, 0.76, wDamp );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.078, 0.128, 0.044 ), wMoss * 0.48 );`;

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec3 vWeatherWorldPos;
varying vec3 vWeatherWorldNormal;
float weatherHash( vec2 p ) {
    p = fract( p * vec2( 123.34, 456.21 ) );
    p += dot( p, p + 45.32 );
    return fract( p.x * p.y );
}
float weatherNoise( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix(
        mix( weatherHash( i ), weatherHash( i + vec2( 1.0, 0.0 ) ), f.x ),
        mix( weatherHash( i + vec2( 0.0, 1.0 ) ), weatherHash( i + vec2( 1.0, 1.0 ) ), f.x ),
        f.y
    );
}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
${colorBlock}`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix( roughnessFactor, max( 0.36, roughnessFactor * 0.62 ), wDamp * 0.65 );
roughnessFactor = mix( roughnessFactor, 0.94, wMoss * 0.85 );`);
    };
}

function createMaterial(kind, renderer, repeat, options = undefined) {
    if (!Array.isArray(repeat) || repeat.length !== 2 ||
        !repeat.every(value => Number.isFinite(value) && value > 0)) {
        throw new TypeError('Texture repeat must be two finite positive numbers');
    }
    // Copy now: callers may reuse or mutate their input array while loading.
    const uvRepeat = [...repeat];
    const definition = DEFINITIONS[kind];
    const maximum = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;
    const anisotropy = Number.isFinite(maximum) ? Math.max(1, Math.min(8, maximum)) : 1;
    const material = new THREE.MeshStandardMaterial({
        color: definition.fallback,
        roughness: definition.uniformRoughness ?? 0.95,
        metalness: definition.metalness ?? 0,
        normalScale: new THREE.Vector2(definition.normalScale, definition.normalScale),
    });
    material.name = `Scanned ${definition.asset}`;
    if (options?.organicWeathering === true) applyOrganicWeathering(material, kind);
    const state = material.userData.scannedMaterial = {
        asset: definition.asset, status: 'loading', sourceTileMeters: definition.tileMeters,
    };
    if (definition.detailTileMeters) state.detailTileMeters = definition.detailTileMeters;
    let disposed = false;
    const ownedTextures = [];
    material.addEventListener('dispose', () => {
        disposed = true;
        state.status = 'disposed';
        for (const texture of ownedTextures) texture.dispose();
        ownedTextures.length = 0;
    });

    // Uniform matte clay keeps the stock shader compatible with PlantBatches.
    const channels = activeChannels(definition);
    const ready = Promise.all(channels.map(([, channel]) => loadSource(definition.asset, channel, definition.resolution)))
        .then(loaded => {
            if (disposed) return;
            // Keep the complete neutral fallback if any map fails. Never bind an
            // undecoded texture or leave a half-loaded normal/roughness set.
            if (loaded.some(texture => texture === null)) {
                state.status = 'fallback';
                return;
            }
            channels.forEach(([slot], index) => {
                // Texture.clone shares THREE.Source (decoded image/GPU storage)
                // but owns UV transforms, so repeats cannot leak between meshes.
                const texture = loaded[index].clone();
                texture.name = `${definition.asset}:${slot}`;
                texture.colorSpace = slot === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
                texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
                if (definition.clampV) texture.wrapT = THREE.ClampToEdgeWrapping;
                texture.repeat.set(...uvRepeat);
                if (definition.offset) texture.offset.set(...definition.offset);
                texture.anisotropy = anisotropy;
                texture.minFilter = THREE.LinearMipmapLinearFilter;
                texture.magFilter = THREE.LinearFilter;
                texture.generateMipmaps = true;
                texture.needsUpdate = true;
                material[slot] = texture;
                ownedTextures.push(texture);
            });
            // Clay/wood preserve captured albedo. Earth is adapted toward damp,
            // organic potting mix; the unmodified scan is dry pale mud.
            material.color.setHex(definition.tint ?? 0xffffff);
            material.roughness = definition.uniformRoughness ?? 1;
            material.needsUpdate = true;
            state.status = 'ready';
        });
    pendingMaterials.add(ready);
    void ready.finally(() => pendingMaterials.delete(ready));
    return material;
}

/** Immediate MeshStandardMaterial; repeat describes tiling across the mesh UVs.
 * A tile spans 2 m: use [1, 1.5] for a 2 x 3 m potting-bench top. */
export function createScannedWoodMaterial(renderer, repeat = [1, 1], options = undefined) {
    return createMaterial('wood', renderer, repeat, options);
}

/** Weathered steel: ARM green is roughness, blue is metallic coverage.
 * Geometry UVs use physical metres divided by the scan's 1.3 m width. */
export function createScannedMetalMaterial(renderer, options = undefined) {
    return createMaterial('metal', renderer, [1, 1], options);
}

/** Immediate soil material for the existing 200 x 200 m floor (1.3 m tiles).
 * For other dimensions, scale geometry UVs or adjust all three map repeats
 * after texturesReady(). See assets/MATERIALS.md. */
export function createScannedGroundMaterial(renderer, options = undefined) {
    const repeat = 200 / DEFINITIONS.ground.tileMeters;
    return createMaterial('ground', renderer, [repeat, repeat], options);
}

/** Photographed terracotta for normalized tapered-cylinder side UVs.
 * One full U wrap, inset V to the atlas's red exterior wall (no cap UV islands).
 * Stock material with uniform roughness 0.9; only albedo and normal are loaded.
 * Reuse across pots/rims; do not multiply the V repeat as if this were a tile. */
export function createScannedPotMaterial(renderer, options = undefined) {
    return createMaterial('pot', renderer, [1, 0.30], options);
}

/** Brown Mud scan scaled to a 0.25 m detail patch on a 0.4 m diameter disc.
 * CircleGeometry's planar 0..1 UVs use 1.6 repeats, centered on the scan.
 * Shares the floor's decoded source images but owns all texture transforms. */
export function createScannedSoilMaterial(renderer, options = undefined) {
    const repeat = 0.4 / DEFINITIONS.soil.detailTileMeters;
    return createMaterial('soil', renderer, [repeat, repeat], options);
}

/** Wait for factories already called (including work added while waiting).
 * Does not start loading unused assets. Expected image failures resolve in
 * `failed`; their materials keep a matte fallback. Call again after creating
 * additional materials. This waits for loading/binding, not GPU compilation. */
export async function texturesReady() {
    while (pendingMaterials.size) await Promise.all([...pendingMaterials]);
    return {
        loaded: [...sources.values()].filter(record => record.status === 'loaded').map(record => record.url),
        failed: [...sources.values()].filter(record => record.status === 'failed')
            .map(record => ({ url: record.url, reason: record.error })),
    };
}

/** Scanned moss and leaf litter on the exterior 200 m terrain UVs. */
export function createScannedForestFloorMaterial(renderer, options = undefined) {
    return createMaterial('forest', renderer, [200 / 3.001, 200 / 3.001], options);
}
