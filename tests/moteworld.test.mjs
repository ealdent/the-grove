import { readFileSync } from 'node:fs';

// Run the same inline simulation and palette as the arcade. Drive time explicitly
// so the comparisons describe a given number of ticks on fast and slow machines.
let m, E, x, floor;
beforeAll(() => {
  const page = readFileSync(new URL('../arcade/moteworld.html', import.meta.url), 'utf8');
  document.body.innerHTML = page.split('<body>')[1].split('<script>')[0];
  document.querySelector('#stage').getBoundingClientRect = () => ({ width: 560, height: 440 });
  HTMLCanvasElement.prototype.getContext = mode => mode === '2d' ? {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, drawImage() {}, clearRect() {}, fillRect() {},
  } : null;
  window.matchMedia = () => ({ matches: true });
  window.requestAnimationFrame = () => 0;
  localStorage.setItem('moteworld.help', '1');
  localStorage.setItem('moteworld.sound', '0');
  history.replaceState(null, '', '#blank-aabbcc');
  const math = Object.create(Math);
  math.random = () => 0.23456; // Seed the simulation's separate motion RNG.
  new Function('Math', page.split('<script>')[1].split('</script>')[0])(math);
  m = window.__mote;
  E = m.EL;
});

beforeEach(() => {
  m.newWorld('blank', 0xaabbcc);
  m.set('running', false);
  m.set('tool', 'paint');
  const [w, , left, top] = m.view;
  x = Math.floor((m.cam[0] + w / 2) / 5) * 5;
  floor = m.surfaceAt(left + (w >> 1), top) + m.origin[1];
});

function paint(dx, dy, width, height, material) {
  const [ox, oy] = m.origin;
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++)
    m.paint(x + dx + i - ox, floor + dy + j - oy, material);
}
function run(n) { for (let i = 0; i < n; i++) m.step(); }
function positions(t) {
  const cells = [], { type } = m.arrays(), [ox, oy] = m.origin;
  for (let i = 0; i < type.length; i++) if (type[i] === t)
    cells.push([ox + i % m.W, oy + Math.floor(i / m.W)]);
  return cells;
}

test('a thin pier holds up its roof across zooms, until the footing is cut', () => {
  paint(-6, -30, 1, 30, E.WALL);
  paint(-24, -35, 49, 5, E.WALL);
  run(10);
  const before = positions(E.WALL);
  expect(before).toHaveLength(275);
  m.zoom(-1);
  expect(m.builtSupport(true)).toBe(0);
  run(40);
  m.zoom(1);
  expect(positions(E.WALL)).toEqual(before);
  paint(-6, -3, 1, 3, 0);
  expect(m.builtSupport(true)).toBe(272);
  run(20);
  expect(m.viewCounts().WALL || 0).toBeLessThan(272);
});

test('a house on a slope reaches the ground at both ends', () => {
  paint(-10, -4, 10, 4, E.ROCK);
  const col = x - m.origin[0], row = m.stampRow('HOUSE', col, floor - 30 - m.origin[1]);
  m.stampAt('HOUSE', col, row, 1, false);
  for (let y = floor - 4; y < floor; y++) expect(m.cell(col + 4, y - m.origin[1])).toBe(E.WOOD);
  m.zoom(-1);
  run(40);
  m.zoom(1);
  expect(m.builtSupport(true)).toBe(0);
  expect(m.cell(x + 4 - m.origin[0], floor - 1 - m.origin[1])).toBe(E.WOOD);
});

test('settled soil stays in place while time passes at wider and closer scales', () => {
  // A 45° slope at rest. Every grain has support below and on both diagonals.
  for (let row = 0; row < 30; row++) paint(-row, -30 + row, 2 * row + 1, 1, E.SOIL);
  const before = positions(E.SOIL);
  expect(before).toHaveLength(900);
  run(30);
  expect(positions(E.SOIL)).toEqual(before);
  m.zoom(-1);
  run(80);
  m.zoom(1);
  expect(positions(E.SOIL)).toEqual(before);
  m.pan(0, Math.round(floor - m.cam[1] - m.view[1] / 2 - 8));
  m.zoom(1);
  const close = positions(E.SOIL);
  expect(close).toHaveLength(22500);
  run(60);
  expect(positions(E.SOIL)).toEqual(close);
});

test('zoom does not suspend loose sand in mid-air', () => {
  paint(-5, -150, 10, 10, E.SAND);
  m.zoom(-1);
  expect(positions(E.SAND)).toHaveLength(4);
  run(40);
  const pile = positions(E.SAND);
  expect(pile).toHaveLength(4);
  expect(pile.every(([, y]) => y >= floor / 5 - 2)).toBe(true);
});

test('a coarse eraser reaches a fine detail too small to draw at that scale', () => {
  paint(0, -110, 1, 1, E.WALL);
  m.zoom(-2);
  expect(positions(E.WALL)).toHaveLength(0);
  m.paint(Math.floor(x / 25) - m.origin[0], Math.floor((floor - 110) / 25) - m.origin[1], 0);
  m.zoom(2);
  expect(positions(E.WALL)).toHaveLength(0);
});

test('fractional zoom keeps a point under the pointer and accepts sub-cell pans', () => {
  const anchor = [m.view[0] * 0.37, m.view[1] * 0.61];
  const point = () => m.bend(...anchor).map((v, i) => (m.cam[i] + v) * 5 ** m.level);
  const [a, b] = point();
  for (const delta of [0.25, 0.6, 0.4, -1.8, 0.55]) {
    m.zoom(delta, ...anchor);
    expect(point()[0]).toBeCloseTo(a, 6);
    expect(point()[1]).toBeCloseTo(b, 6);
  }
  expect(m.magnification).toBeCloseTo(1);
  m.pan(0.25, -0.125);
  expect(point()[0]).toBeCloseTo(a + 0.25);
  expect(point()[1]).toBeCloseTo(b - 0.125);
});

test('a falling stream lands while the camera is over one viewport away', () => {
  const dx = Math.round(m.view[0] * 1.1);
  m.prefetch(10000);
  paint(-50, -25, 101, 1, E.ROCK);
  paint(0, -160, 9, 8, E.SAND);
  m.pan(dx, 0);
  m.prefetch(10000);
  run(90);
  m.pan(-dx, 0);
  const sand = positions(E.SAND);
  expect(sand).toHaveLength(72);
  expect(sand.every(([, y]) => y >= floor - 45 && y < floor - 25)).toBe(true);
});

test('weather and solid mantle can occupy one spot and erase independently', () => {
  paint(0, -100, 5, 5, E.CLOUD);
  paint(0, -100, 1, 1, E.MANTLE);
  const index = () => (floor - 100 - m.origin[1]) * m.W + x - m.origin[0];
  const water = m.arrays().veil[index()];
  expect(water).toBeGreaterThan(0);
  m.zoom(-1);
  m.zoom(1);
  expect(m.arrays().type[index()]).toBe(E.MANTLE);
  paint(0, -100, 1, 1, 0);
  expect(m.arrays().type[index()]).toBe(0);
  expect(m.arrays().veil[index()]).toBe(water);
  paint(0, -100, 1, 1, 0);
  expect(m.arrays().veil[index()]).toBe(0);
});

test('a thin cloud keeps its water without becoming a solid square up close', () => {
  m.zoom(-1);
  const col = Math.floor(x / 5) - m.origin[0], row = Math.floor((floor - 100) / 5) - m.origin[1];
  m.paint(col, row, E.CLOUD);
  m.arrays().veil[row * m.W + col] = 3;
  m.zoom(1);
  const drops = m.arrays().veil.filter(Boolean);
  expect(drops.reduce((sum, n) => sum + n, 0)).toBe(3 * 25);
  expect(drops.length).toBeLessThan(25);
});

test('a storage quota smaller than the weather history still saves the built world', () => {
  paint(-12, -100, 24, 20, E.CLOUD);
  paint(0, -100, 3, 3, E.ROCK);
  m.persist();
  const key = 'moteworld.w.blank-aabbcc';
  const full = JSON.parse(localStorage.getItem(key));
  expect(full.sky.length).toBeGreaterThan(0);
  const limit = JSON.stringify({ ...full, sky: [] }).length + 10;
  const write = Storage.prototype.setItem;
  try {
    Storage.prototype.setItem = function (k, v) {
      if (k === key && v.length > limit) throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, k, v);
    };
    localStorage.removeItem(key);
    m.persist();
  } finally {
    Storage.prototype.setItem = write;
  }
  const saved = JSON.parse(localStorage.getItem(key));
  expect(saved.chunks).toEqual(full.chunks);
  expect(m.arrays().veil.some(Boolean)).toBe(true);
  m.newWorld('blank', saved.seed, saved);
  expect(positions(E.ROCK).filter(([, y]) => y < floor)).toHaveLength(9);
});

test('PICK copies a visible material into the brush without painting over it', () => {
  const screen = document.querySelector('#screen');
  const [width, height] = m.view;
  screen.getBoundingClientRect = () => ({ left: 0, top: 0, width, height });
  paint(0, -100, 1, 1, E.MANTLE);
  document.querySelector('[data-tool="pick"]').click();
  const [cx, cy] = m.cam;
  screen.dispatchEvent(new MouseEvent('pointerdown', { clientX: x - cx, clientY: floor - 100 - cy }));
  expect(document.querySelector('[data-tool].on').dataset.tool).toBe('paint');
  expect(document.querySelector('[data-el].on').textContent).toBe('MANTLE');
  expect(positions(E.MANTLE)).toHaveLength(1);
  expect(m.edits).toBe(0);
});

test('aquatic life needs water and kelp roots on the submerged bed', () => {
  paint(-5, -12, 11, 12, E.WATER);
  paint(1, -18, 1, 1, E.FISH);
  expect(positions(E.FISH)).toHaveLength(0);
  paint(1, -8, 1, 1, E.FISH);
  expect(positions(E.FISH)).toEqual([[x + 1, floor - 8]]);
  paint(-4, -6, 1, 1, E.SAND);
  expect(positions(E.SAND)).toEqual([[x - 4, floor - 6]]);
  m.stampAt('KELP BED', x - m.origin[0], floor - 30 - m.origin[1], 1, false);
  const kelp = positions(E.VINE);
  expect(kelp.length).toBeGreaterThan(0);
  expect(kelp.every(([, y]) => y === floor - 1)).toBe(true);
});

test('the palette tracks scale and restores a selected animal on return', () => {
  const option = t => document.querySelector('[data-el="' + t + '"]');
  expect(option(E.SMOKE)).toBeNull();
  expect(option(E.BLAST)).toBeNull();
  document.querySelector('[data-group="Life"]').click();
  option(E.FISH).click();
  document.querySelector('[data-tool="stamp"]').click();
  document.querySelector('[data-stamp="2"]').click();
  const home = m.cam;
  m.zoom(-3);
  expect(option(E.BEE)).toBeNull();
  expect(option(E.FISH)).toBeNull();
  expect(option(E.TOWN)).toBeTruthy();
  expect(option(E.MANTLE)).toBeTruthy();
  m.zoom(3);
  expect(m.cam).toEqual(home);
  expect(option(E.FISH).getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('[data-stamp].on').textContent).toBe('BRIDGE');
  m.zoom(3);
  expect(option(E.MICROBE)).toBeTruthy();
  expect(option(E.BEE)).toBeNull();
});

test('the sun and moon keep their places in the world at every scale, in view only from orbit', () => {
  m.set('dayT', 0.31);
  m.set('moonAge', 0.4);
  // The place in the world where a body is drawn, against where it is:
  // its distance from the planet's centre, above its own point on the ring.
  const error = body => {
    const sky = m.sky(), scale = 5 ** m.level, drawn = sky[body];
    const [x, y] = m.bend(drawn.x, drawn.y);
    const turn = sky.hourAt(0) - (body === 'moon' ? sky.moonAge : 0) - 0.5;
    const around = (m.cam[0] + x) * scale - turn * sky.C;
    const height = (m.cam[1] + y) * scale - (sky.sea + sky.R - sky[body + 'Dist']);
    return Math.max(Math.abs(around - sky.C * Math.round(around / sky.C)), Math.abs(height)) / scale;
  };
  for (const step of [0.4, 1, 1.6, -3, -2.3, -1.7, -2]) {
    m.zoom(step);
    m.pan(7.25, -3.5);
    expect(error('sun')).toBeLessThan(0.01);
    expect(error('moon')).toBeLessThan(0.01);
    expect(m.sky().sun.v).toBe(0);
    if (m.level < 6) expect(m.sky().moon.v).toBe(0);
  }
  expect(m.level).toBe(6);
  // Raise the view and bring a first-quarter moon overhead at dusk.
  m.pan(0, -1e7);
  const { C, lens } = m.sky();
  m.set('dayT', (0.75 + (m.cam[0] + m.view[0] / 2 + lens[1]) * 5 ** 6 / C) % 1);
  m.set('moonAge', 0.25);
  const sky = m.sky();
  expect(sky.moon.v).toBe(1);
  expect(sky.moon.x).toBeCloseTo(m.view[0] / 2);
  expect(sky.moon.r).toBeCloseTo(sky.moonRad / 5 ** 6);
  expect([sky.moon.dx, sky.moon.dy, sky.moon.t]).toEqual([1, expect.closeTo(0), 0]);
  expect(sky.sun.v).toBe(0);
  expect(error('moon')).toBeLessThan(0.01);
});
