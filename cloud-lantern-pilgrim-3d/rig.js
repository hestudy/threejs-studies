// The atlas sculpts are built once in their original (+Z forward) bind space.
// All skinning and IK use model coordinates so instances can be freely staged.
import * as T from 'three'
import {V,group,loft,plume,smooth,sat,sin,cos} from './sculpt.js'
import {tunic,sleeve,boot} from './character.js'
import {portrait} from './portrait.js'
import {cape} from './cape.js'
import {staff} from './prop.js'
import {hand,gripHeight,openHandFrame} from './hands.js'
import {Locomotion} from './motions.js'
import {WindSimulation} from './physics.js'
import {actionPhysics} from './cloth-physics.js'

const Q=()=>new T.Quaternion()
const euler=new T.Euler(),from=V(),to=V()
function turn(out,x,y=0,z=0,order='YXZ'){
  return out.setFromEuler(euler.set(x,y,z,order))
}
const align=(out,v,d)=>out.setFromUnitVectors(from.copy(v).normalize(),to.copy(d).normalize())
const down=V(0,-1,0),hipY=566,kneeY=306,ankleY=57,ballY=14,ballZ=58
const thigh=hipY-kneeY,shin=kneeY-ankleY
const sides=[['L',1],['R',-1]]
const toeWeight=z=>smooth((z-30)/56)

function skeleton(root){
  const joints={},bones=[]
  function joint(parent,name,x,y,z){
    const bone=new T.Bone()
    bone.name=name
    bone.position.set(x,y,z)
    parent.add(bone)
    bone.userData.index=bones.length
    bones.push(bone)
    return joints[name]=bone
  }
  const pelvis=joint(root,'pelvis',0,hipY,0)
  const spine=joint(pelvis,'spine',0,665-hipY,0)
  const chest=joint(spine,'chest',0,64,0)
  const neck=joint(chest,'neck',0,123,0)
  joint(neck,'head',0,45,0)
  for(const [id,s] of sides){
    const hip=joint(pelvis,'hip'+id,43*s,0,0)
    const knee=joint(hip,'knee'+id,0,-thigh,0)
    const ankle=joint(knee,'ankle'+id,0,-shin,0)
    joint(ankle,'toe'+id,0,ballY-ankleY,ballZ)
    const shoulder=joint(chest,'shoulder'+id,77*s,52,0)
    const elbow=joint(shoulder,'elbow'+id,49*s,-130,20)
    const wrist=joint(elbow,'wrist'+id,46*s,-151,24)
    if(s<0){
      // Pivot on the second/third metacarpal bridge. This places the
      // hand's collision guide on the thumb side of the resting arc.
      const mcp=V(-11,49,-.4).applyMatrix4(openHandFrame().setPosition(0,0,0))
      joint(wrist,'fingersR',-mcp.x,mcp.y,mcp.z)
    }
    else wrist.position.setLength(192)
  }
  root.updateMatrixWorld(true)
  return {joints,skin:new T.Skeleton(bones)}
}

function meshes(g){
  const all=[]
  g.traverse(o=>{if(o.isMesh)all.push(o)})
  return all
}
// Every skinned part shares a palette and the same identity bind matrix.
// The original five relative morph channels run before GPU skinning.
function bind(root,skin,obj,bones,weight){
  const geo=obj.geometry
  obj.updateWorldMatrix(true,false)
  geo.applyMatrix4(obj.matrixWorld)
  const p=geo.attributes.position,indices=new Uint16Array(4*p.count),weights=new Float32Array(4*p.count)
  const ids=bones.map(b=>b.userData.index)
  for(let i=0;i<p.count;i++){
    const w=weight(p.getX(i),p.getY(i),p.getZ(i))
    indices.set(ids,4*i);weights.set(w,4*i)
  }
  geo.setAttribute('skinIndex',new T.BufferAttribute(indices,4))
  geo.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
  const mesh=new T.SkinnedMesh(geo,obj.material)
  mesh.name=obj.name||obj.parent.name+' • '+obj.material.name
  mesh.castShadow=obj.castShadow;mesh.receiveShadow=obj.receiveShadow
  mesh.userData=obj.userData
  mesh.frustumCulled=false
  mesh.bind(skin,new T.Matrix4())
  obj.removeFromParent()
  root.add(mesh)
  return mesh
}
function legs(root,m,j,skin){
  let tread
  for(const [id,s] of sides){
    const g=group(null,'Wrapped boot',43*s)
    boot(g,m,s,false)
    const hip=j['hip'+id],knee=j['knee'+id],ankle=j['ankle'+id],toe=j['toe'+id]
    for(const part of meshes(g)){
      const foot=bind(root,skin,part,[knee,ankle,toe],(x,y,z)=>{
        const cuff=smooth((y-47)/64)*(1-smooth((z-26)/30))
        const t=toeWeight(z)
        return [cuff*(1-t),(1-cuff)*(1-t),t]
      })
      if(!tread&&part.material===m.sole){
        // Retain the actual support surface including the bevel at the toe.
        const pos=foot.geometry.attributes.position
        tread=new Float64Array(3*pos.count)
        for(let i=0;i<pos.count;i++){
          tread[3*i]=pos.getY(i)
          tread[3*i+1]=pos.getZ(i)
          tread[3*i+2]=toeWeight(pos.getZ(i))
        }
      }
    }
    const leg=loft(g,m.obsidian,[[79,17,19],[135,20,22],[183,23,26],[238,29,31],
      [273,26,29],[300,27,28,0,4],[323,29,31],[356,30,33],[425,32,35],[492,32,36],[534,28,32],[572,19,26]])
    bind(root,skin,leg,[hip,knee,ankle],(x,y)=>{
      const t=smooth((y-262)/90),a=.36*smooth((129-y)/57)
      return [t,1-t-a,a]
    })
  }
  return tread
}
function arms(root,m,j,skin){
  const gripAxis=group(null,'Grip axis',262,867,272)
  gripAxis.rotation.set(0,-.82,-.237,'YXZ')
  const rod=staff(m,{angle:.237})
  rod.position.y=-gripHeight;gripAxis.add(rod)
  const grip=hand(gripAxis,m,'grip')
  // The grip sculpt is already fit to the faceted lathe. Reorient the
  // complete forearm from the flight socket, never rescale the fingers.
  const socket=V(-42,-23,-8)
  const original=socket.clone().applyMatrix4(gripAxis.matrix).sub(V(121,753,81))
  const rest=align(Q(),original,j.wristL.position).multiply(gripAxis.quaternion)
  gripAxis.position.copy(socket).negate().applyQuaternion(rest)
  gripAxis.quaternion.copy(rest)
  j.wristL.add(gripAxis)
  // Mirror the resting sculpt's transverse axis as a rotation axis.
  const frame=openHandFrame(),local=V()
  const curlAxis=V().setFromMatrixColumn(frame,0).multiply(V(1,-1,-1))
  const intoPalm=frame.invert()
  for(const [id,s] of sides){
    const shoulder=j['shoulder'+id],elbow=j['elbow'+id],wrist=j['wrist'+id]
    const g=group(null,'Bishop sleeve')
    sleeve(g,m,false,s,true)
    const origin=V(s*126,651,20),axis=wrist.position.clone().normalize()
    const forearm=(x,y,z)=>(x-origin.x)*axis.x+(y-origin.y)*axis.y+(z-origin.z)*axis.z
    const arm=plume(g,m.obsidian,[[s*81,772,0,13,13],[s*98,738,6,25,24],
      [s*117,683,15,22,23],[s*126,651,20,21,21],[s*132,633,23,19,19]])
    arm.name='Upper arm '+id
    for(const part of meshes(g)){
      if(part.userData.windRig)part.userData.cuff=id
      bind(root,skin,part,[shoulder,elbow,wrist],(x,y,z)=>{
        const t=forearm(x,y,z),e=smooth((t+74)/126),w=.16*smooth((t-18)/82)
        return [1-e,e-w,w]
      })
    }
    const palm=s===1?grip:hand(g,m,'relaxed',s)
    const bones=[shoulder,elbow,wrist]
    if(s<0)bones.push(j.fingersR)
    bind(root,skin,palm,bones,(x,y,z)=>{
      const dist=forearm(x,y,z),end=dist-wrist.position.length()
      const a=.28*smooth((38-dist)/50),w=smooth((end+58)/54)
      if(s>0)return [a,1-a-w,w]
      // Follow the oblique MCP row. The opposed thumb sits on the
      // radial, palmward side of the web and stays with the wrist.
      local.set(-x,y,z).applyMatrix4(intoPalm)
      const ulnar=smooth((local.x+5)/24)
      const thumb=smooth((-local.x-13)/8)*smooth((local.z-6)/9)*(1-smooth((local.y-60)/10))
      const f=smooth((local.y-35+7*ulnar)/30)*(1-thumb)
      return [a,1-a-w,w-f,f]
    })
  }
  return {rest,curlAxis}
}

function clothes(root,m,j){
  const robe=group(null,'Robes')
  tunic(robe,m,false,true)
  const dress=robe.children[0]
  const mantle=cape(null,m,false,true),mask=portrait(null,m,false,true)
  // Keep the cowl, portrait and belt in their original socket frames.
  const hang=(joint,y,obj)=>group(joint,obj.name+' mount',0,-y).add(obj)
  hang(j.chest,729,mantle)
  hang(j.head,897,mask)
  const sash=dress.getObjectByName('Pressed cross-wrap and hip drape')
  const tiers=dress.children.filter(o=>/pleated|underskirt/.test(o.name))
  for(const tier of tiers)root.add(tier)
  hang(j.spine,665,sash)
  for(const piece of [...dress.children]){
    if(piece.isMesh&&piece.material===m.obsidian)hang(j.neck,852,piece)
    else hang(j.chest,729,piece)
  }
  return {mantle,mane:mask.getObjectByName('Wind-swept silver'),tiers,sash}
}

// Evaluate the lowest sole ordinate for the SAME weighted two-hinge
// transform used by the shader. Yaw and lateral placement do not affect it.
function support(tread,pitch,bend){
  const c=cos(pitch),s=sin(pitch),ct=cos(pitch+bend),st=sin(pitch+bend)
  let low=Infinity
  for(let i=0;i<tread.length;i+=3){
    const y=tread[i],z=tread[i+1],w=tread[i+2]
    const height=c*(y-ankleY)-s*z+w*((ct-c)*(y-ballY)-(st-s)*(z-ballZ))
    if(height<low)low=height
  }
  return -low
}
function twoBone(first,second,origin,target,pole,upper,lower){
  const vector=second.subVectors(target,origin),dist=Math.min(vector.length(),upper+lower-.08)
  const along=(upper*upper-lower*lower+dist*dist)/(2*dist)
  vector.normalize()
  pole.addScaledVector(vector,-vector.dot(pole)).normalize()
  first.copy(vector).multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-along*along)))
  vector.multiplyScalar(dist).sub(first)
}
function localRotation(bone,parent,rotation){
  bone.quaternion.copy(parent).invert().multiply(rotation)
}
// Reuse all IK working frames. A stance correction and a shoulder solve
// share the same scratch limb once the knee rotations have been committed.
function articulation(j,tread,grip){
  const body=Q(),waist=Q(),trunk=Q(),neck=Q(),upper=Q(),lower=Q(),tmp=Q(),handle=Q()
  const pole=V(),first=V(),second=V(),hinge=V(),lateral=V(),origin=V(),targetL=V()
  const offsetL=V(),up=V(),socket=V(-42,-23,-8),inverseGrip=grip.rest.clone().invert()
  const targets=sides.map(([id,s])=>({hip:j['hip'+id],id,s,offset:V(),target:V(),pitch:0,bend:0}))
  return function articulate(p){
    const pelvis=j.pelvis.position
    turn(body,p.pelvisPitch,p.yaw,p.bank)
    j.pelvis.quaternion.copy(body)
    pelvis.set(p.x,p.y,p.z)
    for(const leg of targets){
      const {hip,id,s,offset,target}=leg
      leg.pitch=p['foot'+id];leg.bend=p['toe'+id]
      offset.copy(hip.position).applyQuaternion(body)
      target.set(s*p.width,support(tread,leg.pitch,leg.bend)+p['h'+id],p['z'+id])
      const dx=p.x+offset.x-target.x,dz=p.z+offset.z-target.z
      // Limit reach at the pelvis, never lengthen a leg or lift a planted foot.
      pelvis.y=Math.min(pelvis.y,target.y-offset.y+Math.sqrt((thigh+shin-1.6)**2-dx*dx-dz*dz))
    }
    for(const {hip,id,s,offset,target,pitch,bend} of targets){
      const track=s*p['track'+id]
      pole.set(sin(track),0,cos(track))
      twoBone(first,second,offset.add(pelvis),target,pole,thigh,shin)
      // Transport a shared flexion axis through the knee. In particular the
      // shin should not spin about its long axis when the heel folds up.
      hinge.crossVectors(first,second).normalize()
      align(upper,down,first)
      lateral.set(1,0,0).applyQuaternion(upper)
      upper.premultiply(align(tmp,lateral,hinge))
      align(lower,first,second).multiply(upper)
      localRotation(hip,body,upper)
      localRotation(j['knee'+id],upper,lower)
      localRotation(j['ankle'+id],lower,turn(tmp,pitch,s*p['splay'+id]))
      j['toe'+id].rotation.x=bend
    }
    // World-space spine targets let the eye line settle independently of
    // pelvic motion. The rib cage and scapulae also translate on inhalation.
    turn(waist,p.lumbar,p.waistYaw,p.waistRoll)
    turn(trunk,p.lean,p.twist,p.tilt)
    turn(neck,p.neckPitch,p.neckYaw,p.neckRoll)
    j.chest.position.y=64+p.ribs
    j.neck.position.y=123+p.suspension
    localRotation(j.spine,body,waist)
    localRotation(j.chest,waist,trunk)
    localRotation(j.neck,trunk,neck)
    localRotation(j.head,neck,turn(tmp,p.nod,p.look,p.tip))
    j.shoulderR.position.set(-77,52+p.liftR,p.protractR)
    j.shoulderL.position.set(77,52+p.liftL,p.protractL)
    turn(upper,p.arm,p.sweep,-p.spread)
    lower.copy(upper).multiply(turn(tmp,-p.bend,0,p.inward))
    localRotation(j.shoulderR,trunk,upper)
    localRotation(j.elbowR,upper,lower)
    j.wristR.rotation.set(p.wrist,p.pronate,p.deviate)
    j.fingersR.quaternion.setFromAxisAngle(grip.curlAxis,1.22*p.fingers)
    const shoulderY=pelvis.y+offsetL.copy(j.spine.position).applyQuaternion(body).y+
      offsetL.copy(j.chest.position).applyQuaternion(waist).y+offsetL.copy(j.shoulderL.position).applyQuaternion(trunk).y
    twoBone(first,second,origin,targetL.set(p.reach,p.raise,p.forward),pole.set(p.elbowOut,-1,p.elbowBack),
      j.elbowL.position.length(),j.wristL.position.length())
    const lift=align(upper,j.elbowL.position,first),carry=align(lower,j.wristL.position,second)
    localRotation(j.shoulderL,trunk,lift)
    localRotation(j.elbowL,lift,carry)
    // Incline the full-length pole outboard whenever compression lowers the
    // hand. Solve for the ferrule instead of translating the hand off its grip.
    let out=p.out
    turn(handle,p.staff,0,out,'ZXY').multiply(turn(tmp,0,p.hook))
    up.set(0,gripHeight,0).add(socket).applyQuaternion(handle)
    const height=shoulderY+first.y+second.y-12
    // Round the approach to the floor over the last few centimetres. Use
    // the solved wrist, including any reach limit, as the actual pivot.
    const gap=height-up.y
    if(gap<18){
      const limit=gap< -18?height:up.y-(18-gap)**2/72
      out+=Math.acos(sat(limit/Math.hypot(up.x,up.y)))-Math.atan2(-up.x,up.y)
      turn(handle,p.staff,0,out,'ZXY').multiply(turn(tmp,0,p.hook))
    }
    localRotation(j.wristL,carry,handle.multiply(inverseGrip))
  }
}

export function riggedCharacter(m,action='stand',wind=new WindSimulation('calm')){
  const root=group(null,'root')
  const {joints,skin}=skeleton(root)
  const tread=legs(root,m,joints,skin),grip=arms(root,m,joints,skin)
  const costume=clothes(root,m,joints)
  const articulate=articulation(joints,tread,grip)
  const motion=new Locomotion(action)
  const simulate=actionPhysics(root,m,joints,costume,wind)
  // Keep the phase, socket derivatives and all material history on the
  // same clock regardless of render cadence. Carry partial ticks forward.
  const tick=1/60
  let remainder=0
  function sample(dt,display){
    const p=motion.step(dt)
    articulate(p)
    simulate(p,dt,display)
  }
  function step(dt,display=true){
    if(!Number.isFinite(dt)||dt<0)return
    remainder+=dt
    const steps=Math.floor(remainder/tick+1e-9)
    remainder-=steps*tick
    for(let i=0;i<steps;i++)sample(tick,display&&i===steps-1)
  }
  sample(0,true)
  return {root,joints,skin,motion,wind,step,play:name=>motion.play(name)}
}
