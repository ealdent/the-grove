// Carpet Burn: Schmutz Grand Prix.
import './patch.js';
import * as T from 'three';
import { Stage } from './stage.js';
import { Post } from './post.js';
import { LEVELS } from './levels.js';
import { Race } from './race.js';
import { VACS, spec } from './vac.js';
import { Garage } from './garage.js';
import { Audio } from './audio.js';
import { Hud, $, garage, houses, title, results, house, unveil, stow } from './ui.js';
import { input, taps, poll, setLive, bindTouch, buzz } from './input.js';
import { clamp, damp } from './util.js';

const q = new URLSearchParams(location.search), dev = location.hash === '#dev', wait = ms => new Promise(r => setTimeout(r, ms));
const coarse = matchMedia('(pointer:coarse)').matches, lite = q.has('lite') || coarse; if (coarse) document.body.classList.add('touch');
// ---------- what you have cleaned so far
const save = { d: { best: {}, done: [], vac: 'orbit', house: 'shag' }, load() { try { Object.assign(this.d, JSON.parse(localStorage.getItem('carpetburn.save') || '{}')); } catch {} }, keep() { try { localStorage.setItem('carpetburn.save', JSON.stringify(this.d)); } catch {} }, open(id) { const k = spec(id).lock; return !k || this.d.done.includes(k); } }; save.load(); if (!save.open(save.d.vac)) save.d.vac = 'orbit';

const canvas = $('view'), audio = new Audio(), hud = new Hud(); let r, post;
try { r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { fail('This browser has no WebGL 2, and the carpet needs it.'); throw new Error('no webgl'); }
function fail(t) { $('load').classList.add('on'); document.body.classList.add('lit'); $('l-name').textContent = 'Blown fuse'; $('l-blurb').textContent = t; $('l-bar').parentElement.style.display = 'none'; }
r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.toneMapping = T.NoToneMapping; r.outputColorSpace = T.LinearSRGBColorSpace; r.setPixelRatio(1); r.userData = { lite };
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics card let go of the page. Reload to carry on.'); });
post = new Post(r, { samples: lite ? 2 : 4, ao: !lite });
const cam = new T.PerspectiveCamera(70, 1, .02, 260); const G = new Garage(r);
// ---------- size, and giving some of it back when the machine is struggling
const res = { k: 1, slow: 0, fast: 0, n: 0, sum: 0, hold: 0 }; let aspect = 1;
function fit() { const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, 2), cap = lite ? 1.25e6 : 3.7e6, s = Math.min(d, Math.sqrt(cap / (W * H))) * res.k; aspect = W / H; r.setSize(Math.round(W * s), Math.round(H * s), false); post.resize(Math.round(W * s), Math.round(H * s)); cam.aspect = aspect; cam.updateProjectionMatrix(); dirty = true; }
let dirty = true; addEventListener('resize', fit); addEventListener('orientationchange', fit);
function pace(ms) { if (ms > 250) return; if (res.hold > 0) { res.hold--; return; } res.sum += Math.min(ms, 60); if (++res.n < 50) return; const a = res.sum / res.n; res.sum = res.n = 0; if (a > 21.5 && res.k > .5) { res.k = Math.max(.5, res.k * (a > 32 ? .74 : .87)); res.ceil = res.k; if (res.k < .72 && post.aoOn) post.aoOn = false; res.hold = 30; fit(); } }

// ---------- the one thing on stage
const app = { mode: 'boot', screen: 'boot', stage: null, race: null, t: 0, shot: 0, shotT: 0, busy: false }; let view = 'house';
const ROOM = { shag: [.45, .2], nana: [.5, .2], nap: [.5, .2], hotel: [1.5, .32], smart: [.8, .26] };
function show(name) { if (app.screen === 'results' && name !== 'results') { stow(); audio.duck(1); } app.screen = name; app.shown = performance.now(); document.body.dataset.screen = name; taps.clear(); setLive(name === 'race'); if (name !== 'race') { const s = document.getElementById(name), f = s?.querySelector('.card.sel') || s?.querySelector('.a1, .card'); f?.focus({ preventScroll: true }); } }
function look(what) { if (view === what) return; view = what; if (what === 'garage') post.setStage(G.scene, G.cam, G.L); else if (app.stage) post.setStage(app.stage.scene, cam, app.stage.L); }
const dim = async on => { document.body.classList.toggle('dim', on); await wait(on ? 420 : 60); }; // just the picture; the menu stays up
const fade = async on => { document.body.classList.toggle('lit', !on); await wait(on ? 420 : 60); };
function bar(v) { $('l-bar').style.width = (clamp(v) * 98.5).toFixed(1) + '%'; }
// Only the newest build may touch the stage: one that has been overtaken clears up after itself and answers null.
let gen = 0; const scrap = st => { st.dispose(); st.scene.clear(); r.renderLists.dispose(); };
async function build(id, opts, progress = () => {}) { const my = ++gen, old = app.stage; app.race?.dispose(); app.race = null; app.stage = null; if (old) scrap(old); const L = house(id), st = new Stage(r, L); try { await st.load(v => my === gen && progress(v * .8)); } catch (e) { scrap(st); if (my !== gen) return null; throw e; } if (my !== gen) { scrap(st); return null; } const race = new Race(st, cam, { ...opts, on: event, sfx: (n, d) => { if (app.mode === 'race') audio.sfx(n, d, race); } }); st.thunder = () => { if (app.mode === 'race') audio.sfx('thunder', {}); }; await race.init(); if (my !== gen) { scrap(st); return null; } progress(.9); app.stage = st; app.race = race; res.hold = 60;
  // draw it once from a few places behind the curtain, so nothing has to be compiled or uploaded mid-corner
  const S = race.p.s, mine = () => post.setStage(st.scene, cam, L), yours = () => { if (view === 'garage') post.setStage(G.scene, G.cam, G.L); }; for (const k of [.02, .25, .45, .62, .8, .95]) { race.p.s = st.track.length * k; race.p.pose(.016, 0); race.camera(.016, true); st.update(1, { s: race.p.s, pos: cam.position }); mine(); post.render(.016, { hide: true }); yours(); await wait(0); if (my !== gen) return null; } race.p.s = S; race.p.pose(.016, 0); race.camera(.016, true); st.sunFor = -1; st.update(1, { s: S, pos: cam.position }); mine(); yours(); progress(1); return race; }

// ---------- attract: the machines carry on without you
const SHOTS = [{ a: 2.75, d: 1.15, h: .3, w: .02, y: .12, fov: 50 }, { pov: 1 }, { a: .5, d: .95, h: .16, w: .05, y: .1, fov: 46 }, { a: -2.5, d: 1.5, h: .62, w: -.04, y: .1, fov: 44 }, { pov: 1 }, { a: -.45, d: 1.2, h: .34, w: -.05, y: .1, fov: 46 }];
async function attract(id) { app.mode = 'attract'; app.busy = true; try { const R = await build(id, { vac: VACS[Math.floor(Math.random() * VACS.length)].id, auto: true, seed: 1 + Math.floor(Math.random() * 999) }); if (!R || app.mode !== 'attract') return; R.state = 'race'; for (let i = 0; i < 180; i++) R.update(1 / 60, null); app.shot = 0; app.shotT = 0; app.busy = false; cut(); document.body.classList.remove('dim'); } catch (e) { console.error(e); setTimeout(() => { if (app.mode === 'attract' && !app.stage) attract(nextHouse(id)); }, 8000); } }
function cut() { const s = SHOTS[app.shot++ % SHOTS.length], R = app.race; R.orbit = s.pov ? null : s; R.view = 'pov'; app.shotT = s.pov ? 4.5 : 6; R.camera(.016, true); post.fresh = 2; }

// ---------- menus
let vi = Math.max(0, VACS.findIndex(v => v.id === save.d.vac)), held = null;
function pickVac(i) { vi = (i + VACS.length) % VACS.length; const id = VACS[vi].id; garage(id, save); G.show(id); audio.sfx('ui', {}); if (save.open(id)) { save.d.vac = id; save.keep(); const a = document.activeElement; if (app.screen === 'garage' && (!a || a === document.body || a.disabled)) $('g-pick').focus({ preventScroll: true }); } }
async function go(to) { if (app.moving) return; audio.sfx('ui', { ok: to !== 'title' }); switch (to) {
  case 'title': if (app.mode !== 'attract') { await toTitle(); break; } look('house'); post.fresh = 2; if (app.busy) document.body.classList.add('dim'); title(save); show('title'); break;
  case 'garage': if (app.mode === 'race' || app.mode === 'over') { app.moving = true; await fade(true); audio.motorOff(); audio.music('title'); app.mode = 'menu'; app.race?.dispose(); app.moving = false; } look('garage'); G.preload(); pickVac(vi); show('garage'); document.body.classList.add('lit'); break;
  case 'houses': houses(save); [...$('cards').children].find(c => c.dataset.house === save.d.house)?.classList.add('sel'); show('houses'); break; case 'help': show('help'); break;
  case 'sound': { const m = audio.mute(); $('soundlab').textContent = m ? 'Sound off' : 'Sound on'; break; }
  case 'resume': resume(); break; case 'restart': start(app.race.L.id); break; case 'quit': await toTitle(); break; case 'stow': stow(); $('r-next').focus({ preventScroll: true }); break; } }
async function toTitle() { app.moving = true; await fade(true); audio.motorOff(); audio.music('title'); title(save); look('house'); show('title'); $('load').classList.remove('on'); app.moving = false; document.body.classList.add('dim', 'lit'); await attract(nextHouse(app.race?.L.id)); }
const nextHouse = id => LEVELS[(LEVELS.findIndex(l => l.id === id) + 1) % LEVELS.length].id;

// ---------- racing
async function start(id) { if (app.moving) return; app.moving = true; app.mode = 'load'; save.d.house = id; save.keep(); const L = house(id); audio.motorOff(); await fade(true); look('house'); show('load'); $('l-name').textContent = L.name; $('l-blurb').textContent = L.blurb; bar(0); $('load').classList.add('on'); document.body.classList.add('lit'); audio.music(L.music);
  const t0 = performance.now(); try { await build(id, { vac: save.d.vac, seed: 1 + Math.floor(Math.random() * 9999), auto: q.has('auto') }, bar); } catch (e) { console.error(e); fail('That house would not open. Check the connection and reload.'); app.moving = false; return; } if (!app.race) { app.moving = false; return; } app.busy = false; document.body.classList.remove('dim'); await wait(Math.max(0, 900 - (performance.now() - t0)));
  document.body.classList.remove('lit'); await wait(300); $('load').classList.remove('on'); const R = app.race; audio.room(...ROOM[id]); audio.wet = ROOM[id][1]; audio.motor(save.d.vac); hud.begin(R); if (coarse) input.last = 'touch'; R.view = save.d.view || 'pov'; app.mode = 'race'; app.intro = 2.3; document.body.classList.add('intro'); app.paused = false; R.orbit = { a: 2.3, d: 1.7, h: .55, w: 0, y: .1, fov: 44 }; R.camera(.016, true); post.fresh = 2; show('race'); app.moving = false; document.body.classList.add('lit'); }
function event(type, d) { if (app.mode !== 'race') return; hud.on(type, d); if (type === 'hit') buzz(d.v, 130); if (type === 'count' && !d.n) buzz(.4, 120); if (type === 'finish') { app.race.orbit = { a: 2.4, d: 1.2, h: .42, w: .28, y: .12, fov: 46 }; app.race.orbit.a -= app.race.time * .28; post.fresh = 2; } if (type === 'over') verdict(d); }
function verdict(R) { const id = R.level, b = save.d.best[id], best = !b || R.total > b.total; if (best) save.d.best[id] = { cls: R.cls, total: R.total, time: R.time, vac: R.vac }; let unlocked = null; if (!save.d.done.includes(id)) { save.d.done.push(id); unlocked = VACS.find(v => v.lock === id)?.id || null; } save.keep(); app.mode = 'over'; audio.motorOff(); audio.duck(.55); const i = LEVELS.findIndex(l => l.id === id); show('results'); results(R, { best, unlocked, next: LEVELS[i + 1], onPrint: (at, len) => { for (let t = 0; t < len; t += .34) setTimeout(() => app.mode === 'over' && audio.sfx('print', { len: .3 }), (at + t) * 1000); } }); setTimeout(() => app.mode === 'over' && audio.sfx('stamp', {}), 1500); }
function pause() { if (app.mode !== 'race' || app.paused || app.race.state === 'home') return; app.paused = true; audio.sleep(true); $('v-music').value = audio.vol.music * 100; $('v-sfx').value = audio.vol.sfx * 100; show('pause'); }
function resume() { if (!app.paused) return; app.paused = false; audio.sleep(false); show('race'); last = performance.now(); res.hold = 10; }

// ---------- buttons
document.addEventListener('keydown', e => { if (e.repeat && (e.code === 'Enter' || e.code === 'Space') && e.target.closest?.('button')) e.preventDefault(); }, true); // one press, one screen
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); audio.sleep(true); } else { last = performance.now(); if (!app.paused) audio.sleep(false); } });
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (!b.dataset.nav && !b.dataset.vac && performance.now() - app.shown < 240) return; if (app.screen === 'results' && b.dataset.go !== 'stow' && unveil()) return; if (b.dataset.go) { if (app.paused && b.dataset.go !== 'resume') { app.paused = false; audio.sleep(false); } go(b.dataset.go); } else if (b.dataset.nav) pickVac(vi + +b.dataset.nav); else if (b.dataset.vac) pickVac(VACS.findIndex(v => v.id === b.dataset.vac)); else if (b.id === 'g-pick') go('houses'); else if (b.classList.contains('card')) { audio.sfx('ui', { ok: 1 }); start(b.dataset.house); } else if (b.id === 'r-next') b.dataset.house ? start(b.dataset.house) : (async () => { await go('garage'); go('houses'); })(); });
$('v-music').addEventListener('input', e => audio.set('music', e.target.value / 100)); $('v-sfx').addEventListener('input', e => audio.set('sfx', e.target.value / 100));
addEventListener('keydown', e => { if (e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey) { const m = audio.mute(); $('soundlab').textContent = m ? 'Sound off' : 'Sound on'; } });
canvas.addEventListener('pointerdown', e => { if (app.screen === 'garage') held = { x: e.clientX, t: performance.now() }; }); addEventListener('pointermove', e => { if (!held) return; const now = performance.now(), dx = (e.clientX - held.x) / 160; G.drag = true; G.a += dx; G.va = clamp(dx / Math.max(.008, (now - held.t) / 1000), -9, 9); held = { x: e.clientX, t: now }; }); addEventListener('pointerup', () => { held = null; G.drag = false; });
if (q.has('mute')) audio.muted = true; bindTouch($('touch')); $('soundlab').textContent = audio.muted ? 'Sound off' : 'Sound on';
function menuTaps() { const on = n => taps.has(n); if (app.screen === 'garage') { if (on('left')) pickVac(vi - 1); if (on('right')) pickVac(vi + 1); } const back = { garage: 'title', houses: 'garage', help: 'title', pause: 'resume' }[app.screen]; if ((on('pause') || on('back')) && back) { taps.clear(); go(back); return; }
  const dir = (on('down') ? 1 : 0) - (on('up') ? 1 : 0) || (app.screen !== 'garage' ? (on('right') ? 1 : 0) - (on('left') ? 1 : 0) : 0); if (dir) { const s = document.getElementById(app.screen), B = [...(s?.querySelectorAll($('r-unlock').classList.contains('on') ? '.unlock button' : 'button:not([disabled])') || [])].filter(b => b.offsetParent && !b.closest('.rack')); const i = B.indexOf(document.activeElement); B[(i + dir + B.length) % B.length]?.focus(); } if (on('ok') && input.last === 'pad') document.activeElement?.click(); taps.clear(); }
addEventListener('keydown', e => { const n = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.code]; if (n && app.screen !== 'race' && e.target.type !== 'range') { taps.add(n); e.preventDefault(); } });

// ---------- the loop
let last = performance.now(); const shift = y => { if (y && aspect < .9) cam.setViewOffset(1000, 1000, 0, y, 1000, 1000); else if (cam.view?.enabled) cam.clearViewOffset(); }; const draw = (dt, R) => { shift(app.mode === 'attract' ? app.screen === 'title' ? 235 : 0 : app.mode === 'race' && !R.orbit ? -150 : 0); const P = R.p; post.render(dt, { boost: R.orbit ? 0 : R.boostS || 0, hurt: R.orbit ? 0 : R.hurt, smut: R.orbit ? 0 : R.smut, glow: R.glow ||= new T.Color(P.S.glowc), blur: app.mode === 'over' ? 0 : 1 }); };
function frame(now) { requestAnimationFrame(frame); const ms = now - last; last = now; const dt = clamp(ms / 1000, .001, .05); app.t += dt; if (document.hidden) return; const inp = poll(dt), R = app.race;
  if (app.screen !== 'race') menuTaps();
  if (app.paused) { if (dirty && R) { draw(.016, R); dirty = false; } return; } dirty = false;
  if (view === 'garage') { G.update(dt, aspect, app.t); post.render(dt, { blur: 0 }); pace(ms); return; }
  if (!R || app.busy || app.mode === 'load' || app.moving && app.mode !== 'race') return;
  if (app.mode === 'attract') { if (app.screen === 'title' || app.screen === 'help') { R.update(dt, null); app.shotT -= dt; if (app.shotT <= 0) cut(); app.stage.update(dt, { s: R.p.s, pos: cam.position }); R.fx.update(dt, cam, R.time); draw(dt, R); pace(ms); if (R.state !== 'race' && !app.moving) { app.busy = true; (async () => { await dim(true); if (app.mode === 'attract') await attract(nextHouse(R.L.id)); })(); } } return; }
  if (app.mode === 'race') { if (taps.has('pause') || taps.has('blur')) { taps.clear(); pause(); return; } if (app.intro > 0) { app.intro -= dt; R.orbit.a = 2.3 + (2.3 - app.intro) * .32; R.orbit.d = 1.7 - (2.3 - app.intro) * .16; if (app.intro < 2 && (taps.has('ok') || taps.has('sneeze') || inp.thr > .5 && inp.last !== 'touch')) app.intro = 0; if (app.intro <= 0) { R.orbit = null; R.camera(.016, true); post.fresh = 2; R.start(); document.body.classList.remove('intro'); } }
    if (taps.has('sneeze')) R.action('sneeze'); if (taps.has('reset')) R.action('reset'); if (taps.has('cam')) { R.view = save.d.view = R.view === 'pov' ? 'chase' : 'pov'; save.keep(); R.camera(.016, true); post.fresh = 2; } taps.clear(); }
  R.update(dt, inp); if (app.race !== R) return; app.stage.update(dt, { s: R.p.s, pos: cam.position }); R.fx.update(dt, cam, R.time); if (app.mode === 'race') { hud.update(dt, inp.last); audio.tick(dt, R, R.tr.zoneAt(clamp(R.p.s, 0, R.tr.length))); } draw(dt, R); pace(ms); }

// ---------- plug in
(async () => { fit(); title(save); $('load').classList.add('on'); document.body.classList.add('lit'); audio.music('title'); try { await document.fonts.load('40px Seg7'); const want = q.get('house'); if (want && house(want)) { if (q.get('vac')) save.d.vac = spec(q.get('vac')).id; $('load').classList.remove('on'); requestAnimationFrame(frame); await start(want); return; }
  app.mode = 'attract'; const id = save.d.house || 'shag'; app.busy = true; const R = await build(id, { vac: save.d.vac, auto: true, seed: 3 }, bar); if (!R) return; R.state = 'race'; for (let i = 0; i < 150; i++) R.update(1 / 60, null); app.busy = false; cut(); document.body.classList.remove('lit'); await wait(260); $('load').classList.remove('on'); show('title'); document.body.classList.add('lit'); last = performance.now(); requestAnimationFrame(frame); setTimeout(() => G.preload(), 1500); } catch (e) { console.error(e); fail('Something in the house would not load. Check the connection and reload.'); } })();
if (dev) Object.assign(window, { app, audio, hud, save, res, post, r, T, G, cam, input, taps, start, go, VACS, LEVELS, verdict });
