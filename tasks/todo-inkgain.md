# Inkgain: tactile neo-modernist design system

Goal: a new design system Jason wants to develop. His brief: old coffee-table
design books from the 70s or 80s on rich textured paper; large geometric
shapes, solid colors; simple, crisp, very analog.

Project: Moon Dog Atlas personal. Lives in the-grove for now, on branch
`t3/analog-geometric-design`. What the system is for (the grove itself, a
product, a general kit) is still an open question.

Files: `utils/inkgain/` (earlier `design-system/brainstorm/` and briefly
`utils/analog-design-system/`), and the page it builds, `utils/inkgain.html`,
which has a tile in `utils/index.html`.

- `build.mjs`: assembles one self-contained page. No arguments writes the
  page on the site, `utils/inkgain.html`. `--frame` writes the board alone (no
  page around it) into gitignored `tmp/`, for showing a round inside a chat
  frame. Section ids (`moondog intro a b c d e f shared`) write a partial, also
  bare, into `tmp/`.
- `src/page.html` + `src/page.css`: the page around the board when it is
  served on its own (back link, title, lede, background, column width). The
  board takes its type and colors from its host, and this is the host.
- `src/palettes.mjs`: the palettes. Moondog's inks, which ink each
  direction's slots take, and the text of every ink list, caption and night
  row for both palettes.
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
  `PLAIN=1` captures a page as served instead (no stand-in frame; the
  `dark|light` argument sets the color scheme).
- `round-1.html`: the first board, kept as built. Its sources were replaced
  in round 2, so it can only be rebuilt from commit f074bda.
- `round-2.html`: the edge round, kept as built (rebuild from 48563cd).
- `round-3.html`: the palette round, kept as built for the chat frame
  (rebuild from 0325429). None of the three is linked from the site.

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

## Round 3 (2026-12-02): the Moondog palette

Jason: "can we get a color palette inspired from https://moondogatlas.ai/
call it Moondog".

What the site is (looked at in headless Chrome, 2026-12-02): an intro film of
an art-deco city on dunes under a full moon, drawn in flat oranges from
oxblood to apricot with cream line work; then a cream page with the corgi
logo in vermilion, a navy headline and a navy button. Its stylesheet declares
paper `#faeee5`, ink `#16263f` (soft `#46546b`, faint `#8b94a3`) and gold
`#d98a32`. The oranges are only in the artwork, so they were sampled from the
logo and the film frames (k-means in OKLab, `tmp/moondog/colors.mjs`).

The palette, light to dark:

| Ink | Hex | From | Job |
|---|---|---|---|
| Halo | FAEEE5 | stylesheet `--paper` | the sheet |
| Moon | F9BA8C | the moon's face in the logo | quiet fills behind words |
| Dune | D98A32 | stylesheet `--gold` | second accent |
| Corgi | E6671D | the coat in the logo (measured E5641C) | warm accent |
| Ember | C53006 | the logo's disc and wordmark | the mark |
| Dusk | 631501 | top of the film's sky | deep fields |
| Midnight | 16263F | stylesheet `--ink` | words and rules |

Plus the key ink thinned twice, also from the stylesheet: Slate 46546B
(`--ink-soft`) and Mist 8B94A3 (`--ink-faint`).

- [x] `src/palettes.mjs`: Moondog as named inks, and which ink each
      direction's slots (`--i1` to `--i5`) take
- [x] A palette switch for the whole board (Moondog, House inks), above the
      edge picker. Ink lists, captions, night rows and Programme's plate
      lettering come from data, once per palette, so they follow the switch
- [x] A Moondog section: the inks as swatches, each with the words that print
      best on it and the contrast; which inks can be words on Halo; the
      thinned key ink; three sheets (Halo day, Midnight night, Ember poster)
- [x] Contrast checked in the page for every text and background pair
      (`tmp/moondog/audit.js`): 72 pairs in Moondog, none under 4.5 to 1
      (3 to 1 for large type). Getting there took four changes: Corgi two
      steps lighter than measured so Midnight words on it reach 4.6; words on
      an ink read a variable (`--on2`, `--on3`, `--on4`, `--onp`) so a
      palette can say which ink reads on it; Monograph's hover color is its
      own variable; Proof's track numbers print where Corgi crosses Dune
- [x] Built as `round-3.html`; `round-2.html` stays as built
- [x] Checked at 728 px (dark and light) and 390 px, both palettes, arrow
      keys on the palette switch, hover on eight controls, focus on three
      fields, console clean
- [ ] Jason reacts: the colors, the names, and whether Moondog is the
      system's palette or one of several
- [ ] Round 4: narrow to one or two directions, real typefaces, name

Things the palette turned up:

- Dune printed over Corgi (multiply) gives C43806, which is Ember to within
  what the eye can tell. Proof needs only three inks to show four.
- Ember on Midnight is 2.7 to 1, so on the night sheet Corgi (4.6) takes over
  as the signal. Dusk and Midnight are too close to sit on each other (1.2).
- On an Ember sheet only Halo can be words (4.8).
- Mist is 2.7 on Halo: fine for hairlines, too faint for words. The site
  uses it for its footer line and placeholder.

## Onto the site (2026-12-02): a tile in Utils

Jason: "i want to add this to the utils/ directory as a new tile in the
index. move it accordingly, commit all changes, and push to origin/main".

- [x] Move `design-system/brainstorm/` to `utils/analog-design-system/`
      with `git mv`, so history follows
- [x] The board was built for a chat frame: no background, no width limit,
      no title. Give it a page of its own (`src/page.html`, `src/page.css`):
      back link, title, a short lede, a 712 px column, light and dark
- [x] Build writes `utils/analog-design-system.html`; `--frame` still makes
      the bare board (byte-identical to `round-3.html` apart from the title,
      checked before any wording changed)
- [x] Notes that only made sense mid-conversation ("the site's", "as
      before", "the four in question") reworded to stand alone
- [x] Tile first in `utils/index.html` (newest first), README line by hand
- [x] Checked as served over http (`tmp/analog-site/verify.mjs`, 96
      checks): a real click on the tile opens the page, both back links
      return to the index, the page makes one request, eight widths from
      1440 to 320 px in light and dark with nothing past the edge, both
      pickers by pointer and the palette by arrow key, console clean
- [x] Rebase onto `origin/main` with signing forced, push to `origin/main`,
      check the live page

Working title only: "Analog design system" is the label these notes have
used all along, not a name Jason chose. It appears in the tile, the README
line, `src/page.html` and the file names.

What the move turned up:

- Small phones (360 px wide, the commonest Android width) left no room for
  "Aa" beside its contrast figure with four swatches across, so phones
  narrower than 390 px show the swatches three across. My first threshold
  was wrong and went live for a few minutes: a container query measures the
  inside of the sheet, after its padding, so `max-width:349px` also caught
  390 px phones. It is `max-width:325px` now, and the check script asserts
  the number of columns and the gap beside "Aa" at every width.
- The site's gutters make the column 8 px narrower on a phone than the chat
  frame did. Counting lines per element at both widths showed only prose
  taking an extra line.
- Live, after the push (commit c631934, Pages build 88 s): the same checks
  run against the published site, 55 of 56. The index, the page and the
  sources fetched with Node are byte-identical to the build. The one check
  that differs is "the page makes a single request": in Chrome on this Mac
  a local web filter rewrites every https page and adds a script of its own
  (the certificate Chrome sees for the site is issued by the filter, not by
  a public authority). Over local http the page makes exactly one request.
- Not covered: Safari and Firefox, as before (see Review). The repo's jest
  suite was not run: this worktree has no `node_modules`, and no test reads
  the files this change touches.

Open questions for Jason: which edge; which sheets pull and which to drop;
what the system is for; which book he is remembering.

## Style identification & minimalist copy pass (2026-12-02)

Jason asked to analyze the actual styles on the board (rather than trusting the
1970s/80s coffee-table book framing), then replace the top introduction with
the overarching system description, give each individual tile a concise
minimalist description identifying the style and what we bring to it, and cut
extra prose so all text strictly grounds and names the design and style.

- [x] Replace top header lede and meta description in `src/page.html` (plus the
      matching summary in `utils/index.html` and `README.md`) with the
      overarching Tactile Neo-Modernism / serigraph & Risograph print-revival UI
      description
- [x] Trim process chatter and identify styles across `src/moondog.html`,
      `src/intro.html`, `src/shared.html`, `src/palettes.mjs` and `src/ink.mjs`
- [x] Add concise style tags to the six `.contact` tiles and update the six
      direction descriptions (`src/a.html`–`src/f.html`, `src/base.css`,
      `src/dir-f.css`) to name each movement and what the interface brings to it
- [x] Rebuild `utils/analog-design-system.html` and verify layout, contrast,
      pickers and wrapping across desktop and mobile widths (`verify.mjs` +
      visual inspection of rendered screenshots)

Result: cut host prose across the page by ~45%, removed working-draft backstory,
added movement/era tags directly onto the six `.contact` tiles (switching
middle-dot separators to commas after visual inspection at 390 px and 320 px so
all six tiles stay single-line on 390 px phones and wrap without orphaned dots
at 320 px), and verified 112/112 checks passing in headless Chrome.

## Named `Inkgain` (2026-12-02)

- [x] Rename `utils/analog-design-system/` -> `utils/inkgain/`,
      `utils/analog-design-system.html` -> `utils/inkgain.html`, and
      `tasks/todo-analog-design-system.md` -> `tasks/todo-inkgain.md` with
      `git mv`
- [x] Update page `<title>` and `<h1>`, `build.mjs`, `shot.mjs`, `utils/index.html`
      tile and `.card-inkgain` rules, and `README.md`
- [x] Rebuild `utils/inkgain.html`, verify all 112 headless Chrome checks,
      commit signed and push to `origin/main`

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
- A custom property set on a child (`.demo{--da:…}`) beats the value a
  palette sets on its parent. Defaults that a palette may replace go on the
  same element the palette targets.
- The house palettes have three small-text pairs under 4.5 to 1 that were
  there from round 1 (Proof's track numbers 2.9, Festival's third track
  number 3.4, Programme's playing-track number 3.9). Left alone for now.
- The contrast audit cannot see a fill drawn as a gradient layer, so it
  reports Festival's two-tile button as a failure. It is Halo on Dusk, 11.2.
- Type is macOS system faces standing in for categories. Choosing real
  faces (open source, licensed, or drawn) is still to do.
- The built pages name no designers, studios, films, books, sites or
  companies. Round 3 says "the site", "the logo" and "the film".
