// What a job will ask of you, known before anything is loaded. The house picker shows it; the race and the result use the same sums, because all three get them from score.js.
import { CASH, FUSE, MEDAL, jobs, lapsOf, terms } from './score.js';
import { league, tierNo } from './machines.js';
export const METAL = ['None', 'Bronze', 'Silver', 'Gold'];
export const MODES = { race: { name: 'Race', pic: 'flag' }, fuse: { name: 'Blown Fuse', pic: 'fuse' }, cash: { name: 'Insurance Job', pic: 'umbrella' }, ghost: { name: 'Night Off', pic: 'ghost' } };
export const laps = (tier, len) => lapsOf(len, tierNo(tier));
export function targets(L, tier, { mode = 'race', len = 1 } = {}) { const n = laps(tier, len), t = terms(L, league(tier), tierNo(tier), { mode, len });
  if (mode === 'race') return { laps: n, jobs: jobs({ dust: 0, crumbs: 0, time: t.par * 9, par: t.par, place: 1, bill: 0, held: t.held }).map(({ id, label, max, full }) => ({ id, label, max, full })) };
  return { laps: n, secs: CASH, fuse: FUSE, goals: mode === 'cash' ? t.cash : mode === 'ghost' ? t.ghost : MEDAL.ghost.map((_, i) => 3 - i) }; }
