# UNCIRCULATED demo video

A 30 s, 1080p60 film of [UNCIRCULATED](../opus-5.6-max-svg-forest.html), Opus 5.6's walk inside a banknote, and everything that made it.

`uncirculated-x-1080p60.mp4` is the finished film: 1,800 frames, H.264 High, bt.709, 24 Mbit/s, AAC 256k.

## What is real and what is staged

- The game's own code draws every frame. `director.js` only moves its camera, clock, lamp and palette, then calls its `render()`.
- The camera moves, the titles and the end card were added for the film. The titles use the note's own capitals.
- The big crowds are staged: people from several Counters stand together, with more of them than you would meet there in play.

## How it works

- **Grid.** The score is a waltz at 168 bpm. A bar is 1.0714 s, so 28 bars are exactly 30 s, and every cut is on a bar or a beat. The lamp comes on at bar 10, everybody is back at bar 23, and the note lands on the last chord at bar 25.
- **Capture copy.** `build-cap.mjs` takes the published game, applies the few asserted changes in `patches.json`, and adds `director.js` and `timeline.js` inside its closure.
- **The film.** `timeline.js` is all of it: `D.at(t)` draws the picture for a time and depends on nothing else, so any frame can be made on its own.
- **Frames.** `capture.mjs` drives headless Chrome at 1280×720 CSS and DPR 1.5. Slow shots are one exposure a frame. The dive, the run, the lamp, the train and the way out are eight exposures in a half-open shutter, averaged, which gives real motion blur.
- **Score.** `score.py` cuts one Eleven Music take to 28 bars. It takes out the 0.4 % by which the take runs fast after the drop, and brings the music box back at the end.
- **Mix.** `mix.py` adds the drums, claps, neon, splat, cup, tear, pencil and switch, all made in `kit.py`; the eight effects in `sfx/`; and the game's own footsteps, bells, till, wind and train, which `gsounds.mjs` renders offline. Nothing human is heard before the lamp.

The [side-by-side film](../opus-4.6-vs-5.6-video/) uses the Chrome driver, director, score take, effects, `kit.py`, encoder and checks from here.

`music/plan.json` and `sfx/prompts.json` are what ElevenLabs was asked for. The take is seed 99 of that plan.

## Rebuild

Run everything from this folder. It needs Node 22, ffmpeg 9, Python 3 with numpy and scipy, and Google Chrome on a Mac.

```bash
./chrome.sh &                          # headless and always muted: the game starts its own sound on load
node build-cap.mjs                     # -> cap.html
WORKERS=9 node capture.mjs             # -> frames/ (about 5 min); or some shots only: node capture.mjs mill run
node gsounds.mjs                       # -> sfx/g-*.wav
python3 score.py && python3 mix.py     # -> out/score.wav, out/mix.wav
./master.sh 1.7                        # -> out/master.wav, about -14 LUFS
./encode.sh frames out/uncirculated-x-1080p60.mp4 slow 14
kill %1
```

Everything it makes is gitignored. The page and the score come out byte for byte the same each time. The encode does not, because x264's rate limit is not repeatable across threads.

## Checks

- `python3 check_frames.py A B [sub]` finds frames that Chrome drew wrong, by comparing two captures. With nine pages open it scrambled one exposure in 5,475. `node refix.mjs 776` takes a frame again.
- `python3 review.py FILM` measures cuts against the plan, jumps that were not planned, and flashes per second.
- `python3 listen.py` says how far each sound stands above the score where it falls, for a mix nobody has heard yet.
- `node sheet.mjs tag b12.5 b18 7.2 && ./tile.sh tag` makes a contact sheet, by bar or by second.
- `tools/` measures a music take: tempo, metre, level and chord by bar, and how far each beat is off the grid. The numbers in `score.py` came from there.
