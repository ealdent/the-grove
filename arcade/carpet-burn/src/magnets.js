// Sixty-six magnets for the fridge, and the one pair of eyes that watches for them.
// Nothing in here touches the page or the picture: the watcher is fed race events and answers with what was just earned.
//
// A magnet: id, pic (assets/magnets/<pic>.webp), g (group on the door), name, how, pay in $, and
//   ev   when to look: event names, 'poll' (four times a second), 'lap', 'end' (the result is in), 'save' (owning and fitting things)
//   n    how far along it is, a number or true/false, from (w: this race, d: the save, R: the result)
//   of   how many are needed (1 if left out). A magnet with `of` shows its progress on the fridge
//   sum  count this across all races instead of asking n
//   at, tier, mode   only in this house, this class, this job
//   hint shown instead of `how` while a secret one is missing
export const GROUPS = [['shag', 'Shag Nights'], ['nana', 'Nana’s Parlour'], ['nap', 'Nap Time'], ['hotel', 'Hotel Penumbra'], ['smart', 'Smart Home'], ['casino', 'The Lucky Sock'], ['bowl', 'Gutter Galaxy'], ['jet', 'Red-Eye 909'], ['class', 'Classes'], ['deep', 'Deep clean'], ['drive', 'Driving'], ['mischief', 'Mischief'], ['jobs', 'Other jobs'], ['stuff', 'The cupboard'], ['secret', 'Not telling']];
const clean = w => w.lapBill === 0 && !w.lapBroke;
export const MAGNETS = [
  // ---- three to a house
  { id: 'cheese', pic: 'fondue', g: 'shag', at: 'shag', name: 'Cheese Course', how: 'Break three fondue sets in one race at Shag Nights.', pay: 60, ev: 'smash', n: w => w.c('smash:fondue'), of: 3 },
  { id: 'lastdance', pic: 'mirrorball', g: 'shag', at: 'shag', name: 'Last Dance', how: 'Hit a mirror ball five times in one race at Shag Nights.', pay: 60, ev: 'shove', n: w => w.c('shove:discoball'), of: 5 },
  { id: 'filmnight', pic: 'popcorn', g: 'shag', at: 'shag', name: 'Film Night', how: 'Eat 600 pieces of popcorn at Shag Nights, over as many races as it takes.', pay: 90, ev: 'eat', sum: 'eat:popcorn', of: 600 },
  { id: 'donottouch', pic: 'poodle', g: 'nana', at: 'nana', mode: 'race', name: 'Do Not Touch', how: 'Finish a race at Nana’s Parlour without breaking a single thing. Scuffs are forgiven.', pay: 250, ev: 'end', n: w => !w.broke },
  { id: 'ninelives', pic: 'catnap', g: 'nana', at: 'nana', name: 'Nine Lives Each', how: 'Wake every cat at Nana’s Parlour in one race.', pay: 120, ev: 'cat', n: w => w.cats > 0 && w.cats >= w.catsOf },
  { id: 'time', pic: 'clock', g: 'nana', at: 'nana', name: 'Time, Gentlemen', how: 'Tip a grandfather clock onto a rival at Nana’s Parlour.', pay: 150, ev: 'tip', n: w => w.c('tipon:grandclock') },
  { id: 'barefoot', pic: 'bricks', g: 'nap', at: 'nap', name: 'Barefoot', how: 'Eat 80 toy bricks in one race at Nap Time.', pay: 80, ev: 'eat', n: w => w.c('eat:brick'), of: 80 },
  { id: 'planning', pic: 'castle', g: 'nap', at: 'nap', name: 'Planning Permission', how: 'Knock down five block castles in one race at Nap Time.', pay: 60, ev: 'smash', n: w => w.c('smash:blockcastle'), of: 5 },
  { id: 'asleep', pic: 'moon', g: 'nap', at: 'nap', name: 'Still Asleep', how: 'Drive a whole lap of Nap Time without one bump. Walls count.', pay: 200, ev: 'lap', n: w => w.lapHits === 0 },
  { id: 'ashes', pic: 'urn', g: 'hotel', at: 'hotel', name: 'Ashes to Ashes', how: 'Break great-uncle’s urn at Hotel Penumbra, then vacuum most of him up.', pay: 120, ev: 'refund', n: w => w.urn >= .45 },
  { id: 'knightfall', pic: 'helmet', g: 'hotel', at: 'hotel', name: 'Knight Fall', how: 'Tip over three suits of armour in one race at Hotel Penumbra.', pay: 100, ev: 'tip', n: w => w.c('tip:armor'), of: 3 },
  { id: 'eyecontact', pic: 'eye', g: 'hotel', at: 'hotel', name: 'Eye Contact', how: 'Eat 12 glass eyes in one race at Hotel Penumbra.', pay: 80, ev: 'eat', n: w => w.c('eat:eyeball'), of: 12 },
  { id: 'jelly', pic: 'jellyfish', g: 'smart', at: 'smart', name: 'Free the Jellyfish', how: 'Break three jellyfish tanks in one race at Smart Home. They did not ask for this.', pay: 80, ev: 'smash', n: w => w.c('smash:aquarium'), of: 3 },
  { id: 'warranty', pic: 'pc', g: 'smart', at: 'smart', name: 'Warranty Void', how: 'Break four gaming PCs in one race at Smart Home.', pay: 100, ev: 'smash', n: w => w.c('smash:serverpc'), of: 4 },
  { id: 'whichwayup', pic: 'loop', g: 'smart', at: 'smart', name: 'Which Way Is Up', how: 'Go over the top of the loop at Smart Home with the turbo lit.', pay: 150, ev: 'frame', n: w => w.looped },
  { id: 'cherries', pic: 'slot', g: 'casino', at: 'casino', name: 'Three Cherries', how: 'Set off three jackpots in one race at The Lucky Sock.', pay: 80, ev: 'jackpot', n: w => w.c('jackpot'), of: 3 },
  { id: 'highroller', pic: 'chips', g: 'casino', at: 'casino', name: 'High Roller', how: 'Eat 1,000 casino tokens at The Lucky Sock, over as many races as it takes.', pay: 120, ev: 'eat', sum: 'eat:token', of: 1000 },
  { id: 'fold', pic: 'cards', g: 'casino', at: 'casino', name: 'Fold', how: 'Bring down the house of cards at The Lucky Sock.', pay: 60, ev: 'smash', n: w => w.c('smash:cardhouse') },
  { id: 'strike', pic: 'pins', g: 'bowl', at: 'bowl', name: 'Strike', how: 'Take all ten pins in one go at Gutter Galaxy.', pay: 80, ev: 'strike', n: w => w.c('strike') },
  { id: 'turkey', pic: 'turkey', g: 'bowl', at: 'bowl', name: 'Turkey', how: 'Get three strikes in one race at Gutter Galaxy.', pay: 200, ev: 'strike', n: w => w.c('strike'), of: 3 },
  { id: 'rigged', pic: 'claw', g: 'bowl', at: 'bowl', name: 'It Was Rigged', how: 'Tip over the claw machine at Gutter Galaxy.', pay: 100, ev: 'tip smash', n: w => w.c('tip:clawmachine') + w.c('smash:clawmachine') },
  { id: 'chicken', pic: 'trolley', g: 'jet', at: 'jet', name: 'Chicken or Pasta', how: 'Ram three drinks trolleys in one race on Red-Eye 909.', pay: 80, ev: 'shove tip', n: w => w.c('shove:trolley'), of: 3 },
  { id: 'seatbelts', pic: 'buckle', g: 'jet', at: 'jet', name: 'Seat Belts Off', how: 'Be in the air for a third of a second while there is turbulence on Red-Eye 909.', pay: 150, ev: 'land', n: w => w.bumpyAir >= .333 },
  { id: 'luggage', pic: 'suitcase', g: 'jet', at: 'jet', name: 'Lost Luggage', how: 'Hit ten cabin bags in one race on Red-Eye 909.', pay: 80, ev: 'shove', n: w => w.c('shove:cabinbag'), of: 10 },
  // ---- one to a class
  { id: 'asfound', pic: 'tartan', g: 'class', tier: 'attic', mode: 'race', name: 'As Found', how: 'Get an A or better with a hand-me-down that has no parts fitted.', pay: 150, ev: 'end', n: (w, d, R) => R.cls <= 3 && !fitted(d, R.vac) },
  { id: 'loaded', pic: 'plug', g: 'class', name: 'Fully Loaded', how: 'Fit all six parts at all three grades to one mains-powered machine.', pay: 250, ev: 'save', n: (w, d) => Math.max(0, ...d.own.filter(id => w.tierOf(id) === 'mains').map(id => fitted(d, id))), of: 18 },
  { id: 'weather', pic: 'storm', g: 'class', tier: 'cyclone', mode: 'race', name: 'Bad Weather', how: 'Win three Cyclonic races in a row.', pay: 400, ev: 'end', n: (w, d) => d.streak.cyclone || 0, of: 3 },
  { id: 'headcount', pic: 'robot', g: 'class', tier: 'robot', mode: 'race', name: 'Headcount', how: 'Win with four different robots.', pay: 600, ev: 'end', n: (w, d) => Object.keys(d.won).filter(id => w.tierOf(id) === 'robot').length, of: 4 },
  { id: 'notforsale', pic: 'planet', g: 'class', tier: 'proto', mode: 'race', name: 'Not for Sale', how: 'Get an A++ or better in four houses with a prototype.', pay: 900, ev: 'end', n: (w, d) => Object.values(d.best.proto || {}).filter(b => b.cls <= 1).length, of: 4 },
  // ---- only against the best rivals
  { id: 'deepend', pic: 'bucket', g: 'deep', mode: 'race', name: 'In at the Deep End', how: 'Win a race against Deep clean rivals.', pay: 200, ev: 'end', n: (w, d, R) => deep(R) },
  { id: 'photo', pic: 'camera', g: 'deep', mode: 'race', name: 'Photo Finish', how: 'Beat Deep clean rivals by less than half a second.', pay: 300, ev: 'end', n: (w, d, R) => deep(R) && R.order[1]?.time - R.time < .5 },
  { id: 'lights', pic: 'bulb', g: 'deep', mode: 'fuse', name: 'Who Got the Lights', how: 'Win a Blown Fuse against Deep clean rivals.', pay: 300, ev: 'end', n: (w, d, R) => deep(R) },
  { id: 'extra', pic: 'apple', g: 'deep', mode: 'race', name: 'Extra Credit', how: 'Get more than 1,000 marks out of 1,000, against Deep clean rivals.', pay: 750, ev: 'end', n: (w, d, R) => R.rivals === 'fierce' && R.total > 1000 },
  { id: 'rung', pic: 'ladder', g: 'deep', mode: 'race', name: 'Every Rung', how: 'Win a race against Deep clean rivals in each of the five classes.', pay: 900, ev: 'end', n: (w, d) => Object.values(d.deep || {}).filter(t => Object.values(t).includes(1)).length, of: 5 },
  { id: 'keys', pic: 'keys', g: 'deep', mode: 'race', name: 'Trusted With the Keys', how: 'Win a race against Deep clean rivals in all eight houses, in any class.', pay: 1200, ev: 'end', n: (w, d) => new Set(Object.values(d.deep || {}).flatMap(t => Object.keys(t).filter(h => t[h] === 1))).size, of: 8 },
  // ---- how you drive
  { id: 'static', pic: 'wool', g: 'drive', name: 'Static Cling', how: 'Drift for 15 seconds in one race.', pay: 80, ev: 'poll end', n: w => w.stats.drift || 0, of: 15 },
  { id: 'hangtime', pic: 'wings', g: 'drive', name: 'Hang Time', how: 'Stay in the air for 0.7 seconds in one jump.', pay: 100, ev: 'land', n: w => w.air >= .7 },
  { id: 'burning', pic: 'flame', g: 'drive', name: 'Burning Ambition', how: 'Run the turbo for 20 seconds in one race.', pay: 80, ev: 'poll end', n: w => w.stats.turbo || 0, of: 20 },
  { id: 'whiteglove', pic: 'soap', g: 'drive', name: 'White Glove', how: 'Drive a whole lap without breaking or scuffing anything.', pay: 120, ev: 'lap', n: clean },
  { id: 'dodgem', pic: 'bumper', g: 'drive', name: 'Dodgem Licence', how: 'Shunt rivals 50 times.', pay: 120, ev: 'shunt', sum: 'shunt', of: 50 },
  { id: 'dominoes', pic: 'dominoes', g: 'drive', name: 'Domino Rally', how: 'Take down five things with one hit.', pay: 120, ev: 'chain', n: w => w.chain, of: 5 },
  { id: 'lateentry', pic: 'snail', g: 'drive', mode: 'race', name: 'Late Entry', how: 'Start the last lap in fourth or worse, and win.', pay: 250, ev: 'end', n: (w, d, R) => R.place === 1 && R.laps > 1 && (w.stats.lastLapFrom || 0) >= 4 },
  { id: 'habit', pic: 'metronome', g: 'drive', name: 'Creature of Habit', how: 'Drive two laps of one race within a tenth of a second of each other.', pay: 120, ev: 'end', n: (w, d, R) => { const L = [...(R.lapTimes || [])].sort((a, b) => a - b); return L.some((t, i) => i && t - L[i - 1] <= .1005); } },
  { id: 'hum', pic: 'socket', g: 'drive', name: 'Mains Hum', how: 'Zap 25 rivals with carpet static.', pay: 100, ev: 'zap', sum: 'zap', of: 25 },
  // ---- how you behave
  { id: 'notright', pic: 'sock', g: 'mischief', name: 'Left, Not Right', how: 'Hit 10 rivals with a sock.', pay: 120, ev: 'zap', sum: 'sock', of: 10 },
  { id: 'deposit', pic: 'vase', g: 'mischief', mode: 'race', name: 'What Deposit', how: 'Do more damage than the deposit covers, and win anyway.', pay: 150, ev: 'end', n: (w, d, R) => R.place === 1 && R.bill > R.deposit },
  { id: 'houseproud', pic: 'duster', g: 'mischief', mode: 'race', name: 'House Proud', how: 'Get every mark there is for the house in a race.', pay: 200, ev: 'end', n: (w, d, R) => { const j = R.jobs?.find(q => q.id === 'house'); return !!j && j.got >= j.max; } },
  { id: 'blessyou', pic: 'tissues', g: 'mischief', name: 'Bless You', how: 'Sneeze on 20 rivals.', pay: 100, ev: 'sneezed', sum: 'sneezed', of: 20 },
  { id: 'minorkey', pic: 'piano', g: 'mischief', name: 'Minor Key', how: 'Shove a grand piano three times in one race. It is an instrument, not a gate.', pay: 80, ev: 'shove', n: w => w.c('shove:piano'), of: 3 },
  // ---- the other jobs
  { id: 'lasthum', pic: 'fuse', g: 'jobs', mode: 'fuse', name: 'Last One Humming', how: 'Win a Blown Fuse.', pay: 120, ev: 'end', n: (w, d, R) => R.place === 1 },
  { id: 'nearmiss', pic: 'bomb', g: 'jobs', mode: 'fuse', name: 'Near Miss', how: 'In a Blown Fuse, get out of last place in the final second before one goes.', pay: 200, ev: 'fuse', n: w => w.near },
  { id: 'actofgod', pic: 'umbrella', g: 'jobs', mode: 'cash', name: 'Act of God', how: 'Win gold for an Insurance Job.', pay: 150, ev: 'end', n: (w, d, R) => R.medal === 3 },
  { id: 'lastnight', pic: 'ghost', g: 'jobs', mode: 'ghost', name: 'Better Than Last Night', how: 'Beat your own ghost by a second or more on a Night Off.', pay: 120, ev: 'end', n: (w, d, R) => R.ghost > 0 && R.ghost - R.time >= 1 },
  { id: 'week', pic: 'alarm', g: 'jobs', name: 'Working Week', how: 'Win a medal in all three other jobs at the same house.', pay: 250, ev: 'end', n: (w, d) => Math.max(0, ...houses(d).map(h => ['fuse', 'cash', 'ghost'].filter(m => d.medals[m]?.[h]).length)), of: 3 },
  { id: 'goldplated', pic: 'rosette', g: 'jobs', name: 'Gold Plated', how: 'Win 12 gold medals.', pay: 500, ev: 'end', n: (w, d) => Object.values(d.medals).flatMap(m => Object.values(m)).filter(k => k === 3).length, of: 12 },
  // ---- what you have
  { id: 'cupboard', pic: 'cupboard', g: 'stuff', name: 'Cupboard Space', how: 'Own 12 machines.', pay: 250, ev: 'save', n: (w, d) => d.own.length, of: 12 },
  { id: 'hoarder', pic: 'boxes', g: 'stuff', name: 'Where Do You Sleep', how: 'Own all 35 machines.', pay: 2000, ev: 'save', n: (w, d) => d.own.length, of: 35 },
  { id: 'silverware', pic: 'dustpan', g: 'stuff', name: 'Silverware', how: 'Win a class trophy: first place in every house.', pay: 300, ev: 'save end', n: (w, d) => d.cups.length },
  { id: 'straight', pic: 'star', g: 'stuff', name: 'Straight A Triple Plus', how: 'Get an A+++ in all eight houses, in any class.', pay: 1000, ev: 'end save', n: (w, d) => new Set(Object.values(d.best).flatMap(t => Object.entries(t).filter(([, b]) => b.cls === 0).map(([h]) => h))).size, of: 8 },
  { id: 'crumb', pic: 'cookie', g: 'stuff', name: 'Crumb of Comfort', how: 'Eat 10,000 crumbs.', pay: 400, ev: 'eat', sum: 'eat', of: 10000 },
  // ---- the ones we do not talk about
  { id: 'sender', pic: 'boomerang', g: 'secret', name: 'Return to Sender', how: 'You crossed the line backwards.', hint: 'The charger does not mind which end arrives.', pay: 150, ev: 'finish', n: w => w.backwards },
  { id: 'owl', pic: 'owl', g: 'secret', name: 'Other People Are Asleep', how: 'You finished a race between midnight and four in the morning.', hint: 'Some carpets are only ever done at night.', pay: 100, ev: 'end', n: w => w.hour < 4 },
  { id: 'bath', pic: 'duck', g: 'secret', name: 'Bath Time', how: 'You hit four rubber ducks in one race.', hint: 'Quack.', pay: 100, ev: 'shove', n: w => w.c('shove:duck'), of: 4 },
  { id: 'spoon', pic: 'spoon', g: 'secret', mode: 'race', name: 'Participation', how: 'You came last three times in a row. They noticed.', hint: 'Losing is a skill. Practise.', pay: 200, ev: 'end', n: (w, d) => d.lasts, of: 3 },
  { id: 'norush', pic: 'deckchair', g: 'secret', mode: 'race', name: 'No Rush', how: 'You sat on the start line for eight seconds and still came in the top three.', hint: 'What is the hurry?', pay: 250, ev: 'end', n: (w, d, R) => w.still >= 8 && R.place <= 3 },
  { id: 'laundry', pic: 'peg', g: 'secret', name: 'Laundry Day', how: 'You got three socks stuck in one race.', hint: 'Once is an accident.', pay: 100, ev: 'clog', n: w => w.c('clog'), of: 3 },
];
const deep = R => R.rivals === 'fierce' && R.place === 1, houses = d => [...new Set(Object.values(d.medals).flatMap(m => Object.keys(m)))], fitted = (d, id) => Object.values(d.ups[id] || {}).reduce((a, b) => a + b, 0);
export const magnet = id => MAGNETS.find(m => m.id === id);
// one house may have brought several kinds of the same thing: the last word counts as the thing ("suitcase-red" is a suitcase)
const kind = id => String(id || '').split(/[-_]/)[0];
const WHEN = {}, SUMS = new Set(MAGNETS.map(m => m.sum).filter(Boolean)); for (const m of MAGNETS) for (const e of m.ev.split(' ')) (WHEN[e] ||= []).push(m);

export class Watch {
  // d: the save's own data, written to directly. tierOf: machine id -> class id. earned: called once for each magnet as it goes on the door
  constructor(d, tierOf, earned = () => {}) { this.d = d; this.tierOf = tierOf; this.earned = earned; this.begin({}); }
  begin({ level = '', tier = '', vac = '', mode = 'race', loop = null } = {}) { Object.assign(this, { level, tier, vac, mode, loop, n: {}, stats: {}, cats: 0, catsOf: 0, urn: 0, urnBill: 0, broke: false, lapBill: 0, lapBroke: false, lapHits: 0, lapAt: 0, air: 0, bumpyAir: 0, rough: false, chain: 0, looped: false, backwards: false, still: 0, moved: false, wasLast: -9, near: false, hour: 12, pollT: 0, clock: 0, s0: undefined, racing: !!level }); return this; }
  c(k) { return this.n[k] || 0; }
  hit(k, by = 1) { this.n[k] = (this.n[k] || 0) + by; if (SUMS.has(k)) this.d.tally[k] = (this.d.tally[k] || 0) + by; }
  has(id) { return !!this.d.magnets[id]; }
  // how far along, for the fridge: what it stands at now, or the best there has been in one race
  progress(m) { return this.has(m.id) ? m.of || 1 : Math.min(m.of || 1, m.sum ? this.d.tally[m.sum] || 0 : m.ev.includes('save') ? +m.n(this, this.d, {}) || 0 : this.d.prog[m.id] || 0); }
  look(when, R = null) { const out = []; for (const m of WHEN[when] || []) { if (this.has(m.id) || m.at && m.at !== this.level || m.tier && m.tier !== this.tier || m.mode && m.mode !== this.mode) continue; const v = m.sum ? this.d.tally[m.sum] || 0 : +m.n(this, this.d, R || {}) || 0, of = m.of || 1; if (v >= of) { this.d.magnets[m.id] = Date.now(); delete this.d.prog[m.id]; this.d.cash += m.pay; (this.d.door ||= []).push(m.id); out.push(m); } else if (m.of && !m.sum && v > (this.d.prog[m.id] || 0)) this.d.prog[m.id] = Math.floor(v * 10) / 10; } for (const m of out) this.earned(m); return out; }
  on(type, e = {}) { if (!this.racing) return; switch (type) {
    case 'eat': this.hit('eat'); this.hit('eat:' + e.n); break;
    case 'smash': this.hit('smash:' + kind(e.id)); this.broke = this.lapBroke = true; break;
    case 'bill': this.lapBill += e.amt || 0; if (kind(e.id) === 'urn') this.urnBill += (e.amt || 0) / (e.mult || 1); if (e.why === 'smash') this.broke = this.lapBroke = true; break;
    case 'refund': if (kind(e.id) === 'urn' && this.urnBill > 0) this.urn = Math.max(this.urn, e.back / this.urnBill); break; // six tenths is all there is to get back
    case 'shove': this.hit('shove:' + kind(e.id)); break;
    case 'tip': if (!e.me) return; this.hit('tip:' + kind(e.id)); if (e.on) this.hit('tipon:' + kind(e.id)); break;
    case 'chain': this.chain = Math.max(this.chain, e.n || 0); break;
    case 'cat': this.cats = Math.max(this.cats, e.n || 0); this.catsOf = e.of || this.catsOf; break;
    case 'zap': this.hit(e.how === 'sock' ? 'sock' : 'zap'); break;
    case 'land': this.air = Math.max(this.air, e.air || 0); if (this.rough) this.bumpyAir = Math.max(this.bumpyAir, e.air || 0); break;
    case 'hit': case 'brush': this.lapHits++; break;
    case 'shunt': case 'strike': case 'jackpot': case 'sneezed': case 'clog': this.hit(type); break;
    case 'fuse': this.near = !e.me && this.clock - this.wasLast <= 1; break;
    case 'lap': this.look('lap'); this.newLap(); return;
    case 'finish': if (this.mode === 'fuse' || this.mode === 'cash') return; if (this.clock - this.lapAt > 2) this.look('lap'); this.newLap(); break; }
    this.look(type); }
  newLap() { this.lapBill = 0; this.lapBroke = false; this.lapHits = 0; this.lapAt = this.clock || 0; }
  // once a frame, straight from the race: the few things no event tells
  frame(r, dt, place) { const P = r.p; this.stats = r.stats || {}; this.clock = r.clock; this.rough = !!(r.turns?.now?.tilt || r.turns?.now?.quake); if (r.state !== 'race') return;
    if (!this.moved) { if (this.s0 === undefined || r.clock < .05) this.s0 = P.s; if (P.s - this.s0 > .4) this.moved = true; else this.still = r.clock; }
    if (place === (r.vacs?.filter(v => !v.out).length || 6)) this.wasLast = r.clock; this.backwards = Math.cos(P.psi) < -.2;
    if (this.loop && !this.looped && (P.turboOn || P.boost > 0) && Math.abs((r.tr?.lapS ? r.tr.lapS(P.s) : P.s) - this.loop) < .5) { this.looped = true; this.look('frame'); }
    if ((this.pollT -= dt) <= 0) { this.pollT = .25; this.look('poll'); } }
  end(R, hour = new Date().getHours()) { this.hour = hour; this.stats = R.stats || this.stats; const got = [...this.look('end', R), ...this.look('save', R)]; this.racing = false; return got; }
  tidy() { return this.look('save'); } // after buying or fitting something, and once when an old save is opened
}
