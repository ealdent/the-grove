# UNCIRCULATED

Opus 5.6 / Max entry for the recurring pure-SVG forest prompt.
Deliverable: `svg-forest/opus-5.6-max-svg-forest.html` plus a tile in `svg-forest/index.html` (alphabetical
by model) and a README line. Green field: no other game in `svg-forest/` is opened until this one is done.
Collision check was a keyword count over `tasks/` and `README.md` only (`banknote`, `guilloche`, `engraved`:
zero hits as a theme).

## Backstory (written before any design)

**Tender** was a country for eleven years. It lay between two larger ones and was about a day's walk across.
It had a mill, a viaduct, nine hundred and four poplars, and a bank.

The Bank of Tender wanted a hundred-crown note that nobody could copy. It hired an engraver, **Ottilie
Krag**, and gave her one instruction: *no persons. A banknote must not show favour.*

She took all eleven years. She cut the whole country into one steel plate, furrow by furrow, standing in
each place while she cut it. Then the lathe-men ruled the sky, and the promise was lettered round it:
THE BANK OF TENDER PROMISES TO PAY THE BEARER ON DEMAND. The Bank found the result very fine, if somewhat
empty. She pointed them to their instruction.

The note was to be issued on a Monday. On the Sunday, Tender was joined to its neighbours and the crown
stopped being money. The printing was pulped. One note was kept, for the file: flat, crisp, perfect.
Dealers have a word for that. **Uncirculated.**

*A note in perfect condition has never done anything for anyone.*

What the Bank never knew: in the last winter Ottilie mixed one more ink, the kind that shows only under a
lamp, and she put everybody in.

**You are the Bearer.** It is the only person a banknote is ever addressed to. The promise was made to you,
and nobody has ever come to collect. So walk it in. Every step is a little wear. Go through the Counters
(the great noughts of the hundred, standing in the fields; a *counter* is the hole in a letter, and also the
place where you pay) and each time you do, the note is spent once: on eggs, on a bicycle, on oranges in
January. Each spending leaves a mark on the sky. The grade goes down.

Collectors' grades run: Uncirculated, About Uncirculated, Extremely Fine, Very Fine, Fine, Very Good,
**Good**. In the trade, *Good* means nearly worn out. It takes a great many hands.

### What follows from the lore

| In the world | Because |
|---|---|
| Everything is drawn in engraved line, shaded by the thickness of the line | It was cut with a burin |
| Pale rainbow colour under the ink, turning slowly as you turn | Banknote underprint is printed as a split fountain |
| The sky is ruled in parallel lines, the clouds are left out of them | That is how engravers rule a sky |
| Huge letters stand round the horizon and work as a compass | The promise is printed round the note |
| The rims of the Counters turn from green to violet to rose as you pass | Optically variable ink |
| A silver ribbon dives in and out of the ground and leads to every Counter | The windowed security thread |
| The words on the ribbon can be read as you walk over it | Microprinting |
| Eight red birds that fly round the sky | The serial number is printed last, in red, and some of it got away |
| The country is empty, but a swing is swinging and a bicycle goes by with nobody on it | "No persons" |
| Under the lamp the land goes violet-black and is full of glowing people | The third ink |
| Folds, a coffee ring, sums in pencil, pinholes, tape gather in the sky | The note's life, being lived at last |
| Footsteps crackle at first and grow soft | Old notes feel like cloth |

## Design pillars

1. **Engraving is the renderer, not a filter.** Tone comes from line width everywhere: terrain hatching is
   real 3D ribbons whose width follows the slope and the light; trees and clouds are generated at boot from
   height fields as swelling lines; buildings are true 3D solids with ruled faces.
2. **Rolling country, not a flat plane.** A flat ground is slivers from eye height. Fields must lie on slopes
   that face the player, so the patchwork shows.
3. **Two worlds in one drawing.** Day is ink on paper. The lamp is the same geometry with the light reversed,
   plus the people.
4. **The world wears.** The sky ends the game covered in the note's own history.

## Build plan

- [x] Workspace `tmp/uncirculated/` (gitignored): `src/*.js`, `build.mjs`, CDP harness `shot.mjs`
- [x] Engraving kit: height field to swelling lines, region hatching, letterforms; gallery to judge it
- [x] Terrain: three nested grids, distance bands, line LOD that never pops; measure cost early
- [x] Sky: ruled lines, clouds, seal, promise ring, far mountains
- [x] Props: poplar, oak, orchard, stooks, hedges; mill, houses, church, viaduct and train, wires
- [x] The Counter (giant 0), the thread with readable words
- [x] Vacant things in daylight: swing, kite, bicycle, washing and others, all moving with nobody there
- [x] The lamp: a wave of dark that runs to the horizon; people, fibres, glowing thread
- [x] Story: eleven spendings, marks, grades, Ottilie's notebook, ending
- [x] Input: keys, drag look, two true-multitouch joysticks; browser gestures off
- [x] Head-bob, collision, reduced motion, pause on blur and on hidden
- [x] Sound: paper footsteps, wind, bell, and a waltz that is only heard under the lamp
- [x] Intro and ending as the banknote itself, new and then worn
- [x] Quality governor, 120 Hz pacing, one compositor layer
- [x] Verify: desktop, tablet, phone portrait and landscape, touch, fps, layers, soak, WebKit, Gecko
- [x] Independent review, fix, index tile, README line, commit, push

## Engine rules carried over from earlier builds (not from their files, from the notes)

- No CSS animation or transition inside the scene; no group opacity over many children; nested `<svg>` clip.
- Pooled `<use>` elements are hidden, never removed; reorder with a longest-increasing-subsequence diff.
- Cull by radial distance; landmarks load earlier than fields.
- Governor compares against the best pace the device has shown and must prove that a downgrade helped.
- Stop drawing on `blur` and `visibilitychange`; `?bg` opts out.

## Review

**Built:** one 226 KB HTML file, no canvas, no WebGL, no images, no outside requests. Eleven spendings take
about seven minutes on foot; after the ending the walk goes on for as long as you like in any direction.

**Measured on the shipped file (headless Chrome with the real GPU, one real-time walk each):**

| Window | Result |
|---|---|
| 1280x720 @2, day and lamp | 60 fps, no frame over 16.8 ms, finest level |
| 3840x2160, day | 60 fps, no frame over 16.8 ms, finest level |
| 390x844 @3, lamp, CPU slowed 4x | 58 fps, climbs from level 2 to the finest in about 5 s |
| System WebKit, 1280x720 @2 and 390x844 @3 | 59 to 60 fps, finest level |
| Firefox, headless and without a GPU, 1366x683 | 39 to 48 fps, then the governor settles on an even 30 |

- Full walk north: eleven spendings, the ending, no page errors. South: five spendings, no page errors.
- 500 places up to z = 1,015,638 m: heap 9 to 15 MB, at most 3,604 elements, no NaN.
- 440 walks straight at houses, mills, churches and Counters: nobody stuck, thrown or inside anything.
- Real input events: 25 desktop checks and 13 touch checks, both sticks held at once among them.
- Seven window sizes with rotation: sticks and captions never overlap, nothing scrolls. One compositor layer.

**An independent review found 15 defects, all fixed.** The ones worth remembering:

- Faces wound the wrong way (arches, the Counter's walls, mills) looked plausible at a glance and were lit
  from the wrong side. Check the winding of every `face()` call from outside *and* from inside.
- A recycled element kept its old fill, so a Counter could come back see-through. The test now compares every
  recycled solid with a freshly made one.
- The governor judged a new level by the frames in which it was still settling, so it never kept a finer one.
  A model of eleven devices caught what a fast machine cannot show.
- A second finger never makes a `click`, so HUD buttons were dead while a thumb was on a stick.
- Putting the lamp out within a second of a spending lost the mark.

**Found on the live page, after the first push:** holding W and nothing else never reached a Counter. The first
one stands 8 degrees to the right of the start, and all my scripted walks steered along the path, so none of them
showed it. The view now settles onto the first Counter while the note opens, and lets go as soon as the player
turns. Holding W goes through its middle after 13 seconds, from any moment you press Walk in.

**Not verified:** a real iPhone or Android phone. Touch was tested with synthetic events in Chrome, and
rendering in the system's WebKit on a Mac.

## Demo video for X (2026-12-22)

A 30 s, 1080p60 film with sound, for posting on X. The film and everything that made it are in
`svg-forest/uncirculated-trailer/`; the README there says how it works and what is staged.

- [x] A director inside the game's closure, so that a frame depends only on its time
- [x] The story: the note, no persons, the lamp, the people, every spending leaves a mark, spend it
- [x] A waltz at 168 bpm, cut to 28 bars; every cut on a bar or a beat; music from the first frame, no black
- [x] Capture, motion blur on the fast shots, mix, master, encode
- [x] Checks: cuts, jumps, flashes, loudness, each sound against the score, an imitation of X's compression
- [x] Pipeline moved out of `tmp/` and built from the published game

**Measured on the finished file:** 1,800 frames, 30.000 s, 24 Mbit/s; all 22 cuts on their planned frames; at most
2 flashes a second (the limit is 3); -14.3 LUFS, true peak -1.1 dB. Rebuilt from the committed folder, the page and
the score are byte-identical, the mix differs by less than -170 dB, and two recaptured shots differ by 0.001 of 255.

**Worth remembering**

- Chrome drew one exposure in 5,475 as a scrambled 3x3 repeat. The jump check flagged it and I first took it for neon
  flicker. Look at every flagged frame.
- The level of detail depends on how the camera arrived, so give each page whole shots, not slices of one.

**Not verified:** nobody has listened to the mix (it was judged by measurement), and X's own encode has not been seen.

## Side by side with Opus 4.6, for X (2026-12-22)

A 22.5 s, 1080p60 film: two of Opus 4.6's games and UNCIRCULATED in equal windows, on the same key presses. It is in
`svg-forest/opus-4.6-vs-5.6-video/`; the README there says how it works and what is staged. No game file was changed.

- [x] One hand-stepped clock and real key events for all three published games
- [x] Four walks through UNCIRCULATED by keys alone, recorded and repeatable, the longest to the eleventh Counter
- [x] The split screen, the key, the words; the new window opens over the old one at bar 14
- [x] The first film's waltz cut to 21 bars; the game's own sounds on the frames where it made them
- [x] Checks: two captures and two composes agree on every frame; cuts, flashes, loudness, each sound against the score

**Measured on the finished file:** 1,350 frames, 22.500 s, 46.1 MB; cuts on bars 9, 12 and 13; at most 1 flash a second
(the limit is 3); -13.8 LUFS, peak -1.2 dB. All four walks re-record to the same keys.

**Worth remembering**

- After resizing a page, wait for its own resize event. A fixed 30 ms was too short for ten of the 38 growing frames.
- Two movements that nearly cancel look like a wobble. One curve now drives the last turn, tilt and shift of centre.
- Showing the note drops the game's pointer capture, so a drag that is under way stops.

**Not verified:** nobody has listened to the mix, and X's own encode has not been seen.
