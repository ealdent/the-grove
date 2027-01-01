// What a race is worth, and why. Four jobs, each with a target you can read before you start and a reason for every mark you did not get.
import { clamp, fmtTime, money } from './util.js';
import { CLASS, HOUSE } from './balance.js';

export const CLASSES = [['A+++', 915], ['A++', 835], ['A+', 745], ['A', 645], ['B', 530], ['C', 410], ['D', 0]];
export const grade = p => CLASSES.findIndex(c => p >= c[1]);
export const MAX = { floor: 400, clock: 200, place: 150, house: 250 };
const PLACE = [150, 120, 92, 66, 42, 20], NTH = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
export const SLOW = .8, FREE = .05; // the clock runs out at par plus 80 per cent, so a first try still gets something; the first 5 per cent of the deposit is wear and tear
export const nth = n => NTH[n - 1] || '';

// ---------- what is asked of you. L: the house, C: the class, n: which class that is (0 to 4)
// how often round, by `len`: one pass, the usual, the long way. The two quick classes go round once more
export const lapsOf = (len, n) => len === 0 ? 1 : (n > 2 ? 3 : 2) * (len === 2 ? 2 : 1);
// how the goals sit against what a good driver manages: as much dust, a few more crumbs than come by themselves, and a deposit about three times the damage
const GOAL = { time: 1, dust: 1, crumbs: 1.03, bill: 3.2 }, SPARE = 120; // and room for one bad moment a lap, which matters where nothing is worth much
export const FUSE = [24, 15], CASH = 90; // seconds to the first blown fuse and between the rest; seconds to break things for money
const MEANT = 1.25; // gold for the ninety seconds, against what a good driver gets at the first go
export const MEDAL = { cash: [.38, .66, 1], ghost: [1.25, 1.05, .9] };
export function terms(L, C, n, { mode = 'race', len = 1 } = {}) { const H = HOUSE[L.id] || { time: 64, dust: .7, crumbs: 1.1, bill: 1500, raid: 5500 }, K = CLASS[n], laps = mode === 'race' || mode === 'ghost' ? lapsOf(len, n) : 99, N = mode === 'fuse' || mode === 'cash' ? 4 : laps, g = k => H[k] * K[k] * GOAL[k], more = 1 + (N - 1) * .55, par = Math.round(g('time') * N);
  return { laps, N, par, held: Math.round((g('bill') + SPARE * GOAL.bill) * (1 + (N - 1) * .35) / 50) * 50, dust: g('dust') * more, crumbs: g('crumbs') * more, cash: MEDAL.cash.map(k => Math.round(H.raid * K.bill * MEANT * k / 50) * 50), ghost: MEDAL.ghost.map(k => par * k) }; }

// x: { dust, crumbs (0..1 of the target), time, par, place, bill, held }
export function jobs(x) { const f = clamp(.45 * clamp(x.dust) + .55 * clamp(x.crumbs)), over = Math.max(0, x.bill - x.held * FREE); return [
  { id: 'floor', label: 'Floor', got: Math.round(MAX.floor * f), max: MAX.floor, value: Math.floor(f * 100) + '% clean', full: '100% clean', num: Math.floor(f * 100), at: 100, per: MAX.floor / 100 },
  { id: 'clock', label: 'Clock', got: Math.round(MAX.clock * clamp(1 - (x.time - x.par) / (x.par * SLOW))), max: MAX.clock, value: fmtTime(x.time), full: 'under ' + fmtTime(x.par), num: x.time, at: x.par, per: MAX.clock / (x.par * SLOW) },
  { id: 'place', label: 'Place', got: PLACE[x.place - 1] || 0, max: MAX.place, value: nth(x.place), full: '1st', num: x.place, at: 1, steps: PLACE },
  { id: 'house', label: 'House', got: Math.round(MAX.house * clamp(1 - over / (x.held * (1 - FREE)))), max: MAX.house, value: money(x.bill) + ' of damage', full: 'under ' + money(Math.floor(x.held * FREE / 5) * 5), num: Math.round(x.bill), at: Math.floor(x.held * FREE), per: MAX.house / (x.held * (1 - FREE)) }]; }

// every mark that is missing, by name. Whole marks that add up
export function losses(J, x, ledger) { const by = Object.fromEntries(J.map(j => [j.id, j.max - j.got])), out = []; const split = (pts, parts) => { const sum = parts.reduce((a, p) => a + p.w, 0); if (!pts || !sum) return; let left = pts; const L = parts.map(p => { const v = pts * p.w / sum, n = Math.floor(v); left -= n; return { p, n, r: v - n }; }).sort((a, b) => b.r - a.r); for (const l of L) { if (left > 0) { l.n++; left--; } if (l.n) out.push({ job: l.p.job, label: l.p.label, pts: l.n, n: l.p.n || 1 }); } };
  split(by.floor, [{ job: 'floor', label: 'Dust left in the carpet', w: .45 * (1 - clamp(x.dust)) }, { job: 'floor', label: 'Crumbs you drove past', w: .55 * (1 - clamp(x.crumbs)) }]);
  split(by.clock, [{ job: 'clock', label: `${Math.max(.1, x.time - x.par).toFixed(1)} s over`, w: 1 }]); split(by.place, [{ job: 'place', label: `Finished ${nth(x.place)}`, w: 1 }]);
  split(by.house, ledger.filter(e => e.amt - e.back > .5).map(e => ({ job: 'house', label: e.label, n: e.n, w: e.amt - e.back })).concat(ledger.length ? [] : [{ job: 'house', label: 'Damage', w: 1 }])); return out.sort((a, b) => b.pts - a.pts); }
export const next = total => { const k = grade(total); return k > 0 ? { cls: CLASSES[k - 1][0], need: CLASSES[k - 1][1] - total } : null; };
