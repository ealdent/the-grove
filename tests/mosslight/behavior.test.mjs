import '../../arcade/mosslight/waters.js';
import '../../arcade/mosslight/ecology.js';

const seed = 'MOSS-4821';
const { habitat, terrain } = MossWaters.create(seed);
const population = MossEcology.create(seed, habitat).save();

function advance(sim, ticks) {
  for (let i = 0; i < ticks; i++) sim.step();
}

// Use the game's own animals and save path, then isolate one encounter.
function fish(id, x, y, diet = 'grazer') {
  const base = population.animals.find(a => a.genes.diet === diet);
  return {
    ...base, id, x, y, angle: 0, course: 0,
    energy: diet === 'hunter' ? 45 : 93, age: 26, nextBrood: 100,
    genes: { ...base.genes, sense: 1, armor: 0 }
  };
}

function encounter(animals, water = habitat) {
  return MossEcology.create(seed, water, { ...population, animals, food: [] });
}

test('schoolmates align, save energy, and give real reserves to hungry young', () => {
  const adult = fish(5, 3170, 2100);
  const neighbor = fish(11, 3290, 2100);
  neighbor.angle = Math.PI / 2;
  const school = encounter([adult, neighbor]);
  const lone = encounter([adult]);
  advance(school, 12);
  advance(lone, 12);
  const swimmer = school.animals[0];
  expect(swimmer.behavior).toBe('Schooling');
  expect(swimmer.companion).toBe(neighbor.id);
  expect(swimmer.angle).toBeGreaterThan(0);
  expect(swimmer.energy).toBeGreaterThan(lone.animals[0].energy);

  const young = { ...neighbor, x: 3240, age: 5, energy: .2 };
  const family = encounter([adult, young]);
  const transfers = [];
  family.onInteraction = (kind, giver, taker) => transfers.push([kind, giver.id, taker.id]);
  advance(family, 1);
  expect(transfers).toEqual([['share', adult.id, young.id]]);
  expect(family.animals[0].energy).toBeCloseTo(78, 0);
  expect(family.animals[1].energy).toBeCloseTo(15.2, 0);
  const alone = encounter([young]);
  advance(family, 20);
  advance(alone, 20);
  expect(alone.animals).toHaveLength(0);
  expect(family.animals).toHaveLength(2);
});

test('a scout warns a distant swimmer outside its own detection range', () => {
  const hunter = fish(5, 2990, 2100, 'hunter');
  const scout = fish(11, 3110, 2100);
  const far = fish(17, 3300, 2100);
  const open = () => 0;
  const warned = encounter([hunter, scout, far], open);
  const unwarned = encounter([hunter, far], open);
  const signals = [];
  warned.onInteraction = (kind, actor, other) => signals.push([kind, actor.id, other?.id]);
  advance(warned, 1);
  advance(unwarned, 1);
  expect(signals).toContainEqual(['alarm', scout.id, far.id]);
  expect(warned.animals.at(-1).companion).toBe(scout.id);
  expect(warned.animals.at(-1).behavior).toBe('Warned');
  expect(unwarned.animals.at(-1).behavior).toBe('Drifting');
});

test('a grazer swims for a real cave mouth and the hunter breaks off pursuit', () => {
  const cave = terrain.shelters.find(s => s.kind === 'cave');
  const inward = cave.angle - Math.PI / 2;
  const swimmer = (id, d, diet) => ({
    ...fish(id, cave.x - d * Math.cos(inward), cave.y - d * Math.sin(inward), diet),
    angle: inward, course: inward
  });
  const hunter = swimmer(5, 213, 'hunter'), prey = swimmer(11, 99, 'grazer');
  const chase = encounter([hunter, prey]);
  const arrivals = [];
  chase.onInteraction = (kind, a) => arrivals.push([kind, a.id]);
  advance(chase, 1);
  expect(chase.animals[0].target).toBe(prey.id);
  expect(chase.animals[1].behavior).toBe('Seeking cover');
  advance(chase, 20);
  expect(arrivals).toContainEqual(['shelter', prey.id]);
  const survivor = chase.animals[1];
  expect(terrain.shelter(survivor.x, survivor.y)).toBe(cave);
  expect(survivor.behavior).toBe('Sheltering');
  expect(chase.animals[0].target).not.toBe(prey.id);
});

test('swimmers can share a refuge without piling up on its center', () => {
  const log = terrain.shelters.find(s => s.kind === 'log');
  const pair = [5, 11].map(id => ({ ...fish(id, log.x, log.y), hideUntil: 100 }));
  const sim = encounter(pair);
  advance(sim, 50);
  const [a, b] = sim.animals;
  expect(terrain.shelter(a.x, a.y)).toBe(log);
  expect(terrain.shelter(b.x, b.y)).toBe(log);
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(.8 * a.size);
});

test('a headland blocks detection and intersecting swimmers turn along the bank', () => {
  // Find a narrow spit in the actual generated coast. Both sides are water.
  let pair;
  for (let y = 100; y < 4100 && !pair; y += 10) {
    for (let x = 100; x < 6100; x += 10) {
      if (terrain.clearance(x, y) < 30 || terrain.clearance(x + 130, y) < 30 ||
          terrain.shelter(x, y) || terrain.shelter(x + 130, y) || terrain.clear(x, y, x + 130, y)) continue;
      pair = [fish(5, x, y, 'hunter'), fish(11, x + 130, y)];
      break;
    }
  }
  expect(pair).toBeDefined();
  const coast = encounter(pair);
  const open = encounter(pair, (x, y) => habitat(x, y));
  advance(coast, 1);
  advance(open, 1);
  expect(coast.animals[0].target).toBe(0);
  expect(open.animals[0].target).toBe(pair[1].id);
  const swimmer = coast.animals[0];
  advance(coast, 60);
  expect(Math.hypot(swimmer.x - pair[0].x, swimmer.y - pair[0].y)).toBeGreaterThan(20);
  expect(terrain.land(swimmer.x, swimmer.y)).toBe(false);
});

test('legacy records, new life, food and swimmers stay in water across a reload', () => {
  const dry = { x: 2580, y: 1670 };
  expect(terrain.land(dry.x, dry.y)).toBe(true);
  const old = { ...population.animals[0], ...dry, age: 30, nextBrood: 40, lifespan: 80 };
  delete old.species;
  const sim = MossEcology.create(seed, habitat, {
    ...population, animals: [old, ...population.animals.slice(1)],
    food: [{ ...population.food[0], ...dry }, ...population.food.slice(1)]
  });
  const original = sim.animals[0];
  expect(original.species).toBe(population.animals[0].species);
  expect(original.nextBrood).toBe(50);
  expect(original.lifespan).toBe(130);
  sim.bud(sim.seedLife(dry.x, dry.y));
  sim.scatter(dry.x, dry.y);
  sim.rain(dry.x, dry.y);
  let minimum = Infinity;
  for (let i = 0; i < 300; i++) {
    for (const a of sim.animals) minimum = Math.min(minimum, terrain.clearance(a.x, a.y));
    if (i % 20 === 0) for (const f of [...sim.food, ...sim.rains]) {
      minimum = Math.min(minimum, terrain.clearance(f.x, f.y));
    }
    sim.step();
  }
  expect(minimum).toBeGreaterThanOrEqual(20);
  const saved = JSON.stringify(sim.save());
  const restored = MossEcology.create(seed, habitat, JSON.parse(saved));
  expect(JSON.stringify(restored.save())).toEqual(saved);
  advance(sim, 140);
  advance(restored, 140);
  expect(JSON.stringify(restored.save())).toEqual(JSON.stringify(sim.save()));
});
