export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const media = new URL(import.meta.env.DEV ? './media/' : './client/media/', document.baseURI).href
export function clock(ticks: number) {
  const seconds = Math.floor(ticks / 20)
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
let delay = 0
export function toast(message: string) {
  const node = el('toast')
  node.innerText = message
  node.hidden = false
  clearTimeout(delay)
  delay = window.setTimeout(() => (node.hidden = true), 2300)
}
