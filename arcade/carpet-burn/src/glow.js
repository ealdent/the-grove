// Light the models came without: lampshades, candles, screens, jellyfish. One snippet of shader per prop, in the prop's own metres.
import * as T from 'three';
import { rng } from './util.js';
import { join } from './houses/index.js';

export const clock = { value: 0 };
const HEAD = `varying vec3 gP;uniform float gT;uniform sampler2D gA,gB;float gMatte=0.;
float gSat(vec3 c){return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));}
float gHash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float gDot(vec3 at,float r){vec3 d=(gP-at)/r;return exp(-dot(d,d));}
bool gIn(vec2 a,vec2 b,out vec2 u){u=(gP.xy-a)/(b-a);return all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)));}
`;
// b = the painted colour (may be changed), e = light given off, gMatte = 1 where the paint is not metal
const ART = k => `e+=b*smoothstep(.12,.5,gSat(b))*${k.toFixed(2)};`; // paint that likes black light
const EYES = (x, y, z, r, gap, c) => `{float f=.55+.45*smoothstep(-.2,.3,sin(gT*.9+gT*.31));e+=vec3(${c})*(gDot(vec3(${x - gap},${y},${z}),${r})+gDot(vec3(${x + gap},${y},${z}),${r}))*f;}`;
const SNIP = {
  lavalamp: `if(gP.y>.166&&gP.y<.352){float a=atan(gP.z,gP.x),f=0.;for(int i=0;i<6;i++){float k=float(i),y=.172+.172*(.5+.5*sin(gT*(.16+.05*k)+k*2.1)),d=abs(mod(a-k*2.4-sin(gT*.1+k)*.5+3.14159,6.28318)-3.14159)*.055;f+=.00042/(d*d+(gP.y-y)*(gP.y-y)*.8+.00004);}float w=smoothstep(.85,1.15,f);gMatte=1.;b=mix(vec3(.5,.22,.02),vec3(.5,.02,.01),w);e+=mix(vec3(.95,.36,.02),vec3(.8,.035,.01),w)*(1.-2.2*(gP.y-.166));}`,
  mushlamp: `if(gP.y>.14)e+=b*mix(2.1,.55,smoothstep(.15,.37,gP.y));`,
  floorlamp: `if(gP.y>.9&&length(gP.xz)>.05)e+=b*vec3(1.,.66,.42)*(gP.y<1.1?.9:mix(2.3,.8,smoothstep(1.1,1.42,gP.y)));`,
  candelabra: `if(gP.y>1.06&&b.r>.3){float y=length(gP.xz)<.09?1.35:1.26;e+=b*vec3(1.,.42,.12)*2.2*exp(-(y-gP.y)*14.);}`,
  arcadecab: `${ART(1.1)}{vec2 u;if(gP.z>.19&&gIn(vec2(-.295,1.565),vec2(.3,1.697),u)){gMatte=1.;vec3 c=texture2D(gB,u).rgb;b=c*.3;e+=c*2.4;}else if(gP.z<.12&&gP.z>-.12&&gIn(vec2(-.205,.985),vec2(.215,1.325),u)){vec3 c=texture2D(gA,u).rgb;float l=.82+.18*sin(u.y*560.);vec2 q=u*2.-1.;b=vec3(.012);e+=(c*2.6*l+vec3(.02,.03,.07))*(1.-.5*pow(length(q*.8),4.));}}`,
  tv70: `{vec2 u;if(gP.z>.1&&gSat(b)<.16&&gIn(vec2(-.168,.062),vec2(.127,.292),u)){float n=gHash(floor(gP.xy*330.)+floor(gT*20.)),r=smoothstep(.0,.16,abs(fract(u.y+gT*.13)-.5)),s=step(.5,fract(u.y*34.));vec3 c=mix(vec3(.5,.62,.75),vec3(.95),n)*(.35+.65*n)*(.7+.3*r)*(.85+.15*s);b=vec3(.02);e+=c*1.1*(1.-.6*pow(length(u*2.-1.)*.75,4.));}}`,
  hifi: `{vec2 u;if(gP.z>.16&&gIn(vec2(-.22,.252),vec2(-.095,.318),u)){float t=step(.86,fract(u.x*13.))*step(.35,u.y)+step(abs(u.x-.5-.36*sin(gT*.07)),.012)*2.;b*=.2;e+=vec3(1.,.5,.12)*(.5+1.6*t);}}`,
  aquarium: `if(gP.y>.2&&gP.y<.82&&length(gP.xz)>.09){float a=atan(gP.z,gP.x);vec3 c=mix(vec3(.006,.008,.07),vec3(.004,.07,.14),smoothstep(.2,.82,gP.y));for(int i=0;i<7;i++){float k=float(i),q=fract(k*.37+gT*(.018+.003*k)),y=mix(.14,.92,q)+.01*sin(gT*1.7+k),x=(mod(a-k*2.39-.3*sin(gT*.23+k)+3.14159,6.28318)-3.14159)*.12,p=.5+.5*sin(gT*2.2+k*1.9),w=.034+.006*p,d=gP.y-y;vec3 t=i==1||i==3||i==6?vec3(.1,.75,1.):i==4?vec3(.6,.25,1.):vec3(1.,.16,.55);float n=length(vec2(x/w,d/(.036-.008*p)));c+=t*(d>0.?smoothstep(1.,.86,n)*(.35+.9*n*n):0.);float l=smoothstep(-.16,0.,d)*step(d,0.)*smoothstep(w,w*.6,abs(x));c+=t*l*(.25+.9*smoothstep(.55,.95,sin(x*420.+sin(d*60.+gT*3.+k)*1.4)));}vec2 g=vec2(a*14.,gP.y*100.-gT*7.),q=fract(g)-.5;c+=vec3(.4,.8,1.)*step(.975,gHash(floor(g)))*smoothstep(.3,.1,length(q))*.4;gMatte=1.;b=vec3(.01);e+=c*1.7;}`,
  orbspeaker: `if(gP.y>.2){float r=length(gP.xz),a=atan(gP.z,gP.x)+gT*2.;e+=mix(vec3(.05,.5,1.),vec3(1.,.1,.8),.5+.5*sin(a))*smoothstep(.016,.004,abs(r-.082))*3.2;}`,
  serverpc: `if(gP.z<.1006){e+=b*smoothstep(.1,.42,gSat(b))*4.;e+=mix(vec3(.5,.02,.34),vec3(.02,.3,.5),smoothstep(-.17,.16,gP.x+.05*sin(gT)))*(.1+b)*.7;}`,
  robodog: `if(gP.z>.27&&gP.y>.26&&gP.y<.325&&abs(gP.x)<.075&&b.r>.45){float k=step(.06,fract(gT*.21));b=vec3(.02);e+=vec3(.1,.8,1.)*3.*(k>0.||abs(gP.y-.292)<.004?1.:0.);}`,
  bonsaidome: `if(gP.y<.02&&b.r>.3)e+=vec3(.55,1.,.8)*3.;e+=b*.35;`,
  glassart: `if(gP.y>.14){float h=gP.y*7.+atan(gP.z,gP.x);e+=(.5+.5*cos(h+gT*.6+vec3(0.,2.1,4.2)))*(.08+.5*b*b)*1.3;}`,
  gamechair: ART(1.5), cablepile: ART(1.3), sneaker: ART(1.1), energycan: ART(1.2), lounger: ART(1.1) + 'e+=b*.05;', drone: `e+=(vec3(1.,.04,.02)*gDot(vec3(-.13,.07,.1),.014)+vec3(.04,1.,.1)*gDot(vec3(.13,.07,.1),.014))*step(.5,fract(gT*.8))*6.;`,
  vrheadset: `if(gP.z>.1&&b.r<.08){float x=sin(gT*1.6)*.07;e+=vec3(.1,.7,1.)*(smoothstep(.02,.0,abs(gP.x-x))*.9+.05)*smoothstep(.012,.002,abs(gP.y-.05));}`,
  armor: EYES(.022, 1.612, .046, '.0085', .034, '5.,.25,.05'), gargoyle: EYES(-.001, .5625, .236, '.0095', .044, '4.,.55,.05'),
  doll: `{float d=min(length(gP.xy-vec2(-.0225,.374)),length(gP.xy-vec2(.0215,.374)));if(gP.z>-.02&&d<.0092){b=d<.0072?vec3(.004):vec3(.5);if(d<.0022)e+=vec3(.9);}}`,
  grandclock: `{vec2 u;if(gP.z>.07&&gIn(vec2(-.143,1.437),vec2(.143,1.706),u)){gMatte=1.;b=texture2D(gA,u).rgb;e+=b*.08;}}`,
};
// what these do to the room: height, colour, power, range, flicker
export const LIGHT = { floorlamp: [1.15, 0xffb070, 1.5, 4.2], mushlamp: [.3, 0xff8a30, .8, 2.6], lavalamp: [.28, 0xff7020, .5, 1.8], candelabra: [1.4, 0xff9a48, 2.2, 5.5, true], arcadecab: [1.25, 0x7a5cff, 1.5, 3.6], aquarium: [.55, 0xff4aa8, 1.1, 3], serverpc: [.3, 0xd040ff, .6, 2.2], tv70: [.2, 0xa8c8ff, .5, 2, true], bonsaidome: [.12, 0x90ffcc, .35, 1.4] };

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const tex = (c, px) => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.userData.keep = true; if (px) { t.magFilter = T.NearestFilter; t.minFilter = T.LinearFilter; t.generateMipmaps = false; } else t.anisotropy = 8; return t; };

// CRUMB RUNNER: a cabinet in a house full of robot vacuums plays the only game they know
const W = 112, H = 90, game = { t: -1, tex: null };
function crumbRunner() { const [c, x] = canvas(W, H), R = rng(12); game.x = x; game.R = R; game.reset = () => { game.dots = []; for (let j = 0; j < 7; j++) for (let i = 0; i < 13; i++) if (!(j & 1) || i % 4 === 0) game.dots.push([8 + i * 8, 20 + j * 10, 1]); game.p = { x: 8, y: 20, d: 1 }; }; game.reset(); game.score = 0; game.bun = [0, 1, 2].map(i => ({ x: 20 + i * 32, y: 40 + i * 20, d: i & 1 ? 1 : -1, c: ['#ff5ab0', '#ffd23a', '#7cff6a'][i] })); game.tex = tex(c, true); game.draw = () => { const { p, bun } = game; x.fillStyle = '#06061a'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#2b3cff'; for (let j = 0; j < 6; j++) for (let i = 0; i < 3; i++) x.fillRect(12 + i * 32, 24 + j * 10, 24, 2); x.fillRect(2, 13, W - 4, 1); x.fillRect(2, H - 5, W - 4, 1); x.fillRect(2, 13, 1, H - 17); x.fillRect(W - 3, 13, 1, H - 17);
    p.x += p.d * 2; if (p.x > 104 || p.x < 8) { p.x = Math.max(8, Math.min(104, p.x)); p.d *= -1; p.y += 20; if (p.y > 80) game.reset(); } let left = 0; for (const d of game.dots) { if (d[2] && Math.abs(d[0] - p.x) < 4 && Math.abs(d[1] - p.y) < 11) { d[2] = 0; game.score += 10; } if (d[2]) { left++; x.fillStyle = (d[0] + d[1]) % 48 ? '#ffe9b8' : '#ff9a3a'; x.fillRect(d[0], d[1], 2, 2); } }
    for (const b of bun) { b.x += b.d; if (b.x > 102 || b.x < 6) b.d *= -1; x.fillStyle = b.c; x.fillRect(b.x - 3, b.y - 2, 8, 6); x.fillRect(b.x - 2, b.y - 5, 2, 3); x.fillRect(b.x + 2, b.y - 5, 2, 3); x.fillStyle = '#000'; x.fillRect(b.x - 1, b.y, 1, 1); x.fillRect(b.x + 2, b.y, 1, 1); }
    x.fillStyle = '#5affff'; x.fillRect(p.x - 4, p.y - 2, 10, 6); x.fillRect(p.x - 3, p.y - 3, 8, 8); x.fillStyle = '#06061a'; x.fillRect(p.d > 0 ? p.x + 3 : p.x - 3, p.y, 2, 2);
    x.fillStyle = '#fff'; x.font = '8px Seg7, monospace'; x.textBaseline = 'top'; x.fillText(String(game.score % 1e5).padStart(5, '0'), 4, 3); x.fillStyle = '#ff5ab0'; x.fillText('1UP', W - 24, 3); game.tex.needsUpdate = true; }; game.draw(); return game.tex; }
function marquee() { const [c, x] = canvas(512, 114), g = x.createLinearGradient(0, 0, 0, 114); g.addColorStop(0, '#2a0a66'); g.addColorStop(.55, '#a01478'); g.addColorStop(1, '#ff7a2a'); x.fillStyle = g; x.fillRect(0, 0, 512, 114); x.fillStyle = 'rgba(255,255,255,.14)'; for (let i = 0; i < 9; i++) x.fillRect(0, 62 + i * i * .8, 512, 1.5); x.font = '900 62px Archivo, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = 12; x.strokeStyle = '#12042e'; x.strokeText('CRUMB RUNNER', 256, 60, 480); x.fillStyle = '#ffe24a'; x.fillText('CRUMB RUNNER', 256, 60, 480); return tex(c); }
function dial() { const [c, x] = canvas(384, 360); x.fillStyle = '#e9dfc4'; x.fillRect(0, 0, 384, 360); x.translate(192, 180); x.strokeStyle = '#a5823a'; x.lineWidth = 5; x.strokeRect(-184, -172, 368, 344); for (const a of [-1, 1]) for (const b of [-1, 1]) { x.beginPath(); x.arc(a * 158, b * 146, 15, 0, 7); x.stroke(); } x.fillStyle = '#f6efda'; x.beginPath(); x.arc(0, 0, 162, 0, 7); x.fill(); x.lineWidth = 7; x.stroke(); x.fillStyle = x.strokeStyle = '#1b140e'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 34px Georgia, serif'; ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { x.save(); x.rotate(i * Math.PI / 6); x.fillText(n, 0, -122); x.restore(); }); x.lineWidth = 3; for (let i = 0; i < 60; i++) { x.save(); x.rotate(i * Math.PI / 30); x.beginPath(); x.moveTo(0, -156); x.lineTo(0, i % 5 ? -150 : -144); x.stroke(); x.restore(); }
  const d = new Date(), m = d.getMinutes() / 60, h = (d.getHours() % 12 + m) / 12, hand = (a, l, w) => { x.save(); x.rotate(a * Math.PI * 2); x.beginPath(); x.moveTo(-w, 18); x.lineTo(-w * .7, -l * .7); x.lineTo(0, -l); x.lineTo(w * .7, -l * .7); x.lineTo(w, 18); x.fill(); x.restore(); }; hand(h, 88, 8); hand(m, 132, 5.5); x.beginPath(); x.arc(0, 0, 12, 0, 7); x.fill(); return tex(c); }
const PICS = { arcadecab: () => [crumbRunner(), marquee()], grandclock: () => [dial()] };

join('glow', SNIP); join('light', LIGHT); join('pics', PICS);
// One shader for all of them, told which it is by a number: a shader each was half a second more at the door of the smart home.
// A house opened later adds to the end, so the numbers already given out still hold.
const kinds = () => Object.keys(SNIP), every = () => kinds().map((k, i) => `if(gK==${i}){${SNIP[k]}}`).join('else ');
// wire a prop's own material once; broken pieces use a plain copy, so the light goes out
export function light(name, m) { const s = SNIP[name]; if (!s || !m || m.material.userData.lit) return m; const mat = m.material, [a, b] = PICS[name]?.() || []; mat.userData.lit = true; mat.userData.pics = [a, b];
  mat.onBeforeCompile = S => { S.uniforms.gT = clock; S.uniforms.gK = { value: kinds().indexOf(name) }; S.uniforms.gA = { value: a || null }; S.uniforms.gB = { value: b || null }; S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gP;').replace('#include <begin_vertex>', '#include <begin_vertex>\ngP=position;'); S.fragmentShader = S.fragmentShader.replace('#include <common>', '#include <common>\nuniform int gK;\n' + HEAD).replace('#include <color_fragment>', `#include <color_fragment>\nvec3 e=vec3(0.);{vec3 b=diffuseColor.rgb;${every()}diffuseColor.rgb=b;}`).replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor*=1.-gMatte;roughnessFactor=mix(roughnessFactor,.5,gMatte);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=e;'); };
  mat.customProgramCacheKey = () => 'glow' + kinds().length; mat.needsUpdate = true; return m; }
export function tick(time) { clock.value = time; if (game.tex && Math.abs(time - game.t) > .11) { game.t = time; game.draw(); } }

// five wicks, one mesh
const WICKS = [[-.157, 1.262, 0], [.172, 1.25, 0], [.005, 1.264, .172], [.005, 1.268, -.172], [.03, 1.352, -.015]]; let FL = null;
export function flames() { if (!FL) { const S = new T.SphereGeometry(1, 10, 9), P = S.attributes.position, pos = [], idx = [], ph = []; WICKS.forEach((w, k) => { for (let i = 0; i < P.count; i++) { const y = P.getY(i), r = y > 0 ? 1 - y * .82 : 1; pos.push(w[0] + P.getX(i) * .011 * r, w[1] + .012 + (y * .5 + .5) * .05, w[2] + P.getZ(i) * .011 * r); ph.push(k * 1.7, w[1]); } for (const q of S.index.array) idx.push(q + k * P.count); }); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('ph', new T.Float32BufferAttribute(ph, 2)); g.setIndex(idx); g.computeBoundingSphere(); g.userData.keep = true;
    const m = new T.MeshBasicMaterial({ color: new T.Color(1, .55, .18).multiplyScalar(7) }); m.onBeforeCompile = s => { s.uniforms.gT = clock; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float gT;attribute vec2 ph;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat h=max(0.,position.y-ph.y-.02);transformed.x+=h*.28*sin(gT*7.+ph.x*3.);transformed.z+=h*.22*sin(gT*9.3+ph.x);transformed.y+=h*.22*sin(gT*11.+ph.x*5.);'); }; FL = [g, m]; }
  const o = new T.Mesh(...FL); o.matrixAutoUpdate = false; return o; }
