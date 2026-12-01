// The same small piece of interface, printed once per direction: a record on
// a shelf. Same structure every time, so the differences are the system's.

const icon = (id, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-${id}"/></svg>`;

const transport = () => `
      <button class="tp prev" type="button" aria-label="Previous track">${icon('prev')}</button>
      <label class="tp play"><input type="checkbox" aria-label="Play">${icon('play', 'i-play')}${icon('pause', 'i-pause')}</label>
      <button class="tp next" type="button" aria-label="Next track">${icon('next')}</button>`;

// Primer gives each shape a job, so its transport is the three shapes
// themselves. Each is drawn twice: once in ink, once as the pen line round it.
const shape = (label, cls, el) => `
      <button class="tp shape" type="button" aria-label="${label}"><svg viewBox="0 0 40 40" aria-hidden="true">${el(`class="fl ${cls}"`)}${el('class="pen"')}</svg></button>`;
const shapeTransport = () =>
  shape('Play', 'i2', (a) => `<path ${a} d="M7 4L36 20L7 36Z"/>`) +
  shape('Stop', 'i1', (a) => `<rect ${a} x="6" y="6" width="28" height="28"/>`) +
  shape('Record', 'i3', (a) => `<circle ${a} cx="20" cy="20" r="15"/>`);

const base = {
  album: 'Plates 1–12',
  artist: 'The Offset Quartet',
  tags: ['Jazz', '1974', 'Stereo'],
  tracks: ['Blue curve', 'Red field', 'Yellow edge'],
  find: 'Find a record',
  query: 'blue',
  sides: ['Side A', 'Side B'],
  shuffle: 'Shuffle',
  add: 'Add to shelf',
  addMark: '',
  share: 'Share',
  num: (n) => String(n),
  tagHtml: (tags) => tags.map((t) => `<span>${t}</span>`).join(''),
  transport,
};

const lower = (o) => ({
  ...o,
  album: o.album.toLowerCase(),
  artist: o.artist.toLowerCase(),
  tags: o.tags.map((t) => t.toLowerCase()),
  tracks: o.tracks.map((t) => t.toLowerCase()),
  find: o.find.toLowerCase(),
  sides: o.sides.map((t) => t.toLowerCase()),
  shuffle: o.shuffle.toLowerCase(),
  add: o.add.toLowerCase(),
  share: o.share.toLowerCase(),
});

export const directions = [
  { ...base, id: 'a', sleeve: 'A red field with one curved edge', tagHtml: (t) => `<span>${t[0]}, ${t[1]}, ${t[2].toLowerCase()}</span>` },
  { ...base, id: 'b', sleeve: 'Sixteen dots shrinking row by row, one of them red', num: (n) => `0${n}` },
  { ...base, id: 'c', sleeve: 'Sixteen square tiles, each holding one shape' },
  { ...base, id: 'd', sleeve: 'Four nested arches in earth colors' },
  { ...lower(base), id: 'e', sleeve: 'A triangle inside a circle inside a square', transport: shapeTransport, addMark: '<i class="go"></i>' },
  { ...base, id: 'f', sleeve: 'Blue and red bars crossing over a yellow disc' },
];

// `sleeve(id, label)` comes from the build: it stacks the sleeve's ink passes.
export function player(d, sleeve) {
  const rows = d.tracks
    .map((t, i) => `        <li${i === 0 ? ' class="on"' : ''}><span class="n">${d.num(i + 1)}</span><span class="t">${t}</span><span class="d">${['4:12', '3:48', '5:05'][i]}</span></li>`)
    .join('\n');
  return `<div class="use">
    <article class="rec" aria-label="Now playing">
      ${sleeve(d.id, d.sleeve)}
      <div class="rec-meta">
        <h4 class="rec-title">${d.album}</h4>
        <p class="rec-by">${d.artist}</p>
        <p class="tags">${d.tagHtml(d.tags)}</p>
      </div>
      <div class="scrub" role="img" aria-label="1 minute 36 of 4 minutes 12"><i class="bar"></i><i class="fill"></i><i class="knob"></i></div>
      <div class="times"><span>1:36</span><span>4:12</span></div>
      <div class="transport">${d.transport()}
      </div>
    </article>
    <div class="shelf">
      <label class="field"><span>${d.find}</span><span class="well"><input type="text" value="${d.query}" spellcheck="false" autocomplete="off"></span></label>
      <div class="barrow">
        <div class="seg" role="radiogroup" aria-label="Side">
          <label><input type="radio" name="side-${d.id}" checked><span>${d.sides[0]}</span></label>
          <label><input type="radio" name="side-${d.id}"><span>${d.sides[1]}</span></label>
        </div>
        <label class="tog"><input type="checkbox" checked><i></i><span>${d.shuffle}</span></label>
      </div>
      <ol class="tracks">
${rows}
      </ol>
      <div class="acts"><button class="btn primary" type="button">${d.add}${d.addMark}</button><button class="btn quiet" type="button">${d.share}</button></div>
    </div>
  </div>`;
}
