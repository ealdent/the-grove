// Procedural paper and ink textures, built as tiny tileable SVGs.
// Each tile is baked into a CSS custom property as a data URI by build.mjs,
// so the page carries no image files and the grain stays sharp at any zoom.

const svg = (size, body) =>
  `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>${body}</svg>`;

// Light and dark alpha branches around a mid value m, so one tile can sit over
// any paper or ink color with plain alpha compositing (no blend modes).
const split = (input, k, m) =>
  `<feColorMatrix in='${input}' type='matrix' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${-k} 0 0 0 ${(k * m).toFixed(3)}' result='d'/>` +
  `<feColorMatrix in='${input}' type='matrix' values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${k} 0 0 0 ${(-k * m).toFixed(3)}' result='w'/>` +
  `<feMerge><feMergeNode in='d'/><feMergeNode in='w'/></feMerge>`;

// Paper tooth: fractal noise used as a height map and lit from the upper left.
// feTile repeats the noise past the tile edge so the lighting kernel wraps and
// the tile repeats without a seam.
export function tooth({ size = 256, freq = 0.42, oct = 3, seed = 8, relief = 1.1, az = 235, el = 52, k = 3 } = {}) {
  const m = Math.sin((el * Math.PI) / 180);
  const pad = 8;
  return svg(
    size,
    `<filter id='f' filterUnits='userSpaceOnUse' x='${-pad}' y='${-pad}' width='${size + pad * 2}' height='${size + pad * 2}' color-interpolation-filters='sRGB'>` +
      `<feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${oct}' seed='${seed}' stitchTiles='stitch' x='0' y='0' width='${size}' height='${size}' result='n'/>` +
      `<feTile in='n' x='${-pad}' y='${-pad}' width='${size + pad * 2}' height='${size + pad * 2}' result='t'/>` +
      `<feDiffuseLighting in='t' surfaceScale='${relief}' diffuseConstant='1' lighting-color='white' result='l'><feDistantLight azimuth='${az}' elevation='${el}'/></feDiffuseLighting>` +
      split('l', k, m) +
      `</filter><rect width='${size}' height='${size}' filter='url(#f)'/>`
  );
}

// Slow clouding: fibre density in the sheet, and uneven ink lay on big solids.
export function cloud({ size = 512, freq = 0.012, oct = 3, seed = 21, k = 0.5 } = {}) {
  return svg(
    size,
    `<filter id='f' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>` +
      `<feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${oct}' seed='${seed}' stitchTiles='stitch' result='n'/>` +
      split('n', k, 0.5) +
      `</filter><rect width='${size}' height='${size}' filter='url(#f)'/>`
  );
}

// Pinholes: sparse specks where ink never reached the valleys of the sheet.
// Used as a mask over a paper-colored layer, so it only shows on ink.
export function speck({ size = 300, freq = 0.8, oct = 2, seed = 5, gain = 9, cut = 5.6 } = {}) {
  return svg(
    size,
    `<filter id='f' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>` +
      `<feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${oct}' seed='${seed}' stitchTiles='stitch'/>` +
      `<feColorMatrix type='matrix' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${gain} ${-cut}'/>` +
      `</filter><rect width='${size}' height='${size}' filter='url(#f)'/>`
  );
}

// Flecks: sparse fibre inclusions for oatmeal and kraft stocks, some dark,
// some pale, each a small soft blob rather than a line.
export function fleck({ size = 360, seed = 13 } = {}) {
  const pass = (fx, fy, s, gain, cut, rgb, max, id) =>
    `<feTurbulence type='fractalNoise' baseFrequency='${fx} ${fy}' numOctaves='2' seed='${s}' stitchTiles='stitch' result='n${id}'/>` +
    `<feColorMatrix in='n${id}' type='matrix' values='0 0 0 0 ${rgb[0]} 0 0 0 0 ${rgb[1]} 0 0 0 0 ${rgb[2]} 0 0 0 ${gain} ${-cut}' result='t${id}'/>` +
    `<feColorMatrix in='t${id}' type='matrix' values='1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 ${max} 0' result='f${id}'/>`;
  return svg(
    size,
    `<filter id='f' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>` +
      pass(0.34, 0.52, seed, 16, 11.5, [0.25, 0.17, 0.1], 0.5, 1) +
      pass(0.55, 0.36, seed + 9, 16, 11.7, [0.2, 0.13, 0.07], 0.42, 2) +
      pass(0.5, 0.5, seed + 23, 16, 11.6, [1, 0.97, 0.9], 0.5, 3) +
      `<feMerge><feMergeNode in='f1'/><feMergeNode in='f2'/><feMergeNode in='f3'/></feMerge>` +
      `</filter><rect width='${size}' height='${size}' filter='url(#f)'/>`
  );
}

export const dataUri = (s) => `url("data:image/svg+xml,${encodeURIComponent(s)}")`;
