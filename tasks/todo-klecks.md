# KLECKS: "What might this be?"

Opus 5.6 / Max entry for the recurring tower-defense prompt.
Deliverable: `tower-def/opus-5.6-max-tower-def.html` plus a tile in `tower-def/index.html`.
Green field: no other game in the repo was opened for ideas. Collision check was keyword counts only
(`inkblot`, `rorschach`, `pigeon`, `couch`, `goose`, `psych` all zero).

## The idea in one breath

A living, mirror-symmetric inkblot is the battlefield. Every enemy is one creature printed twice, a left
half and a right half on either side of the fold, sharing one pool of ink. Hurt either half and you hurt
both. The enemies are the reasons a woman has not answered her twin brother's letters in twenty-four
years. The towers are the instruments of early psychology, lent by colleagues abroad.

## Backstory (written before any code)

**Rorschach**, a real town on the Swiss shore of Lake Constance. A stationer names his twins AVA and OTTO
because both names read the same from either side of the shop window. They were born either side of
midnight, 20/21 March 1870, so even the birthday has a crease in it.

Their game was **Klecks** (German: a blot). One drop of ink, fold the page, open it, and *say what it is
before it dries*. Then you draw legs on it.

**Autumn 1897.** Their father's funeral. Ava comes in from the cemetery and sees the shop window scraped
bare where their names had been. She throws an inkwell through it, full, and takes the 6.12 to Zürich. She
becomes a clerk in the railway timetable office and can recite the nine daily trains to Rorschach.

Otto writes every year on their birthday. She knows the hand on the envelope and assumes the letters are
angry. She puts them in a drawer. Twenty-four envelopes, none opened.

**Winter 1921-22.** Tuesdays at four, Dr. Falz, Zürich. Each week Ava opens one letter and tries to write
one line back. The pen stops. The ink does not. What lands on the page gets up and walks towards the letter.

**What the letters turn out to be:** short, dry, kind, and mostly about the ink stain she left in the shop
floor, which Otto has decided is a goose. In 1897 the sign painter had scraped off the old gold to gild
*both* names afresh, and had gone to lunch. She walked in during a lunch break. That is the whole quarrel.

**The end.** The last letter holds a blot he folded himself; his eyes are nearly gone. "You have to say
what it is before it dries." Everything the player destroyed over the run has been staining the page
symmetrically the whole time. The instruments lift off, the stains bloom back in order, and the player is
asked the question about *their own* blot. Whatever they type is Ava's entire reply. A telegram comes back.

**The doctor's own thread.** Falz's notes are dry and slightly evasive. On sheet 21 Ava asks whether he/she
has brothers. The last line of the game: "She asked whom I had been meaning to write to. I said our time
was up."

### Where the lore lives (never blocking play)

| Place | Carries |
|---|---|
| Rule "hurt one half, hurt the other" | The twins. Stated as a tutorial, repeated once at the end |
| Falz's one-line note before each sheet | Ava's side, and a hint about the new blot |
| Otto's letter after each sheet | The reward. 24 letters, 15-45 words |
| Mirror writing on the pink blotter behind the board | Ava's abandoned drafts, readable only backwards |
| Enemy names | Reasons not to write back: Later, Excuse, Pride, Too Late |
| Colour | Sheets 1-12 black, 13-18 black and red, 19-24 full colour, as in the real plates |
| Tap a blot | "What might this be?" Ava names it, and a named thing is easier to hurt |

## Mechanics

- **Mirror rule.** One path parameter per enemy, two images. A tower may hit either. Blasts that catch both
  images count twice, so the ground beside the fold is prime. The halves join into one whole creature on
  the final stretch along the crease.
- **Name it** (tap a blot): one at a time, takes +25% from everything, instruments prefer it, and it reveals
  The Unsaid.
- **Fold** (once per sheet): the page folds, and for 8 s every instrument also works from its mirror image.
- **Currency:** insight. **Lives:** composure (20). **Waves:** 24 sheets, then endless.
- **Random card** every run: a self-avoiding path in one half, mirrored. Numbered, captioned with what Ava
  sees in it, shareable by number (`?card=402`).
- **Losing** is not the end: the same sheet again with a little more insight, less of it each time.

Words used on screen: a *card* is a map, a *sheet* a wave, the *page* the board, a blot that is put out has
*dried*.

### Instruments (five, four upgrades each)

| Instrument | From | Role | Upgrades |
|---|---|---|---|
| Pigeon | Cambridge, Mass. | Fast single target | Fixed Ratio, Variable Ratio, Superstition, Project Pigeon |
| Bell | Petrograd, for the moment | Pulse around itself, conditions | Dinner Bell, Conditioning, Generalisation, Extinction |
| Cigar | Vienna | Smoke rings that pierce a line | Second Puff, Second-Hand, Displacement, Not Just a Cigar |
| Couch | Vienna | Takes one blot off the path and drains it | Cushion, Free Association, Loveseat, Breakthrough |
| Pyramid | Brooklyn | Looks after the other instruments | Shelter, Company, Esteem, Self (base floor: Bread) |

### Blots

Later (common), Fidget (fast swarm), Excuse (layers: one per hit), What-If (splits), Pride (armour),
The Unsaid (hidden), Dread (grows if ignored), Slip (skips ahead), Grudge (faster when hurt), Denial (only
one half is real at a time), Second Thoughts (walks back, heals others), Guilt (gums up what finishes it),
Silence (mutes instruments near it). Bosses: The Inkwell (6), The Drawer (12), Too Late (18), The Goose (24).

## Look

Pink blotting-paper desk, white sheet, black wet ink, and object-poster colour (flat fields, one object,
one heavy word) for the instruments. Enemies are WebGL ink: half-blots with a glossy wet body that pales as
it loses ink, plus one pen-drawn eye and leg each, so that they only become a proper two-legged creature when
the halves meet. Two typefaces drawn for this page and embedded: a heavy soft-cornered poster face, and
Otto's handwriting.

## Sound

Synthesised. A small waltz whose melody is a strict palindrome. Minor for black sheets, major once colour
arrives. The couch says "mm-hm". The goose honks.

## Build

Source parts in gitignored `tmp/klecks/src/`, concatenated by `tmp/klecks/build.mjs` into the one shipped
file. The simulation is DOM-free so Node bots can balance it.

## Checklist

- [x] Theme, collision check, lore, letters
- [x] Card generator (random, symmetric, always solvable) and simulation
- [x] Bot sweeps: skill levels, mono-tower, board shapes, fuzz invariants
- [x] Ink renderer, instruments, creatures: contact sheets reviewed by eye
- [x] Typefaces
- [x] UI: desktop, tablet, phone portrait, phone landscape, keyboard
- [x] Letters, notes, naming, ending, picture to keep
- [x] Music and sound
- [x] Verify: headless Chrome (exact viewports), Firefox, WebKit, performance, soak
- [x] Fresh-eyes review, fixes as regression checks
- [x] Index tile, commit, push

## Review

One file, 345 KB, nothing loaded from anywhere (fonts, drawings, sound and shaders are all inside it).

**Balance.** Four scripted players, 24 games each per setting, share of games won:

| Setting | Careful | Few but tall | Casual | Sloppy |
|---|---|---|---|---|
| A cup of tea first | 100% | 100% | 100% | 100% |
| The usual hour | 100% | 100% | 50% | 29% |
| Against advice | 58% | 96% | 0% | 0% |

A whole game is 14 to 19 minutes of blots at normal speed, plus the time between sheets.

**Checked.** Rules one by one in Node; hundreds of random games with invariants; whole games by real clicks and
touches at eight window sizes from 320x568 to 1920x1080; Chrome, Firefox, and Mobile Safari in the iOS simulator.
1.4 ms a frame on a desktop, 4 ms on a phone profile slowed four times. Memory flat.

**Two reviews by fresh eyes.** A first-time player (14 points, mostly things that were not explained at the moment
they mattered) and a bug hunt (15 findings). All handled. The ones worth remembering for the next game:

- A click leaves focus on a button, so the space bar repeats that button instead of pausing.
- When a row of buttons is swapped for another in the same place, the second half of a double click hits the new one.
- Re-rendering a panel between press and release loses the click.
- A phone in battery saver shows 30 frames a second whatever the page does, so "slow, therefore fewer pixels" has to
  check that fewer pixels helped.
- A lost graphics context has to be recovered on every screen, and replaced by the plain drawing if it never returns.
- A bonus for trying again must shrink, or losing on purpose is the best strategy.

**Not verified.** Nobody has listened to the music and effects; levels were only measured. No real phone was used,
only the simulator.
