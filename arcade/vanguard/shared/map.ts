import type { Circle } from './types.ts'

export const SIZE = 100
export const BASES = [{ x: 14, z: 86 }, { x: 86, z: 14 }]
export const DEPOTS: Circle[] = [{ x: 11, z: 57, r: 3.2 }, { x: 89, z: 43, r: 3.2 }]

const outcrops = [
  { x: 24, z: 57, r: 4.4 }, { x: 27, z: 61, r: 2.3 },
  { x: 46, z: 81, r: 4.8 }, { x: 50, z: 79, r: 2.5 },
  { x: 41, z: 43, r: 4.4 }, { x: 37, z: 41, r: 2.5 },
  { x: 17, z: 24, r: 5.8 }, { x: 19, z: 19, r: 3.7 },
  { x: 8, z: 34, r: 2.8 }, { x: 65, z: 91, r: 2.6 }
]
export const ROCKS: Circle[] = [
  ...outcrops,
  ...outcrops.map(({ x, z, r }) => ({ x: SIZE - x, z: SIZE - z, r }))
]
