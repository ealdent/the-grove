import * as T from 'three';

const rad=Math.PI/180;

// Thrixel's Mixamo bones have different local axes. Specify each segment's
// rotation relative to its world-space bind pose, then convert to parent space.
function segment(bone){
  const rest=bone.getWorldQuaternion(new T.Quaternion());
  const parent=new T.Quaternion(), turn=new T.Quaternion(), angles=new T.Euler();
  return (x,y,z)=>{
    bone.parent.getWorldQuaternion(parent);
    turn.setFromEuler(angles.set(x,y,z,'ZXY'));
    bone.quaternion.copy(parent.invert()).multiply(turn).multiply(rest);
  };
}

export function bindHuman(model,shadows,motion){
  const bone=name=>model.getObjectByName('mixamorig'+name);
  const spine=segment(bone('Spine')), neck=segment(bone('Neck'));
  const sides=['Left','Right'].map((side,i)=>{
    const joint=name=>segment(bone(side+name));
    return {
      sign:i===0?1:-1,shadow:shadows[i],
      collar:joint('Shoulder'),arm:joint('Arm'),forearm:joint('ForeArm'),
      thigh:joint('UpLeg'),shin:joint('Leg'),foot:joint('Foot'),
      ankle:bone(side+'Foot'),position:new T.Vector3()
    };
  });
  model.traverse(o=>{
    if(o.isSkinnedMesh){
      o.castShadow=true;
      o.frustumCulled=false;
    }
  });
  return t=>{
    const {air,wide,raised,compression,bend,tilt,jump,toeRoll}=motion(t);
    model.position.set(0,0,0);
    spine((4+7*compression)*rad,0,0);
    neck(0,0,0);
    const opening=Math.asin((-.072+.457*wide)/Math.cos(bend));
    let height=0,depth=0;
    for(const s of sides){
      const r=s.sign*rad;
      s.collar(0,0,r*(-1+21*raised));
      s.arm(0,0,r*(-27+144*raised));
      s.forearm(0,-r*6*air,r*(-44+183*raised+24*raised**3));
      // Remove the measured thigh and shin abduction in the wide bind pose.
      s.thigh(-bend,0,s.sign*opening-r*15.5);
      s.shin(bend,0,s.sign*opening-r*24.6);
      s.foot(tilt,r*(-8+7*wide),0);
      s.ankle.getWorldPosition(s.position);
      height+=s.position.y/2;
      depth+=s.position.z/2;
      s.shadow.position.set(s.position.x,.002,0);
      s.shadow.material.uniforms.strength.value=.84-.68*air;
    }
    const lift=.17*Math.sin(toeRoll)-.118*(1-Math.cos(toeRoll));
    model.position.set(0,.118-height+lift+jump,-.05-depth+.118*Math.sin(toeRoll));
  };
}
