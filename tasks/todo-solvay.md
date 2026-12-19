# Solvay: The Salt-Bell Archive — Task Plan

## Deliverable
- Single-file pure-SVG first-person 3D exploration game written to `svg-forest/gemini-helium-xhigh-svg-forest.html` (verify exact slug convention against `svg-forest/index.html` only *after* finishing the game file).
- Tile added to `svg-forest/index.html`, sorted alphabetically by model.
- Commit and push to `main` when verified.

## Strict Constraints
- Pure SVG rendering (`<svg>`, `<path>`, `<polygon>`, `<ellipse>`, `<circle>`, `<rect>`, `<line>`, gradients). Zero `<canvas>`, WebGL, Three.js, or external assets.
- Do not inspect any other files inside `svg-forest/` until the new game is finished.
- No CSS animations/transitions inside the dynamic SVG scene; no `opacity` on `<g>` groups with separately transformed children; keep compositor layers small and constant.
- No NaN/Infinity SVG attributes; clamp `dt`, guard `update(0)` and near-plane divides.
- Mobile: prevent pull-to-refresh, pinch-to-zoom, swipe navigation; twin bottom-corner HTML/CSS virtual joysticks with true `pointerId` multitouch (left: forward/backward, right: turn left/right).

## Checklist
- [x] Check repo rules, lessons, and Modern Web Guidance (`form-factor-adaptation`, `responsive-design`, `performance`, `efficient-background-processing`).
- [x] Draft lore, visual palette, and architecture in `tasks/todo-solvay.md`.
- [x] Implement `svg-forest/gemini-helium-xhigh-svg-forest.html`:
  - [x] Sky dome, azimuth-locked meridian sun, astrolabe rings, crescent moon, parallax cloud banks, distant chalk mesas/aqueducts.
  - [x] Perspective-projected ground: travertine salt flats, flooded mirror-channel pools, receding grid/contour facets, directional sun-path shimmer, directional prop shadows.
  - [x] 6 distinct stylized SVG props (Parasol Carillon Cedar, Lantern Arch Pine, Great Brine Arch monolith, Porcelain Tide-Cairn, Brine-Reed & Glass-Bulb cluster, Paper-Ray Sky Kite) + drifting salt-pollen motes.
  - [x] Curated opening vista + endless deterministic chunk streaming & bounded eviction + trunk collision sliding.
  - [x] Pooled SVG DOM nodes across 4 depth buckets separated by flat atmospheric haze veils (zero per-frame DOM churn).
  - [x] Head-bob, lateral sway, subtle banking roll on turn, subtle pitch look on vertical mouse drag.
  - [x] Controls: desktop WASD/Arrow keys + mouse click-and-drag (Pointer Events capture) + optional Shift brisk stride; mobile dual HTML/CSS virtual joysticks with true independent `pointerId` multitouch + safe-area insets.
  - [x] Optional synthesized Web Audio soundscape (breeze, salt-crust steps, archive chimes).
  - [x] Responsive `viewBox` adaptation, title card, minimal compass ribbon, optional Lore/Field Ledger modal & ephemeral milestone notes.
- [x] Automated & visual verification:
  - [x] Headless browser check: desktop `1280×720`, widescreen `2560×1440`, tablet `768×1024`, mobile `390×844` (with `hasTouch: true`).
  - [x] Verify simultaneous multitouch on left + right joysticks (walking + turning together, lifting one preserves the other).
  - [x] Verify keyboard movement, mouse drag look, head-bob delta, long-distance chunk eviction & bounded SVG node count, zero console errors, zero `NaN` attrs.
  - [x] Check compositor layer stability via CDP `LayerTree.enable` while moving (`layerTreeDidChange` count stayed empty/constant).
  - [x] Inspect screenshots with `read_file` and refine any visual or layout issues.
- [x] After finishing the game: check `svg-forest/index.html` and directory filenames for exact slug format (`gemini-helium-xhigh-svg-forest.html` matches `gemini-4-neon-xhigh-svg-forest.html`), add alphabetically sorted tile between `Gemini 4 Neon` and `GLM-5.2`, verify index renders cleanly with `.badge--solvay` colors `#1f4d5b` / `#f2c985`.
- [ ] Stage, commit, and push to `main`.

## Review
- Refinements applied after visual screenshot inspection:
  1. Replaced near-plane mirror channel quad sorting with edge-clipped seamless flat ribbon quads, deepened `water-grad` contrast, and removed cross-quad strokes to eliminate hairline seams on ultrawide screens.
  2. Fixed self-intersecting Lantern Arch Pine trunk Bézier path so left/right edges flow smoothly with flush vermilion lacquer collar bands.
  3. Recomputed Great Brine Arch inlay bands mathematically flush to the tapered pylons, split the threshold into separate left/right pylon footings so the mirror-channel flows cleanly through the arch, centered the opening monolith at `(-0.8, -88)`, and pushed macro-grid random monoliths beyond `125m` from spawn.
  4. Upgraded Porcelain Tide-Cairns to lathe-turned ceramic vessels with glaze highlights and curved pennants; upgraded Brine-Reeds to tapered calligraphic polygon blades; upgraded Paper-Ray Sky Kites to curved manta-kite silhouettes; softened title card opacity and elevated meridian sun slightly.
- Headless Chrome verification (`verify-solvay.mjs`):
  - `canvases: 0`, `imgs: 0`, `filters: 0`, `badAttrsCount: 0`, `nanErrors: 0`, `consoleErrors: []`, `failedRequests: []`.
  - Constant pooled `svgNodeCount: 3232` across title, opening vista, walking, and long-distance (`84.57m`) runs; `activeChunks` bounded (`169 -> 195`).
  - Desktop keyboard movement (`z: 0 -> -11.292`, `bobPhase: 0 -> 8.757`, `bobAmp: 0.999`) and mouse drag look (`yaw: 0 -> 1.3376`, `pitch: 0 -> 0.0896`) verified.
  - Mobile `390×844` true multitouch verified: left (`pointerId: 101`, `valueY: 1`) + right (`pointerId: 202`, `valueX: 1`) simultaneously drove forward walk and right turn (`x: 3.525, z: -5.335, yaw: 1.1155`); lifting right reset only right stick while left stayed active (`valueY: 1`).
  - Index check: 51 total tiles; `Solvay` at index 16 between `Gemini 4 Neon` and `GLM-5.2`; computed colors `["#1f4d5b", "#f2c985"]` vs sibling `["#4c2d5c", "#f2b06e"]`.
