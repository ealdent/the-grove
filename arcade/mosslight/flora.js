// Rooted underwater fronds, floating leaves and surface blooms, in paint order.
// Render once into a terrain tile. Geometry is independent of the simulation clock.
globalThis.MossFlora = (() => {
  'use strict';

  const TAU = Math.PI * 2;
  // Deep leaves, half-light, leaf face, sunward edge, filaments and pollen.
  const palettes = [
    ['#042f35', '#095348', '#197555', '#4b9b5a', '#a6c85b', '#fffbaa'],
    ['#092f32', '#144d3e', '#267648', '#6dad4b', '#d6d961', '#ffeaaa'],
    ['#392635', '#663f32', '#9e5c28', '#d68e34', '#f4c153', '#fff6ae'],
    ['#0c293f', '#0a485b', '#136678', '#2d9caa', '#79e6df', '#d6fff2'],
    ['#241f48', '#473773', '#7751a6', '#b571b6', '#f29fd1', '#ffe0b8']
  ];
  const petals = [
    ['#9b294b', '#fc7896', '#fff6cd'],
    ['#96213d', '#fa4952', '#ffbf8a'],
    ['#a94810', '#ffa414', '#ffef83'],
    ['#1369aa', '#34ece5', '#e2fff7'],
    ['#712769', '#f44baa', '#ffcfdf']
  ];

  function draw(ctx, biome, seed, radius) {
    // Mix nearby tile indices before using them for the overall orientation.
    let state = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    state = Math.imul(state ^ (state >>> 16), 0x45d9f3b);
    const rand = () => {
      state = (Math.imul(state, 1664525) + 1013904223) | 0;
      return (state >>> 0) / 4294967296;
    };
    const range = (a, b) => a + rand() * (b - a);
    const palette = palettes[biome];
    const { cos, sin } = Math;
    const dot = (x, y, r, paint) => {
      ctx.fillStyle = paint;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    };
    const stroke = (paint, width) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = paint;
      ctx.stroke();
    };
    const glow = (x, y, r, paint) => {
      const fog = ctx.createRadialGradient(x, y, 0, x, y, r);
      fog.addColorStop(0, paint);
      fog.addColorStop(1, paint.slice(0, 7) + '00');
      ctx.fillStyle = fog;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    };

    function dew(x, y, r) {
      dot(x, y + r * .25, r, '#04151f8c');
      dot(x, y, r * .91, '#a4ffe38c');
      dot(x - r * .33, y - r * .3, r * .38, '#fcffe2');
    }

    // Tapered leaf with a folded blade and a thin glint on one side.
    function blade(x, y, angle, len, width, tone) {
      const dx = cos(angle) * len, dy = sin(angle) * len;
      const nx = -sin(angle) * width, ny = cos(angle) * width;
      const bend = range(-.9, .9);
      const midX = x + dx * .48 + nx * bend, midY = y + dy * .48 + ny * bend;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(midX - nx, midY - ny, x + dx, y + dy);
      ctx.quadraticCurveTo(midX + nx, midY + ny, x, y);
      ctx.fillStyle = palette[tone];
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(midX, midY, x + dx, y + dy);
      ctx.quadraticCurveTo(midX + nx, midY + ny, x, y);
      ctx.fillStyle = '#02152f52';
      ctx.fill();
      if (width > 4) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(midX - nx, midY - ny, x + dx, y + dy);
        stroke(palette[tone + 1] + '9a', .52);
      }
    }

    function frond(x, y, angle, length, tone) {
      const turn = range(-1.4, 1.4);
      const point = t => {
        const a = angle + turn * t * .55;
        return [x + cos(a) * t * length, y + sin(a) * t * length];
      };
      const lace = biome === 3 || biome === 4;
      const count = lace ? 15 : 10;
      for (let i = 1; i < count; i++) {
        const t = i / count;
        const [px, py] = point(t);
        const w = (.07 + .18 * sin(Math.PI * t)) * length;
        for (const side of [-1, 1]) {
          const a = angle + turn * t + side * (1.45 - t);
          const light = tone + (rand() < t * .75 ? 1 : 0);
          if (!lace) {
            blade(px, py, a, w * range(.68, 1.15), length * .056, light);
            continue;
          }
          const tx = px + w * cos(a), ty = py + w * sin(a);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(tx - side * sin(a) * w * .26, ty + side * cos(a) * w * .26, tx, ty);
          stroke(palette[light], .85);
          if (rand() < .35) dot(tx, ty, range(.35, 1.15), palette[light + 1]);
        }
      }
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 1; i <= 16; i++) ctx.lineTo(...point(i / 16));
      stroke(palette[tone + 1], .85);
    }

    function coral(x, y, angle, length, depth) {
      const a = angle + range(-.18, .18);
      const tx = x + cos(a) * length, ty = y + sin(a) * length;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + cos(angle) * length * .75, y + sin(angle) * length * .75, tx, ty);
      stroke(depth > 1 ? '#552558' : '#b33768', depth * .8 + 1.2);
      stroke(palette[4 - depth], depth * .6 + .64);
      if (depth === 0) {
        dot(tx, ty, range(.67, 1.53), rand() < .8 ? '#ffacc3' : '#ffddc7');
      } else {
        for (const side of [-1, 1]) {
          coral(tx, ty, a + side * range(.18, .68), length * range(.58, .88), depth - 1);
        }
      }
    }

    function spray(x, y, angle) {
      const reed = biome === 2;
      for (let i = -2; i <= 2; i++) {
        const a = angle + i * .21 + range(-.1, .1);
        const bend = a + range(-.65, .65);
        const len = range(28, 56);
        const tx = x + len * cos(a), ty = y + len * sin(a);
        const nx = cos(bend), ny = sin(bend);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(tx - len * nx * .5, ty - len * ny * .5, tx, ty);
        stroke(palette[3], .71);
        if (reed) {
          ctx.beginPath();
          ctx.moveTo(tx - nx * 9, ty - ny * 9);
          ctx.lineTo(tx, ty);
          stroke('#622e25', 4);
          stroke('#d37629', 2.8);
          stroke('#ffdd77', 1.28);
        } else {
          glow(tx, ty, 9, palette[4] + '70');
          dot(tx, ty, 2.6, palette[3]);
          dot(tx - .4, ty - .5, 1.4, palette[5]);
        }
      }
    }

    function lily(x, y, r, tone) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, range(.82, 1));
      dot(1, 2, r, '#0218278c');
      const base = ctx.createLinearGradient(-r * .5, -r, r * .6, r);
      base.addColorStop(0, palette[tone + 1]);
      base.addColorStop(.4, palette[tone]);
      base.addColorStop(1, palette[tone - 1]);
      const start = rand() * TAU;
      const wedge = range(.28, .68);
      const lobes = 14;
      const step = (TAU - wedge) / lobes;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r * cos(start), r * sin(start));
      for (let i = 1; i <= lobes; i++) {
        const a = start + i * step;
        const size = r * range(.9, 1);
        ctx.quadraticCurveTo(r * 1.09 * cos(a - step / 2), r * 1.09 * sin(a - step / 2), size * cos(a), size * sin(a));
      }
      ctx.closePath();
      ctx.fillStyle = base;
      ctx.fill();
      stroke(palette[tone + 1] + 'bc', .66);
      if (r > 8) {
        ctx.beginPath();
        for (let i = 1; i < lobes; i++) {
          const a = start + i * step;
          const tip = r * range(.65, .98);
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(cos(a + .15) * r * .6, sin(a + .15) * r * .6, cos(a) * tip, sin(a) * tip);
        }
        stroke('#09233166', .56);
        for (let i = 0; i < 12; i++) {
          const a = start + rand() * (TAU - wedge);
          const d = r * range(.3, .9);
          dot(cos(a) * d, sin(a) * d, range(.23, .85), i % 2 ? '#e3f59047' : '#06193655');
        }
        if (r > 14 && rand() < .65) {
          const a = start + 3;
          dew(r * .45 * cos(a), r * .45 * sin(a), 1.65);
          dew(r * .55 * cos(a + .45), r * .55 * sin(a + .45), .86);
        }
      }
      ctx.restore();
    }

    function bloom(x, y, r) {
      ctx.save();
      ctx.translate(x, y);
      const [base, edge, heart] = petals[biome];
      glow(0, 2, r * 1.5, '#09061fcc');
      glow(0, 0, r * 2.45, edge + '80');
      ctx.rotate(rand() * TAU);
      const tiers = r > 10 ? 3 : 1;
      for (let level = 0; level < tiers; level++) {
        const count = (biome === 1 ? 6 : 9) - level;
        const h = r * (1 - level * .21);
        const w = h * (biome === 4 ? .17 : .34);
        const tint = ctx.createLinearGradient(0, 0, 0, -h);
        tint.addColorStop(0, base);
        tint.addColorStop(.5, level === 0 && tiers > 1 ? edge : heart);
        tint.addColorStop(1, level === 0 ? heart : edge);
        ctx.rotate(.27);
        for (let i = 0; i < count; i++) {
          ctx.rotate(TAU / count);
          const len = h * range(.8, 1.1);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(-w, -len * .4, -w, -len * .62, 0, -len);
          ctx.bezierCurveTo(w, -len * .58, w, -len * .46, 0, 0);
          ctx.fillStyle = tint;
          ctx.fill();
          stroke(heart + 'bd', .42);
          if (r > 10) {
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(w * .21, -len * .48, 0, -len * .82);
            stroke(base + '6a', .49);
          }
        }
      }
      dot(0, 0, r * .22, '#ec841d');
      for (let i = 0; i < 9; i++) {
        const a = TAU * i / 9;
        dot(r * .18 * cos(a), r * .18 * sin(a), .78, '#fff185');
      }
      glow(0, 0, r * .72, '#fff873e0');
      dot(0, 0, r * .11, '#ffffdd');
      ctx.restore();
    }

    ctx.save();
    ctx.scale(radius / 100, radius / 100);
    ctx.lineJoin = ctx.lineCap = 'round';
    // A chain of overlapping rosettes along the edge of a shoal.
    const direction = rand() * TAU;
    const anchors = [[0, 0]];
    const n = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const a = direction + TAU * (i + range(-.22, .22)) / n;
      const d = range(39, 61);
      anchors.push([cos(a) * d, sin(a) * d]);
    }
    for (const [x, y] of anchors) {
      glow(x + 3, y + 7, 62, '#031423ef');
      for (let i = 0; i < 8; i++) blade(x, y, rand() * TAU, range(20, 56), range(6, 18), 0);
    }
    for (const [x, y] of anchors) {
      for (let i = 0; i < 3; i++) {
        frond(x, y, direction + TAU * i / 3 + rand(), range(33, 64), i % 2);
      }
      for (let i = 0; i < 28; i++) {
        const a = rand() * TAU, d = range(24, 61);
        const dx = x + cos(a) * d, dy = y + sin(a) * d;
        const size = range(.5, 3.4);
        dot(dx, dy + 1, size, '#0014259c');
        dot(dx, dy, size, palette[1 + i % 3]);
        dot(dx - size * .3, dy - size * .42, size * .42, palette[2 + i % 3]);
      }
    }
    for (const [x, y] of anchors) {
      glow(x, y, 42, '#031423ba');
      if (biome === 0 || (biome === 1 && rand() < .4)) {
        for (let i = 0; i < 8; i++) {
          const a = direction + i * 2.4, d = range(24, 37);
          lily(x + d * cos(a), y + d * sin(a), range(5, 16), i % 2 + 1);
        }
        lily(x, y, range(16, 27), rand() < .72 ? 2 : 3);
      } else {
        const fine = biome > 2;
        for (let i = 0; i < 16; i++) {
          const a = direction + i * 2.4;
          const len = (1 - i / 24) * range(24, 53);
          blade(x, y, a, len, len * (fine ? .09 : .27), i < 7 ? 1 : 2 + i % 2);
        }
        if (biome === 4) {
          const a = Math.atan2(y, x) + range(-.3, .3);
          for (let j = -2; j <= 2; j++) coral(x, y, a + j * .58, range(12, 19), 3);
        } else if (biome !== 2) {
          for (let i = 0; i < 3; i++) frond(x, y, 2.1 * i + rand() * 2, range(21, 42), 2);
        }
        if (biome === 2 || (biome === 3 && rand() < .66)) spray(x, y, Math.atan2(y, x) + range(-.6, .6));
      }
    }
    if (biome === 0) {
      for (let i = 1; i < anchors.length; i++) {
        const [x, y] = anchors[i];
        if (rand() < .63) frond(x, y, rand() * TAU, range(36, 62), 2);
      }
    }
    const flowerCount = biome === 0 ? Math.floor(range(.23, 2.18)) : 2 + Math.floor(rand() * 2);
    for (let i = 0; i < flowerCount; i++) {
      const [x, y] = anchors[i];
      bloom(x + 6, y + 6, biome === 0 ? range(14, 22) : range(7, 13));
      if (biome !== 0) bloom(x - 7, y - 6, range(4, 7));
    }
    for (let i = 0; i < 13; i++) {
      const a = rand() * TAU, d = range(25, 105);
      const x = cos(a) * d, y = sin(a) * d;
      glow(x, y, range(4, 12), palette[4] + '82');
      dot(x, y, range(.42, 1.36), palette[5]);
    }
    ctx.restore();
  }
  return { draw };
})();
