# STILL LIFE WITH FLY

Opus 5.6 / Max entry for the recurring rail-shooter prompt.
Deliverable: `rail-shooter/opus-5.6-max-rail-shooter.html` plus a tile in `rail-shooter/index.html`.
Green field: nothing in the repo, its history or memory was read until the game file existed.

## The idea in one breath

You are the fly in a Dutch still life of 1661, strafing across the banquet toward the window that shines in
every glass, because in a still life anything that stops moving becomes paint.

Painters really did put a life-size fly on their still lifes, as a joke and as a memento mori. Everything else
follows from taking the genre's name literally.

| Part of the game | What it is here |
|---|---|
| Why you move forward | Hover for more than a second or so and you dry: colour goes, cracks creep in, then it hurts |
| Shots | Dabs of lead white |
| Power-ups | Mussel shells of pigment: vermilion (three hairs), ultramarine (goes through), lead-tin yellow (seeks) |
| Multiplier | Wet paint, up to ×8 |
| Lives, armour | Pentimenti (a giant brush repaints you), and your lace collar |
| Smart bomb | The turpentine rag |
| Score | Hammer price in guilders; you are auctioned when you die |
| Pause | STILLEVEN |
| The two heads-up lines | ANNO 1661 and ÆTATIS SVÆ, as on old portraits |

## Rooms

Each is a real branch of the genre, with its own ground, light, music, enemies and boss.

1. **Ontbijtje**, Haarlem. White linen, pewter, wasps, falling knives. Boss: a lemon with its peel hanging off.
2. **Pronkstilleven**, Amsterdam. A Turkish carpet, gold cups, grapes, stag beetles. Boss: a lobster.
3. **Sottobosco**, Diemen. Forest floor, toadstools, dragonflies, a caterpillar. Boss: a toad.
4. **Vanitas**, Leiden. Manuscripts, candles, hourglasses, dice. Boss: a skull you can fly through.

Then the window opens, the fly leaves its own picture, and the label is corrected by hand. After that: replicas, faster.

## How it is built

Raw WebGL2, no libraries, about 456 KB. Every object is a formula (a distance field) turned into a mesh in worker
threads while the title is already on the wall. The picture is painted in the last pass: brush direction,
relief, cracks, frame. All sound is made in a worker at start-up.

Sources and test tools are local only, in the ignored `tmp/still-life-with-fly/` (`node build.mjs`, `--dev` for the
version with hooks).

## Checked

- [x] Start-up: first frame after 0.2 s, longest pause 0.17 s; pressing start works from the first 0.05 s, also slowed four times
- [x] 14 s of flight at 1600×900 at double resolution: 847 frames, none over 25 ms
- [x] Chrome, Firefox 162 (120 fps) and Apple's WebKit (60 fps at 2880×1800), consoles silent
- [x] All four rooms flown start to finish by a test pilot, ending and replica included: no error, no broken frame
- [x] 11,600 steps of random input against a list of things that must always be true: none broken
- [x] 39 checks with real mouse and keyboard events: pause, mute, restart, dart, wipe, focus loss, mouse button combinations, resizing
- [x] Every source of damage is visible in the frame in which it hits (four bosses at three stages of health, four rooms)
- [x] The live page is the tested file, byte for byte; the tile opens it

**Not checked.** Nobody has listened to the music; levels were only measured. No human has played it, so how hard it
is comes from test pilots. No Windows machine.

## Two reviews by fresh eyes

One hunted bugs, one judged it as a player would. The second pass (`ecee5d7`) came out of them. Worth remembering:

- **Film every boss attack to its end.** Hiding the lemon's head once it had passed also hid the peel behind it,
  which could still hit. No test noticed, because the numbers were right. The first published version had this.
- With one mouse button held, pressing another arrives as `pointermove`, not `pointerdown`. Read `buttons` on every event.
- A paused game still has to redraw when the window changes size.
- The far version of a model must not depend on distance alone. A wall 300 units wide was swapped for its coarsest
  shape and let the sky in between the bricks.
- A crash must give way. If the thing you hit stays where it is, one mistake costs three lives.
- A beaten boss should stay in the picture as a thing, and be gone before it reaches the camera.

## Overlap

`fable-5.1-xhigh` (VANITAS, a candle flame on a Dutch still-life table at night) already used this corner of art history.
It came to light only after this file existed, because the prompt forbids looking first. Hero, rules, light and look are
different, but it is the same shelf of the museum.
