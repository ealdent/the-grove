import '../../arcade/mosslight/waters.js';
import '../../arcade/mosslight/ecology.js';

const seed = 'MOSS-4821';
const { habitat } = MossWaters.create(seed);
const world = saved => MossEcology.create(seed, habitat, saved);
function advance(sim, seconds) {
  for (let i = 0; i < Math.round(seconds / sim.dt); i++) sim.step();
}

test('a save preserves a moving world, its ancestry, rain and future random stream', () => {
  const sim = world();
  const specimen = sim.animals.find(a => a.x < 1000 && a.y > 3000);
  const { x, y } = specimen;
  sim.rain(x, y);
  sim.scatter(x, y);
  sim.bud(specimen);
  advance(sim, 1);
  expect([specimen.x, specimen.y]).not.toEqual([x, y]);
  const restored = world(JSON.parse(JSON.stringify(sim.save())));
  advance(sim, 12);
  advance(restored, 12);
  expect(JSON.stringify(restored.save())).toEqual(JSON.stringify(sim.save()));
});

test('resuming an older world resizes adults and young once without shrinking their portraits', () => {
  const save = world().save();
  const parent = save.animals[0];
  Object.assign(parent.genes, { mass: 1, tail: 1, stage: 5 });
  parent.size = 203;
  const young = { ...parent, id: ++save.serial, age: 8, size: 203 * .725 };
  const restored = world({ ...save, animals: [parent, young] });
  const [adult, child] = restored.animals;
  expect(MossEcology.portraitSize(adult.genes)).toBe(203);
  expect(adult.size).toBeCloseTo(203 * .55);
  expect(child.size).toBeCloseTo(adult.size * .725);
  const again = world(restored.save());
  expect(again.animals.map(a => a.size)).toEqual([adult.size, child.size]);
  advance(again, 8.1);
  expect(again.animals[1].size).toBe(adult.size);
});

test('late branches add anatomy, then vary one structure at a time within a stable family', () => {
  const sim = world();
  const founder = sim.seedLife(2200, 1700);
  const original = { ...founder.genes };
  let parent = founder;
  for (let i = 0; i < 50; i++) {
    const before = JSON.parse(JSON.stringify(parent.genes));
    const child = sim.bud(parent);
    expect(child.parentId).toBe(parent.id);
    expect(child.generation).toBe(parent.generation + 1);
    expect(child.family).toBe(founder.id);
    expect(child.history[0].genes).toEqual(original);
    expect(child.history.at(-1).genes).toEqual(parent.genes);
    expect(child.history.length).toBeLessThanOrEqual(8);
    expect(parent.genes).toEqual(before);
    expect(child.species).toBe(founder.species);
    const g = child.genes;
    expect(g.stage).toBe(before.stage + 1);
    expect(g.form).toBe(original.form);
    expect(MossEcology.adultSize(g)).toBeLessThanOrEqual(112);
    if (g.stage > 5) {
      const slots = new Set(g.organs.map(o => o.slot));
      expect(slots.size).toBe(Math.min(4, g.stage - 5));
      expect(g.organs.length).toBe(slots.size);
      const changed = g.organs.filter((o,j) => JSON.stringify(o)!==JSON.stringify(before.organs?.[j]));
      expect(changed).toHaveLength(1);
      expect(MossEcology.organName(changed[0])).toBeTruthy();
      expect(changed[0].length).toBeGreaterThanOrEqual(.3);
      expect(changed[0].length).toBeLessThanOrEqual(1);
    }
    parent = child;
  }
  expect(founder.genes).toEqual(original);
  const restored = world(JSON.parse(JSON.stringify(sim.save())));
  expect(restored.animals.at(-1)).toEqual(parent);
  expect(restored.bud(restored.animals.at(-1)).genes).toEqual(sim.bud(parent).genes);
});

test('new anatomy changes abilities while capping the metabolic cost of stage progression', () => {
  const base = { stage: 5, armor: .5, speed: .5, sense: .5, fins: .5, mass: .5, tail: .5, pattern: .5, crest: .5 };
  const express = slot => MossEcology.phenotype({ ...base, stage: 6,
    organs: [{ slot, type: 0, count: 2, length: .6, fork: 1 }] });
  expect(express('axis').armor).toBeGreaterThan(base.armor);
  expect(express('axis').speed).toBeLessThan(base.speed);
  for (const [slot, trait] of [['limbs','fins'],['tail','speed'],['crown','sense']]) {
    expect(express(slot)[trait]).toBeGreaterThan(base[trait]);
    expect(express(slot).mass).toBeGreaterThan(base.mass);
  }
  expect(express('tail').stage).toBe(5);
});

test('armor can save a grazer, and a successful hunt feeds both predator and scavenger', () => {
  // Replay the same encounter with a single changed trait.
  function encounter(armor) {
    const save = world().save();
    const hunter = save.animals.find(a => a.genes.diet === 'hunter');
    const prey = save.animals.find(a => a.genes.diet === 'grazer');
    const scavenger = save.animals.find(a => a.genes.diet === 'scavenger');
    Object.assign(hunter, { x: 3200, y: 2100, energy: 46 });
    Object.assign(prey, { x: 3200, y: 2100 });
    prey.genes.armor = armor;
    Object.assign(scavenger, { x: 3270, y: 2100, energy: 47 });
    const sim = world({ ...save, randomState: 1, animals: [hunter, prey, scavenger], food: [] });
    const catches = [];
    sim.onLife = (kind, victim, source) => catches.push([kind, victim.id, source?.id]);
    advance(sim, .4);
    expect(catches).toEqual(armor ? [] : [['hunt', prey.id, hunter.id]]);
    return sim;
  }
  const protectedGrazer = encounter(1);
  expect(protectedGrazer.animals).toHaveLength(3);
  expect(protectedGrazer.food.some(f => f.kind === 'carrion')).toBe(false);
  const sim = encounter(0);
  expect(sim.animals).toHaveLength(2);
  expect(sim.animals[0].energy).toBeGreaterThan(90);
  expect(sim.food.some(f => f.kind === 'carrion')).toBe(true);
  advance(sim, 2.2);
  expect(sim.food.some(f => f.kind === 'carrion')).toBe(false);
  expect(sim.animals[1].energy).toBeGreaterThan(70);
});

test('seasons pass, families reproduce and the food web survives complete population turnover', () => {
  const sim = world();
  const founders = new Set(sim.animals.map(a => a.id));
  expect(new Set(sim.animals.map(a => a.species)).size).toBe(new Set(sim.animals.map(a => a.family)).size);
  const initialGeneration = Math.max(...sim.animals.map(a => a.generation));
  const seasons = [];
  let births = 0, innovations = 0, swaps = 0, late = 0;
  sim.onLife = (type, a, parent) => {
    if (type !== 'birth') return;
    births++;
    if (a.genes.stage > parent.genes.stage) innovations++;
    if (a.genes.stage < parent.genes.stage || a.genes.form !== parent.genes.form ||
        a.species !== parent.species || a.family !== parent.family) swaps++;
    if (a.genes.stage > 5 && a.genes.organs.length) late++;
  };
  for (let i = 0; i < 4; i++) {
    seasons.push(sim.season);
    advance(sim, 100);
    expect(new Set(sim.animals.map(a => a.genes.form)).size).toBe(5);
    expect(new Set(sim.animals.map(a => a.genes.diet)).size).toBe(3);
    expect(sim.animals.length).toBeGreaterThan(100);
    expect(sim.animals.length).toBeLessThan(560);
    expect(sim.animals.every(a => a.x >= 0 && a.x <= MossWaters.width &&
      a.y >= 0 && a.y <= MossWaters.height && a.energy > 0 && a.energy <= 100)).toBe(true);
  }
  expect(seasons).toEqual([0, 1, 2, 3]);
  expect(sim.season).toBe(0);
  expect(sim.animals.some(a => founders.has(a.id))).toBe(false);
  expect(sim.animals.some(a => a.generation > initialGeneration)).toBe(true);
  expect(births).toBeGreaterThan(200);
  expect(swaps).toBe(0);
  expect(late).toBeGreaterThan(0);
  expect(innovations / births).toBeGreaterThan(.06);
  expect(innovations / births).toBeLessThan(.18);
  expect(new Set(sim.animals.map(a => a.family)).size).toBeGreaterThan(45);
  expect(JSON.stringify(sim.save()).length).toBeLessThan(2_500_000);
}, 30000);

test('body plan changes the energy budget in native water', () => {
  const save = world().save();
  const ray = save.animals.find(a => a.genes.form === 1);
  ray.energy = 98;
  function swim(biome) {
    const sim = MossEcology.create(seed, () => biome, { ...save, animals: [ray], food: [] });
    advance(sim, 3);
    return sim.animals[0].energy;
  }
  expect(swim(3)).toBeGreaterThan(swim(1));
});

test('moving the same encounter across the five waters changes survival and the food supply', () => {
  const save = world().save();
  const visitor = { ...save.animals[0], id: 5, x: 3200, y: 2100, angle: 0, course: 0,
    energy: 40, age: 22, genes: { ...save.animals[0].genes, form: 4, diet: 'grazer', armor: 0, sense: 1 } };
  const hunter = { ...visitor, genes: { ...visitor.genes, diet: 'hunter' } };
  const algae = { ...save.food[0], x: 3200, y: 2100 };
  function encounter(region, animals, food = []) {
    const sim = MossEcology.create(seed, () => region, { ...save, animals, food, randomState: 3 });
    sim.step();
    return sim;
  }
  const caught = (region, age) => encounter(region, [hunter, { ...visitor, id: 11, age }]).animals.length === 1;
  expect(caught(0, 8)).toBe(true);
  expect(caught(1, 8)).toBe(false); // Fernwater foliage
  expect(caught(4, 8)).toBe(false); // Reef nursery
  expect(caught(4, 22)).toBe(true);
  const remains = region => encounter(region, [{ ...visitor, energy: 0 }]).food.find(f => f.kind === 'carrion');
  expect(remains(2).until - remains(0).until).toBeCloseTo(32);
  const meal = region => encounter(region, [visitor], [algae]).animals[0].energy;
  expect(meal(0) - meal(1)).toBeCloseTo(3);
  const target = region => encounter(region, [visitor], [{ ...algae, x: 3510 }]).animals[0].target;
  expect(target(0)).toBe(algae.id);
  expect(target(3)).toBe(0);
});

test('rain grows local food, expires, and spores stay inside the selected patch', () => {
  const sim = world({ ...world().save(), animals: [], food: [] });
  const distance = f => Math.hypot(f.x - 3200, f.y - 2100);
  sim.rain(3200, 2100);
  advance(sim, 19);
  expect(sim.rains).toHaveLength(0);
  expect(sim.food.filter(f => distance(f) <= 280).length).toBeGreaterThanOrEqual(29);
  sim.scatter(3200, 2100);
  const spores = sim.food.filter(f => f.kind === 'spore');
  expect(spores).toHaveLength(12);
  expect(spores.every(f => distance(f) <= 120)).toBe(true);
});

test('old wetland saves keep their hybrid anatomy, dual homes and ancestry, relocating once', () => {
  const sim = world();
  const a = sim.animals[0];
  const { terrain } = habitat;
  const { x, y, angle } = terrain.shelters[0];
  const point = { x: x + Math.sin(angle) * 105, y: y - Math.cos(angle) * 105 };
  expect(terrain.land(point.x,point.y)).toBe(true);
  Object.assign(a, point);
  a.genes.legacy = 0;
  delete a.species;
  const saved = JSON.parse(JSON.stringify(sim.save()));
  const migrated = world(saved);
  const heir = migrated.animals[0];
  expect(terrain.land(heir.x,heir.y)).toBe(false);
  expect(heir.species).toBeTruthy();
  expect(heir.history).toEqual(a.history);
  expect(heir.lifespan - a.age).toBeCloseTo(2 * (a.lifespan - a.age));
  expect(world(migrated.save()).animals[0]).toEqual(heir);
  for (const form of [0, a.genes.form]) {
    const restored = MossEcology.create(seed, () => MossEcology.homes[form], migrated.save());
    advance(restored, .35);
    expect(restored.animals[0].genes.legacy).toBe(0);
    expect(restored.animals[0].native).toBe(true);
  }
});

test('life events distinguish hunger, age, birth and the two ways to introduce life', () => {
  const saved = world().save();
  const animals = saved.animals.filter(a => a.genes.diet === 'grazer').slice(0, 3);
  const [hungry, old, parent] = animals;
  hungry.energy = .001;
  old.lifespan = old.age + .01;
  Object.assign(parent, { energy: 100, nextBrood: 0 });
  const sim = world({ ...saved, animals, food: [] });
  const events = [];
  sim.onLife = (kind, a, source) => events.push([kind, a.id, source?.id]);
  advance(sim, .4);
  const newborn = sim.animals.find(a => a.parentId === parent.id);
  const founder = sim.seedLife(1200, 800);
  const child = sim.bud(founder);
  expect(events).toHaveLength(5);
  expect(events).toEqual(expect.arrayContaining([
    ['hunger', hungry.id, undefined],
    ['age', old.id, undefined],
    ['birth', newborn.id, parent.id],
    ['seed', founder.id, undefined],
    ['mutation', child.id, founder.id]
  ]));
  expect(world(sim.save()).onLife).toBeNull();
});
