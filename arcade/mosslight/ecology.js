// Fixed-step simulation. No camera state, wall clock or rendering randomness.
(() => {
  'use strict';

  const {width: WIDTH, height: HEIGHT} = MossWaters;
  const CELL = 240;
  const COLUMNS = Math.ceil(WIDTH / CELL), ROWS = Math.ceil(HEIGHT / CELL);
  const TAU = Math.PI * 2, DT = 1 / 20;
  const MAX_ANIMALS = 560, MAX_FOOD = 2400;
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
  const adultSize = g => 56 + 73 * g.mass + 11 * g.stage + 19 * g.tail;
  const record = ({ id, name, genes, generation }) => ({ id, name, genes, generation, size: adultSize(genes) });

  // Records are immutable and shared by siblings. Keep the founder, early innovations
  // and recent parents even after the original animals have died.
  function lineage(parent) {
    const history = parent.history.concat(record(parent));
    if (history.length > 8) {
      const minor = history.findIndex((a, i) => i > 0 && i < 5 &&
        a.genes.stage === history[i - 1].genes.stage && a.genes.form === history[i - 1].genes.form);
      history.splice(minor > 0 ? minor : 4, 1);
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
    const otherForm = form => (form + 1 + Math.floor(random() * 4)) % 5;
    const point = (x, y) => ({ x: clamp(x, 20, WIDTH - 20), y: clamp(y, 20, HEIGHT - 20) });
    function nearby(x, y, radius) {
      const theta = random() * TAU, r = radius * Math.sqrt(random());
      return point(x + Math.cos(theta) * r, y + Math.sin(theta) * r);
    }
    const anyPlace = () => point(random() * WIDTH, random() * HEIGHT);
    const sim = {
      seed, dt: DT, tick: 0, animals: [], food: [], events: [], rains: [],
      get time() { return this.tick * DT; },
      get day() { return 1 + Math.floor(this.time / 20); },
      get season() { return Math.floor((this.day - 1) / 5) % 4; },
      step, rain, scatter, bud, seedLife, save,
      // Optional live observer. Restoring or generating a world emits no events.
      onLife: null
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

    function mutate(parent, directed = false) {
      const g = { ...parent };
      const innovation = directed || random() < .26;
      if (innovation) {
        if (g.stage < 5) g.stage++;
        else {
          g.form = otherForm(g.form);
          if (!directed && random() < .33) g.stage = 2;
        }
        for (const key of ['crest', 'fins', 'tail']) {
          if (random() < .4) g[key] += .12;
        }
      } else if (g.stage > 1 && random() < .1) {
        g.stage--;
      }
      if (g.form === parent.form && random() < (directed ? .55 : .045)) g.form = otherForm(g.form);
      // A mature lineage can carry a structure from its previous body plan
      // into an entirely new form, retaining its old habitat advantage.
      if (g.form !== parent.form && parent.stage === 5) g.legacy = parent.form;
      if (g.legacy === g.form) delete g.legacy;
      if (random() < .045) {
        g.diet = choose(['grazer', 'grazer', 'scavenger', 'hunter'].filter(d => d !== g.diet));
      }
      g.hue = (g.hue + 360 + jitter(directed ? 80 : 18)) % 360;
      for (const key of traits) {
        if (random() < (directed ? .85 : .4)) g[key] += jitter(directed ? .42 : .18);
        g[key] = clamp(g[key], 0, 1);
      }
      return g;
    }

    function offspring(parent, genes, at, age, energy) {
      const id = ++serial;
      const a = {
        ...at, id, family: parent ? parent.family : id, parentId: parent ? parent.id : null,
        genes, name: choose(prefixes) + choose(suffixes[genes.form]),
        generation: parent ? parent.generation + 1 : 1,
        history: parent ? lineage(parent) : [],
        age, energy, native: atHome(genes, habitat(at.x, at.y)),
        size: adultSize(genes) * (.45 + .55 * Math.min(1, age / 16)),
        angle: random() * TAU, behavior: 'Drifting', target: 0, course: random() * TAU,
        lifespan: 82 + random() * 43 + 15 * genes.armor,
        nextBrood: Math.max(19, age + 6 + random() * 38), cooldown: 0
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
      announce(a.name + ' began a new lineage', a.id);
      sim.onLife?.('seed', a);
      return a;
    }

    function breed(a, directed) {
      const g = mutate(a.genes, directed);
      const child = add(offspring(a, g, nearby(a.x, a.y, a.size * .75), 0, 43));
      sim.onLife?.(directed ? 'mutation' : 'birth', child, a);
      if (directed || g.form !== a.genes.form || g.stage > a.genes.stage) {
        const change = g.form !== a.genes.form ? 'branched into a new form' :
          g.stage > a.genes.stage ? 'reached stage ' + g.stage : 'budded from ' + a.name;
        announce(child.name + ' ' + change, child.id);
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
      const ttl = kind === 'carrion' ? 32 : kind === 'spore' ? 60 : 68 + random() * 80;
      const f = { ...at, kind, id: ++serial, until: sim.time + ttl };
      sim.food.push(f);
      entities.set(f.id, f);
      grid[tile(f)].food.push(f);
    }

    function scatter(x, y) {
      for (let i = 0; i < 12; i++) drop(nearby(x, y, 120), 'spore');
    }

    function rain(x, y) {
      if (sim.rains.length >= 8) sim.rains.shift();
      sim.rains.push({ ...point(x, y), until: sim.time + 18 });
    }

    function photosynthesize() {
      const growth = fertility[sim.season];
      for (let i = 0; i < 3 && sim.food.length < MAX_FOOD - 520; i++) {
        const p = anyPlace();
        if (random() < growth[habitat(p.x, p.y)]) drop(p, 'algae');
      }
      if (sim.tick % 12 === 0) {
        for (const zone of sim.rains) drop(nearby(zone.x, zone.y, 280), 'algae');
      }
    }

    // Animals retain their heading between searches. Only inspect spatial cells
    // intersecting the sensor disk, including animals outside the player's view.
    function sense(a) {
      const g = a.genes, hunting = g.diet === 'hunter', scavenging = g.diet === 'scavenger';
      const region = habitat(a.x, a.y);
      a.native = atHome(g, region);
      const radius = ((hunting ? 270 : 160) + 185 * g.sense) * (a.native ? 1.18 : 1);
      const span = Math.max(radius, hunting ? 430 : 340);
      const xmin = Math.max(0, Math.floor((a.x - span) / CELL));
      const xmax = Math.min(COLUMNS - 1, Math.floor((a.x + span) / CELL));
      const ymin = Math.max(0, Math.floor((a.y - span) / CELL));
      const ymax = Math.min(ROWS - 1, Math.floor((a.y + span) / CELL));
      let threat, target, distance = radius ** 2, danger = (85 + 77 * g.sense) ** 2;
      let crowd = 0, rivals = 0, prey = 0, pushX = 0, pushY = 0;
      for (let row = ymin; row <= ymax; row++) {
        for (let col = xmin; col <= xmax; col++) {
          const patch = grid[row * COLUMNS + col];
          for (const b of patch.animals) {
            if (b === a || b.energy <= 0) continue;
            const d = dist2(a, b);
            if (d < 340 ** 2) {
              crowd++;
              if (d < ((b.size + a.size) * .38) ** 2) {
                pushX += a.x - b.x;
                pushY += a.y - b.y;
              }
            }
            if (b.genes.diet === 'hunter') {
              if (d < 430 ** 2) rivals++;
              if (!hunting && b.energy < 64 && d < danger) {
                danger = d;
                threat = b;
              }
            } else if (hunting && b.size < a.size * 1.38 && d < radius ** 2) {
              prey++;
              if (a.energy < 64 && a.cooldown <= 0 && d < distance) {
                distance = d;
                target = b;
              }
            }
          }
          if (a.energy >= 80) continue;
          for (const f of patch.food) {
            if (f.until <= sim.time) continue;
            if (f.kind === 'carrion' && !(scavenging || hunting && a.energy < 32)) continue;
            if (f.kind === 'algae' && (hunting || scavenging && a.energy > 52)) continue;
            const d = dist2(a, f);
            if (d >= radius ** 2) continue;
            const cost = d * (f.kind === 'algae' ? 1 : .24);
            if (cost < distance) {
              distance = cost;
              target = f;
            }
          }
        }
      }
      // Hunters need an uncontested feeding territory. Other species leave
      // offspring where there is little competition for the nearest plants.
      const nursery = hunting ? !rivals && prey >= 4 : crowd < 4;
      if (nursery && !threat && a.age >= a.nextBrood && a.energy > 80 &&
          sim.animals.length < MAX_ANIMALS - 16) {
        breed(a, false);
        a.energy -= 43;
        a.nextBrood = a.age + 34 + random() * 27;
      }
      a.target = 0;
      if (threat) {
        a.behavior = 'Fleeing';
        a.course = Math.atan2(a.y - threat.y, a.x - threat.x) + jitter(.3);
      } else if (target) {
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
      } else {
        a.behavior = 'Drifting';
        a.course += jitter(.4);
      }
    }

    function feed(a, target) {
      let meal = 0;
      a.target = 0;
      if (target.kind) {
        if (target.until <= sim.time) return;
        target.until = 0;
        meal = target.kind === 'spore' ? 31 : target.kind === 'carrion' ? 41 :
          a.genes.diet === 'grazer' ? 22 : 12;
      } else {
        if (target.energy <= 0) return;
        // Dense cover helps prey escape. Failed strikes cost time and let prey get away.
        const cover = habitat(target.x, target.y) === 1 ? .16 : 0;
        if (random() < .83 - target.genes.armor * .38 - cover) {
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

    function swim(a) {
      if (a.energy <= 0) return;
      if ((a.id + sim.tick) % 6 === 0) sense(a);
      const g = a.genes, target = a.target && entities.get(a.target);
      const fleeing = a.behavior === 'Fleeing', hunting = a.behavior === 'Hunting';
      const margin = 65;
      if (target) {
        a.course = Math.atan2(target.y - a.y, target.x - a.x);
        if (dist2(target, a) < (.3 * a.size + (target.kind ? 6 : .24 * target.size)) ** 2) {
          feed(a, target);
        }
      } else if (a.x < margin || a.x > WIDTH - margin || a.y < margin || a.y > HEIGHT - margin) {
        a.course = Math.atan2(HEIGHT / 2 - a.y, WIDTH / 2 - a.x);
      }
      const turn = DT * (1.7 + 2.7 * g.fins);
      const delta = a.course - a.angle;
      a.angle += clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -turn, turn);
      const pace = fleeing ? 1.38 : hunting ? 1.65 : a.behavior === 'Drifting' ? .68 : 1;
      const speed = (28 + 23 * g.speed + 12 * g.tail - 9 * g.armor) * pace;
      a.x = clamp(a.x + speed * DT * Math.cos(a.angle), 10, WIDTH - 10);
      a.y = clamp(a.y + speed * DT * Math.sin(a.angle), 10, HEIGHT - 10);
      a.age += DT;
      a.cooldown -= DT;
      if (a.age < 16 + DT) a.size = adultSize(g) * (.45 + .55 * Math.min(1, a.age / 16));
      a.energy -= DT * (a.native ? .86 : 1) * (.74 + .45 * g.mass + .005 * speed + .09 * g.stage + .16 * g.sense);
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
        for (let j = 0; j < 4; j++) {
          let p;
          do p = anyPlace();
          while (Math.abs(p.x - 3200) < 615 && Math.abs(p.y - 2100) < 390);
          const child = offspring(ancestor, mutate(ancestor.genes), p, 6 + random() * 73, 43 + random() * 53);
          add(child);
          // The next branch descends from an earlier sibling, not from a
          // contemporary who could be younger than its supposed offspring.
          if (j < 3 && random() < .68) {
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
      sim.rains = saved.rains;
      sim.events = saved.events;
      sim.food = saved.food;
      for (const f of sim.food) {
        entities.set(f.id, f);
        grid[tile(f)].food.push(f);
      }
      for (const a of saved.animals) add({ ...a, history: a.history.map(id => saved.records[id]) });
    } else populate();
    return sim;
  }

  globalThis.MossEcology = { create, homes, adultSize };
})();
