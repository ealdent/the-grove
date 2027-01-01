// Compile the native host first, then run: node --import tsx agent/series.ts <new-output-directory>
import { mkdir, open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bloodEngine } from '../native/engine.ts'
import { BASES, DEPOTS } from '../shared/map.ts'
import { TICK_RATE, type Command, type State, type Team } from '../shared/types.ts'
import { Commander } from './commander.ts'
import { Orders } from './orders.ts'

interface Opening {
  name: string
  first: 'buggy' | 'tank' | 'truck'
  trucks: number
  scoutsAt: number
  tanksAt: number
  raid: 'buggy' | 'tank' | 'none'
}

// Rotate the same five openings through both seats. Each matchup is unique.
// Timings are simulation seconds, including any time spent defending at home.
const plans: Opening[] = [
  { name: 'Spearhead', first: 'tank', trucks: 3, scoutsAt: 4, tanksAt: 0, raid: 'none' },
  { name: 'Supply raid', first: 'buggy', trucks: 4, scoutsAt: 4, tanksAt: 15, raid: 'buggy' },
  { name: 'Heavy reserve', first: 'truck', trucks: 4, scoutsAt: 0, tanksAt: 22, raid: 'buggy' },
  { name: 'Split front', first: 'tank', trucks: 3, scoutsAt: 9, tanksAt: 7, raid: 'tank' },
  { name: 'Rolling barrage', first: 'truck', trucks: 3, scoutsAt: 21, tanksAt: 17, raid: 'none' }
]
const teams = [0, 1] as const
type Decision = { tick: number; team: Team; source: string; command: Command }

function player(team: Team, plan: Opening) {
  const tactics = new Commander()
  const orders = new Orders()
  const arm = (rule: Parameters<Orders['arm']>[0]) => {
    const error = orders.arm(rule)
    if (error) throw Error(error)
  }
  const enemy = 1 - team
  const sign = team === 0 ? -1 : 1
  const front = { x: BASES[enemy].x + sign * 4, z: BASES[enemy].z - sign * 4 }
  const depot = { x: DEPOTS[enemy].x + sign * 6, z: DEPOTS[enemy].z }
  arm({ name: 'first-build', when: { after: 0 }, then: { type: 'build', kind: plan.first } })
  arm({ name: 'economy', when: { below: plan.trucks }, then: { type: 'build', kind: 'truck' }, repeat: true })
  arm({ name: 'armor', when: { after: 0 }, then: { type: 'build', kind: 'tank' }, repeat: true })
  for (const ids of ['buggy', 'tank'] as const) {
    const after = ids === 'buggy' ? plan.scoutsAt : plan.tanksAt
    const objective = plan.raid === ids ? depot : front
    arm({ name: 'open-' + ids, when: { after, idle: true }, then: { type: 'advance', ids, ...objective } })
  }
  arm({ name: 'reinforce', when: { after: Math.max(plan.scoutsAt, plan.tanksAt), idle: true },
    then: { type: 'advance', ids: 'army', ...front }, repeat: true })

  // Commander evaluates focus fire and intercepts every half-second. The same
  // 20 Hz standing orders as the manual agent handle production and movement.
  return (s: State): Decision[] => {
    const decisions: Decision[] = []
    const engaged = new Set<number>()
    for (const command of tactics.decide(s, team)) {
      if (command.type !== 'attack') continue
      command.ids.forEach(id => engaged.add(id))
      decisions.push({ tick: s.tick, team, source: 'targeting', command })
    }
    for (const { name, command } of orders.step(s, team)) {
      if ('ids' in command) {
        command.ids = command.ids.filter(id => !engaged.has(id))
        if (!command.ids.length) continue
      }
      decisions.push({ tick: s.tick, team, source: name, command })
    }
    return decisions
  }
}

async function record(dir: string, number: number, openings: [Opening, Opening]) {
  const file = 'match-' + number + '.jsonl'
  const replay = await open(join(dir, file), 'wx')
  const rejected: string[] = []
  const engine = bloodEngine((team, error) => rejected.push(team + ': ' + error))
  const agents = teams.map(team => player(team, openings[team]))
  const decisions: Decision[] = []
  try {
    let s = (await engine.ready)!
    for (;;) {
      if (rejected.length) throw Error(rejected.join(', '))
      await replay.writeFile(JSON.stringify(s) + '\n')
      if (s.winner !== null) {
        const { tick, winner, players } = s
        console.log({ number, tick, winner, kills: players.map(p => p.kills) })
        return { number, file, openings, tick, winner, players, decisions }
      }
      if (s.tick >= TICK_RATE * 600) throw Error('Match exceeded ten minutes without a winner.')
      // Decide from the exact same public snapshot, then deliver both sets
      // of ordinary commands to the Blood LAN engine before advancing time.
      for (const d of agents.flatMap(decide => decide(s))) {
        const error = engine.command(d.team, d.command)
        if (error) throw Error(error)
        decisions.push(d)
      }
      s = await engine.step()
    }
  } finally {
    engine.close?.()
    await replay.close()
  }
}

const dir = process.argv[2]
if (!dir) throw Error('Specify the destination directory for the recordings.')
await mkdir(dir, { recursive: true })
const matches = []
for (const [i, blue] of plans.entries()) {
  matches.push(await record(dir, i + 1, [blue, plans[(i + 2) % plans.length]]))
}
await writeFile(join(dir, 'series.json'), JSON.stringify({
  engine: 'Blood / Systole', tickRate: TICK_RATE, teams: ['Blue', 'Red'], matches
}, null, 2) + '\n', { flag: 'wx' })
