# Carpet Burn: Schmutz Grand Prix

A racing game seen from a vacuum cleaner. Five houses, 35 machines in five classes, one carpet each.

Open `index.html` from any static server. There is no build step: plain ES modules, and three.js bundled in `vendor/`.

## Rules

Each run is graded out of 1,000: clean (400), time and place (350), house care (250). The pay for a race goes by place, with more for clean carpet and an unbroken house. Breakages are billed.

| Key | Does |
|---|---|
| WASD or arrows | Drive |
| Space | Hold in a corner to drift and build static; let go for a boost that zaps anyone close |
| Shift | Turbo, which burns the dust bin |
| E | Sneeze the bin out behind you, or spit out a sock |
| C, R, M, Esc | View, reset, mute, pause |

Gamepads and touch work too.

## Career

You start with Gladys, a bag upright from the attic, and race five other machines of the same class, always. Three podiums in three different houses open the next class and hand you its plainest machine. The rest are bought with prize money. Win all five houses in a class for its trophy.

| Class | Machines |
|---|---|
| Hand-me-downs | Push sweepers, bag uprights, a tin shop vac |
| Mains power | Canisters, shampooers and uprights on a cord |
| Cyclonic | Bagless uprights |
| Robots | No handle, no human |
| Prototypes | Should not be in a house |

Each machine takes six upgrades in three grades: motor, belt, wheels, brush roll, bag and bumper. The bumper is the one you can see.

Rivals make mistakes. They drift wide, get stuck on crumbs, stop to look at things, and settle into a place ahead of or behind you instead of driving a perfect line. `src/drivers.js` holds those numbers. Three settings on the house picker set how hard they try, and a run of bad results quietly eases them.

## Where things are

| File | Holds |
|---|---|
| `src/machines.js` | Classes, machines, upgrades and what each one does to the driving |
| `src/career.js` | The save: cash, garage, podiums, trophies |
| `src/drivers.js` | How rivals think, slip up and pace themselves |
| `src/levels.js` | The houses: rooms, bends, furniture, dirt, light, par |
| `src/track.js` | Track space (metres along, right, up), bends, stairs, loops, the geometry builder |
| `src/house.js`, `src/carpet.js` | Walls, windows and lamps; the pile shader and the dirt map it reads |
| `src/props.js`, `src/glow.js` | Furniture, breakages, loose dirt; the light lamps, candles, screens and jellyfish give off |
| `src/vac.js`, `src/race.js` | The machines and how they drive; the race, scoring, camera |
| `src/stage.js`, `src/post.js`, `src/fx.js` | Lighting, route finding; ambient occlusion, blur, bloom, grade; dust and sparks |
| `src/main.js`, `src/ui.js`, `src/garage.js`, `src/audio.js`, `src/input.js` | Everything around the race |

### Adding a machine

Models face +Z with the origin on the floor under the middle of the cleaning head. Each needs `assets/vac/<id>.glb` (up to 30,000 triangles, 1 MB), `assets/vac/lo/<id>.glb` for rivals (8,000, 260 KB) and `assets/thumbs/v_<id>.webp`, then a line in `VACS`:

| Field | Means |
|---|---|
| `r`, `hw` | Collision radius; half the width of the mouth, in metres |
| `cam` | The on-board eye: up, forward, tilt in degrees |
| `nose` | Where the front edge is, for the bumper |
| `hinge` | What the body folds about to get under furniture: height, depth, degrees. Leave out for a rigid machine |
| `low` | Where the on-board eye goes under low furniture, if the usual place is too high |
| `glow` | Lights on it: shape, place, size, colour, strength (`src/vac.js`) |

### Loading

The title appears over a still from `assets/still/`, and the live house comes in behind it. `src/assets.js` fetches whatever the next race needs as soon as you choose it, and the rest only when the line is idle. `files` in `assets/manifest.json` lists each file's size in KB for the loading bar, so update it when a model or picture changes.

### URL parameters for testing

`?house=shag|nana|nap|hotel|smart`, `&vac=orbit`, `&auto` (drives itself), `&lite` (phone quality), `&mute`, `&unlock` (every class open and a full wallet, without touching the save), `&check` (full shader error messages, which are off because reading them stalls the page). `#dev` exposes the game's objects on `window`.

## Credits

Vacuums, upgrades, trophies, furniture and dirt were generated with Thrixel, music and most sounds with ElevenLabs. three.js (MIT) and N8AO (CC0). Type: Archivo, DSEG and Departure Mono, all under the SIL Open Font License 1.1.
