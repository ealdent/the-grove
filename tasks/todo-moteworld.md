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
