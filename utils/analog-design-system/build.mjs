// Assembles the board into one self-contained HTML file.
//
//   node utils/analog-design-system/build.mjs          -> utils/analog-design-system.html (the page on the site)
//   node utils/analog-design-system/build.mjs --frame  -> tmp/analog-design-system-frame.html (the board alone)
//   node utils/analog-design-system/build.mjs a c      -> tmp/preview-a-c.html (just those sections, also alone)
//
// Section ids: moondog, intro, a, b, c, d, e, f, shared.
//
// The board alone has no background, no width of its own and no title, so it
// can sit inside a host that brings those (a chat frame, another page). On
// the site it is wrapped in src/page.html and src/page.css.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inkDefs, edgeCss, edges, defaultEdge } from './src/ink.mjs';
import { directions, player } from './src/player.mjs';
import { paletteCss, palettePicker, directionText, swatches, thin, wordInks, sheetCards, defaultPalette } from './src/palettes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, 'src', f), 'utf8');

const order = ['moondog', 'intro', 'a', 'b', 'c', 'd', 'e', 'f', 'shared'];
const args = process.argv.slice(2);
const only = args.filter((a) => order.includes(a));
const ids = only.length ? only : order;
const alone = only.length > 0 || args.includes('--frame');

const defs = read('defs.svg').replace('{{INK}}', inkDefs());

// A plate or sleeve is a stack of layers, one per pass through the press. Each
// layer is its own <svg>, so its edge filter works in screen pixels whatever
// size the artwork is shown at. A pass that belongs to one palette (lettering
// that names its inks) is only shown in that palette.
const passes = (prefix) =>
  [...defs.matchAll(new RegExp(`<g id="(${prefix}-\\d+)" data-ps="([^"]+)"(?: data-pal="([^"]+)")?`, 'g'))].map((m) => ({ id: m[1], kinds: m[2].split(' '), pal: m[3] }));
const stack = (prefix, box) =>
  passes(prefix)
    .map(({ id, kinds, pal }) => `<svg class="ps ${kinds.map((k) => (k === 'ov' ? 'ov' : `ps-${k}`)).join(' ')}${pal ? ` in-${pal}` : ''}" viewBox="0 0 ${box}" aria-hidden="true"><use href="#${id}"/></svg>`)
    .join('');
const plate = (id, label) => `<div class="plate" role="img" aria-label="${label}">${stack(`p${id}`, '400 500')}</div>`;
const sleeve = (id, label) => `<div class="sleeve" role="img" aria-label="${label}">${stack(`s${id}`, '200 200')}</div>`;
const poster = (label) => `<div class="mdposter" role="img" aria-label="${label}">${stack('pm', '300 200')}</div>`;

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

const css = [...(alone ? [] : [read('page.css')]), edgeCss(), read('base.css'), ...directions.map((d) => read(`dir-${d.id}.css`)), paletteCss()].join('\n');

const section = (id) => {
  let html = read(`${id}.html`);
  const d = directions.find((x) => x.id === id);
  if (d) {
    const text = directionText(id);
    html = html.replace('{{PLAYER}}', player(d, sleeve)).replace('{{CAPTION}}', text.caption).replace('{{INKS}}', text.inks).replace('{{NIGHT}}', text.night);
  }
  return html
    .replace(/\{\{PLATE (\w)\|([^}]*)\}\}/g, (_, p, label) => plate(p, label))
    .replace('{{EDGES}}', edgePicker())
    .replace('{{LADDER}}', ladder())
    .replace('{{PALS}}', palettePicker())
    .replace('{{SWATCHES}}', swatches())
    .replace('{{THIN}}', thin())
    .replace('{{WORDS}}', wordInks())
    .replace('{{SHEETS}}', sheetCards(poster));
};

const board = `<div class="board" data-edge="${defaultEdge}" data-pal="${defaultPalette}">
${defs}
${ids.map(section).join('\n')}
</div>`;
const script = read('board.js');

// Slots are filled through functions, so a "$" in the board is never read as
// a replacement pattern.
const page = alone
  ? `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Analog design system: the board alone</title>
<style>
${css}
</style>
</head>
<body>
${board}
<script>
${script}
</script>
</body>
</html>
`
  : read('page.html')
      .replace('{{CSS}}', () => css)
      .replace('{{BOARD}}', () => board)
      .replace('{{SCRIPT}}', () => script);

const tmp = join(here, '..', '..', 'tmp');
const out = only.length
  ? join(tmp, `preview-${ids.join('-')}.html`)
  : alone
    ? join(tmp, 'analog-design-system-frame.html')
    : join(here, '..', 'analog-design-system.html');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, page);
console.log(`${out}  ${(page.length / 1024).toFixed(1)} KB`);
