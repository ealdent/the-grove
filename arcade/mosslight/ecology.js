// Fixed-step simulation. No camera state, wall clock or rendering randomness.
(() => {
  'use strict';

  const {width: WIDTH, height: HEIGHT} = MossWaters;
  const CELL = 240;
  const COLUMNS = Math.ceil(WIDTH / CELL), ROWS = Math.ceil(HEIGHT / CELL);
  const TAU = Math.PI * 2, DT = 1 / 20;
  const MAX_ANIMALS = 560, MAX_FOOD = 2400;
  const LIFE_RATE = 2;
  const traits = ['mass', 'speed', 'sense', 'armor', 'fins', 'tail', 'pattern', 'crest'];
  const prefixes = ['Pearl', 'Honey', 'Mallow', 'Cloud', 'Amber', 'Reed', 'Pollen', 'Dew', 'Frost',
    'Sun', 'Fern', 'Briar', 'Gossamer', 'Silk', 'Moon', 'Echo', 'Mist', 'Snow', 'Ember', 'Velvet'];
  const suffixes = [['scale', 'fin', 'flash'], ['mantle', 'kite', 'sail'], ['foot', 'frill', 'gill'],
    ['veil', 'bell', 'bloom'], ['wyrm', 'spine', 'lance']];
  // Koi inhabit the lagoon, rays the depths, newts the lilies, jellies the
  // reef, and dragons the marsh. All can cross the whole wetland.
  const homes = [0, 3, 1, 4, 2];
  const atHome = (g, region) => homes[g.form] === region ||
    (g.stage >= 4 && homes[g.legacy] === region);
  const fertility = [
    // Lagoon, lilies, marsh, deep, reef. Seasonal blooms shift the feeding grounds.
    [.91, 1, .68, .48, .68],
    [.67, .82, .95, .74, .5],
    [.79, .54, .71, .63, 1],
    [.51, .42, .47, .86, .75]
  ];
  const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const tile = obj => Math.floor(obj.y / CELL) * COLUMNS + Math.floor(obj.x / CELL);
  const portraitSize = g => 56 + 73 * g.mass + 11 * Math.min(5, g.stage) + 19 * g.tail;
  const adultSize = g => .55 * portraitSize(g);
  const sizeAtAge = (g, age) => adultSize(g) * (.45 + .55 * Math.min(1, age / 16));
  const organNames = {
    axis: ['segmented chain', 'spiral shell', 'rosette'],
    limbs: ['jointed paddles', 'fins', 'wings'],
    tail: ['branching forks', 'coral fans', 'twin coils'],
    crown: ['antlers', 'sensory paddles', 'lanterns']
  };
  const organSlots = Object.keys(organNames);
  const organName = o => organNames[o.slot][o.type];
  const expressed = new WeakMap();
  // Animals share immutable genomes. The cost and benefit of extra anatomy
  // depend on its extent, without charging for an infinitely growing body.
  function phenotype(g) {
    if (!g.organs?.length) return g;
    if (expressed.has(g)) return expressed.get(g);
    const p = { ...g, stage: Math.min(g.stage, 5) };
    for (const { slot, count, length, fork } of g.organs) {
      const strength = .06 + .012 * count + .07 * length + .01 * fork;
      if (slot === 'axis') { p.armor += strength; p.speed -= strength * .36; }
      if (slot === 'limbs') { p.fins += strength; p.mass += strength * .25; }
      if (slot === 'tail') { p.speed += strength; p.mass += strength * .35; }
      if (slot === 'crown') { p.sense += strength; p.mass += strength * .2; }
    }
    for (const k of traits) p[k] = clamp(p[k], 0, 1);
    expressed.set(g, p);
    return p;
  }

  // A stable family name independent of individual nicknames and the world RNG.
  const endings = ['mere', 'song', 'veil', 'rush', 'tide', 'glow', 'crest', 'lace', 'drift', 'fern',
    'wing', 'mist', 'whorl', 'bloom', 'drop', 'ray', 'spark', 'dew', 'shade', 'wave', 'shell', 'leaf', 'star',
    'pool', 'light', 'haven', 'stone', 'bell', 'wash', 'moss', 'gale', 'vale', 'weed', 'pearl', 'wind', 'rose'];
  const record = ({ id, name, genes, generation }) => ({ id, name, genes, generation, size: adultSize(genes) });

  // Records are immutable and shared by siblings. Keep the founder, recent
  // innovations and immediate parent even after those animals have died.
  function lineage(parent) {
    const history = parent.history.concat(record(parent));
    if (history.length > 8) {
      const minor = history.findIndex((a, i) => i > 0 && i < history.length - 1 &&
        a.genes.stage === history[i - 1].genes.stage && a.genes.form === history[i - 1].genes.form);
      history.splice(minor > 0 ? minor : 1, 1);
    }
    return history;
  }

  function create(seed, habitat, saved) {
    let randomState = 2166136261;
    for (const c of seed) randomState = Math.imul(randomState ^ c.charCodeAt(0), 16777619);
    function random() {
      randomState = (randomState + 0x6d2b79f5) | 0;
      let t = Math.imul(randomState ^ (randomState >>> 15), randomState | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    const choose = items => items[Math.floor(random() * items.length)];
    const jitter = amount => (random() * 2 - 1) * amount;
    const terrain = habitat.terrain;
    const point = (x, y) => terrain ? terrain.water(x, y) :
      { x: clamp(x, 20, WIDTH - 20), y: clamp(y, 20, HEIGHT - 20) };
    const visible = (a, b) => !terrain || terrain.clear(a.x, a.y, b.x, b.y, 3);
    function nearby(x, y, radius) {
      // A birth, spore cloud or bloom stays in its own inlet. Projecting a
      // random point out of an island could put it on the opposite coast.
      for (let i = 0; i < 6; i++) {
        const theta = random() * TAU, r = radius * Math.sqrt(random());
        const u = x + Math.cos(theta) * r, v = y + Math.sin(theta) * r;
        if (!terrain || terrain.clear(x, y, u, v, 18)) return point(u, v);
      }
      return point(x, y);
    }
    function anyPlace() {
      for (let i = 0; i < 6; i++) {
        const x = random() * WIDTH, y = random() * HEIGHT;
        if (!terrain || terrain.clearance(x, y) >= 35 || i === 5) return point(x, y);
      }
    }
    const sim = {
      seed, dt: DT, tick: 0, animals: [], food: [], events: [], rains: [],
      get time() { return this.tick * DT; },
      get day() { return 1 + Math.floor(this.time / 20); },
      get season() { return Math.floor((this.day - 1) / 5) % 4; },
      step, rain, scatter, bud, seedLife, save,
      // Optional live observer. Restoring or generating a world emits no events.
      onLife: null, onInteraction: null
    };
    let serial = 0;
    const entities = new Map();
    const grid = Array.from({ length: COLUMNS * ROWS }, () => ({ animals: [], food: [] }));

    function announce(text, id) {
      sim.events.unshift({ time: sim.time, text, id });
      if (sim.events.length > 36) sim.events.pop();
    }

    function founder(genes = {}) {
      const g = {
        form: Math.floor(random() * 5), hue: 360 * random(), stage: 1,
        diet: random() < .15 ? 'hunter' : random() < .17 ? 'scavenger' : 'grazer'
      };
      for (const key of traits) g[key] = .5 + jitter(.42);
      return Object.assign(g, genes);
    }

    function speciesName(family) {
      const kin = sim.animals.find(a => a.family === family);
      if (kin) return kin.species;
      // Probe a pool larger than the population cap, even when several
      // founders introduced years apart land on the same pair of words.
      for (let n = family * 137; ; n += 137) {
        const start = prefixes[n % prefixes.length];
        const end = endings[Math.floor(n / prefixes.length) % endings.length];
        const name = start + end;
        if (start.toLowerCase() !== end && !sim.animals.some(a => a.species === name)) return name;
      }
    }

    function develop(inherited = []) {
      const open = organSlots.filter(slot => !inherited.some(o => o.slot === slot));
      if (open.length) {
        return inherited.concat({
          slot: choose(open), type: Math.floor(random() * 3), count: 1 + Math.floor(random() * 3),
          length: .45 + random() * .45, fork: Math.floor(random() * 2)
        });
      }
      // A mature branch edits one module at a time. Siblings can explore
      // different shapes without rewriting their parent or losing every part.
      const current = choose(inherited);
      const part = { ...current };
      const change = random();
      if (change < .25) part.type = (part.type + choose([1, 2])) % 3;
      else if (change < .6) part.count += part.count === 5 || (part.count > 1 && random() < .32) ? -1 : 1;
      else if (change < .83) part.fork += part.fork === 3 || (part.fork && random() < .32) ? -1 : 1;
      else part.length += part.length > .65 ? -.16 : .16;
      return inherited.map(o => o === current ? part : o);
    }

    function mutate(parent, directed = false) {
      const g = { ...parent };
      if (directed || random() < .12) {
        g.stage++;
        if (g.stage > 5) g.organs = develop(g.organs);
        else g[choose(['crest', 'fins', 'tail'])] += .09;
      }
      if (!directed && random() < .005) {
        g.diet = choose(['grazer', 'grazer', 'scavenger', 'hunter'].filter(d => d !== g.diet));
      }
      if (random() < .28) g.hue = (g.hue + 360 + jitter(4)) % 360;
      for (const key of traits) {
        if (random() < .16) g[key] += jitter(.05);
        g[key] = clamp(g[key], 0, 1);
      }
      return g;
    }

    function offspring(parent, genes, at, age, energy) {
      const id = ++serial;
      const a = {
        ...at, id, family: parent ? parent.family : id, parentId: parent ? parent.id : null,
        species: parent?.species || speciesName(id), genes, name: choose(prefixes) + choose(suffixes[genes.form]),
        generation: parent ? parent.generation + 1 : 1,
        history: parent ? lineage(parent) : [],
        age, energy, native: atHome(genes, habitat(at.x, at.y)),
        size: sizeAtAge(genes, age),
        angle: random() * TAU, behavior: 'Drifting', target: 0, course: random() * TAU,
        lifespan: LIFE_RATE * (82 + random() * 43 + 15 * phenotype(genes).armor),
        nextBrood: Math.max(19 * LIFE_RATE, age + LIFE_RATE * (6 + random() * 38)), cooldown: 0
      };
      return a;
    }

    function add(a) {
      entities.set(a.id, a);
      sim.animals.push(a);
      return a;
    }

    function seedLife(x, y) {
      if (sim.animals.length >= MAX_ANIMALS) return null;
      const a = add(offspring(null, founder(), point(x, y), 16, 82));
      announce(a.name + ' founded the ' + a.species + ' family', a.id);
      sim.onLife?.('seed', a);
      return a;
    }

    function breed(a, directed) {
      const g = mutate(a.genes, directed);
      const child = add(offspring(a, g, nearby(a.x, a.y, a.size * 1.2), 0, 43));
      sim.onLife?.(directed ? 'mutation' : 'birth', child, a);
      if (g.stage > a.genes.stage) {
        const part = g.organs?.find((o, i) => o !== a.genes.organs?.[i]);
        announce(child.species + ' reached stage ' + g.stage +
          (part ? ' · ' + organName(part) : ''), child.id);
      } else if (g.diet !== a.genes.diet) {
        announce(child.name + ' became a ' + g.diet, child.id);
      }
      return child;
    }

    function bud(a) {
      if (!a || !sim.animals.includes(a) || sim.animals.length >= MAX_ANIMALS) return null;
      return breed(a, true);
    }

    function drop(at, kind) {
      if (sim.food.length >= MAX_FOOD) return;
      const ttl = kind === 'carrion' ? (habitat(at.x, at.y) === 2 ? 64 : 32) :
        kind === 'spore' ? 60 : 68 + random() * 80;
      const f = { ...at, kind, id: ++serial, until: sim.time + ttl };
      sim.food.push(f);
      entities.set(f.id, f);
      grid[tile(f)].food.push(f);
    }

    function scatter(x, y) {
      const center = point(x, y);
      for (let i = 0; i < 12; i++) drop(nearby(center.x, center.y, 120), 'spore');
    }

    function rain(x, y) {
      if (sim.rains.length >= 8) sim.rains.shift();
      sim.rains.push({ ...point(x, y), until: sim.time + 18 });
    }

    function photosynthesize() {
      const growth = fertility[sim.season];
      // Food demand follows the slower metabolic clock. Stagger growth so the
      // population still feels local droughts and the change of season.
      for (let i = 0; i < (sim.tick % 2 ? 1 : 2) && sim.food.length < MAX_FOOD - 520; i++) {
        const p = anyPlace();
        if (random() < growth[habitat(p.x, p.y)]) drop(p, 'algae');
      }
      if (sim.tick % 12 === 0) {
        for (const zone of sim.rains) drop(nearby(zone.x, zone.y, 280), 'algae');
      }
    }

    function takeCover(a, hunter) {
      // A shelter on the other side of a ridge, or one that requires swimming
      // straight at the hunter, is no use. Favor the closest safe entrance.
      let refuge, best = 310;
      if (terrain) for (const s of terrain.shelters) {
        const d = dist2(a, s);
        if (d >= (best + s.r) ** 2 || dist2(hunter, s) < d || !visible(a, s)) continue;
        refuge = s;
        best = Math.sqrt(d) - s.r;
      }
      if (refuge) {
        a.behavior = 'Seeking cover';
        a.course = Math.atan2(refuge.y - a.y, refuge.x - a.x);
      } else {
        a.behavior = a.companion ? 'Warned' : 'Fleeing';
        a.course = Math.atan2(a.y - hunter.y, a.x - hunter.x) + jitter(.3);
      }
    }

    // Animals retain their heading between searches. Nearby schools can relay
    // a warning around a corner, but only a direct sighting can start one.
    function sense(a) {
      const g = phenotype(a.genes), hunting = g.diet === 'hunter', scavenging = g.diet === 'scavenger';
      const region = habitat(a.x, a.y);
      a.native = atHome(g, region);
      const sight = a.native ? 1.18 : region === 3 ? .8 : 1;
      const radius = ((hunting ? 270 : 160) + 185 * g.sense) * sight;
      const scent = scavenging ? radius * 1.75 : radius;
      const span = Math.max(scent, hunting ? 430 : 300);
      const xmin = Math.max(0, Math.floor((a.x - span) / CELL));
      const xmax = Math.min(COLUMNS - 1, Math.floor((a.x + span) / CELL));
      const ymin = Math.max(0, Math.floor((a.y - span) / CELL));
      const ymax = Math.min(ROWS - 1, Math.floor((a.y + span) / CELL));
      let threat, target, distance = radius ** 2, danger = (85 + 77 * g.sense) ** 2;
      let crowd = 0, rivals = 0, prey = 0, pushX = 0, pushY = 0;
      let scout, friend, needy, nearest = 260 ** 2;
      const now = sim.time;
      for (let row = ymin; row <= ymax; row++) {
        for (let col = xmin; col <= xmax; col++) {
          const patch = grid[row * COLUMNS + col];
          for (const b of patch.animals) {
            if (b === a || b.energy <= 0) continue;
            const d = dist2(a, b);
            if (d > span ** 2 || !visible(a, b)) continue;
            if (d < 300 ** 2) {
              // Competition is strongest between animals using the same food
              // and habitat. A dense grazing school leaves a niche for carrion
              // eaters, and a rare form can colonize its preferred water.
              if (scavenging) crowd += b.genes.diet === g.diet ? 2 : .28;
              else crowd += g.form === b.genes.form ? 1.45 : .75;
              // Neighbors yield more as their bodies overlap. A hunter still
              // needs to reach its prey for a strike.
              const spacing = (a.size + b.size) * .53;
              if (d < spacing ** 2 && hunting === (b.genes.diet === 'hunter')) {
                const pressure = spacing / Math.max(1, Math.sqrt(d)) - 1;
                pushX += (d ? a.x - b.x : Math.sign(a.id - b.id)) * pressure;
                pushY += (a.y - b.y) * pressure;
              }
            }
            if (b.genes.diet === 'hunter') {
              if (d < 430 ** 2) rivals++;
              if (!hunting && b.energy < 64 && d < danger) {
                danger = d;
                threat = b;
              }
            } else if (hunting && b.size < a.size * 1.38 && d < radius ** 2) {
              const cover = terrain?.shelter(b.x, b.y);
              if (cover && (cover.kind === 'cave' || d > 75 ** 2)) continue;
              prey++;
              if (a.energy < 64 && a.cooldown <= 0 && d < distance) {
                distance = d;
                target = b;
              }
            } else if (!hunting && d < 260 ** 2) {
              if (b.signalUntil > sim.tick && entities.get(b.hazard)?.energy < 64) scout = b;
              if (a.family !== b.family && (g.diet !== b.genes.diet || g.form !== b.genes.form)) continue;
              if (d < nearest) {
                nearest = d;
                friend = b;
              }
              if (d < 120 ** 2 && b.energy < (b.age < 16 ? 48 : 30) &&
                  (!needy || b.energy < needy.energy)) needy = b;
            }
          }
          if (a.energy >= 80) continue;
          for (const f of patch.food) {
            if (f.until <= now) continue;
            if (f.kind === 'carrion' && !(scavenging || hunting && a.energy < 32)) continue;
            if (f.kind === 'algae' && (hunting || scavenging && a.energy > 61)) continue;
            const d = dist2(a, f);
            if (d >= (f.kind === 'carrion' ? scent : radius) ** 2) continue;
            const cost = d * (f.kind === 'algae' ? 1 : .24);
            if (cost < distance && visible(a, f)) {
              distance = cost;
              target = f;
            }
          }
        }
      }

      // Keep making space between scans, including when several swimmers
      // share the same hiding spot or are drawn to the same meal.
      const spread = 30 / Math.max(20, Math.hypot(pushX, pushY));
      a.spreadX = pushX * spread;
      a.spreadY = pushY * spread;
      a.target = 0;
      a.companion = 0;
      if (threat) {
        a.hazard = threat.id;
        a.signalUntil = sim.tick + 18;
      } else if (scout) {
        threat = entities.get(scout.hazard);
        if (!(a.warnedUntil > sim.tick)) sim.onInteraction?.('alarm', scout, a);
        a.warnedUntil = sim.tick + 140;
        a.companion = scout.id;
      }
      if (!hunting && (threat || a.hideUntil > sim.tick)) {
        const shelter = terrain?.shelter(a.x, a.y);
        if (shelter && a.energy > 19) {
          if (a.behavior !== 'Sheltering') sim.onInteraction?.('shelter', a);
          if (threat) a.hideUntil = sim.tick + 72;
          a.behavior = 'Sheltering';
          a.course = Math.atan2(shelter.y - a.y, shelter.x - a.x);
          return;
        }
        if (threat) {
          takeCover(a, threat);
          return;
        }
      }
      // Actual reserves move between bodies. A donation can delay the donor's
      // next brood and save a hungry juvenile that has not found food yet.
      if (needy && a.age >= 16 && a.energy > 70 && !(a.shareUntil > sim.tick)) {
        a.energy -= 15;
        needy.energy += 15;
        a.companion = needy.id;
        a.shareUntil = sim.tick + 100;
        a.behavior = 'Sharing';
        a.course = Math.atan2(needy.y - a.y, needy.x - a.x);
        sim.onInteraction?.('share', a, needy);
        return;
      }

      // Hunters need an uncontested feeding territory. Other species leave
      // offspring where there is little competition for the nearest plants.
      const nursery = hunting ? !rivals && prey >= 4 : crowd < 4;
      if (nursery && a.age >= a.nextBrood && a.energy > 80 &&
          sim.animals.length < MAX_ANIMALS - 16) {
        breed(a, false);
        a.energy -= 43;
        a.nextBrood = a.age + LIFE_RATE * (34 + random() * 27);
      }
      if (target) {
        a.behavior = !target.kind ? 'Hunting' : target.kind === 'carrion' ? 'Scavenging' : 'Foraging';
        a.target = target.id;
      } else if (pushX || pushY) {
        a.behavior = 'Drifting';
        a.course = Math.atan2(pushY, pushX);
      } else if (a.energy < 55) {
        // Follow nutrient gradients on longer journeys when local food runs out.
        a.behavior = 'Migrating';
        if (random() < .15) {
          const ahead = nearby(a.x, a.y, 860);
          const next = habitat(ahead.x, ahead.y);
          const growth = fertility[sim.season];
          if (growth[next] + (atHome(g, next) ? .3 : 0) > growth[region] + (a.native ? .3 : 0)) {
            a.course = Math.atan2(ahead.y - a.y, ahead.x - a.x);
          }
        }
        a.course += jitter(.26);
      } else if (friend) {
        // Blend alignment with cohesion. A fish within one body length swims
        // alongside its neighbor rather than steering straight into its tail.
        a.companion = friend.id;
        a.behavior = 'Schooling';
        const pull = nearest > 145 ** 2 ? 1 : .18;
        const dx = Math.cos(friend.angle) * 113 + pull * (friend.x - a.x);
        const dy = Math.sin(friend.angle) * 113 + pull * (friend.y - a.y);
        a.course = Math.atan2(dy, dx);
      } else {
        a.behavior = 'Drifting';
        a.course += jitter(.4);
      }
    }

    function feed(a, target) {
      let meal = 0;
      a.target = 0;
      if (!visible(a, target)) return;
      if (target.kind) {
        if (target.until <= sim.time) return;
        target.until = 0;
        meal = target.kind === 'spore' ? 31 : target.kind === 'carrion' ? 52 :
          a.genes.diet === 'grazer' ? 22 : 12;
        if (target.kind === 'algae' && habitat(target.x, target.y) === 0) meal += 3;
      } else {
        if (target.energy <= 0) return;
        // Test the contact point again: a chase can reach a cave between scans.
        const shelter = terrain?.shelter(target.x, target.y);
        if (shelter?.kind === 'cave') return;
        const region = habitat(target.x, target.y);
        const cover = (shelter ? .37 : region === 1 ? .16 : 0) +
          (region === 4 && target.age < 16 ? .18 : 0);
        if (random() < .83 - phenotype(target.genes).armor * .38 - cover) {
          meal = 51;
          target.caughtBy = a;
          target.energy = 0;
        }
        a.cooldown = 3;
      }
      if (meal) {
        a.energy = Math.min(100, a.energy + meal);
        a.behavior = 'Feeding';
      }
    }

    // Look ahead along the requested heading. When the bank closes in, probe a
    // fan to either side, preferring the smallest turn with enough body room.
    function steer(a, speed, room) {
      const look = .58 * speed + .28 * a.size;
      if (terrain.clearance(a.x, a.y) > room + look) return;
      let heading = a.course, best = -Infinity;
      const side = a.id % 2 ? 1 : -1;
      for (let i = 0; i < 8; i++) {
        const offset = i % 2 ? (i + 1) / 2 : -i / 2;
        const direction = a.course + offset * side * TAU / 8;
        const x = a.x + look * Math.cos(direction), y = a.y + look * Math.sin(direction);
        const mid = terrain.clearance((x + a.x) / 2, (y + a.y) / 2);
        const gap = Math.min(terrain.clearance(x, y), mid, x, y, WIDTH - x, HEIGHT - y);
        if (gap > best) {
          heading = direction;
          best = gap;
          if (gap > room) break;
        }
      }
      a.course = heading;
    }

    function swim(a) {
      if (a.energy <= 0) return;
      if ((a.id + sim.tick) % 6 === 0) sense(a);
      const g = phenotype(a.genes), target = a.target && entities.get(a.target);
      const fleeing = a.behavior === 'Fleeing' || a.behavior === 'Warned' || a.behavior === 'Seeking cover';
      const hunting = a.behavior === 'Hunting', schooling = a.behavior === 'Schooling';
      if (target) {
        a.course = Math.atan2(target.y - a.y, target.x - a.x);
        if (dist2(target, a) < (.3 * a.size + (target.kind ? 6 : .24 * target.size)) ** 2) {
          feed(a, target);
        }
      } else if (a.x < 65 || a.x > WIDTH - 65 || a.y < 65 || a.y > HEIGHT - 65) {
        a.course = Math.atan2(HEIGHT / 2 - a.y, WIDTH / 2 - a.x);
      }
      const pace = fleeing ? 1.38 : hunting ? 1.65 : a.behavior === 'Sheltering' ? .09 :
        a.behavior === 'Drifting' || schooling ? .68 : 1;
      const speed = (28 + 23 * g.speed + 12 * g.tail - 9 * g.armor) * pace;
      const room = Math.max(20, .28 * a.size);
      // A neighbor mustn't pin a swimmer against a bank while it turns away.
      const turning = a.bankUntil > sim.tick;
      if (turning) a.course = a.bankHeading;
      else if (terrain) steer(a, speed, room);
      const turn = DT * (1.7 + 2.7 * g.fins);
      const delta = a.course - a.angle;
      a.angle += clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -turn, turn);
      const x = clamp(a.x + DT * (speed * Math.cos(a.angle) + (turning ? 0 : a.spreadX || 0)), 20, WIDTH - 20);
      const y = clamp(a.y + DT * (speed * Math.sin(a.angle) + (turning ? 0 : a.spreadY || 0)), 20, HEIGHT - 20);
      // A sharp bend can still bring the body up against a peninsula. Hold
      // the turn toward open water until the swimmer has cleared the bank.
      if (!terrain || terrain.clearance(x, y) >= 20) {
        a.x = x;
        a.y = y;
      } else if (!turning) {
        const dx = terrain.clearance(a.x + 6, a.y) - terrain.clearance(a.x - 6, a.y);
        const dy = terrain.clearance(a.x, a.y + 6) - terrain.clearance(a.x, a.y - 6);
        a.bankHeading = Math.atan2(dy, dx);
        a.bankUntil = sim.tick + 24;
      }
      a.age += DT;
      a.cooldown -= DT;
      if (a.age < 16 + DT) a.size = sizeAtAge(a.genes, a.age);
      const cost = .74 + .45 * g.mass + .005 * speed + .09 * g.stage + .16 * g.sense;
      a.energy -= DT * (a.native ? .86 : 1) * (schooling ? .85 : 1) * cost / LIFE_RATE;
      if (a.age >= a.lifespan) a.energy = 0;
    }

    function step() {
      sim.tick++;
      while (sim.rains.length && sim.rains[0].until <= sim.time) sim.rains.shift();
      photosynthesize();
      for (const patch of grid) patch.animals.length = 0;
      for (const a of sim.animals) grid[tile(a)].animals.push(a);
      const count = sim.animals.length;
      for (let i = 0; i < count; i++) swim(sim.animals[i]);

      let alive = 0;
      for (const a of sim.animals) {
        if (a.energy > 0) sim.animals[alive++] = a;
        else {
          entities.delete(a.id);
          const cause = a.caughtBy ? 'hunt' : a.age >= a.lifespan ? 'age' : 'hunger';
          sim.onLife?.(cause, a, a.caughtBy);
          drop({ x: a.x, y: a.y }, 'carrion');
        }
      }
      sim.animals.length = alive;
      let edible = 0;
      const now = sim.time;
      for (const f of sim.food) {
        if (f.until > now) sim.food[edible++] = f;
        else {
          entities.delete(f.id);
          const patch = grid[tile(f)].food;
          patch.splice(patch.indexOf(f), 1);
        }
      }
      sim.food.length = edible;
    }

    function save() {
      const records = {};
      const animals = sim.animals.map(a => ({
        ...a, history: a.history.map(r => {
          records[r.id] = r;
          return r.id;
        })
      }));
      return { seed, serial, randomState, tick: sim.tick, animals, records,
        food: sim.food.map(f => ({ ...f })), rains: sim.rains.slice(), events: sim.events.slice() };
    }

    function populate() {
      // Establish the founding gene pool through short, branching pedigrees.
      // The opening shoal is a small cohort just entering the central lagoon.
      const shoal = [
        [0, 0, 1, 36, 4], [-268, -148, 4, 335, 4], [221, -176, 3, 274, 3],
        [268, 122, 0, 12, 3], [-203, 161, 2, 165, 3], [467, 25, 4, 195, 2],
        [-490, 93, 0, 47, 3], [51, 262, 1, 310, 2], [-65, -266, 0, 176, 2],
        [-467, -241, 3, 224, 2], [477, -245, 2, 111, 2], [-394, 295, 2, 62, 1],
        [375, 287, 3, 305, 2], [113, 105, 0, 19, 1], [-134, -35, 0, 62, 1]
      ];
      for (const [dx, dy, form, hue, stage] of shoal) {
        const p = point(3200 + dx, 2100 + dy);
        const hero = dx === 0;
        const g = founder({ form, hue: hue + jitter(5), diet: form === 4 ? 'hunter' :
          form === 3 ? 'scavenger' : 'grazer' });
        let a = offspring(null, g, p, 22, 88);
        while (a.genes.stage < stage) {
          const genes = mutate(a.genes, true);
          Object.assign(genes, { form, diet: g.diet, hue: g.hue + jitter(6) });
          if (hero) Object.assign(genes, { mass: .9, fins: .95, tail: 1, pattern: 1, crest: .9 });
          a = offspring(a, genes, p, 22, 88);
        }
        if (hero) a.angle = -.36;
        a.course = a.angle;
        add(a);
      }
      for (let i = 0; i < 78; i++) {
        let ancestor = offspring(null, founder(), anyPlace(), 22, 75);
        // A few established families start near the frontier. The first
        // additional organs still have to evolve in the running world.
        const stage = i < 4 ? 5 : i < 12 ? 4 : i < 24 ? 3 : i < 42 ? 2 : 1;
        while (ancestor.genes.stage < stage) {
          ancestor = offspring(ancestor, mutate(ancestor.genes, true), anyPlace(), 22, 75);
        }
        for (let j = 0; j < 4; j++) {
          let p;
          do p = anyPlace();
          while (Math.abs(p.x - 3200) < 615 && Math.abs(p.y - 2100) < 390);
          const genes = ancestor.genes.stage < 5 ? mutate(ancestor.genes) : { ...ancestor.genes };
          const child = offspring(ancestor, genes, p, 6 + random() * 73, 43 + random() * 53);
          add(child);
          // The next branch descends from an earlier sibling, not from a
          // contemporary who could be younger than its supposed offspring.
          if (j < 3 && ancestor.genes.stage < 5 && random() < .68) {
            ancestor = offspring(ancestor, mutate(ancestor.genes), p, 22, 75);
          }
        }
      }
      for (let i = 0; i < 1280; i++) drop(anyPlace(), 'algae');
    }

    if (saved) {
      randomState = saved.randomState;
      serial = saved.serial;
      sim.tick = saved.tick;
      const relocate = item => ({ ...item, ...point(item.x, item.y) });
      sim.rains = saved.rains.map(relocate);
      sim.events = saved.events;
      sim.food = saved.food.map(relocate);
      for (const f of sim.food) {
        entities.set(f.id, f);
        grid[tile(f)].food.push(f);
      }
      // Rebuild derived sizes from genes so old worlds resize on first load
      // and reloading never compounds the scale factor.
      const records = {};
      for (const r of Object.values(saved.records)) records[r.id] = record(r);
      for (const a of saved.animals) {
        const restored = relocate(a);
        restored.size = sizeAtAge(a.genes, a.age);
        // Before stable species names, the same clock gave everyone a shorter
        // life. Only the remaining time needs stretching, and only once.
        if (!a.species) {
          restored.lifespan = a.age + LIFE_RATE * (a.lifespan - a.age);
          restored.nextBrood = a.age + LIFE_RATE * Math.max(0, a.nextBrood - a.age);
          restored.species = speciesName(a.family);
          restored.target = 0;
        }
        restored.history = a.history.map(id => records[id]);
        add(restored);
      }
    } else populate();
    return sim;
  }

  globalThis.MossEcology = { create, homes, adultSize, portraitSize, phenotype, organName, fertility };
})();
