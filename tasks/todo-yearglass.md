# Yearglass — a broken-hologram shader (experiment 08)

Request (2026-12-22): Jason asked for an out-of-this-world shader idea, saw the
Yearglass sketch, then: "yes, build it as Experiment 08 and add it to the index
for shaders".

What he said yes to: strike the glass anywhere, fall into any shard you pick,
turn the year with the mouse, real glass sounds, and on a phone the screen
itself is the pane.

## The idea
One tree holds a whole year (blossom, summer, autumn, bare winter across its
crown) inside one pane of glass. Break the pane and every piece still holds the
whole tree, seen from its own angle on its own day. Fall into any piece and you
are in front of the unbroken pane again.

## Files
- `shaders/yearglass-shader-demo.html` — the page (single file, no libraries, no images)
- `shaders/index.html` — experiment 08 card with a live tile
- `README.md` — one line, by hand
- `tests/yearglass-download.test.mjs`, `tests/yearglass-glass.test.mjs`
- Harness and captures stay in the gitignored `tmp/yearglass/`

## Design
- **One loop, two drivers.** Untouched, it plays by itself: turn, break, forest,
  fall, and round again. A hand on it (mouse, drag, tilt) takes the view over and
  the glass waits for a strike; left alone for 12 s it carries on by itself.
- **Cameras are windows**: an eye plus the rectangle that fills the picture. The
  view, a piece's fragment of the big picture, a piece's own view and the next
  pane are all windows, so each blends into the next and the seam is exact.
- **Phone**: the pane is the screen. The glass never moves; the eye does (drag,
  or tilt where the phone allows it).
- **Pieces' pictures** are packed into screen-sized sheets, one group per frame,
  at the size they are seen, so the cost follows what is on screen. A governor
  steps detail and resolution down when frames run long.
- **Sound** is synthesised (struck-plate modes, noise, a small room) and only
  answers a hand: breaks it plays by itself are silent.
- **Page standard**: `tasks/todo-shader-standards.md` (back link, Pause first and
  Download last, `?pin=`, `window.__demo`, engine sections carried verbatim by the
  download, MIT notice, reduced motion, fallback).
- **Gallery tile**: the page itself with `?tile` in a lazy frame inside the card.
  The other seven previews share one WebGL1 canvas; this one needs WebGL2, depth
  and its own targets, so it stays out of their way and no code is copied.

## Plan
- [x] Year (tree, seasons) and glass (fracture, poses, windows), checked against the sketch
- [x] Renderer: sheets, crack from the big picture, forest, fall
- [x] Engine: state, hand/drag/tilt, strike anywhere, pick any piece, governor, context loss
- [x] Sound, checked by offline render (levels, spectrum, no clipping)
- [x] Page: masthead, panel, phone layout, keyboard, reduced motion, fallback
- [x] Download page
- [x] Gallery card, lede and HUD still true, README line
- [x] Tests: download, glass geometry, page scripts parse
- [x] Live proof: Chrome (desktop, phone + touch), Firefox, WebKit, Mobile Safari, reduced motion,
      no WebGL, context loss, seam, frame times, whole gallery
- [x] Commit (ced6eb2), push, check the live page once

## Review

### What it is
`shaders/yearglass-shader-demo.html` (142 KB, one file, nothing fetched) and its
card in the gallery. All of it runs on the page as it is committed.

### Live proof (2026-12-22, a local server, every run muted)
Chrome 159 headless on the Mac's own GPU unless a row says otherwise.

| What was done | What was seen |
| --- | --- |
| Mouse: look round, click the glass, click a piece, land | the day follows the pointer, it breaks at the click, falls into the piece clicked, opens on that piece's day |
| Buttons, sliders and keys only | the same round trip; Day, Span and Pieces each do what they say; Pause, Sound and the arrow keys too |
| Left alone | plays its 12.5 s loop silently; lets go 12 s after a hand leaves it |
| Phone size, touch | drag, tap to break, tap to fall, tilt allowed and tilt refused |
| Reduced motion; no WebGL2; lost and restored context | holds still; says so; comes back |
| Landing seam, last frame of the fall against the first of the glass | 0.21% different (an ordinary frame step is 1.6-3.0%) |
| Download, a real click | 114 KB file, pixel for pixel the page at 4 moments, no requests, works in an element of another page |
| Gallery | plays in its card, cracks where the mouse comes in; the seven older cards are pixel for pixel what they were |
| Firefox 162 and WebKit (Safari 27.3) | pixel for pixel Chrome at 6 moments, no errors |
| Mobile Safari, iPhone 17e simulator, synthetic touches | drag, break, fall, land, no errors |
| Frames at 1728x1000 @2x and 1600x900 | two late frames in about 1,500 with the Mac under heavy load; the gallery none in 756 |
| Make-believe slow devices | quality steps down until it keeps up; a 30 fps cap gives the sharp picture back |
| Sound, rendered offline at 44.1, 48 and 96 kHz | strike -2.3 dBFS, fall -10.5, taps about -24, all at once under 0; no clipping; first tap is heard at each rate |

Console and network: no errors, no failed requests, nothing asked for but the page.
Node: 60 of 60 across the shader pages, 13 of them new.

Published (GitHub Pages, checked once): the live page and gallery are byte for byte
the commit. In the gallery the card plays and opens the page; on the page a click
breaks the glass, a click on a piece falls into it, and it lands in front of a whole
pane. The page asks for itself and its own sound thread, nothing else. The one 404 is
the favicon no page here has; the random-address requests Chrome shows on this Mac
are its VPN's, and Stillroom Shaft gets the same ones.

### Faults found on the way, all fixed
- The room's reverb was made at a fixed 44.1 kHz. A browser refuses that on a 48 kHz
  device, so the first tap would have thrown and done nothing. It only showed because
  this Mac's output changed rate between two runs.
- Making the sounds froze the first tap for half a second on a slow phone. They are
  made on a thread of their own now.
- A fresh pair of eyes found ten more that the scripts above had passed: a break
  during the opening walk jumped the view; Download opened on the wrong day; dragging
  Pieces blanked some; a Day set just after taking over drifted; the date was read out
  constantly to screen readers; no Web Audio broke the glass; the gallery card did not
  look round, and could show the WebGL message; Break on a phone handed back too soon;
  the tilt refusal flashed by; a second finger stopped a drag. Each was reproduced
  first and its script run again after.

### Not verified
- A real iPhone or Android phone: sound from a real finger, tilt, frame rate.
- How the sound is to listen to. It was measured, and a classifier hears breaking
  glass in the strike, but nobody has listened to it.
- A 4K monitor at full size (the picture is capped at 3.7 megapixels; that size was
  timed) and a real Low Power Mode.
- Firefox plays the loudest quarter second of the break about 5 dB quieter. Left.
