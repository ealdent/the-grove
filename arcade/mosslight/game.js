(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const $$ = selector => Array.from(document.querySelectorAll(selector));
  const canvas = $('world'), c = canvas.getContext('2d', {alpha:false});
  const map = $('map'), mc = map.getContext('2d');
  const {width:W,height:H,regions} = MossWaters;
  const seasons = ['Spring','Summer','Autumn','Winter'];
  const forms = ['Sunscale','Silk ray','Frill newt','Moon jelly','River dragon'];
  const coverNames = {cave:'Tidal cave', roots:'Tangled roots', log:'Hollow log', coral:'Coral garden'};
  const biomeEffects = ['Algae give more energy','Leaves help prey escape','Remains last twice as long',
    'Visitors see less in the depths','Young swimmers are harder to catch'];
  const organBenefits = {axis:'armor',limbs:'turning',tail:'speed',crown:'senses'};
  const {phenotype,organName} = MossEcology;
  const tau = 2*Math.PI;
  const clamp = (n,lo,hi) => Math.max(lo,Math.min(n,hi));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const explicitSeed = new URLSearchParams(location.search).get('seed')?.trim().toUpperCase().slice(0,28);
  const storageKey = 'mosslight.wetland.1';
  let sim, waters, scenery, seed, savedOK = true;
  let w, h, dpr, selected, following, hovered, action = 'inspect', pointer;
  let paused = false, speed = 1, oldCamera, lastUI = 0, accumulator = 0;
  let clock = 0, now = 0, lastFrame = 0, hintText = '', hintExpiry = 0, toolTip = '';
  let camera = {x:W/2,y:H/2,z:1};
  let wake = [], prev = new Map(), exhibits = [];
  let favorites = new Map();
  const pointers = new Map(), keys = new Set();
  const descriptions = {
    inspect: 'Tap a creature, a shelter or the water to inspect it',
    scatter: 'Tap the water to scatter edible spores',
    rain: 'Tap the water to grow algae for 18 seconds',
    seedLife: 'Tap the water to introduce a new founder',
    bud: 'Select a creature to create a mutated offspring'
  };
  const icon = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
  const modal = () => $('library').open || $('settings').open;
  const frozen = () => paused || modal() || document.hidden;
  function say(text,seconds = 2.8) {
    hintText = text;
    hintExpiry = performance.now() + seconds*1000;
    updateHint();
  }
  function updateHint() {
    const text = toolTip || (performance.now() < hintExpiry ? hintText : '') ||
      (action !== 'inspect' ? descriptions[action] : paused ? 'Paused' : '');
    if ($('hint').textContent !== text) $('hint').textContent = text;
    $('hint').hidden = !text;
  }

  // Small water chimes. Nothing starts or requests audio until the speaker is tapped.
  let audio, sound = false, chimeAt = 0;
  function chime(index, length = 1.1, volume = .052) {
    if (!sound || document.hidden) return;
    const t = audio.currentTime;
    const note = audio.createOscillator(), gain = audio.createGain();
    note.frequency.value = [293.66,329.63,392,440,493.88,587.33,659.26,784][index];
    gain.gain.setValueAtTime(.0001,t);
    gain.gain.exponentialRampToValueAtTime(volume,t+.025);
    gain.gain.exponentialRampToValueAtTime(.0001,t+length);
    note.connect(gain).connect(audio.destination);
    note.start(t);
    note.stop(t+length);
  }
  $('sound').onclick = async () => {
    try {
      audio ||= new AudioContext();
      if (sound) await audio.suspend();
      else await audio.resume();
      sound = !sound;
      $('sound').setAttribute('aria-pressed',sound);
      $('sound').setAttribute('aria-label',$('sound').title = sound ? 'Mute sound' : 'Turn on sound');
      $('sound').innerHTML = icon(sound ? 'volume' : 'mute');
      chime(4);
    } catch { say('Sound is unavailable in this browser'); }
  };

  function homeZoom() {
    const fieldHeight = w < 600 && h > w ? 1090 : 830;
    return Math.min(1.8, Math.max(w/1260, h/fieldHeight, .56));
  }
  function farZoom() { return Math.min(w/W, h/H); }
  function isAtlas() { return camera.z <= farZoom()*1.025; }
  function constrain() {
    camera.z = clamp(camera.z,farZoom(),5);
    const dx = Math.min(W/2,w/(2*camera.z)), dy = Math.min(H/2,h/(2*camera.z));
    camera.x = clamp(camera.x,dx,W-dx);
    camera.y = clamp(camera.y,dy,H-dy);
  }
  function view() {
    const {x,y,z} = camera;
    return {left:x-w/(2*z),top:y-h/(2*z),right:x+w/(2*z),bottom:y+h/(2*z),z};
  }
  function worldAt(x,y) {
    return {x:camera.x+(x-w/2)/camera.z, y:camera.y+(y-h/2)/camera.z};
  }
  function zoomAt(factor,x=w/2,y=h/2) {
    const anchor = worldAt(x,y);
    camera.z = clamp(camera.z*factor,farZoom(),5);
    camera.x = anchor.x - (x-w/2)/camera.z;
    camera.y = anchor.y - (y-h/2)/camera.z;
    constrain();
  }
  function home() {
    camera = {x:W/2,y:H/2,z:homeZoom()};
    oldCamera = null;
    select(null);
    constrain();
  }
  function toggleOverview() {
    select(null);
    if (isAtlas()) {
      camera = oldCamera || {x:W/2,y:H/2,z:homeZoom()};
      oldCamera = null;
    } else {
      oldCamera = {...camera};
      camera.z = farZoom();
    }
    constrain();
    updateRecord();
  }
  function resize() {
    const fit = w && isAtlas();
    w = innerWidth; h = innerHeight; dpr = Math.min(devicePixelRatio || 1,2);
    canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
    if (fit) camera.z = farZoom();
    constrain();
  }
  function save() {
    if (explicitSeed || !sim) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({camera, favorites:[...favorites], world:sim.save()}));
      savedOK = true;
    } catch {
      if (savedOK) say('Browser storage full or unavailable. This world is temporary.',5);
      savedOK = false;
    }
  }
  function grow(newSeed,saved) {
    seed = newSeed;
    waters = MossWaters.create(seed);
    sim = MossEcology.create(seed,waters.habitat,saved?.world);
    sim.onLife = lifeEvent;
    sim.onInteraction = interaction;
    favorites = new Map(saved?.favorites);
    moments = []; nextNote = 0;
    scenery = waters.scenery();
    accumulator = 0; clock = sim.time; wake = []; prev.clear();
    hovered = null;
    setTool('inspect');
    home();
    if (saved?.camera) {
      camera = saved.camera;
      constrain();
    }
    updateUI();
  }
  function restore() {
    if (!explicitSeed) {
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey));
        if (saved?.world?.seed && saved.world.animals.length) {
          grow(saved.world.seed,saved);
          return;
        }
      } catch { say('Could not resume the last world. Starting fresh.'); }
    }
    grow(explicitSeed || 'MOSS-4821');
  }

  // Render visible life at full detail independently of the simulation's sensing grid.
  function ring(x,y,r,color,line=1) {
    c.beginPath(); c.arc(x,y,r,0,tau);
    c.strokeStyle = color; c.lineWidth = line/camera.z; c.stroke();
  }
  const foodColors = {algae:'#b7ff94',spore:'#ffcf73',carrion:'#ff9184'};
  const glowSprites = {};
  function light(x,y,r,color) {
    if (!glowSprites[color]) {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 64;
      const g = sprite.getContext('2d'), gradient = g.createRadialGradient(32,32,0,32,32,32);
      gradient.addColorStop(0,color+'8c'); gradient.addColorStop(.35,color+'36'); gradient.addColorStop(1,color+'00');
      g.fillStyle = gradient; g.fillRect(0,0,64,64);
      glowSprites[color] = sprite;
    }
    c.drawImage(glowSprites[color],x-r,y-r,2*r,2*r);
  }
  function drawFood(f) {
    const color = foodColors[f.kind], bloom = f.kind === 'algae';
    const size = (bloom ? 3.6 : 5.6) + .5*Math.sin(clock*2+f.id);
    light(f.x,f.y,4*size,color);
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(f.x,f.y,size,size*.63,f.id,0,tau);
    c.ellipse(f.x+size,f.y-size,size*.78,size*.42,-f.id,0,tau);
    c.fill();
    c.fillStyle = '#fffedf'; c.beginPath(); c.arc(f.x-.7,f.y-.7,size*.37,0,tau); c.fill();
  }
  function rain(zone) {
    const {x,y} = zone;
    light(x,y,312,'#6ac9ff');
    for (let i = 0; i<65; i++) {
      const t = (i*.6253 + clock*.87)%1, a = i*2.39996;
      const dx = x + Math.sqrt(i/65)*274*Math.cos(a), dy = y+Math.sqrt(i/65)*274*Math.sin(a);
      c.globalAlpha = .58*(1-t);
      ring(dx,dy,3+t*29,'#befaff');
      c.beginPath();
      c.moveTo(dx-16*(1-t),dy-70*(1-t)); c.lineTo(dx-16*(1-t)-3,dy-70*(1-t)-14);
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  // Mark actual transitions, not near misses. The observer never advances the
  // simulation or its random stream. Only visible events need a short afterimage.
  let moments = [], effectTime = 0, nextNote = 0;
  function interaction(kind, animal, recipient) {
    const {x,y,size} = animal;
    const z = camera.z;
    if (z<.42 || Math.abs(x-camera.x)*z > w/2 || Math.abs(y-camera.y)*z > h/2) return;
    const personal = animal===selected || recipient===selected;
    if (moments.some(m=>m.social && ((!personal && speed>=10) || (m.animal===animal && m.social===kind)))) return;
    const color = kind==='share' ? '#a9ffaf' : kind==='alarm' ? '#ffc182' : '#a8e4ff';
    const caption = kind==='share' ? animal.name+' shared food' :
      kind==='alarm' ? animal.name+' sounded an alarm' : animal.name+' took shelter';
    moments.push({animal,recipient,x,y,size,social:kind,color,caption,duration:1.6,
      start:effectTime,small:!personal && speed>=10});
    if (moments.length>24) moments.shift();
  }

  function drawInteraction(m,t,z) {
    const {x,y,recipient,color} = m;
    c.save();
    c.globalAlpha = Math.min(.88,(1-t)*2);
    if (recipient) {
      const endX = recipient.x, endY = recipient.y;
      // Break contact when accelerated time takes the pair apart.
      if (Math.hypot(endX-x,endY-y)<320) {
        const bend = Math.min(48,Math.hypot(endX-x,endY-y)*.32);
        c.beginPath(); c.moveTo(x,y);
        c.quadraticCurveTo((x+endX)/2,(y+endY)/2-2*bend,endX,endY);
        c.lineWidth = 1.5/z; c.strokeStyle = color; c.setLineDash([3/z,5/z]); c.stroke();
        for (let i=0;i<3;i++) {
          const u = reduced ? .5 : clamp(1.8*t-.12*i,0,1);
          const px = x+(endX-x)*u, py = y+(endY-y)*u-4*bend*u*(1-u);
          light(px,py,16/z,color);
          c.fillStyle = color; c.beginPath(); c.arc(px,py,3/z,0,tau); c.fill();
        }
      }
    } else {
      ring(x,y,m.size*(reduced ? .7 : 1-.45*t),color,1.5);
    }
    c.restore();
  }
  function deathText(a) {
    if (a.caughtBy) return a.caughtBy.name+' caught '+a.name;
    return a.name+(a.age>=a.lifespan ? ' died of old age' : ' starved');
  }
  function lifeEvent(kind, animal, source) {
    const {x,y,size,name,id,family,species,genes,generation,history} = animal;
    const birth = kind==='birth' || kind==='seed' || kind==='mutation';
    // Preserve the last member's family tree even if its line ends off camera.
    // Never persist an animal's live target or a reference to its predator.
    if (!birth && favorites.has(family) && !sim.animals.some(a=>a.family===family && a.energy>0)) {
      favorites.set(family,{id,name,family,species,genes,generation,history,ended:sim.day});
    }
    const z = camera.z;
    if (Math.abs(x-camera.x)*z > w/2 || Math.abs(y-camera.y)*z > h/2) return;
    const hunt = kind==='hunt';
    const color = birth ? '#ffde83' : hunt ? '#ff8269' : '#a3dbff';
    const caption = !birth ? deathText(animal) :
      kind==='seed' ? name+' appeared' : animal.genes.stage>source.genes.stage ?
        animal.species+' · Stage '+animal.genes.stage : name+' was born';
    // At 30× a dozen animals can die in the time it takes to read one name.
    // Preserve the followed family and one nearby story amid the smaller ripples.
    const personal = animal===selected || source===selected || kind==='seed' || kind==='mutation' ||
      (birth && favorites.has(animal.family) && animal.genes.stage>source.genes.stage);
    const nearby = Math.hypot(x-camera.x,y-camera.y)*z < .36*Math.min(w,h);
    const small = z<.5 || (speed>=10 && !personal && (!nearby || moments.some(m=>!m.small)));
    const duration = small ? .55 : (personal || speed===1 ? 2 : 1.45);
    moments.push({animal, source, x, y, size, birth, hunt, color, caption, duration, small,
      start:effectTime, pose:clock});
    if (moments.length>24) moments.shift();
    if (!small && effectTime>=nextNote) {
      chime(birth ? 6 : hunt ? 0 : 2, hunt ? .38 : 1.3, .034);
      nextNote = effectTime+.55;
    }
  }

  function drawMoment(m,t,z) {
    const {animal,source,birth,hunt,color,x,y,size} = m;
    const compact = m.small || z<.5;
    const scale = Math.min(size,(compact ? 42 : 150)/z);
    const spread = reduced ? .6 : 1-(1-t)**3;
    // At high speeds a hunter can be several lengths away before the
    // particles arrive. Keep the trail local to the point of contact.
    const to = hunt ? source : animal;
    const dx = to.x-x, dy = to.y-y;
    const reach = Math.min(1,size*1.6/(Math.hypot(dx,dy)||1));
    const r = scale*(birth ? .52+spread*.68 : .26+spread*.58);
    c.save();
    c.translate(x,y);
    c.globalAlpha = 1-t;
    light(0,0,r*1.65,color);
    ring(0,0,r,color,compact ? 1 : 1.7);
    // The victim leaves the food web immediately. Let its last pose
    // dissolve into the catch, or drift upward on a natural death.
    if (!birth && z>=.5) {
      const fade = compact ? t : Math.min(1,t*(hunt ? 2.1 : 1.42));
      const drift = reduced ? 0 : fade*fade;
      if (fade<1) {
        c.globalAlpha = 1-fade;
        MossCreatures.draw(c,{...animal,
          x:hunt ? dx*reach*drift : 0, y:hunt ? dy*reach*drift : -scale*.4*drift,
          size:size*(1-drift*(hunt ? .89 : .35))},m.pose,z);
      }
    }
    if (!compact) {
      if ((birth || hunt) && Math.hypot(dx,dy)<size*1.6) {
        c.globalAlpha = .88*(1-t);
        ring(dx*reach,dy*reach,scale*(hunt ? .54-spread*.33 : .28+spread*.36),'#fff5bd',1.2);
      }
      const travel = reduced ? 0 : Math.min(1,t*1.65);
      for (let i=0;i<18;i++) {
        const angle = i*2.4;
        const distance = r*(.52+.52*Math.abs(Math.sin(5*i)));
        const pull = hunt ? travel*travel : 0;
        const px = Math.cos(angle)*distance*(1-pull)+dx*reach*pull;
        const py = Math.sin(angle)*distance*(1-pull)+dy*reach*pull
          - (!birth && !hunt ? scale*travel*(.6+i%4*.22) : 0);
        const dot = (i%3+1)*1.05/z;
        c.globalAlpha = (1-t)*(1-pull);
        light(px,py,dot*4.5,color);
        c.fillStyle = i%2 ? color : '#fff9e6';
        c.beginPath();
        if (birth) {
          c.moveTo(px,py-dot*2); c.lineTo(px+dot,py);
          c.lineTo(px,py+dot*2); c.lineTo(px-dot,py);
        } else if (hunt) {
          c.ellipse(px,py,dot*2.7,dot*.65,Math.atan2(dy*reach-py,dx*reach-px),0,tau);
        } else c.arc(px,py,dot,0,tau);
        c.fill();
      }
    }
    c.restore();
  }

  // Keep captions in screen pixels and give nearby events room to breathe.
  function captionMoments(v) {
    const placed = [];
    c.save();
    c.font = '600 13px -apple-system, BlinkMacSystemFont, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const m of moments) {
      if (m.small || v.z<.5 || placed.length===2) continue;
      const t = (effectTime-m.start)/m.duration;
      const x = (m.x-v.left)*v.z, y = (m.y-v.top)*v.z;
      const width = c.measureText(m.caption).width+26;
      const left = clamp(x-width/2,8,w-width-8);
      const offset = clamp(m.size*v.z*.6,42,145);
      if (x<0 || x>w || y<0 || y>h) continue;
      const top = [y-offset-28,y+offset].find(top=>top>90 && top<h-110 &&
        !placed.some(p=>Math.abs(top-p.top)<35 && left<p.right+6 && p.left<left+width+6));
      if (top===undefined) continue;
      placed.push({left,top,right:left+width});
      c.globalAlpha = clamp((1-t)*4,0,1);
      c.beginPath(); c.roundRect(left,top,width,28,14);
      c.fillStyle = '#061c23ee'; c.fill();
      c.strokeStyle = m.color; c.lineWidth = 1; c.stroke();
      c.fillStyle = m.color; c.fillText(m.caption,left+width/2,top+14);
    }
    c.restore();
  }

  function drawAnimal(a,v) {
    const p = prev.get(a.id);
    const t = frozen() ? 1 : accumulator/sim.dt;
    const body = p ? {...a, x:p.x+(a.x-p.x)*t, y:p.y+(a.y-p.y)*t,
      angle:p.angle+(a.angle-p.angle)*t} : a;
    if (a === selected || a === hovered) {
      c.save();
      const r = Math.max(13/v.z,a.size*.69);
      c.setLineDash([r*1.15,r*(Math.PI/2-1.15)]);
      c.lineDashOffset = clock*16;
      ring(body.x,body.y,r,a === selected ? '#ffe6a2' : '#e4fff6b8',1.7);
      c.restore();
    }
    if (a.size*v.z>65 && !reduced) {
      c.save();
      c.translate(body.x,body.y); c.rotate(body.angle);
      const s = a.size, phase = (clock*.72+a.id*.618)%1;
      c.strokeStyle = '#b5fffa'; c.lineWidth = 1/v.z;
      for (const side of [-1,1]) {
        c.globalAlpha = .25*(1-phase);
        c.beginPath();
        c.moveTo(s*(.18-.65*phase),side*s*(.23+.16*phase));
        c.quadraticCurveTo(-s*.06,side*s*.27,-s*(.52+.7*phase),side*s*(.33+.23*phase));
        c.stroke();
      }
      c.restore();
    }
    MossCreatures.draw(c,body,clock,v.z);
    if (favorites.has(a.family)) {
      c.save();
      c.translate(body.x,body.y-body.size*.6-6/v.z);
      c.scale(1/v.z,1/v.z);
      c.beginPath(); c.moveTo(0,-6); c.lineTo(4,0); c.lineTo(0,6); c.lineTo(-4,0); c.closePath();
      c.strokeStyle = '#402917'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#ffe087'; c.fill();
      c.restore();
    }
  }
  function overviewLabels() {
    if (!isAtlas()) return;
    c.save();
    c.textAlign='center'; c.textBaseline='middle';
    c.font = (w<600 ? '13px' : '20px')+' Georgia,serif';
    c.fillStyle = '#fff6e0'; c.shadowColor = '#001321'; c.shadowBlur = 6;
    waters.sites.forEach(([x,y],i)=>{
      for (let j=0;j<3;j++) c.fillText(regions[i],w/2+(x-W/2)*camera.z,h/2+(y-H/2)*camera.z);
    });
    c.restore();
  }
  function draw() {
    const v = view();
    c.setTransform(dpr,0,0,dpr,0,0);
    c.fillStyle = '#04151e'; c.fillRect(0,0,w,h);
    c.save();
    c.scale(v.z,v.z); c.translate(-v.left,-v.top);
    c.beginPath(); c.rect(0,0,W,H); c.clip();
    scenery.draw(c,v,clock,sim.season);
    const visible = (a,r) => a.x+r>=v.left && a.x-r<=v.right && a.y+r>=v.top && a.y-r<=v.bottom;
    if (v.z > .27) for (const f of sim.food) if (visible(f,20)) drawFood(f);
    for (const a of sim.animals) if (a !== selected && visible(a,a.size)) drawAnimal(a,v);
    if (selected) drawAnimal(selected,v);
    scenery.foreground(c,v,clock);
    for (const zone of sim.rains) if (visible(zone,380)) rain(zone);
    for (const m of moments) {
      if (visible(m,m.size*2)) {
        const render = m.social ? drawInteraction : drawMoment;
        render(m,(effectTime-m.start)/m.duration,v.z);
      }
    }
    for (const pulse of wake) {
      const t = (now-pulse.time)/950;
      c.globalAlpha = .84*(1-t);
      ring(pulse.x,pulse.y,Math.max(1,pulse.r*Math.sqrt(Math.max(0,t))),'#fff0b9',2);
      c.globalAlpha = 1;
    }
    if (pointer && !pointers.size && action !== 'inspect' && action !== 'bud') {
      const {x,y} = worldAt(pointer.x,pointer.y);
      ring(x,y,action === 'rain' ? 280 : action === 'scatter' ? 120 : 46,
        waters.terrain.land(x,y) ? '#ff927b' : '#ecffddb0',1.2);
    }
    c.restore();
    overviewLabels();
    captionMoments(v);
  }
  function drawMap() {
    const v = view();
    mc.drawImage(scenery.atlas,0,0,320,210);
    mc.fillStyle = '#00151c44'; mc.fillRect(0,0,320,210);
    for (const a of sim.animals) {
      mc.fillStyle = a.genes.diet === 'hunter' ? '#ffb784da' : '#b9f7dc95';
      mc.fillRect(a.x/20,a.y/20,2,2);
      if (favorites.has(a.family)) {
        mc.fillStyle = '#ffe087'; mc.fillRect(a.x/20-2,a.y/20-2,5,5);
      }
    }
    mc.fillStyle = '#fff6cd24'; mc.strokeStyle = '#ffe4a7'; mc.lineWidth = 2.3;
    const x = clamp(v.left/20,1,319), y = clamp(v.top/20,1,209);
    const box = [x,y,Math.min(319,v.right/20)-x,Math.min(209,v.bottom/20)-y];
    mc.fillRect(...box); mc.strokeRect(...box);
    if (selected) {
      mc.beginPath(); mc.arc(selected.x/20,selected.y/20,4,0,tau);
      mc.fillStyle = '#ffdc76'; mc.fill();
    }
  }

  const traits = {mass:'Body mass',speed:'Speed',sense:'Senses',armor:'Armor',fins:'Fin span',tail:'Tail length',crest:'Crest',pattern:'Markings'};
  function change(a) {
    const g = phenotype(a.genes), parent = a.history.at(-1);
    if (!parent) return 'Founder of a new lineage';
    const old = phenotype(parent.genes);
    let text = '';
    if (a.genes.stage > 5 && a.genes.stage !== parent.genes.stage) {
      const part = g.organs.find((o,i)=>JSON.stringify(o)!==JSON.stringify(old.organs?.[i]));
      if (part) return (old.organs?.some(o=>o.slot===part.slot) ? 'Changed ' : 'Grew ')+
        organName(part)+' · '+organBenefits[part.slot];
    }
    if (old.form !== g.form) text = forms[old.form]+' → '+forms[g.form];
    else if (old.diet !== g.diet) text = old.diet+' → '+g.diet;
    else if (old.stage !== g.stage) text = 'Stage '+old.stage+' → '+g.stage;
    const key = Object.keys(traits).sort((a,b)=>Math.abs(g[b]-old[b])-Math.abs(g[a]-old[a]))[0];
    const n = Math.round(100*g[key])-Math.round(100*old[key]);
    if (n) text += (text ? ' · ' : '')+traits[key]+' '+(n>0?'+':'')+n;
    return text ? text+' from '+parent.name : 'Inherited '+parent.name+'’s traits';
  }
  function paintPortrait(tile,a,time) {
    const ctx = tile.getContext('2d');
    // Compare adult anatomy at the same scale, even for a newly born animal.
    const k = tile.width/277;
    ctx.setTransform(k,0,0,k,tile.width*.565,tile.height*.5);
    ctx.clearRect(-170,-150,300,300);
    MossCreatures.draw(ctx,{...a,x:0,y:0,angle:0,size:MossEcology.portraitSize(a.genes)},time,1.8);
  }
  function portrait(a,full=false) {
    const node = document.createElement('div');
    node.className = 'portrait';
    const tile = document.createElement('canvas');
    tile.width = full ? 610 : 180;
    tile.height = full ? 505 : 180;
    paintPortrait(tile,a,.65);
    node.append(tile);
    if (full) {
      const label = document.createElement('strong');
      label.textContent = a.name;
      node.append(label);
      exhibits.push({a,tile});
    }
    node.append('Gen '+a.generation+(full ? ' · '+forms[a.genes.form]+' · Stage '+a.genes.stage : ''));
    return node;
  }
  function updateRecord() {
    if (!selected) return;
    const a = selected;
    const count = sim.animals.reduce((n,b)=>n+(b.family===a.family),0);
    $('member').textContent = a.name+' · Gen '+a.generation+' · '+count+' living';
    const region = waters.habitat(a.x,a.y);
    const shelter = waters.terrain.shelter(a.x,a.y);
    const status = shelter ? coverNames[shelter.kind] : a.behavior==='Schooling' ?
      'Schooling saves energy' : a.native ? 'Home waters' : 'Away from home';
    $('place').textContent = regions[region]+' · '+status;
    const starred = favorites.has(a.family);
    $('favorite').setAttribute('aria-pressed',starred);
    $('favorite').title = starred ? 'Unstar family' : 'Star family';
    $('behavior').textContent = a.behavior;
    $('age').textContent = Math.floor(a.age)+'s old';
    $('energyText').textContent = Math.ceil(a.energy)+'% energy';
    $('energy').firstElementChild.style.width = a.energy+'%';
    $('track').setAttribute('aria-pressed',!!following);
    if ($('track').dataset.state !== String(!!following)) {
      $('track').dataset.state = !!following;
      $('track').innerHTML = icon('focus')+(following?'Following':'Follow line');
    }
  }
  function select(a,follow=false) {
    selected = a;
    following = !!a && follow;
    $('record').hidden = !a;
    if (!a) return;
    $('species').textContent = forms[a.genes.form]+' · '+a.genes.diet+' · Stage '+a.genes.stage;
    $('name').textContent = a.species;
    $('innovation').textContent = change(a);
    const chain = [...a.history,a];
    const short = chain.length>3 ? [chain[0],chain.at(-2),a] : chain;
    $('kin').replaceChildren(...short.map(b=>portrait(b)));
    updateRecord();
    // Leave the selected swimmer visible above the record on a phone,
    // or to its left if the desktop inspector would cover it.
    if (w<=790 && h>w) {
      camera.y = a.y + recordOffset();
    } else if (w/2+(a.x-camera.x)*camera.z > $('record').getBoundingClientRect().left-30) {
      camera.x = a.x;
    }
    constrain();
  }
  function focus(a,zoom=false) {
    select(a,true);
    if (zoom || isAtlas()) {
      camera.z = clamp(Math.min(w,h)/425,.85,2.6);
      camera.x = a.x;
      camera.y = a.y + recordOffset();
      constrain();
    }
  }
  function recordOffset() {
    if (w>790 || h<=w) return 0;
    return (h/2-(100+$('record').getBoundingClientRect().top)/2)/camera.z;
  }
  function inheritFocus() {
    if (!selected) return;
    const alive = selected.energy > 0;
    if (alive && !following) return;
    let heir = sim.animals.find(b=>b.parentId === selected.id && (!alive || b.age <= sim.dt+.001));
    if (!alive && !heir) heir = sim.animals.find(b=>b.history.some(p=>p.id===selected.id));
    if (heir) {
      say(alive ? heir.name+' · Generation '+heir.generation+' · '+forms[heir.genes.form] :
        deathText(selected)+'. Now watching '+heir.name+'.');
      select(heir,following);
    } else if (!alive) {
      const relative = sim.animals.find(b=>b.family===selected.family);
      if (relative && following) {
        say(deathText(selected)+'. Following a relative, '+relative.name+'.');
        select(relative,true);
      } else {
        say(deathText(selected)+(relative ? '.' : ' · Last of its family'));
        select(null);
      }
    }
  }
  function updateUI() {
    $('season').textContent = seasons[sim.season];
    $('day').textContent = 'Day '+sim.day;
    $('count').textContent = sim.animals.length;
    $('gen').textContent = 'Gen '+sim.animals.reduce((n,a)=>Math.max(n,a.generation),0);
    $('location').textContent = isAtlas() ? 'Return to water' : regions[waters.habitat(camera.x,camera.y)];
    drawMap();
    updateRecord();
    updateHint();
    if (!pointers.size && pointer) hover();
  }
  function livingRow(a,count) {
    const node = document.createElement('button');
    node.className = 'row';
    const title = document.createElement('span');
    title.innerHTML = '<strong></strong><small></small>';
    title.firstChild.textContent = count ? (favorites.has(a.family)?'★ ':'')+a.species+' · '+count : a.name;
    title.lastChild.textContent = forms[a.genes.form]+' · '+a.genes.diet+' · '+
      (a.ended ? 'Last seen on day '+a.ended : regions[waters.habitat(a.x,a.y)]);
    const gen = document.createElement('span');
    gen.className = 'last';
    gen.textContent = count ? 'Stage '+a.genes.stage : 'Gen '+a.generation;
    node.append(portrait(a).firstChild,title,gen);
    node.onclick = () => {
      if (a.ended) return journal('lineages',a);
      $('library').close(); setTool('inspect'); focus(a,true);
    };
    return node;
  }
  function familyTree(pages,a) {
    const g = a.genes;
    const group = sim.animals.filter(b=>b.family===a.family && b!==a);
    pages.innerHTML = `
      <div class="kicker"></div>
      <div class="history"></div>
      <div class="generations"></div>
      <p></p>
      <h3>Inherited traits</h3>
      <div class="compare"></div>`;
    const title = pages.querySelector('.kicker');
    title.textContent = a.species+' · '+(a.ended ? 'Extinct on day '+a.ended : 'Adult forms')+' · '+g.diet;
    const history = pages.querySelector('.history'), switcher = pages.querySelector('.generations');
    const bars = pages.querySelector('.compare');
    function compare(ancestor) {
      exhibits = [];
      history.replaceChildren();
      if (ancestor) history.append(portrait(ancestor,true));
      history.append(portrait(a,true));
      for (const b of switcher.querySelectorAll('button')) {
        b.setAttribute('aria-pressed',Number(b.value)===ancestor.generation);
      }
      bars.replaceChildren();
      for (const [key,label] of Object.entries(traits)) {
        const n = Math.round(phenotype(g)[key]*100);
        const before = ancestor ? Math.round(phenotype(ancestor.genes)[key]*100) : null;
        const item = document.createElement('div');
        item.innerHTML = '<span>'+label+'<b>'+(before==null?'':before+' → ')+n+'</b></span><i style="--value:'+n+'%"></i>';
        if (before!=null) item.querySelector('i').style.setProperty('--before',before+'%');
        bars.append(item);
      }
    }
    if (a.history.length) {
      switcher.append('Compare with');
      for (const ancestor of a.history) {
        const b = document.createElement('button');
        b.value = ancestor.generation;
        b.textContent = 'G'+ancestor.generation;
        b.title = ancestor.name;
        b.onclick = () => compare(ancestor);
        switcher.append(b);
      }
    }
    compare(a.history[0]);
    const home = regions[MossEcology.homes[g.form]];
    let note = a.name+(a.ended ? ' could sense farther and used' : ' can sense farther and uses')+' less energy in '+home;
    if (g.legacy!=null && g.stage>=4) {
      const part = ['fanned tail','wings','gills','tentacles','horns'][g.legacy];
      note += ' and '+regions[MossEcology.homes[g.legacy]]+' thanks to inherited '+forms[g.legacy].toLowerCase()+' '+part;
    }
    if (g.organs) note += '. Adaptations include '+g.organs.map(o=>organName(o)+' ('+organBenefits[o.slot]+')').join(', ');
    pages.querySelector('p').textContent = note+'.'+(a.generation>a.history.length+1?' Only selected generations are shown.':'');
    if (group.length) {
      pages.insertAdjacentHTML('beforeend','<h3>Living relatives</h3>');
      pages.append(...group.sort((a,b)=>b.generation-a.generation).map(b=>livingRow(b)));
    }
  }
  function journal(tab,individual) {
    const pages = $('pages');
    exhibits = [];
    pages.replaceChildren();
    for (const b of $$('[data-tab]')) b.setAttribute('aria-pressed',b.dataset.tab===tab);
    if (individual) familyTree(pages,individual);
    else if (tab === 'lineages') {
      const sorted = [...sim.animals].sort((a,b)=>favorites.has(b.family)-favorites.has(a.family) ||
        b.genes.stage-a.genes.stage || b.generation-a.generation);
      const families = new Map();
      for (const a of sorted) {
        if (!families.has(a.family)) families.set(a.family,{animal:a,count:0});
        families.get(a.family).count++;
      }
      pages.innerHTML = '<h2>'+families.size+' living families</h2><p>Starred families come first. Each row shows how many are alive. Choose a family to follow its most developed member.</p>';
      for (const {animal,count} of families.values()) {
        if (favorites.has(animal.family)) pages.append(livingRow(animal,count));
      }
      const archived = [...favorites.values()].filter(a=>a?.ended);
      if (archived.length) {
        pages.insertAdjacentHTML('beforeend','<h3>Extinct starred families</h3>');
        for (const a of archived) {
          const row = livingRow(a);
          row.querySelector('strong').textContent = '★ '+a.species;
          pages.append(row);
        }
        if (families.size > favorites.size - archived.length) pages.insertAdjacentHTML('beforeend','<h3>Other living families</h3>');
      }
      for (const {animal,count} of families.values()) {
        if (!favorites.has(animal.family)) pages.append(livingRow(animal,count));
      }
    } else if (tab === 'events') {
      pages.innerHTML = '<h2>Field notes</h2><p>Recent changes across all five waters. Pick a living creature to find it.</p>';
      if (!sim.events.length) pages.insertAdjacentHTML('beforeend','<p>The founding shoal has arrived. New forms and changes in diet will appear here.</p>');
      for (const event of sim.events) {
        const a = sim.animals.find(b=>b.id===event.id);
        const row = document.createElement(a ? 'button':'div');
        row.className = 'row';
        const time = document.createElement('time');
        time.textContent = 'Day '+(1+Math.floor(event.time/20))+(a ? ' ↗' : '');
        row.append(event.text,time);
        if (a) row.onclick = () => { $('library').close(); setTool('inspect'); focus(a,true); };
        pages.append(row);
      }
    } else {
      pages.innerHTML = `
        <h2>A world in motion</h2>
        <p>Star a family to mark its relatives in gold. <b>Lineages</b> keeps the last member’s record even if the family dies out. Choose <b>Follow line</b> to follow each newborn, then pause and open <b>View lineage</b> to compare generations.</p>
        <h3>Reading the ripples</h3>
        <p>Gold sparks mark a birth. Coral sparks flow from prey to the hunter that caught it. Blue motes rise when a swimmer dies of old age or hunger. The remains feed scavengers.</p>
        <h3>Who survives?</h3>
        <p><b>Grazers</b> eat green algae. <b>Hunters</b> chase smaller swimmers. <b>Scavengers</b> thrive on remains. A well-fed adult can bud in uncrowded water. Each offspring inherits a variation of its parent’s body and instincts.</p>
        <p>Swimmers school to conserve energy. An orange pulse warns neighbors of an approaching hunter. A green trail marks a gift of food. The donor gives up 15 energy so a hungry companion can keep swimming.</p>
        <h3>Beyond stage five</h3>
        <p>Most young closely resemble their parents. A new stage can add a shell, limbs, a tail or a sensory crown. Once all four have appeared, descendants change one part at a time. Fins improve turning, tails add speed and armor slows a swimmer but can foil a strike. Mass and sharper senses need more food.</p>
        <h3>Find shelter</h3>
        <p>Islands block movement and sight. Caves stop attacks. Among roots, logs and coral a hunter has to get close to spot prey, and its strike is more likely to miss. Inspect the water to check the local bloom or tap a shelter to see its effect.</p>
        <p>Blooms shift every five days. Animals sense farther and spend less energy in their home waters. Choose a region below to visit.</p>
        <div id="regions"></div>
        <h3>Shape the wetland</h3>
        <p><b>Feed</b> drops golden spores for every diet. <b>Rain</b> encourages local blooms. <b>Seed life</b> adds a new founding swimmer. <b>Mutate</b> creates a child one stage ahead. Its parent stays alive.</p>
        <h3>Explore</h3>
        <p>Drag or use the arrow keys to move. Pinch or scroll to zoom. Tap the map to travel or its label to see the whole wetland. The fish count includes every region. Gen shows the highest living generation.</p>
        <p><b>Space</b> pauses · <b>1–5</b> choose tools · <b>N</b> finds a swimmer · <b>M</b> toggles the map · <b>Home</b> returns to the lagoon · <b>Esc</b> cancels.</p>`;
      regions.forEach((name,i)=>{
        const visit = document.createElement('button');
        visit.className = 'row';
        visit.innerHTML = '<span><strong>'+name+' · '+forms[MossEcology.homes.indexOf(i)]+
          '</strong><small>'+biomeEffects[i]+'</small></span><span class="last">Visit ↗</span>';
        visit.onclick = () => {
          $('library').close();
          setTool('inspect');
          select(null);
          const target = waters.terrain.shelters.find(s=>waters.habitat(s.x,s.y)===i) ||
            waters.terrain.water(...waters.sites[i]);
          camera = {x:target.x,y:target.y,z:homeZoom()};
          constrain();
          say(name+' · '+biomeEffects[i],4);
          if (target.r) pulse(target,target.r);
        };
        $('regions').append(visit);
      });
    }
    if (!$('library').open) $('library').showModal();
    $('library').scrollTop = 0;
  }
  function settings() {
    $('seed').value = seed;
    $('persistence').textContent = explicitSeed ? 'This seeded visit is temporary. Open Mosslight without a seed to resume your saved wetland.' :
      savedOK ? 'This browser saves the wetland automatically. Time stops while you’re away.' :
      'This browser could not save the wetland. Progress is temporary.';
    $('settings').showModal();
  }
  $('world-form').onsubmit = e => {
    e.preventDefault();
    const next = $('seed').value.trim().toUpperCase();
    if (!next) return $('seed').focus();
    $('settings').close();
    grow(next);
    setSpeed(1); save(); say('New world · '+seed);
  };
  $('shuffle').onclick = () => { $('seed').value = 'MOSS-'+Math.floor(100000+Math.random()*900000); };
  $('settingsBtn').onclick = settings;
  $('journal').onclick = () => journal('guide');
  $('population').onclick = () => journal('lineages');
  $('generations').onclick = () => {
    const latest = sim.animals.reduce((a,b)=>!a || b.generation>a.generation ? b:a,null);
    if (latest) { setTool('inspect'); focus(latest,true); }
  };
  $('ancestry').onclick = () => journal('lineages',selected);
  $('kin').onclick = $('ancestry').onclick;
  $('deselect').onclick = () => select(null);
  $('favorite').onclick = () => {
    const {family,species} = selected;
    if (favorites.delete(family)) say(species+' unstarred');
    else {
      favorites.set(family,null);
      say(species+' marked in gold · Find this family in Lineages');
    }
    updateUI();
    save();
  };
  $('track').onclick = () => {
    if (following) { following = false; updateRecord(); }
    else { focus(selected); say('Following the next offspring'); }
  };
  for (const b of $$('[data-tab]')) b.onclick = () => journal(b.dataset.tab);
  for (const d of $$('dialog')) {
    d.querySelector('.close').onclick = () => d.close();
    d.addEventListener('click',e=>{
      const r = d.getBoundingClientRect();
      if (e.target===d && (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)) d.close();
    });
  }
  if (!document.fullscreenEnabled) $('fullscreen').hidden = true;
  $('fullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { say('Full screen unavailable'); }
  };

  function setTool(tool) {
    action = tool;
    for (const b of $$('[data-tool]')) b.setAttribute('aria-pressed',b.dataset.tool===tool);
    hintExpiry = 0;
    updateHint();
    canvas.style.cursor = tool === 'inspect' ? 'grab':'crosshair';
  }
  function pulse(p,r) {
    wake.push({x:p.x,y:p.y,r,time:performance.now()});
  }
  function closest(p) {
    let found = null, best = Infinity;
    for (const a of sim.animals) {
      const dx = p.x-a.x, dy = p.y-a.y;
      const along = (dx*Math.cos(a.angle)+dy*Math.sin(a.angle))/a.size;
      const across = (dy*Math.cos(a.angle)-dx*Math.sin(a.angle))/a.size;
      const breadth = a.genes.form === 1 ? .52 : a.genes.form === 2 ? .37 : .26;
      const d = Math.hypot((along+.046)/.57,across/breadth);
      if ((d<1 || Math.hypot(dx,dy)*camera.z < 15) && d < best) {found=a; best=d;}
    }
    return found;
  }
  function hover() {
    const p = pointer && !isAtlas() ? worldAt(pointer.x,pointer.y) : null;
    hovered = p && (action==='inspect' || action==='bud') ? closest(p) : null;
    const cover = p && action==='inspect' && !hovered && waters.terrain.shelter(p.x,p.y);
    const tag = $('hover');
    tag.hidden = !cover && (!hovered || hovered === selected);
    if (!tag.hidden) {
      tag.textContent = cover ? coverNames[cover.kind]+' · Shelter' :
        hovered.species+' · '+hovered.name+' · Stage '+hovered.genes.stage;
      tag.style.left = clamp(pointer.x+14,4,w-tag.offsetWidth-4)+'px';
      tag.style.top = Math.max(4,pointer.y-42)+'px';
    }
    canvas.style.cursor = hovered || cover ? 'pointer' : action==='inspect' ? 'grab' : 'crosshair';
  }
  function inspectPlace(p) {
    const region = waters.habitat(p.x,p.y);
    if (waters.terrain.land(p.x,p.y)) return say(regions[region]+' · Land blocks swimming and sight');
    const cover = waters.terrain.shelter(p.x,p.y);
    if (cover) {
      pulse(cover,cover.r);
      say(coverNames[cover.kind]+(cover.kind==='cave' ? ' · Safe from attacks inside' :
        ' · Hides prey at a distance and helps them escape'),4);
      return;
    }
    pulse(p,30);
    const growth = MossEcology.fertility[sim.season][region];
    const bloom = growth>=.85 ? 'Peak bloom' : growth>=.65 ? 'Steady bloom' : 'Sparse bloom';
    say(regions[region]+' · '+bloom+' · '+biomeEffects[region],4);
  }
  function applyAt(p,a=closest(p)) {
    if (p.x<0 || p.y<0 || p.x>W || p.y>H) return;
    if (isAtlas() && action==='inspect') {
      camera = {...p,z:homeZoom()};
      constrain();
      return;
    }
    if (action==='inspect') {
      select(a);
      if (a) chime(2);
      else inspectPlace(p);
      return;
    }
    if (action!=='bud' && waters.terrain.land(p.x,p.y)) return say('Choose open water or a sheltered cove');
    if (action==='bud' || action==='seedLife') {
      if (action==='bud' && !a) return say('Choose a swimmer to mutate');
      const child = action==='bud' ? sim.bud(a) : sim.seedLife(p.x,p.y);
      if (!child) return say('The wetland is full. Wait for space to open.');
      const mutation = action==='bud';
      setTool('inspect');
      select(child,following);
      say(mutation ? child.name+' · '+change(child) : child.name+' started a new family');
    } else {
      sim[action](p.x,p.y);
      pulse(p,action==='rain'?280:120);
      chime(action==='rain'?0:3);
    }
    updateUI();
  }
  function setPause(value) {
    paused = value;
    $('pauseBtn').innerHTML = icon(value?'play':'pause');
    $('pauseBtn').title = value?'Resume (Space)':'Pause (Space)';
    $('pauseBtn').setAttribute('aria-pressed',value);
    $('pauseBtn').setAttribute('aria-label',value?'Resume simulation':'Pause simulation');
    updateHint();
  }
  function setSpeed(value) {
    speed = value;
    for (const b of $$('[data-speed]')) b.setAttribute('aria-pressed',Number(b.dataset.speed)===value);
    setPause(false);
  }
  for (const b of $$('[data-tool]')) {
    b.onclick = () => {
      const tool = b.dataset.tool;
      toolTip = '';
      setTool(tool===action?'inspect':tool);
      if (tool==='inspect') say(descriptions.inspect);
    };
    b.onpointerenter = e => { if (e.pointerType==='mouse') { toolTip=descriptions[b.dataset.tool]; updateHint(); } };
    b.onpointerleave = () => { toolTip=''; updateHint(); };
  }
  for (const b of $$('[data-speed]')) b.onclick = () => setSpeed(Number(b.dataset.speed));
  $('pauseBtn').onclick = () => setPause(!paused);
  $('in').onclick = () => zoomAt(1.38);
  $('out').onclick = () => zoomAt(1/1.38);
  $('home').onclick = home;
  $('overview').onclick = toggleOverview;
  function mapTravel(e) {
    following = false;
    const r = map.getBoundingClientRect();
    camera.x = (e.clientX-r.left)*W/r.width; camera.y = (e.clientY-r.top)*H/r.height;
    if (isAtlas()) camera.z = homeZoom();
    constrain();
    drawMap();
  }
  map.onpointerdown = e => {map.setPointerCapture(e.pointerId); mapTravel(e);};
  map.onpointermove = e => {if (map.hasPointerCapture(e.pointerId)) mapTravel(e);};
  canvas.addEventListener('wheel',e => {
    e.preventDefault();
    following = false;
    const amount = e.deltaY*(e.deltaMode===1 ? 20 : 1)*(e.ctrlKey ? .008 : .0017);
    zoomAt(Math.exp(clamp(-amount,-.45,.45)),e.clientX,e.clientY);
  },{passive:false});
  let dragged = false, start;
  const position = e => ({x:e.clientX,y:e.clientY});
  canvas.onpointerdown = e => {
    if (e.button!==0) return;
    canvas.setPointerCapture(e.pointerId);
    start = position(e);
    pointers.set(e.pointerId,start);
    dragged = pointers.size>1;
    hovered = pointer = null; $('hover').hidden = true;
  };
  canvas.onpointermove = e => {
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType!=='touch') { pointer=position(e); hover(); }
      return;
    }
    const before = pointers.get(e.pointerId), after = position(e);
    if (!dragged && Math.hypot(after.x-start.x,after.y-start.y)<5) return;
    dragged = true; following = false;
    const other = Array.from(pointers.values()).find(p=>p!==before);
    if (other) {
      const distance = a => Math.max(1,Math.hypot(a.x-other.x,a.y-other.y));
      zoomAt(distance(after)/distance(before),(before.x+other.x)/2,(before.y+other.y)/2);
    }
    const divisor = (other ? 2 : 1)*camera.z;
    camera.x -= (after.x-before.x)/divisor;
    camera.y -= (after.y-before.y)/divisor;
    pointers.set(e.pointerId,after);
    constrain();
  };
  canvas.onpointerup = e => {
    if (!pointers.delete(e.pointerId)) return;
    if (!dragged) applyAt(worldAt(e.clientX,e.clientY));
  };
  canvas.onlostpointercapture = canvas.onpointercancel = e => {pointers.delete(e.pointerId);};
  canvas.onpointerleave = () => {pointer=null;hover();};
  addEventListener('keydown',e=>{
    if (modal() || e.ctrlKey || e.altKey || e.metaKey) return;
    const key = e.key.toLowerCase();
    if (key.startsWith('arrow')) {keys.add(key); e.preventDefault(); return;}
    if (e.repeat) return;
    if (key===' ') { e.preventDefault(); setPause(!paused); }
    if (key==='escape') {setTool('inspect'); select(null);}
    if (key==='m') toggleOverview();
    if (key==='r') settings();
    if (key==='j' || key==='?') journal('guide');
    if (key==='home') home();
    if (key==='+' || key==='=') zoomAt(1.38);
    if (key==='-') zoomAt(1/1.38);
    if (key==='n' && sim.animals.length) focus(sim.animals[(sim.animals.indexOf(selected)+1)%sim.animals.length],true);
    if (/^[1-5]$/.test(key)) {
      setTool(Object.keys(descriptions)[+key-1]);
      canvas.focus();
    }
    if (key==='enter' && e.target===canvas) {
      const p = selected || camera;
      applyAt({x:p.x,y:p.y}, selected || closest(p));
    }
  });
  addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
  addEventListener('blur',()=>keys.clear());
  addEventListener('resize',resize);
  addEventListener('pagehide',save);
  document.addEventListener('visibilitychange',()=>{lastFrame=0; if (document.hidden) save();});
  setInterval(()=>{ if (!frozen()) save(); },15000);

  function advance(n) {
    for (let i=0;i<n;i++) {
      if (i===n-1) {
        const v = view();
        prev.clear();
        for (const a of sim.animals) {
          if (a.x>=v.left-220 && a.x<=v.right+220 && a.y>=v.top-220 && a.y<=v.bottom+220)
            prev.set(a.id,{x:a.x,y:a.y,angle:a.angle});
        }
      }
      sim.step();
      inheritFocus();
    }
  }
  function frame(timestamp) {
    const dt = lastFrame ? Math.min(.1,(timestamp-lastFrame)/1000) : 0;
    lastFrame = now = timestamp;
    if (!frozen()) {
      accumulator += dt*speed;
      const steps = Math.floor(accumulator/sim.dt);
      accumulator -= steps*sim.dt;
      advance(steps);
      clock += dt*Math.min(speed,3);
      if (sound && timestamp>chimeAt) {
        chime(Math.floor(Math.random()*7),2.8,.019); chimeAt = timestamp+1450+Math.random()*2750;
      }
    }
    if (modal()) {
      // Pause the food web while the journal poses its recorded genomes.
      if (!reduced && $('library').open) for (const {tile,a} of exhibits) paintPortrait(tile,a,now/1400);
      requestAnimationFrame(frame);
      return;
    }
    if (keys.size) {
      following = false;
      camera.x += (keys.has('arrowright')-keys.has('arrowleft'))*dt*500/camera.z;
      camera.y += (keys.has('arrowdown')-keys.has('arrowup'))*dt*500/camera.z;
    }
    if (following && selected) {
      const ease = reduced ? 1 : 1-Math.exp(-dt*6);
      camera.x += (selected.x-camera.x)*ease;
      camera.y += (selected.y-camera.y+recordOffset())*ease;
    }
    constrain();
    if (!paused) effectTime += dt;
    moments = moments.filter(m=>effectTime-m.start<m.duration && (!m.birth || m.animal.energy>0));
    wake = wake.filter(p=>now-p.time<950);
    draw();
    if (timestamp-lastUI>115) { updateUI(); lastUI=timestamp; }
    requestAnimationFrame(frame);
  }
  resize();
  restore();
  // Keep the arcade's seed and fixed-step inspection hooks usable without rendering dependencies.
  const snapshot = () => JSON.parse(JSON.stringify({seed,tick:sim.tick,day:sim.day,season:sim.season,
    food:sim.food.length,creatures:sim.animals,events:sim.events,camera,selected:selected?.id,following}));
  window.__MOSSLIGHT__ = {
    ready:true, get seed(){return seed;}, get tick(){return sim.tick;}, get population(){return sim.animals.length;},
    get paused(){return paused;}, pause(value=true){setPause(!!value);},
    step(n=1){advance(clamp(Math.floor(n),0,50000)); clock=sim.time; updateUI(); return snapshot();},
    regenerate(s){grow(s); return snapshot();}, snapshot,
    genomeSignature(){return JSON.stringify(sim.animals.map(a=>a.genes));},
    selectFirst(){select(sim.animals[0]); return selected?.name;},
    scatterAt(x=W/2,y=H/2){sim.scatter(x,y);return sim.food.length;},
    rainAt(x=W/2,y=H/2){sim.rain(x,y);return sim.rains.length;},
    budSelected(){const child=sim.bud(selected); if (child) select(child); return !!child;}
  };
  requestAnimationFrame(frame);
})();
