# Vanguard

A 1v1 real-time strategy game on Dust Basin. Destroy the opposing Command Center while protecting your supply route. The map is fully visible. Rocks interrupt fire and force vehicles to find another path.

## Native game and LAN agents

The [native edition](native/README.md) runs in [Systole 0.2.0](https://github.com/gensprite-org/systole/tree/v0.2.0) with Blood 0.0.23. The browser edition remains playable on Pages. Either client can play on a LAN against a human, the built-in autonomous commander or [an external agent](agent/README.md).

From `arcade/vanguard`, run `npm ci` once. Run these commands in separate terminals on the host.

```sh
npm run lan
npm run native
```

Choose **LAN Play → Create Room** in the game. The launcher prints a command for the agent. For example, if the room is ABCD and the agent is on the host, run the following in a third terminal.

```sh
npm run agent -- "http://127.0.0.1:5173/?room=ABCD"
```

For another computer, substitute the host’s Vite **Network** address. The agent needs Node.js 22.12+ and `npm ci` in its own checkout. Add `--stdio` to let another program read observations and issue orders over JSON lines. Agent clients work with both LAN servers. Pages rooms are local to a browser profile.

## Browser play

- [Open the unlisted arcade build](https://ealdent.github.io/the-grove/arcade/vanguard/) in a browser with WebGL 2. Choose **Solo skirmish** for an AI opponent. Recruit, Veteran and Commander use the same economy as the human player.
- For two players on the static site, open the game twice in the same browser profile. Choose **Create room** in the first tab and enter the four-character code under **Join room** in the second. Both tabs must support SharedWorker and share the same origin and storage partition.
- To play on two computers on a LAN, start one host as described below. Both players must open that host’s game URL. The shared room code works only on that host.

### LAN host

Use Node.js 22.12 or newer in the repository checkout.

```sh
cd arcade/vanguard
npm ci
npm run dev
```

This runs the TypeScript simulation. To run the Blood simulation instead, use `npm run lan` in place of `npm run dev`. Open `http://localhost:5173/` on the host. Give the second player the Vite **Network** URL for your LAN. The host serves the client on port 5173 and forwards `/ws` to the Node server on loopback port 8787. Use Ctrl+C to stop both. Use this development setup on a trusted network.

Blue creates the room and Red joins it. The battle starts when both players connect. Opening the match menu pauses solo play. Multiplayer continues while either player has the menu open. Both players must request a rematch to restart. Leaving a room ends it.

## Orders and armor

| Input | Action |
| --- | --- |
| Click or drag | Select a unit or a group. Shift changes the selection. Double-click selects the same vehicle type. |
| Right-click ground or enemy | Move or focus fire. Vehicles can fire while moving. |
| F then click / X | Advance and stop for enemies / hold position |
| Space / G | Select and center the base / select combat vehicles |
| Q / E / R at the base | Queue a heavy tank (300), recon buggy (150) or supply truck (200). Click a queued order to refund it. |
| T | Resume supply runs for selected trucks. Each delivery earns 100 supplies. |
| Ctrl + number / number | Store or recall a group, 1 through 9 |
| WASD / middle drag / wheel | Pan / drag the view / zoom |
| Minimap | Click or drag to move the camera. Right-click to issue an order. |
| F1 / Esc | Field manual / match menu or cancel targeting |

On touchscreens, tap to select, then tap a destination or enemy. Drag to pan and pinch to zoom. Use the box tool for group selection.

The green arrow on a selected tank marks its hull facing. Incoming rounds within 45° of the front deal half damage and flash blue. Side hits through 135° deal normal damage and flash yellow. Rear hits deal double damage and flash red. Move a buggy past a tank and turn back to attack while its hull still faces away.

The native game uses Alt + drag for camera movement and / for the field manual. Production shortcuts work without selecting the base.

## Development

```sh
npm test
npm run build
```

The build type-checks the game and generates the root `index.html` and `game/` bundles. Commit both along with source edits for Pages. Serve these over HTTP, keeping `client/media/` in place. Set `VITE_ROOM_SERVER` at build time to use a separately hosted WebSocket endpoint in place of the static browser worker.

- `native/src/` contains the Blood game. `native/engine.ts` connects the compiled host to rooms, and `native/play.ts` launches the native player.
- `agent/` contains the LAN commander and JSON lines client.
- `shared/` owns the fixed 20 Hz simulation, armor, unit stats, AI, navigation, room lifecycle and message types.
- `server/index.ts` runs the WebSocket authority. Clients send orders. The host resolves hits, production and victory.
- `client/local.ts` runs that same authority in the shared browser worker for the static build.
- `client/` contains the Three.js renderer, procedural assets, effects, input, audio and HUD. The GLB loader is optional.
- `tests/` covers gameplay, armor boundaries and the two-player protocol.

The title illustration was generated with OpenAI ImageGen and the original instrumental score with Sound. Three.js and font licenses appear in [NOTICES.txt](NOTICES.txt).
