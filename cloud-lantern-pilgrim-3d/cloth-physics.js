// Secondary motion runs in the pilgrim's unscaled (+Z forward) frame. Each
// sensor samples its own live socket, after IK and before exhibition staging.
import * as T from 'three'
import {V,sat,smooth,mix,sin,section,batch} from './sculpt.js'
import {armEnvelope,mantleSolver,robeSolver,ribbonSolver} from './garments.js'

const {tanh,exp}=Math
const down=V(0,-1,0)
// Acceleration in plate units/s², from the height and duration of the leap.
const gravity=8*428/(1.74*.514)**2
function sensor(){
  const last=V(),raw=V(),previous=V(),velocity=V(),acceleration=V()
  let ready=false
  return function sample(point,dt){
    if(dt>0){
      raw.subVectors(point,last).divideScalar(dt)
      velocity.lerp(raw,1-exp(-dt*39))
      if(ready)acceleration.lerp(previous.subVectors(raw,previous).divideScalar(dt),1-exp(-dt*24))
      previous.copy(raw)
      ready=true
    }
    last.copy(point)
    return {velocity,acceleration}
  }
}

// Implicit spring integration with stiffness in rad/s and a damping ratio.
// The independent modes carry the long swing, shorter waves and lateral lag.
function spring(rate,damping){
  let value,velocity=0
  return function integrate(target,dt){
    if(value===undefined)value=target
    const k=rate*rate*dt
    velocity=(velocity+k*(target-value))/(1+dt*(2*damping*rate+k))
    value+=velocity*dt
    return value
  }
}
function response(rate,damping,drag){
  const sway=spring(rate*.56,.58),first=spring(rate,damping),second=spring(rate*.74,damping)
  const float=spring(rate*1.29,.55)
  return function solve({velocity:v,acceleration:a},state,dt){
    const {air,impact,gait}=state
    // In the socket frame g_eff = g - a. Opposing vertical air resistance
    // grows with speed squared. The suspension term vanishes under support.
    const vy=v.y/1140,ay=a.y/gravity
    const suspended=air*sat(-ay)*(.34+.66*exp(-.94*vy*vy))
    const lift=.94*suspended+.23*air-drag*vy*Math.abs(vy)-.115*tanh(ay)
    const free=float(Math.max(-.72,Math.min(1.85,lift))*air-.69*impact,dt)
    const push=-tanh(.55*ay+vy*.48)
    const bounce=first(push,dt)
    const trail=second(bounce,dt)
    const swing=sway(-.68*tanh(a.x/1800)-.32*tanh(v.x/215)+.49*gait,dt)
    return {free,bounce,trail,swing}
  }
}

function hairSolver(mane){
  // Skin every lock along its original transported guide. Each successive
  // section rotates about the preceding section, keeping arc lengths fixed.
  const bones=[new T.Bone()],locks=[],parts=[...mane.children]
  const axis=V(),q=new T.Quaternion(),v=V()
  for(const obj of parts){
    const {position,uv}=obj.geometry.attributes,guide=obj.userData.guide
    const ids=new Uint16Array(position.count*4),w=new Float32Array(ids.length)
    const start=bones.length,n=6
    if(guide){
      const {rows,phase}=guide,tip=rows.at(-1)
      const reach=smooth((-tip[2]-15)/95)*smooth((Math.hypot(tip[0],tip[2])-76)/66)
      const guides=Array.from({length:n+1},(_,i)=>V(...section(rows,i/n)))
      const chain=guides.map(()=>new T.Bone())
      bones.push(...chain)
      locks.push({chain,guides,phase,reach,side:tip[0]/155,layer:sat((tip[1]-880)/180)})
    }
    for(let i=0;i<position.count;i++){
      const t=guide?n*sat(1-uv.getY(i)):0,k=Math.min(n-1,Math.floor(t))
      // No influence at the forehead or the root of a curl.
      const pin=guide?smooth((11-position.getZ(i))/49)*smooth(t/2):0
      ids[4*i+1]=guide?start+k:0
      ids[4*i+2]=guide?start+k+1:0
      w[4*i]=1-pin;w[4*i+1]=(1-t+k)*pin;w[4*i+2]=(t-k)*pin
    }
    obj.geometry.setAttribute('skinIndex',new T.BufferAttribute(ids,4))
    obj.geometry.setAttribute('skinWeight',new T.BufferAttribute(w,4))
  }
  batch(mane)
  const skin=new T.Skeleton(bones,bones.map(()=>new T.Matrix4()))
  for(const obj of [...mane.children]){
    if(!obj.isMesh)continue
    const hair=new T.SkinnedMesh(obj.geometry,obj.material)
    hair.name=obj.material.name;hair.userData.fabric='hair'
    hair.castShadow=hair.receiveShadow=true;hair.frustumCulled=false
    hair.bind(skin,new T.Matrix4())
    obj.removeFromParent();mane.add(hair)
  }
  mane.add(...bones)
  const fine=response(37,.4,.63),soft=response(24,.47,.48)
  return (state,dt)=>{
    const {head,flow,wind,headDown}=state
    const outer=fine(head,state,dt),inner=soft(head,state,dt)
    if(!state.display)return
    const draft=wind.layers.light
    for(const {chain,guides,phase,reach,side,layer} of locks){
      const weight=.3+.41*layer+.22*sin(phase)
      const lift=mix(inner.free,outer.free,weight)
      const w=flow+.22*draft.drift.x
      const flutter=.036*draft.waveAmp.x+.078*flow+.047*Math.abs(lift)
      v.copy(guides[0])
      for(let i=0;i<chain.length;i++){
        const bone=chain[i],t=i/(chain.length-1)
        if(i)v.add(axis.subVectors(guides[i],guides[i-1]).applyQuaternion(q))
        const bounce=mix(inner.bounce,outer.bounce,weight)+t*inner.trail
        const guideAngle=-.19-.72*headDown.z+.85*w+1.05*lift+.83*bounce+
          flutter*sin(wind.time*(14+3*layer)+phase-6*t)+.11*sin(phase)*w
        const angle=reach*smooth(t*1.6)*(1.55-.54*layer)*tanh(guideAngle*.84)
        const spread=t*reach*(.16*outer.swing-.095*draft.cross.x+
          side*(.13*w+.23*lift)+.3*headDown.x)
        bone.rotation.set(angle,-.16*spread,spread)
        q.copy(bone.quaternion)
        bone.position.subVectors(v,axis.copy(guides[i]).applyQuaternion(q))
      }
    }
  }
}

// Integrate angular deflection in an inertial frame. Transform the result
// back through the *current* parent, including the first braid hinge when
// solving its pearl tassel. This avoids inheriting a parent's static tilt.
function pendulum(root,obj){
  const braid=obj.name==='Braid gravity hinge',lamp=obj.name==='Gravity pivot'
  const gold=obj.parent.name==='Sash tassel anchor'
  const socket=sensor(),x=spring(lamp?7:braid?14:18,.53),z=spring(lamp?7.6:braid?15:19,.46)
  const pos=V(),dir=V(),q=new T.Quaternion(),local=new T.Matrix4()
  const rest=braid?V(-9,-126,3).normalize():down
  return (state,dt)=>{
    local.identity()
    for(let o=obj.parent;o!==root;o=o.parent){
      o.updateMatrix()
      local.premultiply(o.matrix)
    }
    pos.copy(obj.position).applyMatrix4(local)
    const {acceleration:a,velocity:v}=socket(pos,dt)
    const {flow,wind,gait,air,impact}=state
    const load=1+.39*tanh(a.y/gravity)+.25*tanh(v.y/800)
    const draft=flow+.18*wind.windLevel+.32*wind.gustEnergy
    const k=lamp?.24:gold?.56:braid?.59:.45
    const back=z((k*draft+.39*tanh(a.z/5200)+.17*gait-.54*impact
      +air*(.58-.65*tanh(v.y/810)))/load,dt)
    const spread=(braid?.39:gold?.02:.2)*air*(1-tanh(v.y/900))
    const side=x((-.24*tanh(a.x/3900)+.14*wind.crossLevel+.11*gait-(lamp?0:(gold?.08:.23)*draft+spread))/load,dt)
    q.setFromRotationMatrix(local).invert()
    dir.set(side,-1,-back).normalize()
    if(gold){
      // A swinging tassel can sweep back towards the hand after its
      // anchor has already cleared it. Slide the silk along the palm,
      // preserving the length of the pendulum and its free spring state.
      for(const length of [36,62]){
        const x=pos.x+length*dir.x
        const safe=state.constrainArm(x,pos.y+length*dir.y,pos.z+length*dir.z,19)
        if(safe>x){
          dir.x+=(safe-x)/length
          dir.normalize()
        }
      }
    }
    dir.applyQuaternion(q)
    if(lamp){
      // Keep the crystal outside the crook's shaft.
      dir.x=Math.max(-.17,Math.min(.78,dir.x))
      dir.normalize()
    }
    obj.quaternion.setFromUnitVectors(rest,dir)
  }
}

export function actionPhysics(root,m,j,clothes,wind){
  const {mantle,mane,tiers,sash}=clothes
  const cape=mantleSolver(mantle,m,response),robe=robeSolver(tiers,response)
  const hair=hairSolver(mane),ribbon=ribbonSolver(sash,response)
  const cuffs=[],pendulums=[],braid=[],flame=root.getObjectByName('Candlelight')
  const sleeves={L:response(32,.54,.48),R:response(32,.54,.48)}
  root.traverse(o=>{
    if(o.userData.pendulum)pendulums.push(pendulum(root,o))
    if(o.userData.cuff)cuffs.push(o)
    if(o.material===m.braid||o.name==='Braid tassel anchor')braid.push(o)
  })
  const frames={},points={},probes={}
  for(const name of Object.keys(j)){
    frames[name]=new T.Matrix4()
    points[name]=V()
  }
  for(const id of ['head','chest','spine','pelvis','elbowL','elbowR'])probes[id]=sensor()
  const state={wind,points,frames,headDown:V(),flow:0}
  const invHead=new T.Matrix4()
  const smoothFlow=spring(13,.81)
  let fallSpeed=0,shock=0
  return (p,dt,display)=>{
    state.display=display
    wind.step(dt)
    // Joints are in parent-first order. Leave the scene's world matrices
    // untouched, even when five differently scaled rigs share a single plate.
    for(const [id,bone] of Object.entries(j)){
      bone.updateMatrix()
      const f=frames[id].copy(bone.matrix)
      if(bone.parent!==root)f.premultiply(frames[bone.parent.name])
      points[id].setFromMatrixPosition(f)
      if(probes[id])state[id]=probes[id](points[id],dt)
    }
    state.headDown.set(0,-1,0).transformDirection(invHead.copy(frames.head).invert())
    state.flow=sat(smoothFlow(p.slip,dt))
    state.gait=p.beat*sat(2.7*p.slip)
    const clearance=Math.min(p.hL,p.hR)
    const speed=state.chest.velocity.y
    // Ground reaction only after a substantial airborne drop. Keep the
    // impulse through the catch, then let the springs dissipate it.
    state.air=smooth((points.pelvis.y-542)/112)*smooth((clearance+5)/70)
    fallSpeed=Math.max(fallSpeed*exp(-dt*4),-speed*state.air)
    shock*=exp(-dt*14)
    if(clearance<12&&fallSpeed>640&&state.chest.acceleration.y>0){
      shock=sat(fallSpeed/1050);fallSpeed=0
    }
    state.impact=shock
    state.pose=p
    state.constrainArm=armEnvelope(points)
    // Solve garments strictly inside-out:
    // 1) Two-tier pleated skirt (inner underskirt -> outer tunic, publishes skirtOuter)
    // 2) Indigo sash tail (strictly outside skirtOuter & clear of right arm)
    // 3) Double-layer cape (strictly outside torso, bishop sleeves, skirtOuter, and velvet over organza)
    robe(state,dt);ribbon(state,dt);cape(state,dt);hair(state,dt)
    for(const id of ['L','R']){
      const b=sleeves[id](state['elbow'+id],state,dt)
      for(const o of cuffs)if(o.userData.cuff===id){
        wind.applyMorph(o)
        const w=o.morphTargetInfluences
        w[0]-=1.37*b.bounce+.87*b.free
        w[3]+=.94*b.trail;w[4]+=.82*b.swing
      }
    }
    for(const obj of braid){
      if(obj.isMesh)wind.applyMorph(obj)
      else wind.applyAnchor(obj)
    }
    for(const solve of pendulums)solve(state,dt)
    wind.applyFlame(flame,wind.time)
  }
}
