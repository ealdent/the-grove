import type { Arc, Point } from './types.ts'

export const MULTIPLIER = { front: 0.5, side: 1, rear: 2 } as const

/** Direction from target to the incoming projectile, relative to hull (not turret). */
export function impactArc(target: Point & { heading: number }, incoming: Point): Arc {
  const dx = incoming.x - target.x, dz = incoming.z - target.z
  const dot = (Math.sin(target.heading) * dx + Math.cos(target.heading) * dz) / (Math.hypot(dx, dz) || 1)
  if (dot >= Math.SQRT1_2 - 1e-9) return 'front'
  if (dot < -Math.SQRT1_2 - 1e-9) return 'rear'
  return 'side'
}
