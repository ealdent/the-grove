// The carpet: pile you can see between, dirt you can take out of it, and nap that remembers which way you went.
import * as T from 'three';
import { clamp, lerp, sstep, fbm2, noise2, rng } from './util.js';
import { newFrame } from './track.js';
import { join } from './houses/index.js';

const ROWS = 4, AW = 4096, AH = 2048, TM = 4.4; // atlas: 4 rows of track, each +-TM metres wide
const CELL = 0.1, NT = Math.round(2 * TM / CELL);

export class DirtMap {
  constructor(track, renderer) {
    this.track = track; this.rowLen = track.length / ROWS; this.r = renderer;
    this.ns = Math.ceil(track.length / CELL) + 1; this.g = new Float32Array(this.ns * NT); this.stain = new Float32Array(this.ns * NT); this.total = 0;
    this.rt = new T.WebGLRenderTarget(AW, AH, { depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, wrapS: T.ClampToEdgeWrapping });
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.max = 96;
    const G = this.geo = new T.BufferGeometry(); G.setAttribute('position', new T.BufferAttribute(new Float32Array(this.max * 12), 3).setUsage(T.DynamicDrawUsage)); G.setAttribute('loc', new T.BufferAttribute(new Float32Array(this.max * 8), 2).setUsage(T.DynamicDrawUsage)); G.setAttribute('pay', new T.BufferAttribute(new Float32Array(this.max * 16), 4).setUsage(T.DynamicDrawUsage));
    const id = []; for (let i = 0; i < this.max; i++) id.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); G.setIndex(id);
    this.mat = new T.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, side: T.DoubleSide,
      vertexShader: 'attribute vec2 loc;attribute vec4 pay;varying vec2 l;varying vec4 p;void main(){l=loc;p=pay;gl_Position=vec4(position,1.);}',
      fragmentShader: 'varying vec2 l;varying vec4 p;void main(){float e=smoothstep(1.,.86,abs(l.x));gl_FragColor=vec4(p.rgb,p.a*e);}' });
    this.scene = new T.Scene(); this.mesh = new T.Mesh(G, this.mat); this.mesh.frustumCulled = false; this.scene.add(this.mesh); this.k = 0;
  }
  idx(s, t) { const i = clamp(Math.floor(s / CELL), 0, this.ns - 1), j = clamp(Math.floor((t + TM) / CELL), 0, NT - 1); return i * NT + j; }
  at(s, t) { return this.g[this.idx(s, t)]; }
  // fill(s,t) -> [grime 0..1, stain 0..1]
  seed(fill) { let tot = 0; for (let i = 0; i < this.ns; i++) { const s = (i + .5) * CELL, w = this.track.halfWidth(s); for (let j = 0; j < NT; j++) { const t = (j + .5) * CELL - TM, k = i * NT + j; if (Math.abs(t) > w) { this.g[k] = 0; continue; } const [a, b] = fill(s, t, w); this.g[k] = clamp(a); this.stain[k] = clamp(b); tot += this.g[k]; } } this.total = tot * CELL * CELL; this.upload(); }
  upload() { const D = new Uint8Array(this.ns * NT * 4); for (let k = 0; k < this.g.length; k++) { D[k * 4] = this.g[k] * 255; D[k * 4 + 1] = this.stain[k] * 255; D[k * 4 + 3] = 255; }
    const tex = new T.DataTexture(D, NT, this.ns, T.RGBAFormat); tex.minFilter = tex.magFilter = T.LinearFilter; tex.needsUpdate = true;
    const m = new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { d: { value: tex }, L: { value: this.track.length }, RL: { value: this.rowLen } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 v;uniform sampler2D d;uniform float L,RL;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){float row=floor(v.y*${ROWS}.);float s=(row+v.x)*RL;float t=(fract(v.y*${ROWS}.)*2.-1.)*${TM.toFixed(1)};vec4 c=texture2D(d,vec2((t+${TM.toFixed(1)})/${(NT * CELL).toFixed(2)},s/${(this.ns * CELL).toFixed(2)}));
      float f=n(vec2(s,t)*9.)*.5+n(vec2(s,t)*23.)*.3+n(vec2(s,t)*61.)*.2;float g=smoothstep(.12,.62,c.r+ (f-.5)*.55)*min(1.,c.r*1.5+.15);float st=smoothstep(.35,.55,c.g+(f-.5)*.35);gl_FragColor=vec4(g*step(.02,c.r),.5+(n(vec2(s*.7,t*1.3))-.5)*.5,st,1.);}` });
    const q = new T.FullScreenQuad(m), old = this.r.getRenderTarget(); this.r.setRenderTarget(this.rt); q.render(this.r); this.r.setRenderTarget(old); q.dispose(); m.dispose(); tex.dispose(); }
  _quad(pts, c, a) { // pts: 4 of [s,t,localx]
    const row0 = Math.floor(Math.min(...pts.map(p => p[0])) / this.rowLen), row1 = Math.floor(Math.max(...pts.map(p => p[0])) / this.rowLen); const P = this.geo.attributes.position.array, L = this.geo.attributes.loc.array, Y = this.geo.attributes.pay.array;
    for (let r = Math.max(0, row0); r <= Math.min(ROWS - 1, row1); r++) { if (this.k >= this.max) return; const o = this.k++; pts.forEach((p, i) => { const u = p[0] / this.rowLen - r, v = (r + clamp((p[1] / TM + 1) / 2, .002, .998)) / ROWS; P[o * 12 + i * 3] = u * 2 - 1; P[o * 12 + i * 3 + 1] = v * 2 - 1; P[o * 12 + i * 3 + 2] = 0; L[o * 8 + i * 2] = p[2]; L[o * 8 + i * 2 + 1] = 0; Y.set([c[0], c[1], c[2], a], o * 16 + i * 4); }); } }
  // sweep a head of width 2*hw from (s0,t0) to (s1,t1); power 0..1. Returns square metres of grime lifted.
  clean(s0, t0, s1, t1, psi, hw, power, nap) {
    const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / CELL)); let got = 0; const c = Math.cos(psi), sn = Math.sin(psi); power = 1 - (1 - power) ** clamp(Math.hypot(s1 - s0, t1 - t0) / n / .0625, .02, 4); // per metre, not per frame
    for (let i = 1; i <= n; i++) { const s = lerp(s0, s1, i / n), t = lerp(t0, t1, i / n); for (let x = -hw + CELL / 2; x < hw; x += CELL) { const k = this.idx(s - x * sn, t + x * c), v = this.g[k]; if (v > .01) { const take = v * power; this.g[k] = v - take; got += take; } } }
    const ex = .05, a = [s0 - ex * c, t0 - ex * sn], b = [s1 + ex * c, t1 + ex * sn]; this._quad([[a[0] + hw * sn, a[1] - hw * c, -1], [b[0] + hw * sn, b[1] - hw * c, -1], [b[0] - hw * sn, b[1] + hw * c, 1], [a[0] - hw * sn, a[1] + hw * c, 1]], [0, nap, 0], power); return got * CELL * CELL; }
  soil(s, t, r, amt) { const x = r; for (let ds = -r; ds < r; ds += CELL) for (let dt = -r; dt < r; dt += CELL) if (ds * ds + dt * dt < r * r) { const k = this.idx(s + ds, t + dt); this.g[k] = Math.min(1, this.g[k] + amt); } this._quad([[s - x, t - x, 0], [s + x, t - x, 0], [s + x, t + x, 0], [s - x, t + x, 0]], [1, .5, 0], amt * .8); }
  flush() { if (!this.k) return; const G = this.geo; for (const n of ['position', 'loc', 'pay']) { const A = G.attributes[n]; A.clearUpdateRanges(); A.addUpdateRange(0, this.k * 4 * A.itemSize); A.needsUpdate = true; } G.setDrawRange(0, this.k * 6);
    const old = this.r.getRenderTarget(), ac = this.r.autoClear; this.r.autoClear = false; this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.cam); this.r.setRenderTarget(old); this.r.autoClear = ac; this.k = 0; }
  dispose() { this.rt.dispose(); this.geo.dispose(); this.mat.dispose(); }
}

const hex = c => new T.Color(c);
export function carpetMaterial(def, tex, dirt) {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: .7 });
  const U = { uPile: { value: tex.pile }, uPat: { value: tex.pattern }, uMask: { value: dirt.rt.texture }, uTile: { value: def.tile }, uDepth: { value: def.depth }, uPS: { value: new T.Vector2(1 / def.rep[0], 1 / def.rep[1]) }, uRow: { value: new T.Vector2(1 / dirt.rowLen, 1 / TM) }, uDust: { value: hex(def.dust) }, uStain: { value: hex(def.stain) }, uGlow: { value: def.glow || 0 }, uSun: { value: new T.Vector3(0, 1, 0) }, uTime: { value: 0 }, uQ: { value: 1 }, uTexel: { value: tex.pile.image?.width || 1024 }, uSat: { value: def.sat ?? 1 }, uSp: { value: Array.from({ length: 4 }, () => new T.Vector4(-99, 0, 0, 0)) }, uSpC: { value: Array.from({ length: 4 }, () => new T.Color()) } };
  m.userData.U = U; m.userData.noCast = true;
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aT;attribute vec3 aR;varying vec2 vST;varying vec3 vTv,vRv,vNv;varying vec3 vSunT;uniform vec3 uSun;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvST=uv;vTv=(viewMatrix*vec4(aT,0.)).xyz;vRv=(viewMatrix*vec4(aR,0.)).xyz;vNv=normalize((viewMatrix*vec4(normal,0.)).xyz);vSunT=vec3(dot(uSun,aT),dot(uSun,aR),dot(uSun,normal));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vST;varying vec3 vTv,vRv,vNv;varying vec3 vSunT;uniform sampler2D uPile,uPat,uMask;uniform float uTile,uDepth,uGlow,uTime,uQ,uSat,uTexel;uniform vec2 uPS,uRow;uniform vec3 uDust,uStain;uniform mat4 projectionMatrix;uniform vec4 uSp[4];uniform vec3 uSpC[4];
      vec3 cbN;float cbAO,cbG,cbW;vec3 cbE;
      float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      vec4 maskAt(vec2 st){float x=st.x*uRow.x;float r=clamp(floor(x),0.,${ROWS - 1}.);return texture2D(uMask,vec2(clamp(x-r,.0002,.9998),(r+clamp((st.y*uRow.y+1.)*.5,.003,.997))/${ROWS}.));}`)
      .replace('#include <map_fragment>', `
      vec3 tT=normalize(vTv),tR=normalize(vRv),tN=normalize(vNv);vec3 Vv=normalize(vViewPosition);float dist=length(vViewPosition);
      vec3 vt=vec3(dot(Vv,tT),dot(Vv,tR),dot(Vv,tN));
      vec2 uv0=vST/uTile;vec2 gx=dFdx(uv0),gy=dFdy(uv0);float near=1.-smoothstep(2.6,6.5,dist);float dep=uDepth*near;
      vec2 dir=-vt.xy/max(vt.z,.09)*dep/uTile;float N=floor(mix(34.,12.,clamp(vt.z*1.6,0.,1.))*uQ);float st=1./N,lay=1.;vec2 cur=uv0;float lod=log2(max(sqrt(length(gx)*length(gy))*uTexel,1.));
      // walk down into the pile on plain height reads, close in on the strand, then read its colour properly once
      if(near>.01){float h=textureLod(uPile,cur,lod).b,was=h;for(int i=0;i<36;i++){if(h>=lay||float(i)>=N)break;lay-=st;cur+=dir*st;was=h;h=textureLod(uPile,cur,lod).b;}
        if(lay<1.){float a=st,ha=lay+st-was,hb=h-lay;for(int i=0;i<3;i++){float f=clamp(hb/max(ha+hb,1e-4),.1,.9);if(i==1)f=.5;vec2 mc=cur-dir*a*f;float ml=lay+a*f,mh=textureLod(uPile,mc,lod).b-ml;if(mh>=0.){cur=mc;lay=ml;a*=1.-f;hb=mh;}else{a*=f;ha=-mh;}}}}
      vec4 px=textureGrad(uPile,cur,gx,gy);float H=px.b;vec2 stp=cur*uTile;vec4 mk=maskAt(stp);float grime=mk.r;float nap=mk.g*2.-1.;
      vec4 pat=texture2D(uPat,(stp+(px.a-.5)*.012)*uPS+vec2(0.,.5));vec3 col=pat.rgb*pat.rgb;
      float tone=mix(px.a,.55,smoothstep(3.,10.,dist));col*=.62+.78*tone;
      float lum=dot(col,vec3(.3,.59,.11));col=mix(vec3(lum),col,uSat);
      // clean carpet is brushed: it lights up when the nap leans away from you
      col*=1.+nap*(1.-grime)*.34*clamp(vt.x*1.6,-1.,1.)*-1.;col*=mix(1.22,1.,grime);
      // dust lies on top of the pile and greys everything it touches
      float cover=grime*smoothstep(.02,.72,H+grime*.55);vec3 dustc=uDust*(.55+.75*tone);col=mix(col,mix(dustc,col*uDust*1.6,.35),cover*.9);
      col=mix(col,uStain*(.5+.7*tone),mk.b*.82);
      // crumbs and grit too small to be worth points
      if(dist<5.){float z=1.-smoothstep(2.5,5.,dist);for(int k=0;k<2;k++){float sc=k==0?52.:96.;vec2 q=stp*sc,id=floor(q);float r=h21(id+float(k)*7.);if(r<grime*.32){vec2 o=vec2(h21(id+3.),h21(id+9.))*.5+.25;float d=length((fract(q)-o)*vec2(1.,.6+h21(id+5.)));float sp=smoothstep(.12+.17*h21(id+21.),.08+.08*h21(id+21.),d)*z;vec3 cc=mix(vec3(.26,.15,.06),vec3(.62,.5,.32),h21(id+11.)*h21(id+17.));cc=mix(cc,vec3(.05),step(.72,h21(id+13.)));col=mix(col,cc*(1.25-d*2.4)*(.5+.6*H),sp);}}}
      cbW=0.;for(int k=0;k<4;k++){vec2 d=stp-uSp[k].xy;float R=uSp[k].z;if(R>0.&&dot(d,d)<R*R*2.){float a=atan(d.y,d.x);float r=length(d)/R+.13*sin(a*3.+uSp[k].w)+.08*sin(a*5.+uSp[k].w*2.)+.05*sin(a*11.);float w=smoothstep(1.04,.97,r+(H-.5)*.07);float rim=smoothstep(1.22,1.,r)*(1.-w);col=mix(col,col*mix(vec3(1.),uSpC[k]*1.6,.8)*.8,rim*.8);col=mix(col,mix(uSpC[k]*(.5+.5*tone),col*uSpC[k]*1.4,.3),w*.94);cbW=max(cbW,w);}}
      cbAO=mix(.2,1.,smoothstep(.08,.92,H));cbAO=mix(cbAO,.9,cbW*.8);cbAO=mix(cbAO,.86,smoothstep(2.,8.,dist));
      // the pile shades itself from the sun, close up
      if(near>.05&&vSunT.z>.02){vec2 ld=vSunT.xy/max(vSunT.z,.25)*uDepth/uTile;float sh=0.;for(int i=1;i<=4;i++){float f=float(i)*.11;sh=max(sh,(textureLod(uPile,cur+ld*f,lod).b-H-f)*(1.-float(i)*.12));}cbAO*=1.-clamp(sh*2.6,0.,.6)*near;}
      diffuseColor.rgb=col*cbAO*(1.+.45*pow(1.-clamp(vt.z,0.,1.),4.));
      vec2 nxy=(px.rg*2.-1.)*mix(1.,.25,smoothstep(1.5,7.,dist));nxy*=1.-cbW*.93;cbN=normalize(tT*nxy.x+tR*nxy.y+tN*(sqrt(max(.05,1.-dot(nxy,nxy)))+.35)-tT*nap*(1.-grime)*.22);
      {float sat=max(pat.r,max(pat.g,pat.b))-min(pat.r,min(pat.g,pat.b));cbE=uGlow>0.?smoothstep(.3,.6,sat)*(1.-grime*.97)*uGlow*smoothstep(.4,.95,H)*pat.rgb*pat.rgb*(1.+.6*sin(uTime*2.4-stp.x*1.7)):vec3(0.);}cbG=grime;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(1.,.07,cbW);').replace('#include <normal_fragment_maps>', 'normal=cbN;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=cbE;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      {vec3 vp=-vViewPosition-tN*(1.-lay)*dep;float zc=projectionMatrix[2][2]*vp.z+projectionMatrix[3][2];gl_FragDepth=clamp(.5*zc/(-vp.z)+.5,0.,1.);}`); };
  return m;
}
export function carpetMesh(track, mat, parent) {
  const f = newFrame(), P = new T.Vector3(), A = new T.Vector3(), B = new T.Vector3(), N = new T.Vector3(), out = [];
  for (const z of track.zones) for (let a = z.s0; a < z.s1 - 1e-6; a += 8) { const b = Math.min(z.s1, a + 8), w = z.w; let rough = false; for (let i = Math.floor(a); i <= Math.floor(b); i++) if (track.bucket[Math.min(i, track.bucket.length - 1)].length) rough = true;
    const n = Math.max(1, Math.ceil((b - a) / (rough ? .05 : .2))), m = rough ? 40 : 12; const pos = [], nrm = [], uv = [], aT = [], aR = [], idx = [];
    for (let i = 0; i <= n; i++) { const s = lerp(a, b, i / n); track.frame(s, f); for (let j = 0; j <= m; j++) { const t = lerp(-w, w, j / m), g = rough ? track.ground(s, t) : 0; P.copy(f.P).addScaledVector(f.R, t).addScaledVector(f.U, g); pos.push(P.x, P.y, P.z);
      const gs = rough ? track.slopeS(s, t) : 0, gt = rough ? track.slopeT(s, t) : 0; A.copy(f.T).addScaledVector(f.U, gs).normalize(); B.copy(f.R).addScaledVector(f.U, gt).normalize(); N.crossVectors(B, A).normalize(); nrm.push(N.x, N.y, N.z); aT.push(A.x, A.y, A.z); aR.push(B.x, B.y, B.z); uv.push(s, t); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const k = i * (m + 1) + j; idx.push(k, k + 1, k + m + 2, k, k + m + 2, k + m + 1); }
    const G = new T.BufferGeometry(); G.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); G.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3)); G.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); G.setAttribute('aT', new T.Float32BufferAttribute(aT, 3)); G.setAttribute('aR', new T.Float32BufferAttribute(aR, 3)); G.setIndex(idx);
    const M = new T.Mesh(G, mat); M.receiveShadow = true; M.castShadow = false; M.matrixAutoUpdate = false; parent.add(M); out.push(M); }
  return out; }

// ---- carpet designs drawn in code (the florals and the play rug are pictures)
const PATTERN = join('pattern');
export function drawPattern(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d'); const R = rng(7); PATTERN[kind]?.(x, 1024, 1024);
  if (kind === 'shag') { x.fillStyle = '#c8541a'; x.fillRect(0, 0, 1024, 1024); // supergraphic runner: bands that swell into nested arches
    const cols = ['#5b2a12', '#e8a52c', '#f1e0bd', '#d9661f', '#7a3315']; for (let k = 0; k < 2; k++) for (let i = 0; i < 5; i++) { const r = 236 - i * 42; x.fillStyle = cols[i]; x.beginPath(); x.roundRect(256 + k * 512 - r, 512 - r * 1.55, r * 2, r * 3.1, r); x.fill(); }
    x.globalAlpha = .9; for (const [y, h, col] of [[24, 26, '#f1e0bd'], [62, 40, '#e8a52c'], [116, 18, '#5b2a12']]) { x.fillStyle = col; x.fillRect(0, y, 1024, h); x.fillRect(0, 1024 - y - h, 1024, h); } }
  if (kind === 'hotel') { x.fillStyle = '#5d0d17'; x.fillRect(0, 0, 1024, 1024); const S = 256; // keyholes nested in overlapping scales
    for (let j = -2; j < 10; j++) for (let i = -1; i < 5; i++) { const cx = i * S + (j & 1 ? S / 2 : 0), cy = j * 128 - 74 - S; const fan = (r, col) => { x.fillStyle = col; x.beginPath(); x.arc(cx, cy + S, r, 0, 7); x.fill(); }; fan(148, '#0d0a0c'); fan(136, '#c98a2b'); fan(128, '#2a0a10'); fan(104, '#c98a2b'); fan(98, '#7d1420'); fan(66, '#0d0a0c');
      x.fillStyle = '#e0a33d'; x.beginPath(); x.arc(cx, cy + S - 30, 15, 0, 7); x.fill(); x.beginPath(); x.moveTo(cx - 7, cy + S - 26); x.lineTo(cx + 7, cy + S - 26); x.lineTo(cx + 15, cy + S + 16); x.lineTo(cx - 15, cy + S + 16); x.fill(); } }
  if (kind === 'smart') { x.fillStyle = '#3f3c62'; x.fillRect(0, 0, 1024, 1024); // fibre optic circuit: saturated thread is what glows
    const cols = ['#ff3fa8', '#35e0ff', '#8a5bff', '#35e0ff']; x.lineWidth = 9; x.lineCap = 'round'; x.lineJoin = 'round'; for (let k = 0; k < 26; k++) { let px = R() * 1024, py = Math.round(R() * 32) * 32; x.strokeStyle = x.fillStyle = cols[k % 4]; for (const o of [[0, 0], [1024, 0], [-1024, 0], [0, 1024], [0, -1024]]) { const S = rng(k + 50); let ax = px + o[0], ay = py + o[1]; x.beginPath(); x.moveTo(ax, ay); for (let q = 0; q < 4; q++) { ax += 60 + S() * 170; x.lineTo(ax, ay); const d = (S() < .5 ? -1 : 1) * 32 * (1 + Math.floor(S() * 3)); ax += Math.abs(d); ay += d; x.lineTo(ax, ay); } x.stroke(); x.beginPath(); x.arc(ax, ay, 15, 0, 7); x.fill(); } } }
  const tex = new T.CanvasTexture(c); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.anisotropy = 8; tex.premultiplyAlpha = false; return tex; }
