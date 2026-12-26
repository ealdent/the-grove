import './hud.css'
import {
  STATS,
  UNIT_CAP,
  type State,
  type Vehicle,
  type Command,
  type Team,
  type Unit,
  type Point,
} from '../shared/types.ts'
import { BASES, DEPOTS, SIZE } from '../shared/map.ts'
import { World } from './world.ts'
import { icon, type Icon } from './icons.ts'
import { sound } from './sound.ts'
import { el, clamp, clock, toast } from './ui.ts'

const builds: [Vehicle, string, string][] = [
  ['tank', 'Q', 'Heavy armor and a long-range cannon. Keep the front arc toward incoming fire.'],
  ['buggy', 'E', 'Fast scout with a rapid-fire gun. Circle behind tanks to hit their weak armor.'],
  ['truck', 'R', 'Shuttles between the nearest depot and your base. Delivers 100 supplies per trip.'],
]
const actions: [string, Icon, string, string, string][] = [
  ['advance', 'target', 'Attack move', 'F', 'Choose a destination. Stop and fire at enemies along the way.'],
  ['hold', 'stop', 'Hold', 'X', 'Stop here and fire at enemies within range.'],
  ['harvest', 'supply', 'Supply run', 'T', 'Resume automatic supply runs with selected trucks.'],
  ['army', 'army', 'All forces', 'G', 'Select every tank and buggy. Double-tap G to center.'],
  ['home', 'crest', 'Base', 'Space', 'Select the Command Center and return to base.'],
]
const touch = matchMedia('(any-pointer: coarse)').matches
const setText = (id: string, value: string) => {
  const node = el(id)
  if (node.textContent !== value) node.textContent = value
}
interface Drag {
  id: number
  x: number
  y: number
  lastX: number
  lastY: number
  pan: boolean
  moved: boolean
}

export class Battle {
  readonly world = new World()
  private state!: State
  private team: Team = 0
  private selection = new Set<number>()
  private groups = new Map<string, number[]>()
  private keys = new Set<string>()
  private drag?: Drag
  private box = false
  private advance = false
  private lastSelect = 0
  private lastKind = ''
  private lastQueue = ''
  private warningUntil = 0
  private map = el<HTMLCanvasElement>('map')
  private ctx = this.map.getContext('2d')!
  private canvas = el<HTMLCanvasElement>('world')
  private enabled = false
  private touches = new Map<number, Point>()
  private pinch = 0

  constructor(private send: (cmd: Command) => void) {
    this.bind()
    el('touchTools').hidden = !touch
    el('zoomOut').onclick = () => this.world.magnify(1.24)
    el('zoomIn').onclick = () => this.world.magnify(0.8)
    el('box').onclick = () => this.setBox(!this.box)
    el('base').onclick = () => this.home()
    for (const [id, i, name, key, description] of actions) {
      this.button('actions', id, name, key, icon(i) + name, description, () => this.action(id))
    }
  }
  private button(
    container: string,
    id: string,
    name: string,
    key: string,
    html: string,
    description: string,
    run: () => void
  ) {
    const btn = document.createElement('button')
    btn.className = 'order'
    btn.id = id
    btn.setAttribute('aria-label', name)
    btn.innerHTML = `<kbd>${key}</kbd>${html}`
    btn.onclick = () => {
      el('tip').hidden = true
      run()
    }
    btn.onpointerenter = (e) => {
      if (e.pointerType !== 'mouse') return
      const tip = el('tip'),
        r = btn.getBoundingClientRect()
      tip.innerHTML = `<b>${name}</b>${description}`
      tip.hidden = false
      tip.style.left = Math.min(r.left, innerWidth - 238) + 'px'
      tip.style.bottom = innerHeight - r.top + 20 + 'px'
    }
    btn.onpointerleave = () => (el('tip').hidden = true)
    el(container).appendChild(btn)
  }
  start(state: State, team: Team, room: string, difficulty: string) {
    this.team = team
    this.state = state
    this.clearInput()
    this.groups.clear()
    this.enabled = true
    this.lastQueue = ''
    this.warningUntil = 0
    this.lastSelect = 0
    this.world.reset(team)
    el('match').style.setProperty('--team', team ? '#ff765c' : '#58b6ff')
    setText('side', team ? 'Red' : 'Blue')
    setText('roomLabel', room ? 'Room' : 'Solo')
    setText('roomId', room || difficulty)
    el('builds').replaceChildren()
    for (const [kind, key, info] of builds) {
      const { name, cost, build } = STATS[kind]
      this.button(
        'builds',
        kind,
        name,
        key,
        `<img alt="" src="${this.world.portraits.get(team + kind)}">${name}<span>${icon('supply')}${cost}</span>`,
        `${info}<br>${build}s production`,
        () => this.build(kind)
      )
    }
    this.selection.clear()
    const hq = this.own.find((u) => u.kind === 'hq')
    if (hq) this.selection.add(hq.id)
    this.receive(state)
  }
  private get own() {
    return this.state.units.filter((u) => u.team === this.team)
  }
  private get units() {
    return this.own.filter((u) => this.selection.has(u.id))
  }
  private get ids() {
    return this.units.filter((u) => u.kind !== 'hq').map((u) => u.id)
  }
  private get playing() {
    return this.enabled && !el<HTMLDialogElement>('panel').open && this.state.winner === null
  }
  stop() {
    this.enabled = false
    this.clearInput()
  }
  clearInput() {
    this.keys.clear()
    this.drag = undefined
    this.touches.clear()
    this.pinch = 0
    this.setBox(false)
    this.setAdvance(false)
    el('drag').hidden = el('tip').hidden = true
  }
  receive(state: State) {
    this.state = state
    this.world.ingest(state, this.team)
    const own = this.own
    for (const id of this.selection) if (!own.some((u) => u.id === id)) this.selection.delete(id)
    if (!this.selection.size) this.setAdvance(false)
    for (const e of state.events) {
      if (e.team !== this.team) continue
      if (e.type === 'spawn') toast(STATS[e.kind].name + ' ready')
      if (e.type === 'hit' && e.arc === 'base') {
        setText('warning', 'Command Center under attack')
        this.warningUntil = state.tick + 55
      }
    }
    this.hud()
    if (state.winner !== null) {
      el('objective').hidden = el('warning').hidden = true
      el('toast').hidden = true
    }
  }
  private hud() {
    const { tick, players } = this.state
    const own = this.own,
      sel = this.units,
      first = sel[0],
      player = players[this.team]
    const base = own.find((u) => u.kind === 'hq')
    const producing = first?.kind === 'hq'
    setText('funds', String(player.supplies))
    setText('count', own.filter((u) => u.kind !== 'hq').length + ' / ' + UNIT_CAP)
    setText('time', clock(tick))
    el('integrity').style.width = (100 * (base?.hp ?? 0)) / STATS.hq.hp + '%'
    el('warning').hidden = tick >= this.warningUntil
    el('objective').hidden = tick > 115 || this.advance || !el('warning').hidden || !producing
    el('builds').hidden = !producing
    el('actions').hidden = producing
    el('advance').hidden = !sel.some((u) => u.kind === 'tank' || u.kind === 'buggy')
    el('hold').hidden = !first
    el('harvest').hidden = !sel.some((u) => u.kind === 'truck')
    el('army').hidden = !el('harvest').hidden && sel.length > 1
    const same = sel.every((u) => u.kind === first?.kind)
    const hp = sel.reduce((s, u) => s + u.hp, 0),
      max = sel.reduce((s, u) => s + STATS[u.kind].hp, 0)
    setText('category', producing ? 'Production' : first ? Math.ceil(hp) + ' / ' + max + ' HP' : 'Dust Basin')
    setText(
      'unitName',
      !first
        ? 'Select units'
        : sel.length === 1
          ? STATS[first.kind].name
          : same
            ? sel.length +
              ' ' +
              { tank: 'Heavy tanks', buggy: 'Recon buggies', truck: 'Supply trucks', hq: 'Bases' }[first.kind]
            : sel.length + ' vehicles'
    )
    el('hp').style.width = (100 * hp) / (max || 1) + '%'
    setText(
      'detail',
      !first
        ? 'Drag to select vehicles or return to base.'
        : producing
          ? 'Build reinforcements. Cancel an order for a full refund.'
          : first.kind === 'truck' && same
            ? first.order === 'harvest'
              ? first.cargo
                ? 'Returning with 100 supplies.'
                : 'Collecting supplies.'
              : 'Supply run interrupted.'
            : (touch ? 'Tap' : 'Right-click') + ' ground to move or an enemy to attack.'
    )
    const queue = player.queue,
      key = queue.map((q) => q.kind).join(',')
    const bar = el('queue')
    bar.hidden = !queue.length
    if (this.lastQueue !== key) {
      this.lastQueue = key
      bar.replaceChildren()
      queue.forEach((item, index) => {
        const b = document.createElement('button')
        b.title = 'Cancel ' + STATS[item.kind].name
        b.setAttribute('aria-label', b.title)
        b.innerHTML = `${item.kind}${index === 0 ? '<span id="seconds"></span><i id="progress"></i>' : ''}${icon('cross')}`
        b.onclick = () => this.send({ type: 'cancel', index })
        bar.appendChild(b)
      })
    }
    if (queue.length) {
      const q = queue[0]
      el('progress').style.width = 100 * (1 - q.remaining / STATS[q.kind].build) + '%'
      setText('seconds', Math.ceil(q.remaining) + 's')
    }
    for (const [kind] of builds) el<HTMLButtonElement>(kind).disabled = player.supplies < STATS[kind].cost
  }
  private build(kind: Vehicle) {
    if (this.units[0]?.kind !== 'hq') return
    if (STATS[kind].cost > this.state.players[this.team].supplies) return toast('Insufficient supplies')
    sound.click(true)
    this.send({ type: 'build', kind })
  }
  private setBox(on: boolean) {
    this.box = on
    el('box').classList.toggle('active', on)
  }
  private setAdvance(on: boolean) {
    this.advance = on
    el('advance')?.classList.toggle('active', on)
    el('orderHint').hidden = !on
    if (on) {
      el('objective').hidden = true
      setText('orderHint', 'Attack move • Choose destination')
    }
    this.canvas.style.cursor = on ? 'crosshair' : 'default'
  }
  private select(units: Unit[], append = false) {
    const mixed = units.some((u) => u.kind !== 'hq')
    if (!append || !mixed || this.units[0]?.kind === 'hq') this.selection.clear()
    for (const u of units) {
      if (mixed && u.kind === 'hq') continue
      if (append && this.selection.has(u.id) && units.length === 1) this.selection.delete(u.id)
      else this.selection.add(u.id)
    }
    this.setAdvance(false)
    this.setBox(false)
    el('tip').hidden = true
    this.hud()
    sound.click()
  }
  private home() {
    this.select(this.own.filter((u) => u.kind === 'hq'))
    this.world.center(BASES[this.team])
  }
  private action(id: string) {
    const ids = this.ids
    if (id === 'home') return this.home()
    if (id === 'army') {
      const army = this.own.filter((u) => u.kind === 'tank' || u.kind === 'buggy')
      if (!army.length) return toast('No combat vehicles')
      this.select(army)
      if (this.double('army')) this.world.center(army[0])
    } else if (id === 'advance' && ids.length) this.setAdvance(!this.advance)
    else if (id === 'hold' || id === 'harvest') {
      if (!ids.length) return
      this.setAdvance(false)
      this.send({ type: id === 'hold' ? 'stop' : 'harvest', ids })
      sound.click(true)
    }
  }
  private double(key: string) {
    const now = performance.now(),
      repeat = now - this.lastSelect < 350 && key === this.lastKind
    this.lastSelect = now
    this.lastKind = key
    return repeat
  }
  private order(p: Point, enemy?: Unit) {
    const ids = this.ids
    if (!ids.length) return toast('Select vehicles first')
    if (enemy && enemy.team !== this.team) {
      if (this.units.every((u) => u.kind === 'truck')) return toast('Supply trucks are unarmed')
      this.send({ type: 'attack', ids, target: enemy.id })
      this.world.ping(enemy, true)
    } else {
      const x = clamp(p.x, 0, SIZE),
        z = clamp(p.z, 0, SIZE)
      this.send({ type: this.advance ? 'advance' : 'move', ids, x, z })
      this.world.ping({ x, z }, this.advance)
    }
    sound.click(true)
    this.setAdvance(false)
  }

  private tap(e: PointerEvent) {
    const { clientX: x, clientY: y } = e,
      finger = e.pointerType !== 'mouse'
    const unit = this.world.hit(x, y, this.state.units, finger)
    if (this.advance || e.button === 2 || (finger && this.ids.length && unit?.team !== this.team)) {
      this.order(this.world.ground(x, y), unit)
    } else if (unit?.team === this.team) {
      const all = this.double(String(unit.id)) && unit.kind !== 'hq'
      this.select(all ? this.own.filter((u) => u.kind === unit.kind) : [unit], e.shiftKey)
    } else this.select([])
  }
  private bind() {
    const canvas = this.canvas
    el('match').oncontextmenu = (e) => e.preventDefault()
    canvas.onwheel = (e) => {
      e.preventDefault()
      if (this.playing)
        this.world.magnify(Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 0.045 : 0.0015), -0.4, 0.4)))
    }
    const spread = () => {
      const [a, b] = this.touches.values()
      return Math.hypot(a.x - b.x, a.z - b.z)
    }
    canvas.onpointerdown = (e) => {
      if (!this.playing) return
      e.preventDefault()
      canvas.setPointerCapture(e.pointerId)
      const x = e.clientX,
        y = e.clientY
      if (e.pointerType !== 'mouse') {
        this.touches.set(e.pointerId, { x, z: y })
        if (this.touches.size > 1) {
          this.pinch = spread()
          this.drag = undefined
          el('drag').hidden = true
          return
        }
      }
      if (e.button === 2) {
        this.tap(e)
        return
      }
      const pan = e.button === 1 || (e.pointerType !== 'mouse' && !this.box)
      this.drag = { x, y, lastX: x, lastY: y, pan, moved: false, id: e.pointerId }
    }
    canvas.onpointermove = (e) => {
      if (!this.playing) return
      const x = e.clientX,
        y = e.clientY,
        d = this.drag
      if (this.touches.has(e.pointerId)) {
        this.touches.set(e.pointerId, { x, z: y })
        if (this.touches.size === 2) {
          const next = spread()
          if (next && this.pinch) this.world.magnify(this.pinch / next)
          this.pinch = next
          return
        }
      }
      if (!d) {
        const unit = this.world.hit(x, y, this.state.units)
        this.world.hover = unit?.id
        canvas.style.cursor = this.advance
          ? 'crosshair'
          : unit
            ? unit.team === this.team
              ? 'pointer'
              : 'crosshair'
            : 'default'
        return
      }
      if (d.id !== e.pointerId) return
      if (!d.moved && Math.hypot(x - d.x, y - d.y) < (e.pointerType === 'mouse' ? 4 : 9)) return
      d.moved = true
      if (d.pan) {
        const a = this.world.ground(d.lastX, d.lastY),
          b = this.world.ground(x, y)
        this.world.pan(a.x - b.x, a.z - b.z)
        d.lastX = x
        d.lastY = y
      } else {
        const rect = el('drag')
        rect.hidden = false
        Object.assign(rect.style, {
          left: Math.min(x, d.x) + 'px',
          top: Math.min(y, d.y) + 'px',
          width: Math.abs(x - d.x) + 'px',
          height: Math.abs(y - d.y) + 'px',
        })
      }
    }
    canvas.onpointerup = (e) => {
      this.touches.delete(e.pointerId)
      const d = this.drag
      if (!d || d.id !== e.pointerId) return
      this.drag = undefined
      el('drag').hidden = true
      if (!this.playing) return
      if (!d.moved && e.button !== 1) this.tap(e)
      else if (!d.pan) {
        const units = this.own.filter((u) => {
          const p = this.world.project(u, u.kind === 'hq' ? 1.65 : 0.6)
          return p.visible && (p.x - d.x) * (p.x - e.clientX) <= 0 && (p.y - d.y) * (p.y - e.clientY) <= 0
        })
        this.select(units, e.shiftKey)
      }
    }
    canvas.onpointercancel = () => this.clearInput()
    canvas.onpointerleave = () => (this.world.hover = undefined)
    const locate = (e: PointerEvent) => {
      const rect = this.map.getBoundingClientRect()
      return { x: (SIZE * (e.clientX - rect.left)) / rect.width, z: (SIZE * (e.clientY - rect.top)) / rect.height }
    }
    this.map.onpointerdown = (e) => {
      if (!this.playing) return
      const p = locate(e)
      if (e.button === 2 || this.advance) {
        const target = this.state.units.find(
          (u) => u.team !== this.team && Math.hypot(u.x - p.x, u.z - p.z) < STATS[u.kind].r + 1.4
        )
        this.order(p, target)
      } else {
        this.map.setPointerCapture(e.pointerId)
        this.world.center(p)
      }
    }
    this.map.onpointermove = (e) => {
      if (this.map.hasPointerCapture(e.pointerId)) this.world.center(locate(e))
    }
    addEventListener('blur', () => this.clearInput())
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    document.addEventListener('keydown', (e) => {
      if (!this.playing || e.altKey || e.metaKey) return
      if (e.code === 'Space') e.preventDefault()
      if (e.repeat) return
      this.keys.add(e.code)
      if (e.code === 'Space') this.home()
      if (e.code === 'Escape' && (this.advance || this.box)) {
        this.clearInput()
        e.preventDefault()
      }
      for (const [id, , , key] of actions) if (e.code === 'Key' + key) this.action(id)
      for (const [kind, key] of builds) if (e.code === 'Key' + key) this.build(kind)
      if (/^Digit[1-9]$/.test(e.code)) {
        if (e.ctrlKey) {
          e.preventDefault()
          this.groups.set(e.code, [...this.selection])
          toast('Control group ' + e.key + ' assigned')
        } else {
          const units = this.own.filter((u) => this.groups.get(e.code)?.includes(u.id))
          if (units.length) {
            this.select(units)
            if (this.double(e.code)) this.world.center(units[0])
          }
        }
      }
    })
  }
  draw(time: number, dt: number) {
    const k = this.keys
    const speed = (k.has('ShiftLeft') ? 1.55 : 0.85) * this.world.scale * dt
    const dx = Number(k.has('KeyD') || k.has('ArrowRight')) - Number(k.has('KeyA') || k.has('ArrowLeft'))
    const dz = Number(k.has('KeyS') || k.has('ArrowDown')) - Number(k.has('KeyW') || k.has('ArrowUp'))
    if (dx || dz) this.world.pan(dx * speed, dz * speed)
    this.world.render(this.state, this.selection, time, dt)
    this.radar()
  }
  private radar() {
    const c = this.ctx
    const ratio = this.map.width / SIZE
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.drawImage(this.world.terrain, 0, 0, SIZE, SIZE)
    c.lineWidth = 0.4
    c.strokeStyle = '#e6e1b61c'
    for (let i = 0; i < SIZE; i += 10) {
      c.beginPath()
      c.moveTo(i, 0)
      c.lineTo(i, SIZE)
      c.moveTo(0, i)
      c.lineTo(SIZE, i)
      c.stroke()
    }
    for (const p of DEPOTS) {
      c.save()
      c.translate(p.x, p.z)
      c.rotate(Math.PI / 4)
      c.fillStyle = '#ffce63'
      c.fillRect(-2.2, -2.2, 4.4, 4.4)
      c.restore()
    }
    for (const u of this.state.units) {
      const r = u.kind === 'hq' ? 3.2 : u.kind === 'tank' ? 1.65 : 1.3
      if (this.selection.has(u.id)) {
        c.strokeStyle = '#b0ff9b'
        c.lineWidth = 0.8
        c.strokeRect(u.x - r - 0.7, u.z - r - 0.7, r * 2 + 1.4, r * 2 + 1.4)
      }
      c.fillStyle = '#0a1923'
      c.fillRect(u.x - r - 0.35, u.z - r - 0.35, 2 * r + 0.7, 2 * r + 0.7)
      c.fillStyle = u.team ? '#ff5d4d' : '#4eb2ff'
      c.fillRect(u.x - r, u.z - r, 2 * r, 2 * r)
      if (u.kind === 'hq') {
        c.fillStyle = '#fff'
        c.fillRect(u.x - 1.2, u.z - 1.2, 2.4, 2.4)
      }
    }
    c.strokeStyle = '#fffdec'
    c.fillStyle = '#fffced13'
    c.lineWidth = 0.72
    c.beginPath()
    for (const p of this.world.viewport()) c.lineTo(p.x, p.z)
    c.closePath()
    c.fill()
    c.stroke()
  }
}
