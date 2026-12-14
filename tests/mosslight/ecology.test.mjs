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

test('budding inherits a real pedigree, advances complexity and branches into other forms', () => {
  const sim = world();
  const founder = sim.seedLife(2200, 1700);
  const original = { ...founder.genes };
  let parent = founder;
  for (let i = 0; i < 14; i++) {
    const child = sim.bud(parent);
    expect(child.parentId).toBe(parent.id);
    expect(child.generation).toBe(parent.generation + 1);
    expect(child.family).toBe(founder.id);
    expect(child.history[0].genes).toEqual(original);
    expect(child.history.at(-1).genes).toEqual(parent.genes);
    expect(child.history.length).toBeLessThanOrEqual(8);
    if (parent.genes.stage < 5) expect(child.genes.stage).toBe(parent.genes.stage + 1);
    else expect(child.genes.form).not.toBe(parent.genes.form);
    parent = child;
  }
  expect(founder.genes).toEqual(original);
});

test('armor can save a grazer, and a successful hunt feeds both predator and scavenger', () => {
  // Replay the same encounter with a single changed trait.
  function encounter(armor) {
    const save = world().save();
    const hunter = save.animals.find(a => a.genes.diet === 'hunter');
    const prey = save.animals.find(a => a.genes.diet === 'grazer');
    const scavenger = save.animals.find(a => a.genes.diet === 'scavenger');
    Object.assign(hunter, { x: 3200, y: 2100, energy: 46, size: 160 });
    Object.assign(prey, { x: 3200, y: 2100, size: 82 });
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
  const initialGeneration = Math.max(...sim.animals.map(a => a.generation));
  const seasons = [];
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
  expect(sim.animals.some(a => a.generation > initialGeneration && a.genes.stage === 5)).toBe(true);
  expect(sim.animals.some(a => a.history.some(r => r.genes.form !== a.genes.form))).toBe(true);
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

test('rain grows local food, expires, and spores stay inside the selected patch', () => {
  const sim = world({ ...world().save(), animals: [], food: [] });
  const distance = f => Math.hypot(f.x - 2200, f.y - 1800);
  sim.rain(2200, 1800);
  advance(sim, 19);
  expect(sim.rains).toHaveLength(0);
  expect(sim.food.filter(f => distance(f) <= 280).length).toBeGreaterThanOrEqual(29);
  sim.scatter(2200, 1800);
  const spores = sim.food.filter(f => f.kind === 'spore');
  expect(spores).toHaveLength(12);
  expect(spores.every(f => distance(f) <= 120)).toBe(true);
});

test('a stage-five branch carries ancestral anatomy and a second home through save and reload', () => {
  const sim = world();
  let parent = sim.seedLife(300, 550);
  while (parent.genes.stage < 5) parent = sim.bud(parent);
  const child = sim.bud(parent);
  const legacy = parent.genes.form;
  expect(child.genes.legacy).toBe(legacy);
  expect(child.genes.form).not.toBe(legacy);
  const saved = JSON.parse(JSON.stringify(sim.save()));
  for (const form of [legacy, child.genes.form]) {
    const restored = MossEcology.create(seed, () => MossEcology.homes[form], saved);
    advance(restored, .35);
    const heir = restored.animals.find(a => a.id === child.id);
    expect(heir.genes.legacy).toBe(legacy);
    expect(heir.native).toBe(true);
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
