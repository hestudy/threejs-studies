// The atlas sculpts are built once in their original (+Z forward) bind space.
// All skinning and IK use model coordinates so instances can be freely staged.
import * as T from 'three'
import {V,group,loft,plume,smooth,sat,sin,cos} from './sculpt.js'
import {tunic,sleeve,boot} from './character.js'
import {portrait} from './portrait.js'
import {cape} from './cape.js'
import {staff,crookPath} from './prop.js'
import {staffTrail} from './staff-trail.js'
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
    // The radius turns inside the loose cuff. Keep this axial motion
    // separate from wrist flexion so the hand mesh cannot pinch shut.
    const forearm=joint(elbow,'forearm'+id,0,0,0)
    const wrist=joint(forearm,'wrist'+id,46*s,-151,24)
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
// The open and closed hand sculpts share the same subdivision cage. Use
// the actual fitted grip as a morph, mirrored about the shaft in wrist
// bind space. The proximal forearm stays inside the original sleeve.
export const handSpacing=78
function gripMorph(palm,closed,rest,wrist){
  const geo=palm.geometry,v=V(),open=V(),local=V(),socket=V(42,-23,-8)
  const frame=openHandFrame().invert()
  // Unroll the phalanges along the tangent before the pole enters the
  // web. The intermediate arc keeps the tips outside the wood as they
  // curl. Direct interpolation from the relaxed hand cuts across the rod.
  const limits=[0,1.7,Math.PI*2],shapes=limits.map(()=>geo.clone())
  for(let i=0;i<closed.count;i++){
    open.fromBufferAttribute(geo.attributes.position,i)
    local.set(-open.x,open.y,open.z).applyMatrix4(frame)
    const x=-closed.getX(i),y=closed.getY(i),z=closed.getZ(i)
    const radius=Math.hypot(x,z),r=Math.max(13.24,radius)
    let angle=Math.atan2(-x,-z)
    // The opposing thumb and the long fingers meet at the polar seam.
    if(angle< -1.6&&local.y>61)angle+=2*Math.PI
    if(angle>1.6&&local.x< -21&&local.z>5&&local.y<=61)angle-=2*Math.PI
    const join=smooth((open.y-wrist.y)/35)*smooth((open.distanceTo(wrist)-27)/48)
    for(let k=0;k<3;k++){
      const arc=Math.min(angle,limits[k])
      const radiusAt=r+(k===2?0:10*smooth((39-radius)/15))
      const length=(angle-arc)*18
      v.set(-sin(arc)*radiusAt-cos(arc)*length,y,-cos(arc)*radiusAt+sin(arc)*length)
      v.sub(socket).applyQuaternion(rest).add(wrist).lerp(open,join)
      shapes[k].attributes.position.setXYZ(i,v.x,v.y,v.z)
    }
  }
  for(const shape of shapes)shape.computeVertexNormals()
  for(const attr of ['position','normal'])geo.morphAttributes[attr]=shapes.map(g=>g.attributes[attr])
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
  const restR=new T.Quaternion(rest.x,-rest.y,-rest.z,rest.w)
  const closed=grip.geometry.attributes.position.clone()
  let rightHand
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
    if(s<0)gripMorph(palm,closed,restR,wrist.getWorldPosition(V()))
    const bones=[shoulder,j['forearm'+id],wrist]
    if(s<0)bones.push(j.fingersR)
    const bound=bind(root,skin,palm,bones,(x,y,z)=>{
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
    if(s<0)rightHand=bound
  }
  return {rest,restR,curlAxis,rod,rightHand}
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
// Solve in model space relative to the right shoulder. Derive the rear
// grip from the *solved* left wrist and the floor-corrected shaft.
function articulation(root,j,tread,grip){
  const body=Q(),waist=Q(),trunk=Q(),neck=Q(),upper=Q(),lower=Q(),tmp=Q(),handle=Q()
  const pole=V(),first=V(),second=V(),hinge=V(),lateral=V(),origin=V(),targetL=V()
  const offsetL=V(),up=V(),probe=V(),socket=V(-42,-23,-8),inverseGrip=grip.rest.clone().invert()
  const rollAxis=j.wristL.position.clone().normalize()
  const rollR=j.wristR.position.clone().normalize()
  const shoulders=V(),rear=V(),radial=V(),tangent=V(),shaft=V(),targetR=V()
  const preload=Q(),preAxis=V(),scapula=V()
  // Rotate the reference frame up with the arms. The shortest rotation
  // from a hanging bind pose becomes singular directly above the shoulder.
  function lifted(q,bone,direction){
    return align(q,preAxis.copy(bone.position).applyQuaternion(preload),direction).multiply(preload)
  }
  const handFrame=new T.Matrix4(),palmR=Q(),inverseR=grip.restR.clone().invert()
  const upperR=Q(),lowerR=Q(),desired=Q(),aim=Q()
  const socketRoll=turn(Q(),0,-Math.atan2(8,42))
  // Solve in model space relative to the right shoulder. Derive the rear
  // grip from the *solved* left wrist and the floor-corrected shaft.
  function rearHand(p){
    const w=smooth(p.twoHand/.86)
    const ready=smooth((p.twoHand-.32)/.27),curl=smooth((p.twoHand-.85)/.15)
    const shape=grip.rightHand.morphTargetInfluences
    shape[0]=ready*(1-curl)**2
    shape[1]=ready*2*curl*(1-curl)
    shape[2]=ready*curl*curl
    j.forearmR.quaternion.identity()
    if(w<=0)return
    const spacing=p.spacing??handSpacing
    shaft.set(0,1,0).applyQuaternion(handle)
    rear.copy(socket).negate().applyQuaternion(handle).add(first).add(second)
      .add(shoulders).addScaledVector(shaft,-spacing)
    // Face the palm in towards the wood, with the ulna outside the
    // return path. Lowering the non-charged elbow pole slightly (-0.92)
    // raises the (-rear + 355*pole) antipode above the level horizontal
    // sweep plane while keeping the wrist aligned with the posterior forearm.
    pole.set(-1,-.92+1.09*p.charge,-.18+.39*p.charge)
    radial.copy(rear).negate().addScaledVector(pole,355).projectOnPlane(shaft).normalize()
    tangent.crossVectors(radial,shaft)
    palmR.setFromRotationMatrix(handFrame.makeBasis(radial,shaft,tangent)).multiply(socketRoll)
    targetR.set(42,-23,-8).applyQuaternion(palmR).add(rear)
    // Let the scapula glide forward before the elbow reaches lockout.
    const reach=targetR.length(),excess=reach-282
    if(excess>0){
      scapula.copy(targetR).multiplyScalar(w*excess**2/((excess+14)*reach))
      targetR.sub(scapula)
      j.shoulderR.position.add(scapula.applyQuaternion(tmp.copy(trunk).invert()))
    }
    twoBone(first,second,origin,targetR,pole,j.elbowR.position.length(),j.wristR.position.length())
    // Blend the shoulder, forearm and local flexion independently.
    // A world-space hand slerp can reverse sign as the elbow passes 180°.
    upperR.slerp(lifted(tmp,j.elbowR,first),w)
    const ik=lifted(aim,j.wristR,second)
    lowerR.slerp(ik,w)
    localRotation(j.shoulderR,trunk,upperR)
    localRotation(j.elbowR,upperR,lowerR)
    const hand=tmp.copy(ik).invert().multiply(palmR).multiply(inverseR)
    const dot=hand.x*rollR.x+hand.y*rollR.y+hand.z*rollR.z
    const twist=desired.set(rollR.x*dot,rollR.y*dot,rollR.z*dot,hand.w).normalize()
    j.forearmR.quaternion.slerp(twist,w)
    j.wristR.quaternion.slerp(twist.invert().multiply(hand),w)
  }
  const targets=sides.map(([id,s])=>({hip:j['hip'+id],id,s,offset:V(),target:V(),pitch:0,bend:0}))
  return function articulate(p){
    root.rotation.y=p.turn||0
    const pelvis=j.pelvis.position
    turn(body,p.pelvisPitch,p.yaw,p.bank)
    j.pelvis.quaternion.copy(body)
    pelvis.set(p.x,p.y,p.z)
    for(const leg of targets){
      const {hip,id,s,offset,target}=leg
      leg.pitch=p['foot'+id];leg.bend=p['toe'+id]
      offset.copy(hip.position).applyQuaternion(body)
      target.set(
        s*p.width+(s>0?p.stepX:0)+(p['stepX'+id]||0),
        support(tread,leg.pitch,leg.bend)+p['h'+id],
        p['z'+id]
      )
      const dx=p.x+offset.x-target.x,dz=p.z+offset.z-target.z
      // Limit reach at the pelvis, never lengthen a leg or lift a planted foot.
      pelvis.y=Math.min(pelvis.y,target.y-offset.y+Math.sqrt(Math.max(0,(thigh+shin-1.6)**2-dx*dx-dz*dz)))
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
    turn(preload,-1.56*p.charge)
    j.shoulderR.position.set(-77-32*p.charge,52+p.liftR,p.protractR)
    j.shoulderL.position.set(77+32*p.charge,52+p.liftL,p.protractL)
    turn(upper,p.arm,p.sweep,-p.spread)
    lower.copy(upper).multiply(turn(tmp,-p.bend,0,p.inward))
    localRotation(j.shoulderR,trunk,upper)
    localRotation(j.elbowR,upper,lower)
    j.wristR.rotation.set(p.wrist,p.pronate,p.deviate)
    j.fingersR.quaternion.setFromAxisAngle(grip.curlAxis,1.22*p.fingers*(1-p.twoHand))
    upperR.copy(upper);lowerR.copy(lower)
    shoulders.subVectors(j.shoulderL.position,j.shoulderR.position).applyQuaternion(trunk)
    const shoulderY=pelvis.y+offsetL.copy(j.spine.position).applyQuaternion(body).y+
      offsetL.copy(j.chest.position).applyQuaternion(waist).y+offsetL.copy(j.shoulderL.position).applyQuaternion(trunk).y
    targetL.set(p.reach,p.raise,p.forward)
    if(p.guide>0){
      // During the shared lift, choreograph the centre of the front
      // fist relative to the moving shoulder girdle, not either elbow.
      turn(handle,p.staff,0,p.out,'ZXY').multiply(turn(tmp,0,p.hook))
      probe.copy(socket).applyQuaternion(handle).addScaledVector(shoulders,-.5)
      probe.x+=p.gripX;probe.y+=p.gripY;probe.z+=p.gripZ
      targetL.lerp(probe,p.guide)
    }
    twoBone(first,second,origin,targetL,pole.set(p.elbowOut,-1+p.charge*.86,p.elbowBack),
      j.elbowL.position.length(),j.wristL.position.length())
    const lift=lifted(upper,j.elbowL,first),carry=lifted(lower,j.wristL,second)
    localRotation(j.shoulderL,trunk,lift)
    localRotation(j.elbowL,lift,carry)
    // Incline the full-length pole outboard whenever compression lowers the
    // hand. Solve for the ferrule instead of translating the hand off its grip.
    const gripY=gripHeight-p.slide
    grip.rod.position.y=-gripY
    let out=p.out
    turn(handle,p.staff,0,out,'ZXY').multiply(turn(tmp,0,p.hook))
    up.set(0,gripY,0).add(socket).applyQuaternion(handle)
    const height=shoulderY+first.y+second.y-12
    // Round the approach to the floor over the last few centimetres. Use
    // the solved wrist, including any reach limit, as the actual pivot.
    let gap=height-up.y
    // When the weapon inverts, support the underside of the actual brass
    // curve. Its lowest point changes with bearing, especially on a cancel.
    if(p.slide>0&&cos(p.staff)*cos(out)<0){
      for(const [x,y,z,r] of crookPath){
        probe.set(-x,gripY-y,-z).add(socket).applyQuaternion(handle)
        const clearance=height-probe.y-r
        if(clearance<gap){gap=clearance;up.copy(probe)}
      }
    }
    if(gap<18){
      const limit=gap< -18?up.y+gap:up.y-(18-gap)**2/72
      const angle=Math.atan2(-up.x,up.y)
      const correction=Math.acos(sat(limit/Math.hypot(up.x,up.y)))
      out+=(angle<0?-correction:correction)-angle
      turn(handle,p.staff,0,out,'ZXY').multiply(turn(tmp,0,p.hook))
    }
    // Swing/twist decomposition in the forearm bind frame. The radius
    // rolls about its own axis, leaving the solved grip and IK end fixed.
    const hand=tmp.copy(carry).invert().multiply(handle).multiply(inverseGrip)
    const dot=hand.x*rollAxis.x+hand.y*rollAxis.y+hand.z*rollAxis.z
    const roll=j.forearmL.quaternion.set(rollAxis.x*dot,rollAxis.y*dot,rollAxis.z*dot,hand.w).normalize()
    j.wristL.quaternion.copy(roll).invert().multiply(hand)
    rearHand(p)
  }
}

export function riggedCharacter(m,action='stand',wind=new WindSimulation('calm')){
  const root=group(null,'root')
  const {joints,skin}=skeleton(root)
  const tread=legs(root,m,joints,skin),grip=arms(root,m,joints,skin)
  const costume=clothes(root,m,joints)
  const articulate=articulation(root,joints,tread,grip)
  const motion=new Locomotion(action)
  const trail=staffTrail(root,grip.rod)
  const simulate=actionPhysics(root,m,joints,costume,wind)
  // Keep the phase, socket derivatives and all material history on the
  // same clock regardless of render cadence. Carry partial ticks forward.
  const tick=1/60
  let remainder=0
  function sample(dt,display){
    const p=motion.step(dt)
    articulate(p)
    simulate(p,dt,display)
    trail(p,dt,display)
  }
  // The field reads the same fixed-tick clock before projecting collisions.
  const tickCount=dt=>Math.floor((remainder+dt)/tick+1e-9)
  const nextStep=dt=>tickCount(dt)*tick
  function step(dt,display=true){
    if(!Number.isFinite(dt)||dt<0)return
    const steps=tickCount(dt)
    remainder+=dt-steps*tick
    for(let i=0;i<steps;i++)sample(tick,display&&i===steps-1)
  }
  sample(0,true)
  return {root,joints,skin,motion,wind,step,nextStep,play:name=>motion.play(name)}
}
