# GHOSTLIGHT: pure-SVG first-person walk (Sonnet 5.6, max)

Deliverable: `svg-forest/sonnet-5.6-max-svg-forest.html`, one tile in `svg-forest/index.html`,
one line in `README.md`, commit and push to `main`.
No other game in `svg-forest/` is opened until this one is finished.

## Lore (written first)

The world is a set. Every night, while you sleep, **the Company** strikes yesterday and sets
tomorrow: hangs a sky, rolls out the ground, stands the trees up paint side out, hooks the
stars onto their wires and winches the moon to where it has to be. By morning it looks as
though it has always been there. (This is why your keys are never where you left them.)

The Company has one law: nothing backstage may be seen. **The Hands**, its stage crew, freeze
whenever a sleeper looks straight at them, and get on with the work at the edge of your eye.

Tonight somebody left a door open. You are out here in your socks.

The only thing that never goes out is the **ghost light**, the bare bulb a theatre leaves
burning so nobody falls in the dark. Seven ghost lights stand somewhere in the scene change.
Each one you wake calls a cue from tomorrow's cue sheet and lets the horizon warm a little.
The seventh raises the sun.

### Cue sheet
1. Strike yesterday. All of it: the weather, the leaves, that argument you meant to finish.
2. Roll out the ground. Same boards as before, but move one thing. They never notice which.
3. Stand the trees, paint side to the sleepers. Nobody looks behind a tree.
4. Hang the stars and wind each one. The ones you forget, they'll call planets.
5. Lower the moon gently. She bruises.
6. Leave their keys somewhere close. Not where they left them.
7. Raise the sun. House to black. Wake them.

### Sets (biomes)
Star Yard (bare boards, tin stars, spare moons), Painted Orchard, Paper Sea, Village Before
Morning, Unfinished Mountains.

## Why this theme
- Billboard 2.5D becomes the fiction: every object is a painted plywood flat.
- Flats are placed facing the way you came, so you see paint ahead and, looking back or
  walking round, raw canvas, braces and chalk notes.
- Night to dawn gives exploration an arc without forcing one.

## Engine decisions
- One full-window `<svg>`, a nested-`<svg>` clip, no CSS animation or transition inside it,
  no group opacity over moving children (one compositor layer).
- Pooled `<use>` elements, reused from a small least-recently-used cache; LIS reorder;
  farthest-first sort between flats. Anything beside a flat (hands, hanging stars, props) is
  placed by which side of its plane it is on along the line of sight (`order`).
- A ghost light's beam is part of its picture, so scenery in front can hide it.
- Flats are true vertical planes. SVG has no perspective transform, so a flat seen square-on
  is one affine `<use>` and a slanted one is columns of two clipped triangles whose corners
  project exactly (`placeFlat`). The single affine alone drew near flats as huge wedges.
- One per-sprite overlay (`--fc`, `--fo`) carries fog, night tint and lamp warmth.
- Endless streamed cells with non-linear hashing; far cells are dropped and re-set facing you.
- Pause on blur/hidden (`?bg` opts out), frame pacing at ~60. Quality changes only on a
  sustained slowdown (70th percentile of 90 frames), keeps the change only if it helps, and
  tries full detail again after half a minute of smooth frames.

## Checklist
- [x] Art and gallery review of every symbol
- [x] Engine: world, projection, ground, sky, sprites, collisions
- [x] Controls: keys, drag look, two-finger joysticks, default-gesture prevention
- [x] HUD, intro, cue cards, dawn, audio with mute
- [x] Verify: desktop, phone portrait and landscape, tablet; real multitouch; frame rate;
      flicker frames and layer count; WebKit and Gecko
- [x] Independent review and fixes
- [x] Index tile, README line, gallery-order test
- [x] Commit, push to main, check the live page

## Review

An outside reviewer (same model, fresh session) found no blockers and nine defects. All nine
were confirmed and fixed:

1. A location title printed across the cue card on short screens: a card now replaces it.
2. Hands and hanging stars drew through flats: ordering by the side of the plane (0 wrong
   orderings in 1,500 views, 22 before).
3. "Walk in" cut to a new camera pose: the walk now starts where the opening shot is.
4. Reduced motion left the intro camera drifting.
5. A ducked hand popped back in view: it waits until unwatched.
6. Floor paint vanished underfoot on portrait phones: it fades instead.
7. The first location title never showed: it is now held until the opening has settled.
8. The cursor stayed "grabbing" after focus was lost mid-drag.
9. Ghost beams painted over hills and switched on abruptly.

Also fixed while there: hands walked through scenery (inside a flat in 172 of 3,105 samples,
now 0), and one walked into after sunrise now dissolves rather than filling the screen.

Checked on the final build: Chrome keys, mouse and two-finger touch; a bot playing two nights
to the ending; Firefox; Mobile Safari in the iOS Simulator; 60 fps on desktop and on a phone
view with the CPU slowed 4x; element counts flat over a long walk.

Live: pushed as `0741874`; the deployed page is byte-identical to the file, walks with no
errors in Chrome, and its tile is on the live gallery.

Not checked: a real phone. Known limit: Safari can show a one-device-pixel hairline along the
seams of a close, slanted flat.

Overlap found when the gallery index was opened: NEVERSTRIKE (Ergo 1.0) is also a theatre
stage with ghost lights, seven pages and a dawn goal. Neither was seen while building.
