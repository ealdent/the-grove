// Houses in files of their own. The menu needs no more than a name and a picture, so the house itself is fetched when somebody asks for it.
export const CARDS = [
  { id: 'casino', name: 'The Lucky Sock', place: 'Open 24 hours, no clocks', music: 'casino', blurb: 'The carpet is this loud so that nobody looks up. The house always wins. The house has never met a vacuum cleaner.' },
  { id: 'bowl', name: 'Gutter Galaxy', place: 'League night, 11.40 p.m.', music: 'bowl', blurb: 'Fourteen lanes, one microwave, black light until midnight. Somebody has carpeted lane 13. Nobody has owned up.' },
  { id: 'jet', name: 'Red-Eye 909', place: 'Row 34, somewhere over Greenland', music: 'jet', blurb: 'Nine hours, no legroom, one trolley with a mind of its own. Kindly remain on the carpet.' },
];
const FETCH = { casino: () => import('./casino.js'), bowl: () => import('./bowl.js'), jet: () => import('./jet.js') }, here = new Map(), tables = {};
// A house brings props, crumbs, lights, wallpaper and so on. join('props', PROPS) says: when one is opened, its props go in here.
export const join = (k, into = {}) => { (tables[k] ||= []).push(into); for (const h of here.values()) Object.assign(into, h[k]); return into; };
export const extra = id => here.get(id);
// L: an entry of LEVELS, filled in where it stands. Houses that live in levels.js are always open
export async function open(L) { if (!FETCH[L.id] || here.has(L.id)) return L; const h = (await FETCH[L.id]()).default; if (here.has(L.id)) return L; here.set(L.id, h); for (const k in tables) for (const t of tables[k]) Object.assign(t, h[k]); return Object.assign(L, h.level); }
