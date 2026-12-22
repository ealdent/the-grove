import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Yearglass's Download button builds a page of its own from the demo's own
// script: everything from the year to the engine, verbatim, plus the settings
// on screen. Build one here from the file as it sits and check that it stands
// alone: three scripts that parse, the settings carried over, and an engine
// that defines itself without anything the download leaves behind.
const demoPath = new URL('../shaders/yearglass-shader-demo.html', import.meta.url);
const BUILDER = '/* ---------------- download page ----------------';

const LOOK = {
  day: 141.26,
  span: 8.5,
  pieces: 40,
  speed: 1,
  sound: false,
  auto: true,
  interactive: true,
  fill: 'auto',
  detail: 1,
  hit: [-0.31234, 0.5],
  seed: 12,
  piece: 7,
  time: 6.7891,
  date: 'May 21',
  phase: 'broken',
  from: 'https://example.test/shaders/yearglass-shader-demo.html'
};

// The demo's main script, as document.currentScript.textContent sees it.
async function demoScript() {
  const page = await readFile(demoPath, 'utf8');
  const open = page.indexOf('<script>', page.indexOf('<body>')) + '<script>'.length;
  return page.slice(open, page.indexOf('</script>', open));
}

async function download(look = LOOK) {
  const script = await demoScript();
  const at = script.indexOf(BUILDER);
  assert.ok(at >= 0, 'download page section not found');
  const { buildDownload } = new Function(script.slice(at, script.lastIndexOf('})();')) +
    '\nreturn { buildDownload };')();
  return { script, file: buildDownload(script, look) };
}

// The page's scripts, past the opening comment (whose usage example has a <script> of its own).
const pageOf = html => html.slice(html.indexOf('-->') + 3);
const scriptsOf = html => [...pageOf(html).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
const settingsOf = html => new Function(scriptsOf(html)[0] + '\nreturn YEARGLASS;')();

// Whole lines, from the one holding `from` up to the one holding `to`.
const linesBetween = (text, from, to) => {
  const start = text.indexOf(from);
  return text.slice(text.lastIndexOf('\n', start) + 1, text.lastIndexOf('\n', text.indexOf(to, start)) + 1);
};

test('the download is one page whose scripts all parse', async () => {
  const { file } = await download();
  assert.equal(file.name, 'yearglass.html');
  assert.match(file.html, /^<!doctype html>\n<!--\n/);
  assert.equal((pageOf(file.html).match(/<script/g) || []).length, 3, 'settings, engine and start, nothing else');
  const scripts = scriptsOf(file.html);
  assert.equal(scripts.length, 3);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script));
  assert.ok(file.html.includes('Set the way you left it: May 21 in the middle of the crown, 40 pieces, in pieces.'));
  assert.ok(file.html.includes('From https://example.test/shaders/yearglass-shader-demo.html'));
  assert.ok(!/\b(?:src|href)=/.test(pageOf(file.html)), 'it should ask for no other file');
});

test('it carries the settings that were on screen', async () => {
  const { file } = await download();
  assert.deepEqual(settingsOf(file.html), {
    day: 141.3,
    span: 8.5,
    pieces: 40,
    speed: 1,
    sound: false,
    auto: true,
    interactive: true,
    fill: 'auto',
    detail: 1,
    hit: [-0.31234, 0.5],
    seed: 12,
    piece: 7,
    time: 6.79
  });
});

test('every setting the engine knows is in the file, and no other', async () => {
  const { script, file } = await download();
  const defaults = new Function(linesBetween(script, 'const YEARGLASS_DEFAULTS = {', 'const IDLE = ') + '\nreturn YEARGLASS_DEFAULTS;')();
  const { time, ...rest } = settingsOf(file.html);
  assert.equal(typeof time, 'number');
  assert.deepEqual(Object.keys(rest).sort(), Object.keys(defaults).sort());
});

test("its engine is the demo's own code, from the year to the engine, and needs nothing else", async () => {
  const { script, file } = await download();
  const engine = scriptsOf(file.html)[1];
  const code = linesBetween(script, '/* ---------------- the year ----------------', '/* ---------------- controls ----------------');
  for (const part of ['function growTree(', 'function breakGlass(', 'void main()', 'function createGlassSound(', 'function createYearglass(']) {
    assert.ok(code.includes(part), `section markers moved: ${part} is not between them`);
  }
  assert.ok(engine.includes(code), 'the download should carry every section verbatim');
  for (const word of ['localStorage', 'getElementById', '__demo', 'buildDownload', 'URLSearchParams']) {
    assert.ok(!engine.includes(word), `the engine should not carry ${word}`);
  }
  const window = {};
  new Function('window', engine)(window);
  assert.equal(typeof window.Yearglass, 'function');
});

test('a page with no web address leaves From out', async () => {
  const { file } = await download({ ...LOOK, phase: 'whole', from: '' });
  assert.ok(file.html.includes('Set the way you left it: May 21 in the middle of the crown, 40 pieces, whole.\n'));
  assert.ok(!file.html.includes('  From '));
});

test('the MIT notice heads the file and the engine, so a copied engine keeps it', async () => {
  const { file } = await download();
  const notice = 'Copyright (c) 2026 Jason Adams. Released under the MIT License: https://opensource.org/license/mit';
  const header = file.html.slice(0, file.html.indexOf('-->'));
  assert.ok(header.includes('\n  ' + notice + '\n'), 'the header should carry the notice');
  const engine = scriptsOf(file.html)[1];
  assert.ok(engine.trimStart().startsWith('// Yearglass. ' + notice + '\n'), 'the engine script should open with the notice');
});
