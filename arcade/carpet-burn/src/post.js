// Everything between the renderer and your eyes: contact shadows, motion blur, bloom, lens grime, film grade.
import * as T from 'three';
import { clamp, damp, calm } from './util.js';

const VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const pass = (fs, u) => new T.FullScreenQuad(new T.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false }));
const rt = (w, h, o = {}) => new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter, ...o });
const MIPS = 5;
export class Post {
  constructor(renderer, { samples = 4, ao = true } = {}) {
    this.r = renderer; this.samples = samples; this.aoOn = ao; this.w = this.h = 0; this.prev = new T.Matrix4(); this.inv = new T.Matrix4(); this.fresh = 2; this.t = 0;
    this.hdr = rt(4, 4, { depthBuffer: true, samples }); this.hdr.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType); this.a = rt(4, 4); this.b = rt(4, 4); this.dn = Array.from({ length: MIPS }, () => rt(4, 4)); this.up = Array.from({ length: MIPS - 1 }, () => rt(4, 4));
    // camera blur from depth; the vacuum writes alpha 0 so your own nose stays sharp
    this.mb = pass(`varying vec2 v;uniform sampler2D c,m,d;uniform mat4 inv,prev;uniform float k,boost,seed;uniform vec2 px;
      float h(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){vec4 C=texture2D(c,v);float a=texture2D(m,v).a;float z=texture2D(d,v).r;vec4 w=inv*vec4(vec3(v,z)*2.-1.,1.);w/=w.w;vec4 q=prev*w;vec2 o=(q.xy/q.w)*.5+.5;vec2 vel=(v-o)*k*step(0.,q.w);
      vec2 r=v-vec2(.5,.52);vel+=r*dot(r,r)*boost*.22;float L=length(vel);if(L>.035)vel*=.035/L;vel*=smoothstep(.2,.9,a);
      if(L<.0007||a<.2){gl_FragColor=C;return;}
      vec3 s=C.rgb;float n=1.;float j=h(gl_FragCoord.xy+seed)-.5;for(int i=0;i<9;i++){vec2 u=v+vel*((float(i)+.5+j)/9.-.5);float A=step(.5,texture2D(m,u).a);s+=min(texture2D(c,u).rgb,vec3(24.))*A;n+=A;}gl_FragColor=vec4(s/n,1.);}`,
      { c: { value: null }, m: { value: null }, d: { value: null }, inv: { value: new T.Matrix4() }, prev: { value: new T.Matrix4() }, k: { value: .5 }, boost: { value: 0 }, seed: { value: 0 }, px: { value: new T.Vector2() } });
    this.pre = pass(`varying vec2 v;uniform sampler2D c;uniform vec2 px;uniform float ex;void main(){vec3 s=vec3(0.);float n=0.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){vec3 x=min(texture2D(c,v+vec2(i,j)*px).rgb*ex,vec3(40.));float w=1./(1.+max(x.r,max(x.g,x.b)));s+=x*w;n+=w;}s/=n;float l=max(s.r,max(s.g,s.b));s*=smoothstep(.75,2.2,l);gl_FragColor=vec4(s,1.);}`, { c: { value: null }, px: { value: new T.Vector2() }, ex: { value: 1 } });
    this.down = pass(`varying vec2 v;uniform sampler2D c;uniform vec2 px;void main(){vec3 s=texture2D(c,v).rgb*.25;for(int i=0;i<4;i++){float x=i<2?-1.:1.,y=mod(float(i),2.)<.5?-1.:1.;s+=texture2D(c,v+vec2(x,y)*px).rgb*.1875;}gl_FragColor=vec4(s,1.);}`, { c: { value: null }, px: { value: new T.Vector2() } });
    this.ups = pass(`varying vec2 v;uniform sampler2D c,e;uniform vec2 px;uniform float k;void main(){vec3 s=vec3(0.);for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){float w=(i==0?2.:1.)*(j==0?2.:1.)/16.;s+=texture2D(c,v+vec2(i,j)*px).rgb*w;}gl_FragColor=vec4(texture2D(e,v).rgb+s*k,1.);}`, { c: { value: null }, e: { value: null }, px: { value: new T.Vector2() }, k: { value: .85 } });
    this.fin = pass(`varying vec2 v;uniform sampler2D c,b;uniform float ex,sat,con,lift,t,boost,hurt,smut,asp,fade,blm;uniform vec3 tint,glow;uniform vec2 px;
      float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      vec3 aces(vec3 x){const mat3 A=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);x=A*x;x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081);return clamp(B*x,0.,1.);}
      void main(){vec2 r=v-.5;float d2=dot(r*vec2(asp,1.),r*vec2(asp,1.));float ca=(.0008+.0045*boost+.006*hurt)*d2*2.;
      vec3 x=vec3(texture2D(c,v-r*ca).r,texture2D(c,v).g,texture2D(c,v+r*ca).b)*ex;vec3 bl=texture2D(b,v).rgb;x+=bl*blm;
      // streaks at the edge of the lens under turbo
      float an=atan(r.y,r.x*asp);float sp=n(vec2(an*26.,t*17.))*n(vec2(an*61.,t*23.+7.));x+=glow*smoothstep(.36,.62,sp)*smoothstep(.10,.62,d2)*boost*.55;
      // somebody sneezed on the lens
      if(smut>.003){vec2 q=v*vec2(asp,1.);mat2 R=mat2(.8,.6,-.6,.8);vec2 w=vec2(n(q*2.7+5.),n(q*2.3+17.))-.5;vec2 a=q+w*.35;float g=n(R*a*3.1+3.)*.5+n(R*R*a*6.7+9.)*.3+n(R*R*R*a*15.)*.2;float e=smoothstep(1.02-smut*.75,1.14-smut*.55,g+d2*.35);
        // lint: a tangle of thin bright threads
        vec2 b=R*(q*9.+w*6.);float l1=abs(fract(b.x+n(b*.9)*1.6)-.5),l2=abs(fract(b.y*1.3+n(b.yx*.8+4.)*1.8)-.5);float f=.62+.5*(smoothstep(.06,.0,l1)+smoothstep(.05,.0,l2))*n(q*13.)+.25*n(R*q*48.);x=mix(x,vec3(.36,.31,.25)*f*(.32+dot(x,vec3(.3))),e*.94);}
      x*=1.-smoothstep(.12,1.05,d2)*.52;x=aces(x*1.02);x=pow(x,vec3(1./2.2));float l=dot(x,vec3(.2126,.7152,.0722));x=mix(vec3(l),x,sat)*tint;x=(x-.46)*con+.46+lift;
      x=mix(x,x*vec3(1.05,.62,.52),hurt*smoothstep(.06,.7,d2)*.8);x+=(h(gl_FragCoord.xy+fract(t)*61.)-.5)*.022*(1.-l*.6);gl_FragColor=vec4(clamp(x,0.,1.)*fade,1.);}`,
      { c: { value: null }, b: { value: null }, ex: { value: 1 }, sat: { value: 1 }, con: { value: 1 }, lift: { value: 0 }, t: { value: 0 }, boost: { value: 0 }, hurt: { value: 0 }, smut: { value: 0 }, asp: { value: 1 }, fade: { value: 1 }, blm: { value: .16 }, tint: { value: new T.Vector3(1, 1, 1) }, glow: { value: new T.Color(1, .8, .5) }, px: { value: new T.Vector2() } });
  }
  setStage(scene, camera, L) { this.scene = scene; this.camera = camera; this.L = L; this.fresh = 2; const u = this.fin.material.uniforms, g = L.grade; u.ex.value = this.pre.material.uniforms.ex.value = L.exposure; u.sat.value = g.sat; u.con.value = g.con; u.lift.value = g.lift; u.tint.value.set(...g.tint);
    if (this.n8) { this.n8.scene = scene; this.n8.camera = camera; return; } const n = this.n8 = new T.N8AOPass(scene, camera, this.w || 4, this.h || 4); n.autoDetectTransparency = false; n.beautyRenderTarget.dispose(); n.beautyRenderTarget = this.hdr; Object.assign(n.configuration, { autoRenderBeauty: false, gammaCorrection: false, transparencyAware: false, aoRadius: .34, distanceFalloff: .35, intensity: 2.6, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 9, halfRes: true, color: new T.Color(.02, .012, .01) }); n.renderToScreen = false; n.setSize(this.w, this.h); }
  resize(w, h) { w = Math.floor(w); h = Math.floor(h); if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.hdr.setSize(w, h); this.a.setSize(w, h); this.b.setSize(w, h); let x = w, y = h; for (let i = 0; i < MIPS; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); this.dn[i].setSize(x, y); if (i < MIPS - 1) this.up[i].setSize(x, y); } this.n8?.setSize(w, h); this.fresh = 2; }
  run(q, target) { this.r.setRenderTarget(target); q.render(this.r); }
  render(dt, { boost = 0, hurt = 0, smut = 0, fade = 1, glow = null, blur = 1, hide = false } = {}) { if (calm) { blur = 0; boost *= .25; }
    const r = this.r, cam = this.camera; this.t += dt; r.setRenderTarget(this.hdr); r.clear(); r.render(this.scene, cam);
    let cur = this.hdr; if (this.aoOn) { this.n8.render(r, this.a, this.hdr, dt, false); cur = this.a; }
    const vp = this.inv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const m = this.mb.material.uniforms; if (this.fresh > 0) { this.prev.copy(vp); this.fresh--; }
    m.c.value = cur.texture; m.m.value = this.hdr.texture; m.d.value = this.hdr.depthTexture; m.prev.value.copy(this.prev); this.prev.copy(vp); m.inv.value.copy(vp).invert(); m.k.value = clamp(.0085 / Math.max(dt, .004), .2, 1) * blur; m.boost.value = boost * blur; m.seed.value = (this.t * 60 % 8) * 5.588; this.run(this.mb, this.b); cur = this.b;
    const p = this.pre.material.uniforms; p.c.value = cur.texture; p.px.value.set(1 / this.w, 1 / this.h); this.run(this.pre, this.dn[0]); for (let i = 1; i < MIPS; i++) { const u = this.down.material.uniforms; u.c.value = this.dn[i - 1].texture; u.px.value.set(1 / this.dn[i - 1].width, 1 / this.dn[i - 1].height); this.run(this.down, this.dn[i]); }
    let last = this.dn[MIPS - 1]; for (let i = MIPS - 2; i >= 0; i--) { const u = this.ups.material.uniforms; u.c.value = last.texture; u.e.value = this.dn[i].texture; u.px.value.set(1 / last.width, 1 / last.height); this.run(this.ups, this.up[i]); last = this.up[i]; }
    const f = this.fin.material.uniforms; f.c.value = cur.texture; f.b.value = last.texture; f.t.value = this.t % 100; f.boost.value = boost; f.hurt.value = hurt; f.smut.value = smut; f.fade.value = fade; f.asp.value = this.w / this.h; if (glow) f.glow.value.copy(glow); if (hide) { this.nul ||= new T.WebGLRenderTarget(4, 4, { depthBuffer: false }); r.setRenderTarget(this.nul); this.fin.render(r); r.setRenderTarget(null); return; } r.setRenderTarget(null); this.fin.render(r); }
}
