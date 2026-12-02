// Where ink stops.
//
// The page itself is flat color. The one place the print shows is the edge of
// a shape: on uncoated paper, ink soaks a little way into the sheet and follows
// its fibres, so the boundary is soft and slightly ragged instead of cut.
//
// Each edge here is one SVG filter, used through CSS `filter: var(--edge)`:
//
//   1. blur the shape a touch, which gives a soft ramp across its boundary
//      (and rounds sharp corners the way ink gain does);
//   2. inside that ramp only, push the ramp up and down with a field of short
//      fibres, so the middle of a solid is never touched;
//   3. cut the result off steeply to get coverage, and fill it with the
//      shape's own color.
//
// The fibre field is a small tile drawn in code below and embedded once.
import zlib from 'node:zlib';

// ---- a tiny 8-bit grayscale PNG encoder ---------------------------------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
function pngGray(w, h, px) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8; // bit depth; color type 0 (gray) and the rest stay zero
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w, w).copy(raw, y * (w + 1) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- the fibre field ------------------------------------------------------
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// A seamless square of short fibres lying in every direction, with a little
// fine grain between them, flattened to an even spread of grays. `len` and
// `wid` are in image pixels; the tile is drawn at two pixels per CSS pixel.
function fibreTile({ W = 256, n = 2600, len = [5, 16], wid = 0.7, grain = 0.35, bend = 0.25, seed = 11 } = {}) {
  const r = random(seed);
  const field = new Float32Array(W * W);
  const wrap = (v) => ((v % W) + W) % W;
  const dab = (x, y, w) => {
    const x0 = Math.floor(x) - 1, y0 = Math.floor(y) - 1;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const px = x0 + i, py = y0 + j;
      const d2 = (px + 0.5 - x) ** 2 + (py + 0.5 - y) ** 2;
      field[wrap(py) * W + wrap(px)] += w * Math.exp(-d2 / (2 * wid * wid));
    }
  };
  for (let k = 0; k < n; k++) {
    let x = r() * W, y = r() * W, th = r() * Math.PI * 2;
    const L = len[0] + r() * (len[1] - len[0]);
    const w = (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5); // some fibres take ink, some refuse it
    const turn = (r() - 0.5) * bend;
    for (let s = 0; s < L; s += 0.5) {
      dab(x, y, w * Math.sqrt(Math.max(0, Math.sin((Math.PI * (s + 0.25)) / L))));
      x += Math.cos(th) * 0.5; y += Math.sin(th) * 0.5; th += turn * 0.5;
    }
  }
  let mean = 0, dev = 0;
  for (const v of field) mean += v;
  mean /= field.length;
  for (const v of field) dev += (v - mean) ** 2;
  dev = Math.sqrt(dev / field.length) || 1;

  const white = new Float32Array(W * W);
  for (let i = 0; i < white.length; i++) white[i] = r() + r() + r() - 1.5;
  const k = [1, 2, 1];
  const mixed = new Float32Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    let g = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) g += white[wrap(y + j) * W + wrap(x + i)] * k[i + 1] * k[j + 1];
    mixed[y * W + x] = (field[y * W + x] - mean) / dev + (grain * g) / 4.5;
  }
  // Rank every pixel so the grays are evenly spread: half the tile is above
  // mid-gray, and a threshold moves through it at an even rate.
  const order = Uint32Array.from(mixed.keys()).sort((p, q) => mixed[p] - mixed[q]);
  const out = new Uint8Array(W * W);
  order.forEach((p, rank) => { out[p] = Math.min(255, Math.floor((rank / order.length) * 256)); });
  return out;
}

const TILE = 128; // CSS pixels covered by one tile
const tiles = {
  fib: { W: 256, seed: 11 },
};

// ---- the edges ------------------------------------------------------------
// s: width of the soft ramp, in CSS px (also how far corners round)
// a: how hard the fibres push the ramp around (0 = not at all)
// K: how steeply coverage is cut off (low = fuzzy, high = crisp)
// t: where it is cut (below .5 the shape gains a little, above it loses)
// `fine` is the same edge at a smaller scale, for rules, rings, small marks
// and big type, which the full edge would eat.
export const edges = [
  { id: 'cut', name: 'Cut', note: 'Vector sharp. No press.' },
  { id: 'kiss', name: 'Kiss', note: 'Ink sits on top. Corners relax.',
    base: { s: 0.7, a: 0, K: 1.5, t: 0.44 }, fine: { s: 0.42, a: 0, K: 2.2, t: 0.44 } },
  // Two steps on the way from Kiss to Soak: the same soft edge, with the
  // fibres let in a third and then two thirds as much.
  { id: 'sip', name: 'Sip', note: 'Kiss, with a first trace of fibre.', tile: 'fib',
    base: { s: 0.7, a: 0.3, K: 1.5, t: 0.44 }, fine: { s: 0.42, a: 0.2, K: 2.2, t: 0.44 } },
  { id: 'drink', name: 'Drink', note: 'About halfway to Soak.', tile: 'fib',
    base: { s: 0.7, a: 0.6, K: 1.5, t: 0.44 }, fine: { s: 0.41, a: 0.4, K: 2.2, t: 0.44 } },
  { id: 'soak', name: 'Soak', note: 'Ink sinks in and fuzzes where it stops.', tile: 'fib',
    base: { s: 0.7, a: 0.9, K: 1.5, t: 0.44 }, fine: { s: 0.4, a: 0.6, K: 2.2, t: 0.44 } },
];
export const defaultEdge = 'sip';

const n4 = (v) => +v.toFixed(4);

// One filter. `scale` enlarges everything for the loupe; `pad` is how far past
// the element's box the result may reach, as a percentage of the box.
function filter(id, { s, a, K, t }, { tile, scale = 1, pad = 15 }) {
  const region = `x="-${pad}%" y="-${pad}%" width="${100 + 2 * pad}%" height="${100 + 2 * pad}%"`;
  const blur = `<feGaussianBlur in="SourceGraphic" stdDeviation="${n4(s * scale)}" result="b"/>`;
  // Flat color carried out past the old edge, so the shape can grow into it.
  const carry = `<feComponentTransfer in="b" result="x"><feFuncA type="linear" slope="30"/></feComponentTransfer>
    <feComposite in="SourceGraphic" in2="x" operator="over" result="ink"/>`;
  if (!a) {
    return `<filter id="${id}" ${region} color-interpolation-filters="sRGB">
    ${blur}
    <feComponentTransfer in="b" result="cov"><feFuncA type="linear" slope="${n4(K)}" intercept="${n4(0.5 - K * t)}"/></feComponentTransfer>
    ${carry}
    <feComposite in="ink" in2="cov" operator="in"/>
  </filter>`;
  }
  const c = 1 / (1 + a);
  return `<filter id="${id}" ${region} color-interpolation-filters="sRGB">
    <feImage href="#tx-${tile}${scale === 1 ? '' : '-x'}" result="t"/>
    <feColorMatrix in="t" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="n"/>
    ${blur}
    <feComponentTransfer in="b" result="bi"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>
    <feComposite in="b" in2="bi" operator="arithmetic" k1="4" k2="0" k3="0" k4="0" result="band"/>
    <feComposite in="band" in2="n" operator="arithmetic" k1="${n4(a)}" k2="0" k3="0" k4="0" result="push"/>
    <feComposite in="b" in2="push" operator="arithmetic" k1="0" k2="${n4(c)}" k3="${n4(c)}" k4="0" result="sum"/>
    <feComposite in="sum" in2="band" operator="arithmetic" k1="0" k2="1" k3="${n4((-c * a) / 2)}" k4="0" result="u"/>
    <feComponentTransfer in="u" result="cov"><feFuncA type="linear" slope="${n4(K / c)}" intercept="${n4(0.5 - K * t)}"/></feComponentTransfer>
    ${carry}
    <feComposite in="ink" in2="cov" operator="in"/>
  </filter>`;
}

export const LOUPE = 8;

// Everything that goes inside <defs>: the tiles, then four filters per edge.
//   e-<id>     components and small solids
//   e-<id>-l   plates and other large pieces (tighter box, less to paint)
//   e-<id>-f   the fine edge
//   e-<id>-x   the full edge, enlarged for the loupe (and -xf, the fine one)
export function inkDefs() {
  const used = [...new Set(edges.map((e) => e.tile).filter(Boolean))];
  // Each tile becomes a pattern-filled sheet far larger than anything it is
  // laid under, so a filter can simply look through it: no tiling inside the
  // filter, and the fibres line up wherever the element sits.
  const images = used.map((name) => {
    const { W, ...opts } = tiles[name];
    const uri = `data:image/png;base64,${pngGray(W, W, fibreTile({ W, ...opts })).toString('base64')}`;
    return `<pattern id="pt-${name}" patternUnits="userSpaceOnUse" width="${TILE}" height="${TILE}"><image width="${TILE}" height="${TILE}" preserveAspectRatio="none" href="${uri}"/></pattern>
  <pattern id="pt-${name}-x" href="#pt-${name}" patternTransform="scale(${LOUPE})"/>
  <rect id="tx-${name}" x="-512" y="-512" width="4096" height="4096" fill="url(#pt-${name})"/>
  <rect id="tx-${name}-x" x="-512" y="-512" width="4096" height="4096" fill="url(#pt-${name}-x)"/>`;
  });
  const filters = edges.filter((e) => e.base).flatMap((e) => [
    filter(`e-${e.id}`, e.base, { tile: e.tile }),
    filter(`e-${e.id}-l`, e.base, { tile: e.tile, pad: 3 }),
    filter(`e-${e.id}-f`, e.fine, { tile: e.tile }),
    filter(`e-${e.id}-x`, e.base, { tile: e.tile, scale: LOUPE, pad: 30 }),
    filter(`e-${e.id}-xf`, e.fine, { tile: e.tile, scale: LOUPE, pad: 90 }),
  ]);
  return [...images, ...filters].join('\n  ');
}

// The same choice can be made for the whole board (data-edge) or for one
// swatch (class edge-<id>).
export function edgeCss() {
  return edges.map((e) => {
    const v = (suffix) => (e.base ? `url(#e-${e.id}${suffix})` : 'none');
    return `.board[data-edge="${e.id}"],.edge-${e.id}{--edge:${v('')};--edge-lg:${v('-l')};--edge-fine:${v('-f')};--edge-x:${v('-x')};--edge-xf:${v('-xf')}}`;
  }).join('\n');
}
