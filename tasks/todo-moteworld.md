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
