# Play a Vanguard LAN match

From `arcade/vanguard` with Node 22.12+ and `npm ci` installed, give the agent the **LAN host URL and room code**. Create the room in the native game or on the host’s game page first, then replace the example address and code.

```sh
npm run -s agent -- http://192.168.1.5:5173 ABCD
```

A single invite URL works too. Quote it so the shell passes the question mark through.

```sh
npm run -s agent -- "http://192.168.1.5:5173/?room=ABCD"
```

This joins as Red and starts playing immediately. The built-in commander runs locally without an API key. It raids the opposing depot, expands its truck fleet, defends supply lines, builds armor and chooses targets by range, line of fire and facing. It reports progress every 15 game seconds and accepts a rematch if the opponent requests one. Use `--once` to exit on the first result.

To have the agent create the room as Blue on the host machine, run the following and give the printed `code` to the other player.

```sh
npm run -s agent -- ws://127.0.0.1:8787/ws --create
```

The host must run a [LAN server](../README.md#lan-host). The browser’s HTTP(S) address connects to `/ws` on that host. Direct `ws://` and `wss://` endpoints also work. A room created on the static arcade site lives in that browser and has no LAN address.

## Give an external agent control

Start **one persistent process** with stdin and stdout piped. Keep stdin open for the whole game. Both joining by code and `--create` support `--stdio`.

```sh
npm run -s agent -- http://192.168.1.5:5173 ABCD --stdio
```

1. Read one JSON object per stdout line. Wait for `room` with your assigned `team` (0 Blue, 1 Red), then `start` with the initial observation. The objective is to destroy the enemy `hq`.
2. Write one JSON object per stdin line and flush. Request `map` once. Use `observe` whenever you need an updated view. Both `start` and `observe` include `team`, `tick`, `winner`, `players` indexed by team, and all `units`. Use actual unit IDs from that match.
3. Send orders and keep reading output. `sent` reports dispatch at the last observed tick. The server can still return an asynchronous `error` with a message. Verify outcomes from a later observation. The game keeps running at 20 ticks per second between requests.
4. On `result`, compare `winner` to `team`. Both players must vote `rematch` for a new `start`. Discard old unit IDs at each start. A `left` event, closing stdin or sending `leave` ends the session and dissolves the room.

| Input line | Effect |
| --- | --- |
| `{"type":"map"}` | Map size, bases, depots, rocks, armor, stats and limits |
| `{"type":"observe"}` | Latest positions, HP, targets, orders, supplies and production |
| `{"type":"state"}` | Full server snapshot under `state`, including projectiles and this tick’s events |
| `{"type":"build","kind":"truck"}` | Queue a truck, buggy or tank if affordable |
| `{"type":"cancel","index":0}` | Refund the first order in the production queue |
| `{"type":"move","ids":[2,3],"x":40,"z":55}` | Drive to a point and fire on the way |
| `{"type":"advance","ids":[2,3],"x":82,"z":18}` | Advance in formation, stopping to fight |
| `{"type":"attack","ids":[2,3],"target":7}` | Pursue and focus fire on an enemy |
| `{"type":"stop","ids":[2,3]}` | Hold position |
| `{"type":"harvest","ids":[6]}` | Resume automatic truck deliveries |
| `{"type":"auto","enabled":true}` | Enable the built-in commander. Send `false` to take back control |
| `{"type":"rematch"}` | Vote for a new battle after the result |
| `{"type":"leave"}` | Disconnect |

Coordinates are world units from 0 to 100. Heading is in radians, with zero along +Z and π/2 along +X. Vehicles take half damage from the front and double from the rear. New trucks harvest automatically. Each delivery earns 100 supplies. See [wire types](../shared/types.ts) for the exact state and order fields.

Run `npx tsx --test agent/*.node.ts` to exercise autonomous matches and the subprocess protocol over loopback WebSockets.
