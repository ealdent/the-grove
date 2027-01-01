export type Team = 0 | 1
export type Vehicle = 'tank' | 'buggy' | 'truck'
export type Kind = Vehicle | 'hq'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Arc = 'front' | 'side' | 'rear'
export interface Point { x: number; z: number }
export interface Circle extends Point { r: number }

export const TICK_RATE = 20
export const UNIT_CAP = 30
export const QUEUE_CAP = 6
export const validFacing = (value: unknown) => value == null || (typeof value === 'number' && Math.abs(value) <= Math.PI)
// Seconds, world units and hit points. Heading zero looks along +Z.
export const STATS = {
  hq:    { name: 'Command Center', hp: 1600, r: 3.6,  cost: 0,   build: 0, speed: 0,   range: 0,  damage: 0,  reload: 0 },
  tank:  { name: 'Heavy Tank',     hp: 330,  r: 1.15, cost: 300, build: 7, speed: 5,   range: 16, damage: 51, reload: 1.7 },
  buggy: { name: 'Recon Buggy',    hp: 120,  r: 0.8,  cost: 150, build: 4, speed: 9.5, range: 12, damage: 7,  reload: 0.3 },
  truck: { name: 'Supply Truck',   hp: 170,  r: 1,    cost: 200, build: 5, speed: 6,   range: 0,  damage: 0,  reload: 0 }
} as const

export interface Unit extends Point {
  id: number
  team: Team
  kind: Kind
  hp: number
  heading: number
  turret: number // absolute radians
  moving: boolean
  cargo: boolean
  order: 'idle' | 'move' | 'attack' | 'advance' | 'harvest' | 'hold'
  goal: Point | null
  target: number | null
}
export interface Production { kind: Vehicle; remaining: number }
export interface Player {
  supplies: number
  queue: Production[]
  kills: number
  delivered: number // supplies
}
export interface Projectile extends Point {
  id: number
  team: Team
  kind: 'tank' | 'buggy'
  target: number
}
export type GameEvent = Point & { team: Team; id: number } & (
  | { type: 'fire'; kind: 'tank' | 'buggy'; heading: number }
  | { type: 'hit'; arc: Arc | 'base'; damage: number }
  | { type: 'destroy'; kind: Kind }
  | { type: 'spawn'; kind: Vehicle }
  | { type: 'deposit' }
)
export interface State {
  tick: number
  units: Unit[]
  players: [Player, Player]
  projectiles: Projectile[]
  events: GameEvent[] // only the current tick
  winner: Team | null
}
export type Command =
  | { type: 'build'; kind: Vehicle }
  | { type: 'cancel'; index: number }
  | { type: 'move' | 'advance'; ids: number[]; x: number; z: number; facing?: number | null }
  | { type: 'attack'; ids: number[]; target: number }
  | { type: 'stop' | 'harvest'; ids: number[] }

export type ClientMessage =
  | { type: 'create' | 'rematch' | 'leave' }
  | { type: 'join'; code: string }
  | { type: 'command'; command: Command }

export type ServerMessage =
  | { type: 'room'; code: string; team: Team }
  | { type: 'start' | 'state'; state: State }
  | { type: 'rematch'; team: Team }
  | { type: 'left' }
  | { type: 'error'; message: string }
