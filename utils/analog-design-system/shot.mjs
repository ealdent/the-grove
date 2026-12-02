// Screenshot the board in headless Chrome inside a stand-in for the T3 reply
// frame (728px wide, 8px gutter, theme variables), as JPEG slices. Used to
// check the page when T3's own html_preview is unavailable. Run from the repo
// root, outside the command sandbox (it launches Chrome):
//
//   node utils/analog-design-system/shot.mjs <file.html|http url> <outPrefix> [width=728] [dark|light] [dpr=2] [slice=1300] [fromY=0] [toY=end]
//
// Environment: PLAIN=1 captures the page as it is served, with no stand-in
// frame (dark|light then sets the color scheme the page is told to prefer);
// EVAL=<js> runs after load (e.g. click an edge swatch);
// SEL=<css selector> captures one slice at the top of each match instead;
// HOVER=<css selector> or FOCUS=<css selector> puts the pointer over (or the
// focus on) the first match and captures just that element with a margin;
// FMT=png for PNG; GPU=1 to use the real GPU.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , file, outPrefix, widthArg = '728', mode = 'dark', dprArg = '2', sliceArg = '1300', fromArg = '0', toArg = ''] = process.argv;
const width = +widthArg, dpr = +dprArg, slice = +sliceArg;
const FMT = process.env.FMT || 'jpeg';
const GPU = process.env.GPU === '1';
const PLAIN = process.env.PLAIN === '1';
const url = /^https?:/.test(file) ? file : pathToFileURL(resolve(file)).href;
const port = 9400 + Math.floor(Math.random() * 400);
mkdirSync(resolve('tmp'), { recursive: true });
const prof = resolve('tmp/.chrome-' + port);
const chrome = spawn(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', ...(GPU ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] : ['--disable-gpu']), '--no-first-run', '--no-sandbox', '--hide-scrollbars', '--disable-extensions',
    '--disable-crash-reporter', '--disable-breakpad', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, 'about:blank'],
  { stdio: 'ignore' }
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const themes = {
  dark: { bg: '#17171a', fg: '#ececee', muted: '#a3a3ad', border: '#303036' },
  light: { bg: '#ffffff', fg: '#17171a', muted: '#6b6b76', border: '#e3e3e8' },
};
const th = themes[mode] || themes.dark;

async function target() {
  for (let i = 0; i < 100; i++) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const p = j.find((t) => t.type === 'page');
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await sleep(150);
  }
  throw new Error('no page target');
}

let code = 0;
try {
  const ws = new WebSocket(await target());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const p = pending.get(m.id);
      if (!p) return;
      clearTimeout(p.t); pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    } else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      logs.push(m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      logs.push('LOG ' + m.params.entry.text);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => { pending.delete(i); rej(new Error('timeout ' + method)); }, 25000);
    pending.set(i, { res, rej, t });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', { width, height: slice, deviceScaleFactor: dpr, mobile: width < 500 });
  if (PLAIN) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode === 'light' ? 'light' : 'dark' }] });
  await send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) { if ((await ev('document.readyState')) === 'complete') break; await sleep(100); }
  if (!PLAIN) await ev(`(()=>{const s=document.createElement('style');s.textContent=':root{--background:${th.bg};--foreground:${th.fg};--muted-foreground:${th.muted};--border:${th.border};--radius:10px;--font-sans:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}html{background:${th.bg};color:${th.fg};font-family:var(--font-sans);padding:8px}body{margin:0}';document.head.prepend(s)})()`);
  await ev('document.fonts.ready.then(()=>1)');
  if (process.env.EVAL) console.log('eval ->', await ev(process.env.EVAL));
  await sleep(500);
  const m = await ev('JSON.stringify({h:document.documentElement.scrollHeight,w:document.documentElement.scrollWidth,iw:innerWidth})');
  const { h, w, iw } = JSON.parse(m);
  console.log(`contentHeight=${h} scrollWidth=${w} innerWidth=${iw}`);
  const state = process.env.HOVER || process.env.FOCUS;
  if (state) {
    const b = JSON.parse(await ev(`(()=>{const e=document.querySelector(${JSON.stringify(state)});e.scrollIntoView({block:'center'});${process.env.FOCUS ? 'e.focus();' : ''}const r=e.getBoundingClientRect();return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height,sy:scrollY})})()`));
    if (process.env.HOVER) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.x + b.w / 2, y: b.y + b.h / 2 });
    await sleep(350);
    const m = 28;
    const r = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: Math.max(0, b.x - m), y: b.y + b.sy - m, width: b.w + 2 * m, height: b.h + 2 * m, scale: 1 } });
    writeFileSync(`${outPrefix}.png`, Buffer.from(r.data, 'base64'));
    console.log('wrote', `${outPrefix}.png`, state);
    if (logs.length) console.log('CONSOLE:\n' + logs.join('\n')); else console.log('console clean');
    throw Object.assign(new Error('done'), { done: true });
  }
  const from = +fromArg, to = toArg ? Math.min(+toArg, h) : h;
  let n = 0;
  const tops = process.env.SEL
    ? JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll(${JSON.stringify(process.env.SEL)})].map(e=>Math.max(0,Math.round(e.getBoundingClientRect().top+scrollY-12))))`))
    : null;
  const ys = tops || Array.from({ length: Math.ceil((to - from) / slice) }, (_, i) => from + i * slice);
  for (const y of ys) {
    const hh = slice;
    await ev(`window.scrollTo(0,${y})`);
    await sleep(350);
    const t0 = Date.now();
    const r = await send('Page.captureScreenshot', FMT === 'png' ? { format: 'png', optimizeForSpeed: true } : { format: 'jpeg', quality: 95 });
    console.log('capture ms', Date.now() - t0);
    const out = `${outPrefix}-${String(n++).padStart(2, '0')}.${FMT === 'png' ? 'png' : 'jpg'}`;
    writeFileSync(out, Buffer.from(r.data, 'base64'));
    console.log('wrote', out, `y=${y} h=${hh}`);
  }
  if (logs.length) console.log('CONSOLE:\n' + logs.join('\n')); else console.log('console clean');
} catch (e) {
  if (!e.done) { console.error('FAILED', e.message); code = 1; }
} finally {
  chrome.kill('SIGKILL');
  try { rmSync(prof, { recursive: true, force: true }); } catch {}
}
process.exit(code);
