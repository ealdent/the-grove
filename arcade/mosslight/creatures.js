/* An articulated field guide. All lengths below are hundredths of an animal. */
(() => {
  'use strict';
  const {sin, cos, PI} = Math;
  const sides = [-1, 1];
  const pearl = '#fff9da', ink = '#071633';
  const paint = (h, s, l, a = 1) => `hsl(${h} ${s}% ${l}% / ${a})`;
  const palettes = new WeakMap();
  const anatomies = new WeakMap();

  // The founding anatomy matures at five. Later innovations replace just the
  // corresponding parts, keeping both the rest of the animal and its gait.
  function anatomy(genes) {
    if (!genes.organs?.length && genes.stage <= 5) return genes;
    if (!anatomies.has(genes)) {
      const g = { ...genes, stage: Math.min(5, genes.stage) };
      for (const organ of genes.organs || []) {
        if (organ.slot === 'tail') g.fluke = organ;
        if (organ.slot === 'axis') g.axis = organ;
        if (organ.slot === 'limbs') g.limbs = organ;
        if (organ.slot === 'crown') g.crown = organ;
      }
      // A saved hybrid keeps its ancestral part until that part is superseded.
      if ((g.fluke && (g.legacy === 0 || g.legacy === 3)) || (g.limbs && g.legacy === 1)
          || (g.crown && (g.legacy === 2 || g.legacy === 4))) delete g.legacy;
      anatomies.set(genes, g);
    }
    return anatomies.get(genes);
  }

  function colors(g) {
    if (palettes.has(g)) return palettes.get(g);
    const h = g.hue;
    const warm = h < 68 || h > 315;
    const deep = h + (h < 135 ? -24 : 28);
    const accent = h + (warm ? 28 : -34);
    const colors = {
      dark: paint(deep, 66, 21), shade: paint(deep, 86, 39),
      main: paint(h, 95, 63), light: paint(accent, 99, 78),
      milk: paint(h, 90, 91), rim: paint(accent, 100, 91, .85),
      flash: paint(warm || h < 155 ? 48 : 38, 100, 72),
      fringe: paint(accent, 100, 72, .85), glass: paint(h, 92, 56, .66),
      root: paint(deep, 88, 34, .84), edge: paint(h, 100, 88, .44),
      glow: paint(h, 100, 64, .21 + g.stage * .04), clear: paint(h, 100, 64, 0),
      opal: paint(h + (g.pattern > .5 ? 133 : -103), 86, 66),
    };
    palettes.set(g, colors);
    return colors;
  }

  function gradient(grad, colors) {
    for (let i = 0; i < colors.length; i++) grad.addColorStop(i / (colors.length - 1), colors[i]);
    return grad;
  }
  function blend(c, x, y, x2, y2, ...colors) {
    return gradient(c.createLinearGradient(x, y, x2, y2), colors);
  }
  function finish(c, fill, stroke, width) {
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
  }
  function oval(c, x, y, rx, ry, fill, angle = 0, stroke, width) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, angle, 0, 2 * PI);
    finish(c, fill, stroke, width);
  }
  function dot(c, x, y, r, fill) {
    c.beginPath();
    c.arc(x, y, r, 0, 2 * PI);
    finish(c, fill);
  }

  // Both eyes have the same light source, independent of the direction of travel.
  function eyes(c, p, x, y, r, detail, angle) {
    for (const side of sides) {
      dot(c, x - .2 * r, side * y, r * 1.26, p.dark);
      dot(c, x, side * y, r * 1.08, p.flash);
      dot(c, x + .13 * r, side * y, r * .91, ink);
      if (detail) dot(c, x - .25 * r, side * y + .34 * r, .29 * r, p.glass);
      dot(c, x + .42 * r * cos(angle + 2.1), side * y - .42 * r * sin(angle + 2.1), r * .35, '#fff');
    }
  }

  function snout(c, g, p, wave) {
    if (g.diet !== 'hunter' && g.diet !== 'scavenger') return;
    const head = g.form === 1 ? 31 : 36;
    for (const side of sides) {
      c.save();
      c.translate(head, 4 * side);
      c.scale(1, side);
      const reach = 8 + g.sense * 8;
      c.beginPath();
      c.moveTo(-3, -2);
      if (g.diet === 'hunter') {
        c.quadraticCurveTo(4, 1, reach, -3);
        c.quadraticCurveTo(5, 5, -3, 4);
        finish(c, p.flash, p.rim, .72);
      } else {
        const tip = 10 + sin(wave) * 2.8;
        c.quadraticCurveTo(reach, 0, reach - 2, tip);
        finish(c, null, p.rim, .94);
        dot(c, reach - 2, tip, 2.1, p.opal);
        dot(c, reach - 2, tip, 1.15, pearl);
      }
      c.restore();
    }
  }

  // A scalloped membrane between spreading rays. Local +x is the leading edge.
  function fan(c, p, x, y, angle, length, width, lobes, eye, detail, pied = false) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    const edgeX = t => length * (1 - t * (.53 + .23 * t));
    const edgeY = t => width * (1.57 * t - .57 * t * t);
    const fill = pied ? blend(c, 0, 0, length, 0, p.root, p.glass, p.fringe, p.dark, p.opal, p.milk) :
      blend(c, 0, 0, length, 0, p.root, p.glass, p.fringe, p.milk);
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(length * .28, -width * .15, length * .78, -width * .19, length, 0);
    for (let i = 1; i <= lobes; i++) {
      const t = i / lobes, middle = t - .5 / lobes;
      c.quadraticCurveTo(edgeX(middle) * .84, edgeY(middle) * .87, edgeX(t), edgeY(t));
    }
    c.bezierCurveTo(length * .18, width * .55, 0, width * .52, 0, 0);
    finish(c, fill, p.edge, .74);
    if (detail || eye) {
      c.beginPath();
      for (let i = 0; i < lobes; i++) {
        const t = i / lobes;
        c.moveTo(0, 0);
        c.quadraticCurveTo(edgeX(t) * .48, edgeY(t) * .68 - width * .17, edgeX(t), edgeY(t));
      }
      finish(c, null, p.rim, .44);
      if (detail) {
        for (let i = 0; i < lobes; i++) {
          const t = (i + .5) / lobes;
          oval(c, edgeX(t) * .8, edgeY(t) * .76, length * .052, width * .023, p.milk, t * 1.22);
        }
      }
    }
    if (eye) {
      const ex = length * .59, ey = width * .22, radius = width * .145;
      dot(c, ex, ey, radius * 1.19, p.dark);
      dot(c, ex, ey, radius, p.flash);
      dot(c, ex + .05 * radius, ey, radius * .81, ink);
      dot(c, ex - .05 * radius, ey - radius * .2, radius * .56, p.opal);
      dot(c, ex + .28 * radius, ey - radius * .29, radius * .21, pearl);
    }
    c.restore();
  }

  // Send a bending wave from the base of each trailing filament to its tip.
  function streamer(c, p, x, y, length, spread, width, wave, detail, bud) {
    const mid = y + sin(wave - 1.1) * length * .14 + spread;
    const end = y + sin(wave - 3.5) * length * .17 + spread * .72;
    c.beginPath();
    c.moveTo(x, y);
    c.bezierCurveTo(x - length * .31, mid - width, x - length * .68, mid + width, x - length, end);
    if (width > 1) {
      c.bezierCurveTo(x - length * .6, mid + width * 2, x - length * .45, mid + width, x, y);
      finish(c, p.glass, p.rim, .48);
    } else finish(c, null, p.rim, width);
    if (bud) {
      oval(c, x - length, end, 2.3, 1.15, p.flash, Math.atan2(mid - end, length * .28));
      if (detail) dot(c, x - length, end, .74, pearl);
    }
  }

  // Four jointed paddling legs. Opposite corners push together.
  function paws(c, p, x, y, size, phase, detail) {
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    c.rotate(.32 * sin(phase));
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(-6, 4, -6, 8);
    c.quadraticCurveTo(-6, 11, 2, 13);
    finish(c, null, p.dark, 6.1);
    finish(c, null, p.main, 5.1);
    if (detail) finish(c, null, p.light, 1.1);
    for (let i = -1; i <= 1; i++) {
      c.beginPath();
      c.moveTo(2, 13);
      c.lineTo(4 + i * 3.8, 17 - i * i * 1.7);
      finish(c, null, p.light, 1.65);
    }
    c.restore();
  }

  function bell(c, g, p, wave, detail, angle) {
    const pulse = sin(wave);
    const r = (9 + 10 * g.mass + 2.4 * g.stage) * (1 + pulse * .085) * (g.crown || g.axis ? .76 : 1);
    const count = 1 + Math.round(g.tail * 2) + Math.floor(g.stage / 2);
    const lace = g.pattern < .5;
    if (g.fluke) fluke(c, g.fluke, p, g.axis ? -20 : 9, 0, wave, detail);
    else for (let i = -count; i <= count; i++) {
      const f = i / count;
      streamer(c, p, 11, f * r * .7, 66 + 14 * g.tail - Math.abs(f) * 21 - (i % 2 === 0 ? 13 : 0),
        f * (5 + 22 * g.fins), i % 2 === 0 ? 2 + g.pattern * 3.6 : .89, wave + 2.6 * f, detail, g.stage >= 3);
    }
    if (g.limbs) limbs(c, g, p, wave, detail, g.axis ? 34 : 18);
    else if (g.stage >= 4) {
      // A second skirt of small bells or full, scalloped lobes.
      for (const side of sides) {
        c.save();
        c.scale(1, side);
        for (let j = 0; j < g.stage - 2; j++) {
          const y = r * (.79 - .32 * j);
          const a = 2.1 + .31 * j + pulse * .16;
          const length = (18 + 14 * g.crest) * (1 - .1 * j);
          if (lace) fan(c, p, 8, y, a, length, 14, 4, false, detail, j === 0);
          else {
            c.beginPath();
            c.moveTo(8, y);
            c.quadraticCurveTo(7, y + 6, 7 + cos(a) * length, y + sin(a) * length);
            finish(c, null, p.rim, 1.2);
            const x2 = 7 + cos(a) * length, y2 = y + sin(a) * length;
            const radius = 5.8 - j;
            const bead = gradient(c.createRadialGradient(x2 + 1, y2 - 1, .1, x2, y2, radius),
              [pearl, p.opal, p.glass, p.rim]);
            dot(c, x2, y2, radius, bead);
          }
        }
        c.restore();
      }
    }
    if (g.crown) crown(c, g.crown, p, r, wave, detail);
    if (g.axis) mantle(c, g.axis, p, wave, detail);
    const fill = gradient(c.createRadialGradient(23, -r * .22, 1, 20, 0, r * 1.22),
      [p.milk, p.main, p.glass, p.root, p.fringe]);
    c.beginPath();
    const shoulder = 1 + .48 * g.armor;
    c.moveTo(8, -r);
    c.bezierCurveTo(50 - pulse * 2, -r * shoulder, 50 - pulse * 2, r * shoulder, 8, r);
    const lobes = 3 + g.stage;
    for (let i = 1; i <= lobes; i++) {
      c.quadraticCurveTo(-2 + 2 * pulse, r * (1 - (2 * i - 1) / lobes), 8, r * (1 - 2 * i / lobes));
    }
    finish(c, fill, p.rim, 1);
    if (detail || g.stage >= 3) {
      for (let i = 0; i <= lobes; i++) {
        const v = 1 - 2 * i / lobes;
        c.beginPath();
        c.moveTo(8, r * v);
        c.quadraticCurveTo(29, r * v * .8, 36, 0);
        finish(c, null, p.edge, .85);
        dot(c, 8, r * v, 1.15, pearl);
      }
    }
    for (let j = 0; j < 2 + g.stage; j++) {
      const a = j * PI * 2 / (g.stage + 2) + wave * .085;
      oval(c, 19 + r * .25 * cos(a), r * .25 * sin(a), r * .23, r * .10, p.glass, a, p.rim, .69);
    }
    dot(c, 19, 0, r * .1, p.light);
    if (g.stage >= 5) {
      for (let i = 0; i < 16; i++) {
        const a = 2 * PI * i / 16 + wave * .32;
        dot(c, 19 + cos(a) * 12, sin(a) * r * .78, 1.25 + .56 * sin(wave + i), i % 2 ? p.opal : pearl);
      }
    }
    eyes(c, p, 31, r * .39, 2.55, detail, angle);
  }

  function gills(c, g, p, y, wave, detail) {
    const branches = 1 + Math.floor((g.stage + 1) / 2);
    for (let i = 0; i < branches; i++) {
      c.save();
      c.translate(22 - i * 1.5, y * .72);
      c.rotate(1.12 + i * .45 + sin(wave + i) * .095);
      const l = 6 + 11 * g.crest + g.stage * 1.68 - i;
      if (g.stage >= 4 && g.pattern > .5) {
        oval(c, l * .62, 0, l * .59, 5.2, p.glass, 0, p.rim, .72);
        oval(c, l * .97, 0, l * .18, 2.6, p.opal);
      }
      oval(c, l * .45, 0, l * .59, 2.9, p.shade);
      if (detail) {
        for (let j = 2; j < 7; j++) {
          for (const side of sides) oval(c, l * j / 7, side * 2, 2.9, .8, p.main, side * .98);
        }
      }
      oval(c, l * .5, 0, l * .52, 1.3, p.light);
      dot(c, l, 0, 1.55, pearl);
      c.restore();
    }
  }

  function horns(c, g, p, y, wave, detail) {
    const len = 11 + 16 * g.crest;
    c.save();
    c.translate(24, y * .56);
    c.rotate(.09 * sin(wave));
    c.beginPath();
    c.moveTo(1, -3);
    c.quadraticCurveTo(-len * .15, 7, -len, 15);
    c.quadraticCurveTo(-len * .26, 14, 2, 1);
    finish(c, p.flash, p.rim, .6);
    if (g.stage >= 3) {
      for (let i = 0; i < g.stage - 2; i++) {
        const x = -len * (.17 + .19 * i);
        const base = 6 + 2.6 * i;
        c.beginPath();
        c.moveTo(x + 1, base);
        c.quadraticCurveTo(x - 2, 12 + 2 * i, x - 4, 17 + 1.4 * i);
        c.quadraticCurveTo(x - 4.5, 11 + 2 * i, x - 1.5, base);
        finish(c, p.flash, p.rim, .5);
      }
      streamer(c, p, 10, y * .1, 26 + g.sense * 25, 21 + g.sense * 6, .83, wave, detail, true);
    }
    c.restore();
  }

  // Fluted tails on newts, leaf-like flukes and spurs on sea dragons.
  function frill(c, g, p, wave, detail, side, tail, spine, widthAt) {
    const newt = g.form === 2;
    const count = 3 + Math.floor(g.crest * 3.5);
    const fringe = g.stage === 5 && g.pattern > .46;
    if (newt && g.pattern < .5) {
      // In low-pigment newts the lateral tendrils remain separate.
      for (let i = 0; i < g.stage - 2; i++) {
        const t = .44 + .14 * i;
        const length = 28 + g.tail * 12;
        streamer(c, p, 19 - tail * t, side * spine(t), length, 23 - i * 7, 2.3,
          wave - i + side * .6, detail, true);
      }
      return;
    }
    for (let i = count - 1; i >= 0; i--) {
      const t = .35 + i / count * .61;
      const x = 19 - tail * t;
      const y = side * spine(t) + widthAt(t) * .65;
      const reach = (newt ? 7 : 4) + g.crest * 8 + 4 * sin(PI * t);
      const a = 2.32 + .27 * sin(wave - t * 4) + .36 * t;
      c.save();
      c.translate(x, y);
      c.rotate(a);
      if (newt || fringe) {
        const radius = newt ? 6 : 2.8;
        oval(c, reach * .5, 0, reach * .64, radius, p.glass, 0, p.edge, .63);
        oval(c, reach * .46, 0, reach * .59, radius * .27, i % 2 ? p.light : p.fringe);
        if (g.stage >= 5) dot(c, reach, 0, 1.7, i % 2 ? pearl : p.opal);
      } else {
        c.beginPath();
        c.moveTo(-3, 4);
        c.quadraticCurveTo(reach * .6, 2, reach, -4);
        c.quadraticCurveTo(reach * .3, -3, -3, -5);
        finish(c, p.glass, p.rim, .69);
        if (detail) oval(c, reach * .36, -.91, reach * .43, .88, p.flash, -.25);
      }
      c.restore();
    }
  }

  // A single curved leaf primitive serves as a vane, shell spine and paddle.
  function blade(c, p, length, width, tint, detail) {
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(.25*length, -width, .72*length, -1.35*width, length, -width*.48);
    c.quadraticCurveTo(length*.65, width*1.08, 0, 0);
    finish(c, tint, p.rim, .54);
    if (!detail) return;
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(length*.32, -width*.11, length*.92, -width*.46);
    finish(c, null, p.light, .57);
  }

  // The axis changes both the body envelope and the articulation of its plates.
  function mantle(c, organ, p, wave, detail, tail = 40, spine = () => 0) {
    const {type, length, count, fork} = organ;
    if (type === 0) {
      const n = 3 + count;
      const reach = Math.min(tail, 21 + length * 33);
      const glaze = blend(c, 0, -19, 0, 19, p.shade, p.main, p.milk, p.main, p.dark);
      for (let i=n-1; i>=0; i--) {
        const t = (i+.5)/n;
        const r = (11 + length*10) * (1 - t*.49);
        c.save();
        c.translate(17 - t*reach, spine(t*reach/tail));
        c.rotate(.1 * sin(wave - 4*t));
        for (const side of sides) {
          c.save();
          c.scale(1, side);
          for (let j=0; j<fork; j++) {
            c.save();
            c.translate(0, r*.64);
            c.rotate(1.93 + j*.38);
            blade(c, p, 6 + length*9, 3, j ? p.glass : p.fringe, false);
            c.restore();
          }
          c.restore();
        }
        const x = reach/n;
        c.beginPath();
        c.moveTo(-x*.96, 0);
        c.quadraticCurveTo(-x, -r*1.25, x*.6, -r);
        c.quadraticCurveTo(x*1.24, 0, x*.6, r);
        c.quadraticCurveTo(-x, r*1.25, -x*.96, 0);
        finish(c, glaze, p.dark, 1);
        oval(c, 0, 0, x*.41, r*.7, p.glass, 0, p.edge, .62);
        dot(c, 0, 0, 1.5, i%2 ? pearl : p.flash);
        c.restore();
      }
      return;
    }
    c.save();
    c.translate(-7, 0);
    c.rotate(.08*sin(wave));
    const r = 12 + 14*length;
    const shell = gradient(c.createRadialGradient(4,-5,0,0,0,r),
      [p.milk,p.main,p.shade,p.dark,p.fringe]);
    if (type === 1) {
      const ribs = count*2 + 6;
      for (let i=0; fork && i<ribs/2; i++) {
        c.rotate(4*PI/ribs);
        c.save();
        c.translate(r*.84, 0);
        blade(c, p, 7 + 3*fork, 3 + fork, p.glass, detail);
        c.restore();
      }
      dot(c, 0, 0, r, shell);
      for (let i=0; i<ribs; i++) {
        c.rotate(2*PI/ribs);
        c.beginPath();
        c.moveTo(r*.28, 0);
        c.quadraticCurveTo(r*.76,-r*.41,r,0);
        finish(c, null, p.edge, 1);
        if (detail) dot(c, r*.91, 0, 1.14, p.flash);
      }
      c.beginPath();
      for (let i=0; i<=54; i++) {
        const a = i * (3.1 + .43*count)*PI/54;
        const radius = r*(1-i/56);
        c.lineTo(radius*cos(a),radius*sin(a));
      }
      finish(c, null, p.dark, 3.3);
      finish(c, null, p.light, 1.5);
      dot(c, 0, 0, 3.3, p.opal);
      dot(c, 1, -1, 1.38, pearl);
    } else {
      // Phyllotaxis around a central pulsing disc, with alternate whorls offset.
      const petals = 4 + count*2;
      for (let layer=0; layer<=Math.min(fork, 2); layer++) {
        c.rotate(PI/petals + .09*sin(wave+layer));
        const l = (r+6+fork) * (1 - .22*layer);
        const tint = blend(c, 0, 0, l, 0, p.dark, p.main, layer%2 ? p.opal : p.light);
        for (let i=0; i<petals; i++) {
          c.rotate(2*PI/petals);
          blade(c, p, l*(1 + .075*sin(wave+i*PI)), l*2.8/petals, tint, detail && !layer);
        }
      }
      dot(c, 0, 0, r*.43, p.dark);
      for (let i=0; i<petals; i++) {
        const a = 2*PI*i/petals;
        dot(c, r*.33*cos(a), r*.33*sin(a), 1.04, p.flash);
      }
      dot(c, 0, 0, r*.2, p.opal);
      dot(c, 1, -1, r*.11, pearl);
    }
    c.restore();
  }

  function limbs(c, g, p, wave, detail, tail, spine = () => 0) {
    const {type, length, count, fork} = g.limbs;
    const span = Math.min(31, tail*.85 - 5);
    // Allocate a little more clearance around a wide shell than a slender body.
    const reach = 23 + 22*length + (g.axis ? 7 : 0);
    const enamel = blend(c, 0, 0, reach, 0, p.root, p.main, p.fringe, p.opal, p.milk);
    for (const side of sides) {
      for (let i=count-1; i>=0; i--) {
        const t = count === 1 ? .45 : i/(count-1);
        const u = (6 + t*span) / tail;
        const beat = wave - t*2.3;
        const l = reach*(1-t*.26);
        c.save();
        c.translate(19 - u*tail, spine(u));
        c.scale(1, side);
        if (type === 0) {
          // A paddle is a hinged arm and a splayed hand, with a delayed return stroke.
          c.rotate(1.02 + 1.05*t + .19*sin(beat+side));
          const elbow = l*.46;
          const width = 5.7 - .51*count;
          oval(c, elbow/2, 0, elbow/2+1, width, p.main, 0, p.dark, .96);
          c.translate(elbow, 0);
          c.rotate(.36 + .54*sin(beat + side - 1));
          oval(c, l*.17, 0, l*.2, width*.68, p.light, 0, p.dark, .76);
          dot(c, 0, 0, width*.82, p.opal);
          if (detail) dot(c, 0, -.6, width*.34, pearl);
          c.translate(l*.3, 0);
          c.rotate(-.24 - .17*fork);
          for (let j=0; j<=fork; j++) {
            blade(c, p, l*.33, 4.5 - fork*.49, p.fringe, detail);
            c.rotate(.43);
          }
        } else if (type === 1) {
          // Sweep long, forked blades backward like the scutes on a lionfish.
          c.rotate(1.57 + t*.98 + .22*sin(beat));
          const width = Math.min(19, 35/count);
          c.beginPath();
          c.moveTo(-1,2);
          c.bezierCurveTo(.38*l,-width*.81,.68*l,-width*.81,l,-width*.33);
          for (let j=0; j<=fork; j++) {
            const v = width*((j+1)/(fork+1) - .33);
            c.quadraticCurveTo(l*.56,v-width*.16,l*(.92-.26*v/width),v);
          }
          c.quadraticCurveTo(.32*l,width*.19,-1,2);
          finish(c, enamel, p.rim, .69);
          if (detail) {
            for (let j=0; j<=fork; j++) {
              const v = width*((j+.5)/(fork+1) - .33);
              oval(c, l*.61, v*.61, l*.13, .81, p.light, Math.atan2(v,l));
            }
          }
        } else {
          // A flexible field of veins supports each translucent, oval wing.
          c.rotate(1.24 + 1.22*t + .13*sin(beat));
          c.scale(1 + .085*cos(beat), 1);
          const width = Math.min(17, 36/(count+1));
          c.beginPath();
          c.moveTo(0, 0);
          c.bezierCurveTo(l*.35, -width, l, -width*1.6, l, 0);
          c.bezierCurveTo(l, width, .5*l, width, 0, 0);
          finish(c, enamel, p.rim, .72);
          c.beginPath();
          for (let j=0; j<2 + fork; j++) {
            c.moveTo(0, 0);
            c.quadraticCurveTo(l*.55, width*(2*j/(1+fork) - 1.16), l, 0);
          }
          finish(c, null, p.edge, .63);
          if (detail) oval(c, l*.81, -.16*width, .103*l, .21*width, p.dark, 0, p.light, .65);
        }
        c.restore();
      }
    }
  }

  // Forked tips narrow with every split. The final buds trail their parent.
  function branch(c, p, x, y, angle, l, depth, wave, detail) {
    const x2 = x + cos(angle)*l, y2 = y + sin(angle)*l;
    c.moveTo(x,y);
    c.quadraticCurveTo((x+x2)*.5, (y+y2)*.5 + .1*l*sin(wave), x2,y2);
    if (depth) {
      for (const side of sides) {
        branch(c,p,x2,y2,angle + .55*side + .13*sin(wave),l*.58,depth-1,wave-side,detail);
      }
    } else if (detail) {
      c.moveTo(x2+1, y2);
      c.arc(x2,y2,1,0,2*PI);
    }
  }

  function fluke(c, organ, p, x, y, wave, detail) {
    const {type, length, count, fork} = organ;
    const reach = (71+x)*(.43+.57*length);
    c.save();
    c.translate(x,y);
    // The stalk begins much farther forward when it grows directly from a bell.
    if (x > 0) c.scale(1, .8);
    c.rotate(PI - .17*sin(wave-2));
    if (type === 0) {
      const depth = detail ? fork : Math.min(fork,2);
      const l = reach * .42 / (1 - .58**(depth+1));
      c.beginPath();
      for (let i=0; i<=count; i++) {
        const angle = (i - count*.5)*(1.68/(count+1)) + .08*sin(wave+i);
        branch(c,p,0,0,angle,l,depth,wave+i,detail);
      }
      const width = 4.1-count*.43;
      finish(c, null, p.dark, width+1.1);
      finish(c, null, blend(c, 0,0,reach,0,p.main,p.fringe,p.milk), width);
      if (detail) finish(c, null, p.rim, width*.26);
    } else if (type === 1) {
      const sweep = .68 + .15*count;
      const tint = blend(c, 0,0,reach,0,p.dark,p.glass,p.light,p.opal,p.milk);
      c.rotate(-sweep*.5);
      for (let i=0; i<=count; i++) {
        c.save();
        c.rotate(i * sweep/count);
        const l = reach * (.87 + .12*cos(wave+i));
        const width = l*.43/Math.sqrt(count);
        blade(c, p, l, width, tint, detail);
        if (detail) {
          for (let j=0; j<4; j++) {
            const t = .51 + j*.12;
            oval(c, l*t, -t*width*.79, l*.033, .79, p.milk, -.13);
          }
        }
        if (fork) {
          c.beginPath();
          branch(c,p,l*.45,0,0,.28*l,fork,wave,detail);
          finish(c, null, p.rim, 1);
        }
        c.restore();
      }
    } else {
      const r = reach * .33;
      for (const side of sides) {
        c.save();
        c.scale(1, side);
        const cy = r*(1.04+.15*sin(wave));
        const curl = PI*(1.89+count*.56) + .6*sin(wave);
        c.beginPath();
        c.moveTo(0,0);
        c.quadraticCurveTo(r*.88,cy+r,r*1.86,cy+r);
        for (let i=0; i<=46; i++) {
          const a = curl*i/46;
          const v = r*(1-i/49);
          c.lineTo(r*1.86+v*sin(a),cy+v*cos(a));
        }
        finish(c, null, p.dark, 6.5-count*.52);
        finish(c, null, blend(c,0,0,reach,0,p.main,p.light,p.opal), 5.3-count*.52);
        if (detail) finish(c, null, p.rim, .86);
        for (let i=0; i<fork; i++) {
          const a = (i+1)*PI/(fork+1);
          const v = r*(1-a/curl);
          dot(c,r*1.86+v*sin(a),cy+v*cos(a),2.28,p.flash);
        }
        c.restore();
      }
    }
    c.restore();
  }

  function crown(c, organ, p, skull, wave, detail) {
    const {type, length, count, fork} = organ;
    for (const side of sides) {
      c.save();
      c.scale(1, side);
      c.translate(24, skull*.43);
      const radius = 16 + 22*length;
      if (type === 0) {
        c.rotate(1.08+.06*sin(wave));
        c.beginPath();
        c.moveTo(0,0);
        c.quadraticCurveTo(radius*.67,-1,radius,5);
        for (let i=0; i<count; i++) {
          const t = .29 + i*.58/count;
          const a = (i%2 ? -.83 : 1.23) + .09*sin(wave+i);
          branch(c,p,t*radius,5*t*t,a,6*length+3,detail ? fork : Math.min(2,fork),wave,false);
        }
        const width = 3.35 - fork*.28 - count*.13;
        finish(c, null, p.dark, width+.96);
        finish(c, null, p.flash, width);
        if (detail) finish(c, null, pearl, width*.31);
      } else {
        const tint = blend(c,0,0,radius,0,p.root,p.glass,p.opal,p.light);
        for (let i=0; i<count; i++) {
          c.save();
          const t = count === 1 ? .37 : i/(count-1);
          const l = radius*(.85 + .14*sin(wave+i));
          c.rotate(.96 + t*1.15 + .09*sin(wave+i));
          c.beginPath();
          c.moveTo(0,0);
          c.quadraticCurveTo(l*.45, -3, l, 0);
          finish(c, null, p.rim, type === 1 ? 2.8 : 1.4);
          if (type === 1) {
            oval(c,l*.79,0,l*.36,7.1-count*.55,tint,0,p.rim,.7);
            for (let j=0; j<fork; j++) dot(c, l*(.68+.145*j), 0, 1.3, pearl);
          } else {
            const r = 6.2 - count*.54 + fork*.57;
            const orb = gradient(c.createRadialGradient(l+1,-1,0,l,0,r),[pearl,p.flash,p.opal,p.glass]);
            dot(c, l, 0, r*1.56, p.glow);
            dot(c, l, 0, r, orb);
            dot(c, l+1, -1, r*.29, pearl);
          }
          c.restore();
        }
      }
      c.restore();
    }
  }

  function vertebrate(c, g, p, wave, detail, angle) {
    const koi = g.form === 0, ray = g.form === 1, newt = g.form === 2, dragon = g.form === 4;
    const stage = g.stage, mass = 5 + g.mass * 6;
    const w = mass * (newt ? 1.12 : dragon ? .77 : ray ? .87 : 1.22);
    const skull = newt ? 9 + .66 * w : dragon ? w + 2 : ray ? w + 1 : .89 * w;
    const tail = g.fluke ? 33 + g.tail * 7 : ray ? 25 : dragon ? 55 + 18 * g.tail : newt ? 52 + 15 * g.tail : 41;
    const bend = (dragon || newt ? 14 : 7) + g.tail * 5;
    const spine = t => (dragon ? t * .95 : t * t) * bend * sin(wave - (ray ? 2.1 : dragon ? 6 : 4.6) * t) * (ray ? .34 : 1);
    const widthAt = t => dragon ? w * (1 - t * .72) :
      w * (1 - t * (newt ? .96 : .82) + .21 * sin(2 * PI * t));
    const root = 19 - tail, tip = spine(1);
    const swing = Math.atan2(tip - spine(.84), tail * .16);
    const wing = (.64 + g.fins * .48) * (.54 + Math.min(stage, 4) * .12);

    // Each mirrored pair attaches to a point on the moving spine, not a rigid silhouette.
    if (g.fluke) fluke(c, g.fluke, p, root, tip, wave, detail);
    if (g.limbs) limbs(c, g, p, wave, detail, tail, spine);
    if (g.crown) crown(c, g.crown, p, skull, wave, detail);
    for (const side of sides) {
      c.save();
      c.scale(1, side);
      if (ray) {
        // The eyespot is part of the ancestral wing root. Even a lineage
        // that has grown arms in place of wings still carries it.
        if (g.limbs) fan(c,p,20,2,1.47 + .15*sin(wave),22,16,3,true,detail);
        if (!g.fluke) streamer(c, p, root + 5, side * tip * .62, 51 + g.tail * 16, 6,
          stage > 1 ? 2.8 : .92, wave + side * .76, detail, stage > 2);
        if (!g.fluke && stage >= 3) {
          streamer(c, p, 1, 5, 43 + 17 * g.tail, 21 + 9 * g.fins, 1, wave - side * .86, detail, true);
        }
        if (!g.limbs && !g.fluke && stage === 5) {
          fan(c, p, -4, 1, 2.38 + .13 * sin(wave - 1.5), 48 * wing, 27 * wing, 4, true, detail, true);
        }
        if (!g.limbs && stage >= 2) {
          fan(c, p, 6, 2, 2.05 + .16 * sin(wave - 1), 38 * wing, 28 * wing, stage + 1, false, detail);
        }
        if (!g.limbs) fan(c, p, 21, 2, 1.38 + .3 * g.armor + .13 * sin(wave), (45 + sin(wave - 1) * 4) * wing,
          (31 + 13 * g.pattern) * wing, stage + 2, stage >= 3, detail, stage >= 4 && g.pattern > .52);
        if (!g.limbs && stage >= 4) {
          streamer(c, p, 3, 13 * wing, 28 + g.sense * 21, 38 * wing, .82, wave + .96, detail, true);
        }
      } else {
        if (!g.fluke && !g.limbs && (newt || dragon) && stage >= 4) frill(c, g, p, wave, detail, side, tail, spine, widthAt);
        if (!newt && !g.fluke) {
          c.save();
          c.translate(root, side * tip);
          c.rotate(-side * swing);
          c.scale(1, -1);
          if (stage === 5 && koi) {
            fan(c, p, 5, 0, PI + .76, 33 + g.tail * 12, 19 * wing, 4, false, detail, true);
          }
          fan(c, p, 4, 0, PI + .22 + g.pattern * .29 + sin(wave - 2) * .12,
            (koi ? 28 + g.tail * 12 : 19), (koi ? 15 : 11) * wing, stage + 1, false, detail, dragon && stage >= 4);
          c.restore();
        }
        if (!g.limbs && newt && stage >= 2) {
          const hip = g.fluke ? 22 : 31;
          paws(c, p, 19 - hip, w * (g.fluke ? .13 : .38) + side * spine(hip / tail),
            .88 + g.fins * .3, wave + side * PI / 2, detail);
          paws(c, p, 8, w * .55, .98 + g.fins * .42, wave - side * PI / 2, detail);
        } else if (!g.limbs && !newt) {
          if (stage >= 2) {
            fan(c, p, -6, w * .23 + side * spine(25 / tail), 2.26 + .17 * sin(wave - 1),
              wing * 21, wing * 12, 3, false, detail);
          }
          fan(c, p, 14, w * .58, 1.93 + sin(wave) * .29, wing * (dragon ? 31 : 22),
            wing * (dragon ? 20 : 16), 2 + stage, dragon && stage >= 4, detail, dragon && stage === 5);
        }
        if (newt && !g.crown) gills(c, g, p, skull, wave, detail);
        if (!g.fluke && stage >= 3 && !newt) {
          streamer(c, p, 12, w * .88, 47 + 21 * g.tail, 19 * wing, 1.4, wave, detail, stage >= 4);
        }
      }
      if (!g.crown && (dragon || (koi && stage >= 4 && g.crest >= .37))) horns(c, g, p, skull, wave, detail);
      c.restore();
    }

    // A tapered ribbon following the spine. Rounded nose and flared cheeks above.
    const sections = detail ? 18 : 9;
    const nose = newt ? 39 : ray ? 34 : 40;
    c.beginPath();
    c.moveTo(19, -w);
    c.bezierCurveTo(26, -skull * 1.24, nose, -skull * 1.19, nose, 0);
    c.bezierCurveTo(nose, skull * 1.19, 26, skull * 1.24, 19, w);
    for (const side of [1, -1]) {
      for (let i = 0; i <= sections; i++) {
        const t = (side === 1 ? i : sections - i) / sections;
        c.lineTo(19 - tail * t, spine(t) + side * widthAt(t));
      }
    }
    c.closePath();
    const body = gradient(c.createRadialGradient(22, -skull * .18, .1, 11, 0, tail * 1.08),
      [p.milk, p.light, p.main, p.shade, p.main]);
    finish(c, body, p.dark, 1.35);
    c.save();
    c.clip();
    finish(c, blend(c, 0, -skull, 0, skull, p.root, '#ffffff00', '#ffffff12', '#19193619', p.root));
    const n = 3 + Math.floor(g.pattern * 5) + (dragon ? 3 : 0);
    const scales = stage > 1 && (dragon || g.armor > .64);
    for (let j = n - 1; j >= 0; j--) {
      const t = .06 + .86 * j / n;
      const x = 19 - tail * t, y = spine(t), width = widthAt(t);
      if (scales) {
        c.beginPath();
        c.moveTo(x + 3, y - width);
        c.quadraticCurveTo(x - 8, y - width * .5, x - 6, y);
        c.quadraticCurveTo(x - 8, y + width * .5, x + 3, y + width);
        finish(c, j % 2 ? p.glass : p.edge, p.dark, .78);
      } else if (koi || g.pattern > .38) {
        const mottling = sin(j * 8 + g.pattern * 12);
        oval(c, x, y + width * mottling * .55, (1.6 + g.pattern * 2) * (1 - .53 * t),
          width * (.56 + .28 * mottling), j % 3 === 1 ? p.shade : p.milk, .43 * mottling);
      }
      if (detail || stage >= 3) {
        for (const side of sides) {
          dot(c, x + 1, y + width * .63 * side, .48 + .78 * (1 - t), p.dark);
          dot(c, x + .8, y + width * .6 * side, .35 + .72 * (1 - t), p.flash);
        }
      }
    }
    if (stage >= 2) {
      c.beginPath();
      for (let i = 0; i <= sections; i++) {
        const t = i / sections;
        c.lineTo(18 - tail * t, spine(t) - widthAt(t) * .12);
      }
      finish(c, null, p.rim, .63 + g.crest * 1.42);
    }
    c.restore();
    if (g.axis) mantle(c, g.axis, p, wave, detail, tail, spine);
    finishBody(c, g, p, skull, w, detail, angle);
  }

  function finishBody(c, g, p, skull, w, detail, angle) {
    if (g.stage >= 3) {
      for (const side of sides) {
        c.save();
        c.scale(1, side);
        c.beginPath();
        c.moveTo(12, w * .83);
        c.quadraticCurveTo(19, w * .18, 24, 0);
        c.quadraticCurveTo(15, w * .24, 7, w * .19);
        finish(c, p.shade, p.rim, .65);
        if (g.stage >= 4) {
          oval(c, 18, 5.7, 4.5, 1.24, p.dark, -.48);
          oval(c, 18, 5.7, 3.6, .8, p.flash, -.48);
        }
        c.restore();
      }
      oval(c, 22, 0, 3.7, 2.34, p.dark, 0, p.flash, .88);
      dot(c, 22, 0, 1.44, pearl);
    }
    const x = g.form === 1 ? 27 : 31;
    eyes(c, p, x, skull * .72, g.form === 2 ? 3.68 : 2.67, detail, angle);
    if (detail) {
      oval(c, x, -skull * .27, 2.9, 1.04, '#ffffffab', .28);
      for (const side of sides) {
        for (let i = 0; i < 3; i++) {
          dot(c, x - 4 - i * 1.65, side * (skull * .43 + .62 * i), .64, p.shade);
        }
      }
    }
  }

  // At landscape scale keep the family's distinctive outline, using few paths.
  function distant(c, g, p, wave, expanded) {
    const r = 7 + g.mass * 6, tip = 11 * sin(wave - 4.6);
    const body = expanded ? blend(c, -30, 0, 35, 0, p.shade, p.main, p.milk) : p.main;
    if (g.diet === 'hunter') oval(c, 37, 0, 10, 4.5, p.flash);
    if (g.fluke) {
      const reach = 28 + 25*g.fluke.length;
      for (const side of sides) {
        c.beginPath();
        c.moveTo(9,0);
        c.quadraticCurveTo(-26,tip,-reach,tip + side*13);
        finish(c,null,p.main,4);
        if (g.fluke.type === 2) {
          oval(c,-reach,tip+side*13,10,10,null,0,p.fringe,5);
        } else {
          oval(c,-reach+4,tip+side*12,12,g.fluke.type === 1 ? 12 : 6,p.fringe,-side*.6);
        }
      }
    }
    if (g.limbs) {
      const {type,count,length} = g.limbs;
      const pairs = Math.min(3,count);
      for (let i=0;i<pairs;i++) {
        const t = pairs === 1 ? .4 : i/(pairs-1);
        const span = (11+length*15)*(1-t*.25);
        for (const side of sides) {
          oval(c,13-t*31,side*span*.8,type===0 ? 4.8 : 8,span,
            i%2 ? p.main : p.fringe,(t*.97 - .24 + .2*sin(wave-i))*side);
        }
      }
    }
    if (g.crown) {
      const span = 13+g.crown.length*14;
      oval(c, 25, 0, 4, span, p.flash);
      for (const side of sides) dot(c, 25, span*side, g.crown.type === 0 ? 3 : 6, p.opal);
    }
    if (g.form === 3) {
      c.beginPath();
      const count = expanded ? 3 : 1;
      for (let i = -count; !g.fluke && i <= count; i++) {
        const f = i / count;
        c.moveTo(14, f * r);
        c.quadraticCurveTo(-18, f * 26 + tip, -51 + Math.abs(f) * 9, 16 * f - tip);
      }
      finish(c, null, p.fringe, expanded ? 2 : 4);
      dot(c, 18, 0, 12 + g.mass * 9 + 1.5 * g.stage, body);
      dot(c, 15, 0, 8, p.light);
    } else {
      if (!g.limbs && g.form === 1) {
        for (const side of sides) {
          const spread = 12 + g.fins * 9 + 3 * g.stage;
          if (expanded) {
            c.save();
            c.scale(1, side);
            oval(c, -10, 13, 12, spread * .67, p.glass, .89);
            if (!g.fluke) streamer(c, p, 4, 0, 65, 18, 3, wave, false, true);
            fan(c, p, 20, 1, 1.55 + sin(wave) * .13, spread * 1.4, spread * 1.16, 4, false, false);
            c.restore();
          } else oval(c, 5, 14 * side, 15, spread, p.fringe, .43 * side);
          if (g.stage >= 3) {
            dot(c, 10, 25 * side, 7, p.dark);
            dot(c, 10, 25 * side, 4.5, p.opal);
          }
        }
      } else if (g.form === 2) {
        if (!g.crown) oval(c, 16, 0, 6, r + 7 + g.crest * 10, p.main);
        if (g.stage > 1 && !g.limbs) oval(c, -8, 0, 4, 18, p.light);
      } else if (g.form !== 1) {
        if (expanded && !g.fluke) {
          c.beginPath();
          c.moveTo(-21, 0);
          c.lineTo(-57, tip - 16);
          c.quadraticCurveTo(-47, tip, -57, tip + 16);
          finish(c, p.fringe);
        } else if (!g.fluke) oval(c, -42, tip, 9, 13, p.fringe, tip * -.05);
        if (!g.limbs) oval(c, 4, 0, 11, 12 + 10 * g.fins, p.fringe);
        if (expanded && g.stage >= 4 && !g.fluke) oval(c, -28, tip * .28, 9, 18, p.glass);
      }
      const end = g.fluke ? -26 : -55;
      c.beginPath();
      c.moveTo(20, r);
      c.quadraticCurveTo(-34, -tip, end, tip + 1.8);
      c.lineTo(end, tip - 1.8);
      c.quadraticCurveTo(-26, -tip, 20, -r);
      finish(c, body);
      oval(c, 16, 0, 21, r, expanded ? body : p.light);
      if (expanded) {
        dot(c, 8, 0, 5, p.shade);
        dot(c, 19, 0, 2.4, p.flash);
      }
    }
    if (g.axis) {
      const radius = 12 + g.axis.length * 15;
      if (g.axis.type === 0) {
        for (let i=0; i<3; i++) oval(c,-20+13*i,0,10,radius*(.45+.16*i), i%2 ? p.main : p.light);
      } else {
        dot(c,-7,0,radius,g.axis.type === 1 ? p.shade : p.fringe);
        dot(c,-7,0,radius*.65,p.main);
        dot(c,-7,0,radius*.36,g.axis.type === 1 ? p.milk : p.opal);
      }
    }
    for (const side of sides) dot(c, 26, side * r * .67, 3.6, ink);
  }

  // These structures survive a late change of body plan. Use the new animal's
  // genes and gait, but retain the anatomy of the preceding form.
  function ancestralTraits(c, g, p, wave, detail) {
    for (const side of sides) {
      c.save();
      c.scale(1, side);
      switch (g.legacy) {
        case 0:
          fan(c,p,-10,0,2.52+.16*sin(wave),45+g.tail*19,23,6,false,detail,true);
          break;
        case 1:
          fan(c,p,16,3,1.44+.2*sin(wave),43+g.fins*13,38,6,true,detail,true);
          break;
        case 2:
          c.translate(2,1);
          c.scale(1.04,1.33);
          gills(c,g,p,12,wave,detail);
          break;
        case 3:
          for (let i=0; i<3; i++) {
            streamer(c,p,12,6,66+g.tail*14-i*7,13+i*13,2.3-i*.48,wave+side*i,detail,true);
          }
          break;
        case 4:
          c.translate(9,-1);
          c.scale(1,1.5);
          horns(c,g,p,16,wave,detail);
          break;
      }
      c.restore();
    }
  }

  function draw(c, creature, seconds, zoom = 1) {
    const {x, y, size, genes, id, angle} = creature;
    const g = anatomy(genes);
    const wave = seconds * (2.5 + g.speed * 2.1) + id * 1.23;
    const p = colors(g);
    const pixels = zoom * size;
    c.save();
    c.translate(x, y);
    c.scale(size / 100, size / 100);
    c.rotate(angle);
    // The widest view may display hundreds of elaborate adult creatures at once.
    if (pixels < 32 || (pixels < 53 && zoom < .3)) {
      distant(c, g, p, wave, pixels >= 26);
    } else {
      c.lineJoin = c.lineCap = 'round';
      c.save();
      c.translate(11 + 6 * sin(angle), 6 * cos(angle));
      c.scale(1, .52);
      const shadow = gradient(c.createRadialGradient(0, 0, 0, 0, 0, 45), ['#011126d9', '#01112600']);
      dot(c, 0, 0, 45, shadow);
      c.restore();
      const glow = gradient(c.createRadialGradient(2, 0, 1, 2, 0, 55), [p.glow, p.clear]);
      dot(c, 2, 0, 55, glow);
      const detail = pixels > 90;
      if (g.stage >= 4 && g.legacy != null) ancestralTraits(c,g,p,wave,detail);
      snout(c, g, p, wave);
      if (g.form === 3) bell(c, g, p, wave, detail, angle);
      else vertebrate(c, g, p, wave, detail, angle);
      if (detail && g.stage >= 4) {
        for (let i = 0; i < g.stage * 2; i++) {
          const phase = i * 11.62 + wave * .5;
          const x = -8 - i * 6.2 + sin(phase) * 5;
          const y = (i % 2 ? -1 : 1) * (12 + 14 * cos(phase * .73));
          const radius = .6 + sin(phase) * .54;
          dot(c, x, y, radius * 2.2, p.glow);
          dot(c, x, y, radius, pearl);
        }
      }
    }
    c.restore();
  }

  globalThis.MossCreatures = {draw};
})();
