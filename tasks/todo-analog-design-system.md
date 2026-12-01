# Analog design system (no name yet): brainstorm

Goal: a new design system Jason wants to develop. His brief: old coffee-table
design books from the 70s or 80s on rich textured paper; large geometric
shapes, solid colors; simple, crisp, very analog.

Project: Moon Dog Atlas personal. Lives in the-grove for now, on branch
`t3/analog-geometric-design`. What the system is for (the grove itself, a
product, a general kit) is still an open question.

Files: `design-system/brainstorm/`

- `build.mjs`: assembles one self-contained page. No arguments writes
  `round-1.html`; section ids (`intro a b c d e f shared`) write a partial
  preview into gitignored `tmp/`.
- `src/tex.mjs`: procedural paper and ink (tooth, clouding, pinholes, flecks)
  as tileable SVG filters baked into CSS variables. No image files.
- `src/defs.svg`: the six plates, six sleeves, icons, the Proof edge filter.
- `src/base.css` + `src/dir-*.css`: shared skeleton, then one token set and
  skin per direction. `src/player.mjs` prints the same small interface six
  times.
- `shot.mjs`: headless-Chrome capture inside a stand-in for the T3 reply
  frame. Needs the sandbox off.

## Round 1 (2026-11-30): six directions

- [x] Paper and ink texture system, with four press finishes
      (Flat / Stock / Press / Proof) switchable for the whole board
- [x] Six plates and six smaller compositions drawn as inline SVG
- [x] One sheet per direction: plate, inks, night stock, type stand-in,
      three house rules, one small interface (a record on a shelf)
- [x] Shared decisions: six paper stocks, four ways to stack without shadows
- [x] Checked at 728 px (dark and light) and 390 px, every toggle, tab and
      play button flipped, Flat and Proof finishes, console clean
- [ ] Jason reacts: which sheets pull, which to drop, what to mix
- [ ] Round 2: narrow to one or two directions, real typefaces, name

The six readings:

| | Name | Reading | Type stand-in | Shape rule |
|---|---|---|---|---|
| A | Monograph | art book | Baskerville | one shape, one ink per page |
| B | Programme | Swiss grid | Helvetica Neue | square module, black plus one red |
| C | Festival | tile poster | Bodoni 72 + Avenir Next | one shape and two inks per tile |
| D | Sunroom | seventies bands | American Typewriter | four bands that turn corners, round ends |
| E | Primer | classroom geometry | Futura, lowercase | circle selects, square holds, triangle moves |
| F | Proof | print shop | DIN Condensed + Avenir Next Condensed | three transparent inks, overlaps make the rest |

Open questions for Jason: what the system is for; which book he is
remembering; how analog (finish level); paper stock; whether depth comes from
overprint, cut paper, a second plate or a window.

## Review

- T3's `html_preview` could not install its headless browser on this machine
  (download from storage.googleapis.com failed twice), so every check used
  `shot.mjs` instead. PNG capture hung; JPEG capture returns at once.
- First texture pass looked like stucco. Paper needs relief around 0.5 and an
  alpha gain near 1, sparse pinholes, and almost no clouding (0.08).
- The Proof edge filter clipped stroked paths because a percentage filter
  region ignores stroke width. It now uses a fixed user-space region.
- Type is macOS system faces standing in for categories. Choosing real
  faces (open source, licensed, or drawn) is a round-2 decision.
- The built page names no designers, studios or books.
