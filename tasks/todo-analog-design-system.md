# Analog design system (no name yet): brainstorm

Goal: a new design system Jason wants to develop. His brief: old coffee-table
design books from the 70s or 80s on rich textured paper; large geometric
shapes, solid colors; simple, crisp, very analog.

Project: Moon Dog Atlas personal. Lives in the-grove for now, on branch
`t3/analog-geometric-design`. What the system is for (the grove itself, a
product, a general kit) is still an open question.

Files: `design-system/brainstorm/`

- `build.mjs`: assembles one self-contained page. No arguments writes
  `round-2.html`; section ids (`intro a b c d e f shared`) write a partial
  preview into gitignored `tmp/`.
- `src/ink.mjs`: the ink edge. Draws a small tile of paper fibres, embeds it
  once, and writes one SVG filter per edge and weight. `edges` at the top of
  the file is the list to tune.
- `src/defs.svg`: the six plates and six sleeves, one numbered group per pass
  through the press (`data-ps` says how each prints), icons, the loupe.
- `src/base.css` + `src/dir-*.css`: shared skeleton, then one token set and
  skin per direction. `src/player.mjs` prints the same small interface six
  times.
- `shot.mjs`: headless-Chrome capture inside a stand-in for the T3 reply
  frame. Needs the sandbox off. `HOVER=` and `FOCUS=` capture one state.
- `round-1.html`: the first board, kept as built. Its sources were replaced
  in round 2, so it can only be rebuilt from commit f074bda.

## Round 1 (2026-11-30): six directions

- [x] Paper and ink texture system, with four press finishes
- [x] Six plates and six smaller compositions drawn as inline SVG
- [x] One sheet per direction: plate, inks, night stock, type stand-in,
      three house rules, one small interface (a record on a shelf)
- [x] Shared decisions: six paper stocks, four ways to stack without shadows

The six readings:

| | Name | Reading | Type stand-in | Shape rule |
|---|---|---|---|---|
| A | Monograph | art book | Baskerville | one shape, one ink per page |
| B | Programme | Swiss grid | Helvetica Neue | square module, black plus one red |
| C | Festival | tile poster | Bodoni 72 + Avenir Next | one shape and two inks per tile |
| D | Sunroom | seventies bands | American Typewriter | four bands that turn corners, round ends |
| E | Primer | classroom geometry | Futura, lowercase | circle selects, square holds, triangle moves |
| F | Proof | print shop | DIN Condensed + Avenir Next Condensed | three transparent inks, overlaps make the rest |

## Round 2 (2026-12-01): flat paper, the print shows at the edge

Jason's note on round 1: "great starts", but the paper texture was
over-emphasized. He does not want actual paper texture on the page; that was
the vibe. Where it should show is the borders of shapes and components:
instead of a sharp cut, "a very subtle scratchiness that isn't exactly paint
bleeding, but it's like a fuzzy absorption by the paper of the print ink".
Closest examples he could name: the end credits of Captain America: Brave New
World and The Fantastic Four: First Steps.

- [x] Looked at frames from the Fantastic Four end titles: flat squares and
      bold grotesque type on a grid, edges soft and slightly irregular,
      corners and type terminals swollen (ink gain). Could not load the
      studio's own pages or any Captain America title frames from here.
- [x] Removed every paper texture (tooth, clouding, pinholes, flecks) and the
      four finishes. Sheets are one flat color.
- [x] The ink edge, as five choices for the whole board: Cut, Kiss, Soak
      (default), Blot, Dry. Each is shown through an 8x loupe. (Blot and Dry
      were dropped in round 2b; they are in commit 18b191c.)
- [x] Three weights of the edge: full (solids), fine (rules, outlines, small
      marks, big type), clean (hairlines and words).
- [x] Plates split into one layer per pass, so every ink has its own edge at
      any size. Every component in all six directions re-skinned: ink sits on
      a layer behind the words.
- [x] Checked at 728 px (dark and light) and 390 px, all five edges, hover on
      twelve controls, focus on all six fields, console clean.
- [x] Jason reacted to the edges (see round 2b)

## Round 2b (2026-12-01): between Kiss and Soak

Jason on the five edges: Kiss is "very very close" to what he wants; Soak
goes too far, and Blot and Dry are too far too. He asked for one that sits
between Kiss and Soak, to see whether Kiss is as far as he wants to go or
whether it can push "just a little further".

- [x] Two steps instead of one, so the answer does not hinge on a single
      midpoint: Sip (a third of Soak's fibre) and Drink (two thirds). Kiss
      and Soak are unchanged. The only number that moves is `a`, how hard the
      fibres push the soft edge: 0, 0.3, 0.6, 0.9.
- [x] Blot and Dry removed, with the long-fibre tile only Dry used.
- [x] The page opens on Sip. The picker is now first, followed by a strip
      that shows Kiss, Sip, Drink and Soak side by side at actual size and
      does not change with the picker.
- [x] Checked at 728 px and 390 px, all five edges switch, console clean.
- [ ] Jason picks: Kiss, Sip or Drink
- [ ] Round 3: narrow to one or two directions, real typefaces, name

Open questions for Jason: which edge; which sheets pull and which to drop;
what the system is for; which book he is remembering.

## Review

- T3's `html_preview` still cannot install its headless browser here, so
  every check used `shot.mjs`. PNG capture works once `optimizeForSpeed` is
  set; it was the slow default encoder that hung in round 1.
- How the edge works (details in `src/ink.mjs`): blur the shape a little,
  push that soft ramp up and down with a field of paper fibres, but only
  inside the ramp, then cut it off steeply. Keeping the noise inside the ramp
  is what leaves the middle of a solid perfectly flat. A first version let
  the noise act everywhere and it speckled the solids.
- Perlin noise (`feTurbulence`) gave a serrated or rubber-stamp edge. A tile
  of short fibres in random directions reads as paper.
- `feTile` only repeats what was rendered inside the filter region, so small
  elements lost the noise on their top and left sides. The tile is now a
  pattern-filled rectangle that the filter looks through with `feImage`.
- A filter's region is a percentage of the element's box, so anything thin
  (a 2 or 3px rule) is drawn as a background inside a taller box.
- `filter` runs before `clip-path`, so a clipped triangle keeps a clean edge.
  Small triangles are borders instead.
- Not covered: T3's own renderer, Safari and Firefox (the edge uses
  `feImage` with an element reference, which Firefox does not support; there
  it should fall back to a soft clean edge), and screens with one pixel per
  CSS pixel, where Soak is too fine to see and reads as slightly soft.
- Type is macOS system faces standing in for categories. Choosing real
  faces (open source, licensed, or drawn) is still to do.
- The built page names no designers, studios, films or books.
