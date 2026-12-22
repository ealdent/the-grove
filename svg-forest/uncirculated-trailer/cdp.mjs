// Tiny Chrome DevTools harness (Node 22, no dependencies). Talks to the headless Chrome that chrome.sh starts on PORT.
import fs from 'node:fs';
import path from 'node:path';
const base = `http://127.0.0.1:${process.env.PORT || 9477}`;

export async function openPage({ w = 1280, h = 720, dpr = 1, before = '' } = {}) {
  const t = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const wait = new Map(); const on = {};
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && wait.has(m.id)) {
      const { r, j, to } = wait.get(m.id); wait.delete(m.id); clearTimeout(to);
      m.error ? j(new Error(m.error.message)) : r(m.result);
    } else if (m.method && on[m.method]) on[m.method].forEach(f => f(m.params));
  };
  const send = (method, params = {}, ms = 60000) => new Promise((r, j) => {
    const n = ++id;
    const to = setTimeout(() => { wait.delete(n); j(new Error('timeout ' + method)); }, ms);
    wait.set(n, { r, j, to });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const page = {
    send, errors: [],
    on: (m, f) => (on[m] = on[m] || []).push(f),
    async goto(url, settle = 300) {
      await page.eval('window.__old = 1').catch(() => {});
      await send('Page.navigate', { url });
      for (let i = 0; i < 400; i++) { const ok = await page.eval(`!window.__old && document.readyState === 'complete'`).catch(() => false); if (ok) break; await sleep(40); }
      await sleep(settle);
    },
    async eval(expression, ms = 60000) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, ms);
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 900));
      return r.result.value;
    },
    async shot(file, { jpeg = false, quality = 92 } = {}) {
      /* with the display asleep a still page gives no new frames, and a capture waits for one: keep it ticking */
      await page.eval(`(() => { clearInterval(window.__tick); let i = 0; const e = document.createElement('i'); e.id = '__tick'; e.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;z-index:99999;pointer-events:none;background:#000;opacity:.004'; document.documentElement.append(e); window.__tick = setInterval(() => { e.style.left = (i++ & 1) + 'px'; }, 12); })()`).catch(() => {});
      const r = await send('Page.captureScreenshot', { format: jpeg ? 'jpeg' : 'png', ...(jpeg ? { quality } : {}) });
      await page.eval(`clearInterval(window.__tick); document.getElementById('__tick')?.remove()`).catch(() => {});
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    },
    async close() { try { await fetch(`${base}/json/close/${t.id}`); } catch {} ws.close(); },
  };
  page.on('Runtime.exceptionThrown', p => page.errors.push((p.exceptionDetails.exception?.description || p.exceptionDetails.text).slice(0, 700)));
  page.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') page.errors.push('console: ' + p.args.map(a => a.value ?? a.description).join(' ')); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false, screenWidth: w, screenHeight: h });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); await send('Page.bringToFront');
  if (before) await send('Page.addScriptToEvaluateOnNewDocument', { source: before });
  return page;
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const file = p => 'file://' + path.resolve(p);
