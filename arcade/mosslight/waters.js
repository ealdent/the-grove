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
    for (let i=4; i>1; i--) {
      const j = 1 + Math.floor(rng()*i);
      [sites[i],sites[j]] = [sites[j],sites[i]];
    }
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

    // Form rocky spines first, then warp their edges at several scales. Carve
    // the same cave mouths into the collision field that we draw on the coast.
    function geography() {
      const stride = 8, cols = width/stride+1, rows = height/stride+1, count = cols*rows;
      const relief = new Float32Array(count).fill(-1000);
      const shelters = [];
      const sample = randomStream('islands:' + seed);
      const between = (a,b) => mix(a,b,sample());
      const cell = (x,y) => Math.round(y/stride)*cols + Math.round(x/stride);
      const central = (x,y) => Math.abs(x-3200)<975 && Math.abs(y-2100)<670;
      const cave = (x,y,angle) => shelters.push({x,y,angle,r:78,kind:'cave'});
      cave(2810,1880,-.55);
      for (let y=420; y<height; y+=900) for (let x=470; x<width; x+=1080) {
        const u = x+between(-280,280), v = y+between(-245,245);
        if (central(u,v) || sample()<.15) continue;
        const angle = between(-1.25,1.25), rx = between(210,430), ry = between(105,264);
        ridge(u,v,rx,ry,angle);
        for (let n=0; n<3; n++) {
          const a = angle+between(-1.2,1.2)+(n%2)*Math.PI;
          const d = between(.4,1.18)*rx;
          ridge(u+Math.cos(a)*d,v+Math.sin(a)*d,rx*between(.35,.9),ry*between(.3,.7),a);
        }
        const a = angle + (sample()<.5 ? 0 : Math.PI);
        const cx = u - Math.sin(a)*ry, cy = v + Math.cos(a)*ry;
        if (cx>280 && cy>300 && cx<width-280 && cy<height-300 && !central(cx,cy)
          && sample()<.59 && shelters.every(s => (cx-s.x)**2+(cy-s.y)**2 > 700**2)) cave(cx,cy,a);
      }
      ridge(2555,1630,410,265,.51);
      ridge(3830,2520,between(340,545),between(216,293),-.3);
      function ridge(x,y,rx,ry,a) {
        const c = Math.cos(a), s = Math.sin(a), r = Math.max(rx,ry)+115;
        for (let j=Math.max(0,Math.floor((y-r)/stride)); j<rows && j*stride<y+r; j++) {
          for (let i=Math.max(0,Math.floor((x-r)/stride)); i<cols && i*stride<x+r; i++) {
            const u = i*stride-x, v = j*stride-y;
            const d = ((u*c+v*s)/rx)**2+((v*c-u*s)/ry)**2;
            const k = j*cols+i;
            relief[k] = Math.max(relief[k], ry*(1-Math.sqrt(d)));
          }
        }
      }

      const ground = new Uint8Array(count);
      for (let j=0; j<rows; j++) for (let i=0; i<cols; i++) {
        const x = i*stride, y = j*stride;
        const u = x + 91*noise(x/292,y/341)+40*noise(x/121,y/101);
        const v = y + 97*noise(y/302,x/271)+42*noise(y/118,x/145);
        const k = cell(Math.max(0,Math.min(width,u)),Math.max(0,Math.min(height,v)));
        const rough = 29*noise(x/78,y/67)+14*noise(y/31,x/36)+6*noise(x/19,y/13);
        const lagoon = Math.hypot((x-3200)*.65,y-2100)-360;
        ground[j*cols+i] = Math.min(relief[k],lagoon)+rough > 0;
      }
      for (const {x,y,angle} of shelters) {
        const c = Math.cos(angle), s = Math.sin(angle);
        for (let j=0; j<rows; j++) {
          const b = j*stride-y;
          if (Math.abs(b)>400) continue;
          for (let i=0; i<cols; i++) {
            const a = i*stride-x;
            const u = a*c+b*s, v = b*c-a*s;
            const detail = 11*noise(a/45,b/64);
            const arch = Math.hypot(u*.9,v+128) < 203+detail;
            const mouth = Math.hypot(u,Math.min(0,v)) < 79+Math.max(0,v)*.3+detail;
            if (arch) ground[j*cols+i] = 1;
            if (mouth && v<315+detail) ground[j*cols+i] = 0;
          }
        }
      }
      // Fill isolated landlocked pools. All swimmers share one connected sea.
      const queue = new Int32Array(count);
      let head=0, tail=0;
      function visit(k) {
        if (ground[k]===0) {
          queue[tail++] = k;
          ground[k] = 2;
        }
      }
      visit(cell(3200,2100));
      while (head < tail) {
        const k = queue[head++];
        if (k%cols>0) visit(k-1);
        if (k%cols<cols-1) visit(k+1);
        visit(k-cols);
        visit(k+cols);
      }
      for (let k=0; k<count; k++) if (!ground[k]) ground[k] = 1;

      // Two chamfer sweeps give a signed, interpolated clearance to the shore.
      const field = new Float32Array(count).fill(1e4);
      for (let k=0; k<count; k++) {
        const row = k%cols;
        if ((row && ground[k-1]!==ground[k]) || (row<cols-1 && ground[k+1]!==ground[k]) ||
          (k>=cols && ground[k-cols]!==ground[k]) || (k<count-cols && ground[k+cols]!==ground[k])) field[k] = stride/2;
      }
      const diag = stride*Math.SQRT2;
      for (const sign of [1,-1]) for (let t=0; t<count; t++) {
        const k = sign>0 ? t : count-t-1, prev = k-sign*cols;
        let d = field[k];
        if (t%cols) d = Math.min(d,field[k-sign]+stride);
        if (t>=cols) {
          d = Math.min(d,field[prev]+stride);
          if (t%cols) d = Math.min(d,field[prev-sign]+diag);
          if (t%cols<cols-1) d = Math.min(d,field[prev+sign]+diag);
        }
        field[k] = d;
      }
      for (let k=0; k<count; k++) if (ground[k]===1) field[k] *= -1;

      function clearance(x,y) {
        const u = Math.min(cols-1,Math.max(0,x/stride)), v = Math.min(rows-1,Math.max(0,y/stride));
        const i = Math.min(cols-2,u|0), j = Math.min(rows-2,v|0), p = j*cols+i;
        return mix(mix(field[p],field[p+1],u-i), mix(field[p+cols],field[p+cols+1],u-i),v-j);
      }
      const land = (x,y) => clearance(x,y) <= 0;
      function clear(x,y,tx,ty,margin=0) {
        const dx=tx-x, dy=ty-y, length=Math.sqrt(dx*dx+dy*dy);
        if (clearance(tx,ty)<=margin) return false;
        for (let d=0; d<length;) {
          const gap = clearance(x+dx*d/length,y+dy*d/length)-margin;
          if (gap<=0) return false;
          d+=Math.max(4,gap*.8);
        }
        return true;
      }
      function water(x,y,margin=20) {
        const limit = (v,max) => Math.max(margin,Math.min(max-margin,v));
        x = limit(x,width);
        y = limit(y,height);
        const start = clearance(x,y);
        if (start>=margin && start>0) return {x,y};
        // Project along the shore normal, falling back to concentric searches
        // at medial ridges or when an island meets the boundary of the map.
        let px=x, py=y, d=start;
        for (let i=0; i<8; i++) {
          const dx=clearance(px+8,py)-clearance(px-8,py);
          const dy=clearance(px,py+8)-clearance(px,py-8);
          const factor=(margin-d+2)/(Math.sqrt(dx*dx+dy*dy)||1);
          px=limit(px+dx*factor,width);
          py=limit(py+dy*factor,height);
          const nd=clearance(px,py);
          if (nd>=margin && nd>0) return {x:px,y:py};
          if (nd<=d) break;
          d=nd;
        }
        for (let r=Math.max(4,margin-start); r<width; r+=16) {
          for (let i=0; i<36; i++) {
            px=limit(x+r*Math.cos(tau*i/36),width);
            py=limit(y+r*Math.sin(tau*i/36),height);
            if (clearance(px,py)>=margin && !land(px,py)) return {x:px,y:py};
          }
        }
        return {x:3200,y:2100};
      }
      for (let i=shelters.length-1; i>=0; i--) if (land(shelters[i].x,shelters[i].y)) shelters.splice(i,1);
      for (let i=0; i<700 && shelters.length<62; i++) {
        const x=between(140,width-140), y=between(140,height-140), d=clearance(x,y);
        if (d<55 || d>195 || shelters.some(s => (x-s.x)**2+(y-s.y)**2 < 407**2)) continue;
        const kind = d<94 ? 'roots' : habitat(x,y)===4 || sample()<.37 ? 'coral' : 'log';
        const angle = Math.atan2(clearance(x-24,y)-clearance(x+24,y),clearance(x,y+24)-clearance(x,y-24));
        shelters.push({x,y,kind,r:kind==='roots'?83:96,angle});
      }
      const boxes = new Map();
      for (const s of shelters) {
        for (let j=Math.floor((s.y-s.r)/200); j<=Math.floor((s.y+s.r)/200); j++) {
          for (let i=Math.floor((s.x-s.r)/200); i<=Math.floor((s.x+s.r)/200); i++) {
            const key=i+33*j;
            if (!boxes.has(key)) boxes.set(key,[]);
            boxes.get(key).push(s);
          }
        }
      }
      function shelter(x,y) {
        const near = boxes.get(Math.floor(x/200)+33*Math.floor(y/200));
        if (near) for (const s of near) if ((s.x-x)**2+(s.y-y)**2<s.r**2 && !land(x,y)) return s;
        return null;
      }
      return {clearance,land,clear,water,shelters,shelter};
    }
    const terrain = geography();
    habitat.terrain = terrain;

    function depth(x,y) {
      const u = x + 130*noise(y/385,x/350) + 23*noise(y/87,x/112);
      const v = y + 126*noise(x/318,y/381) + 24*noise(x/75,y/93);
      return .44 + .27*noise(u/460,v/440) + .18*noise(v/230,u/200)
        + .096*noise(u/104,v/89) + .047*noise(v/44,u/47);
    }
    const hills = [[65,113,71],[40,101,66],[139,99,47],[69,107,129],[85,69,116]];
    const sands = [[244,214,140],[223,199,137],[254,201,127],[204,222,206],[232,180,160]];
    const crowns = [
      ['#0b3d3a','#175542','#318053','#64a54b','#b3d85a'],
      ['#0a3a33','#0c5b45','#12845a','#38ac62','#91d662'],
      ['#5c3627','#8d4829','#b56625','#e79d2d','#ffe680'],
      ['#16364f','#235970','#247f92','#49b2b6','#c1ece8'],
      ['#372d57','#673568','#904d90','#d7679a','#ffb398']
    ];

    function paintWater() {
      const scale = 4, bed = canvas(width/scale,height/scale);
      const ctx = bed.getContext('2d');
      const image = ctx.createImageData(bed.width,bed.height), data = image.data;
      const {clearance} = terrain;
      for (let y = 0, i = 0; y < height; y += scale) {
        for (let x = 0; x < width; x += scale) {
          const region = habitat(x,y), palette = palettes[region], other = palettes[nextBiome];
          const coast = clearance(x+2,y+2);
          const fleck = noise(x/6,y/6), wash = noise(x/94,y/82), grain = noise(y/28,x/35);
          if (coast<=0) {
            const sand = clamp(1.55 + coast*.037 + .65*wash+.25*grain+.12*fleck);
            const slope = (clearance(x-22,y-25)-clearance(x+22,y+25))/80;
            const sun = 1 + (.4*slope-.11*grain+.22*wash)*(1-.6*sand)+.071*fleck;
            const wet = mix(.66,1,smooth(clamp(-coast*.073)));
            for (let j = 0; j < 3; j++) {
              const rock = mix(hills[region][j],hills[nextBiome][j],blend);
              const beach = mix(sands[region][j],sands[nextBiome][j],blend);
              data[i++] = mix(rock,beach,sand)*wet*sun;
            }
          } else {
            const light = noise((x+.45*y)/87,y/552) + .35*noise((x+.45*y)/26,y/330);
            const d = depth(x,y) + light*.045 + .024*noise(x/16, y/12);
            const shoal = smooth(clamp(1-coast/142));
            const level = 2.999*clamp(mix(d,.79+grain*.07+fleck*.03,shoal)), k = level|0, t = level-k;
            const foam = clamp(1-Math.abs(coast-6-fleck*4)/5)*.86 + .17*clamp(1-Math.abs(coast-24-grain*7)/5);
            for (let j=0; j<3; j++) {
              const sea = mix(mix(palette[k][j], palette[k+1][j], t),
                mix(other[k][j], other[k+1][j], t), blend);
              data[i++] = mix(sea,237,foam);
            }
          }
          data[i++] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
      return bed;
    }
    // The atlas already contains the coast at 1:4. Refine just the high-contrast
    // strip around a visible beach, at 1:1, without allocating a full-size world.
    function beaches() {
      const cache=new Map(), side=208;
      function tile(x,y) {
        const card=canvas(side,side), ctx=card.getContext('2d');
        const img=ctx.createImageData(side,side), data=img.data;
        const crests=[];
        const rand=randomStream(seed+'@'+x+','+y);
        for (let j=0, i=0; j<side; j++) {
          for (let k=0; k<side; k++,i+=4) {
            const u=x+k+.5,v=y+j+.5;
            const shore=terrain.clearance(u,v);
            if (shore<-53 || shore>39) continue;
            const t=shore+1.4*noise(u/6,v/7)+.51*noise(v/3,u/3);
            const region=habitat(u,v);
            const grain=noise(u/13,v/13), ripple=noise(u/39,v/36);
            const dust=rand();
            if (t<0) {
              const lum=.71+.29*smooth(clamp(-t/13))+grain*.054+ripple*.073+dust*.21-.1;
              for (let h=0; h<3; h++) data[i+h]=lum*mix(sands[region][h],sands[nextBiome][h],blend);
              data[i+3]=255*smooth(clamp(1.46+t/35));
            } else {
              const foam=clamp(1.52-Math.abs(t-5-grain*2)*.31-dust*.72);
              const surf=clamp(1-Math.abs(t-16-ripple*7-grain*2)/3)*(.62-dust*.45);
              const tinge=clamp(foam+surf);
              for (let h=0; h<3; h++) {
                const sea=mix(palettes[region][2][h],palettes[nextBiome][2][h],blend);
                data[i+h]=mix(sea+17+26*grain+8*dust,249,tinge);
              }
              data[i+3]=255*smooth(clamp(1.96-t/20));
              if (t>5 && t<14 && dust<.015) {
                const nx=terrain.clearance(u+6,v)-terrain.clearance(u-6,v);
                const ny=terrain.clearance(u,v+6)-terrain.clearance(u,v-6);
                crests.push({x:u,y:v,nx,ny,phase:.01*u+.014*v});
              }
            }
          }
        }
        ctx.putImageData(img,0,0);
        return {card,crests};
      }
      return (c,view,time) => {
        if (view.z<.65) return;
        const {left,top,right,bottom}=view;
        // Keep the entire visible strip in cache. At very wide resolutions
        // the 1:4 atlas is preferable to regenerating a full cache per frame.
        const tiles=(Math.ceil((right-left)/side)+1)*(Math.ceil((bottom-top)/side)+1);
        if (tiles>96) return;
        const alpha=clamp((view.z-.65)*3)*smooth(clamp((96-tiles)/18));
        c.save();
        c.globalAlpha=alpha;
        c.fillStyle='#e1fff9a0';
        c.beginPath();
        for (let y=Math.floor(top/side)*side; y<bottom; y+=side) {
          for (let x=Math.floor(left/side)*side; x<right; x+=side) {
            if (Math.abs(terrain.clearance(x+side/2,y+side/2))>218) continue;
            const key=y*width+x;
            let beach=cache.get(key);
            if (beach) cache.delete(key);
            else beach=tile(x,y);
            cache.set(key,beach);
            if (cache.size>96) cache.delete(cache.keys().next().value);
            c.drawImage(beach.card,x,y,side+.42/view.z,side+.42/view.z);
            for (const p of beach.crests) {
              const wave=Math.sin(p.phase+time*.91), k=.24+wave*.28;
              const u=p.x+k*p.nx,v=p.y+k*p.ny;
              c.moveTo(u,v);
              c.arc(u,v,1.16-.39*wave,0,tau);
            }
          }
        }
        c.fill();
        c.restore();
      };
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
    // Sunlit crowns, shaded cliffs and shelter roofs use the same short palette
    // but their forms are assembled from overlapping leaves and rock facets.
    function sceneryArt(ctx,region,index) {
      const rnd = randomStream('art:'+region+'.'+index);
      const leaves = crowns[region];
      const {sin,cos} = Math;
      function oval(x,y,r,h,color,angle=0) {
        ctx.beginPath();
        ctx.ellipse(x,y,r,h,angle,0,tau);
        ctx.fillStyle=color;
        ctx.fill();
      }
      function halo(x,y,r,color) {
        const g=ctx.createRadialGradient(x,y,0,x,y,r);
        g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+'00');
        ctx.fillStyle=g;
        ctx.fillRect(x-r,y-r,2*r,2*r);
      }
      function polygon(points,paint,edge) {
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        for (let n=1;n<points.length;n++) ctx.lineTo(...points[n]);
        ctx.closePath();
        ctx.fillStyle=paint;
        ctx.fill();
        if (edge) {
          ctx.strokeStyle=edge;
          ctx.lineWidth=.87;
          ctx.stroke();
        }
      }
      function stone(x,y,r,stretch=1) {
        const side=6+Math.floor(rnd()*3);
        const outline=[], top=[];
        for (let j=0;j<side;j++) {
          const a=j*tau/side+rnd()*.35;
          const u=cos(a)*r*(.8+rnd()*.4),v=sin(a)*r*stretch*(.8+rnd()*.35);
          outline.push([x+u,y+v]);
          top.push([x+u*.7-r*.19,y+v*.59-r*.25*stretch]);
        }
        halo(x+r*.22,y+r*.34,r*1.46,'#061327cc');
        polygon(outline,'#1a2836','#0c2431');
        const tones=['#2a4351','#385665','#516972','#8c9289','#bcb7a0'];
        for (let j=0;j<side;j++) {
          const n=(j+1)%side;
          const light=clamp(.53-.35*cos(j*tau/side)-.45*sin(j*tau/side)+rnd()*.22);
          polygon([outline[j],outline[n],top[n],top[j]],tones[Math.floor(light*3.9)]);
        }
        polygon(top,tones[2+Math.floor(2*rnd())],'#ffe9b33d');
        polygon([top[0],top[1],top[2],[x,y-r*.3]],'#152e4c45');
        if (r>11) {
          for (let i=0; i<8; i++) {
            const u=x+r*(rnd()-.65), v=y+r*(rnd()-.78)*stretch;
            oval(u,v,r*rnd()*.15,r*rnd()*.075,'#18283656');
          }
        }
      }

      function tuft(x,y,r,tone) {
        const tint=ctx.createLinearGradient(x-r*.4,y-r*.9,x+r*.32,y+r*.8);
        tint.addColorStop(0,leaves[Math.min(4,tone+1)]);
        tint.addColorStop(.52,leaves[tone]);
        tint.addColorStop(1,leaves[tone-1]);
        const rim=[];
        for (let j=0;j<18;j++) {
          const a=j*tau/18, d=r*(.72+rnd()*.42);
          rim.push([x+d*cos(a),y+d*.88*sin(a)]);
        }
        polygon(rim,tint,'#00172336');
        for (let i=0;i<22;i++) {
          const t=rnd()*tau, a=r*Math.sqrt(rnd())*.88, tx=a*cos(t), ty=a*sin(t)*.81;
          const lit=tx*.4+ty<-.21*r;
          oval(x+tx,y+ty,r*(.05+rnd()*.15),r*.054,
            lit ? '#f9ff9285':'#112d3c45',rnd()*1.5-.75);
        }
      }
      function tree() {
        halo(7,12,57,'#061021f0');
        oval(7,11,36,31,'#0516287d',.25);
        const conifer=region===3, palm=region===2 && index%2;
        if (palm || conifer) {
          for (let layer=0;layer<4;layer++) {
            for (let i=0;i<10;i++) {
              const a=tau*i/10+layer*.91+rnd()*.27;
              const r=(44-layer*9)*(.72+.34*rnd()), w=conifer?.36:.21;
              ctx.save();
              ctx.translate(0,-layer*3);
              ctx.rotate(a);
              const edge=[[0,0]];
              for (let k=1;k<7;k++) {
                const dx=r*k/7, dy=-w*r*Math.sin(k*Math.PI/7);
                edge.push([dx,dy],[dx-r*.06,dy*.5]);
              }
              edge.push([r,0],[r*.48,w*r]);
              polygon(edge,leaves[layer],'#051b2c44');
              polygon([[0,0],[r,0],[r*.44,w*r]],leaves[layer+1]);
              ctx.restore();
            }
          }
        } else {
          for (let j=0;j<13;j++) {
            const a=j*2.4, r=28-j*1.95;
            tuft(r*cos(a),r*sin(a)-j*.6,13+rnd()*9,1+Math.floor(j/5));
          }
        }
      }
      function grove() {
        for (let i=0;i<9;i++) {
          const a=rnd()*tau, d=rnd()*33;
          stone(cos(a)*d,sin(a)*d,3+rnd()*9,.6+rnd()*.45);
        }
        for (let i=0;i<24;i++) {
          const a=rnd()*tau, d=rnd()*43;
          oval(cos(a)*d,sin(a)*d,rnd()*3,rnd()*1.5,'#1c26365c',a);
        }
      }
      function line(points,color,size) {
        ctx.lineWidth=size;
        ctx.strokeStyle=color;
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        for (const p of points.slice(1)) ctx.lineTo(...p);
        ctx.stroke();
      }
      function cave(top) {
        if (!top) {
          halo(0,-8,157,'#071529ff');
          oval(0,-28,92,79,'#0b303d');
          oval(0,-29,83,73,'#03111e');
          const depth=ctx.createLinearGradient(0,-36,0,82);
          depth.addColorStop(0,'#020813');
          depth.addColorStop(.64,'#064455d0');
          depth.addColorStop(1,'#22d0cf00');
          oval(0,-8,79,91,depth);
          for (let i=0; i<64; i++) {
            const x=rnd()*154-77, y=rnd()*57+8+(x*x/570);
            oval(x,y,1+12*rnd(),.3+rnd()*.68,i%3?'#99fff96f':'#16465aa0');
          }
        } else {
          for (let i=0;i<15;i++) {
            const a=Math.PI*(.28+1.44*i/14)+1.5;
            const x=112*cos(a),y=103*sin(a)-8;
            if (y<60) stone(x,y,34+rnd()*19,.95);
          }
          for (let i=0;i<10;i++) {
            const a=Math.PI*(1+i/9);
            const x=92*cos(a), y=76*sin(a)-3;
            stone(x,y,22+rnd()*10,1.07);
            tuft(x-9,y-17,10+14*rnd(),1+i%2);
            for (let j=0;j<5;j++) {
              const dx=x+rnd()*29-14, h=rnd()*32;
              line([[dx,y-14],[dx-2,y+h*.5],[dx+1,y+h]],leaves[1],1.67);
              for(let k=0;k<5;k++) oval(dx+(k%2?1:-2),y-8+k*h*.25,1.38,3.3,leaves[2+k%2],k%2?.7:-.7);
              if (rnd()<.44) {
                halo(dx,y+h,10,'#77ffdb99');
                oval(dx,y+h,1.7,2.3,'#b6ffee');
              }
            }
          }
          for(const side of [-1,1]) {
            for (let i=0;i<9;i++) {
              const x=side*(68+rnd()*42), y=27+rnd()*31;
              stone(x,y,4+rnd()*12,.83);
              const w=side*(68+rnd()*69), h=60+rnd()*19;
              oval(w,h,9*rnd(),1.05,'#aaffefca');
              if (i%3===0) stone(w,h-3,4+rnd()*6,.6);
              if (i%2) {
                halo(x,y-11,16,'#41ebffd8');
                oval(x,y-11,3,1.7,'#adfff3');
              }
            }
          }
        }
      }
      function timber(roots) {
        const n=roots?11:5;
        halo(0,0,116,'#042230e6');
        for (let j=0;j<n;j++) {
          const x=roots ? rnd()*90-45 : rnd()*146-74, base=roots?-94:0;
          const sweep=x*.9+rnd()*67-33, h=roots?98+rnd()*85:18+rnd()*35;
          const sw=rnd()*74-37;
          const tip=x+sweep;
          function root(offset,ink,thickness) {
            ctx.beginPath();
            ctx.moveTo(x+offset,base);
            ctx.bezierCurveTo(x+sw+offset,base+h*.43,tip-sw*.87+offset,base+h*.5,tip,base+h);
            ctx.strokeStyle=ink;
            ctx.lineWidth=thickness;
            ctx.stroke();
          }
          root(2,'#02183199',13);
          root(0,'#45302f',9);
          root(-1,'#755139',6);
          root(-2,'#b99854',1.66);
          // This is the midpoint of the actual cubic, where the offshoot joins.
          const fork=(x+tip)*.5+.04875*sw;
          line([[fork,base+h*.474],[fork+sw,base+h*.61],[tip+sw*.8,base+h*.91]],'#62452a',3.5);
          for(let k=0;k<4;k++) {
            const q=rnd()*27-13;
            line([[tip,base+h],[tip+q,base+h+rnd()*17],[tip+q*1.6,base+h+13+rnd()*16]],'#44312d',1.18);
          }
          if (roots && j%2===0) tuft(fork,base+h*.5,8+rnd()*9,1+j%3);
          oval(tip,base+h,7*rnd(),.83,'#86dedb87');
        }
        if (roots) {
          for (let i=0;i<8;i++) {
            const x=rnd()*124-62,y=-79+rnd()*27;
            stone(x,y,15+rnd()*17,.75);
            tuft(x,y-8,18+rnd()*18,1+i%3);
          }
        } else {
          const bark=ctx.createLinearGradient(0,-22,0,19);
          bark.addColorStop(0,'#987e57'); bark.addColorStop(.32,'#7b5534'); bark.addColorStop(1,'#37242a');
          polygon([[-93,-12],[-82,-11],[-97,-22],[-74,-16],[-12,-16],[21,-14],[77,-19],
            [79,14],[15,26],[-59,19],[-86,23],[-79,17],[-97,12],[-79,3]],bark,'#251e29');
          for (let i=0;i<36;i++) {
            const u=rnd()*135-77,v=rnd()*28-12;
            line([[u,v],[u+8,v+rnd()],[Math.min(75,u+30),v-2]],i%2?'#efb85370':'#4c261f97',rnd()*2);
          }
          oval(77,-3,13,18,'#bb9860');
          oval(77,-3,10,14,'#5d3423');
          oval(77,-3,7,12,'#1d1d22');
          for (let i=0;i<9;i++) tuft(rnd()*124-74,-rnd()*18,7+rnd()*12,1+i%2);
        }
        for (let i=0; i<65; i++) {
          const x=rnd()*162-81,y=rnd()*88-24;
          oval(x,y,2+rnd()*7,.4+rnd()*.62,'#86ffdf58');
        }
      }
      return {tree,grove,cave,timber};
    }

    function vegetation() {
      const beds = [];
      function place(x,y,r) {
        r = Math.min(r, terrain.clearance(x,y)*.84);
        if (r<18 || terrain.shelters.some(s => (s.x-x)**2+(s.y-y)**2 < (r*.72+s.r)**2)) return;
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
      for (let y=0; y<height; y+=41) for (let x=0; x<width; x+=41) {
        const u = x+rng()*41, v = y+rng()*41;
        const h = -terrain.clearance(u,v);
        if (h < -25) continue;
        const biome = habitat(u,v);
        const tree = h>32 && noise(u/181,v/137)+rng()*.68>.13;
        if (tree || rng() < (h>30 ? .18 : .34)) {
          beds.push({x:u,y:v,r:tree?23+29*rng():8+24*rng(),biome,
            kind:tree?'tree':'stone',angle:0,variant:Math.floor(rng()*5)});
        }
      }
      return beds.sort((a,b) => a.y - b.y).concat(terrain.shelters.map((s,i) => ({
        ...s, biome:habitat(s.x,s.y), variant:i%4
      })));
    }

    function scenery() {
      const water = paintWater(), light = lightTexture(), plants = vegetation();
      const clumps = new Map(), surf=beaches(), shelters=plants.slice(-terrain.shelters.length);
      const motes = Array.from({length:10300}, () => ({
        x:rng()*width, y:rng()*height, r:.45 + rng()**4*2.1, phase:rng()*tau
      }));
      function landmark(b,roof=false) {
        const key = b.kind+b.biome+b.variant+roof;
        if (!clumps.has(key)) {
          const small=b.kind==='tree'||b.kind==='stone';
          const size=small?160:432;
          const texture=canvas(size,size), c=texture.getContext('2d');
          c.translate(size/2,size/2);
          const art=sceneryArt(c,b.biome,b.variant);
          c.lineCap=c.lineJoin='round';
          if (small) {
            c.scale(1.29,1.29);
            if (b.kind==='tree') art.tree();
            else art.grove();
          } else if (b.kind==='cave') art.cave(roof);
          else if (b.kind==='coral') MossFlora.draw(c,4,1057+b.variant*41,115);
          else art.timber(b.kind==='roots');
          clumps.set(key,texture);
        }
        return clumps.get(key);
      }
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
      function drawBed(c,b,roof=false) {
        if (b.kind) {
          const sprite=landmark(b,roof);
          if (b.kind==='tree'||b.kind==='stone') {
            const r=b.r*1.32;
            c.drawImage(sprite,b.x-r,b.y-r,r*2,r*2);
          } else {
            c.save();
            c.translate(b.x,b.y);
            c.rotate(b.angle);
            c.drawImage(sprite,-216,-216);
            if (b.kind==='cave' && c===ac) c.drawImage(landmark(b,true),-216,-216);
            c.restore();
          }
          return;
        }
        const side = b.r*480/182;
        c.save();
        c.translate(b.x,b.y);
        c.rotate(b.angle);
        c.drawImage(clump(b),-side/2,-side/2,side,side);
        c.restore();
      }
      let baked = 0;
      function bake(budget) {
        const until = performance.now() + budget;
        while (baked < plants.length && performance.now() < until) drawBed(ac, plants[baked++]);
      }
      function draw(c,view,time,season) {
        const {left,top,right,bottom,z} = view;
        const visible = (x,y,r) => x>=left-r && x<=right+r && y>=top-r && y<=bottom+r;
        bake(z < .37 ? 10 : 2);
        const distant = z < .37 && baked === plants.length;
        c.drawImage(distant ? atlas : water,0,0,width,height);
        if (!distant) {
          surf(c,view,time);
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
          for (const b of plants) if (visible(b.x,b.y,b.kind && b.r>60 ? 190 : b.r*1.34)) drawBed(c,b);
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
      function foreground(c,view) {
        if (view.z<.37 && baked===plants.length) return;
        for (const b of shelters) {
          if (b.kind!=='cave' || b.x<view.left-185 || b.y<view.top-185 || b.x>view.right+185 || b.y>view.bottom+185) continue;
          drawBed(c,b,true);
        }
      }
      return {draw,atlas,foreground};
    }
    return {habitat,scenery,sites,terrain};
  }
  return {create,width,height,regions};
})();
