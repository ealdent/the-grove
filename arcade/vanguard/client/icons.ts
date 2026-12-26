const paths = {
  crest: 'M1 4h5l6 10 6-10h5L12 23zM8 4h8l-4 7z',
  go: 'M9 5l7 7-7 7',
  cross: 'M6 6l12 12M6 18L18 6',
  menu: 'M3 6h18M3 12h18M3 18h18',
  target: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M11 12h2',
  pin: 'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  network: 'M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM5 16v-4h14v4M12 8v4',
  screen: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  sound: 'M2 9h4l6-5v16l-6-5H2zM16 8q4 4 0 8m3-11q7 7 0 14',
  muted: 'M2 9h4l6-5v16l-6-5H2zM16 9l6 6m0-6-6 6',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  north: 'M12 1l9 21-9-5-9 5zM12 2v14',
  supply: 'M2 7l10-5 10 5v11l-10 5-10-5zM2 7l10 5 10-5m-10 5v11M7 4.5l10 5.2v4',
  squad: 'M2 11l10-6 10 6M2 18l10-6 10 6',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  select: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6M9 9h6v6H9z',
  stop: 'M5 5h14v14H5z',
  army: 'M2 7h7v10H2zM15 7h7v10h-7zM9 4h6v16H9z',
  copy: 'M8 8h12v13H8zM15 5V3H3v12h2',
  back: 'M10 5l-7 7 7 7M4 12h17',
  play: 'M6 3v18l14-9z',
  check: 'M4 12l5 5L20 6',
}
export type Icon = keyof typeof paths
export function icon(name: Icon) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${name === 'crest' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${name === 'crest' ? 0 : 1.8}" stroke-linecap="square" stroke-linejoin="miter"><path d="${paths[name]}"/></svg>`
}
export function icons(root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-icon]')) el.innerHTML = icon(el.dataset.icon as Icon)
}
