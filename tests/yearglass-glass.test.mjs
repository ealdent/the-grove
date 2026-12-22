import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Yearglass holds together by arithmetic: a pane has to break into pieces that
// still fill it, the picture must not jump as it does, and falling into any
// piece has to end exactly on the next pane. None of that needs a browser, so
// take those sections of the demo as they sit and check them here.
const demoPath = new URL('../shaders/yearglass-shader-demo.html', import.meta.url);
const START = '/* ---------------- the year ----------------';
const END = '/* ---------------- engine ----------------';

const demo = await readFile(demoPath, 'utf8');
const from = demo.indexOf(START), to = demo.indexOf(END);
assert.ok(from >= 0 && to > from, 'demo block markers not found');
const G = new Function(demo.slice(from, to) + `
return { LEAVES, THICK, LINGER, FALL, SOUNDS, soundCode, growTree, framePane, viewWindow, facing, breakGlass,
  posePieces, reproject, windowMatrix, qAxes, seenBy, add, sub, mul };`)();
const { add, sub, mul, qAxes, seenBy } = G;

const PANES = {
  desktop: G.framePane(1600, 900, [0, 0, 0, 306], false),
  small: G.framePane(820, 1180, [160, 0, 90, 0], false),
  phone: G.framePane(390, 844, [0, 0, 0, 0], true),
  'phone on its side': G.framePane(844, 390, [0, 0, 0, 0], true)
};

// The ray a point of a window's picture is seen along, -1..1 each way.
const ray = (w, x, y) => {
  const [ax, ay] = qAxes(w.q);
  return sub(add(w.at, add(mul(ax, x * w.hx), mul(ay, y * w.hy))), w.eye);
};
// Where in a window's picture a ray from its eye falls.
const seenAt = (w, d) => {
  const v = seenBy(qAxes(w.q), d), at = seenBy(qAxes(w.q), sub(w.at, w.eye)), k = at[2] / v[2];
  return [(v[0] * k - at[0]) / w.hx, (v[1] * k - at[1]) / w.hy];
};
const inside = (shape, x, y) => shape.every((a, i) => {
  const b = shape[(i + 1) % shape.length];
  return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= -1e-9;
});
const scene = (frame, glass, turn, rise, more) => {
  glass.toward = frame.fill ? [0, 0, 0, 1] : G.facing(turn, Math.atan2(rise, 3.6));
  return {
    glass, season: 1.7, span: 1.6, shift: 0, dive: 0, pick: glass.choice,
    view: G.viewWindow(frame, turn, rise), next: { view: G.viewWindow(frame, -0.5, 0.2), season: 2.5 }, ...more
  };
};

test('a struck pane breaks into about as many pieces as asked for, and they still fill it', () => {
  for (const [name, frame] of Object.entries(PANES)) {
    const whole = 4 * frame.pane[0] * frame.pane[1];
    for (const count of [12, 60, 84, 160]) {
      for (const [x, y] of [[0.17, 0.12], [0, 0], [-0.97, 0.97], [0.9, -0.3]]) {
        for (const seed of [1, 5, 77]) {
          const at = `${name}, ${count} pieces, struck at ${x} ${y}, seed ${seed}`;
          const { pieces, choice, verts } = G.breakGlass(frame, [x * frame.pane[0], y * frame.pane[1]], count, seed);
          const area = pieces.reduce((sum, p) => sum + p.area, 0);
          assert.ok(Math.abs(area / whole - 1) < 1e-6, `${at}: the pieces cover ${(area / whole * 100).toFixed(3)}% of it`);
          assert.ok(Math.abs(pieces.length - count) <= Math.max(5, count * 0.12), `${at}: got ${pieces.length}`);
          assert.ok(choice >= 0 && !pieces[choice].splinter, `${at}: nothing worth falling into`);
          assert.ok(verts.every(Number.isFinite), `${at}: a broken number in its shape`);
          for (const p of pieces) assert.ok(p.ri > 0 && inside(p.shape, 0, 0), `${at}: a piece whose middle is outside it`);
        }
      }
    }
  }
});

test('the same blow breaks it the same way', () => {
  const again = () => JSON.stringify(G.breakGlass(PANES.desktop, [0.2, 0.1], 84, 5).pieces);
  assert.equal(again(), again());
});

test('the picture does not jump when it is struck', () => {
  for (const [name, frame] of Object.entries(PANES)) {
    const glass = G.breakGlass(frame, [0.2, 0.1], 84, 5), s = scene(frame, glass, -0.2, 0.17, { tau: 0 });
    const matrix = G.windowMatrix(s.view, 0.01), toward = qAxes(s.view.q)[2];
    let worst = 0;
    for (const p of G.posePieces(s)) {
      const m = G.reproject(p, 0, matrix, toward);
      for (const [x, y] of p.s.shape) {
        const face = add(p.c, add(add(mul(p.axes[0], x), mul(p.axes[1], y)), mul(p.axes[2], G.THICK)));
        const on = seenAt(s.view, sub(face, s.view.eye)); // where this corner is on the screen
        const [u, v, w] = [0, 1, 2].map(r => m[r] * x + m[3 + r] * y + m[6 + r]); // and what it shows
        worst = Math.max(worst, Math.abs(u / w - on[0]), Math.abs(v / w - on[1]));
      }
    }
    assert.ok(worst < 0.003, `${name}: the picture moves by ${(worst * 50).toFixed(2)}% of the screen`);
  }
});

test('falling into any piece ends exactly on the next pane, edge to edge', () => {
  for (const [name, frame] of Object.entries(PANES)) {
    const glass = G.breakGlass(frame, [-0.3 * frame.pane[0], 0.4 * frame.pane[1]], 84, 9);
    let landed = 0;
    glass.pieces.forEach((piece, pick) => {
      if (piece.splinter) return;
      const s = scene(frame, glass, 0.13, 0.24, { tau: G.LINGER + G.FALL, dive: 1, pick });
      const hero = G.posePieces(s)[pick], at = seenBy(hero.axes, sub(s.view.eye, hero.c));
      assert.ok(hero.alpha > 0.999 && hero.fx < 0.001, `${name}, piece ${pick}: still looks like glass`);
      for (const x of [-1, -0.4, 0, 0.7, 1]) for (const y of [-1, -0.5, 0, 0.3, 1]) {
        // from the eye to the piece's face, and on through its picture
        const d = seenBy(hero.axes, ray(s.view, x, y)), t = (G.THICK - at[2]) / d[2];
        const px = at[0] + d[0] * t, py = at[1] + d[1] * t;
        assert.ok(inside(piece.shape, px, py), `${name}, piece ${pick}: its edge shows at ${x} ${y}`);
        const seen = seenAt(s.next.view, ray(hero.window, px / hero.half[0], py / hero.half[1]));
        const off = Math.max(Math.abs(seen[0] - x), Math.abs(seen[1] - y));
        assert.ok(off < 5e-4, `${name}, piece ${pick}: off by ${(off * 50).toFixed(3)}% of the screen at ${x} ${y}`);
      }
      assert.ok(Math.hypot(...sub(hero.window.eye, s.next.view.eye)) < 1e-9, `${name}, piece ${pick}: seen from somewhere else`);
      landed++;
    });
    assert.ok(landed > 50, `${name}: only ${landed} pieces to fall into`);
  }
});

test('the tree is the same tree every time, and has the leaves it says it has', () => {
  const tree = G.growTree(1), again = G.growTree(1);
  assert.equal(tree.count, G.LEAVES);
  assert.equal(tree.leaves.byteLength, G.LEAVES * 28);
  assert.deepEqual(new Uint8Array(tree.leaves), new Uint8Array(again.leaves));
  assert.ok(tree.wood.every(Number.isFinite) && new Float32Array(tree.leaves.slice(0, 28 * 1000)).length === 7000);
  const thin = G.growTree(0.3);
  assert.ok(Math.abs(thin.count / G.LEAVES - 0.3) < 0.01, 'a thinner tree has fewer leaves in proportion');
});

test('every sound stays within range and dies away to silence', () => {
  for (const [name, make] of Object.entries(G.SOUNDS)) {
    const sides = make();
    assert.equal(sides.length, 2, name);
    let peak = 0;
    for (const side of sides) for (const v of side) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 0.1 && peak <= 1, `${name}: peaks at ${peak}`);
    for (const side of sides) assert.ok(Math.abs(side.at(-1)) < 1e-2, `${name}: ends with a click`);
  }
});

test('the text handed to the sound thread makes the same sounds, with nothing else to lean on', () => {
  const sent = {};
  new Function('postMessage', G.soundCode())(([name, sides]) => { sent[name] = sides; });
  assert.deepEqual(Object.keys(sent), Object.keys(G.SOUNDS));
  for (const name of ['crack', 'ring']) assert.deepEqual(sent[name], G.SOUNDS[name](), name);
});
