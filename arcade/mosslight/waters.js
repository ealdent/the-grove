// All coordinates, from the overview to a single swimmer, refer to this same wetland.
globalThis.MossWaters = (() => {
  const width = 6400, height = 4200, tau = 2 * Math.PI;
  const regions = ['Lumen Lagoon', 'Fernwater', 'Honeyfen', 'Blue Abyss', 'Orchid Reef'];
  const centers = [[3200, 2100], [1260, 940], [5020, 1020], [1230, 3180], [5070, 3110]];
  const palettes = [
    [[4, 19, 37], [5, 61, 78], [21, 142, 139], [115, 204, 151]],
    [[3, 27, 36], [6, 69, 65], [36, 138, 106], [167, 207, 115]],
    [[19, 29, 40], [52, 70, 66], [139, 121, 69], [242, 197, 110]],
    [[5, 12, 41], [9, 40, 84], [23, 98, 148], [89, 202, 227]],
    [[17, 11, 41], [46, 39, 88], [109, 78, 146], [221, 132, 185]]
  ];
  const clamp = a => Math.min(1, Math.max(0, a));
  const smooth = a => a * a * (3 - 2 * a);
  const mix = (a,b,t) => a + (b - a) * t;
  function randomStream(seed) {
    let h = 5381;
    for (const c of seed) h = Math.imul(h, 33) ^ c.charCodeAt(0);
    return () => ((h = Math.imul(h, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  }
  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  function create(seed) {
    const rng = randomStream('water:' + seed);
    const lattice = Float32Array.from({length: 65536}, () => rng() * 2 - 1);
    function noise(x, y) {
      const i = Math.floor(x), j = Math.floor(y);
      const p = i + j * 229, u = smooth(x - i), v = smooth(y - j);
      return mix(mix(lattice[p & 65535], lattice[(p+1) & 65535], u),
        mix(lattice[(p+229) & 65535], lattice[(p+230) & 65535], u), v);
    }

    // Distortion makes the boundaries follow inlets and fingers of deep water.
    const sites = centers.map(([x,y], i) => i ? [x + rng()*440 - 220, y + rng()*390 - 195] : [x,y]);
    let nextBiome, blend;
    function habitat(x,y) {
      const u = x + 300*noise(x/760, y/710) + 125*noise(y/220, x/280);
      const v = y + 260*noise(y/720, x/550) + 110*noise(x/215, y/190);
      let a = Infinity, b = Infinity, best = 0;
      for (let i = 0; i < 5; i++) {
        const dx = u - sites[i][0], dy = v - sites[i][1];
        const d = dx*dx + 1.38*dy*dy;
        if (d < a) { nextBiome = best; b = a; best = i; a = d; }
        else if (d < b) { nextBiome = i; b = d; }
      }
      blend = .5 * smooth(clamp(1 - (b - a)/2350000));
      return best;
    }

    function depth(x,y) {
      const u = x + 130*noise(y/385,x/350) + 23*noise(y/87,x/112);
      const v = y + 126*noise(x/318,y/381) + 24*noise(x/75,y/93);
      return .44 + .27*noise(u/460,v/440) + .18*noise(v/230,u/200)
        + .096*noise(u/104,v/89) + .047*noise(v/44,u/47);
    }
    function paintWater() {
      const scale = 4;
      const bed = canvas(width / scale, height / scale);
      const ctx = bed.getContext('2d');
      const image = ctx.createImageData(bed.width, bed.height);
      const data = image.data;
      for (let y = 0, i = 0; y < height; y += scale) {
        for (let x = 0; x < width; x += scale) {
          const palette = palettes[habitat(x,y)], other = palettes[nextBiome];
          const light = noise((x+.45*y)/87,y/552) + .35*noise((x+.45*y)/26,y/330);
          const d = depth(x,y) + light*.045 + .024*noise(x/16, y/12);
          const level = 2.999*clamp(d), k = level | 0, t = level - k;
          for (let j = 0; j < 3; j++) {
            data[i++] = mix(mix(palette[k][j], palette[k+1][j], t),
              mix(other[k][j], other[k+1][j], t), blend);
          }
          data[i++] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
      return bed;
    }
    // Generate a seamless tile of refracted sunlight from distorted wave fronts.
    function lightTexture() {
      const n = 640, tile = canvas(n,n), ctx = tile.getContext('2d');
      const image = ctx.createImageData(n,n);
      const s = Array.from({length:n}, (_,i) => Math.sin(i*tau/n));
      const wave = i => s[(i + 20*n) % n];
      for (let y = 0, i = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const u = x + Math.round(15*wave(5*y+x) + 3*wave(13*x+7*y) + 26*wave(2*x-y));
          const v = y + Math.round(11*wave(5*x-2*y) + 3*wave(13*y-6*x) + 23*wave(x+3*y));
          const a = wave(7*u+8*v) + wave(7*u-9*v) + .45*wave(12*u+3*v);
          const b = wave(8*u+6*v) - wave(5*u-11*v) + .56*wave(3*u+12*v);
          const caustic = Math.pow(1/(1+Math.abs(a*b)*4), 2);
          const patch = clamp(.3 + .4*wave(x+y) + .36*wave(2*x-y) + .34*wave(x-3*y));
          image.data[i++] = 129;
          image.data[i++] = 246;
          image.data[i++] = 232;
          image.data[i++] = 90*patch*caustic;
        }
      }
      ctx.putImageData(image, 0, 0);
      return tile;
    }
    function vegetation() {
      const beds = [];
      function place(x,y,r) {
        const biome = habitat(x,y);
        beds.push({x,y,r,biome,angle:rng()*tau,variant:Math.floor(rng()*9)});
      }
      for (let y=0; y<height + 100; y+=135) for (let x=0; x<width + 100; x+=135) {
        const u = x + rng()*140, v = y + rng()*140;
        if (Math.abs(u-3200) < 635 && Math.abs(v-2100) < 415) continue;
        const lushness = depth(u,v);
        if (rng() < (lushness - .27)*1.64) {
          place(u,v,36 + rng()**1.6*135);
          if (rng() < .6) place(u+102,v+46,22 + rng()*68);
        }
      }
      // Keep an opening in the lilies above the founding shoal.
      for (const [x,y,r] of [
        [-479,-316,183],[-542,-180,104],[-326,-329,81],[-233,-375,52],[-380,-222,42],
        [270,-393,129],[458,-295,91],[557,-218,153],[517,-54,62],[410,-207,37],
        [-584,147,131],[-479,230,95],[-490,377,178],[-280,347,105],[-182,325,45],
        [536,307,190],[403,362,145],[390,209,55],[612,104,74],[129,399,65]
      ]) place(3200+x,2100+y,r);
      return beds.sort((a,b) => a.y - b.y);
    }

    function scenery() {
      const water = paintWater(), light = lightTexture(), plants = vegetation();
      const clumps = new Map();
      const motes = Array.from({length:10300}, () => ({
        x:rng()*width, y:rng()*height, r:.45 + rng()**4*2.1, phase:rng()*tau
      }));
      function clump(b) {
        const key = b.biome * 10 + b.variant;
        if (!clumps.has(key)) {
          const texture = canvas(480,480), c = texture.getContext('2d');
          c.translate(240,240);
          MossFlora.draw(c,b.biome,1009 + key*367,182);
          clumps.set(key, texture);
        }
        return clumps.get(key);
      }
      // Bake a low resolution view for the map and avoid drawing hundreds of
      // overlapping crowns every frame while surveying the whole wetland.
      const atlas = canvas(water.width,water.height), ac = atlas.getContext('2d');
      ac.drawImage(water,0,0);
      ac.scale(.25,.25);
      function drawBed(c,b) {
        const side = b.r*480/182;
        c.save();
        c.translate(b.x,b.y);
        c.rotate(b.angle);
        c.drawImage(clump(b),-side/2,-side/2,side,side);
        c.restore();
      }
      const close = b => Math.abs(b.x-3200)<1000 && Math.abs(b.y-2100)<750;
      const order = [...plants.filter(close), ...plants.filter(b=>!close(b))];
      let baked = 0;
      function bake(budget) {
        const until = performance.now() + budget;
        while (baked < order.length && performance.now() < until) drawBed(ac, order[baked++]);
      }
      function draw(c,view,time,season) {
        const {left,top,right,bottom,z} = view;
        const visible = (x,y,r) => x>=left-r && x<=right+r && y>=top-r && y<=bottom+r;
        bake(z < .37 ? 10 : 2);
        const distant = z < .37 && baked === order.length;
        c.drawImage(distant ? atlas : water,0,0,width,height);
        if (!distant) {
          c.save();
          c.globalCompositeOperation = 'lighter';
          const side = 850, dx = 19*Math.cos(.14*time), dy = 16*Math.sin(.23*time);
          c.globalAlpha = .32;
          for (let x = Math.floor((left-dx)/side)*side + dx; x<right; x+=side) {
            for (let y = Math.floor((top-dy)/side)*side + dy; y<bottom; y+=side) {
              c.drawImage(light,x,y,side+.3,side+.3);
            }
          }
          c.restore();
          for (const b of plants) if (visible(b.x,b.y,b.r*1.34)) drawBed(c,b);
        }
        const tint = ['#70f0c007','#ffe48810','#d2653226','#688be73b'][season];
        c.fillStyle = tint;
        c.fillRect(left,top,right-left,bottom-top);
        if (z<.37) return;
        for (const p of motes) {
          if (!visible(p.x,p.y,14)) continue;
          const a = p.phase + time*.32;
          const x = p.x + Math.sin(a)*9, y = p.y + Math.cos(a+time*.16)*11;
          c.globalAlpha = (.5+.42*Math.sin(a*2.5)) * (.4+.2*p.r);
          c.fillStyle = p.phase<2.3 ? '#ffe8a4' : '#b6fef5';
          c.beginPath();
          c.arc(x,y,p.r,0,tau);
          c.fill();
          if (p.r > 2.1) {
            c.globalAlpha *= .14;
            c.beginPath();
            c.arc(x,y,p.r*3,0,tau);
            c.fill();
          }
        }
        c.globalAlpha = 1;
      }
      return {draw,atlas};
    }
    return {habitat,scenery,sites};
  }
  return {create,width,height,regions};
})();
