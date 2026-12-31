import * as T from 'three';

export function studio(scene, renderer) {
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  // Softbox reflections in the visor, ceramic shell and exposed metal.
  const room = new T.Scene();
  room.background = new T.Color(0x637283);
  for (const [x,y,z,w,h,intensity] of [[-3,3,3,3,4,6],[4,2,2,1,5,4],[0,5,-2,6,2,5],[-2,1,-4,2,4,4]]) {
    const panel = new T.Mesh(new T.PlaneGeometry(w,h),
      new T.MeshBasicMaterial({color:new T.Color().setScalar(intensity)}));
    panel.position.set(x,y,z);
    panel.lookAt(0,0,0);
    room.add(panel);
  }
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room).texture;
  pmrem.dispose();
  room.children.forEach(o => { o.geometry.dispose(); o.material.dispose(); });
  scene.environmentIntensity = .58;
  scene.add(new T.HemisphereLight(0xe7f4ff,0x64798d,.9));
  const key = new T.DirectionalLight(0xfff3e7,2.3);
  key.position.set(-3,6,3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024,1024);
  Object.assign(key.shadow.camera,{left:-1.6,right:1.6,top:2.2,bottom:-1.2,near:3,far:12});
  key.shadow.normalBias = .004;
  key.shadow.radius = 4;
  scene.add(key);
  const rim = new T.DirectionalLight(0x9defff,3);
  rim.position.set(2,2,-3);
  scene.add(rim);

  // Circular studio with a recessed light strip and a textured sprung floor.
  scene.background = new T.Color(0x0a1621);
  scene.fog = new T.FogExp2(0x0a1621,.075);
  const wall = new T.Mesh(new T.CylinderGeometry(6,6,10,192,1,true),
    new T.ShaderMaterial({
      side:T.BackSide,
      vertexShader:`varying vec2 v;
        void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 v;
        void main(){
          float y=v.y*10.;
          float wash=exp(-abs(y-1.9)*1.2);
          float ribs=pow(.5+.5*cos(v.x*1507.96),5.);
          vec3 c=vec3(.004,.009,.016)+vec3(.019,.047,.060)*wash*(1.-.25*ribs);
          c+=vec3(.09,.22,.24)*exp(-abs(y-.075)*8.);
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`
    }));
  wall.position.y=5;
  scene.add(wall);
  const map = document.createElement('canvas');
  map.width=map.height=512;
  const ctx=map.getContext('2d');
  ctx.fillStyle='#202f3b';
  ctx.fillRect(0,0,512,512);
  for(let i=0;i<50000;i++){
    ctx.fillStyle=i%2?'#ffffff13':'#00000032';
    ctx.fillRect(Math.random()*512,Math.random()*512,1,1);
  }
  ctx.strokeStyle='#172932';
  ctx.strokeRect(0,0,512,512);
  const tex=new T.CanvasTexture(map);
  tex.colorSpace=T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.repeat.set(12,12);
  const floor=new T.Mesh(new T.PlaneGeometry(15,15),
    new T.MeshStandardMaterial({map:tex,roughness:.78,metalness:.08}));
  floor.rotation.x=-Math.PI/2;
  floor.receiveShadow=true;
  scene.add(floor);
  for(const [radius,width,color] of [[1.03,.005,0x81dfd1],[1.067,.002,0x709797],[.96,.002,0x709797]]){
    const ring=new T.Mesh(new T.RingGeometry(radius,radius+width,192),
      new T.MeshBasicMaterial({color}));
    ring.rotation.x=-Math.PI/2;
    ring.position.y=.001;
    scene.add(ring);
  }
  return function contact(){
    const shadow=new T.Mesh(new T.PlaneGeometry(.42,.62),new T.ShaderMaterial({
      transparent:true,depthWrite:false,uniforms:{strength:{value:1}},
      vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying vec2 v;uniform float strength;void main(){gl_FragColor=vec4(0.,.01,.02,strength*exp(-15.*dot(v-.5,v-.5)));}'
    }));
    shadow.rotation.x=-Math.PI/2;
    scene.add(shadow);
    return shadow;
  };
}
