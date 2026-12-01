// Assembles the brainstorm board into one self-contained HTML file.
//
//   node design-system/brainstorm/build.mjs            -> round-1.html (everything)
//   node design-system/brainstorm/build.mjs a c        -> tmp/preview-a-c.html (just those sections)
//
// Section ids: intro, a, b, c, d, e, f, shared.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tooth, cloud, speck, fleck, dataUri } from './src/tex.mjs';
import { directions, player } from './src/player.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, 'src', f), 'utf8');

const textures = {
  '--tx-tooth': tooth({ freq: 0.6, oct: 4, relief: 0.5, k: 1.0 }),
  '--tx-tooth-coarse': tooth({ freq: 0.4, oct: 4, relief: 0.7, k: 1.0, seed: 3 }),
  '--tx-cloud': cloud({ k: 0.08, freq: 0.009 }),
  '--tx-speck': speck({ freq: 1.1, gain: 10, cut: 6.95 }),
  '--tx-speck-heavy': speck({ freq: 0.9, gain: 9, cut: 6.1 }),
  '--tx-fleck': fleck(),
};
const textureCss = `.board{${Object.entries(textures).map(([k, v]) => `${k}:${dataUri(v)}`).join(';')}}`;

const order = ['intro', 'a', 'b', 'c', 'd', 'e', 'f', 'shared'];
const only = process.argv.slice(2).filter((a) => order.includes(a));
const ids = only.length ? only : order;

const css = [textureCss, read('base.css'), ...directions.map((d) => read(`dir-${d.id}.css`))].join('\n');

const section = (id) => {
  let html = read(`${id}.html`);
  const d = directions.find((x) => x.id === id);
  if (d) html = html.replace('{{PLAYER}}', player(d));
  return html;
};

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Paper and ink: six directions</title>
<style>
${css}
</style>
</head>
<body>
<div class="board" data-finish="press">
${read('defs.svg')}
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
  : join(here, 'round-1.html');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, page);
console.log(`${out}  ${(page.length / 1024).toFixed(1)} KB`);
