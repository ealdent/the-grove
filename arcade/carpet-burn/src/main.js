// Carpet Burn: Schmutz Grand Prix.
import './patch.js';
import * as T from 'three';
import { Stage, files } from './stage.js';
import { loadManifest, meter, now, ahead, quit, turn, trim, ready, settle, manifest } from './assets.js';
import { Post } from './post.js';
import { LEVELS } from './levels.js';
import { Race } from './race.js';
import { VACS, spec, kin } from './machines.js';
import { Career } from './career.js';
import { Garage } from './garage.js';
import { Audio } from './audio.js';
import { Hud, $, garage, workshop, houses, title, results, house, unveil, stow, clearPrizes } from './ui.js';
import { input, taps, poll, setLive, bindTouch, buzz } from './input.js';
import { clamp, damp } from './util.js';

const q = new URLSearchParams(location.search), dev = location.hash === '#dev', wait = ms => new Promise(r => setTimeout(r, ms));
const coarse = matchMedia('(pointer:coarse)').matches, lite = q.has('lite') || coarse; if (coarse) document.body.classList.add('touch');
// ---------- what you have cleaned so far
const save = new Career(); if (q.has('unlock')) { save.keep = () => {}; save.d.tier = 4; save.d.cash = 99999; }

const canvas = $('view'), audio = new Audio(), hud = new Hud(); let r, post;
try { r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { fail('This browser has no WebGL 2, and the carpet needs it.'); throw new Error('no webgl'); }
function fail(t) { $('load').classList.add('on'); document.body.classList.add('lit'); $('l-name').textContent = 'Blown fuse'; $('l-blurb').textContent = t; $('l-bar').parentElement.style.display = 'none'; }
r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.toneMapping = T.NoToneMapping; r.outputColorSpace = T.LinearSRGBColorSpace; r.setPixelRatio(1); r.userData = { lite };
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics card let go of the page. Reload to carry on.'); });
post = new Post(r, { samples: lite ? 2 : 4, ao: !lite });
const cam = new T.PerspectiveCamera(70, 1, .02, 260); const G = new Garage(r);
// ---------- size, and giving some of it back when the machine is struggling
// Each step down is the least you would notice for the time it saves. k: share of the full resolution, aa: edge samples, ao: contact shade, q: how finely the pile is traced, sh: shadow map.
const STEPS = lite ? [{ k: 1, aa: 2, ao: 0, q: .85, sh: 3072 }, { k: .87, aa: 2, ao: 0, q: .7, sh: 1536 }, { k: .74, aa: 2, ao: 0, q: .6, sh: 1536 }, { k: .6, aa: 0, ao: 0, q: .5, sh: 1536 }, { k: .5, aa: 0, ao: 0, q: .45, sh: 1536 }]
  : [{ k: 1, aa: 4, ao: 1, q: 1, sh: 3072 }, { k: .88, aa: 4, ao: 1, q: .8, sh: 3072 }, { k: .8, aa: 2, ao: 1, q: .65, sh: 3072 }, { k: .7, aa: 2, ao: 1, q: .55, sh: 1536 }, { k: .62, aa: 2, ao: 0, q: .5, sh: 1536 }, { k: .5, aa: 2, ao: 0, q: .45, sh: 1536 }, { k: .42, aa: 0, ao: 0, q: .4, sh: 1536 }], SWIFT = 2;
// hz: ms between refreshes of this screen. goal: what we settle for. fails: how often a step was too much for this machine
const res = { k: 1, at: 0, hz: 16.7, goal: 0, n: 0, t: 0, sum: 0, late: 0, bad: 0, calm: 0, hold: 0, fails: [], ticks: [] }; let aspect = 1;
function fit() { const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, 2), cap = lite ? 1.25e6 : 3.7e6, full = Math.min(d, Math.sqrt(cap / (W * H))), s = Math.max(full * res.k, Math.min(full, Math.sqrt(cap * .13 / (W * H)))); aspect = W / H; r.setSize(Math.round(W * s), Math.round(H * s), false); post.resize(Math.round(W * s), Math.round(H * s)); cam.aspect = aspect; cam.updateProjectionMatrix(); dirty = true; }
let dirty = true; addEventListener('resize', fit); addEventListener('orientationchange', fit);
function tune(i) { const o = STEPS[res.at = clamp(i, 0, STEPS.length - 1)]; res.k = o.k; post.aoOn = !!o.ao; post.msaa(o.aa); r.userData.look = o; app.stage?.tune(); fit(); res.hold = 340; res.n = res.t = res.sum = res.late = res.bad = res.calm = 0; try { localStorage.setItem('carpetburn.pace', JSON.stringify([res.at, res.goal, Date.now()])); } catch {} }
function recall() { try { const [at, goal, t] = JSON.parse(localStorage.getItem('carpetburn.pace')) || []; if (Date.now() - t < 6e8 && STEPS[at]) { res.goal = goal || 0; return at; } } catch {} return 0; } // a machine that struggled last week starts where it ended
// with nothing to draw, the time between frames is the screen's own
function tick(ms) { if (ms > 60) return; const T = res.ticks; T.push(ms); if (T.length > 23) { res.hz = T.sort((a, b) => a - b)[8]; T.length = 0; } }
// Frames that miss their turn on the screen: two bad spells running, or one dreadful one, and something has to go. It only ever comes back between races.
function pace(ms) { if (ms > 1500) return; if (res.hold > 0) { res.hold -= Math.min(ms, 90); return; } const want = res.goal || Math.max(res.hz, 8.3); res.n++; res.t += ms; res.sum += Math.min(ms, 120); if (ms > want * 1.35) res.late++; if (res.n < 48 && (res.n < 9 || res.t < 900)) return; const a = res.sum / res.n, l = res.late / res.n; res.n = res.t = res.sum = res.late = 0; if (a < res.hz * .8) res.hz = a; if (l < .15) { res.bad = 0; res.calm++; if (a < 9) res.goal = 0; return; } res.calm = 0; if (++res.bad < 2 && a < want * 1.7) return;
  const swift = want < 12; if (swift && (res.at >= SWIFT || a > 30)) { res.goal = 16.7; res.fails = []; if (a < 30) { res.bad = 0; return; } } // it will not do 120: aim for a steady 60, and give back, a step a race, what that did not buy
  if (res.at < STEPS.length - 1) { res.fails[res.at] = (res.fails[res.at] || 0) + 1; tune(res.at + (a > 85 ? 6 : a > 55 ? 4 : a > 35 ? 2 : 1)); } }
function rest() { if (res.at && res.calm > 9 && (res.fails[res.at - 1] || 0) < 2) tune(res.at - 1); }

// ---------- the one thing on stage
const app = { mode: 'boot', screen: 'boot', stage: null, race: null, t: 0, shot: 0, shotT: 0, busy: false }; let view = 'house';
const ROOM = { shag: [.45, .2], nana: [.5, .2], nap: [.5, .2], hotel: [1.5, .32], smart: [.8, .26] };
function show(name) { if (app.screen === 'results' && name !== 'results') { clearPrizes(); audio.duck(1); } app.screen = name; app.shown = performance.now(); document.body.dataset.screen = name; taps.clear(); setLive(name === 'race'); if (name !== 'race') { const s = document.getElementById(name), f = s?.querySelector('.card.sel') || s?.querySelector('.a1, .card, .part'); f?.focus({ preventScroll: true }); } }
function look(what) { if (view === what) return; view = what; if (what === 'garage') post.setStage(G.scene, G.cam, G.L); else if (app.stage) post.setStage(app.stage.scene, cam, app.stage.L); }
const dim = async on => { document.body.classList.toggle('dim', on); await wait(on ? 420 : 60); }; // just the picture; the menu stays up
const fade = async on => { document.body.classList.toggle('lit', !on); await wait(on ? 420 : 60); };
function bar(v) { $('l-bar').style.width = (clamp(v) * 98.5).toFixed(1) + '%'; }
// Only the newest build may touch the stage: one that has been overtaken clears up after itself and answers null.
let gen = 0, listed = []; const scrap = st => { st.dispose(); st.scene.clear(); r.renderLists.dispose(); };
// the files for your machine up close and for everybody you might meet
const machines = id => { const S = spec(id), of = (v, lo) => [v.id, ...(v.spin || []).map(p => p.m)].map(n => `vac/${lo}${n}.glb`); return [...of(S, ''), ...kin(S.tier).filter(v => v.id !== id).flatMap(v => of(v, 'lo/'))].filter(f => manifest.files?.[f]); };
async function build(id, opts, progress = () => {}) { const my = ++gen, old = app.stage, mine = () => my === gen; app.race?.dispose(); app.race = null; app.stage = null; if (old) scrap(old); turn(); rest(); const L = house(id), st = new Stage(r, L); let race, hush = () => {};
  try { await loadManifest(); const list = [...files(L), ...machines(opts.vac)]; if (mine()) { quit(listed.filter(p => !list.includes(p))); listed = list; } hush = meter(list, v => mine() && progress(v * .88)); now(list); await st.load(); if (!mine()) { scrap(st); return null; }
    race = new Race(st, cam, { ...opts, on: event, sfx: (n, d) => { if (app.mode === 'race') audio.sfx(n, d, race); } }); st.thunder = () => { if (app.mode === 'race') audio.sfx('thunder', {}); }; await race.init(); if (!mine()) { scrap(st); return null; } hush(); let at = .9; progress(at); await ready(r, st.scene, cam, app.mode === 'load' ? 14 : 5, post.passes(), () => !mine(), () => { if (mine()) progress(at += (1 - at) * .13); post.setStage(st.scene, cam, L); post.render(.016, { hide: true }); if (view === 'garage') post.setStage(G.scene, G.cam, G.L); }); } catch (e) { hush(); scrap(st); if (!mine()) return null; throw e; } if (!mine()) { scrap(st); return null; } app.stage = st; app.race = race; res.hold = 700;
  // draw it once from a few places behind the curtain, so nothing has to be compiled or uploaded mid-corner
  const S = race.p.s, here = () => post.setStage(st.scene, cam, L), there = () => { if (view === 'garage') post.setStage(G.scene, G.cam, G.L); }; for (const k of [.02, .25, .45, .62, .8, .95]) { race.p.s = st.track.length * k; race.p.pose(.016, 0); race.camera(.016, true); st.update(1, { s: race.p.s, pos: cam.position }); here(); post.render(.016, { hide: true }); there(); await wait(0); await settle(r); if (!mine()) return null; } race.p.s = S; race.p.pose(.016, 0); race.camera(.016, true); st.sunFor = -1; st.update(1, { s: S, pos: cam.position }); here(); there(); trim(); progress(1); return race; }

// ---------- attract: the machines carry on without you
const SHOTS = [{ a: 2.75, d: 1.15, h: .3, w: .02, y: .12, fov: 50 }, { pov: 1 }, { a: .5, d: .95, h: .16, w: .05, y: .1, fov: 46 }, { a: -2.5, d: 1.5, h: .62, w: -.04, y: .1, fov: 44 }, { pov: 1 }, { a: -.45, d: 1.2, h: .34, w: -.05, y: .1, fov: 46 }];
// a photograph of the house hangs behind the menu until the house itself is ready
async function still(id) { const i = new Image(); i.src = `assets/still/${id}.webp`; try { await i.decode(); document.body.style.background = `#14130f url(${i.src}) 50% 50% / cover`; } catch {} }
async function attract(id, seed = 1 + Math.floor(Math.random() * 999)) { app.mode = 'attract'; app.busy = true; still(id); try { const R = await build(id, { vac: save.d.vac, auto: true, seed }); if (!R || app.mode !== 'attract') return; R.state = 'race'; for (let i = 0; i < 180; i++) { R.update(1 / 60, null); if (i % 20 === 19) { await wait(0); if (app.race !== R || app.mode !== 'attract') return; } } app.shot = 0; app.shotT = 0; app.busy = false; cut(); document.body.classList.remove('dim'); ahead([...files(house(nextHouse(id))), ...machines(save.d.vac)]); } catch (e) { console.error(e); setTimeout(() => { if (app.mode === 'attract' && !app.stage) attract(nextHouse(id)); }, 8000); } }
function cut() { const s = SHOTS[app.shot++ % SHOTS.length], R = app.race; R.orbit = s.pov ? null : s; R.view = 'pov'; app.shotT = s.pov ? 4.5 : 6; R.camera(.016, true); post.fresh = 2; }

// ---------- menus
let seen = save.d.vac, held = null; // seen: the machine on the turntable, which may not be yours
function pick(id) { const was = seen; seen = id; garage(id, save); G.show(id, save.ups(id)); G.nearby(id); if (save.owns(id)) { save.drive(id); garage(id, save); } if (was !== id) audio.sfx('ui', {}); const a = document.activeElement; if (app.screen === 'garage' && (!a || a === document.body || a.disabled)) $('g-pick').focus({ preventScroll: true }); }
function step(d) { const L = kin(spec(seen).tier), i = L.findIndex(v => v.id === seen); pick(L[(i + d + L.length) % L.length].id); }
function tier(t) { const L = kin(t), mine = L.filter(v => save.owns(v.id)); pick((L.find(v => v.id === save.d.vac) || mine[mine.length - 1] || L[0]).id); }
function act() { const st = save.state(seen); if (st === 'own') return go('houses'); if (save.buy(seen)) { app.shown = performance.now(); audio.sfx('till', {}); G.cheer(); pick(seen); } else audio.sfx('bad', {}); }
let hover = null; function bolt(part) { if (!save.fit(seen, part)) { audio.sfx('bad', {}); return; } app.shown = performance.now(); audio.sfx('ratchet', {}); G.show(seen, save.ups(seen)); G.cheer(); hover = null; workshop(seen, save); }
function preview(part) { if (part === hover) return; hover = part; workshop(seen, save, part && save.offer(seen, part) ? part : ''); }
async function go(to, see) { if (app.moving) return; audio.sfx('ui', { ok: to !== 'title' }); switch (to) {
  case 'title': if (app.mode !== 'attract') { await toTitle(); break; } look('house'); post.fresh = 2; if (app.busy) document.body.classList.add('dim'); title(save); show('title'); break;
  case 'garage': if (app.mode === 'race' || app.mode === 'over') { app.moving = true; await fade(true); audio.motorOff(); audio.music('title'); app.mode = 'menu'; app.race?.dispose(); app.moving = false; } look('garage'); G.bench = false; pick(see || (app.screen === 'workshop' ? seen : save.d.vac)); show('garage'); document.body.classList.add('lit'); break;
  case 'workshop': if (app.screen !== 'garage') { await go('garage', save.d.vac); } hover = null; G.bench = true; workshop(seen, save); show('workshop'); break;
  case 'houses': if (!save.owns(seen)) seen = save.d.vac; G.bench = false; houses(save); show('houses'); break; case 'help': show('help'); break;
  case 'sound': { const m = audio.mute(); $('soundlab').textContent = m ? 'Sound off' : 'Sound on'; break; }
  case 'resume': resume(); break; case 'restart': start(app.race.L.id); break; case 'quit': await toTitle(); break; case 'stow': if (!stow()) $('r-next').focus({ preventScroll: true }); break; } }
async function toTitle() { app.moving = true; await fade(true); audio.motorOff(); audio.music('title'); title(save); look('house'); show('title'); $('load').classList.remove('on'); app.moving = false; document.body.classList.add('dim', 'lit'); await attract(nextHouse(app.race?.L.id)); }
const nextHouse = id => LEVELS[(LEVELS.findIndex(l => l.id === id) + 1) % LEVELS.length].id;

// ---------- racing
async function start(id) { if (app.moving) return; app.moving = true; app.mode = 'load'; save.d.house = id; save.keep(); const L = house(id); if (manifest) now([...files(L), ...machines(save.d.vac)]); audio.motorOff(); await fade(true); look('house'); show('load'); $('l-name').textContent = L.name; $('l-blurb').textContent = L.blurb; bar(0); $('load').classList.add('on'); document.body.classList.add('lit'); audio.music(L.music);
  const t0 = performance.now(); try { await build(id, { vac: save.d.vac, ups: save.ups(save.d.vac), mood: { rivals: save.d.rivals, form: save.d.form }, seed: 1 + Math.floor(Math.random() * 9999), auto: q.has('auto') }, bar); } catch (e) { console.error(e); fail('That house would not open. Check the connection and reload.'); app.moving = false; return; } if (!app.race) { app.moving = false; return; } app.busy = false; document.body.classList.remove('dim'); await wait(Math.max(0, 900 - (performance.now() - t0)));
  document.body.classList.remove('lit'); await wait(300); $('load').classList.remove('on'); const R = app.race; audio.room(...ROOM[id]); audio.wet = ROOM[id][1]; audio.motor(save.d.vac, R.vacs[1]?.id); hud.begin(R); if (coarse) input.last = 'touch'; R.view = save.d.view || 'pov'; app.mode = 'race'; app.intro = 2.3; document.body.classList.add('intro'); app.paused = false; R.orbit = { a: 2.3, d: 1.7, h: .55, w: 0, y: .1, fov: 44 }; R.camera(.016, true); post.fresh = 2; show('race'); app.moving = false; document.body.classList.add('lit'); }
function event(type, d) { if (app.mode !== 'race') return; hud.on(type, d); if (type === 'hit') buzz(d.v, 130); if (type === 'count' && !d.n) buzz(.4, 120); if (type === 'finish') { app.race.orbit = { a: 2.4, d: 1.2, h: .42, w: .28, y: .12, fov: 46 }; app.race.orbit.a -= app.race.time * .28; post.fresh = 2; } if (type === 'over') verdict(d); }
function verdict(R) { const pay = save.settle(R), i = LEVELS.findIndex(l => l.id === R.level); app.mode = 'over'; audio.motorOff(); audio.duck(.55); show('results'); results(R, { pay, C: save, next: LEVELS[i + 1], onPrint: (at, len) => { for (let t = 0; t < len; t += .34) setTimeout(() => app.mode === 'over' && audio.sfx('print', { len: .3 }), (at + t) * 1000); } }); setTimeout(() => app.mode === 'over' && audio.sfx('stamp', {}), 1500); if (pay.promoted || pay.cup) setTimeout(() => app.mode === 'over' && audio.sfx('promote', {}), 2600); }
function pause() { if (app.mode !== 'race' || app.paused || app.race.state === 'home') return; app.paused = true; audio.sleep(true); $('v-music').value = audio.vol.music * 100; $('v-sfx').value = audio.vol.sfx * 100; show('pause'); }
function resume() { if (!app.paused) return; app.paused = false; audio.sleep(false); show('race'); last = performance.now(); res.hold = 10; }

// ---------- buttons
document.addEventListener('keydown', e => { if (e.repeat && (e.code === 'Enter' || e.code === 'Space') && e.target.closest?.('button')) e.preventDefault(); }, true); // one press, one screen
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); audio.sleep(true); } else { last = performance.now(); if (!app.paused) audio.sleep(false); } });
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (!b.dataset.nav && !b.dataset.vac && !b.dataset.tier && performance.now() - app.shown < 240) return; if (app.screen === 'results' && b.dataset.go !== 'stow' && unveil()) return; if (b.dataset.go) { if (app.paused && b.dataset.go !== 'resume') { app.paused = false; audio.sleep(false); } go(b.dataset.go, b.dataset.see); } else if (b.dataset.nav) step(+b.dataset.nav); else if (b.dataset.vac) pick(b.dataset.vac); else if (b.dataset.tier) tier(b.dataset.tier); else if (b.dataset.part) bolt(b.dataset.part); else if (b.dataset.rivals) { save.d.rivals = b.dataset.rivals; save.keep(); audio.sfx('ui', {}); houses(save); $('h-rivals').querySelector('.sel').focus({ preventScroll: true }); } else if (b.id === 'g-pick') act(); else if (b.classList.contains('card')) { audio.sfx('ui', { ok: 1 }); start(b.dataset.house); } else if (b.id === 'r-next') b.dataset.house ? start(b.dataset.house) : (async () => { await go('garage'); go('houses'); })(); });
for (const e of ['pointerover', 'focusin']) $('w-parts').addEventListener(e, x => preview(x.target.closest?.('.part')?.dataset.part || null)); $('w-parts').addEventListener('pointerleave', () => preview(null));
$('v-music').addEventListener('input', e => audio.set('music', e.target.value / 100)); $('v-sfx').addEventListener('input', e => audio.set('sfx', e.target.value / 100));
addEventListener('keydown', e => { if (e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey) { const m = audio.mute(); $('soundlab').textContent = m ? 'Sound off' : 'Sound on'; } });
document.addEventListener('pointerdown', e => { if ((app.screen === 'garage' || app.screen === 'workshop') && (e.target === canvas || e.target.id === app.screen)) held = { x: e.clientX, t: performance.now() }; }); addEventListener('pointermove', e => { if (!held) return; const now = performance.now(), dx = (e.clientX - held.x) / 160; G.drag = true; G.a += dx; G.va = clamp(dx / Math.max(.008, (now - held.t) / 1000), -9, 9); held = { x: e.clientX, t: now }; }); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { if (held && performance.now() - held.t > 90) G.va = .35; held = null; G.drag = false; });
if (q.has('mute')) audio.muted = true; bindTouch($('touch')); $('soundlab').textContent = audio.muted ? 'Sound off' : 'Sound on';
function menuTaps() { const on = n => taps.has(n); if (app.screen === 'garage') { if (on('left')) step(-1); if (on('right')) step(1); } const back = { garage: 'title', workshop: 'garage', houses: 'garage', help: 'title', pause: 'resume' }[app.screen]; if ((on('pause') || on('back')) && back) { taps.clear(); go(back); return; }
  const el = document.activeElement; if (el?.type === 'range' && (on('left') || on('right'))) { el.value = +el.value + (on('right') ? 5 : -5); el.dispatchEvent(new Event('input')); taps.clear(); return; }
  const dir = (on('down') ? 1 : 0) - (on('up') ? 1 : 0) || (app.screen !== 'garage' ? (on('right') ? 1 : 0) - (on('left') ? 1 : 0) : 0); if (dir) { const s = document.getElementById(app.screen), B = [...(s?.querySelectorAll($('r-unlock').classList.contains('on') ? '.unlock button' : 'button:not([disabled]), input[type=range]') || [])].filter(b => b.offsetParent && !b.closest('.rack')); const i = B.indexOf(document.activeElement); B[(i + dir + B.length) % B.length]?.focus(); } if (on('ok') && input.last === 'pad') document.activeElement?.click(); taps.clear(); }
addEventListener('keydown', e => { const n = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.code]; if (n && app.screen !== 'race' && e.target.type !== 'range') { taps.add(n); e.preventDefault(); } });

// ---------- the loop
let last = performance.now(); const shift = y => { if (y && aspect < .9) cam.setViewOffset(1000, 1000, 0, y, 1000, 1000); else if (cam.view?.enabled) cam.clearViewOffset(); }; const draw = (dt, R) => { shift(app.mode === 'attract' ? app.screen === 'title' ? 235 : 0 : app.mode === 'race' && !R.orbit ? -150 : 0); const P = R.p; post.render(dt, { boost: R.orbit ? 0 : R.boostS || 0, hurt: R.orbit ? 0 : R.hurt, smut: R.orbit ? 0 : R.smut, glow: R.glow ||= new T.Color(P.S.glowc), blur: app.mode === 'over' ? 0 : 1 }); };
function frame(now) { requestAnimationFrame(frame); const ms = now - last; last = now; const dt = clamp(ms / 1000, .001, .05); app.t += dt; if (document.hidden) return; const inp = poll(dt), R = app.race;
  if (app.screen !== 'race') menuTaps();
  if (app.paused) { if (dirty && R) { draw(.016, R); dirty = false; } return; } dirty = false;
  if (view === 'garage') { G.update(dt, aspect, app.t); post.render(dt, { blur: 0 }); pace(ms); return; }
  if (!R || app.busy || app.mode === 'load' || app.moving && app.mode !== 'race') { tick(ms); return; }
  if (app.mode === 'attract') { if (app.screen === 'title' || app.screen === 'help') { R.update(dt, null); app.shotT -= dt; if (app.shotT <= 0) cut(); app.stage.update(dt, { s: R.p.s, pos: cam.position }); R.fx.update(dt, cam, R.time); draw(dt, R); pace(ms); if (R.state !== 'race' && !app.moving) { app.busy = true; (async () => { const to = nextHouse(R.L.id); await still(to); await dim(true); if (app.mode === 'attract' && app.race === R) await attract(to); })(); } } return; }
  if (app.mode === 'race') { if (taps.has('pause') || taps.has('blur')) { taps.clear(); pause(); return; } if (app.intro > 0) { app.intro -= dt; R.orbit.a = 2.3 + (2.3 - app.intro) * .32; R.orbit.d = 1.7 - (2.3 - app.intro) * .16; if (app.intro < 2 && (taps.has('ok') || taps.has('sneeze') || inp.thr > .5 && inp.last !== 'touch')) app.intro = 0; if (app.intro <= 0) { R.orbit = null; R.camera(.016, true); post.fresh = 2; R.start(); document.body.classList.remove('intro'); } }
    if (taps.has('sneeze')) R.action('sneeze'); if (taps.has('reset')) R.action('reset'); if (taps.has('cam')) { R.view = save.d.view = R.view === 'pov' ? 'chase' : 'pov'; save.keep(); R.camera(.016, true); post.fresh = 2; } taps.clear(); }
  R.update(dt, inp); if (app.race !== R) return; app.stage.update(dt, { s: R.p.s, pos: cam.position }); R.fx.update(dt, cam, R.time); if (app.mode === 'race') { hud.update(dt, inp.last); audio.tick(dt, R, R.tr.zoneAt(clamp(R.p.s, 0, R.tr.length))); } draw(dt, R); pace(ms); }

// ---------- plug in
// The menu comes first and needs nothing but itself and a photograph. The house behind it is built in the background and fades in when it can move.
(async () => { tune(recall()); title(save); audio.music('title'); const want = q.get('house'); try { if (want && house(want)) { $('load').classList.add('on'); document.body.classList.add('lit'); await document.fonts.load('40px Seg7'); if (q.get('vac')) save.d.vac = spec(q.get('vac')).id; $('load').classList.remove('on'); requestAnimationFrame(frame); await start(want); return; }
  const id = house(save.d.house) ? save.d.house : 'shag'; canvas.style.transition = 'none'; document.body.classList.add('dim'); $('fade').style.transition = 'opacity .2s'; await Promise.race([still(id), wait(600)]); app.mode = 'attract'; show('title'); document.body.classList.add('lit'); setTimeout(() => { canvas.style.transition = $('fade').style.transition = ''; }, 250); last = performance.now(); requestAnimationFrame(frame);
  await attract(id, 3); G.get(save.d.vac, save.ups(save.d.vac).bumper).catch(() => {}); } catch (e) { console.error(e); fail('Something in the house would not load. Check the connection and reload.'); } })();
for (const e of ['pointerover', 'focusin']) $('cards').addEventListener(e, x => { const id = x.target.closest?.('.card')?.dataset.house; if (id && manifest) ahead([...files(house(id)), ...machines(save.d.vac)]); }); // the house you are looking at is fetched first
if (dev) Object.assign(window, { app, audio, hud, save, res, post, r, T, G, cam, input, taps, start, go, VACS, LEVELS, verdict, pick, $ });
