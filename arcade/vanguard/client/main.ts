import './style.css'
import { Battle } from './battle.ts'
import { Game } from '../shared/game.ts'
import {
  TICK_RATE,
  type Command,
  type Difficulty,
  type ServerMessage,
  type State,
  type Team,
} from '../shared/types.ts'
import { connect, lan } from './link.ts'
import { el, media, clock, toast } from './ui.ts'
import { icon, icons, type Icon } from './icons.ts'
import { sound } from './sound.ts'

const panel = el<HTMLDialogElement>('panel'),
  content = el('content')
const code = el<HTMLInputElement>('code')
const settings: [Difficulty, string, string][] = [
  ['easy', 'Recruit', 'A slower offensive with time to build your forces.'],
  ['normal', 'Veteran', 'A defended base and regular armored assaults.'],
  ['hard', 'Commander', 'An aggressive opponent that raids your supply line.'],
]
let difficulty: Difficulty = 'normal'
let battle: Battle | undefined
let solo: Game | undefined, link: ReturnType<typeof connect> | undefined
let team: Team = 0,
  room = '',
  current: State | undefined
let dismiss: () => void = () => panel.close()
let time = 0,
  last = 0,
  accumulator = 0
let ending = 0
let waiting = false

document.documentElement.style.setProperty('--art', `url("${media}basin.webp")`)
icons()
for (let n = 0; n < 46; n++) {
  const dust = document.createElement('i')
  dust.style.cssText = `left:${Math.random() * 95}%;top:${Math.random() * 60 + 50}%;animation-duration:${9 + Math.random() * 10}s;animation-delay:${-Math.random() * 17}s`
  el('dust').appendChild(dust)
}
el('transport').innerHTML = lan
  ? 'Play 1v1 on your local network.'
  : 'Two tabs, same browser. <button id="instructions">LAN setup</button>'
if (!lan)
  el('instructions').onclick = () => {
    show(
      heading('Multiplayer', 'Play on two devices') +
        '<p>On one computer, open the <a href="https://github.com/ealdent/the-grove/tree/main/arcade/vanguard" target="_blank" rel="noopener">game source</a> in a local checkout of The Grove. Use Node.js 22.12 or newer and run</p>' +
        '<code>cd arcade/vanguard\nnpm ci\nnpm run dev</code>' +
        '<p>Open the <strong>Network</strong> address printed by Vite on both devices. Create a room on one and join using its four-character code on the other.</p>' +
        button('return', 'Back', 'back')
    )
    el('return').onclick = () => panel.close()
  }
function soundButton() {
  el('sound').innerHTML = icon(sound.enabled ? 'sound' : 'muted')
  el('sound').title = sound.enabled ? 'Mute sound' : 'Enable sound'
}
soundButton()
el('sound').onclick = () => {
  sound.toggle()
  soundButton()
}
if (!document.fullscreenEnabled) el('screen').hidden = true
el('screen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    toast('Fullscreen is unavailable in this browser.')
  }
}
document.addEventListener(
  'click',
  (e) => {
    if ((e.target as Element).closest('button')) {
      sound.unlock()
      sound.click()
    }
  },
  true
)

function show(html: string, close: () => void = () => panel.close(), wide = false, locked = false) {
  battle?.clearInput()
  dismiss = close
  content.innerHTML = html
  panel.classList.toggle('wide', wide)
  el('close').hidden = locked
  if (!panel.open) panel.showModal()
  panel.scrollTop = 0
  const heading = content.querySelector('h2')!
  heading.tabIndex = -1
  heading.style.outline = 'none'
  heading.focus()
  panel.setAttribute('aria-label', heading.innerText)
}
const heading = (tag: string, title: string) => `<div class="label">${tag}</div><h2>${title}</h2>`
const button = (id: string, label: string, symbol: Icon, primary = false) =>
  `<button class="row ${primary ? 'primary' : 'secondary'}" id="${id}">${icon(symbol)}${label}${icon('go')}</button>`
el('close').onclick = () => dismiss()
panel.oncancel = (e) => {
  e.preventDefault()
  dismiss()
}
panel.onclick = (e) => {
  if (e.target !== panel || el('close').hidden) return
  const r = panel.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss()
}
function manual() {
  const close = () => (current ? menu() : panel.close())
  show(
    heading('Dust Basin • Field manual', 'Destroy their Command Center') +
      `
  <div class="guide">
    <div>
      <h3>Maneuver</h3>
      <samp><span>Select / add</span>Click / Shift + click</samp>
      <samp><span>Group / same type</span>Box drag / double-click</samp>
      <samp><span>Move / attack</span>Right-click ground / enemy</samp>
      <samp><span>Direct move</span>Drag a vehicle to its goal</samp>
      <samp><span>Set formation</span>Right-drag from destination</samp>
      <samp><span>Attack move</span>F then click</samp>
      <samp><span>Hold / supply run</span>X / T</samp>
      <samp><span>Pan / zoom</span>Edges, WASD, middle drag / wheel</samp>
      <samp><span>Base / all combat units</span>Space / G</samp>
      <samp><span>Save / recall group</span>Ctrl + 1–9 / 1–9</samp>
      <samp><span>Build tank / buggy / truck</span>Q / E / R at base</samp>
      <samp><span>Match menu</span>Esc</samp>
    </div>
    <div>
      <h3>Supply lines</h3>
      <p>Select your base to build. Trucks automatically collect <strong>100 supplies</strong> per run from the nearest gold depot. Protect your route. A manual order interrupts collection.</p>
      <p>Click the minimap to move the camera. Right-click it to send units across the map. Vehicles fire on the move. <strong>Attack move</strong> stops to fight.</p>
      <h3 style="margin-top:18px">Directional armor</h3>
      <p>The green arc marks the tank’s front. Armor follows the hull as the turret turns. Use fast buggies to get behind enemy tanks. Rocks block fire.</p>
      <samp><span style="color:#7ec8ff">Front ±45°</span>½ damage</samp>
      <samp><span style="color:#ffdc78">Side to 135°</span>Normal damage</samp>
      <samp><span style="color:#ff927a">Rear beyond 135°</span>2× damage</samp>
    </div>
  </div>
  <p><strong>Touch</strong> · Tap to select, then tap ground or an enemy to give orders. Drag to pan, pinch to zoom, or use the box tool to select a group.</p>
  ` +
      button('return', 'Back', 'back'),
    close,
    true
  )
  el('return').onclick = close
}
el('manual').onclick = manual
function menu() {
  if (!current || current.winner !== null) return
  show(
    heading(solo ? 'Solo skirmish' : 'Room ' + room, solo ? 'Paused' : 'Match in progress') +
      (solo ? '' : '<p>The battle continues while this menu is open.</p>') +
      button('resume', 'Resume', 'play', true) +
      button('guide', 'Field manual', 'book') +
      button('toggle', sound.enabled ? 'Mute sound' : 'Enable sound', sound.enabled ? 'sound' : 'muted') +
      '<button id="leave" class="textbtn">Leave match</button>'
  )
  el('resume').onclick = () => panel.close()
  el('guide').onclick = manual
  el('toggle').onclick = () => {
    sound.toggle()
    soundButton()
    menu()
  }
  el('leave').onclick = () => {
    show(
      heading('Return to lobby', 'Leave battle?') +
        '<p>' +
        (solo ? 'This skirmish will end.' : 'This will end the match for both commanders.') +
        '</p>' +
        button('quit', 'Leave match', 'back') +
        button('stay', 'Resume', 'play', true),
      menu
    )
    el('quit').onclick = () => lobby()
    el('stay').onclick = () => panel.close()
  }
}
el('menu').onclick = menu
addEventListener('keydown', (e) => {
  if (e.key === 'F1') {
    e.preventDefault()
    if (!panel.open && current?.winner == null) manual()
  }
  if (e.key === 'Escape' && !e.defaultPrevented && current && current.winner === null && !panel.open) {
    e.preventDefault()
    menu()
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && solo && !panel.open) menu()
  last = performance.now()
})

function lobby(reason?: string) {
  clearTimeout(ending)
  waiting = false
  current = undefined
  solo = undefined
  link?.close()
  link = undefined
  room = ''
  team = 0
  panel.close()
  battle?.stop()
  el('match').hidden = true
  el('lobby').hidden = false
  el('toast').hidden = true
  if (reason) toast(reason)
}
function command(cmd: Command) {
  if (!current || current.winner !== null || panel.open) return
  if (solo) {
    const err = solo.command(team, cmd)
    if (err) toast(err)
  } else link?.send({ type: 'command', command: cmd })
}
function prepare() {
  if (battle) return true
  try {
    battle = new Battle(command)
    return true
  } catch (error) {
    console.error(error)
    show(
      heading('Graphics unavailable', 'WebGL 2 required') +
        '<p>Enable hardware acceleration and reload in a WebGL 2 browser to start the battlefield.</p>'
    )
    return false
  }
}
function start(state: State) {
  panel.close()
  el('lobby').hidden = true
  el('match').hidden = false
  el('toast').hidden = true
  waiting = false
  accumulator = 0
  last = performance.now()
  time = 0
  current = state
  battle!.start(state, team, room, settings.find((s) => s[0] === difficulty)![1])
}
function beginSolo() {
  if (!prepare()) return
  solo = new Game(difficulty)
  start(solo.state)
}
el('solo').onclick = () => {
  show(
    heading('Solo skirmish • Dust Basin', 'Choose opponent') +
      settings
        .map(
          ([key, title, note]) =>
            `<button id="${key}" class="choice">${title}<small>${note}</small>${icon('check')}</button>`
        )
        .join('') +
      button('deploy', 'Deploy', 'crest', true)
  )
  function choose(d: Difficulty) {
    difficulty = d
    for (const [key] of settings) {
      el(key).classList.toggle('active', key === d)
      el(key).setAttribute('aria-pressed', String(key === d))
      el(key).querySelector('svg')!.style.visibility = key === d ? 'visible' : 'hidden'
      el(key).onclick = () => choose(key)
    }
  }
  choose(difficulty)
  el('deploy').onclick = beginSolo
}
function finish() {
  if (!current || current.winner === null) return
  const win = current.winner === team,
    stats = current.players[team]
  show(
    `<div class="result ${win ? 'win' : 'loss'}">${icon('crest')}${heading('Dust Basin • ' + (team ? 'Red' : 'Blue') + ' command', win ? 'Victory' : 'Defeat')}</div>` +
      '<p>' +
      (win ? 'Enemy Command Center destroyed.' : 'Your Command Center has fallen.') +
      '</p>' +
      `<div class="summary">
      <div><small>Duration</small><b>${clock(current.tick)}</b></div>
      <div><small>Destroyed</small><b>${stats.kills}</b></div>
      <div><small>Delivered</small><b>${stats.delivered}</b></div>
    </div><p id="vote" hidden></p>` +
      button('rematch', 'Rematch', 'target', true) +
      button('return', 'Return to lobby', 'back'),
    () => {},
    false,
    true
  )
  el('return').onclick = () => lobby()
  el('rematch').onclick = () => {
    if (solo) beginSolo()
    else link?.send({ type: 'rematch' })
  }
  if (waiting) voteNotice(false)
}
function voteNotice(mine: boolean) {
  const notice = content.querySelector<HTMLElement>('#vote')
  if (!notice) {
    waiting = true
    return
  }
  notice.hidden = false
  notice.textContent = mine ? 'Waiting for the other commander…' : 'Your opponent has requested a rematch.'
  if (mine) el<HTMLButtonElement>('rematch').disabled = true
}
function update(state: State) {
  current = state
  battle!.receive(state)
  if (state.winner !== null) {
    battle!.clearInput()
    panel.close()
    ending = window.setTimeout(finish, 1250)
  }
}
function receive(m: ServerMessage) {
  switch (m.type) {
    case 'room':
      team = m.team
      room = m.code
      if (team === 1) return
      show(
        heading('Multiplayer • Blue command', 'Room created') +
          `<div id="invite">${room}</div><p>${lan ? 'Open this host’s network address on a second device or use another tab.' : 'Open this game in another tab of the same browser.'} Enter this code to join. The battle starts automatically.</p>` +
          button('copy', 'Copy code', 'copy', true) +
          '<button id="cancel" class="textbtn">Cancel room</button>',
        () => lobby()
      )
      el('copy').onclick = async () => {
        try {
          await navigator.clipboard.writeText(room)
          el('copy').innerHTML = icon('check') + 'Code copied'
        } catch {
          const range = document.createRange()
          range.selectNodeContents(el('invite'))
          window.getSelection()?.removeAllRanges()
          window.getSelection()?.addRange(range)
          el('copy').textContent = 'Select and copy the code above'
        }
      }
      el('cancel').onclick = () => lobby()
      break
    case 'start':
      start(m.state)
      break
    case 'state':
      update(m.state)
      break
    case 'rematch':
      voteNotice(m.team === team)
      break
    case 'left':
      lobby('The other commander left the room.')
      break
    case 'error':
      if (!current) lobby(m.message)
      else toast(m.message)
      break
  }
}
function multiplayer(join: boolean) {
  if (link || !prepare()) return
  if (!lan && typeof SharedWorker === 'undefined') {
    toast('This browser lacks shared tabs. Use a desktop browser or the LAN server.')
    return
  }
  show(heading('Multiplayer', 'Connecting…') + '<button id="cancel" class="textbtn">Cancel</button>', () =>
    lobby()
  )
  el('cancel').onclick = () => lobby()
  const failed = () =>
    lobby(
      lan ? 'Room server unavailable. Check your connection.' : 'Shared tabs are unavailable. Try another browser.'
    )
  try {
    link = connect(join ? { type: 'join', code: code.value } : { type: 'create' }, receive, failed)
  } catch {
    failed()
  }
}
el('create').onclick = () => multiplayer(false)
code.oninput = () => (code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
el('joinForm').onsubmit = (e) => {
  e.preventDefault()
  if (code.value.length !== 4) {
    code.focus()
    toast('Enter a four-character room code.')
    return
  }
  multiplayer(true)
}
addEventListener('pagehide', () => {
  if (link) lobby()
})

function frame(now: number) {
  requestAnimationFrame(frame)
  const dt = Math.max(0, Math.min((now - last) / 1000, 0.25))
  last = now
  if (!battle || !current || document.hidden || (panel.open && solo)) return
  time += dt
  if (solo) {
    accumulator += dt
    while (accumulator >= 1 / TICK_RATE && current.winner === null) {
      update(solo.step())
      accumulator -= 1 / TICK_RATE
    }
  }
  battle.draw(time, dt)
}
requestAnimationFrame(frame)
