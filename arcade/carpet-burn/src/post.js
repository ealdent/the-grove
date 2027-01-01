// Everything between the renderer and your eyes: contact shadows, motion blur, bloom, lens grime, film grade.
import * as T from 'three';
import { clamp, damp, calm } from './util.js';

const VS = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
const pass = (fs, u) => new T.FullScreenQuad(new T.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false }));
const rt = (w, h, o = {}) => new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter, ...o });
const MIPS = 5;
// Contact shade. Everything works in 1/z: on a flat surface it is a straight line across the screen, so one gradient tells a fold in a wall from its far end.
const AO_R = .34, AO_FALL = .0238, AO_POW = 2.6, AO_N = 12;
const IGN = 'float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}';
const hemi = Array.from({ length: AO_N }, (_, n) => { const a = 2.399963 * n, r = Math.sqrt((n + .5) / AO_N); return new T.Vector3(r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)); });
export class Post {
  constructor(renderer, { samples = 4, ao = true } = {}) { renderer.debug.checkShaderErrors = /[?&]check\b/.test(location.search); // reading every shader's log costs a first visit a full second; ?check when one is broken
    this.r = renderer; this.samples = samples; this.aoOn = ao; this.w = this.h = 0; this.prev = new T.Matrix4(); this.inv = new T.Matrix4(); this.fresh = 2; this.t = 0;
    this.hdr = rt(4, 4, { depthBuffer: true, samples }); this.hdr.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType); this.b = rt(4, 4); this.z2 = rt(4, 4, { format: T.RedFormat, type: T.FloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.z8 = this.z2.clone(); this.ao1 = rt(4, 4, { format: T.RGFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.ao2 = rt(4, 4, { format: T.RGFormat }); this.dn = Array.from({ length: MIPS }, () => rt(4, 4)); this.up = Array.from({ length: MIPS - 1 }, () => rt(4, 4));
    // (the outermost row has no neighbour outside the frame: slopes there come from the inside one)
    // half size: always the same pixel of each four, so a flat floor stays flat (and an eighth size, so reading far away stays in the cache). A reading is slid along the slope of the surface it is for, from the pixel it was taken at to the one that was asked about: without that a slanted wall shades itself in specks
    this.half = pass('uniform highp sampler2D d;uniform vec2 zk;uniform float st;void main(){gl_FragColor=vec4(zk.x-texelFetch(d,ivec2(gl_FragCoord.xy)*int(st),0).r*zk.y,0.,0.,1.);}', { d: { value: null }, st: { value: 2 }, zk: { value: new T.Vector2() } });
    this.occ = pass(`varying vec2 v;uniform highp sampler2D w,w8;uniform vec2 px,q,pr,sz;uniform vec3 S[${AO_N}];${IGN}
      vec3 at(vec2 u,float k){return vec3((u*2.-1.)*q,-1.)/k;}
      void main(){ivec2 p=ivec2(gl_FragCoord.xy);float c=texelFetch(w,p,0).r;if(c<.006){gl_FragColor=vec4(1.,c,0.,1.);return;}
      float l=texelFetch(w,p-ivec2(1,0),0).r,r=texelFetch(w,p+ivec2(1,0),0).r,b=texelFetch(w,p-ivec2(0,1),0).r,t=texelFetch(w,p+ivec2(0,1),0).r;
      ivec2 W=textureSize(w,0)-1;bool L=p.x==W.x||p.x>0&&abs(l-c)<abs(r-c),D=p.y==W.y||p.y>0&&abs(b-c)<abs(t-c);ivec2 W8=textureSize(w8,0)-1;vec2 G=vec2(L?c-l:r-c,D?c-b:t-c)*.5;vec2 V=(vec2(p)*2.+.5)/sz;vec3 P=at(V,c),X=L?P-at(V-vec2(px.x,0.),l):at(V+vec2(px.x,0.),r)-P,Y=D?P-at(V-vec2(0.,px.y),b):at(V+vec2(0.,px.y),t)-P,N=normalize(cross(X,Y));
      float a=ign(gl_FragCoord.xy)*6.2832,m=ign(gl_FragCoord.yx+vec2(37.,11.)),ca=cos(a),sa=sin(a);vec3 h=abs(N.y)>.99?vec3(1.,0.,0.):vec3(0.,1.,0.),T=normalize(cross(h,N)),B=cross(N,T);mat3 M=mat3(T*ca+B*sa,B*ca-T*sa,N);
      float o=0.,n=0.;for(int i=0;i<${AO_N};i++){vec3 s=P+M*S[i]*(${AO_R}*fract(m+float(i)/${AO_N}.));vec2 u=s.xy*pr/-s.z*.5+.5;vec2 e=(u-V)/px;bool near=dot(e,e)<196.;vec2 g=(near?1.:4.)/sz;if(s.z>-.02||u.x<=g.x||u.y<=g.y||u.x>=1.-g.x||u.y>=1.-g.y)continue;n++;vec2 f=u*sz-.5;float d;if(near){ivec2 j=ivec2(f*.5+.5);d=texelFetch(w,min(j,W),0).r+dot(G,f-vec2(j*2));}else{ivec2 j=ivec2(f*.125+.5);d=texelFetch(w8,min(j,W8),0).r+dot(G,f-vec2(j*8));}d=-s.z-1./d;if(d>0.&&max(abs(e.x),abs(e.y))>.5)o+=smoothstep(0.,1.,${AO_FALL}/d);}
      gl_FragColor=vec4(1.-o/max(n,1.),c,0.,1.);}`, { w: { value: null }, w8: { value: null }, px: { value: new T.Vector2() }, q: { value: new T.Vector2() }, pr: { value: new T.Vector2() }, sz: { value: new T.Vector2() }, S: { value: hemi } });
    this.soft = pass(`varying vec2 v;uniform sampler2D a;uniform vec2 px;uniform float fog;${IGN}
      void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec2 c=texelFetch(a,p,0).rg,l=texelFetch(a,p-ivec2(1,0),0).rg,r=texelFetch(a,p+ivec2(1,0),0).rg,b=texelFetch(a,p-ivec2(0,1),0).rg,t=texelFetch(a,p+ivec2(0,1),0).rg;if(c.g<.006){gl_FragColor=vec4(1.,c.g,0.,1.);return;}
      ivec2 W=textureSize(a,0)-1;vec2 g=vec2(p.x==W.x||p.x>0&&abs(l.g-c.g)<abs(r.g-c.g)?c.g-l.g:r.g-c.g,p.y==W.y||p.y>0&&abs(b.g-c.g)<abs(t.g-c.g)?c.g-b.g:t.g-c.g);float k=46./c.g,s=c.r,n=1.,f=ign(gl_FragCoord.xy+19.)*6.2832;
      for(int i=0;i<12;i++){float e=sqrt((float(i)+.5)/12.)*6.,q=f+float(i)*2.399963;vec2 o=floor(vec2(cos(q),sin(q))*e+.5);vec2 x=textureLod(a,v+o*px,0.).rg;float w=exp(-abs(x.g-c.g-dot(g,o))*k);s+=x.r*w;n+=w;}
      float z=fog/c.g;gl_FragColor=vec4(mix(1.,pow(s/n,${AO_POW}),exp(-z*z)),c.g,0.,1.);}`, { a: { value: null }, px: { value: new T.Vector2() }, fog: { value: 0 } });
    // camera blur from depth; the vacuum writes alpha 0 so your own nose stays sharp
    this.mb = pass(`varying vec2 v;uniform sampler2D c,m,ao;uniform highp sampler2D d;uniform mat4 inv,prev;uniform float k,boost,seed,aoK;uniform vec2 px,hp,zk;
      float h(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      const vec3 INK=vec3(.0016,.0009,.0008);
      // the shade was worked out at half size: borrow from the four neighbours that lie on the same surface
      float shade(float w,vec2 g){vec2 q=v/hp-.25,i=floor(q),f=q-i;float s=0.,n=0.;for(int j=0;j<4;j++){vec2 o=vec2(j&1,j>>1);vec2 x=texelFetch(ao,ivec2(i+o),0).rg;vec2 e=(o-f)*2.;float b=mix(1.-f.x,f.x,o.x)*mix(1.-f.y,f.y,o.y)*(exp(-abs(x.g-w-dot(g,e))*60./w)+1e-3);s+=x.r*b;n+=b;}return s/n;}
      void main(){vec4 C=texture2D(c,v);float a=texture2D(m,v).a;float z=texture2D(d,v).r;float lw=zk.x-z*zk.y;vec2 lg=vec2(dFdx(lw),dFdy(lw));if(aoK>0.)C.rgb*=mix(INK,vec3(1.),shade(lw,lg));vec4 w=inv*vec4(vec3(v,z)*2.-1.,1.);w/=w.w;vec4 q=prev*w;vec2 o=(q.xy/q.w)*.5+.5;vec2 vel=(v-o)*k*step(0.,q.w);
      vec2 r=v-vec2(.5,.52);vel+=r*dot(r,r)*boost*.22;float L=length(vel);if(L>.035)vel*=.035/L;vel*=smoothstep(.2,.9,a);
      if(L<.0007||a<.2){gl_FragColor=C;return;}
      vec3 s=C.rgb;float n=1.;float j=h(gl_FragCoord.xy+seed)-.5;for(int i=0;i<9;i++){vec2 u=v+vel*((float(i)+.5+j)/9.-.5);float A=step(.5,texture2D(m,u).a);vec3 y=min(texture2D(c,u).rgb,vec3(24.));if(aoK>0.)y*=mix(INK,vec3(1.),texture2D(ao,u).r);s+=y*A;n+=A;}gl_FragColor=vec4(s/n,1.);}`,
      { c: { value: null }, m: { value: null }, d: { value: null }, inv: { value: new T.Matrix4() }, prev: { value: new T.Matrix4() }, k: { value: .5 }, boost: { value: 0 }, seed: { value: 0 }, px: { value: new T.Vector2() }, ao: { value: null }, aoK: { value: 1 }, hp: { value: new T.Vector2() }, zk: { value: new T.Vector2() } });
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
  setStage(scene, camera, L) { this.scene = scene; this.camera = camera; this.L = L; this.fresh = 2; const u = this.fin.material.uniforms, g = L.grade; u.ex.value = this.pre.material.uniforms.ex.value = L.exposure; u.sat.value = g.sat; u.con.value = g.con; u.lift.value = g.lift; u.tint.value.set(...g.tint); }
  resize(w, h) { w = Math.floor(w); h = Math.floor(h); if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.hdr.setSize(w, h); this.b.setSize(w, h); const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2); for (const t of [this.z2, this.ao1, this.ao2]) t.setSize(hw, hh); this.z8.setSize(Math.ceil(w / 8), Math.ceil(h / 8)); let x = w, y = h; for (let i = 0; i < MIPS; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); this.dn[i].setSize(x, y); if (i < MIPS - 1) this.up[i].setSize(x, y); } this.fresh = 2; }
  msaa(n) { if (this.hdr.samples === n) return; this.hdr.samples = n; this.hdr.dispose(); this.fresh = 2; }
  passes() { return Object.values(this).filter(q => q?._mesh).map(q => q._mesh); } // for compiling ahead
  run(q, target) { this.r.setRenderTarget(target); q.render(this.r); }
  render(dt, { boost = 0, hurt = 0, smut = 0, fade = 1, glow = null, blur = 1, hide = false } = {}) { if (calm) { blur = 0; boost *= .25; }
    const r = this.r, cam = this.camera; this.t += dt; r.setRenderTarget(this.hdr); r.clear(); r.render(this.scene, cam);
    let cur = this.hdr; const E = cam.projectionMatrix.elements, kz = this.mb.material.uniforms.zk.value.set(1 / cam.near, 1 / cam.near - 1 / cam.far); this.mb.material.uniforms.aoK.value = this.aoOn ? 1 : 0;
    if (this.aoOn) { const h = this.half.material.uniforms, o = this.occ.material.uniforms, s = this.soft.material.uniforms, hw = this.z2.width, hh = this.z2.height; h.d.value = this.hdr.depthTexture; h.zk.value.copy(kz); h.st.value = 2; this.run(this.half, this.z2); h.st.value = 8; this.run(this.half, this.z8); o.w.value = this.z2.texture; o.w8.value = this.z8.texture; o.px.value.set(2 / this.w, 2 / this.h); o.sz.value.set(this.w, this.h); o.q.value.set(1 / E[0], 1 / E[5]); o.pr.value.set(E[0], E[5]); this.run(this.occ, this.ao1); s.a.value = this.ao1.texture; s.px.value.set(1 / hw, 1 / hh); s.fog.value = this.L?.fogD || 0; this.run(this.soft, this.ao2); this.mb.material.uniforms.ao.value = this.ao2.texture; this.mb.material.uniforms.hp.value.set(2 / this.w, 2 / this.h); }
    const vp = this.inv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const m = this.mb.material.uniforms; const at = cam.matrixWorld.elements, was = this.eye ||= [0, 0, 0]; if (Math.hypot(at[12] - was[0], at[13] - was[1], at[14] - was[2]) > 2.5) this.fresh = Math.max(this.fresh, 1); was[0] = at[12]; was[1] = at[13]; was[2] = at[14]; // a cut, not a movement
    if (this.fresh > 0) { this.prev.copy(vp); this.fresh--; }
    m.c.value = cur.texture; m.m.value = this.hdr.texture; m.d.value = this.hdr.depthTexture; m.prev.value.copy(this.prev); this.prev.copy(vp); m.inv.value.copy(vp).invert(); m.k.value = clamp(.0085 / Math.max(dt, .004), .2, 1) * blur; m.boost.value = boost * blur; m.seed.value = (this.t * 60 % 8) * 5.588; this.run(this.mb, this.b); cur = this.b;
    const p = this.pre.material.uniforms; p.c.value = cur.texture; p.px.value.set(1 / this.w, 1 / this.h); this.run(this.pre, this.dn[0]); for (let i = 1; i < MIPS; i++) { const u = this.down.material.uniforms; u.c.value = this.dn[i - 1].texture; u.px.value.set(1 / this.dn[i - 1].width, 1 / this.dn[i - 1].height); this.run(this.down, this.dn[i]); }
    let last = this.dn[MIPS - 1]; for (let i = MIPS - 2; i >= 0; i--) { const u = this.ups.material.uniforms; u.c.value = last.texture; u.e.value = this.dn[i].texture; u.px.value.set(1 / last.width, 1 / last.height); this.run(this.ups, this.up[i]); last = this.up[i]; }
    const f = this.fin.material.uniforms; f.c.value = cur.texture; f.b.value = last.texture; f.t.value = this.t % 100; f.boost.value = boost; f.hurt.value = hurt; f.smut.value = smut; f.fade.value = fade; f.asp.value = this.w / this.h; if (glow) f.glow.value.copy(glow); if (hide) { this.nul ||= new T.WebGLRenderTarget(4, 4, { depthBuffer: false }); r.setRenderTarget(this.nul); this.fin.render(r); r.setRenderTarget(null); return; } r.setRenderTarget(null); this.fin.render(r); }
}
