// Paint jobs. Each is a change to the machine's own material: the picture underneath still decides where there is rubber, glass and dirt.
import * as T from 'three';
// need: magnets on the fridge before the pot opens. col: paint in linear light. metal, rough: how it behaves under a lamp.
// wash: how much of the machine's own colour shows through. hard: also covers what is already metal. pat: 1 flakes, 2 leopard, 3 oil
export const FINISHES = [
  { id: 'bubblegum', name: 'Bubblegum', line: 'Two coats. Smells of it for a week.', need: 3, col: [.94, .2, .42], metal: 0, rough: .2, wash: .16 },
  { id: 'racing', name: 'Racing green', line: 'Adds nothing to the speed. Adds a great deal to the parking.', need: 7, col: [.006, .085, .034], metal: .1, rough: .16, wash: .1 },
  { id: 'midnight', name: 'Midnight', line: 'Dark blue with stars in it. They were swept up separately.', need: 12, col: [.01, .022, .12], metal: .55, rough: .24, wash: .06, pat: 1 },
  { id: 'copper', name: 'Copper', line: 'Will go green eventually. So will you.', need: 18, col: [.86, .36, .18], metal: 1, rough: .27, wash: .1, hard: 1 },
  { id: 'chrome', name: 'Chrome', line: 'Every fingerprint, in high definition.', need: 25, col: [.84, .86, .88], metal: 1, rough: .07, wash: .05, hard: 1 },
  { id: 'leopard', name: 'Leopard', line: 'Nobody asked. Nobody had to.', need: 33, col: [.84, .42, .1], metal: 0, rough: .42, wash: .05, pat: 2 },
  { id: 'oilslick', name: 'Oil slick', line: 'Different from every side, and wrong from most of them.', need: 42, col: [.5, .5, .5], metal: 1, rough: .16, wash: .04, hard: 1, pat: 3 },
  { id: 'gold', name: 'Gold', line: 'Solid, if you ask it. Leaf, if you scratch it.', need: 52, col: [1, .62, .16], metal: 1, rough: .16, wash: .05, hard: 1 },
];
export const finish = id => FINISHES.find(f => f.id === id) || null;
const PARS = `
uniform vec3 uPaint;uniform vec4 uFin;uniform vec2 uFin2;varying vec3 vFin;
float fH(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
vec3 fH3(vec3 p){return vec3(fH(p),fH(p+17.3),fH(p+41.7));}
float fN(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(fH(i),fH(i+vec3(1,0,0)),f.x),mix(fH(i+vec3(0,1,0)),fH(i+vec3(1,1,0)),f.x),f.y),mix(mix(fH(i+vec3(0,0,1)),fH(i+vec3(1,0,1)),f.x),mix(fH(i+vec3(0,1,1)),fH(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;
// rubber and deep shadow stay as they were; everything else is painted, and the dents and grime in the original picture still darken it
const BODY = `
{ float l=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)),was=metalnessFactor;
  float on=smoothstep(.012,.05,l)*(uFin2.x>.5?1.:1.-smoothstep(.55,.95,was)*.45);
  vec3 c=uPaint;float ro=uFin.y;
  #if FIN == 1
  { vec3 q=vFin*420.,i=floor(q),h=fH3(i);float d=length(fract(q)-.5-(h-.5)*.5),e=step(.9,h.x)*smoothstep(.42,.1,d),px=max(length(fwidth(q)),.0001);vec3 n=normalize(h-.5);float g=pow(abs(dot(n,normalize(vViewPosition))),18.);e*=clamp(1.6/px,0.,1.);c+=e*(.25+g*5.)*vec3(.55,.75,1.);ro=mix(ro,.1,e); }
  #elif FIN == 2
  { vec3 q=vFin*26.;q+=(vec3(fN(q*1.3),fN(q*1.3+7.),fN(q*1.3+13.))-.5)*.75;vec3 i=floor(q),f=fract(q);float a=9.;vec3 w=vec3(0.);for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){vec3 o=vec3(float(x),float(y),float(z)),h=fH3(i+o),v=o+.5+(h-.5)*.62-f;float d=dot(v,v);if(d<a){a=d;w=h;}}
    a=sqrt(a);float r=.27+.12*w.x,gap=smoothstep(.34,.5,fN(vFin*64.+w*9.)),ring=smoothstep(r+.045,r+.005,a)*mix(1.,smoothstep(r-.17,r-.11,a),step(.25,w.y))*mix(1.,gap,step(.25,w.y));
    c=mix(mix(c,c*vec3(.66,.5,.36),smoothstep(r,r-.06,a)),vec3(.022,.011,.006),ring); }
  #elif FIN == 3
  { float v=1.-abs(dot(normal,normalize(vViewPosition))),t=v*1.25+fN(vFin*9.)*.75+fN(vFin*23.)*.16+vFin.y*.9;c=.6+.4*cos(6.2832*(t+vec3(0.,.33,.67)));c=c*c*1.05; }
  #endif
  c*=mix(.5,1.12,smoothstep(.02,.45,l));c=mix(c,diffuseColor.rgb,uFin.z);
  diffuseColor.rgb=mix(diffuseColor.rgb,c,on);metalnessFactor=mix(was,uFin.x,on);
  roughnessFactor=mix(roughnessFactor,clamp(ro+(roughnessFactor-.5)*uFin.w,.05,1.),on); }
`;
// Call it last on a material of your own (it is changed in place). Whatever hooked into its shader before stays hooked in. An unknown id leaves it alone.
export function applyFinish(material, id) { const F = finish(id); if (!F || !material?.isMeshStandardMaterial) return material; const before = material.onBeforeCompile, key = material.customProgramCacheKey?.bind(material) || (() => ''), was = before?.toString() || '';
  material.onBeforeCompile = function (s, r) { before?.call(this, s, r); s.uniforms.uPaint = { value: new T.Vector3(...F.col) }; s.uniforms.uFin = { value: new T.Vector4(F.metal, F.rough, F.wash, F.metal > .9 ? .16 : .22) }; s.uniforms.uFin2 = { value: new T.Vector2(F.hard || 0, 0) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFin;').replace('#include <project_vertex>', 'vFin=position;\n#include <project_vertex>'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n#define FIN ' + (F.pat || 0) + PARS).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + BODY); };
  material.customProgramCacheKey = () => 'finish' + (F.pat || 0) + was.length + key(); material.userData = { ...material.userData, finish: id }; material.needsUpdate = true; return material; }
