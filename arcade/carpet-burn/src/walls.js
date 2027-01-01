// Things that hang on walls or are walls: slatted panelling, nursery posters, and the Smart Home's screens, which watch you.
import * as T from 'three';
import { rng } from './util.js';
import { join } from './houses/index.js';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const tex = (c, rep = false) => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; if (rep) t.wrapS = t.wrapT = T.RepeatWrapping; return t; };
export const fontsReady = () => Promise.all(['820 100px Archivo', '96px Receipt'].map(f => document.fonts.load(f).catch(() => 0)));

const PAPER = join('paper'), PICTURE = join('picture');
export function drawPaper(kind) { if (PAPER[kind]) { const [c, x] = canvas(1024, 1024); PAPER[kind](x, 1024, 1024); return tex(c, true); } // 'slat': one tile is 1.2 m wide, twelve slats
  const [c, x] = canvas(1024, 512), R = rng(5); x.fillStyle = '#07060b'; x.fillRect(0, 0, 1024, 512); const w = 1024 / 12;
  for (let i = 0; i < 12; i++) { const l = i * w + 9, r = (i + 1) * w - 9, g = x.createLinearGradient(l, 0, r, 0), k = 108 + R() * 26; const col = m => `rgb(${k * m | 0},${k * m * .95 | 0},${k * m * 1.1 | 0})`; g.addColorStop(0, col(.55)); g.addColorStop(.12, col(1.22)); g.addColorStop(.3, col(1)); g.addColorStop(.88, col(.86)); g.addColorStop(1, col(.4)); x.fillStyle = g; x.fillRect(l, 0, r - l, 512); for (let q = 0; q < 26; q++) { x.fillStyle = `rgba(${R() < .5 ? '255,240,255' : '10,0,20'},${.02 + R() * .05})`; x.fillRect(l + R() * (r - l - 3), 0, 1 + R() * 2.5, 512); } }
  return tex(c, true); }

const BLOB = (x, cx, cy, r, k, n, R) => { x.beginPath(); for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, q = r * (1 + (i % n ? (R() - .5) * k : 0)); x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fill(); };
const eyes = (x, cx, cy, d, r) => { for (const s of [-1, 1]) { x.fillStyle = '#fff'; x.beginPath(); x.arc(cx + s * d, cy, r, 0, 7); x.fill(); x.fillStyle = '#1b1a1c'; x.beginPath(); x.arc(cx + s * d + r * .2, cy + r * .2, r * .5, 0, 7); x.fill(); } };
const POST = {
  crumb: ['#f6c445', '#d4483b', (x, R) => { x.fillStyle = '#a9672c'; BLOB(x, 300, 500, 128, .34, 15, R); x.fillStyle = '#c98a45'; BLOB(x, 288, 486, 100, .3, 13, R); x.fillStyle = '#5b3212'; for (let i = 0; i < 8; i++) { x.beginPath(); x.arc(230 + R() * 130, 430 + R() * 130, 9 + R() * 9, 0, 7); x.fill(); } x.fillStyle = '#a9672c'; for (const p of [[130, 600, 20], [462, 590, 26], [420, 400, 13], [170, 420, 12]]) BLOB(x, ...p, .4, 9, R); eyes(x, 300, 476, 34, 23); }],
  dust: ['#8fc7e8', '#27447c', (x, R) => { x.strokeStyle = '#6b6672'; x.lineWidth = 5; x.lineCap = 'round'; for (let i = 0; i < 420; i++) { const a = R() * 6.3, r = Math.sqrt(R()) * 124; x.strokeStyle = ['#6b6672', '#8b8692', '#a9a5b0', '#56525c'][i & 3]; x.beginPath(); const px = 300 + Math.cos(a) * r, py = 500 + Math.sin(a) * r; x.arc(px, py, 14 + R() * 20, a, a + 1.2 + R()); x.stroke(); } eyes(x, 300, 480, 40, 27); }],
  sock: ['#f2ead8', '#1f8f6a', (x) => { x.save(); x.beginPath(); x.moveTo(236, 372); x.lineTo(356, 372); x.lineTo(356, 520); x.quadraticCurveTo(372, 556, 444, 572); x.quadraticCurveTo(486, 606, 440, 632); x.lineTo(300, 632); x.quadraticCurveTo(232, 622, 236, 540); x.closePath(); x.clip(); x.fillStyle = '#e9573f'; x.fillRect(200, 360, 320, 300); x.fillStyle = '#fff6e4'; for (let y = 410; y < 640; y += 54) x.fillRect(200, y, 320, 26); x.fillStyle = '#27447c'; x.fillRect(200, 360, 320, 34); x.beginPath(); x.arc(452, 604, 46, 0, 7); x.fill(); x.restore(); eyes(x, 292, 470, 26, 18); }],
};
export function drawPicture(kind) { if (PICTURE[kind]) { const [c, x] = canvas(600, 800); PICTURE[kind](x, 600, 800); return tex(c); } const [bg, ink, art] = POST[kind], [c, x] = canvas(600, 800), R = rng(kind.length * 31 + kind.charCodeAt(0)); x.fillStyle = bg; x.fillRect(0, 0, 600, 800); x.fillStyle = ink; x.textAlign = 'center'; x.font = '820 270px Archivo, sans-serif'; x.fillText(kind[0].toUpperCase() + kind[0], 300, 270); art(x, R); x.fillStyle = ink; x.font = '760 84px Archivo, sans-serif'; x.fillText(kind, 300, 738); return tex(c); }

export const SW = 1.9, SH = 1.07; const SAYS = ['SHOES OFF, PLEASE.   I HAVE NO FLOOR IN RESERVE.', 'I SAW THAT.   I SEE EVERYTHING BELOW KNEE HEIGHT.', 'FLOOR: DISAPPOINTED   CEILING: SMUG   FRIDGE: OPEN', 'AIR QUALITY: YOU   HUMIDITY: NO   CRUMBS: 4,112'];
export function screenMaterial(L) {
  const [c, x] = canvas(2048, 512); x.fillStyle = '#000'; x.fillRect(0, 0, 2048, 512); x.fillStyle = '#fff'; x.textBaseline = 'middle'; SAYS.forEach((s, i) => { let k = 92; do x.font = `${k}px Receipt, monospace`; while (x.measureText(s).width > 1900 && --k > 30); const g = x.measureText(s).width; x.fillText(s, (2048 - g) / 2, i * 128 + 66); }); const t = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; t.anisotropy = 8;
  const m = new T.ShaderMaterial({ uniforms: { t: { value: 0 }, eye: { value: new T.Vector3() }, txt: { value: t }, A: { value: new T.Color(L.neonA) }, B: { value: new T.Color(L.neonB) } },
    vertexShader: 'attribute vec4 tangent;varying vec2 v;varying vec4 g;varying vec3 n,w;void main(){v=uv;g=tangent;n=normal;w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 v;varying vec4 g;varying vec3 n,w;uniform float t;uniform vec3 eye,A,B;uniform sampler2D txt;
float rr(vec2 p,vec2 b,float r){r=min(r,min(b.x,b.y));vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float h(float x){return fract(sin(x*91.7)*4375.85);}
void main(){float kind=floor(g.w/10.+.01),id=g.w-kind*10.;vec2 p=(v-.5)*vec2(${(SW / SH).toFixed(3)},1.);float aa=length(fwidth(p))*.8+.002;vec3 T=normalize(g.xyz),U=normalize(cross(n,T)),c0=w-T*(v.x-.5)*${SW}-U*(v.y-.5)*${SH},d=eye-c0;float dist=length(d);
vec3 main_=mod(id,2.)<1.?B:A,alt=mod(id,2.)<1.?A:B;vec3 c=mix(main_,vec3(.02),.9)*.16*(1.-.5*length(p));
if(kind<.5){float tt=t+id*7.3,blink=1.-.94*smoothstep(.12,.0,abs(mod(tt,3.7+id*.31)-1.));vec2 look=clamp(vec2(dot(d,T),dot(d,U))/max(dist,.4),-1.,1.)*vec2(.17,.3);look.y=clamp(look.y,-.13,.1);float near=smoothstep(3.4,1.5,dist);
 for(float s=-1.;s<2.;s+=2.){vec2 q=p-vec2(.4*s,.02)-look*.35;float e=rr(q,vec2(.21,.3*blink),.17);e=max(e,(q.y-.24*blink+near*(.2+.5*q.x*s*-1.)*1.));float f=smoothstep(aa,-aa,e);float pu=length((q-look*vec2(1.,.9))*vec2(1.,1.))-.1-.03*near;vec3 ic=mix(main_*1.25+.12,mix(alt,vec3(1.,.15,.1),near)*1.5,smoothstep(.1,0.,pu-.03)*.0+near*.75);c=mix(c,ic,f);c=mix(c,vec3(.0),f*smoothstep(aa,-aa,pu));c+=ic*.14*exp(-max(e,0.)*9.);}
}else if(kind<1.5){float x=(v.x+t*.05+id*.23)*.265;vec2 q=vec2(x,(floor(id)+.5+(.5-v.y)*-1.*.94)/4.);q.y=1.-(id+.5-(v.y-.5)*2.15)/4.;float in_=step(abs(v.y-.5),.23);float s=texture2D(txt,vec2(fract(x),q.y)).r*in_;c+=main_*s*2.2;float bar=step(.06,v.x)*step(v.x,.94);c+=alt*.7*bar*(smoothstep(aa,0.,abs(p.y-.34)-.006)+smoothstep(aa,0.,abs(p.y+.34)-.006));c+=alt*1.4*smoothstep(aa,-aa,length(p-vec2(-.72+1.44*fract(t*.11+id*.3),.34))-.022);
}else{float N=26.,i=floor(v.x*N),f=fract(v.x*N);float a=.5+.5*sin(t*(1.7+h(i+id)*2.6)+h(i)*6.3),b=.5+.5*sin(t*.9+i*.55+id);float H=.08+.74*a*b*(1.-.55*abs(v.x-.5)*2.);float seg=floor(v.y*18.);float on=step(seg/18.,H)*step(.14,f)*step(f,.86)*step(.2,fract(v.y*18.));c+=mix(main_,alt,smoothstep(.2,.75,v.y))*on*1.25;}
vec2 dt=fract(v*vec2(190.,107.))-.5;float px=length(fwidth(v*vec2(190.,107.)));c*=mix(.72+.5*smoothstep(.55,.2,length(dt)),1.,smoothstep(.35,.9,px));c*=smoothstep(.0,.02,min(min(v.x,1.-v.x)*1.78,min(v.y,1.-v.y)));
gl_FragColor=vec4(c*1.9,1.);}` }); m.userData.noCast = true; return m; }
export function screenGeometry(kind, id) { const g = new T.PlaneGeometry(SW, SH), t = new Float32Array(16); for (let i = 0; i < 4; i++) { t[i * 4] = 1; t[i * 4 + 3] = kind * 10 + id; } g.setAttribute('tangent', new T.BufferAttribute(t, 4)); return g; }
