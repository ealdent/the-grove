# Carpet Burn: Schmutz Grand Prix

A racing game seen from a vacuum cleaner. Five houses, nine machines, one carpet each.

Open `index.html` from any static server. There is no build step: plain ES modules, and three.js bundled in `vendor/`.

## Rules

Each run is graded out of 1,000: clean (400), time and place (350), house care (250). Breakages come out of a security deposit; sucking up the pieces earns part of it back. Finishing a house unlocks a machine.

| Key | Does |
|---|---|
| WASD or arrows | Drive |
| Space | Hold in a corner to drift and build static; let go for a boost that zaps anyone close |
| Shift | Turbo, which burns the dust bin |
| E | Sneeze the bin out behind you, or spit out a sock |
| C, R, M, Esc | View, reset, mute, pause |

Gamepads and touch work too.

## Where things are

| File | Holds |
|---|---|
| `src/levels.js` | The houses: rooms, bends, furniture, dirt, light, par |
| `src/track.js` | Track space (metres along, right, up), bends, stairs, loops, the geometry builder |
| `src/house.js`, `src/carpet.js` | Walls, windows and lamps; the pile shader and the dirt map it reads |
| `src/props.js`, `src/glow.js` | Furniture, breakages, loose dirt; the light lamps, candles, screens and jellyfish give off |
| `src/vac.js`, `src/race.js` | The machines and how they drive; rivals, scoring, camera |
| `src/stage.js`, `src/post.js`, `src/fx.js` | Lighting, route finding; ambient occlusion, blur, bloom, grade; dust and sparks |
| `src/main.js`, `src/ui.js`, `src/garage.js`, `src/audio.js`, `src/input.js` | Everything around the race |

URL parameters for testing: `?house=shag|nana|nap|hotel|smart`, `&vac=orbit`, `&auto` (drives itself), `&lite` (phone quality), `&mute`; `#dev` exposes the game's objects on `window`.

## Credits

Vacuums, furniture and dirt were generated with Thrixel, music and most sounds with ElevenLabs. three.js (MIT) and N8AO (CC0). Type: Archivo, DSEG and Departure Mono, all under the SIL Open Font License 1.1.
