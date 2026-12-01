// Assembles the brainstorm board into one self-contained HTML file.
//
//   node design-system/brainstorm/build.mjs            -> round-2.html (everything)
//   node design-system/brainstorm/build.mjs a c        -> tmp/preview-a-c.html (just those sections)
//
// Section ids: intro, a, b, c, d, e, f, shared.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inkDefs, edgeCss, edges, defaultEdge } from './src/ink.mjs';
import { directions, player } from './src/player.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, 'src', f), 'utf8');

const order = ['intro', 'a', 'b', 'c', 'd', 'e', 'f', 'shared'];
const only = process.argv.slice(2).filter((a) => order.includes(a));
const ids = only.length ? only : order;

const defs = read('defs.svg').replace('{{INK}}', inkDefs());

// A plate or sleeve is a stack of layers, one per pass through the press. Each
// layer is its own <svg>, so its edge filter works in screen pixels whatever
// size the artwork is shown at.
const passes = (prefix) =>
  [...defs.matchAll(new RegExp(`<g id="(${prefix}-\\d+)" data-ps="([^"]+)"`, 'g'))].map((m) => ({ id: m[1], kinds: m[2].split(' ') }));
const stack = (prefix, box) =>
  passes(prefix)
    .map(({ id, kinds }) => `<svg class="ps ${kinds.map((k) => (k === 'ov' ? 'ov' : `ps-${k}`)).join(' ')}" viewBox="0 0 ${box}" aria-hidden="true"><use href="#${id}"/></svg>`)
    .join('');
const plate = (id, label) => `<div class="plate" role="img" aria-label="${label}">${stack(`p${id}`, '400 500')}</div>`;
const sleeve = (id, label) => `<div class="sleeve" role="img" aria-label="${label}">${stack(`s${id}`, '200 200')}</div>`;

// The edge picker: one swatch per edge, each looking at the same corner
// through the loupe.
const edgePicker = () =>
  edges
    .map((e) => `<button class="stock edge edge-${e.id}" type="button" role="radio" aria-checked="${e.id === defaultEdge}" data-edge="${e.id}"><svg viewBox="0 0 136 96" aria-hidden="true"><use href="#lp"/></svg><b>${e.name}</b><span>${e.note}</span></button>`)
    .join('\n    ');

// The same edges at actual size, side by side: every edge that presses at all
// (so not Cut), each on a swatch that keeps its own edge whatever is picked.
const ladder = () =>
  edges
    .filter((e) => e.base)
    .map((e) => `<div class="stock rung edge-${e.id}"><div class="sp"><i class="sp-block"></i><i class="sp-disc"></i></div><div class="sp"><span class="sp-fill">Add</span><span class="sp-ring">Share</span></div><div class="sp"><span class="sp-big">Aa</span><i class="sp-rule"></i></div><b>${e.name}</b></div>`)
    .join('\n    ');

const css = [edgeCss(), read('base.css'), ...directions.map((d) => read(`dir-${d.id}.css`))].join('\n');

const section = (id) => {
  let html = read(`${id}.html`);
  const d = directions.find((x) => x.id === id);
  if (d) html = html.replace('{{PLAYER}}', player(d, sleeve));
  return html
    .replace(/\{\{PLATE (\w)\|([^}]*)\}\}/g, (_, p, label) => plate(p, label))
    .replace('{{EDGES}}', edgePicker())
    .replace('{{LADDER}}', ladder());
};

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Where the ink stops</title>
<style>
${css}
</style>
</head>
<body>
<div class="board" data-edge="${defaultEdge}">
${defs}
${ids.map(section).join('\n')}
</div>
<script>
${read('board.js')}
</script>
</body>
</html>
`;

const out = only.length
  ? join(here, '..', '..', 'tmp', `preview-${ids.join('-')}.html`)
  : join(here, 'round-2.html');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, page);
console.log(`${out}  ${(page.length / 1024).toFixed(1)} KB`);
