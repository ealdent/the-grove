import '../../arcade/mosslight/waters.js';

const { create, width, height } = MossWaters;
const lagoon = create('MOSS-4821');
const profile = ({ terrain }) => {
  const elevations = [];
  for (let y=50; y<height; y+=100) {
    for (let x=50; x<width; x+=100) elevations.push(terrain.clearance(x,y));
  }
  return elevations;
};

test('a seed recreates the coastline and shelters, a new seed moves whole regions', () => {
  const repeat = create('MOSS-4821');
  const other = create('Honeydew');
  expect(lagoon.habitat.terrain).toBe(lagoon.terrain);
  expect(profile(repeat)).toEqual(profile(lagoon));
  expect(repeat.terrain.shelters).toEqual(lagoon.terrain.shelters);
  const coast = profile(lagoon);
  const changed = profile(other).filter((h,i) => h * coast[i] < 0);
  expect(changed.length).toBeGreaterThan(coast.length * .2);
  expect(other.sites.some(([x,y],i) => lagoon.habitat(x,y) !== i)).toBe(true);
  for (const sea of [lagoon,other]) {
    const dry = profile(sea).filter(h => h<0);
    expect(dry.length / coast.length).toBeGreaterThan(.12);
    expect(dry.length / coast.length).toBeLessThan(.46);
    expect(sea.terrain.clearance(3200,2100)).toBeGreaterThan(190);
  }
});

test('a swimmer fits through each cave entrance and cannot see through the headland', () => {
  const { terrain } = lagoon;
  const kinds = new Set(terrain.shelters.map(s => s.kind));
  expect(kinds).toEqual(new Set(['log','roots','coral','cave']));
  let entrance;
  for (const s of terrain.shelters) {
    expect(terrain.shelter(s.x,s.y)).toBe(s);
    if (s.kind !== 'cave') continue;
    const dx = -Math.sin(s.angle), dy = Math.cos(s.angle);
    expect(terrain.clear(s.x,s.y,s.x+dx*175,s.y+dy*175,20)).toBe(true);
    expect(terrain.land(s.x-dx*105,s.y-dy*105)).toBe(true);
    if (!entrance) entrance=s;
  }
  expect(Math.abs(entrance.x-3200)).toBeLessThan(550);
  expect(Math.abs(entrance.y-2100)).toBeLessThan(300);
  expect(terrain.clear(3200,2100,entrance.x,entrance.y,20)).toBe(true);
  const x = 2810, y = 1880;
  const shore = terrain.water(x-170,y-115);
  expect(terrain.land(shore.x,shore.y)).toBe(false);
  expect(terrain.clearance(shore.x,shore.y)).toBeGreaterThanOrEqual(20);
});

test('water projection leaves safe points unchanged and puts stranded swimmers back in water', () => {
  const { terrain } = lagoon;
  const points = [];
  for (let y=0; y<=height; y+=140) for (let x=0; x<=width; x+=160) {
    const p = terrain.water(x,y,32);
    if (Math.min(p.x,width-p.x,p.y,height-p.y,terrain.clearance(p.x,p.y)) < 32) points.push(p);
    if (Math.min(x,width-x,y,height-y,terrain.clearance(x,y)) >= 32 && (x!==p.x || y!==p.y)) points.push(p);
  }
  expect(points).toEqual([]);
  const { x, y } = terrain.shelters[0];
  const far = terrain.water(x-500,y-440);
  expect(terrain.clear(x,y,far.x,far.y)).toBe(false);
  expect(terrain.clear(far.x,far.y,x,y)).toBe(false);
});
