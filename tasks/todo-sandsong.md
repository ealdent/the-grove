# SANDSONG (tower-def/sonnet-5.6-max-tower-def.html)

Green-field single-file tower defense. Sonnet 5.6, max effort.

## The idea

Your father was deaf. Your mother sang into a brass plate scattered with sand,
and the sand leapt into figures (Chladni figures), so he could see her song.
Both are gone. The plate is on his workbench, with his notebook and the little
music box at its centre that keeps her lullaby. Something quiet has found the
groove. You rebuild his instruments and make a noise.

- Board: a black-lacquer plate in a brass frame, covered in live sand. Every
  instrument stamps its own figure into the sand around it; attacks make the
  grains jump. Each wave is bowed with a new figure.
- Track: a random groove from the frame to the music box, new on every open
  (`?seed=` to replay one).
- Lives: the twenty notes of the lullaby, shown as a staff. A visitor that
  reaches the box swallows notes; the box keeps playing with the holes in it.
- Visitors: things that interrupt music.
- Story: one page of his notebook per wave (25), then "I saw every single thing".

## Instruments (five, four upgrades each)

| Instrument | Job | Upgrades |
|---|---|---|
| Tuning Fork (her soup spoon) | fast single target | Longer Tines, Sympathetic Prong, Perfect Pitch, Resonance |
| Hatbox Drum | pulse around itself | Tighter Skin, Heartbeat, Big Beater, Thunder Roll |
| Jam Jars | slow and wet hum | Fifth Jar, Honey Water, Wet Shiver, Held Note |
| Singing Saw | pierces a line | Rosined Bow, Longer Blade, Vibrato, Soprano |
| Gramophone | long-range splash | Bigger Horn, Fresh Spring, Scratched Groove, Encore |

Harmony: +10% damage for each different neighbouring instrument (max 30%).

## Visitors

Cough, Creak, Yawn (drowses instruments), Sneeze (splits), Static (armour),
Earworm (cannot be slowed), Shush (silences), Hiccup (skips ahead), Moth
(flies), Feedback (speeds up when hurt), Murmur (swarm). Bosses at 5, 10, 15,
20, 25: Mr. Pell next door, the Telephone, the Thunderclap, the Lid, the Hush.

## Build

- Source parts in gitignored `tmp/sandsong/src/`, joined by `build.mjs` into
  the one shipped file. No libraries, fonts or assets: canvas art, DOM UI,
  Web Audio synth.
- The simulation is DOM-free so a Node bot can balance it.

## Checklist

- [x] data, path generator, simulation
- [x] bot and balance sweep
- [x] plate, sand, instrument and visitor art
- [x] UI, responsive layouts, input
- [x] sound
- [x] headless Chrome checks (muted): desktop, phone portrait and landscape,
      console, touch, keyboard, full run to win and loss
- [x] two fresh reviewers (first-time player, bug hunt), fixes
- [x] index card, commit, push to main

## Review

### Checks on the final build

- No external references in the shipped file.
- Scripted headless Chrome (muted): desktop, two tablets, a wide screen, three
  phone portrait and two phone landscape sizes; win and loss screens; keyboard,
  pause, simulation, panel and looks checks. All pass, no console errors.
- No clipped text labels at 15 window sizes. This caught "Gramophone" cut off
  by 2 px on every desktop size, now fixed; Firefox shows it in full too.
- Path generator: 3000 seeds are unbroken, never touch themselves, end at the
  music box and never need the fallback track.
- Balance bot, 20 seeds each, no wave ever stuck:

  | Bot | Soft | Mid | Loud |
  |---|---|---|---|
  | mixed | 20/20 | 20/20 | 0/20 |
  | tall | 20/20 | 20/20 | 10/20 |
  | smart | 20/20 | 11/20 | 0/20 |
  | casual | 20/20 | 13/20 | 0/20 |

  Base towers only, or one instrument only, never wins on mid.

### Checks run just before that one-line label fix

- Frame rate in headless Chrome on the GPU, heaviest wave: 60 fps desktop,
  59.5 fps at phone size with a 4x-throttled CPU.
- Audio rendered offline: nothing clips (peak 0.42 with many sounds stacked).
  Never heard aloud.
- Firefox title screen renders. Mobile Safari on an iPhone 17 simulator: title,
  mid-wave play and the phone layout render correctly.

### Reviewers

Fixed: Space on a focused button, side panel losing scroll and focus, pause not
freezing shake and flash, a split Sneeze taking the same splash twice, drowsy
Jam Jars, keyboard building, a held instrument staying armed across waves,
clearer effects and wording, small-phone layout.

Left as is: no small wave strip above each notebook page; on phones Aim and
Sell sit below the fold (the panel scrolls).

### Not checked

- A real phone, sound by ear, desktop Safari.
- Difficulty depends on the random track, most of all on the hardest setting.
