# Carpet Burn: Schmutz Grand Prix

A racing game seen from a vacuum cleaner. Eight houses, 35 machines in five classes, four kinds of job, 66 fridge magnets.

Open `index.html` from any static server. There is no build step: plain ES modules, and three.js bundled in `vendor/`. The `modulepreload` links in `index.html` list every module the menu needs, so a new import in `src/` needs a new line there. Houses load when they are picked.

## Rules

A race is two laps, three in the two fastest classes. The picker also offers one lap or double. Laps join up through a passage with a rubber curtain at each end, and the house gets worse every time round: lamps fail, sleeping cats wake, the plane hits weather.

Four jobs make up the 1,000 marks behind the grade:

| Job | Marks | Full marks for |
|---|---|---|
| Floor | 400 | Dust lifted and crumbs eaten, against a target |
| Clock | 200 | Finishing under par |
| Place | 150 | Winning |
| House | 250 | Keeping the damage inside wear and tear |

The targets are on the picker before you start, the display shows the grade you are on course for, and the receipt lists every lost mark by cause. Prize money is separate and buys no marks.

Three other jobs give medals instead of a letter:

| Job | What it is |
|---|---|
| Blown Fuse | Whoever is last when the fuse goes is unplugged |
| Insurance Job | Ninety seconds to break as much as you can |
| Night Off | You against the recording of your own best run |

| Key | Does |
|---|---|
| WASD or arrows | Drive |
| Space | Hold in a corner to drift and build static; let go for a boost that zaps anyone close |
| Shift | Turbo, which burns the dust bin |
| E | Sneeze the bin out behind you, or spit out a sock |
| C, R, M, Esc | View, reset, mute, pause |

Gamepads and touch work too.

## Career

You start with Gladys, a bag upright from the attic, and race five other machines of the same class, always. Three podiums in three different houses open the next class and hand you its plainest machine. The rest are bought with prize money. Win all eight houses in a class for its trophy.

| Class | Machines |
|---|---|
| Hand-me-downs | Push sweepers, bag uprights, a tin shop vac |
| Mains power | Canisters, shampooers and uprights on a cord |
| Cyclonic | Bagless uprights |
| Robots | No handle, no human |
| Prototypes | Should not be in a house |

Each machine takes six upgrades in three grades: motor, belt, wheels, brush roll, bag and bumper. The bumper is the one you can see.

Fridge magnets are the achievements. Each pays once, and the number you have opens pots of paint for any machine.

Rivals make mistakes. They drift wide, get stuck on crumbs, stop to look at things, and settle into a place ahead of or behind you instead of driving a perfect line. `src/drivers.js` holds those numbers. Three settings on the house picker set how hard they try and what beating them is worth: Sunday drivers add nothing, House rules add 20 marks and 20% pay, Deep clean adds 50 marks and 35% pay, and six magnets only count there. The numbers are `RIVALS` in the same file. A Blown Fuse takes the pay but has no marks; the other two jobs have no rivals. A run of bad results quietly eases them, and winning by a wide margin makes them drive harder next time.

## Where things are

| File | Holds |
|---|---|
| `src/machines.js` | Classes, machines, upgrades and what each one does to the driving |
| `src/career.js` | The save: cash, garage, podiums, trophies |
| `src/drivers.js` | How rivals think, slip up and pace themselves |
| `src/levels.js` | Five of the houses: rooms, bends, furniture, dirt, light, what changes each lap |
| `src/houses/` | The other three, each with its own walls, scenery, props and sounds, fetched when first asked for |
| `src/score.js`, `src/balance.js` | The four jobs, grades and medals; the measured numbers behind the targets |
| `src/physics.js`, `src/bodies.js` | Machines against machines; each machine's outline and weight, taken from its model |
| `src/turns.js`, `src/hatch.js`, `src/ghost.js` | What gets worse on each lap; the lap curtain; recordings of a run |
| `src/track.js` | Track space (metres along, right, up), bends, stairs, loops, the geometry builder |
| `src/house.js`, `src/carpet.js` | Walls, windows and lamps; the pile shader and the dirt map it reads |
| `src/props.js`, `src/glow.js` | Furniture, breakages, loose dirt; the light lamps, candles, screens and jellyfish give off |
| `src/vac.js`, `src/race.js` | The machines and how they drive; the race, scoring, camera |
| `src/stage.js`, `src/post.js`, `src/fx.js` | Lighting, route finding; ambient occlusion, blur, bloom, grade; dust and sparks |
| `src/targets.js`, `src/verdict.js` | The targets on the picker; the results card and the receipt |
| `src/magnets.js`, `src/fridge.js`, `src/finish.js` | The 66 magnets and their conditions; the fridge door; paint |
| `src/main.js`, `src/ui.js`, `src/garage.js`, `src/audio.js`, `src/input.js` | Everything around the race |

### How things collide

A machine is a chain of circles fitted to its model, from nose to tail, so a long upright cannot sit inside a robot. Contact changes speed and spin by mass and by where the blow lands, and overlap is taken out in the same step. Furniture has a weight, a grip and a tipping point (`BODY` in `levels.js`): light things fly, tall things topple and can land on somebody, heavy things grind along and scrape the floor, and some come apart.

### Balance

`src/balance.js` is generated. A driving robot runs every house in every class, and the file keeps its time, cleaning and damage as one row per house and one per class. Par, targets and deposits are multiples of those, so the same driving earns about the same grade in any house. Measure again after changing a house or how machines drive; a house with no row gets average numbers.

### Adding a house

Add a card to `CARDS` and an import to `FETCH` in `src/houses/index.js`, then export an object from the house's own file:

| Key | Holds |
|---|---|
| `level` | Rooms, carpet, light and `turns`, as in `levels.js` |
| `props`, `schmutz` | Furniture and crumbs only this house has |
| `shells`, `build`, `tick` | Rooms that are not boxes, scenery, and anything that moves |
| `glow`, `light`, `pics`, `paper`, `picture`, `pattern` | Lit parts of models, lamps, screens, wallpaper, posters, carpet |
| `sounds`, `hits`, `quake` | Files to load, the noise a prop makes when hit, the noise of a jolt |

### Adding a machine

Models face +Z with the origin on the floor under the middle of the cleaning head. Each needs `assets/vac/<id>.glb` (up to 30,000 triangles, 1 MB), `assets/vac/lo/<id>.glb` for rivals (8,000, 260 KB) and `assets/thumbs/v_<id>.webp`, then a line in `VACS`:

| Field | Means |
|---|---|
| `r`, `hw` | Radius used for steering round it; half the width of the mouth, in metres |
| `cam` | The on-board eye: up, forward, tilt in degrees |
| `nose` | Where the front edge is, for the bumper |
| `hinge` | What the body folds about to get under furniture: height, depth, degrees. Leave out for a rigid machine |
| `low` | Where the on-board eye goes under low furniture, if the usual place is too high |
| `glow` | Lights on it: shape, place, size, colour, strength (`src/vac.js`) |

### Loading

The title appears over a still from `assets/still/`, and the live house comes in behind it. `src/assets.js` fetches whatever the next race needs as soon as you choose it, and the rest only when the line is idle. `files` in `assets/manifest.json` lists each file's size in KB for the loading bar, so update it when a model or picture changes.

### URL parameters for testing

`?house=shag|nana|nap|hotel|smart|casino|bowl|jet`, `&vac=orbit`, `&auto` (drives itself), `&lite` (phone quality), `&mute`, `&unlock` (every class open and a full wallet, without touching the save), `&check` (full shader error messages, which are off because reading them stalls the page). `#dev` exposes the game's objects on `window`.

## Credits

Vacuums, upgrades, trophies, furniture and dirt were generated with Thrixel, music and most sounds with ElevenLabs. three.js (MIT) and N8AO (CC0). Type: Archivo, DSEG and Departure Mono, all under the SIL Open Font License 1.1.
