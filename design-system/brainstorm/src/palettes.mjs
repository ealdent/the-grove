// Palettes.
//
// A palette is one sheet and a handful of named inks. A direction wears a
// palette by pointing its own slots (--paper, --ink, --i1 to --i5) at those
// inks, so the same plate and the same components print in either.
//
// "House" is every direction in the inks it was drawn with; those values live
// in each dir-*.css and only their names are repeated here. Moondog is the
// first named palette.

// ---- Moondog ----------------------------------------------------------------
// Light to dark. Halo, Midnight and Dune are the paper, ink and gold that
// the site's stylesheet declares; Slate and Mist are its two softer inks. The oranges
// exist only in artwork, so they are measured from it: Ember is the logo's
// disc and wordmark, Corgi the coat, Moon the moon's face, Dusk the top of
// the film's sky. Corgi is two steps lighter than measured (E5641C) so that
// Midnight words on it clear 4.5 to 1.
export const moondog = [
  { id: 'halo', name: 'Halo', hex: 'FAEEE5', job: 'The sheet. Left unprinted.' },
  { id: 'moon', name: 'Moon', hex: 'F9BA8C', job: 'Quiet fills behind words.' },
  { id: 'dune', name: 'Dune', hex: 'D98A32', job: 'The second accent.' },
  { id: 'corgi', name: 'Corgi', hex: 'E6671D', job: 'The warm accent.' },
  { id: 'ember', name: 'Ember', hex: 'C53006', job: 'The mark. Once to a page.' },
  { id: 'dusk', name: 'Dusk', hex: '631501', job: 'Deep fields. The warm dark.' },
  { id: 'midnight', name: 'Midnight', hex: '16263F', job: 'Words and rules.' },
];
// The key ink, thinned. Not inks of their own.
export const thinned = [
  { id: 'slate', name: 'Slate', hex: '46546B', job: 'second-level words' },
  { id: 'mist', name: 'Mist', hex: '8B94A3', job: 'hairlines and the faintest marks' },
];
const md = Object.fromEntries([...moondog, ...thinned].map((i) => [i.id, i]));

export const palettes = [
  { id: 'moondog', name: 'Moondog', note: 'One family of oranges, with Midnight for the words.', paper: '#FAEEE5', ink: '#16263F', chips: ['moon', 'dune', 'corgi', 'ember', 'dusk', 'midnight'].map((i) => '#' + md[i].hex) },
  { id: 'house', name: 'House inks', note: 'Each direction in the inks it was drawn with.', paper: '#F2EDE0', ink: '#1C1B19', chips: ['#F2B21B', '#EC9AA6', '#D93A26', '#1F7F58', '#27409A', '#1C1B19'] },
];
export const defaultPalette = 'moondog';

// ---- color arithmetic ---------------------------------------------------------
const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (hex) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// One transparent ink printed over another.
export const over = (a, b) => rgb(a).map((v, i) => Math.round((v * rgb(b)[i]) / 255).toString(16).padStart(2, '0')).join('').toUpperCase();

// ---- what each direction wears ---------------------------------------------------
// Slots: 'sheet', 'ink', 'i1' to 'i5', 'a+b' for one slot printed over another.
// A ':shape' suffix picks Primer's chip shapes. `set` holds extra variables a
// direction reads when an ink needs different words on it than its house ink
// did: an ink by name, or 'a+b' for the color where two of them overprint.
const wear = {
  a: {
    house: {
      caption: '1. Blue curve. Ultramarine on natural stock.',
      list: [['sheet', 'Natural stock', 'F2EDE0'], ['i1', 'Ultramarine', '27409A'], ['i2', 'Cadmium red', 'D93A26'], ['i3', 'Cadmium yellow', 'F2B21B'], ['i4', 'Viridian', '1F7F58'], ['ink', 'Lamp black', '1C1B19']],
      night: { chips: ['#EDE6D6', '#4A66CC', '#E2482F', '#F2B21B', '#2E9A6C'] },
    },
    moondog: {
      caption: '1. Curve. Ember on Halo.',
      slots: { i1: 'ember', i2: 'corgi', i3: 'dune', i4: 'dusk' },
      set: { hot: 'ember' },
      list: ['sheet', 'i1', 'i2', 'i3', 'i4', 'ink'],
      night: { chips: ['halo', 'moon', 'dune', 'corgi', 'ember'] },
    },
  },
  b: {
    house: {
      caption: '2. Quarter turn. Black and signal red on white offset.',
      list: [['sheet', 'White offset', 'F4F2EC'], ['ink', 'Black', '151413'], ['i1', 'Signal red', 'E2371D'], ['i2', 'Stone gray', 'B9B6AE']],
      night: { chips: ['#F4F2EC', '#E2371D', '#8F8C85'] },
    },
    moondog: {
      caption: '2. Quarter turn. Midnight and Ember on Halo.',
      slots: { i1: 'ember', i2: 'mist' },
      list: ['sheet', 'ink', 'i1', 'i2'],
      night: { chips: ['halo', 'corgi', 'mist'] },
    },
  },
  c: {
    house: {
      caption: '3. Night owl. Twenty tiles, six inks.',
      list: [['sheet', 'Rice-white stock', 'EFE6D3'], ['i1', 'Vermilion', 'DC4B2B'], ['i2', 'Peony', 'EC9AA6'], ['i3', 'Indigo', '26347B'], ['i4', 'Teal', '1D8A82'], ['i5', 'Mustard', 'E2A52C'], ['ink', 'Black', '1D1B19']],
      night: { chips: ['#EFE6D3', '#DC4B2B', '#EC9AA6', '#2BA39A', '#E2A52C'] },
    },
    moondog: {
      caption: '3. Night owl. Twenty tiles, six inks.',
      slots: { i1: 'ember', i2: 'moon', i3: 'dusk', i4: 'corgi', i5: 'dune' },
      set: { on4: 'midnight' },
      list: ['sheet', 'i1', 'i2', 'i3', 'i4', 'i5', 'ink'],
      night: { chips: ['halo', 'ember', 'moon', 'corgi', 'dune'] },
    },
  },
  d: {
    house: {
      caption: '4. Corner band. Four earth inks and an avocado.',
      list: [['sheet', 'Oatmeal stock', 'E9DEC7'], ['i1', 'Chocolate', '3A2618'], ['i2', 'Rust', 'B5492A'], ['i3', 'Pumpkin', 'E07B2A'], ['i4', 'Harvest gold', 'E9B43C'], ['i5', 'Avocado', '74783A']],
      night: { chips: ['#E9DEC7', '#C9562F', '#E07B2A', '#E9B43C', '#8F9447'] },
    },
    moondog: {
      caption: '4. Corner band. Four sunset inks around a Midnight disc.',
      slots: { i1: 'dusk', i2: 'ember', i3: 'corgi', i4: 'dune', i5: 'midnight' },
      set: { onp: 'midnight' },
      list: ['sheet', 'i1', 'i2', 'i3', 'i4', 'i5'],
      night: { paper: 'dusk', chips: ['halo', 'ember', 'corgi', 'dune', 'moon'] },
    },
  },
  e: {
    house: {
      caption: 'fig. 5. three shapes on a line, with the construction left in.',
      list: [['sheet', 'gray board', 'E3E0D6'], ['i1', 'red', 'D8392B'], ['i2:tri', 'yellow', 'F1BE1B'], ['i3:dot', 'blue', '1E4FA0'], ['ink:line', 'black, for lines', '171615']],
      night: { chips: ['#D8392B', '#F1BE1B:tri', '#3B6FCB:dot', '#E3E0D6:line'], label: 'night stock' },
    },
    moondog: {
      caption: 'fig. 5. three shapes on a line, with the construction left in.',
      slots: { i1: 'ember', i2: 'dune', i3: 'corgi' },
      set: { on3: 'midnight' },
      list: ['sheet', 'i1', 'i2:tri', 'i3:dot', 'ink:line'],
      names: { sheet: 'halo board', ink: 'midnight, for lines' },
      night: { chips: ['ember', 'dune:tri', 'corgi:dot', 'halo:line'], label: 'night stock' },
    },
  },
  f: {
    house: {
      caption: '6. Belly band. Three inks, seven colors.',
      list: [['sheet', 'Natural stock', 'F3EEE3'], ['i1', 'Blue', '1F5FB0'], ['i2', 'Red', 'F2545B'], ['i3', 'Yellow', 'FFD83A'], ['i1+i2', 'Blue over red', '1D1F3F'], ['i1+i3', 'Blue over yellow', '1F5028'], ['i2+i3', 'Red over yellow', 'F24715']],
      night: { flood: true, label: 'Night is a flood of blue' },
    },
    moondog: {
      caption: '6. Belly band. Three inks, and a fourth where Corgi crosses Dune.',
      slots: { i1: 'midnight', i2: 'corgi', i3: 'dune' },
      set: { on2: 'midnight', num: 'corgi+dune' },
      list: ['sheet', 'i1', 'i2', 'i3', 'i1+i2', 'i1+i3', 'i2+i3'],
      night: { flood: true, cut: true, label: 'Night is a flood of Midnight' },
    },
  },
};

const ref = (slot) => (slot === 'ink' ? 'var(--ink)' : `var(--${slot})`);
const chip = (spec, sheet = false) => {
  const [what, shape] = spec.split(':');
  if (sheet) return '<i class="chip sheetchip"></i>';
  const [a, b] = what.split('+');
  const color = (s) => (s.startsWith('#') ? s : ref(s));
  return `<i class="chip${b ? ' two' : ''}${shape ? ' ' + shape : ''}" style="--c:${color(a)}${b ? `;--c2:${color(b)}` : ''}"></i>`;
};
const row = (spec, name, hex) => `<li>${chip(spec, spec === 'sheet')}<span>${name}</span><code>${hex}</code></li>`;

// Name and hex of whatever a Moondog slot holds.
function worn(w, spec) {
  const slot = spec.split(':')[0];
  if (slot === 'sheet') return [w.names?.sheet || 'Halo stock', md.halo.hex];
  if (slot === 'ink') return [w.names?.ink || md.midnight.name, md.midnight.hex];
  if (slot.includes('+')) {
    const [a, b] = slot.split('+').map((s) => md[w.slots[s]]);
    return [`${a.name} over ${b.name}`, over(a.hex, b.hex)];
  }
  const ink = md[w.slots[slot]];
  return [ink.name, ink.hex];
}

const listHtml = (id, pal) => {
  const w = wear[id][pal];
  const rows = pal === 'house' ? w.list.map(([s, n, h]) => row(s, n, h)) : w.list.map((s) => row(s, ...worn(w, s)));
  return `<ul class="inks in-${pal}">\n          ${rows.join('\n          ')}\n        </ul>`;
};
const nightHtml = (id, pal) => {
  const n = wear[id][pal].night;
  // Proof floods the sheet with its dark ink. The other two overprint it, or
  // (where they would vanish into it) print in holes cut out of it.
  if (n.flood) return `<div class="night in-${pal}"><i class="chip knock"></i>${['i2', 'i3'].map((s) => chip(n.cut ? s + ':cut' : s)).join('')}<span>${n.label}</span></div>`;
  const chips = n.chips.map((c) => {
    const [what, shape] = c.split(':');
    return chip((what.startsWith('#') ? what : '#' + md[what].hex) + (shape ? ':' + shape : ''));
  });
  return `<div class="stock night in-${pal}">${chips.join('')}<span>${n.label || 'Night stock'}</span></div>`;
};

// The three pieces of a direction's sheet that name its inks, once per palette.
export const directionText = (id) => ({
  caption: palettes.map((p) => `<span class="in-${p.id}">${wear[id][p.id].caption}</span>`).join(''),
  inks: palettes.map((p) => listHtml(id, p.id)).join('\n        '),
  night: palettes.map((p) => nightHtml(id, p.id)).join('\n        '),
});

// ---- css ---------------------------------------------------------------------------
const v = (id) => (id.includes('+') ? '#' + over(...id.split('+').map((i) => md[i].hex)) : `var(--md-${id})`);
export function paletteCss() {
  const out = [`.board{${[...moondog, ...thinned].map((i) => `--md-${i.id}:#${i.hex}`).join(';')}}`];
  // Only the chosen palette's captions, ink lists and night rows are shown.
  for (const p of palettes) out.push(`.board:not([data-pal="${p.id}"]) .in-${p.id}{display:none}`);
  const on = '.board[data-pal="moondog"]';
  for (const [id, { moondog: w }] of Object.entries(wear)) {
    const vars = { paper: 'halo', ink: 'midnight', ...w.slots, ...w.set };
    out.push(`${on} .dir-${id}{${Object.entries(vars).map(([k, ink]) => `--${k}:${v(ink)}`).join(';')}}`);
    if (!w.night.flood) out.push(`${on} .dir-${id} .night{--paper:${v(w.night.paper || 'midnight')};--ink:${v('halo')}}`);
  }
  return out.join('\n');
}

// ---- the palette picker ---------------------------------------------------------------
export const palettePicker = () =>
  palettes
    .map((p) => `<button class="stock pal" type="button" role="radio" aria-checked="${p.id === defaultPalette}" data-pal="${p.id}" style="--paper:${p.paper};--ink:${p.ink}"><span class="pal-chips" aria-hidden="true">${p.chips.map((c) => `<i style="--c:${c}"></i>`).join('')}</span><span class="pal-text"><b>${p.name}</b><span>${p.note}</span></span></button>`)
    .join('\n    ');

// ---- the Moondog specimen ----------------------------------------------------------------
// Each swatch carries the words that print best on it, and the contrast they get.
const best = (hex) => (contrast(hex, md.midnight.hex) >= contrast(hex, md.halo.hex) ? 'midnight' : 'halo');
export const swatches = () =>
  moondog
    .map((i) => {
      const on = best(i.hex);
      const ratio = contrast(i.hex, md[on].hex);
      return `<li class="sw${i.id === 'halo' ? ' sw-sheet' : ''}" style="--c:${v(i.id)};--on:${v(on)}"><div class="sw-ink"><span>Aa</span><small title="${md[on].name} on ${i.name}, contrast ${ratio.toFixed(1)} to 1">${ratio.toFixed(1)}</small></div><b>${i.name}</b><code>${i.hex}</code><p>${i.job}</p></li>`;
    })
    .join('\n      ');
// Which inks can be words on the sheet: 4.5 to 1 or better against Halo.
export const wordInks = () => {
  const all = [...moondog, ...thinned].filter((i) => i.id !== 'halo').map((i) => ({ ...i, ratio: contrast(i.hex, md.halo.hex) })).sort((a, b) => b.ratio - a.ratio);
  const yes = all.filter((i) => i.ratio >= 4.5), no = all.filter((i) => i.ratio < 4.5);
  return `${yes.map((i) => `<span class="md-word" style="color:${v(i.id)}"><b>${i.name}</b> ${i.ratio.toFixed(1)}</span>`).join('')}<span>${no.map((i) => i.name).join(', ').replace(/, ([^,]*)$/, ' and $1')} are for shapes.</span>`;
};
export const thin = () =>
  thinned.map((i) => `<span class="md-thin-ink"><i class="chip" style="--c:${v(i.id)}"></i><b>${i.name}</b><code>${i.hex}</code><span>${i.job}</span></span>`).join('\n      ');

// Three sheets. Each draws the same small poster (`poster` comes from the
// build: it stacks the passes) in four of the inks, then a dot for every ink
// that can still be told from the sheet (1.4 to 1 or better against it).
const sheets = [
  { id: 'halo', name: 'Halo', note: 'The day sheet. Words in Midnight.', ink: 'midnight', poster: ['ember', 'corgi', 'dusk', 'midnight'] },
  { id: 'midnight', name: 'Midnight', note: 'The night sheet. Dusk is lost, and Corgi does Ember’s job.', ink: 'halo', poster: ['moon', 'ember', 'corgi', 'halo'] },
  { id: 'ember', name: 'Ember', note: 'The poster sheet. Words in Halo only. Corgi and Dune go quiet.', ink: 'halo', poster: ['moon', 'corgi', 'dusk', 'halo'] },
];
export const sheetCards = (poster) =>
  sheets
    .map((s) => ({ ...s, dots: moondog.filter((i) => i.id !== s.id && contrast(i.hex, md[s.id].hex) >= 1.4).map((i) => i.id) }))
    .map((s) => `<div class="stock mdsheet" style="--paper:${v(s.id)};--ink:${v(s.ink)};${s.poster.map((c, i) => `--i${i + 1}:${v(c)}`).join(';')}">${poster(`A disc over two hills, on ${s.name}`)}<p class="mddots" role="img" aria-label="Inks that show on ${s.name}: ${s.dots.map((d) => md[d].name).join(', ')}">${s.dots.map((d) => `<i style="--c:${v(d)}" title="${md[d].name}"></i>`).join('')}</p><b>${s.name}</b><span>${s.note}</span></div>`)
    .join('\n    ');
