import { media, clamp } from './ui.ts'
import type { GameEvent } from '../shared/types.ts'

class Sound {
  enabled = true
  private ctx?: AudioContext
  private noise?: AudioBuffer
  private master?: GainNode
  private score = new Audio()
  private last = new Map<string, number>()
  constructor() {
    this.score.preload = 'none'
    this.score.loop = true
    this.score.volume = 0.35
    this.score.src = media + 'score.mp3'
    try {
      this.enabled = localStorage.getItem('vanguard-sound') !== 'off'
    } catch {}
    document.addEventListener('visibilitychange', () => this.sync())
  }
  private sync() {
    const on = this.enabled && !document.hidden
    if (this.ctx) this.master!.gain.setTargetAtTime(on ? 0.65 : 0, this.ctx.currentTime, 0.02)
    if (on && this.ctx) void this.score.play().catch(() => {})
    else this.score.pause()
  }
  unlock() {
    if (!this.enabled || !window.AudioContext) return
    if (!this.ctx) {
      const c = (this.ctx = new AudioContext())
      const g = (this.master = c.createGain())
      g.connect(c.createDynamicsCompressor()).connect(c.destination)
      this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
      const data = this.noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    void this.ctx.resume()
    this.sync()
  }
  toggle() {
    this.enabled = !this.enabled
    try {
      localStorage.setItem('vanguard-sound', this.enabled ? 'on' : 'off')
    } catch {}
    if (this.enabled) this.unlock()
    else this.sync()
  }
  private voice(f: number, end: number, duration: number, volume: number, noise = false, pan = 0, delay = 0) {
    const c = this.ctx
    if (!c || !this.enabled || document.hidden) return
    const t = c.currentTime + delay
    const gain = c.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    const spatial = c.createStereoPanner()
    spatial.pan.value = clamp(pan, -1, 1)
    gain.connect(spatial).connect(this.master!)
    if (noise) {
      const source = c.createBufferSource(),
        filter = c.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(f, t)
      filter.frequency.exponentialRampToValueAtTime(end, t + duration * 0.7)
      source.buffer = this.noise!
      source.connect(filter).connect(gain)
      source.start(t, Math.random() * 0.45)
      source.stop(t + duration)
    } else {
      const osc = c.createOscillator()
      osc.frequency.setValueAtTime(f, t)
      osc.frequency.exponentialRampToValueAtTime(end, t + duration * 0.65)
      osc.connect(gain)
      osc.start(t)
      osc.stop(t + duration)
    }
  }
  click(high = false) {
    this.voice(2100, 400, 0.06, 0.07, true)
    this.voice(high ? 1260 : 760, high ? 910 : 600, 0.08, 0.047)
  }
  event(e: GameEvent, pan: number, vol: number) {
    const now = performance.now()
    if (now - (this.last.get(e.type) ?? 0) < 60) return
    this.last.set(e.type, now)
    switch (e.type) {
      case 'fire': {
        const heavy = e.kind === 'tank'
        this.voice(
          heavy ? 140 : 320,
          heavy ? 30 : 87,
          heavy ? 0.54 : 0.14,
          vol * (heavy ? 0.34 : 0.15),
          false,
          pan
        )
        this.voice(heavy ? 3200 : 7200, 130, heavy ? 0.68 : 0.19, vol * (heavy ? 1.1 : 0.44), true, pan)
        break
      }
      case 'hit':
        this.voice(3800, 420, 0.22, 0.32 * vol, true, pan)
        this.voice(e.arc === 'front' ? 1560 : 340, 120, 0.23, 0.085 * vol, false, pan)
        break
      case 'destroy':
        this.voice(2100, 70, 1.45, vol * 1.8, true, pan)
        this.voice(106, 25, 1.2, 0.51 * vol, false, pan)
        this.voice(630, 70, 1, 0.75 * vol, true, pan, 0.18)
        break
      case 'deposit':
      case 'spawn':
        this.voice(760, 920, 0.16, 0.055)
        this.voice(1150, 1150, 0.18, 0.043, false, 0, 0.085)
    }
  }
}
export const sound = new Sound()
