// Secondary motion runs in the pilgrim's unscaled (+Z forward) frame. Each
// sensor samples its own live socket, after IK and before exhibition staging.
import * as T from 'three'
import {V,sat,smooth,mix,sin,section,batch} from './sculpt.js'
import {armEnvelope,mantleSolver,robeSolver,ribbonSolver} from './garments.js'
import {gravity,speed,spring,response} from './dynamics.js'

const {tanh,exp,abs}=Math
const down=V(0,-1,0)
const sides=['L','R']
function sensor(){
  const last=V(),raw=V(),previous=V(),velocity=V(),acceleration=V()
  const result={velocity,acceleration,relative:V()}
  let ready=false
  return function sample(point,dt,wind){
    if(dt>0){
      raw.subVectors(point,last).divideScalar(dt)
      velocity.lerp(raw,1-exp(-dt*39))
      if(ready)acceleration.lerp(previous.subVectors(raw,previous).divideScalar(dt),1-exp(-dt*24))
      previous.copy(raw)
      ready=true
    }
    last.copy(point)
    result.relative.subVectors(wind,velocity).divideScalar(speed)
    return result
  }
}

// Consecutive orientations give an axis-angle velocity without Euler wrap.
// Differentiate in the fixed frame, then express both terms in head space.
function rotationSensor(){
  const last=new T.Quaternion(),current=new T.Quaternion(),dq=new T.Quaternion()
  const raw=V(),old=V(),omega=V(),alpha=V()
  let ready=false
  return (frame,dt,w,a)=>{
    current.setFromRotationMatrix(frame)
    if(dt>0){
      dq.copy(last).invert().premultiply(current)
      const s=Math.hypot(dq.x,dq.y,dq.z)
      const gain=s>1e-9?2*Math.atan2(s,abs(dq.w))/s/dt:0
      raw.set(dq.x,dq.y,dq.z).multiplyScalar(dq.w<0?-gain:gain)
      omega.lerp(raw,1-exp(-dt*40))
      if(ready)alpha.lerp(old.subVectors(raw,old).divideScalar(dt),1-exp(-dt*26))
      old.copy(raw)
      ready=true
    }
    last.copy(current)
    current.invert()
    w.copy(omega).applyQuaternion(current)
    a.copy(alpha).applyQuaternion(current)
    return current
  }
}
function hairSolver(mane){
  // Skin every lock along its original transported guide. Each successive
  // section rotates about the preceding section, keeping arc lengths fixed.
  const bones=[new T.Bone()],locks=[],parts=[...mane.children]
  const axis=V(),q=new T.Quaternion(),v=V(),angles=new T.Euler()
  const spin=rotationSensor(),omega=V(),alpha=V(),inertia=V(),flow=V(),load=V()
  const radius=V(),air=V(),spinSpeed=V(),scratch=V(),tangent=V(),target=V()
  const toCollar=new T.Matrix4(),fromCollar=new T.Matrix4(),correction=new T.Quaternion()
  // A rounded support surface follows the cowl, neck and shoulder caps
  // through chest/head counter-rotation. Project before restoring arc length.
  function contact(p,pad){
    scratch.copy(p).applyMatrix4(toCollar)
    const r=Math.sqrt(scratch.x**2+scratch.z**2)
    const collar=154-56*smooth((r-48)/67)
    const shoulder=106-55*smooth((abs(scratch.z)-12)/68)
    const floor=Math.max(collar,shoulder)+pad
    if(scratch.y<floor+10&&r<148){
      const depth=floor-scratch.y
      // Begin rolling the curl away before contact. Short terminal
      // spans cannot absorb the entire penetration in one frame.
      scratch.y+=smooth((148-r)/32)*(depth>10?depth:(depth+10)**2/40)
      p.copy(scratch).applyMatrix4(fromCollar)
    }
  }
  for(const obj of parts){
    const {position,uv}=obj.geometry.attributes,guide=obj.userData.guide
    const ids=new Uint16Array(position.count*4),w=new Float32Array(ids.length)
    const start=bones.length,n=6
    if(guide){
      const {rows,phase}=guide,tip=rows.at(-1)
      const reach=smooth((-tip[2]-15)/95)*smooth((Math.hypot(tip[0],tip[2])-76)/66)
      const guides=Array.from({length:n+1},(_,i)=>V(...section(rows,i/n)))
      const chain=guides.map((pivot,index)=>{
        const bone=new T.Bone()
        bone.userData.hairStation={pivot:pivot.toArray(),index}
        return bone
      })
      bones.push(...chain)
      const fine=sat((tip[1]-885)/192+.12*sin(phase))
      const spans=[]
      for(let i=1;i<=n;i++){
        const t=i/n,rest=V().subVectors(guides[i],guides[i-1])
        const rate=(53+8*fine)*(1.11-.43*t)
        spans.push({rest,length:rest.length(),pad:section(rows,t)[4]+3,
          pitch:spring(rate,.54),roll:spring(rate,.61),point:guides[i].clone(),velocity:V(),rotation:new T.Quaternion()})
      }
      locks.push({chain,guides,spans,phase,reach,side:tip[0]/155,fine})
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
  const fast=response(37,.4,.63),soft=response(24,.47,.48)
  return (state,dt)=>{
    const {head,wind,headDown,frames,spin:bodySpin=0}=state
    const outer=fast(head,state,dt),inner=soft(head,state,dt)
    const inv=spin(frames.head,dt,omega,alpha)
    if(bodySpin){
      const cappedSpin=Math.max(-6.8,Math.min(6.8,bodySpin))
      omega.add(scratch.set(0,cappedSpin,0).applyQuaternion(inv))
    }
    inertia.copy(head.acceleration).applyQuaternion(inv)
    flow.copy(head.relative).applyQuaternion(inv)
    toCollar.copy(frames.chest).invert().multiply(frames.head)
    toCollar.elements[12]-=897*toCollar.elements[4]
    toCollar.elements[13]-=897*toCollar.elements[5]
    toCollar.elements[14]-=897*toCollar.elements[6]
    fromCollar.copy(toCollar).invert()
    for(const {chain,guides,spans,phase,reach,side,fine} of locks){
      if(!reach)continue
      const lift=mix(inner.free,outer.free,fine)
      const bounce=mix(inner.bounce,outer.bounce,fine)
      const ripple=wind.time*(14+6*fine)+phase
      let bend=0,sweep=0
      v.copy(guides[0])
      for(let i=0;i<spans.length;i++){
        const span=spans[i],t=(i+1)/spans.length
        const {point,velocity,rest,length,rotation}=span
        radius.copy(point);radius.y-=897
        spinSpeed.crossVectors(omega,radius)
        // Apparent acceleration in the moving head frame: translation,
        // Euler, centrifugal and Coriolis terms, in model units/s².
        load.copy(inertia).negate().sub(scratch.crossVectors(alpha,radius))
          .sub(scratch.crossVectors(omega,spinSpeed))
          .addScaledVector(scratch.crossVectors(omega,velocity),-2)
        air.copy(flow).addScaledVector(spinSpeed,-1/speed).addScaledVector(velocity,-1/speed)
        tangent.copy(rest).applyQuaternion(rotation).normalize()
        // Mostly transverse drag. A lock already streaming downwind
        // presents a much smaller area to the flow.
        air.addScaledVector(tangent,-.84*air.dot(tangent))
        const draft=tanh(-air.z*1.32),cross=tanh(air.x*1.8)
        const flutter=(.09+.12*fine)*t*t*sat(air.length()+.22*abs(lift))
        const flex=reach*smooth(t*1.24)*(.94+.24*fine)
        const pitch=-.17-.62*headDown.z+.97*draft+.91*lift+.63*bounce+
          .25*tanh((load.y-load.z)/gravity)+flutter*sin(ripple-6*t)
        const roll=.34*cross+.37*tanh(load.x/2450)+.15*outer.swing+
          side*(.15*draft+.21*lift)+.37*headDown.x+flutter*.6*sin(ripple-7*t+1.7)
        // Propagate the upstream bend, retaining local load at each span.
        // The stiff roots carry the parting, the free tips lag and recoil.
        bend=span.pitch(mix(flex*1.36*tanh(pitch*.86),bend,.22+.33*t),dt)
        sweep=span.roll(mix(flex*roll,sweep,.2+.29*t),dt)
        q.setFromEuler(angles.set(bend,-.31*sweep,sweep))
        axis.copy(rest).applyQuaternion(q)
        target.copy(v).add(axis)
        contact(target,span.pad)
        tangent.subVectors(target,v).setLength(length)
        // Limit angular shock at the short turned-under ends. Apply this
        // in simulation time, even on ticks which are never drawn.
        if(axis.distanceToSquared(tangent)>1e-8)
          q.premultiply(correction.setFromUnitVectors(axis.normalize(),tangent.normalize()))
        if(dt>0)rotation.rotateTowards(q,dt*(17+4*fine))
        else rotation.copy(q)
        q.copy(rotation)
        target.copy(rest).applyQuaternion(q).add(v)
        if(dt>0)velocity.subVectors(target,point).divideScalar(dt)
        point.copy(target)
        if(state.display){
          const bone=chain[i]
          bone.quaternion.copy(q)
          bone.position.subVectors(v,axis.copy(guides[i]).applyQuaternion(q))
          if(i===spans.length-1){
            chain[i+1].quaternion.copy(q)
            chain[i+1].position.subVectors(point,axis.copy(guides[i+1]).applyQuaternion(q))
          }
        }
        v.copy(point)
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
  const pos=V(),dir=V(),probe=V(),q=new T.Quaternion(),local=new T.Matrix4()
  const rest=braid?V(-9,-126,3).normalize():down
  return (state,dt)=>{
    local.identity()
    for(let o=obj.parent;o!==root;o=o.parent){
      o.updateMatrix()
      local.premultiply(o.matrix)
    }
    pos.copy(obj.position).applyMatrix4(local)
    const {acceleration:a,velocity:v,relative}=socket(pos,dt,state.airflow)
    const {flow,wind,gait,air,impact,spin:bodySpin=0}=state
    const spinCent=.16*tanh((bodySpin/8)**2)
    const load=1+.39*tanh(a.y/gravity)+.25*tanh(v.y/800)
    const draft=.69*flow+.12*wind.windLevel+.19*wind.gustEnergy+.32*tanh(-relative.z)
    const k=lamp?.24:gold?.56:braid?.59:.45
    const back=z((k*draft+.39*tanh(a.z/5200)+.17*gait-.54*impact+(braid?spinCent:0)
      +air*(.58-.65*tanh(v.y/810)))/load,dt)
    const spread=(braid?.39:gold?.02:.2)*air*(1-tanh(v.y/900))
    const spinLag=.19*tanh(bodySpin/7.5)
    const side=x((-.24*tanh(a.x/3900)+.08*wind.crossLevel+.17*tanh(relative.x)+.11*gait+spinLag-(lamp?0:(gold?.08:.23)*draft+spread))/load,dt)
    q.setFromRotationMatrix(local).invert()
    dir.set(side,-1,-back).normalize()
    if(gold){
      // A swinging tassel can sweep back towards the hand after its
      // anchor has already cleared it. Slide the silk along the palm,
      // preserving the length of the pendulum and its free spring state.
      for(let length=36;length<=62;length+=26){
        probe.copy(pos).addScaledVector(dir,length)
        const x=probe.x,safe=state.constrainArm(probe,19)
        if(safe>x){
          dir.x+=(safe-x)/length
          dir.normalize()
        }
      }
    }
    dir.applyQuaternion(q)
    if(lamp){
      // Under load the shortened suspension seats against the inner stop.
      // Keep gravity on the free link, but prevent an inverted crook from
      // flipping the crystal through the arch during a windmill.
      dir.lerp(down,smooth(state.pose.slide/195)*.86).normalize()
      dir.x=Math.max(-.17,Math.min(.78,dir.x))
      dir.normalize()
    }
    obj.quaternion.setFromUnitVectors(rest,dir)
  }
}

export function actionPhysics(root,m,j,clothes,wind){
  const {mantle,mane,tiers,sash}=clothes
  const cape=mantleSolver(mantle,m),robe=robeSolver(tiers)
  const hair=hairSolver(mane),ribbon=ribbonSolver(sash)
  const cuffs=[],pendulums=[],braid=[],flame=root.getObjectByName('Candlelight')
  const sleeves=sides.map(id=>({id,solve:response(32,.54,.48),inflate:spring(27,.57),
    elbow:'elbow'+id,wrist:'wrist'+id}))
  root.traverse(o=>{
    if(o.userData.pendulum)pendulums.push(pendulum(root,o))
    if(o.userData.cuff)cuffs.push(o)
    if(o.material===m.braid||o.name==='Braid tassel anchor')braid.push(o)
  })
  const frames={},points={},probes={},ids=Object.keys(j)
  for(const name of ids){
    frames[name]=new T.Matrix4()
    points[name]=V()
  }
  for(const id of ['head','chest','spine','pelvis','elbowL','elbowR','wristL','wristR','kneeL','kneeR','hipL','hipR'])probes[id]=sensor()
  const arm=armEnvelope(points)
  const state={wind,points,frames,headDown:V(),flow:0,spin:0,airflow:V(),constrainArm:arm}
  const invHead=new T.Matrix4()
  const smoothFlow=spring(13,.81),smoothSpin=spring(20,.76)
  let fallSpeed=0,shock=0,lastTurn=null
  return (p,dt,display)=>{
    state.display=display
    wind.step(dt)
    const turnNow=p.turn||0
    const rawSpin=dt>0&&lastTurn!==null?Math.max(-13,Math.min(13,(turnNow-lastTurn)/dt)):0
    lastTurn=turnNow
    state.spin=smoothSpin(rawSpin,dt)
    // Joints are in parent-first order. Leave the scene's world matrices
    // untouched, even when five differently scaled rigs share a single plate.
    // The gait is in place. Add the missing forward transport to the
    // measured socket velocity when forming v_air - v_socket.
    state.flow=sat(smoothFlow(p.slip,dt))
    state.airflow.set(370*wind.crossLevel+135*wind.windLevel*sin(wind.dirAngle)+165*tanh(state.spin/7.5),
      60*wind.gustEnergy,-1320*state.flow-390*wind.windLevel)
    for(const id of ids){
      const bone=j[id]
      bone.updateMatrix()
      const f=frames[id].copy(bone.matrix)
      if(bone.parent!==root)f.premultiply(frames[bone.parent.name])
      points[id].setFromMatrixPosition(f)
      if(probes[id])state[id]=probes[id](points[id],dt,state.airflow)
    }
    state.headDown.set(0,-1,0).transformDirection(invHead.copy(frames.head).invert())
    state.gait=p.beat*sat(2.7*p.slip)
    const clearance=Math.min(p.hL,p.hR)
    const verticalSpeed=state.chest.velocity.y
    // Ground reaction only after a substantial airborne drop. Keep the
    // impulse through the catch, then let the springs dissipate it.
    state.air=smooth((points.pelvis.y-542)/112)*smooth((clearance+5)/70)
    fallSpeed=Math.max(fallSpeed*exp(-dt*4),-verticalSpeed*state.air)
    shock*=exp(-dt*14)
    if(clearance<12&&fallSpeed>640&&state.chest.acceleration.y>0){
      shock=sat(fallSpeed/1050);fallSpeed=0
    }
    state.impact=shock
    state.pose=p
    arm.update()
    // Solve garments strictly inside-out:
    // 1) Two-tier pleated skirt (inner underskirt -> outer tunic, publishes skirtOuter)
    // 2) Indigo sash tail (strictly outside skirtOuter & clear of right arm)
    // 3) Double-layer cape (strictly outside torso, bishop sleeves, skirtOuter, and velvet over organza)
    robe(state,dt);ribbon(state,dt);cape(state,dt);hair(state,dt)
    for(const {id,solve,inflate,elbow,wrist} of sleeves){
      const b=solve(state[elbow],state,dt)
      const forearm=state[wrist],hinge=state[elbow]
      const sweep=tanh((forearm.velocity.z-hinge.velocity.z)/710)
      const bloom=inflate(.63*abs(sweep)+.41*b.free+.42*b.pulse.at(.78)+.29*b.pressure,dt)
      for(const o of cuffs)if(o.userData.cuff===id){
        wind.applyMorph(o)
        const w=o.morphTargetInfluences
        w[0]-=1.37*b.bounce+.87*b.free
        w[1]+=.53*sweep+.32*b.pressure
        w[3]+=.74*b.trail;w[4]+=.64*b.swing+.43*b.cross
        w[5]+=bloom
      }
    }
    for(const obj of braid){
      if(obj.isMesh)wind.applyMorph(obj)
      else wind.applyAnchor(obj,dt)
    }
    for(const solve of pendulums)solve(state,dt)
    wind.applyFlame(flame,wind.time)
  }
}
