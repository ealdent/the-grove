import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {bindHuman} from './human.js';
import {studio} from './studio.js';

const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const cues = [...document.querySelectorAll('aside button')];
const rad = Math.PI/180;
const smooth = (x,a,b) => T.MathUtils.smoothstep(x,a,b);
const period = 1.16;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let phase = 0, reps = 0, last = 0, dirty = true;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(30,1,.05,30);
const orbit = new OrbitControls(camera,canvas);
orbit.enablePan=false;
orbit.minDistance=2.2;
orbit.maxDistance=5.65;
orbit.minPolarAngle=.52;
orbit.maxPolarAngle=1.55;
orbit.addEventListener('change',()=>dirty=true);
function home(){
  orbit.target.set(0,.95,0);
  camera.position.set(.58,1.54,4.3);
  orbit.update();
}
home();

// Combine only sibling panels of the same material. Keep every joint independent.
function consolidate(group){
  const buckets=new Map();
  for(const part of group.children){
    if(!part.isMesh){consolidate(part);continue;}
    const key=part.material.uuid+Object.keys(part.geometry.attributes).sort().join(',');
    if(!buckets.has(key)) buckets.set(key,[]);
    buckets.get(key).push(part);
  }
  for(const parts of buckets.values()){
    if(parts.length<2) continue;
    const geometry=mergeGeometries(parts.map(part=>{
      part.updateMatrix();
      return part.geometry.clone().applyMatrix4(part.matrix);
    }));
    if(!geometry) continue;
    group.remove(...parts);
    group.add(new T.Mesh(geometry,parts[0].material));
  }
}

function motion(t){
  // One flight per half-cycle. Keep the stance fixed during compression.
  const opening=t<.5, u=(t*2)%1;
  const spread=smooth(u,.25,.75);
  const wide=opening?spread:1-spread;
  const swing=smooth(u,.055,.945);
  const raised=opening?swing:1-swing;
  const flight=T.MathUtils.clamp((u-.25)*2,0,1);
  const air=4*flight*(1-flight);
  const compression=1-smooth(Math.min(u,1-u),0,.28);
  const bend=(3+compression*14+air*2)*rad;
  // Roll off the forefoot, then reverse the roll as the heel settles.
  const toeRoll=rad*11*smooth(Math.min(u,1-u),.15,.30);
  const tilt=toeRoll+rad*3*air;
  const lift=.17*Math.sin(toeRoll)-.15*(1-Math.cos(toeRoll));
  const jump=.5*9.81*(period/4)**2*flight*(1-flight);
  return {air,wide,raised,bend,compression,tilt,lift,jump,toeRoll};
}

function bind(model, shadows) {
  consolidate(model);
  const waist=model.getObjectByName('Waist_Group');
  const neck=model.getObjectByName('Neck_Group');
  const hinge=new T.Group();
  waist.parent.add(hinge);
  hinge.position.y=.15;
  hinge.attach(waist);
  model.traverse(o=>{if(o.isMesh) o.castShadow=true;});
  const sides=[1,-1].map((sign,index)=>{
    const joint = name => model.getObjectByName((sign===1?'Left_':'Right_')+name+'_Group');
    return {sign,arm:joint('Shoulder_Ball'),elbow:joint('Elbow_Ball'),hand:joint('Hand'),
      hip:joint('Thigh'),knee:joint('Knee'),foot:joint('Foot'),shadow:shadows[index]};
  });
  const ankle=new T.Vector3();
  return function pose(t){
    const {air,wide,raised,bend,compression,tilt,lift,jump,toeRoll}=motion(t);
    hinge.rotation.x=rad*(1+compression*5);
    neck.rotation.x=-hinge.rotation.x*.84;
    // Project the two measured shin and thigh offsets onto the leg axis.
    const length=.70*Math.cos(bend)-.015*Math.sin(bend);
    const angle=Math.asin(.70*Math.sin((-3+29*wide)*rad)/length);
    model.position.set(0,0,0);
    for(const {sign,arm,elbow,hand,hip,knee,foot,shadow} of sides){
      arm.rotation.set(0,-sign*.09*air,sign*(-20+156*raised)*rad,'ZXY');
      elbow.rotation.z=sign*(50*raised**3+5*air)*rad;
      hand.rotation.z=sign*3*air*rad;
      // Bend in the sagittal plane. Cancel the full leg orientation at the ankle.
      hip.rotation.set(-bend,0,sign*angle,'ZXY');
      knee.rotation.x=2*bend;
      foot.quaternion.copy(hip.quaternion).multiply(knee.quaternion).invert();
      foot.rotateX(tilt);
      foot.rotateY(sign*.12*wide);
      // Measure the ankle from the actual chain and anchor the sole on contact.
      foot.getWorldPosition(ankle);
      shadow.position.set(ankle.x,.002,0);
      shadow.material.uniforms.strength.value=.84-.68*air;
    }
    // Both legs are symmetric, so one root offset plants both feet.
    const rollForward=.17*(1-Math.cos(toeRoll))+.15*Math.sin(toeRoll);
    model.position.set(0,.15-ankle.y+lift+jump,-.058-ankle.z+rollForward);
  };
}

function setPlay(value){
  playing=value;
  last=0;
  $('play').setAttribute('aria-label',value?'Pause':'Play');
  $('play').querySelector('path').setAttribute('d',value?'M6 5h3v14H6zM15 5h3v14h-3z':'M7 4v16l13-8z');
}
function seek(value){
  setPlay(false);
  phase=value;
  dirty=true;
}
let lastCue=-1;
function show(){
  $('position').value=Math.round(phase*1000);
  $('reps').textContent=String(reps).padStart(2,'0');
  const current=Math.floor(phase*4+.5)%4;
  if(current===lastCue) return;
  lastCue=current;
  cues.forEach((button,i)=>button.setAttribute('aria-current',i===current?'step':'false'));
}
async function start(){
  const renderer=new T.WebGLRenderer({canvas,antialias:true});
  const contact=studio(scene,renderer);
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    const mobile=matchMedia('(max-width:800px),(max-aspect-ratio:1/1)').matches;
    const top=mobile?120:16, bottom=mobile?188:128;
    const height=Math.min(h-top-bottom,w*1.29);
    camera.setViewOffset(w,h,mobile?0:-w*.05,(bottom-top)/2,w,h);
    camera.zoom=height/h*(mobile?1:1.10);
    camera.updateProjectionMatrix();
    dirty=true;
  }
  resize();
  window.addEventListener('resize',resize);
  const {scene:model}=await new GLTFLoader().loadAsync('assets/kora.glb',e=>{
    if(e.total) $('loading').textContent='Loading Kora · '+Math.round(100*e.loaded/e.total)+'%';
  });
  scene.add(model);
  const shadows=[contact(),contact()];
  const koraPose=bind(model,shadows);
  let pose=koraPose, human, humanPose, wantsHuman=false;
  function selectHuman(active){
    model.visible=!active;
    if(human) human.visible=active;
    pose=active?humanPose:koraPose;
    $('kora').setAttribute('aria-pressed',String(!active));
    $('human').setAttribute('aria-pressed',String(active));
    canvas.setAttribute('aria-label',(active?'Human athlete':'Kora')+' demonstrating jumping jacks. Drag to orbit, scroll or pinch to zoom.');
    $('loading').hidden=true;
    dirty=true;
  }
  $('kora').disabled=$('human').disabled=false;
  $('kora').onclick=()=>{
    wantsHuman=false;
    selectHuman(false);
  };
  $('human').onclick=async()=>{
    wantsHuman=true;
    if(!human){
      $('human').disabled=true;
      $('loading').textContent='Loading athlete…';
      $('loading').hidden=false;
      try{
        const asset=await new GLTFLoader().loadAsync('assets/athlete.glb');
        humanPose=bindHuman(asset.scene,shadows,motion);
        human=asset.scene;
        scene.add(human);
      }catch(error){
        console.error(error);
        if(wantsHuman) $('loading').textContent='Athlete unavailable. Select Human to retry or Kora to dismiss.';
        return;
      }finally{
        $('human').disabled=false;
      }
      if(!wantsHuman){human.visible=false;return;}
    }
    selectHuman(true);
  };
  $('home').onclick=home;
  $('play').disabled=false;
  $('play').onclick=()=>setPlay(!playing);
  $('speed').oninput=()=>$('rate').value=Number($('speed').value)/100+'×';
  $('position').oninput=()=>seek($('position').value/1000);
  cues.forEach((button,i)=>button.onclick=()=>seek(i/4));
  $('reset').onclick=()=>{reps=phase=0;dirty=true;last=0;};
  document.addEventListener('visibilitychange',()=>last=0);
  document.addEventListener('keydown',e=>{
    if(e.code==='Space' && e.target===document.body){
      e.preventDefault();
      setPlay(!playing);
    }
  });
  setPlay(playing);
  function tick(now){
    if(playing && last){
      phase+=Math.min(.1,(now-last)/1000)*Number($('speed').value)/100/period;
      if(phase>=1){phase-=1;reps++;}
    }
    last=now;
    if(playing||dirty){
      pose(phase);
      show();
      renderer.render(scene,camera);
      dirty=false;
    }
    requestAnimationFrame(tick);
  }
  tick(0);
  $('loading').hidden=true;
}
start().catch(error=>{
  console.error(error);
  $('loading').textContent='Could not load Kora. Check WebGL and reload the page.';
});
