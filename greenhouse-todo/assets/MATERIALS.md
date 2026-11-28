# Greenhouse photographic assets

All source assets are CC0, downloaded from Poly Haven on September 11, 2026.
They are served locally; no API request is needed by the application.
[Poly Haven license](https://polyhaven.com/license).

| Surface | Source and author | Runtime maps |
| --- | --- | --- |
| Timber benches, wall boards and rafters | [Weathered Planks](https://polyhaven.com/a/weathered_planks), Dimitrios Savva / Dario Barresi | 2K albedo, OpenGL normal, roughness |
| Exterior earth and potting soil | [Brown Mud 02](https://polyhaven.com/a/brown_mud_02), Rob Tuytel | 1K albedo, OpenGL normal, roughness |
| Terracotta | [Planter Pot Clay](https://polyhaven.com/a/planter_pot_clay), Amal Kumar | 1K albedo and OpenGL normal |
| Task leaves | [Potted Plant 02](https://polyhaven.com/a/potted_plant_02), Rico Cilliers | Three 512 × 1024 maps derived from the photographed leaf atlas |
| Woodland background and lighting | [Forest Slope](https://polyhaven.com/a/forest_slope), Andreas Mischok | Original 4K HDR plus runtime PMREM |
| Glazing bars | [Rusty Metal 05](https://polyhaven.com/a/rusty_metal_05), Amal Kumar | 1K albedo, OpenGL normal, packed roughness/metallic |

## Provenance

- [Detail upgrade manifest](detail-upgrade-provenance.json): 2K timber and 4K woodland files, original source URLs and SHA-256.
- [Weathered steel manifest](materials/rusty_metal_05/provenance.json): original maps; the packed ARM green channel drives roughness and blue drives metallic coverage.
- [Wood and earth manifest](materials/manifest.json): original source URLs, sizes and SHA-256 hashes.
- [Terracotta notes](materials/planter_pot_clay/README.md) and [manifest](materials/planter_pot_clay/manifest.json): sampled exterior-wall atlas strip and original maps.
- [Leaf derivation](botany/potted-plant-02/README.md) and [provenance](botany/potted-plant-02/provenance.json): original atlas files, crop/normalization parameters and derived-file hashes.
- [HDR notes](environment/README.md) and [manifest](environment/manifest.json).

Original files are unchanged. The leaf maps are explicitly derived, normalized surface maps, applied to closed modeled blades. The source alpha guide is retained offline for provenance and is never requested or used for runtime cutout rendering. The archived clay roughness map is also not requested at runtime.

## Materials and physical scale

One world unit is one metre. Albedo uses sRGB; normal and roughness use linear data. Trilinear mip filtering and anisotropy up to eight reduce shimmer. Materials are opaque MeshStandardMaterial instances; the far ground adds a single panorama lookup to join the photographed horizon. No emissive foliage or extra transmission pass is used.

Wood UVs select the interior of a single photographed plank and follow each timber member's long axis. The two-metre source tile is not stretched across entire walls or wrapped indiscriminately around legs.

The 200 m earth plane uses 1.3 m tiles. The soil disc has planar UVs and 1.6 repeats for smaller surface detail. Because the source captures pale, dry mud, ground and potting soil use explicit color multipliers (0xb7a889 and 0x59442e). This is an art-directed adaptation to damp earth, not a calibrated scan of potting compost. Long clear sightlines can still expose tiling.

Clay samples only the exterior-wall band: repeat [1, 0.30], offset [0, 0.015]. Its photographed color is preserved. Uniform roughness 0.9 approximates unglazed clay while retaining stock-material batching.

Leaf color is normalized in linear sRGB so the existing green/yellow/brown task-health tint remains effective. Veins, mottling and normal detail come from the source photograph. The 256-triangle closed leaf is deliberately adapted; it is not a species-faithful botanical scan.

## Loading and lifetime

The surface factories return immediately with complete matte fallbacks. Their texturesReady() waits for all requested loads and reports failures, including a 90-second timeout for the larger surface set. Surface loaders decode images off the main thread (`createImageBitmap` with `imageOrientation: 'flipY'` and `colorSpaceConversion: 'none'`, falling back to `HTMLImageElement.decode()`) and `preloadAllSurfaceAssets()` can kick off fetches before synchronous scene construction. Do not clone a still-loading surface material: share it, wait for readiness, then rebuild source batches. The app refreshes batches once surface loading finishes, including tasks loaded from a save.

Botanical and forest-bark textures use stable, preallocated `THREE.Texture` identities backed by 1 × 1 neutral placeholders, upgraded in place once off-main-thread `img.decode()` finishes — without 2D canvas readbacks or throwaway procedural fallbacks — so cloned task/batch materials see the photographs automatically. `preloadBotanicalAssets()` begins fetching both leaf and bark maps early. The separate botanical texturesReady() reports atomic success or fallback (15-second timeout for task leaves, 90-second timeout for forest bark).

The runtime woodland HDR (`forest_slope_512.hdr`, 473,669 bytes) is a 512 × 256 Radiance RGBE downsample of `forest_slope_2k.hdr` used solely for 256 × 256 PMREM indirect lighting, cutting transfer and RGBE decode/attenuation overhead by > 93% while preserving mean linear radiance within 0.5%. The app's greenhouseDebug.prepare() combines surfaces, leaves and HDR readiness and compiles scene materials. The performance harness refuses a run with failed required assets. Rendering still needs warmup for actual GPU work.

Dispose returned surface materials only after their final owner is removed; their listeners own their texture clones. Task caches and batch materials share source resources for the page lifetime. See individual module/asset notes for ownership details and CPU checks.

Final integrated screenshots, performance results and remaining limits are in [REALISM.md](../REALISM.md).

## Forest bark correction

[Tree Bark 03](https://polyhaven.com/a/tree_bark_03), photographed by Rob Tuytel, supplies 1024 × 1024 albedo, OpenGL normal and roughness maps for the modeled forest trunks. The source metadata specifies a 1 × 1 metre sample; cylindrical UVs preserve that physical scale. Original bytes and source MD5 values were verified, with SHA-256 provenance in [forest/manifest.json](forest/manifest.json). The three maps total 2,766,458 bytes and use [CC0](https://polyhaven.com/license). No asset preview or rendered tree backdrop is used as a texture.

[Forest Leaves 02](https://polyhaven.com/a/forest_leaves_02), also by Rob Tuytel, supplies 2048 × 2048 moss/leaf-litter albedo, OpenGL normals and roughness for the exterior terrain only. The roughly 3 × 3 metre scan is mapped at physical scale; modeled leaf litter, roots and ferns provide raised silhouettes. Interior mud and task soil retain their own materials. Original bytes and hashes: [materials/forest_leaves_02/manifest.json](materials/forest_leaves_02/manifest.json).

## Derived compact runtime assets

All original Poly Haven source files above remain untouched in the repository for provenance. To cut startup transfer payload from **28,967,529 bytes (27.63 MiB)** to **5,972,114 bytes (5.70 MiB, -79.4%)**, the runtime loads the derived compact files below (`cwebp -m 6 -sharp_yuv`, q=86 albedo/roughness, q=92 normals except exterior ground q=88 and metal ARM q=90; linear `magick -filter Triangle` 512 × 256 RGBE HDR):

| Runtime asset | Dimensions | Source | Bytes | SHA-256 |
| --- | --- | --- | ---: | --- |
| `environment/forest_slope_512.hdr` | 512 × 256 | `environment/forest_slope_2k.hdr` | 473,669 | `a1254022a51b6e052d1c3db2077234883224a0c29e5d4709bdfb541239e0bddd` |
| `materials/weathered_planks/weathered_planks_diff_2k.webp` | 2048 × 2048 | `weathered_planks_diff_2k.jpg` | 342,564 | `a68c0ab7cd7360028f44bee61b7af06511f948e7653147b24bdbd39ea2b43d4b` |
| `materials/weathered_planks/weathered_planks_nor_gl_2k.webp` | 2048 × 2048 | `weathered_planks_nor_gl_2k.jpg` | 1,131,230 | `3f5cdfc5e9f064491708293d89f3a8ba150e279b13fab857524f2b747066c3a2` |
| `materials/weathered_planks/weathered_planks_rough_2k.webp` | 2048 × 2048 | `weathered_planks_rough_2k.jpg` | 26,572 | `2fae4bdd23bdc467d0d2f615bb13566f2ed50a235de2485a139fc70e9766a438` |
| `materials/forest_leaves_02/forest_leaves_02_diffuse_1k.webp` | 1024 × 1024 | `forest_leaves_02_diffuse_2k.jpg` | 481,208 | `350d07594071bf7c6d7c74bf985f23fdbe01aa202b32ac728e1d179357c9efa6` |
| `materials/forest_leaves_02/forest_leaves_02_nor_gl_1k.webp` | 1024 × 1024 | `forest_leaves_02_nor_gl_2k.jpg` | 563,558 | `947fe436d08a765312340fee7d862315ec6dbb3234619dee6bc6c27387c53f63` |
| `materials/forest_leaves_02/forest_leaves_02_rough_1k.webp` | 1024 × 1024 | `forest_leaves_02_rough_2k.jpg` | 122,120 | `25ba861c865898a69e8646a944cd6a299ca724573c57d668414c6a5c126bfdae` |
| `materials/brown_mud_02/brown_mud_02_diff_1k.webp` | 1024 × 1024 | `brown_mud_02_diff_1k.jpg` | 242,584 | `a7ea530fc63ffcce38e3d90c9fdb5fc924ac052fddbe0fb05f1071668abfb53b` |
| `materials/brown_mud_02/brown_mud_02_nor_gl_1k.webp` | 1024 × 1024 | `brown_mud_02_nor_gl_1k.jpg` | 670,416 | `baf99cc18562a52136e83258e7687c70dedd300833de7b8f0928e126b3108900` |
| `materials/brown_mud_02/brown_mud_02_rough_1k.webp` | 1024 × 1024 | `brown_mud_02_rough_1k.jpg` | 199,976 | `f01ce2609ea94685eb3f2675408909dfd3a58fe71553179d6861f928e76ff9c4` |
| `materials/rusty_metal_05/rusty_metal_05_diff_1k.webp` | 1024 × 1024 | `rusty_metal_05_diff_1k.jpg` | 187,832 | `840154c7fa5c035b1cd7846823b301dbc1c0a04971cebe863b72094c35463b65` |
| `materials/rusty_metal_05/rusty_metal_05_nor_gl_1k.webp` | 1024 × 1024 | `rusty_metal_05_nor_gl_1k.jpg` | 120,250 | `8cafaebb9071ed32bc6aaa4695b87e241c6ab401b5d74fe1e4f68698b3ff804d` |
| `materials/rusty_metal_05/rusty_metal_05_arm_1k.webp` | 1024 × 1024 | `rusty_metal_05_arm_1k.jpg` | 87,620 | `b8d2f018168911fee120f1a3d8ff1ea05df5a3fd40af978073163c2883fc8584` |
| `materials/planter_pot_clay/planter_pot_clay_diff_1k.webp` | 1024 × 1024 | `planter_pot_clay_diff_1k.jpg` | 101,578 | `dbf4fe4c210e26172a2722c96943615e32a01b2fa507169d136a278a53f484a2` |
| `materials/planter_pot_clay/planter_pot_clay_nor_gl_1k.webp` | 1024 × 1024 | `planter_pot_clay_nor_gl_1k.jpg` | 135,884 | `ffeaa2782d3b66caf3250dc69934235c45692d3061c94f5a3a3c4a9913fef841` |
| `forest/tree_bark_03_diff_1k.webp` | 1024 × 1024 | `tree_bark_03_diff_1k.jpg` | 365,590 | `373d858052282390ebccbdf732a08250a173d252379143f68e2e93ade94347e4` |
| `forest/tree_bark_03_nor_gl_1k.webp` | 1024 × 1024 | `tree_bark_03_nor_gl_1k.jpg` | 563,556 | `75b1f6cf7f046fbe4689e6af22d972fc0003b3d4f0fc8d4582374cf6fccc31a6` |
| `forest/tree_bark_03_rough_1k.webp` | 1024 × 1024 | `tree_bark_03_rough_1k.jpg` | 46,890 | `d7c63603a6923ae43ddb0869e37d068aaaf7cab32c2bee38ed8c1e94dbfd6968` |
| `botany/potted-plant-02/leaf-diff.webp` | 512 × 1024 | `leaf-diff.png` | 64,514 | `3b074b707ae1392f15ce10d35df89371093190f958a0e50dd1f4d611283389fd` |
| `botany/potted-plant-02/leaf-nor_gl.webp` | 512 × 1024 | `leaf-nor_gl.png` | 33,864 | `f9935888226e88f63c09a2d0c188cd086701dfc04438beed7a597aa394a873d1` |
| `botany/potted-plant-02/leaf-rough.webp` | 512 × 1024 | `leaf-rough.png` | 13,364 | `cb20fec52edd178860c06f29cb9972406690b417f9cabc1d1d80d37dc277076f` |
