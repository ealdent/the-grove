# Opus 4.6 and Opus 5.6, side by side

A 22.5 s, 1080p60 film of two answers to the same prompt, ten months apart, and everything that made it.

`opus-4.6-vs-5.6-x-1080p60.mp4` is the finished film: 1,350 frames, H.264 High, bt.709, 16 Mbit/s, AAC 256k.

| Bars | Left | Right |
| --- | --- | --- |
| 0–9 | [Luminous Depths](../opus-4.6-svg-forest.html), Opus 4.6, February 2026 | [UNCIRCULATED](../opus-5.6-max-svg-forest.html), Opus 5.6 at Max, December 2026: through the first Counter |
| 9–12 | [Bioluminescent Depths](../opus-4.6-svg-forest-v2.html), Opus 4.6's second try, March 2026 | the village green; L on bar 10 |
| 12–13 | the same | the train |
| 13–21 | the same, until the new window opens over it at bar 14 | the eleventh Counter, everybody, and the note |

## What is real and what is staged

- The three games are the published files, unchanged. Each half is the same size, 640×640 CSS pixels.
- Within each shot both sides get the same key presses, on the same frames, through the browser's own input. The key between the windows shows them.
- The left side is not shown at its worst. For each shot after the first, the player walks to a stretch where its picture is at its best (`BEFORE` in `sides.mjs`).
- The right side is played with keys all the way: 3 min 45 s of walking to the last Counter. `routes.mjs` did the walking, and `keys/` holds every press.
- The 4.6 games have no sound, so the left is silent. The footsteps, the till, the lamp and the train on the right are the game's own, on the frames where it made them. The score, crowd, claps and riser were added.
- Staged: the words, and everything from the moment the note comes back (bar 16.9), when `end.js` turns the camera and prints the end card.
- "Same prompt" rests on the gallery's own line, that every model got the same brief. The gallery does not record an effort level for Opus 4.6.

## How it works

- **Grid.** The score is a waltz at 168 bpm, so 21 bars are exactly 22.5 s. `film.mjs` has the shots.
- **One clock.** `play.mjs` replaces the page's clock before its script runs, so a frame is drawn when it is asked for, and a key lands on an exact frame in all three games.
- **Two halves.** `sides.mjs` captures left and right. From bar 14 the right window is really resized, frame by frame, from half the screen to all of it.
- **The split screen.** `split.html` and `split.js` put the halves together with the strip, the key and the words. The new words are cut by the game's own lettering code (`glyphs.mjs`).
- **Sound.** `calls.mjs` listens to when the game asks for a sound, `sounds.mjs` renders those offline, `cut.py` cuts the score, and `mix.py` mixes.

The Chrome driver, score take, effects, instruments and encoder are shared with the [first film](../uncirculated-trailer/).

## Rebuild

Run everything from this folder. It needs Node 22, ffmpeg 9, Python 3 with numpy and scipy, and Google Chrome on a Mac.

```bash
T=../uncirculated-trailer
$T/chrome.sh &                                    # headless and always muted
node build-end.mjs && node glyphs.mjs             # -> end.html, glyphs.js
./capture.sh                                      # -> f/L, f/R: both halves, every frame
node comp.mjs 0 1349 1 f c                        # -> c/, the film's frames
node sounds.mjs && python3 cut.py && python3 mix.py
SECS=22.5 $T/master.sh 1.6                        # -> out/master.wav, about -14 LUFS
SECS=22.5 FRAMES=1350 RATE=17M $T/encode.sh c out/opus-4.6-vs-5.6-x-1080p60.mp4 slow 15
kill %1
```

`node routes.mjs ring` walks a route again and writes its keys. All four come out the same every time.

## Checks

- `python3 check_halves.py A B` compares two captures frame by frame. Chrome sometimes draws a screenshot wrong, and it once drew people a few pixels off while the window grew.
- `PURE=1 node sides.mjs R ring 10 p` captures the last shot from the published file, to compare with the capture copy (`end.html`) before the note comes back.
- `python3 $T/review.py FILM 9,12,13` measures cuts, jumps that were not planned, and flashes per second.
- `PYTHONPATH=$T python3 $T/listen.py out/cues.json` says how far each sound stands above the score where it falls.
