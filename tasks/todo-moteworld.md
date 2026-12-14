# Moteworld: 8-bit particle world (utils/moteworld.html)

Request: an 8-bit style simulated 2D world built on particle physics, with random
scenarios, a generator that creates particles, and click tools to erase, add, or
build structures that change how the world grows. Add to utils/, commit, push.

## Plan
- [x] Engine: cell grid (typed arrays), bottom-up scan with alternating direction,
      density displacement, falling velocity, liquids with persistent flow direction,
      gases with wind, fire (free flames + anchored burning fuel), explosions that
      throw free-flying particles, cloud drift with wrap-around.
- [x] Ecology: rain wets soil into mud, seeds sprout by context (grass, flower,
      tree, vine, cactus on sand, kelp underwater), plants drink and branch,
      flowers reseed, bees pollinate, fire leaves ash, ash plus water becomes soil,
      moss creeps over damp stone, ice freezes water with a limited charge.
- [x] Day/night: dithered sky, sun and moon, stars, palette dimming, blurred glow
      layer for fire and lava; growth and evaporation follow the sun.
- [x] Generators: GEN blocks emit any element (rate, pulse mode for the volcano);
      DRAIN swallows loose motes.
- [x] Tools: brush, erase (right-click too), line, box (fill), generator, stamps
      (bucket, funnel, ramp, planter, terrarium, house, hive, bridge), fling, bomb.
- [x] Scenarios (seeded, shareable via #id-seed): Verdant Vale, Ember Isle,
      Frostbound, Hollow Deep, Glass Dunes, Tar Flats, Sky Isles, Glasshouse, Blank.
- [x] UI: Phosphor Wake pixel font, bevelled 8-bit buttons, side panel on desktop,
      bottom dock on phones, HUD (clock, wind, motes, greenery), help overlay,
      speed/step/pause, CRT toggle, small WebAudio blips and booms, pause on blur.
- [x] Verify in headless Chrome: console clean, every scenario renders, tools change
      the grid, performance per tick/render, phone viewport layout.
- [x] utils/index.html card + README line, commit, push.

## Review
Verified in headless Chrome (real GPU, CDP harness in gitignored tmp/moteworld/):
- All nine scenarios load with a clean console; at 1280x800 the grid is 255x183 and a
  tick costs 0.06-0.52 ms, a render 0.1-0.25 ms.
- 21 scripted checks with real mouse/keyboard events pass: box, right-drag erase,
  generator filling a box, brush pour, line, stamp, fire burning a beam to ash, bomb
  (flying motes then settling), fling, seeds sprouting in wet soil, step, brush size,
  help open/close, speed, N for a new world, pause on blur and resume on focus.
- 18k-tick soaks (5 min of sim) per world: no runaway populations, worst tick 0.4 ms.
- Phone 390x844 portrait and 844x390 landscape: no horizontal overflow, touch painting works.

Bugs found and fixed along the way: cloud wrap-around shredded clouds into stripes;
sand sank through lava and pushed it to the surface; rain on foliage made every wet
plant cell sprout (green walls); clouds held tens of thousands of drops (slow floods);
all lava cooled, plugging the volcano; liquid generators could not emit upward; star
brightness above 1.0 overflowed the red channel (cyan stars); BUILD elements sat below
the panel fold at 1280x800.

## Physics pass (2026-12-05)
Request: improve the physics and how materials interact, lava and water especially.

- [x] Heat model: every cell carries a temperature; heat flows between neighbours by both
      materials' conductivity and heat capacity; air drifts to the weather, warm air rises.
- [x] Phase changes with latent heat banked in life[]: water boils and freezes, ice and snow
      melt, steam condenses, mud dries, sand fuses to glass, hot glass shatters in cold water,
      embers go to ash, acid boils off, fish and bees die of heat, flammables ignite at their
      own ignition temperatures. Fire is a heat source; explosions heat what they hit.
- [x] Lava: viscosity follows temperature, crystallising lava banks latent heat, sets into
      BASALT (new, static) where it rests or CINDER (new, black sand) where water shatters it
      or it is still falling; basalt and cinder remelt in fresh lava.
- [x] Deep heat: worldgen marks magma chambers and the deep band as hot zones so they stay
      molten. Volcano vent pressure lifts its lava column, spills over the lip, throws bombs and
      breaks out through the young cone's flank once it stands tall (it used to choke itself).
- [x] Other mechanics: grains sink slowly through viscous fluids, a heavier liquid slides
      under a lighter one sideways, fast drops splash, wet sand holds a steeper slope, ice floats,
      deep snow packs into ice, plants slow in the cold, lone cloud wisps evaporate.
- [x] Rendering: hot solids glow by temperature, lava colour follows temperature, hot water
      bubbles, wet sand darkens, heat view (V / HEAT), temperature in the hover readout.
- [x] Verify: controlled experiments, soak, interaction, phones, night; commit and push.

### Review
- tmp/moteworld/physics.mjs (controlled scenes in a blank world): lava into a pool makes
  cinder, steam and clouds; a walled lava pool grows a basalt crust (first set at tick ~125,
  core still 874 degrees at 1,325 ticks); 10x10 ice melts in ~7,400 ticks in air and an 8x8
  block in ~600 in water; cold-water ice rises 34 rows in 400 ticks; wood and leaves touching
  lava in a basin catch within a few ticks (lava lights burnables on contact as well as by
  heat); blasting powder beside lava goes off in ~11-29; a wood beam burns end to end in
  ~3,500 ticks; fish die as lava heats their pool; mud beside lava dries.
- Soak (18k ticks per world): all populations bounded; worst tick 0.44-0.89 ms (was
  0.16-0.40 before the heat pass, which costs ~0.37 ms on a 255x183 grid). Ember Isle settles
  at ~760 lava / ~700-880 basalt with a summit lava lake; Hollow Deep holds its deep lava (1,778)
  with steady steam over the vents.
- interact.mjs 21/21 (the fling check is timing-sensitive and once read nf=5; repeat runs
  read 19-35, baseline 18-45). Phone 390x844 and 844x390: no overflow, HEAT fits, touch paint.
- Not checked: Safari/iOS and Firefox; sound.

## Endless world, zoom and pan; move to the arcade (2026-12-05)
Request: vines blocked water (unrealistic); make the world fully procedural with panning and
zooming, on the way to microscopic-to-pangalactic with edits kept at every scale ("change my
backyard, zoom out to the Milky Way, come back and it is still there; erase the Earth from up
there and it is gone"); start with zoom 5x in and 5x out plus panning; move from utils/ to
arcade/ as a simulation.

- [x] Water, oil and acid run through soft plants (leaves, flowers, grass, stems, vines, kelp)
      instead of pooling on them; trunks and cactus still hold water.
- [x] Scales: three levels, each 5x apart (close-up 5x, ground 1x, landscape 1/5x). Each level is
      its own simulation; only the level on screen runs.
- [x] Procedural world: every cell generated on its own from the seed and its world position;
      endless sideways, 1000 ground cells deep (sea level at 600, molten bottom). The old
      scenarios became biomes alternating along it (Verdant Vale, Ember Isle, Frostbound, Hollow
      Deep, Glass Dunes, Tar Flats, Sky Isles), blended at their borders. Climate by biome and
      altitude (snow caps, frozen ponds), level of detail so the landscape scale is not speckled.
- [x] Storage: 40x40 chunks per level; chunks never changed are not stored (regenerated), only
      changed ones are. A window of chunks around the camera simulates and slides as you pan.
- [x] Cross-scale consistency: leaving for a coarser level folds changed chunks up (5x5 majority,
      generators win); each chunk keeps a signature of the coarse cells it last agreed with
      (material + hand-edit count) and redraws only blocks whose coarse cell changed. Fine
      structures survive coarse weather; a coarse cell that turns solid, stops being solid or is
      edited by hand (erasing empty sky included) wins.
- [x] Window edges: falling motes continue into the stored chunk below; vapour leaving the top and
      cloud water blowing out downwind are banked and come back as cloud or rain.
- [x] Controls: zoom buttons, - and + keys, Ctrl+wheel / trackpad pinch, two-finger pinch on touch
      (one step per pinch); pan with the PAN tool (P), middle-drag, wheel, arrows, two fingers.
      Zooming straight back returns to the same spot. Biome picker travels to the nearest region.
- [x] Moved to arcade/moteworld.html (git mv), arcade card, README line moved, utils card removed,
      utils/moteworld.html now redirects (keeps the hash, so old links open the same world).

### Review
- persist.mjs, every biome, 5/5: a ground-level wall ring survives zoom out (600 landscape
  ticks) and back, and panning 6000 cells away and back; close-up glass survives two levels up
  and back; erasing at landscape scale leaves 0 cells in the ground-level area below.
- physics.mjs: vine shelf passes all water (219 below, 0 above); a wall shelf holds it (225
  above); heat experiments unchanged in kind.
- explore.mjs: every biome at three scales, console clean; a zoom step ~15 ms (first ~190 ms
  while the JIT warms), a 10-cell pan ~1.2 ms, tick 0.6-1.3 ms on the 320x280 window.
- soak (18k ticks per biome): bounded after two fixes found by a water ledger (the generated cloud
  band held 7x the old water; clouds now per biome, banked water re-enters at similar wetness).
- interact.mjs 21/21; zoomui.mjs 12/12 real input (buttons, keys, Ctrl+wheel, wheel pan, arrows,
  PAN drag, picker); touchzoom.mjs: two-finger pan, pinch in/out one level each, one-finger paint;
  phone 390x844 and 844x390: no overflow, header two rows.
- Not done yet: more scales (planet, solar system, galaxy, microscopic) with their own materials
  and generators; persistence across page reloads; Safari/Firefox untested.

## Plants that hold on, mushrooms, saves, open edges (2026-12-05)
Request: plants must be held by soil or another non-plant solid (else fall and decay; floating
plants were appearing); plants in sunless caves are mushrooms; save to localStorage; Clear
confirms after 6+ changes; living things and plant/animal generators slow water but never
block it (wood still does); water reaching the window edge keeps flowing out instead of piling.

- [x] Support: every 30 ticks a flood fill from plant cells touching a non-plant solid (or the
      window edge) marks what is held; the rest withers into LITTER (new powder: falls, burns,
      rots into soil, faster when damp).
- [x] Light: a column is lit to its first opaque cell, then light spreads 24 cells sideways
      through open air; columns whose window top is underground start dark. Green plants in the
      dark stop growing and slowly wither; seeds in the dark sprout mushrooms (new species: stalk
      plus a cap, one in eight glowing) that shed spores. Generated caves get mushrooms.
- [x] Permeability: leaves and flowers 0.75, grass/stems/vines/kelp 0.6, moss 0.5, trunks and
      cactus 0.3, generators of living things 0.5 chance per try; wood, walls, rock hold.
- [x] Window edges: liquids flowing out a side and powders sliding off one carry on into the
      stored world; thrown motes land out there; vapour drifting out joins the cloud bank.
- [x] Saves: per world (biome + seed), the 4 most recent kept, only stored chunks, run-length
      encoded; restored on reload (camera, scale, day, change count). Bare address reopens the
      last world. Saved every 10 s, on hide and on leave; quota errors drop older worlds.
- [x] Clear asks (KEEP IT focused) after 6+ changes; clearing deletes that world's save.
- [x] Tar Flats pump moved inside its tank (with open edges it would pour forever).

### Review
- newfeat.mjs 14/14 (3 runs): vine held by a beam and by the floor, floating vine falls, cut
  beam drops it as litter, litter rots to soil; dark box grows mushrooms (124 stalks) and no
  green plants deeper than the skylight reach, open ground grows green; generated caves have
  mushrooms; 401 water cells seep through a trunk, 0 through a wooden wall; water leaves past
  the window edge with 1 cell left in the edge column.
- savetest.mjs 9/9 real clicks: 7 changes counted, walls/camera/count back after reload, bare
  address reopens the last world at its scale, Clear asks at 7 (Keep it keeps), clears and
  deletes the save, 2 changes clear without asking. A modified meadow saves in ~5 KB.
- soak bounded in all biomes (worst tick 1.5 ms); interact 21/21, zoomui 12/12, touch 4/4,
  persist 5/5, phones and night clean.
- Bug found by looking: cave mushrooms reappeared 5x-scaled at close-up because child
  signatures skipped the mushroom pass; signatures now come from the coarse chunk as generated.

## Ember Isle's volcano (2026-12-05)
Report: the volcano pulsed and built a flat lava plate on top of its cone.
Causes (all in the vent code): a fixed 380-on/820-off timer; a generator block blinking every
16 ticks at the crater floor; a lava column allowed one cell above the rim, after which a
"flank breakout" melted sideways from the top of the column and widened a perched lake whose
cooling edges built a basalt pedestal; flows set within a few cells, coating the upper cone.
Found on the way: caves were carved through the volcano's throat, so the conduit drained into a
cave below the window (the old vent hid it by refilling every tick).

- [x] Eruptions on no timetable: each 600-tick spell erupts with chance 0.22 at a random
      strength (0.4-1.4); quiet spells drain the crater lake back down the throat.
- [x] Lava column capped at the crater rim; a full crater pours over its lowest lip (stopping at
      lava already pouring over) or melts a breach through cooled rim; bombs scale with strength.
- [x] Crater bowl kept hot (crust remelts and drains, the crater stays a crater); no caves in
      the hot rock round the chamber and throat; an erupting vent refills gaps beneath it.
- [x] Runnier fresh lava (conductivity 0.07, moves 0.1-0.85 per tick by temperature, disp up to
      3), smaller vent (rate 40); the vent is drawn as steady lava; hover says ERUPTING/QUIET.

### Review
volc.mjs 16 frames over 36k ticks at night: summit never above the rim (12-13 over the vent,
was a plate 14 over it, 30-36 wide), four eruptions at irregular times with flows down the
flanks (one set a tree alight), crater bowl visible between eruptions, basalt ~1,300 cells
after 10 minutes (was ~1,900 after 5.5). Conduit holds 460 lava cells (drained to 0 before the
cave fix). Lava physics experiments, persist 5/5 (meadow, volcano), newfeat 14/14, soak all
biomes bounded, worst tick 1.5 ms.

## Snow that piles up and never melts (2026-12-05)
Report (Frostbound, sky -3, afternoon sun): drifts 20-30 cells deep round the trees, not melting.
Causes: one snowflake made one cell of snow forever (no settling; packing into ice was 1:1 by
volume); snow felt warm air only through still-air conduction (0.0024 per face), so a drift in
+1 air at noon did not melt at all; no sunshine on snow; flakes fell through any air as snow;
melting gave a full cell of water per cell of snow. Frostbound's cloud band empties into the
window, so a cloudy slope gained snow steadily (6 -> 20 cells deep over 6 game days).

- [x] Snow open to the air takes the air's temperature fast (SNOW_AIR 0.02), plus up to
      SOLAR=3 degrees of sun when the air above it is lit; melt latent heat unchanged.
- [x] Fresh snow is a third water: a melting cell gives water 1 time in 3 (packed: 2 in 3, dense: always).
- [x] Settling: a buried cell takes in the snow above it (SETTLE 0.00006 per layer above, up
      to 4), to three times fresh density (aux 2); dense snow under 4+ layers slowly turns to ice.
- [x] Falling flakes in air above 1.5 degrees melt into raindrops.
- [x] Generated snow cover is old, dense snow (aux 2), so Frostbound's blanket keeps its depth.
- World generation's snow line left as it was (surfT < 0): moving it would make saved chunks
  re-refine against changed parent cells. Snow between about -5 and 0 now melts on sunny afternoons.

### Review
snow.mjs (6 game days on a cloudy Frostbound slope, user's world 8fbee4): max drift 20 -> 15
at the peak of the snowfall, settling back to 8; ice 838 -> 274. snowdrift.mjs (16-cell drift on a
shelf, no snowfall, one day from dawn): mild site (+1.2 noon) 198 cells -> 54 (HEAD: none melted,
58 became ice); cold site (-16.5) depth 16 -> 5 by settling (HEAD 13, 63 ice). Physics: snow
block in warm air melts in ~450 ticks (was 2,400-4,400); 30 flakes dropped through 7-16 air land
as 28 water (HEAD: 30 snow). Glacier soak keeps its cover (snow 1,140, ice 263 vs 955/450 on HEAD).
persist 5/5 (glacier), savetest 9/9, newfeat 14/14, interact 21/21, soak all biomes bounded.

## Black hills behind the dunes (2026-12-05)
Report (Glass Dunes, landscape scale, dusk, BOMB tool at radius 24): black hill shapes above the sand.
Cause: bomb craters in dune crests. Empty cells below the generated surface draw the underground
backdrop, and the only two backdrops were near-black earth and stone. A crater therefore showed
a black patch with the dune's old outline on top and the slumped sand's V below.

- [x] Third backdrop, sand (bg 3) at about 58% of the sand's colour, used for the top layer
      wherever that layer is sand (dunes, beaches, sandy lake beds). Hover says SAND (BACKDROP).
- Backdrops are generated, never saved, so existing saves pick it up with nothing to migrate.

### Review
dunes.mjs: two craters blasted into dune crests at landscape scale, shot at dusk and noon. On
HEAD they are near-black hills; now they are the dune in shadow (dusk) or a darker sand wall
(noon). persist 5/5 (dunes), short soak of dunes/isles/meadow clean.

## Holes that can see the sky are sky (2026-12-05)
Jason's rule (confirmed before building): a hole shows sky or the underground backdrop depending on
whether it can see the sky straight up. Open holes turn to sky; ground dug out under cover keeps
its backdrop; sky stays sky when roofed over; opening a roof turns the column below the opening
to sky, natural caves included.

- [x] openSky() each tick: in every column, cells above the first opaque one (the light map's
      OPAQUE set: water, glass, ice, plants and lava don't cover) lose their backdrop for good.
      Columns whose top edge is underground are skipped (they can't see up).
- [x] Backdrops are now chunk state: written back from the window, part of the change checksum,
      saved (12th field, RLE); older saves without it regenerate backdrops and open holes clear again.
- [x] Across scales: a coarse open cell takes sky when most of the 5x5 block under it has it;
      a block refined from a coarse cell with sky gets sky.

### Review
skytest.mjs 8/8: open hole -> sky; covered tunnel keeps backdrop; roof over sky leaves sky; shaft
into the tunnel opens only the columns under it; all of it after a reload and a zoom out and back;
an older save loads; a hole roofed at landscape scale is sky under the roof up close. dunes.mjs:
bombed crests are bites out of the dunes with sky behind (dusk and noon). Stock worlds: the rule
opens almost nothing unprompted (Ember Isle's lava-filled throat, 0-15 cells elsewhere). Stored
chunks after panning match HEAD; saves 5-60% larger (backdrop field). openSky ~0.045 ms/tick.
physics, newfeat 14/14, savetest 9/9, persist 5/5, zoomui 12/12, interact 21/21, soak all clean.

## A cloud stuck on a tree (2026-12-05)
Report (Hollow Deep, night): a cloud pinned against a tree trunk. Cause: wind drift moved a row of
cloud one cell only if the cell ahead was empty, and nothing else ever moves a cloud, so any
obstacle (a trunk, a canopy, a cliff) held that row for as long as the wind blew that way.

- [x] Clouds pass through trees, flowers, seeds and bees: the front cell hops to the first open
      cell past them (up to 12 cells, a canopy's width). Steam and smoke trade places with them.
- [x] Against anything solid the front cell is pushed up (diagonally ahead, else straight up),
      so a cloud climbs a cliff or a mountainside and goes over.
- [x] Debug hook: __mote.set('windBase', v) to hold the wind for tests.

### Review
cloudtest.mjs (blank world, steady west wind, 1,500 ticks): clouds end up past the tree (HEAD:
48 cells still pinned) and over a 30-cell cliff (HEAD: 24 pinned); the tree's trunk matches a
control tree's (52/52). physics, newfeat 14/14, interact 21/21, skytest 9/9, soak all biomes clean.

## Abrupt biome borders (2026-12-05)
Report (Frostbound/Hollow Deep at landscape scale): the change from one biome to the next is a
straight vertical seam underground. Cause: only the ground line, temperature and top-layer depth
blended across a border; cave size, moss, cave lakes, lava level, hot rock, pockets and sand
lenses all switched at the border's midpoint column, as did trees, grass and clouds.

- [x] Underground settings per biome (DEEPP) mixed by deepAt(X, Y) across a wider stretch
      (+-0.22 of a region) along a border that wanders with depth; the lava, hot-rock and
      cave-water levels also wobble where they slope, so they don't rule a straight line.
- [x] Surface: each side's top layer thins out towards the other, sand lying over soil (no more
      deep-sand cliffs against soil); trees come from either side by chance weighted to the
      nearer one; grass, flowers, cacti and clouds thin out or fill in.
- [x] Saves: chunks carry the generator version (13th field). An older chunk over coarse cells
      that were never stored takes the new generator's cells as its baseline; a new chunk under
      an older saved coarse chunk takes what that holds (hand edits still come down). Without
      this, reconcile would redraw everything the new generator moved in 5x5 blocks.

### Review
blend.mjs (borders at landscape, HEAD vs new): glacier>cavern, cavern>volcano, cavern>dunes,
glacier>dunes, dunes>oil all change gradually; others were already similar underneath.
blendground.mjs: same at ground scale. blendsim.mjs: border stable over 2,400 ticks, pan cost
0.29 vs 0.27 ms. genmig.mjs (save on HEAD, load on new): 8/8 incl. a ground-only save; with the
migration removed, 5,701 saved cells and ~3,000 fresh cells get redrawn. newfeat 14/14,
savetest 9/9, persist 5/5, zoomui 12/12, interact 21/21, skytest 8/8, physics, soak all clean.

## Clouds behind the islands (2026-12-05)
Report (Sky Isles, landscape): clouds pile up against the floating islands and climb them in
streaks. Jason: clouds should be behind everything, while rain still lands on things. Cause: the
previous fix (f2996cc) pushed a cloud up any solid face, so a cloud meeting an island crawled up
its side and smeared into single-row streaks.

- [x] A hidden cloud layer (veil, window state): a cloud run that meets anything but open air,
      steam or smoke slips behind it a cell at a time; the hidden water moves on with the wind
      and comes out as cloud in open air with sky behind it (never into a cave). Replaces both
      the tree hop and the climbing.
- [x] Only open cloud rains, so rain still falls on whatever a cloud is passing behind.
- [x] Hidden cloud is banked (comes back from upwind) when its chunk leaves the window; digging
      out what hides it lets it out where it is.

### Review
cloudisle.mjs (blank world, steady wind): a 36-cell cloud goes behind a 40-wide island and comes
out whole in its own rows, 0 cells above the island (HEAD: 36 climbed over it), 31 drops of rain
on an island under a passing cloud. cloudtest.mjs: clouds pass behind a tree and a cliff and stay
in their rows (max 1 cell off; HEAD 9); the tree is untouched. ledger.mjs: window water declines
the same as HEAD (5,595 -> 3,292 vs 5,589 -> 3,187). newfeat 14/14, savetest 9/9, persist 5/5,
zoomui 12/12, interact 21/21, skytest 8/8, physics, soak all biomes clean (worst step 1.6 ms).

## Eleven scales, scale-specific elements and life, off-screen generation (2026-12-06)
Jason: "continue with changing the types of elements and life etc that we can build at different
scales and now expand to 2000x down to (1/2000)x. fix any bugs you encounter, ensure world gen
continues off screen so it's not like rapid catch up when you pan, and keep it performant."

Scales are 5x apart, so the range is levels -5..+5: 3125x down to 1/3125x (the nearest steps that
cover 2000x both ways). Three tiers share one engine and one material table:
- MICRO (-5..-3): sand as grains with pores, soil as clay crumbs, plant tissue as cells; life is
  microbes, algae and fungal hyphae.
- GROUND (-2..+1): today's materials and life.
- MACRO (+2..+5): continents, oceans, mountain ranges, forests and towns, a cloud deck, the
  atmosphere fading into space, crust and a glowing mantle.

- [x] Panning: prefetch chunks beyond the window in spare frame time, keep recently used loose
      chunks (LRU) instead of regenerating parent chains, skip reconcile when no ancestor is
      stored and work out a chunk's signature only when needed, a live margin of a whole chunk
      (was 10 cells), motes leaving the window fall through several chunks instead of hanging
      at a chunk's bottom row, and no tick burst after a slow frame.
      edgecatch.mjs (same world columns, per view band, landscape, panning right): Sky Isles
      leading edge 15.6 vs 26 changes/column-frame mid-view before, 21.5 vs 24 after.
      Also fixed: a Sky Isles island floating above another one in the same columns wasn't
      drawn at all, leaving its trees hanging in the air.
- [x] Levels -5..+5: string chunk keys, an 11-level map set, a tall world (space above, crust
      and mantle below), safe coordinates at 3125x, per-level labels, saves.
- [x] Macro elevation E(X) (continents, ocean basins, ranges, hills) that shifts each column's
      local profile; biomes chosen by elevation and climate (new OPEN SEA biome); temperatures
      and the cloud base follow it. Old saved worlds keep a flat macro field so their chunks fit.
- [x] Macro tier generator with level-of-detail (no sub-cell caves or blades), FOREST and TOWN.
- [x] Micro tier generator from the ground material at each point, GRAIN, CLAY, DETRITUS,
      CELL, MICROBE, ALGA, HYPHA.
- [x] Crossing tiers: fold maps (grain -> sand, canopy -> forest) and refine patterns (forest ->
      trees, sand -> grains); only blocks that changed fold up.
- [x] Per-scale element palettes and stamps, HUD and help text.
- [x] Verify: pan frame times, zoom through all 11 levels, persistence across the whole range,
      soak each tier, existing suites.

### Review
- Panning (panperf.mjs, real rAF, pan work counted in the frame): p95 6-9 ms at 3125x, 125x,
  ground, 1/125x and 1/3125x; worst frame 11 ms even at 20 cells a frame; no tick bursts.
  edgecatch.mjs: the leading edge of a pan now changes as much as mid-view (Sky Isles 21.5 vs 24,
  was 15.6 vs 26). settle.mjs: fresh ground changes about as much in its first 30 ticks as at
  600 (dunes 192 vs 209, was 612 vs 276 from pockets pouring into caves).
- persist11.mjs 8/8: a ground wall survives 1/3125x and back; grains painted at 3125x survive a
  trip to ground scale and a reload; land erased at 1/125x is gone at ground scale; a ground
  generator stays a sprinkling at every finer scale; forest painted at 1/25x comes down as trees;
  sand painted at 25x is grains at 625x.
- lifetest.mjs 6/6: bacteria eat detritus and divide; algae grow in light, none in the dark;
  hyphae spread through soil pores; forests spread over open land; towns grow by water; each
  tier's palette.
- Existing suites: persist, savetest, interact, zoomui (updated for 11 scales), skytest, newfeat
  (cave-mushroom search widened), physics, genmig (HEAD saves load clean), cloudtest, cloudisle.
- savesize.mjs: a wander through all 11 scales stores 901 chunks, 545 KB of localStorage.
- soak.mjs: every biome at ground scale for 18,000 ticks (worst step 0.95-2.15 ms), steady;
  forests and towns at 1/125x for 9,000, steady. microsoak.mjs: a pond at 3125x kept its
  bacteria film (3,254 -> 2,277 over 9,000 ticks; before the film could feed, 3,146 -> 8).
- Later fixes: the mantle sits deeper under ranges (it bulged up under them); the old world's
  lava zone is a dull glow at 1/25x, not a bright stripe under every land.
- Not checked: Safari and Firefox; a phone in the hand.

## Fish at every scale, life cycles, scale artifacts (2026-12-06, later)
Jason, with two shots (125x: white branching "coral" in a pond; 25x: a green slab standing in the
water): "noticing some scaling effect issues where micro scale isn't translating correctly to
macro ... the fish are big at the smaller scale but they should still be there, they would be
even more visible of course and a huge component of the micro ecosystem because they produce
detritis and eat algae and micro stuff. life should reproduce etc. spend some time making the
interactions and lifecycle of these things much more realistic and improving the simulation scale"

Causes found:
- The white coral is fungal threads: hyphaUpd counts WATER as damp, so a thread grows into open
  water from any thread already there, branching forever.
- The green slab is a cactus that grew at 1x, pasted down as solid 5x5 blocks at 5x and again at
  25x (25 cells wide). Plants are per-scale (each level generates its own), but plant growth at a
  coarser level was pasted into the finer ones whole, with every cell a growing tip.

- [x] Threads grow only along solid damp things (crumbs, grains, detritus, cells, wood, litter),
      never out into open water or air; a thread with nothing solid beside it rots away.
- [x] Up close plants have shape: generated plants are drawn at true size, so a cactus at 25x
      was a 50-cell slab with a slanted top (this was the slab in the shot). Cacti get a level
      domed top, ribs and spines; trunks bark; a 25x canopy is single leaves on a net of twigs;
      kelp a stipe with blades. GEN_V 4.
- [x] Plants stay per scale: a coarser level's growth or die-back (plant, leaf, flower, moss,
      litter) doesn't paste down; hand edits still do, with one growing tip per block.
- [x] Fish at the ground scales live a life: feed (plankton in sunlit water, algae, bacteria,
      detritus, seeds, drowned bees, kelp), age, lay eggs when well fed and not crowded, starve or
      die old into detritus. New EGG element; detritus rots at ground scales (soil on land,
      dissolves in water).
- [x] Fish at the microscopic scales: the 25x fish swim in as big multi-cell fish (about 9 cells
      long at 125x, 34 at 625x, 120 at 3125x), borrowed from the 25x level and written back when
      they leave or you zoom out, so a fish you zoom in on is the same fish. They avoid grains and
      the surface, chase food, eat algae, bacteria, detritus and eggs, leave droppings (detritus),
      lay eggs that hatch into fry, and die into a fish-shaped heap of detritus.
- [x] Nutrient cycle at the microscopic scales: water carries nutrients (aux bit); bacteria
      eating detritus release them, crumbs of soil leach them; algae need them to divide, age
      and die into detritus. Bacteria starve into detritus too.
- [x] Palettes, hover names, help text; saves keep borrowed fish.
- [x] Bees carry nectar home; a hive that gets nectar raises more bees (beetest: 35 bees by a
      meadow of flowers vs 26 with none).
- [x] Found on the way: an OPEN SEA picked on raised ground (macro E 30..120) was dry rock under
      the sky; sea and sky-isle floors now lie below the real sea there. GEN_V 5.
- [x] Verify: repro of both shots, lifetest, a fish ledger across zooms, micro soaks (populations
      persist, no runaway), ground fish soak, perf at each micro scale, persist suites.

### Review
- Repro (Jason's world oil-20f803, Glass Dunes): the 25x slab was a generated cactus drawn at true
  size as a flat rectangle; it is now a domed, ribbed cactus with spines (pz-sheet.jpg). Plant
  growth at 1x no longer pastes into 5x/25x. Threads no longer grow into open water (lifetest:
  12 in soil, 0 in the water over it, 5,000 ticks).
- fishtest.mjs 4/4: ground fish lay roe that hatches and level off (8 -> peak 44-73 in a tank,
  plankton shared); big fish up close graze algae and bacteria and leave droppings; five 25x fish
  zoomed in on are 12-cell fish at 125x and five fish again at 25x; fish up close survive a reload.
- lifetest.mjs 7/7 (algae now need nutrients: 25-232 with them, 6 in clean water, 0 in the dark).
- ecosoak.mjs, 18,000 ticks with the day cycle: 125x pond, algae bloom to ~1,700 and ease to
  ~550 as nutrients return, fish fed 0.8-0.96, 3.8-4.3 ms a tick; 3125x, algae 480-710, bacteria
  ~1,000, nutrients ~400, a passing 150-cell fish fed, 2.9-3.2 ms.
- seafish.mjs: open sea at 1x, generated fish 52 -> ~100 and steady over 18,000 ticks.
- panperf.mjs at 125x, 625x, 3125x: p95 5.4-5.8 ms, worst 7.6 ms, no frame over 16 ms.
- Suites: persist11 8/8, persist, zoomui, newfeat, physics, savetest, interact, skytest,
  cloudtest, cloudisle, genmig all pass; soak of every biome at 1x (worst step 1.1-2.3 ms).
- Not fixed (pre-existing): a coarse level's sim change comes down as a block 5x per level, so a
  cell of sand that slid at 1x is a 125-cell cliff at 125x (seen at a pond bank after running 1x,
  5x and 25x). Smoothing it needs shape-aware pasting of ground blocks.
- Not checked: Safari and Firefox; a phone in the hand.

## A much larger simulated area (2026-12-06, later still)

Jason: "simulate a much larger area at once so that panning isn't so terrible for offscreen
areas (weird effects will happen as you pan onto them)". The window was the view plus 40 cells,
so anything a screen away was frozen (or freshly generated) until it came into view.

- [x] Window about one screen past the view on every side (capped at 520k cells for big screens).
- [x] Chunk slots sleep off-screen: a slot runs every tick while something in it moved (or a
      change on its edge with a neighbour) in the last 40 ticks; otherwise 1 tick in 16. Heat has
      its own clock (air/cloud drift doesn't count; things born hot or cold wake it; heat passed
      across an edge wakes the neighbour). Slots in and within MARGIN of the view always run, so
      what you see behaves exactly as before.
- [x] Only the slots near the view load at once (zoom stays as quick as before); the rest are
      UNLOADED (an inert filler nothing crosses) until prefetch loads them in spare frame time.
- [x] Population caps scale with the window's area; fish up close: cap x areaK (max 3x), visitors
      while few are near the view. HUD counts what is in view.
- [x] Adaptive: when ticks run long on a machine, off-screen slots further than wakeR from the
      view only doze.
- [x] Verify: tick cost per biome and scale, pan-in churn, a spring left running while looking
      away, panning frame times, regression suites.
- [x] Found on the way: the open-sky pass walked every sky column every tick (25% of a tick with a
      window full of sky); it now remembers where each column's walk stopped and only walks again
      when that cell changes or the window loads or moves. Clouds now take the air's temperature.
- [x] Tried and dropped: fast-forwarding freshly loaded off-screen chunks (extra passes a tick).
      No measurable change in edgecatch at 3 or 6 cells a frame; the band metric is noisy.

### Review
- Window 840x600 at a 1280x800 screen (was 400x320): about one view past it each way.
- Off-screen chunks asleep 64-75% of the time (calm meadow: 7-12% of off-screen chunks running).
  Ticks: 0.8-2.7 ms in most worlds and scales, 4.5 ms in busy Sky Isles at 1x (was 0.35-1.3).
  Without sleeping the same window cost 3.8-5.3 ms a tick. Zoom stays at 20-80 ms; the rest of the
  window loads over the next frames (50-300 ms of work in all).
- A spring in a glass cup, left running while you look one screen away for 600 ticks: the old page
  1 -> 17 cells of water (it ran only while still in the small window), the new one 1 -> 80.
- Window shifts cost the same (~1 ms); a save takes 9-12 ms (was 5-7); after a wander through all
  scales a save holds 2.8x the chunks (1.8 MB vs 0.67 MB), since more ground gets simulated.
- Panning frame work under the same load: median 8-10 ms vs 5-6 ms for the old page (p95 ~13.5
  for both, set by the chunk loader's budget); at most 2 of 300 frames over 16 ms.
- bigwin.mjs 5/5; suites all pass (persist11 8/8, interact 21/21, zoomui 14/14, newfeat 14/14,
  fishtest 4/4, lifetest 7/7, skytest 8/8, cloudtest, cloudisle, physics, savetest, persist,
  beetest, genmig). Test fixes: tests that never run frames now load the window as frames would;
  fishtest read the view before zooming out, which only worked because the small window happened
  to cover the spot.
- Not fixed: freshly generated ground in some biomes keeps settling for 300-600 ticks (Frostbound
  snow, Sky Isles soil and litter); at a brisk pan it gets about 85 ticks before it is seen, so a
  little of that settling is still visible at the leading edge. Not checked on a phone in the hand.

## Bug hunt and optimization pass (2026-12-06, evening)

Jason: "Look for bugs to fix and things that you can optimize and complete them all. Don't worry
about real phones, safari or firefox right now."

Method: six independent reviewers, one per section of the file, each told to verify before
reporting; a fuzz harness (`tmp/moteworld/fuzz.mjs`: random pans, zooms, ticks, paints, bombs,
travel, save+reload with invariants after every action); and the page's engine run under Node
with DOM stubs (`tmp/moteworld/nh.mjs`), which gave fast before/after tests for each fix.

### Saves and the window
- [x] The light map moves with the window (my regression in 200b753: panning withered plants).
- [x] A chunk leaving the window re-encodes (saves could carry stale cells).
- [x] Block majorities are saved (an erased block stopped folding up after a reload).
- [x] Storage full: the oldest other world goes, then this world's far places; the hand-built
      stays. A world keeps at most 3000 changed chunks / ~1.5M characters.
- [x] Chunks are kept only for changes that matter (not passing vapour/cloud/flame; in a chunk
      never looked at, not where its animals happen to be). Compact format (long runs, signature
      as two run-length planes). Autosave spread over frames, not in mid-stroke.
- [x] openSky never walks past ground still to load; one damaged record costs one chunk; a save
      that fails to load is not re-saved as half a world; fish return through a fold; flying
      motes and queued blasts survive a window shift; hidden cloud in a waiting slot is banked.
### Generator (GEN_V 6)
- [x] Snow lies as a surface no steeper than it can hold; island rims and steps are rock; the oil
      reservoir is rimmed where caves meet it; cave lakes and lava are level each side of a border
      with a rock curtain between; moss only on walls; drips are the same drip at every scale.
- [x] Structures before grass and snow (hives 61% -> 100% with bees, island springs 32% -> 100%,
      tanks 0% -> 100% whole, geysers 64% -> 100%); kept clear of ponds and the sea.
- [x] Microscopic scales: the 25x cell is worked out with its own column (chunks no longer depend
      on who asked first); soil pores under the surface show earth, not sky, and are not sunlit.
- [x] Light reaches the same real distance at every scale; nothing green is generated in an
      island's shadow.
- [x] Speedups proven output-identical: column cache, Worley pruning, last-cell memo, relief memo.
### Simulation
- [x] Roe/fry born at the water's temperature; fish use their own cell after swimming; burning
      fuel is solid to falling, flowing and flying things; flying gas leaves by the top; a landing
      mote is never lost; quenched flame does not make water; detritus on a pond bed does not turn
      to soil; fish generators up close stop when full; bacteria do not wrap round the window;
      algae grow by day only; towns build up where crowded; water banks boiling and freezing heat
      separately; fish keep colour and years across zooms; a grain on a plant does not hold it up;
      convection ignores the standing lapse rate (wide scales); DOZE 17 (no aliasing with per-cell
      timers); the census counts each cell once.
### Interface
- [x] The pointer follows the camera; strokes do not cross a zoom, a new world or a suspend;
      keys work after the slider; Back returns to the last world and pasted links load; untouched
      worlds are not kept (so they cannot push a built one out); the view is laid out again on
      resize; a two-finger pan does not fire the tool; dialogs make the page behind inert.
### Speed
- [x] Heat: a chunk whose passes provably change nothing is skipped, in view too (proven
      bit-identical against a copy without the rule); calm-sky shortcut per chunk, not per window
      row; loaded air starts at the day's temperature.
- [x] Census out of the cell loop; buried grains and pooled liquids exit early; roaming animals
      do not keep off-screen chunks awake; cloudless bands skipped when drifting clouds.
### Left as they are
- [ ] The Glass Dunes vent shaft opens two cells into the sand bed, so sand runs down it onto the
      lava when first seen (settles in about 100 ticks). It reads as the biome's glass-maker; ask.
- [ ] Cave mushrooms differ between 1x and 5x: every level grows its own plants (plantsOwn).
- [ ] Kept chunks stay in memory whole (now at most 3000 a world) rather than as their encoding.

### Review
- Found by review (6 reviewers, ~65 findings, each checked against the code before fixing), by
  fuzzing (~25 seeds of 200-250 actions; the stale-encoding save bug showed up as "reload changed
  the view") and by the Node engine tests written for each fix.
- Before/after, old code against new, by test: nh-sim 8 of 9 checks fail on 200b753 and pass now
  (roe temperature, burning plank, gas motes, mote landing, bacteria wrap, grain on leaves, wide
  scale convection, water's heat bank); nh-gen: hives with bees 159/260 -> 247/247, island
  springs 40/126 -> 126/126, tanks whole 0/94 -> 80/80, geysers 83/129 -> 129/129, micro chunks
  order-dependent (157 of 1764 cells) -> 0; nh-pores: soil pores drawn as sky 0.25-0.5 units down
  17k-37k cells -> 0; nh-panwither: 130 litter cells from 150 pan cycles -> 0; nh-crater: lava
  out of a brim-full 25x crater 0 -> 207 cells; uitest 9/9 (new).
- Settling of fresh ground, cells changed in the first 100 ticks: Frostbound 515 -> 25 (5x: 703
  -> 16), Sky Isles 297 -> 1, Tar Flats 1145 -> 45 (the rest is the tank's pump).
- Ticks in Chrome (840x600 window), ms: meadow 2.16 -> 1.37, cavern 1.95 -> 1.33, volcano 2.02 ->
  1.24, isles 4.54 -> 2.10, glacier 2.74 -> 1.60 at 1x; 0.84-2.19 -> 0.21-1.15 at 125x; 1.89-2.72
  -> 1.03-1.42 at 1/125x. Panning frame work p95 10.3-10.4 -> 7.9-8.1 ms.
- Saves: the all-scales wander 1.83 MB / 2829 chunks -> 0.78 MB / 1688 (463 chars a chunk, was
  648). Old saves load (nh-save, genmig).
- Suites: all pass (bigwin, uitest, persist11, savetest, fishtest, lifetest, beetest, persist,
  newfeat, skytest, interact, zoomui, touchzoom, physics, cloudtest, cloudisle, smoke, genmig);
  live input fuzz 3 seeds clean. Test changes: tests that never run frames load the window
  first; interact's bomb now counts motes with time held still (a burning beam overhead is solid
  now and stopped them); nh-save allows a few regenerated cells when an old save meets GEN_V 6.
- One tickprof run showed zooms of 2-3.6 s in two worlds; 116 zooms per version afterwards never
  exceeded 50 ms (first zoom of a session ~185 ms, audio start-up, as before). Not reproduced.
- Not checked, by request: phones in the hand, Safari, Firefox.

## Sea life at its true size across the scales (2026-12-06, night)

Jason: "looking at different zoom levels on open sea and it's a mess of differences that don't
scale right. what i meant about larger fish at smaller levels is they should become huge fish,
this is like the same size fish that isn't visible at different scales".

What the shots show (tmp/moteworld/sea): every scale makes its own one-cell fish by hash (a swarm
of 85 at 1/5x, ~20 at 1x, 2-4 at 5x, none at 25x), then a 12/48/150-cell body at 125x in, with
"visitors" made up at the view's edge. Nothing seen at one scale is there at the next. Plankton
specks at 125x/625x/3125x are three unrelated populations too. Sand, kelp and the floor do scale.

### Done
- [x] One fish population, home scale 1x: a grown fish is a cell there with its tail over the
      next (FISH_L 0, FISH_LEN 2).
- [x] 5x and in: the same fish as bodies 10/50/250/1250/6250 cells long (`MF`), taken out of the
      1x cells under the window (`mfSync`) and put back where they swam (`mfLeave`); where in its
      cell each was is kept (`mfSpot`) so it stays under the cursor through a zoom. No visitors,
      no one-cell fish closer than 1x; a FISH cell found there (painted, a generator's, an old
      save's) becomes a body. Past the window's edge a body goes by the 1x cells (`homeAt`).
- [x] The 1x fish in a ring round the window keep swimming a cell at a time (`mfRing`), so real
      fish drift into a close view and can come back.
- [x] 1/5x: a fleck (it glints) exactly where each 1x fish is: `fleckAt` asks the 1x generator;
      pushUp sets and clears flecks by presence; feeding and spawning limits by sea area (`seaK`).
- [x] Under 1x a fish's cell reads as water (`under`), so it is never pasted and redraws nothing.
- [x] Skin detail: iris, gill cover, lateral line; from 625x skin cells, pigment cells and growth
      rings on the scales. A tiny figure for young fish at 5x.
- [x] Plankton up close: clumps with a real size (`floc`), the same ones at 125x, 625x, 3125x;
      single algae and bacteria only at 3125x. Roe folds up a scale as one cell per block.
- [x] Specks no longer leave a pale streak in the water under them (`waterShade`).
- [x] GEN_V 7; old saves' one-cell fish at 5x/25x become bodies; fish saved swimming at 125x
      (as 25x cells) come back as 1x fish (`mfl` in the save).
- [x] The flooded valley: from 1/25x out the weather moves no water into or out of the land
      (rain is marked `RAINF` and soaks in where it lands, the sun's vapour leaves the sea its
      cell, no new snow); at 1/5x a fifth as much falls and rises.
- [x] Cave water stops five cells short of the hot rock and the lava sea (it boiled off at first
      sight, five times faster at 1/5x).
- [x] Found by the live fuzz, there before: Space after clicking a tool pressed the button again
      instead of pausing (`kbFocus`).

### Review
- Engine tests (Node, tmp/moteworld): nh-fishscale 11 checks (one fish followed in to 3125x is in
  the same 1x cell at 10/50/250/1250/6250 cells; straight back out all 95 fish are in the cells
  they were in; 400 ticks at 5x and 25x lose and make none; flecks match the 1x fish 68 of 68 as
  generated, and after 300 ticks at each scale; apart from fish every generated cell is what it
  was, 32,000 cells), nh-fishtrip (shoals of 5 to 113 painted at 1x all there at 5x and 25x and
  all back), nh-ring (arrivals 51 at 5x and 11 at 25x in 12,000 ticks, none lost; a fish three
  cells outside a 125x window swims in), nh-plankton (30 of 30 algae clumps and 9 of 9 detritus
  flecks at 125x are at 625x and 3125x; before: 3 of 6 and 0 of 1 by chance), nh-oldsea (saves
  from 1de1197 at 5x and 125x), nh-flood, nh-fishlife.
- Flood, the same pond after 900 ticks at each of 1/5x, 1/25x, 1/125x: 533 -> 2,631 cells before,
  533 -> 532 now; a second world 198 -> 461 before, 198 -> 260 now (rain at 1/5x is real).
- Cave water touching lava or hot rock as generated, one cavern box at 1x: 465 + 1,784 cells
  before, 0 now; its lake at 1/5x lost 398 cells in 300 ticks before, 9 now (and none to steam).
- Browser: fishtest 4/4 (rewritten for the new model), fishact 5/5 (hover, bomb, paint, eraser,
  generator against bodies, real mouse), uitest 9/9, bigwin, persist, persist11, savetest,
  newfeat, skytest, interact, zoomui, touchzoom, physics, lifetest, beetest, cloudtest,
  cloudisle, smoke, genmig (its decoder taught the format-2 runs); fuzz 6 seeds clean, live fuzz
  2 seeds clean after the Space fix.
- Cost in Chrome, sea, old against new: ticks 3.21 -> 2.98 ms at 1x, 3.46 -> 2.27 at 5x, 5.11 ->
  5.98 at 125x, 7.17 -> 7.49 at 3125x (all slots awake, noise about 10%); zoom in 33-35 ms both.
- Left: a 1x cell of sand or detritus still comes down as a 5x5 square per scale; eggs are one
  cell at every scale (a clutch, not sized); the sim's time is per cell, so a body crosses its
  own length in about the same number of ticks at every scale. Not checked: phones, Safari,
  Firefox.

## Richer, finer picture (2026-12-06, late night)

Jason: "increase the detail and graphics quality. i originally said 8-bit but let's shoot for a
bit less grainy and more rich. be sure to optimize performance if fps starts to dip".

Read as: finer cells (more of them on screen), smoother and deeper colour and light, still a
world of motes. Not a new art style.

### Done
- [x] Finer grid: a cell is a whole number of device pixels, at least 2 CSS px, at most 140k in
      view (`CAPS`). 393x278 at 1440x900 on a 2x display (was 295x208); 415x253 at 1920x1080 1x.
      The simulation window grew with it (`WIN_MAX` 960k) to keep about a view each way.
- [x] GPU picture at the display's own resolution (WebGL2 on its own canvas `#gl`). The cell
      painter fills four per-cell buffers (unlit colour, kind and sky light, glow, gases) and the
      GPU does the rest. The canvas-2D path stays as the fallback (`?gl=0`, no WebGL2, a lost
      context, the Node harness).
- [x] Smooth sky (the nine dithered bands are gone, in the fallback too), soft sun with a halo,
      moon with craters, round stars.
- [x] Light: sky light comes from above and falls off into the ground (tops lit, undersides and
      caves in shade); lava, fire, hot rock and glowcaps light what is near them; bloom.
- [x] Shapes: corners rounded where stuff meets open air or water (a lone mote is a bead, a
      45-degree pile is a slope), by kind: solid over liquid over open.
- [x] Soft gases: cloud, steam, smoke and flame as one soft layer.
- [x] Water: depth evened over five columns (no stripes under a rippled surface), a bright
      surface line, a slow shimmer, and near the top it mirrors what stands over it (sky, sun).
- [x] Less grain: each material's four shades are 55% of the spread they were (plants 60%,
      backdrops 60%); the ground is drawn in slow beds, warmer and cooler by turns.
- [x] Governors: `glTune` drops the GPU picture to 3/4 then 1/2 the pixels if a draw takes over
      8 ms; `capIdx` makes the grid a notch coarser if ticks stay over 11 ms with the off-screen
      world asleep.
- [x] Found on the way: the pointer was mapped through the 2D canvas, which is hidden now; the
      first mouse move divided by its zero width and hung the page. Mapped from `#screen`, the
      canvas kept in layout, and a zero-size guard.
- [x] Fast-forward holds the frame rate: the tick loop stops while the next tick still fits.
- [x] Title, description, arcade card and README no longer say "8-bit".

### Review
- Cost in Chrome on this machine (M5 Pro, 1440x900 at 2x, meadow, every scale in and back
  out), old against new: frame work median 3.3-4.4 ms -> 3.2-5.7 ms, 95th percentile 5.1-6.6 ->
  5.1-8.1, 60 FPS on both at every scale. Drawing a frame: about 0.9 ms of cell painting, the
  GPU part too small to time (2358x1668, and 3320x2264 at 1920x1200).
- At 4x speed, 125x on soil: 55 FPS and 168 ticks a second before; with the finer grid 49 FPS
  and 138; now 60 FPS and 172 (the tick loop stops while the next tick still fits in the
  frame, where it used to stop after 14 ms had already gone). At 4x, 1x scale: 60 FPS and 240
  ticks a second on both.
- Engine tests (Node): nh-sim 10, nh-save 8, nh-gen 8, nh-pores, nh-crater 3, nh-fishtrip,
  nh-settle, nh-fishscale 12, nh-ring 4, nh-plankton 3, nh-oldsea 3, nh-flood, nh-fishlife: all
  pass. Three needed their geometry updated for the larger view (nh-save compares the ground
  both views show; nh-pores goes 0.3 deep instead of 0.25; nh-plankton finds the water).
- Browser: smoke, uitest 10, bigwin 6, persist 5, persist11 8, savetest 9, newfeat 14, skytest 9,
  interact 21, zoomui 14, touchzoom 4, physics, lifetest 7, beetest, cloudtest 5, cloudisle 5,
  fishtest 4, fishact 5 (paints in found open water now), spacekey: all pass. Fuzz 6 seeds and
  live fuzz 2 seeds clean; genmig passes.
- Modes checked by eye and by state (`modes.mjs`): fallback canvas, heat view, CRT lines, brush
  cursor, a zoom caught part-way, a lost context (falls back, 60 FPS). Firefox (headless, real
  page): the GPU picture comes up, no GL errors.
- Pictures: `tmp/moteworld/gfx/before-after.jpg`, `scenes.jpg`, and the `fin-*` set.
- Left: the brush cursor is still drawn a cell at a time; steam and smoke puffs are soft
  squares; the light map is the simulation's own (binary, redone every 20 ticks), so a fresh
  hole takes a third of a second to let light in. Not checked: phones, Safari, a slow GPU (the
  governors are exercised only by hand through `__mote.quality`).

## The line of fire under all land (2026-12-07)

Jason, with four screenshots: "what is this red material because it's not lava", and "at zoomed
in you see this line of lava under the surface and it's pretty much universal but zoomed out
and it's gone when it shouldn't be. though really it looks like a bug and shouldn't be there at
all".

What it was: the old one-screen worlds' floor. From local depth 922 down to 1100 (320 cells
under the sea line) all rock was held at 900 to 1,180 degrees and the caves in it were full of
lava: a layer under every biome, following the land's relief. It was generated at 1x and 1/5x
and closer, and left out on purpose from 1/25x out. The "red material" was that rock (the HUD
said ROCK 900), which the GPU picture drew brighter than lava.

### Done
- [x] The layer is gone at every scale: no hot rock and no lava sea under the land. Magma is
      where something makes it: a volcano's chamber and throat, the hot pocket under a glacier
      or the dunes, the mantle 120,000 cells down.
- [x] Caves thin out from depth 900 and are gone by 1,060 (they were cut off flat at 1,060,
      which the glow hid). In Hollow Deep the caves below the water table (760) are drowned all
      the way down; the rock floor that kept the water off the lava is gone with the lava.
- [x] Hot solids are drawn as what they are with a glow in them: redder and darker than lava,
      the light they give off climbing steeply with heat (900 degrees a brick red, 1,200 a deep
      orange), and they shine less by their own light. Rock by a magma chamber no longer
      outshines the magma.
- [x] Saved worlds: generator mark 8. A stored chunk that reaches into where the layer lay and
      was never changed by hand comes back as generated; one that was changed by hand is kept
      as saved (its lava cools to basalt).
- [x] Tests: `band.mjs` (the same spot under the land at each scale, counted and shot),
      `nh-deep.mjs` (the generator swept over 1,200 regions at four scales), `oldsave.mjs` (a
      world saved by the last build, loaded by this one). `nh-fishscale`'s generator comparison
      now leaves out the deep.
- [x] Three checks that failed now and then were races in the tests, not faults in the page:
      `interact`'s step-one-tick (the world was running when the key went in; one run in three
      on the last build too; it pauses first now), and two in `fishact` (one click can paint
      two fish, which the eraser then rightly takes together; and the bomb check counted all
      bodies while another could swim into the window). They look for the body itself now.

### Review
- Jason's world (`oil-a0547e`), the same column at each scale, hot cells in view before and
  after: 1x 41,853 -> 0; 1/5x 13,625 -> 0; 1/25x and 1/125x 0 -> 0. Above depth 840 the
  generator's output is cell for cell what it was (29,654 cells compared, none differ).
- Old save: 17 to 20 stored chunks in the layer; loaded by the new build, 1/5x shows no lava
  and no hot rock, the hole dug by hand is still there, and the only old chunk left down there
  is the one dug into.
- Engine suites all pass (14, `nh-deep` among them); browser suites all pass (interact 21 four
  times running, fishact 5 six times running, oldsave 5 four times running); engine fuzz 6
  seeds and live fuzz 3 seeds clean; genmig from the last build passes. The fallback canvas
  draws the same ground (`QUERY=gl=0`).
- `nh-deep.mjs`, the generator asked directly: 48,476 columns over 1,200 regions of four
  worlds at 1x, 1/5x, 1/25x and 1/125x (4.5 million cells). Above the seam, lava and hot rock
  only at a volcano, a glacier pocket or a dunes pocket, at every scale; cave water only under
  Hollow Deep; caves 17% of the ground above depth 900, 8% to 980, 0.3% to 1,060, none below.
- Found by reading my own diff, then shown by that sweep: with the lava gone, a cave-water
  level "as deep as the caves go" for the other biomes came up into the caves on sloping land
  (it is a real height). 9 cells in the sweep. It is 1e9 now.
- Left: caves are still not drawn from 1/25x out (they are a cell or two there), so Hollow
  Deep looks solid from afar: the same kind of gap, not asked for, not done. The glacier and
  dunes pockets are under a cell at 1/25x and not drawn there (right: smaller than a cell).

## Caves at 1/25x and out (2026-12-08)

Jason, to the gap flagged at the end of the last round (caves not drawn from 1/25x out, so
Hollow Deep looks solid from afar): "yes draw the caves at 1/25x and out too".

A cave at 1x is some 20 to 250 cells across, in a layer from about 15 cells under the land to
where the caves give out (900 to 1,060 local): 300 to 600 cells thick. So at 1/25x a cave is a
cell or more; at 1/125x it is smaller than a cell and the whole layer is 3 or 4 cells thick;
at 1/625x and 1/3125x the layer lies inside the one cell that draws the land's surface.

### Done
- [x] One rule at every scale from 1/5x out: a cell is cave where its middle is in one (the
      rule 1/5x already drew them by). Same caves, same places, the same share of the ground.
- [x] 1/25x: real openings, dry or flooded as they are closer in (Hollow Deep's below its water
      table, with the curtain of rock on a deep border). None within two cells of the surface
      here or in the columns next door (the one cell of loose ground at the top needs rock
      under it, and the sea a bed), and none touching the volcano's magma or the oil.
- [x] 1/125x: a new material, CAVES (solid, like FOREST and TOWN a wide-scale stand-in: "rock
      riddled with caves, each smaller than a cell from here"), drawn as the opening it stands
      for, dark or the blue of cave water. Solid because the layer starts in the cell right
      under the surface's: an open cell there and the ground over it falls in. Rock in every
      other way (bombs, acid, lava, melting, heat, light).
- [x] 1/625x and 1/3125x: nothing, and that is right: there is no cell to draw them in.
- [x] Saved worlds: generator mark 9. A stored wide chunk from before takes its caves wherever
      its rock is as generated (`carveCaves`: not under loose ground or beside a liquid the save
      has there), once (a 16th field in the record marks it); what the simulation or a hand
      changed stays. The chunks under it take the new caves as given (their signatures are
      moved on), so nothing comes down as squares of open air.
- [x] What opening the ground at 1/25x exposed, each found by test and fixed:
      - Moss that folds up from 1/5x as a 1/25x cell crept through the new caves, 625 ground
        cells of moss a step, and would drink a cave lake dry. Moss is inert from 1/25x out.
      - After a stay at 1/5x, moss growing on cave walls tipped blocks' majorities and 12 cave
        cells at 1/25x closed up with rock. Underground, a block stays a cave while most of it
        is open space (air, water, and what grows on it), flooded if water is most of that;
        a block mostly of moss sends up what else is there, never a cell of moss.
      - Water finding its level in the 1/25x caves came back down to 1/5x as solid 5x5 squares
        and took the rock in them (24 rock cells in one trip; 0 on the last build). A change
        that is not hard (nothing solid came or went, no hand) now leaves solid cells alone
        when it comes down from 1/25x to 1/5x, as it always has within a tier.
- [x] Tests: `nh-widecave.mjs` (the generator), `nh-widesave.mjs` (a world saved by the last
      build, opened by this one), both in `runall.sh`; `dbg-wc3.mjs` and `dbg-wc4.mjs` (what a
      stay at 1/5x and a trip out and back change).

### Review
- `nh-widecave`, four worlds: the share of ground that is cave, in the depth every scale can
  show, is 10% / 11% / 11% at 1/5x / 1/25x / 1/125x under ordinary land and 41% / 43% / 39%
  under Hollow Deep. 53,280 cave cells at 1/25x over 3,200 chunks (region middles and
  borders): every one is cave at 1/5x at the same spot; none touches sky, sea, loose ground,
  magma or oil, corners included; 9,873 are flooded, all at rest, all under Hollow Deep. 4,790
  cells of CAVES at 1/125x, all under ground. None at 1/625x or 1/3125x.
- The simulation at rest: 900 ticks at 1/25x and at 1/125x under Hollow Deep change no
  underground cell.
- `nh-widesave`: the last build's stored 1/25x and 1/125x chunks (12 to 17 and 6 or 7 of them)
  come back with every cave the generator has there; walls painted by hand at both scales
  stay; the 1/5x ground under them is what it was, cell for cell (86,500 compared, a box dug by
  hand with it); no cell of CAVES comes down a level; saved and opened again nothing changes,
  and a cave filled in since is not opened twice. 40 runs of 40 after the moss fix (3 of 45
  before it: two rock cells turned to moss).
- A stay of 1,500 ticks at 1/5x under Hollow Deep, then out: 1/25x underground cells that no
  longer match the generator, 21 before the fold fixes, 6 or 7 after (the last build: 6). What
  is left is water that moss really drank at 1/5x, and the two kinds the last build has too.
- A trip 1/5x -> 1/25x (600 ticks) -> 1/5x: rock cells changed at 1/5x, 24 before the paste
  fix, 0 after in five runs (water in pasted blocks still moves, as it did at 1/25x).
- A trip 1/125x -> 1/25x -> 1/5x (600 ticks) and back: 1/125x unchanged (70,081 cells); 1/25x
  two cells, of the kinds the last build changes too.
- All 16 engine suites and all 19 browser suites pass; engine fuzz 9 seeds and live-input fuzz
  3 seeds clean; `oldsave` (the round before's migration) 5 of 5, `genmig` from the last build
  6 of 6. The fallback canvas draws the same caves (`QUERY=gl=0`). Generating a 1/25x chunk
  costs 0.34 ms, 0.04 more than before.
- Left: the glacier and dunes magma pockets (28 x 12 and 24 x 8 cells) are still not drawn at
  1/25x; the dunes' sand, up to 100 cells deep at 1x, is one cell thick at 1/25x. Both the
  same kind of gap; neither asked for. Moss still drinks lakes at 1x and 1/5x (as before).
- Known from the last round, not fixed here: a chunk changed by hand in the old lava depth is
  kept, but if the unchanged chunk above it was regenerated, a hole dug there shows at its own
  scale and not from the next one out until something in it changes again.

## The stamped island that fell apart (2026-12-08)

Jason, with two screenshots (world `cavern-97e52e`, open sea): "stamped island zoomed out and
zoomed in.. it just went to shit when i zoomed in, turned to dirt fell and got completely
destroyed". The first shot (1/5x) is a heap of dirt on the island's rock base; the second
(1x) is bare dirt in peaks.

The ISLAND stamp (wide scales) was two rows of woods on a row of soil on three of rock. What
went wrong, from the shots and then reproduced:

- **The stamp left its soil out wherever there was water.** A stamp's loose parts (soil, seed,
  powder) only went into air. Dropped on the sea with its rock top a cell under the surface,
  the island lost half its soil; a cell lower, all of it. The rest sank into the gap.
- **Woods standing on nothing die.** At the wide scales a FOREST cell that nothing solid holds
  withers to litter, and the whole connected wood goes with it. The litter fell on the soil and
  rotted: a heap of dirt, at 1/25x already, within a few seconds. Zooming in showed the heap.
  It was a race (the wood sometimes spread onto the sunken soil first and held): in real Chrome
  the live build lost it in 1 run of 3 at that placement, and every time one cell lower.
- **Trees from a stamped wood never reached 1x.** Across the tier boundary a FOREST cell comes
  down to 1/5x as a tree, but within the ground tier plants stay on their own level unless a
  hand made them, and those trees were not marked so. So even an island that held was bare
  soil at 1x (and at 5x, 25x), in every run.

### Done
- [x] A stamp's loose parts go where nothing solid is: into air or gas as before, and now into
      liquid. All of the island is placed wherever it is dropped.
- [x] Trees that a wide FOREST cell turns into at 1/5x are marked hand-made, so they come down
      to 1x; and a plant that comes down as hand-made stays marked, so it goes on down to 5x and
      25x (125x and in was already whole). This also holds for a wood painted with the brush at
      the wide scales, and for one that spread there. Growth at each level is still that
      level's own.
- [x] The stamp reshaped so it survives being looked at: a hill of soil inside a rocky shore
      (nothing loose at the rim to slide into the sea), the woods one cell deep over the hill
      at any stamp size (a new letter, `f`: woods in the top row of its square, soil under).
      Two or more cells of woods on top of each other come down as trees standing on trees.
- [x] `tmp/moteworld/nh-stampisle.mjs` (in the Node list): the island at four heights in the
      sea, through 1/25x, 1/5x, 1x, 5x, 25x, 125x and back; and a wood painted by hand.
      `isleshot.mjs`: the same flow in real Chrome with a real click, with shots.

### Review
- **Before** (live build a3c99c1, the old stamp, `nh-stampisle` as first written): 14 of 25
  checks fail. Rock top one under the surface: soil 22 of 44 placed, FOREST 56 to 0 in 600
  ticks, litter 392 at 1/5x, bare soil at 1x. At any height: no trees at 1x, 5x, 25x, 125x.
- **After**: 25 of 25. At every height all 18 woods and 74 soil cells are placed (stamp size
  14); after 600 ticks at 1/25x the same 18 and 74, nothing slid, nothing rotted; 234 leaf
  cells at 1/5x on arrival and after 1,500 ticks; 5,850 at 1x (25 for each) and after 1,500
  ticks; trees at 5x, 25x and 125x; back out, 1/5x and 1/25x hold what they held.
- Real Chrome (`isleshot.mjs`, world `cavern-97e52e`, real click with the STAMP tool at size
  14): fixed build passes at both placements; picture in
  `tmp/moteworld/band/before-after-island.jpg`.
- Stamp sizes 1 and 3 hold as well (woods 9 and 27 cells, soil 14 and 184, unchanged after 600
  ticks at 1/25x; the trip in and out changes neither).
- A full night at 1x (4,000 ticks from dusk), then 3,000 at 1/5x and 3,000 at 1/25x, and back
  in: the trees stand (checked on the first fix, before the reshape).
- All 17 Node suites and all 19 browser suites pass; engine fuzz seeds 1, 2, 3, 11 and
  real-input fuzz seeds 3 and 7 are clean (300 actions each).
- `lifetest`'s "a forest spreads over open land" failed once: it needs more than 12 cells and
  the wood comes to 11..16 by chance. Three runs each: fixed build 13, 13, 16; live build 13,
  13, 11. Not this change. Threshold set to more than 6 (it starts from one cell).

### Left as is
- An island already wrecked in a saved world stays a heap: there is nothing left of it to
  restore. Stamp a new one.
- Woods more than one cell deep (painted with a wide brush, or spread onto a slope) still come
  down as trees standing on trees: each FOREST cell is one small tree. The stamp no longer
  makes them.
- Up close the trees are the 1/5x trees five times larger (blocks), like anything painted at
  1/5x and looked at from 1x. They are not the generator's own trees.

## Woods and towns: natural up close, laid on the land (2026-12-08)

Jason: "make the trees natural up close, not blocky. also the village and town stamp creates
this bizarro stacked monstrosity. both islands and villages and towns are difficult to place so
those should snap to the surface. when the size is larger for villages, the building height
should be larger.. like small village you're putting down wood huts, large one you're placing
skyscrapers. the horizontal width should scale up less than the vertical/tech in those cases.
also when zoomed out and you're placing forest or town they should act the same way in terms of
snapping to the surface and not placing massive weird stacks of crap."

What was wrong: a FOREST or TOWN cell at 1/25x came down to 1/5x as a fixed 5x5 picture (a
little tree, a little hut), and each closer scale took that picture five times larger. Two
cells on top of each other were two pictures on top of each other. The VILLAGE stamp was one
fixed shape three rows deep, scaled up with the size, put wherever the pointer was; the brush
filled a disc of cells in the air.

### Done
- [x] **One thing at every scale.** A wood's 1/25x cell is one big tree or two smaller ones on
      the 25 cells of land under it, the world's own tree shape (conifers in the cold); a town's
      column of n cells is one building on its lot: a wooden hut or house for 1, stone with a
      wooden roof for 2..3, a glass tower from 4, stepped in and with a mast from 6. Each is
      worked out once from its 1/25x cell (where its ground lies is kept in that cell) and drawn
      at 1/5x, 1x, 5x and 25x as fine as that scale is: bark from 5x, single leaves at 25x.
- [x] **Laid on the land.** At the wide scales the brush and the VILLAGE stamp lay along the
      surface under (or over) the pointer, a column at a time: one cell of wood, or a building
      as tall as the size allows. From the sky it drops; from inside the ground, or a cave
      pocket under it, it comes up to the open surface. Over the same place again adds nothing.
      LINE and BOX keep only the cells that lie on land or on a building.
- [x] **Size is height.** Town height by size: 1 cell to size 6, 2..3 to 12, 4..11 to 24. The
      VILLAGE stamp is 9 columns at size 1 and 17 at size 24, tallest in the middle.
- [x] **ISLAND sets down at the waterline** from any pointer height (Shift: where the pointer
      is). The ghost shows where each of these will land before the click.
- [x] **Taking them away.** Erased at 1/25x, the trees or buildings go from every closer scale
      and nothing else does (no square of air cut into the ground). The eraser leaves a mark in
      the 1/25x cell that no hand makes (edit 241..255), so a closer chunk that never saw the
      wood, or was thrown away and made again, still learns it. The world's own trees are whole
      things in this: one whose trunk stood in the erased column goes, crown and all; one
      beside it keeps the part of its crown that hung over, cell for cell.
- [x] A building levels its lot (five cells) and no more: a cliff or spur in its plot stays in
      front of it. (Found by the new fuzz: a tower drawn through a cliff left its shape cut
      into the rock when pulled down.)
- [x] At 1/5x a tower is glass with a line every third floor (a frame a cell thick round every
      pane read as a brick tower).
- [x] Tests: `nh-laywoods.mjs` (27 checks, sections A..K), `nh-layfuzz.mjs` (random laying,
      erasing and looking against an untouched copy of the world), both in the Node list;
      `layshot.mjs`: the flow in real Chrome with a real mouse, with shots in
      `tmp/moteworld/out/layshot/`.

### Review
- `nh-laywoods`: 27 of 27. Brushed from the sky, from 4 and 9 cells under the ground, and from
  inside a cave pocket: one wood cell per column on the surface, none stacked, none floating.
  Towns 1 / 4 / 10 cells tall at sizes 6 / 14 / 24. VILLAGE 9 / 13 / 17 columns wide and
  1 / 3 / 10 tall at sizes 1 / 12 / 24. At 1x: trunks 2 cells wide, 870 leaf cells over 33
  trunks, every one on the ground; the small town 15 low wooden houses (tallest 17 cells), the
  big town glass towers up to 249 cells. Nothing lost in 600 ticks (trees) and 300 (buildings).
  Back at 1/25x: 0 of 297 cells different. Saved and reopened: 0 cells different at 1/25x,
  1/5x and 1x.
- Erase: a tower cut by 3 cells at 1/25x is 75 cells shorter at 1x and whole. A wood erased
  after being looked at: no tree of it at 1/5x, 1x or 5x, and 0 ground cells different from a
  world never touched (of 17,793 at 1x). A natural tree beside it: 0 of 156 cells lost at 1x,
  0 of 4,042 at 5x (64 laid cells had overlapped it). One in the erased column: gone, 0 left.
- `nh-layfuzz`: 12 seeds, 45 actions each: nothing hangs or stacks, looks closer and back
  change nothing at 1/25x, and with everything erased no building, no extra tree, and no more
  ground gone than a levelled lot.
- Real Chrome, real mouse (`layshot.mjs`, world `meadow-0abc12`): all checks pass, no page
  errors. VILLAGE clicked 22 rows over the land at sizes 1 / 12 / 24; FOREST and TOWN strokes
  dragged through the sky and five rows under the ground; ISLAND clicked high in the sky and
  deep in the water: both feet 5 rows under the waterline.
- All 19 Node suites and all 19 browser suites pass on the final code. Engine fuzz seeds 1, 2,
  3, 5, 11 and real-input fuzz seeds 3, 7 are clean (300 actions each).
- Cost: zooming in over laid woods and towns takes 60..75 ms for the step against 30..50 on
  untouched land (Node, one core); the ghost is 0.01 ms a move.

### Left as is
- Woods and towns already in a saved world keep the shape they had; anything stacked there
  comes down as the buildings and trees those cells now mean (a tall town column is a tower).
- The DAM stamp is still put where the pointer is.
- The brush and the VILLAGE stamp cannot build in a cave from the wide scales unless no open
  surface is in sight; LINE and BOX can (a cell on a cave floor is on land).
- A town clears the trees in its plot, and a pulled-down building leaves its lot level (up to
  five cells of ground over its base stay gone).
- A natural tree on a sky island is not treated as a whole thing by the eraser (its crown can
  be cut at the column edge).
- 1/5x chunks under laid woods and towns are now saved with the world (13 chunks in the save
  test), since they are what tells the closer scales that one is gone.

## Fluids that find their level; ice that falls and floats; the dam on the bed (2026-12-09)

Jason: "snap the dam stamp to the surface too". And, with a screenshot of a lake standing on a
slope at 5x in Frostbound, a stream running in at one end, squares of ice hanging in the air
and one hanging in the water: "the rate at which water levels is very slow. introduce better
fluid dynamics for all fluid types and take into account viscosity and permeability. i'd like
to see better handling of fluid interactions with other fluids and materials. also when you
drop solid objects on fluids, make sure they plunge or float appropriately according to the
type. ensure ice and snow properly melt".

What was wrong: a cell of liquid knew only its neighbours. A lake evened out a cell at a time
along its top layer (a tilted lake 240 cells wide: 16 seconds; fed at one end: 23 cells out of
level and getting worse; two pools joined under a wall: never), and five times as many cells
at 5x made it 25 times worse there. Each liquid had its own magic numbers and nothing seeped
through anything but plants. Ice was scenery: a piece with nothing under it hung in the air
for good. Buried ash, litter and snow stayed buried under water.

### Done
- [x] **A liquid finds its level as a whole body.** Once a tick, where something has moved
      lately, every body of liquid is found whole (runs along each row, joined to the row
      above), with the highest cells on its surface that are going nowhere and the lowest open
      places it reaches, beside it or over a lower part of its surface, round any corner and up
      the far arm of a U. Cells go from the first to the second, three deep a column a tick at
      most. Falling water gives nothing, so a stream still falls as a stream.
- [x] **Viscosity.** One table: water 1, acid 0.9, oil 0.4, lava 0.3 when fresh down to 0.03 as
      it cools. It sets how fast a body levels, how fast two liquids sort, how fast it seeps.
- [x] **Permeability.** One table of what lets a liquid through and how readily: cinder and sand
      like a sieve, snow, ash and litter nearly as well, soil slowly, mud hardly; rock, walls,
      wood, glass, ice and basalt hold. Downwards to the first opening under the bed, sideways
      through a bank. Scaled with the zoom, so a bed lets the same share through at 5x.
- [x] **Liquids with each other.** A heavier one sinks under a lighter from either side, by
      both their runninesses; under oil, water levels too, changing places with it.
- [x] **At rest.** A drop on flat rock stays; a puddle and a lake's top layer stop. A lone cell
      riding on its own kind slides until it joins the rest. (Lakes used to simmer for ever.)
- [x] **Dropped in.** Sand, soil, mud, cinder plunge on the speed they arrive with, throw up
      spray and go to the bed (slower through oil; they lie on lava, which is the heavier).
      Ash, litter and snow float, and come up through water that is poured over them.
- [x] **Ice that nothing holds falls.** A piece of ice is held by what is solid beside it, by
      whatever is under it, by water it floats on. With none of that (a block put in the air, a
      drop that froze, a shelf cut off, a floe whose water drained) the whole piece is let go:
      it falls as it is, plunges, comes back up and floats nine tenths under; on land it is
      ground again. A mass too big to take in at once (a glacier, with its caves) stays.
      Ice under water comes up in under a second (it took six).
- [x] **Melting.** Ice in open air takes the air's warmth and the sun's, as snow already did;
      up close both warm faster by the zoom, so a block melts back at the same pace at 5x.
- [x] **DAM stamp** stands on the bed under the pointer's column from any height (the lowest
      bed under its own columns, so nothing runs under it). Shift: where the pointer is. The
      ghost shows it.
- [x] Found on the way: spray falling back into deep water was lost for want of a free cell
      (7 cells of 144 from one dropped block); a tree cut from its roots hung in the air when a
      crumb of ice touched its trunk (ice over or beside a plant no longer holds it up, and a
      plant holds no ice).
- [x] A spring put down with the GEN tool goes on feeding its pool once the pool has covered
      it (what it makes comes up at the surface over it).
- [x] The element descriptions and the help text say what now happens.
- [x] Tests: `nh-fluids.mjs` (64 checks, in the Node list), `fluidshot.mjs` (real Chrome, real
      mouse: the reported world's Frostbound at 5x, a hollow, water poured with the brush held
      still, things dropped in; ice and snow melting; the DAM stamp from the sky), with shots
      in `tmp/moteworld/out/fluidshot/` and the old build beside the new.

### Review
Old build beside new, same scripts (ticks; 60 a second):

| | before | after |
|---|---|---|
| tilted lake, 240 cells wide, level within a cell (1x / 5x) | 940 / 930 | 20 / 30 |
| the same real lake: 48 wide at 1x / 240 wide at 5x | 37 / 950 | 10 / 20 |
| the same of oil / of fresh lava | 1,180 / never | 60 / 100 |
| lake fed at one end: most it is out of level | 23 cells and rising | 2 |
| two pools joined under a wall | never | 20 |
| real mouse at 5x, Frostbound: out of level while pouring / 4 s after | 15..25 / 20 | 1..2 / 1 |
| oil under water sorted / oil beside water level | 140 / never | 50 / 50 |
| water through 4 cells of sand in 600 ticks (cinder, soil, mud, rock) | 0 | 36% (66%, 0, 0, 0); at 5x 46% |
| block of ice 6x6 put in the air | hangs for good | on the ground in 40; on water, floats 9/10 under |
| ice let go under 14 cells of water: at the surface | 370 | 50 |
| block of ice 6x6 gone, air 20 / 5 degrees | 3,340 / not in 6,000 | 1,320 / 2,880 |
| snowdrift 6 deep gone, air 20 degrees | 820 | 480 |

- Nothing lost or made: 4,792 cells before and 4,789..4,792 after in every levelling test
  (the odd cell is spray in flight). A lake that has levelled does not change one cell in the
  next 300 ticks.
- Untouched worlds do not start rearranging themselves: seven biomes at four scales for 1,200
  ticks, cells changed within a few per cent of the old build's count, the levelling pass
  moved 0..338 cells at 1x. Rain over a meadow leaves as many lone drops as before (416
  against 354 of 14,000, gone by the next noon in both).
- Cost: the levelling pass is 0.1..0.35 ms of a 2.4..3.3 ms tick (it skips dry ground and
  deep water).
- Volcano: left to itself it puts as much over its rim at 1x as before (328 cells of set rock
  outside the crater after 12,000 ticks, against 361), and nothing at 5x in that time in
  either build. A forced, unbroken eruption at 5x sends more than twice as much out and
  further down the flanks (7,004 cells against 3,086 in 6,000 ticks): the crater lake stands
  level at its brim instead of heaped over the vent.
- A spring set with the GEN tool at the bottom of a cup: 25 cells deep after 900 ticks and
  still rising, at 1x and seen at 5x. (Found by the old suite: with water at rest a covered
  spring stopped, where it used to run at a third of its rate through the gaps restless water
  left. The world's own pumps and springs, which have a rate of their own, do stop once
  covered: the Tar Flats tank fills and no more.)
- All suites: see the commit. `cloudtest`'s "clouds keep to their rows" fails about one run
  in three in the old build and the new alike (3 cells off a row against a limit of 2).

### Left as is, for Jason to say
- Rock, basalt, wood, glass and wall still stay where they are put, in air or in water: they
  are what things are built from (the BUCKET and FUNNEL stamps hang in the air on purpose).
  Only ice falls when nothing holds it. Making hand-placed rock fall too is possible.
- A long thin sheet of ice still spans a hollow if both its ends are held (a lake's old lid).

## Lava that stood as a wall; what is built comes down; a sky that is a planet's (2026-12-09)

Jason, four asks in one round, the last three while I was working:
1. "the sun and moon animation is somewhat nonsensical, also i plan on being able to zoom out
   into deep space so let's fix the physics to make that possible including panning up and down"
2. "if the bottom of a building is removed and there is no supporting connector, the building
   should crumble, this goes for any wood structure also"
3. (with a screenshot: Frostbound at 1/5x, a body of lava with a ragged vertical side 60 cells
   tall) "i dunno if this is the right way lava flows like i think it's not following wave
   dynamics"

My reading of 1: the sun and moon were pictures moved along an arc of the screen. Make them
bodies of a planet that turns, with the picture worked out from where they are, right when the
view pans up or down or goes out to planet scale. The deep-space scales themselves are his plan
for later and were not asked for now.

### Done
- [x] **Lava** (e0a5d2c). The wall was lava cooled to 950..1050 degrees. Its cell rule ran one
  tick in ten near setting whatever stood on it, and that gate covered falling too. Now a cell
  with nothing under it falls, one with lava standing on it is pushed out by that weight, and
  levelling goes by the drop as well as the runniness (every liquid).
- [x] **What is built** (2865b5d). `builtSupport`: brick, timber, glass and a far-off town hold
  each other corner to corner, and are held by ground under a part of them or by rock, ice, a
  trunk or a machine that a part touches; the window's edges and ground still to load count.
  What is left comes down: glass to sand, brick and timber as rubble (aux LOOSE, a powder that
  piles; timber floats), some to dust and splinters. A pane is set in the building round it.
  Not while a brush stroke of something built is still being drawn.
- [x] Stamps of the ground tier stand on the ground under the pointer (Shift: free). The funnel
  has legs.
- [x] The generator's buildings at 1/5x are whole (a house is every cell its 1x picture has
  anything in; a stack or pillar one cell wide; a tank's walls a cell thick). They were the 1x
  picture sampled every fifth cell: bits of roof in the air, which the new rule would have
  brought down, and then pasted the loss into the 1x houses. GEN_V 10; an older save's 1/5x
  chunks are redrawn where still as made (`rebuilt`), and the chunks under them told so.
- [x] A village house brought down at 1x is gone at 1/5x (`pushUp`: a house cell with nothing
  standing under it), and a village with no house left is no town at 1/25x.
- [x] **The sky**. The world is the rim of a planet 6,250,000 cells round (its middle 994,718
  under the sea, where the world's floor already was). It turns once a day under a far sun:
  `hourAt(X)`, later to the east. A moon goes round in 8 days: `moonAge`, phases, rising a
  seventh of a day later each time. Sizes and distances are constants (sun 400 radii off, moon
  4), ready for a view that holds them.
- [x] The picture (`skyBodies`): the sky over the middle of the view as an arch whose feet are
  on the land's line at each side of the view, or on its bottom edge when the land is below
  it. The horizon dips with height (the planet's size), so from high up the arch holds more of
  the sky. Stars are the sky's too: they stay put through a pan or a zoom and turn with the day.
- [x] From 1/125x out the view holds more than one hour: day and night by column in the GPU
  picture (`dayAt` in the shader), stars and town windows by the column's own night.
- [x] The clock shows the day and hour at the middle of the view.

### Review
Old build beside new (ticks; 60 a second):

| | before | after |
|---|---|---|
| lava near setting (730 degrees), a face 60 tall on flat ground: height after 1 s / 5 s / 15 s | 55 / 53 / 49 | 50 / 31 / 16 |
| the same of fresh lava: after 1 s / 5 s | 50 / 25 | 37 / 14 |
| the same block on a slope, near setting: after 5 s / 40 s | 57 / 49 | 25 / gone down the slope |
| a drop of lava near setting, in the air | falls one tick in ten | falls |
| a flow two cells thick near setting, in 2 s | runs 2 cells | runs 4 |
| a house with its floor rubbed out | stands for good | down within half a second, a heap |
| a tower hanging from a bridge to the next / the bridge cut | - | hangs / comes down |
| generated worlds, 5 worlds at 6 scales: built cells that would come down | - | 0 of 556,095 |
| sun, panned up into the sky at 1x | appears in open sky | comes up from under the view |
| where the sun's middle is when the light says it is on the horizon | two thirds of the way down the screen, wherever the land is | on the land line at the edge of the view (within half its radius) |
| planet scale, dawn in the middle of the view | one light for all of it | day at the east edge (1.0), night at the west (0.36) |

- The sun's path over a day has no jump (most between two of 1,440 looks: 0.94 cells), one
  rising and one setting, both below the land line at the edge of the view.
- The light the world lives by at home is bit for bit what it was (the hour at column 0); the
  sim takes one hour for the whole window, in steps of 1/256 of the way round.
- Cost: the support pass is 0.06..0.5 ms a call three times a second (it reads only the slots
  that hold anything built); at 25x over a whole village (103,594 cells of it) 4.8 ms, so past
  20,000 cells it runs once a second.
- Old saves: a world saved by the old build with a village seen at 1/5x and 1x opens with whole
  houses at 1/5x, nothing waiting to come down at either scale, and the 1x houses cell for
  cell as saved (`nh-builtsave`).
- Tests of mine that built brick or glass in mid-air (tanks, rings, a box) were re-anchored
  or made of rock. They failed for the right reason.

### Not done, and what the deep-space round needs
- **The land does not yet close into a ring.** The hour wraps every 6,250,000 cells but the
  generator goes on making new land. A planet seen from space has to be the same land when
  you come round: the generator's noise made periodic, chunk columns wrapped. It changes
  generation far from the start, so it wants its own round and a decision about old worlds.
- The picture at 1/3125x is still the rim unrolled (a flat strip); a round planet, and scales
  beyond it, are the plan.
- The sim's sunlight is one hour for the whole window (the picture's is per column).
- The canvas fallback (`?gl=0`) lights the whole view by its middle.
- Rock and basalt still stay where they are put. Brick, timber and glass no longer do.

## The land is a ring, the planet is drawn round; nothing rests on a cave (2026-12-09)

Jason: "make the land wrap into a ring and draw the planet round", and: with open cave under
a building, cut the building off from everything with no ground left, "the cave stays visible
instead of turning back to sky and the building rests on just the cave".

### Nothing rests on a cave at 1/125x (`223dc22`)
- [x] At 1/125x a cave is one solid `CAVES` cell drawn as cave backdrop (its openings are too
  small to be cells there). It looked open and held a building up. Now a `CAVES` cell with
  something built over it, or with a place over it that a hand has rubbed out, and no roof of
  its own, opens (`cavesOpen`, every 20 ticks over slots that hold caves): air, or water if it
  was a wet cave, and the hole runs on down through the cells under it.
- [x] `CAVES` is no longer a footing (`FOOT`), and is not land for laying woods and towns.
- [x] A bomb wakes the cells it empties, so what stood over the hole is looked at again.
- [x] Caves that lose their cover by themselves (snow sliding off) stay as they are: first try
  opened those too, and two meadow caves a world opened untouched.

### The land is a ring (`afc9272`)
- [x] The planet is 5,500,000 cells round at 1x (it was 6,250,000 for the hour only): 5,000
  regions, 44 chunk columns at 1/3125x, a whole number at every scale. Radius 875,352. (This
  commit put the world's floor at 875,000 down, just short of the planet's middle; the round
  picture moved it to the top of the core, below.)
- [x] The generator's noise is periodic: every lattice is unchanged except the one cell at the
  far side from column 0, which is stretched or shrunk to close (0.5 to 1.5 of a wavelength).
  Land near home is bit for bit what it was. Regions, biomes, climate, trees, dunes, features
  are looked up by their place on the ring.
- [x] Chunks are stored by their column on the ring (`ringCX`); the window runs unbroken across
  the far side and is counted from the start again when it has gone a turn (`ringFrame`);
  neighbours across the join read each other (`lvAt`, `winX`); saves keep only columns on the
  ring and rows over the floor. `GEN_V` 11.

### The planet is drawn round (GPU picture)
- [x] From 1/125x out (where the land's line sags a cell and a half by the sides of the view)
  the picture rolls the land up round the planet's middle (`bend`, `picRect`, `withPicture`):
  the screen is painted from a rectangle of the window wider than the view, by the same paint
  code, and the shader does the rolling. At 1/3125x it is the limb of a planet.
- [x] The pointer is unrolled (`viewOf`), so every tool works where it points; the tool's ring
  and ghosts are drawn into an overlay that is rolled up with the land.
- [x] Zoom keeps the place under the pointer through a change of how tightly the land is rolled
  (`zoomBy` takes the pointer's place on the screen; closed form for the new camera).
- [x] The sun, moon and stars keep their places on the screen; the horizon they rise over is
  the round limb.
- [x] What the picture shows beyond the view's own columns is loaded but not made to run
  (`slotPic`): it runs when something in it stirs, like anything off-screen.
- [x] Far down, the hour overhead does not change the light (from 1/20 to 1/4 of the way to
  the planet's middle): a hot mantle is lit the same at midnight.
- [x] **The world's floor is the top of the planet's core**: 375,000 cells down (it was
  875,000, the middle), so the core is the inner 57% of the radius, a little more than the
  Earth's. With cells all the way to the middle the columns pinched to a point: at 1/3125x the
  mantle's pockets drew as rays, the day and night columns met in a hard line, and at 1/625x
  and 1/125x a view near the middle needed a quarter of the planet's columns and got a wedge
  with black either side. At the floor now a cell of the screen spans 1.75 columns at most and
  the view reads under twice its own width of land, which the window is sized to hold
  (`picReach`). Nothing of the core is ever on the screen at these scales (the lowest point
  shown is the floor, at the bottom middle); from deep space it will have to be drawn.
- [x] Words: the page, its card and the README no longer call the world endless.

### Review

| | before | after |
|---|---|---|
| a town at 1/125x over caves, the ground between rubbed out | stands on the cave, cave backdrop stays | comes down; the caves under it open to sky; rubble rests 2 cells lower |
| caves in untouched worlds (8 worlds, 600 ticks) | - | 0 open by themselves |
| pan one way at 1/3125x for 1,760 cells | new land for ever | the same land, with a rock mark left there |
| land near home against the build before the ring (8 worlds, 6 scales) | - | 0 cells different |
| land out to 1,250,000 cells against the old build (3 worlds, every scale) | - | identical |
| step in the land's height across the join | - | 0.03..0.15 cells |
| picture at 1/3125x | the rim unrolled: a flat strip | the limb of a planet |
| rock put down by the brush at five points of the round picture | - | shows 0.07..0.28 cells from the pointer |
| Ctrl+wheel at the far left and far right, 1/3125x in to 1/25x and back | - | the place under the pointer stays within 1.6 cells of the closer scale |
| view on the floor at 1/625x (first try, floor at the planet's middle) | a wedge of land, black either side | the whole view; every window size tried keeps the screen inside loaded land |
| frame work, median ms, flat build / round: 1/125x at the land | 3.1 | 3.3 |
| ... 1/125x, 1/625x, 1/3125x with the view on the floor | 3.5 / 5.0 / 4.4 | 5.0 / 6.4 / 4.7 (worst frame 8.8) |

- Suites on the final build: engine 25 of 25 (`runall.sh node`, now with `nh-floorsave`), browser
  21 of 21 (with `roundshot`, `roundzoom`), `roundfit` at five window sizes, real-mouse
  `builtshot`, `layshot`, `fluidshot`, fuzz seeds 1 2 3 4 5 9 11 and live-input fuzz 3 7 clean.
  (The fuzzer flagged "loaded slot has no chunk" on two seeds: its lookup hook `chunkAt` did
  not count columns round the ring. Fixed in the hook; the game was right.)
- Old saves: one saved by the ring build with the view deep in what is now the core opens
  with the view on the floor, nothing kept from under it, marks over the floor in place.

### Not done
- No scale wider than 1/3125x: the planet is 560 cells across there and the view about 400,
  so the whole disc is never on the screen. Deep space wants wider scales, and those will
  have to draw the core (at these scales it is never on the screen).
- The canvas fallback (`?gl=0`) stays flat. A view wider than the planet (aspect past about
  3:1 at 1/3125x) stays flat; a narrow view (phone upright) is flat at 1/125x, where the sag
  is under a cell and a half.
- A drag pans the unrolled land by the pointer's travel: exact at the middle of the screen,
  a little off toward the sides of the round picture.
- Zooming straight back the way the view came returns to that view whatever the pointer is
  over (older behaviour, by `zoomMemo`).
- The sim's sunlight is still one hour for the whole window.
- Not tried on phones, Safari or Firefox.

## Clouds touch nothing; a wider scale that holds the whole planet; the core (2026-12-09, evening)

Jason: "add wider scales so the whole planet fits and draw the core", and, with a screenshot
of ice dropped over a cloud at 1/25x in Frostbound: "dropping ice through a cloud causes the
ice to get stopped by the cloud and then it slowly passes through it. clouds shouldn't be
interacting with anything".

### Clouds are not in the grid
- [x] A cloud was a cell of gas. Everything that fell met it as a fluid to sink through: speed
  lost, a cell a tick at best, the cloud churned upward past it. Now a cloud is water held
  behind the grid (`veil`, which used to hold only the part of a cloud that was behind
  something): to everything that moves the cell is what its type says, and nothing is
  stopped, slowed or pushed by a cloud. `cloudsRain` (once a tick: rain from the underside,
  wisps dry away) and `driftClouds` (the wind, a cell along the row) replace the cell rule.
- [x] A chunk still keeps its open cloud as `CLOUD` cells, as the generator makes them and
  as other scales read them: taken out of the grid in `loadSlot`, written back in `saveSlot`
  and `syncSlot`. No save format change.
- [x] The brush paints through cloud; the eraser rubs cloud out; the census, the hover text and
  both pictures read the layer.
- [x] Three ways ice could hang in the air, found filming the report: a second disc poured
  where the first had just been waited four seconds to be let go (the cell's stamp from the
  first, `iceT`); a falling piece that met a snowflake "landed" on it; and ice in the air over
  a falling flake was held by it. New ice is looked at afresh; `lies(j)` asks whether loose
  stuff under ice is itself lying on anything; a piece that has landed is asked again at once
  if what it landed on goes.

| | before | after |
|---|---|---|
| ice, sand, water dropped through a cloud 51 rows deep, against the same block in clear air | lands 45..48 ticks later (107 against 60 at 1x) | row for row the same, lands the same tick |
| the cloud afterwards | holed and smeared upward | every cell and every drop as it was |
| ice poured with the brush held, 1/25x | discs after the first hang 4 s | gone from the brush within 10 ticks of lifting it |
| real mouse, Frostbound 1/25x, ice over a cloud, 4 s on | 75 of 80 cells still in the cloud | all on the ground, cloud untouched |

- Tests: `nh-clouds.mjs` (34 checks, in `runall.sh`), `cloudtest`/`cloudisle` rewritten for
  the layer, `cloudice.mjs` (real mouse, old build beside new, `out/cloudice/sheet.jpg`).
  Engine 26 of 26, browser 21 of 21 (`newfeat`'s vine check failed once in the run and passed
  3 of 3 on rerun in both builds: its wooden beam in mid-air came down by chance of timing;
  the beam is rock now).

### A wider scale: ORBIT 1/15625x, the whole planet in the view, with its core
- [x] **One more level** (`LV_MAX` 6). A ring needs a whole number of chunks round it at every
  scale and a whole number of regions, so the planet's girth had to change: 6,875,000 cells
  (11 chunks at 1/15625x, 55 at 1/3125x, 6,250 regions; it was 5,500,000, which is 8.8 chunks
  out there). Radius 1,094,190. The world's rows are multiples of that scale's chunk too: top
  -1,250,000, floor 625,000, so the core is the inner 43% (it was 57%). Land near home is cell
  for cell what it was at every scale but 1/3125x (see the skin, below). `GEN_V` 12.
- [x] **The window is the whole ring there** (`ringAll`, `ringFull`): 440 by 120 cells, all of
  the world. Nothing is past its sides: the view's first column is counted round (`ringView`,
  `winCol`, `viewCol`), what leaves by one side comes in at the other (`stash`), a body of
  liquid over the join is levelled as one (`levelLiquids`), a brush over the join is whole
  (`forDisk`), and panning sideways never moves the window. The camera may put the planet
  anywhere on the screen, its middle no further than half its radius past the top or bottom
  edge (`clampCam`); the zoom buttons arrive with it in the middle.
- [x] **The picture**: the shader takes the columns round (`uRing`, textures repeat sideways)
  and the whole window is the picture's rectangle. Under the world's floor it draws the core
  (`coreAt`: cells of the screen, white-hot to orange, turning over slowly) and its glow on the
  mantle's last rows. The canvas fallback shows the core as the rows under the floor. The
  pointer over it reads THE CORE and puts nothing down. The sun and moon are not drawn out
  there (they are 400 and 4 planet radii away: off the screen); the day side is lit.
- [x] **The land's skin at the two coarsest scales.** A cell at 1/3125x is 3,125 cells deep and
  its middle is in the deep rock even where the surface runs through it, so most land there
  was drawn as bare rock. The cell the surface runs through is now the land's cover (soil,
  sand, snow, ice, a sandy bed under shallow sea). At 1/15625x the sea is a tenth of a cell
  deep and no middle is ever in it: the cell the bed runs through is sea wherever 1/3125x
  draws sea, and the cloud deck is the cell over the skin. Columns there are worked out as
  1/3125x works out its own, so it is the same planet: same seas, same woods, same towns.
- [x] **Heat at the two coarsest scales** (`COARSE`). By their middles the skin and the cell
  under it are warm rock, and a cell's depth of crust at 1/15625x is 115 degrees: snow melted
  off every mountain and the sea boiled dry in 3,000 ticks. Now the air a cell at, under or
  just over the surface answers to is the surface's (`airY`), rock is warmed by a depth two
  cells shallower than its middle (`crustYl`; at 1/15625x also a fifth as deep near the top),
  and no heat passes from one cell of land or sea to the next (`geoK`, `SKINT`): lava, fire and
  steam still warm what they touch.
- [x] **The skin keeps still there** (`skinStill`): the day's sun melts no snow or ice, water
  soaks no soil into mud, woods and towns do not spread. What such a cell does by itself is
  pasted five cells square into the scale before, and on down.
- [x] Found on the way: stars past the top of the world were drawn out into streaks (the
  picture's screen offset was taken before a clamp); the clock's day was one out on the far
  side of the ring; loose ground at the new scale leaned on a neighbour a fifth of a cell away.

| | before | after |
|---|---|---|
| widest scale | 1/3125x: the planet 560 cells across in a view of about 400 | 1/15625x: 140 cells across, whole, in the middle of the screen (it fits a phone-width view of 187 too) |
| the core | never on the screen | a ball 60 cells across at 1/15625x; the pointer reads THE CORE; takes no paint |
| the seas at 1/15625x against 1/3125x, column for column (3 worlds, 440 columns each) | - | sea in the same columns, none extra, none missing; woods where that scale has woods |
| land at 1/3125x | mostly bare rock | its cover: 81 to 110 skin cells differ from before in the sampled chunks, every one a rock cell with nothing solid over it |
| a day left running at 1/15625x (7 worlds) | - | 0 cells change by themselves |
| a day left running at 1/3125x, then back to 1/625x (3 worlds) | 50, 78, 245 cells of the view changed (melt water and mud pasted into rock) | 0 |
| out from 1/125x, 1/625x or 1/3125x to 1/15625x, a day there, back in (4 worlds) | - | the view cell for cell what it was |
| water poured into a tray built over the ring's join | - | runs over the join, level both sides (15 and 13 cells), none lost |
| rock at 1/15625x, six cells: at 1/3125x / back | - | 150 cells in rows -60 to -51 / six again |
| frame work, median ms: 1/125x, 1/625x, 1/3125x with the view on the floor | 5.1 / 6.3 / 4.9 | 6.6 / 7.3 / 5.8 (the floor is deeper: the picture reads 2.3 times the view's width) |
| frame work at 1/15625x | - | 2.1 |

- Suites on the final build: engine 27 of 27 (`nh-orbit` 23 checks, `nh-clouds` 34), browser 22
  of 22 with `orbitshot` (also at 2200x800 and 390x780), `roundfit` at five window sizes,
  `builtshot`, `layshot`, `fluidshot`, fuzz seeds 1 2 3 4 5 9 11 13 and live-input fuzz 3 7.
- The fuzzer found one real fault (seed 9): arriving at 1/15625x, the view's column was counted
  round against the window's old frame, so it could lie outside the window (a zoom in and
  straight back out then compared the wrong columns). `ringView` runs after the frame is set.
  Its other findings there were its own: it compared a camera column that is now a ring apart
  from itself, and read the view without going round.
- `zoomui` had the widest scale written in as 1/3125x; `nh-landring` compared 1/3125x cell for
  cell with the build before the ring (now: but for the skin).

### Not done
- **No scale past 1/15625x.** The next one out (1/78125x) cannot be a ring of chunks without
  a planet five times the size (its girth would have to be a multiple of 3,125,000 and of
  1,100). Further out the planet has to become a body, with its moon, 4 radii off, in the view.
- The sun and moon are not drawn at 1/15625x (off the screen by their distances); nothing
  shows where the sun is but the lit side.
- Old saves: chunks kept at 1/3125x by the build before keep their rock skin beside new land's
  cover, and land more than 2,750,000 cells from home (the old far side) was made for a
  smaller ring.
- At the two coarsest scales woods and towns no longer spread by themselves, snow does not
  melt with the day, and heat does not pass through the ground (fire, lava and a hand still act).
- Heat and light do not cross the window's join at 1/15625x. The canvas fallback is flat there
  too (the ring as a strip, the core as the rows under it).
- Not tried on phones, Safari or Firefox (the phone-width run above is desktop Chrome at
  390x780).

## The sun and moon where they are (2026-12-13)

Jason: "Made a bunch of updates so please catch up on those, but what i want now is the sun
and moon to be positioned where they should be according to scale. if they aren't visible
that's fine for now".

His update first (3427538, his own work between rounds): the camera is continuous (`lens`:
a magnification within each grid and sub-cell pans), the zoom buttons go a quarter of a scale
a press, there is a PICK tool, the palette follows the scale, weather is saved apart from the
land, the mantle is solid rock, and `tests/moteworld.test.mjs` is a committed Jest suite.

What was wrong: the sun and moon had real sizes and distances since the sky round, but the
picture still laid them on an arch across the view "as seen from its middle", at every scale,
a disc nine cells wide just over the land; at 1/15625x, where that could be seen to be wrong,
they were hidden instead.

- [x] Read his update: the lens, the picture's rectangle under it, the new hooks and tests.
- [x] Baseline: my engine suites on a snapshot of his build before touching it.
- [x] `skyBodies`: each body where it is. The sun `SUN_DIST` (400 planet radii) out from the
  planet's middle over the column where it is noon, the moon `MOON_DIST` (4 radii) out over
  the column it stands over, each its real radius, put through the same picture as the land:
  rolled round the planet's middle where the planet is drawn round, straight up over its
  column where the land is flat, then the lens. The arch, the land-line average and the
  `ringFull` special case are gone.
- [x] How much shows: all of it once the disc reaches the screen, fading in from 4 radii off
  (the moon) or 8 (the sun), so nothing pops.
- [x] The moon's light. The picture looks at the planet from the side, so half the moon is
  lit: the half that faces the sun. Its night side is dark against the stars. The night's
  moonlight on the land still goes by the phase the ground sees.
- [x] The canvas picture (`?gl=0`): the same places through its flat picture; `disc` draws
  only what is in the view (a body's radius up close is millions of cells) and goes round the
  window's join.
- [x] The shader's disc edges are half a pixel of the screen whatever the lens.
- [x] Hook: `__mote.set('moonAge', v)`; `sky()` gives `sea` and `lens`.
- [x] Tests: `nh-sky.mjs` rewritten, `moonshot.mjs` (real Chrome), one check added to
  `tests/moteworld.test.mjs`.

### Review

What it looks like now: no sun or moon disc at any scale from 3125x out to 1/3125x (the sky's
colours, the stars and the light on the land still go by the hour). At ORBIT the moon is a
body 280 cells from the planet's middle and 39 across, half lit, going once round the screen
in a day and a seventh; it is in the view when the planet is panned towards the bottom or the
top of the screen. With the planet in the middle it is never in a 1440x900 window, and only
its edge crosses the corners of a larger one (2% of a turn at 1728x1117, 7% at 2560x1440:
`dbg-moonsweep.mjs`). The sun is 28,000 cells off at that scale and in no view yet.

| | before | now |
|---|---|---|
| sun disc in the ground sky, afternoon (view cells, real Chrome) | 259 | 0 |
| moon in the ground sky at midnight | 81 | 0 |
| moon at ORBIT, the planet low, overhead at dusk | hidden | at (196.5, 33.0), radius 19.64: 4.00 planet radii from the middle |
| its lit half (cells bright / cells of the sunward half) | - | 606 / 606 |
| the place in the world it is drawn at, 23 views over 12 scales (worst, view cells) | - | moon 0.000, sun 0.00 |
| the same in the engine, 576 looks over 12 scales | - | moon 0.000006, sun 0.000007 |
| in view closer than ORBIT (528 engine looks, 17 Chrome views) | always | never |
| moon's speed at ORBIT, running (cells a tick; wanted 0.2139) | - | 0.2137 |
| frame work at ORBIT running, median ms | - | 1.2 |

- `moonshot.mjs` in real Chrome: 8 of 8 at 1440x900, 2200x900, 390x780 and 820x1180; 7 of 7
  with `?gl=0`. `nh-sky.mjs`: 23 of 23. `tests/moteworld.test.mjs`: 14 of 14.
- My other engine suites give the same pass and fail, check for check, on his build and on
  this one (27 suites). Five of them already failed on his build before this change: nh-save
  2, nh-laywoods 6, nh-built 3, nh-builtsave 3, nh-landring 4. So did uitest 2, roundzoom 4
  and orbitshot 8 of the browser suites (same on both builds). They were written for the
  stepped zoom and have not been brought up to date; they are not evidence either way here.
- Test faults of mine on the way: sample points off the bottom of the screen; sand and
  flowers counted as sun; a `//` comment that swallowed the end of a call; an expected speed
  for the round picture applied to the flat one; a short wide view cannot hold the moon
  overhead at all, so the test now looks at it off to the west there.

### Not done
- Nothing was added to make them visible: no scale past 1/15625x, and the camera's limits at
  ORBIT are as they were (the planet's middle goes no further than half its radius past the
  top or bottom edge). On a short wide window the moon overhead is cut by the top edge.
- No eclipses. Everything is in one plane, so a strict reading would put the moon in the
  planet's shadow every month and its shadow on the land every month; neither is drawn, and
  the night's moonlight is brightest at full moon as before.
- The pointer over the moon reads as open space, and the HUD has no word for it.
- My older tmp suites listed above are out of date with the continuous camera.
- Not tried on real phones, Safari or Firefox.
