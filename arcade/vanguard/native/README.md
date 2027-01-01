# Vanguard for Systole

Install [Systole 0.2.0 and Blood 0.0.23](https://github.com/gensprite-org/systole/tree/v0.2.0#getting-started) and Node.js 22.12 or newer. The Blood package and lockfile pin the compiler and engine. Commands below run from `arcade/vanguard`.

## Play

```sh
npm ci
npm run native
```

Choose a difficulty and press Enter for a solo game. Destroy the other command center. Trucks deliver 100 supplies per trip. Tanks take double damage from behind. Click Help or press / for controls.

### Battlefield controls

| Action | Input |
| --- | --- |
| Pan | Push the pointer to any screen edge. The gold strip shows the active direction. Move closer to the edge to pan faster, or use a corner to move diagonally. WASD, arrows, Alt-drag and minimap dragging also work. |
| Select | Click a vehicle or drag a box from open ground. Shift-click toggles a vehicle. Shift-drag adds to the selection. Double-click selects the same type. G selects all combat vehicles. |
| Move or attack | Drag a vehicle onto terrain or an enemy. Dragging a selected vehicle moves its whole group. Right-click on terrain, an enemy or the minimap also works. |
| Set facing | Press the right button at the destination, drag toward the direction the hulls should face, then release. Rings show the planned ranks. Vehicles turn on arrival. Escape cancels a drag. |
| Recall | Ctrl + 1–9 stores a group. Tap its number to recall it or double-tap to center the view. Space returns to headquarters. |

### Multiplayer

For LAN play, one computer runs `npm run lan`. Leave that terminal open. The server runs one compiled Blood game per active room. Vite shares the game page and WebSocket on port 5173. Use a trusted network.

| Player | How to connect |
| --- | --- |
| Native on the host | Run `npm run native`, choose LAN Play, then create a room or type a code. |
| Native on another computer | Run `npm run native -- http://192.168.1.5:5173` with the host's address. |
| Browser | Open that same address. Create or join a room. |
| Autonomous commander | Run `npm run agent -- http://192.168.1.5:5173 ABCD` with the host and room code. |
| External agent | Add `--stdio` and follow the [JSON lines reference](../agent/README.md). |

The native launcher prints a ready-to-run agent command when you create a room. Replace a loopback address with the host's LAN address for remote players. Both native and agent launchers also accept a single quoted URL such as `"http://192.168.1.5:5173/?room=ABCD"` or a WebSocket address such as `ws://127.0.0.1:8787/ws`. Pass `--create` after a host address to create a room immediately. When entering directly from the command line, leaving ends the session. Escape pauses solo play. A LAN match keeps running while either menu is open.

## Systole tools

With no Node launcher, Systole can run the solo game directly. From `arcade/vanguard/native`, try a deterministic run with the following commands.

```sh
blood pkg fetch --frozen
SYSTOLE_SOUND=off systole start . --session demo
systole input start --session demo
systole step --session demo
systole input tank --session demo
systole step 480 --session demo
systole get game.battle.players --session demo
systole shot /tmp/vanguard.png --session demo
systole stop --session demo
```

Run `systole export .` to make a standalone solo build for the current platform under `dist/`. Systole has no browser export. The existing Three.js client and static browser worker remain separate.

For automated LAN play with a local Systole session, launch `npm run native -- http://127.0.0.1:5173 --create --headless --session blue` from the parent directory. Inspect `game.view` and `game.battle` or send Systole input locally using `--session blue`. The launcher advances the clock. Remote agents use the room protocol.

## Implementation and tests

- The game, interface, opponents, camera, models, projectiles, combat and economy run in Blood. The local Systole scene ticks at 60 Hz and advances the rules every third tick. A dedicated server advances those rules directly at 20 Hz.
- The Node launcher exchanges snapshots and numbered orders with the local game. The host assigns teams and accepts only gameplay orders. Each room runs a private Systole process over standard input and output. Network clients cannot send Systole commands.
- `npm run test:native` runs the Blood tests and checks the compiled host, room cleanup and Systole pointer and keyboard controls. `npm test` tests the browser simulation, rooms and agent protocol. `npm run build` checks TypeScript and regenerates the browser bundle.
- The GLBs were baked from Vanguard's original desert and vehicles. To regenerate them, install `playwright-core` locally without saving it and run `node native/tools/export-meshes.mjs` with Chrome installed. The game itself has no Chrome dependency.
- The illustration and score are converted from the browser assets. The sound effects are original synthesized samples. The two fonts are packaged with their licenses in `assets/fonts`.
