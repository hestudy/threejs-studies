// Fixed-time CPU regression pass. Coordinates below are model units. The
// stage may turn or scale a character independently of the physics frame.
import * as T from 'three'
import {actions,combo,durations,slamFlight} from './motions.js'
import {strikePoint} from './prop.js'

const V=()=>new T.Vector3()
function segment(){
  const d=V(),v=V()
  let inv,A
  return {
    set(a,b){A=a;d.subVectors(b,a);inv=1/d.lengthSq()},
    distanceSq(p){
      v.subVectors(p,A)
      v.addScaledVector(d,-T.MathUtils.clamp(v.dot(d)*inv,0,1))
      return v.lengthSq()
    }
  }
}

// The porcelain and the skinned locks share portrait coordinates. Bin the
// actual shell vertices into 10-unit cells. Static fringe only needs testing
// once. Moving strands are evaluated after bone transforms at each sample.
function maskProbe(mask,hair){
  const bins=new Map(),p=mask.geometry.attributes.position,v=V()
  const key=(x,y,z)=>x*1000000+y*1000+z
  for(let i=0;i<p.count;i++){
    const point=V().fromBufferAttribute(p,i)
    const cell=key(Math.floor(point.x/10),Math.floor(point.y/10),Math.floor(point.z/10))
    if(!bins.has(cell))bins.set(cell,[])
    bins.get(cell).push(point)
  }
  const samples=[]
  for(const o of hair){
    const {position,skinWeight}=o.geometry.attributes
    const moving=[],fixed=[]
    for(let i=0;i<position.count;i++){
      if(skinWeight.getX(i)===1)fixed.push(i)
      else moving.push(i)
    }
    samples.push({o,moving,fixed})
  }
  function distanceSq(point,low){
    if(Math.abs(point.x)>82||point.z< -22||point.y<897)return low
    const x=Math.floor(point.x/10),y=Math.floor(point.y/10),z=Math.floor(point.z/10)
    for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++)for(let c=z-1;c<=z+1;c++){
      const bucket=bins.get(key(a,b,c))
      if(bucket)for(const q of bucket)low=Math.min(low,q.distanceToSquared(point))
    }
    return low
  }
  let fringe=Infinity,locks=Infinity
  for(const {o,fixed} of samples)for(const i of fixed)fringe=distanceSq(o.getVertexPosition(i,v),fringe)
  return ()=>{
    for(const {o,moving} of samples)for(const i of moving)locks=distanceSq(o.getVertexPosition(i,v),locks)
    return {mask:Math.sqrt(Math.min(fringe,locks)),movingHair:Math.sqrt(locks)}
  }
}

export function checkMotion({root,joints,wind,motion,play,step}){
  const soles=[],cloth=[],hair=[],stations=[],cuffs=[]
  const staff=root.getObjectByName('Starlight • traveller’s crook')
  const link=root.getObjectByName('Gravity pivot')
  const velvet=root.getObjectByName('Constellation velvet').children[0]
  const lining=root.getObjectByName('Sunset organza').children[0]
  const badges=root.getObjectByName('Winged sun & four flight lights').children
  let mask
  root.traverse(o=>{
    const station=o.userData.hairStation
    if(station)stations.push({bone:o,index:station.index,rest:V().fromArray(station.pivot)})
    if(o.userData.cuff)cuffs.push(o)
    if(!o.isMesh)return
    if(o.material.name==='sole')soles.push(o)
    if(o.material.name==='porcelain')mask=o
    if(o.userData.fabric==='hair')hair.push(o)
    if(['skirt','cape','sash'].includes(o.userData.fabric)||o.material.name==='silkGold')cloth.push(o)
  })
  const hairCheck=maskProbe(mask,hair)
  const v=V(),inv=new T.Matrix4(),local=new T.Matrix4()
  const shaft=segment(),lamp=staff.getObjectByName('Starlight • crystal candle lantern')
  const lampCenter=V(),butt=V(),socket=V(),tip=V(),worldTip=V(),upAxis=new T.Vector3(0,1,0)
  const sweep=new T.Box3(),reverseSweep=new T.Box3(),whirl1=new T.Box3(),whirl2=new T.Box3(),slam=new T.Box3()
  const ferrule=[],strikingEnd=[]
  staff.getObjectByName('Walnut & burnished brass').traverse(o=>{
    if(o.material?.name!=='brass')return
    const p=o.geometry.attributes.position,indices=[],top=[]
    for(let i=0;i<p.count;i++){
      if(p.getY(i)<92)indices.push(i)
      if(p.getY(i)>900)top.push(i)
    }
    if(indices.length)ferrule.push({o,indices})
    if(top.length)strikingEnd.push({o,indices:top})
  })
  lamp.traverse(o=>{
    if(o.isMesh&&['brass','crystal'].includes(o.material.name)){
      strikingEnd.push({o,indices:Array.from({length:o.geometry.attributes.position.count},(_,i)=>i)})
    }
  })
  const points=Object.fromEntries(Object.keys(joints).map(k=>[k,V()]))
  const limbs=['L','R'].map(id=>({
    id,thigh:segment(),arm:segment(),forearm:segment(),
    sole:soles.find(o=>o.geometry.attributes.skinIndex.getX(0)===joints['knee'+id].userData.index)
  }))
  const torso=segment(),neck=segment(),palm=segment()
  const hinge=root.getObjectByName('Braid gravity hinge')
  const pearl=hinge.getObjectByName('Bound silk tassel')
  const gold=root.getObjectByName('Sash tassel anchor').getObjectByName('Bound silk tassel')
  const check=(ok,message)=>{
    if(!ok)throw Error(motion.action+' at phase '+motion.phase.toFixed(3)+' · '+message)
  }
  check(ferrule.length,'missing ferrule')
  const result={treadError:0,staff:Infinity,crook:Infinity,shaftHead:Infinity,shaftCape:Infinity,lampCape:Infinity,cape:Infinity,organza:Infinity,skirt:Infinity,sash:Infinity,
    tassel:Infinity,thigh:Infinity,knee:Infinity,skirtArm:Infinity,sashArm:Infinity,capeBody:Infinity,capeArm:Infinity,capeForearm:Infinity,
    velvetOverOrganza:Infinity,sashOutsideSkirt:Infinity,upperOutsideLower:Infinity,badgeError:0,
    hairRootError:0,hairLengthError:0,hairExcursion:0,cuffBloom:0}
  const upperSkirt=root.getObjectByName('Upper pleated tunic')?.children.find(o=>o.isMesh&&o.material.name==='tunic')
  const lowerSkirt=root.getObjectByName('Lower linen underskirt')?.children.find(o=>o.isMesh&&o.material.name==='linen')
  const sashMesh=root.getObjectByName('Gold-edged sash tail')?.children.find(o=>o.isMesh&&o.material.name==='sash')
  const phases={},measured=new Set()
  const v2=V(),v3=V(),nIn=V()
  function sample(full){
    root.parent.updateMatrixWorld(true)
    inv.copy(root.matrixWorld).invert()
    for(const [id,o] of Object.entries(joints))points[id].setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv)
    for(const {o,indices} of ferrule){
      local.multiplyMatrices(inv,o.matrixWorld)
      for(const i of indices)result.staff=Math.min(result.staff,o.getVertexPosition(i,v).applyMatrix4(local).y)
    }
    const wielding=motion.action==='swing'
    if(wielding){
      for(const {o,indices} of strikingEnd){
        local.multiplyMatrices(inv,o.matrixWorld)
        for(const i of indices)result.crook=Math.min(result.crook,o.getVertexPosition(i,v).applyMatrix4(local).y)
      }
      local.multiplyMatrices(inv,staff.matrixWorld)
      shaft.set(butt.setFromMatrixPosition(local),socket.set(0,990,0).applyMatrix4(local))
      lampCenter.setFromMatrixPosition(lamp.matrixWorld).applyMatrix4(inv)
      result.shaftHead=Math.min(result.shaftHead,Math.sqrt(shaft.distanceSq(points.head)))
      tip.fromArray(strikePoint).applyMatrix4(local)
      worldTip.copy(tip).applyAxisAngle(upAxis,root.rotation.y)
      const t=motion.swingTime
      if(t>=.28&&t<=.54)sweep.expandByPoint(worldTip)
      if(motion.stage===1)whirl1.expandByPoint(worldTip)
      if(t>=1.12&&t<=1.40)reverseSweep.expandByPoint(worldTip)
      if(motion.stage===2)whirl2.expandByPoint(worldTip)
      if(motion.stage===3)slam.expandByPoint(tip)
      if(t>=combo.release&&t<=combo.touch){
        const target=combo.extension+slamFlight(t)
        check(Math.abs(points.pelvis.y-target)<.002,'leg IK shortened ballistic arc')
      }
      if(t>=2.85&&t<=3.00){
        const {wristL,wristR,elbowL,elbowR,head}=points
        check(Math.min(wristL.y,wristR.y)>head.y+175,'hands below the crown')
        check(elbowL.x>head.x+65&&elbowR.x<head.x-65,'elbows crossed the face')
        check(Math.min(elbowL.y,elbowR.y)>head.y+55,'dropped elbow during windup')
      }
      check(result.crook>=4,'crook/lantern floor '+result.crook)
      check(result.shaftHead>142&&lampCenter.distanceTo(points.head)>250,'weapon crossed portrait')
    }
    let low=Infinity
    for(const {id,thigh,arm,forearm,sole} of limbs){
      local.multiplyMatrices(inv,sole.matrixWorld)
      let height=Infinity
      for(let i=0;i<sole.geometry.attributes.position.count;i++)height=Math.min(height,sole.getVertexPosition(i,v).applyMatrix4(local).y)
      result.treadError=Math.max(result.treadError,Math.abs(height-motion.value['h'+id]))
      low=Math.min(low,height)
      const hip=points['hip'+id],knee=points['knee'+id]
      thigh.set(hip,knee)
      arm.set(points['shoulder'+id],points['elbow'+id])
      forearm.set(points['elbow'+id],points['wrist'+id])
      if(motion.action==='crouch'&&!motion.fade){
        const bend=v.subVectors(knee,hip).angleTo(V().subVectors(points['ankle'+id],knee))*180/Math.PI
        check(bend>105&&bend<118,'crouch flexion '+bend)
      }
    }
    if(wielding&&!motion.fade){
      const lift=slamFlight(motion.swingTime)
      check(lift>.002?low>=lift-.002:low<.002,'unexpected support in staff strike')
    }
    check(result.treadError<.002,'tread height error '+result.treadError)
    check(result.staff>=4,'ferrule clearance '+result.staff)
    if(!full)return low
    torso.set(points.pelvis,points.chest)
    neck.set(points.chest,points.neck)
    palm.set(points.wristR,V().lerpVectors(points.wristR,points.fingersR,1.72))
    const [l,r]=limbs
    for(const o of cloth){
      local.multiplyMatrices(inv,o.matrixWorld)
      const p=o.geometry.attributes.position,type=o.userData.fabric
      const field=o.material.name==='silkGold'?'tassel':o.parent.name==='Sunset organza'?'organza':type
      let floor=Infinity,thigh=Infinity,knee=Infinity,body=Infinity,arm=Infinity,forearm=Infinity
      for(let i=0;i<p.count;i++){
        v.fromBufferAttribute(p,i).applyMatrix4(local)
        floor=Math.min(floor,v.y)
        if(type==='skirt'){
          result.skirtArm=Math.min(result.skirtArm,Math.sqrt(r.forearm.distanceSq(v)))
          thigh=Math.min(thigh,l.thigh.distanceSq(v),r.thigh.distanceSq(v))
          knee=Math.min(knee,points.kneeL.distanceToSquared(v),points.kneeR.distanceToSquared(v))
        }
        if(type==='sash'||field==='tassel'){
          result.sashArm=Math.min(result.sashArm,Math.sqrt(Math.min(r.forearm.distanceSq(v),palm.distanceSq(v))))
        }
        if(type==='cape'){
          if(wielding){
            result.shaftCape=Math.min(result.shaftCape,Math.sqrt(shaft.distanceSq(v)))
            result.lampCape=Math.min(result.lampCape,lampCenter.distanceTo(v))
          }
          body=Math.min(body,torso.distanceSq(v),neck.distanceSq(v))
          arm=Math.min(arm,l.arm.distanceSq(v),r.arm.distanceSq(v))
          forearm=Math.min(forearm,l.forearm.distanceSq(v),r.forearm.distanceSq(v))
        }
      }
      result[field]=Math.min(result[field],floor)
      result.thigh=Math.min(result.thigh,Math.sqrt(thigh))
      result.knee=Math.min(result.knee,Math.sqrt(knee))
      result.capeBody=Math.min(result.capeBody,Math.sqrt(body))
      result.capeArm=Math.min(result.capeArm,Math.sqrt(arm))
      result.capeForearm=Math.min(result.capeForearm,Math.sqrt(forearm))
      check(floor>=4,field+' floor '+floor)
    }
    // Real inter-garment check 1: Sunset Organza must remain strictly on the inward/underside of Velvet in overlap.
    // Find the true nearest point along velvet column i for each overlapping organza vertex (exact curve-to-surface signed distance).
    {
      const vp=velvet.geometry.attributes.position
      const op=lining.geometry.attributes.position,nu=180,nv=40,st=nu+1
      const du=V(),dv=V(),vCum=new Float32Array(nv+1),oCum=new Float32Array(nv+1)
      const colLen=new Float32Array(nu+1)
      for(let c=0;c<=nu;c++){
        let L=0
        for(let j=1;j<=nv;j++)L+=v.fromBufferAttribute(vp,j*st+c).distanceTo(v2.fromBufferAttribute(vp,(j-1)*st+c))
        colLen[c]=Math.max(1,L)
      }
      for(let i=0;i<=nu;i+=6){
        vCum[0]=0;oCum[0]=0
        for(let j=1;j<=nv;j++){
          vCum[j]=vCum[j-1]+v.fromBufferAttribute(vp,j*st+i).distanceTo(v2.fromBufferAttribute(vp,(j-1)*st+i))
          oCum[j]=oCum[j-1]+v.fromBufferAttribute(op,j*st+i).distanceTo(v2.fromBufferAttribute(op,(j-1)*st+i))
        }
        const iL=Math.max(0,Math.min(nu-20,i-10)),iR=iL+20
        const pA=V(),pB=V(),ab=V(),bestP=V(),duA=V(),duB=V()
        for(let j=2;j<=nv;j+=2){
          if(oCum[j]>vCum[nv]*.93)break
          const ko=j*st+i
          v3.fromBufferAttribute(op,ko)
          let bestSeg=0,bestS=0,bestD2=Infinity
          for(let vj=0;vj<nv;vj++){
            pA.fromBufferAttribute(vp,vj*st+i)
            pB.fromBufferAttribute(vp,(vj+1)*st+i)
            ab.subVectors(pB,pA)
            const l2=ab.lengthSq()
            const s=l2>1e-8?Math.max(0,Math.min(1,v.subVectors(v3,pA).dot(ab)/l2)):0
            v2.copy(pA).addScaledVector(ab,s)
            const d2=v2.distanceToSquared(v3)
            if(d2<bestD2){bestD2=d2;bestSeg=vj;bestS=s;bestP.copy(v2)}
          }
          // True orthogonal signed distance onto the closest velvet polyline segment using arc-matched macro du.
          const ja=Math.max(0,bestSeg-1),jb=Math.min(nv,bestSeg+2)
          const rL=colLen[i]/colLen[iL],rR=colLen[i]/colLen[iR]
          const jLA=Math.min(nv,Math.max(0,Math.round(bestSeg*rL)))
          const jRA=Math.min(nv,Math.max(0,Math.round(bestSeg*rR)))
          const jLB=Math.min(nv,Math.max(0,Math.round((bestSeg+1)*rL)))
          const jRB=Math.min(nv,Math.max(0,Math.round((bestSeg+1)*rR)))
          dv.fromBufferAttribute(vp,jb*st+i).sub(pA.fromBufferAttribute(vp,ja*st+i))
          duA.fromBufferAttribute(vp,jRA*st+iR).sub(v.fromBufferAttribute(vp,jLA*st+iL))
          duB.fromBufferAttribute(vp,jRB*st+iR).sub(v.fromBufferAttribute(vp,jLB*st+iL))
          du.copy(duA).lerp(duB,bestS)
          nIn.crossVectors(dv,du).normalize()
          v.copy(v3).sub(bestP)
          const dIn=v.dot(nIn)
          result.velvetOverOrganza=Math.min(result.velvetOverOrganza,dIn)
          check(Math.sqrt(bestD2)>=3.0,'organza too close to velvet '+Math.sqrt(bestD2).toFixed(2))
        }
      }
      check(result.velvetOverOrganza>=1.0,'organza pierced velvet '+result.velvetOverOrganza.toFixed(2))
    }
    // Real inter-garment check 2: Upper tunic outside lower underskirt via exact 2D meridian
    // curve separation in (R, Y) plane (works accurately at every skirt flare angle 0°–150°,
    // including horizontal crouched knees and upturned jump updrafts without false-flagging exposed lower hems).
    // Plus check 3: Indigo Sash strictly outside the live two-tier skirt envelope.
    if(upperSkirt&&lowerSkirt&&sashMesh){
      const px0=points.pelvis.x,pz0=points.pelvis.z,bins=48,ny=32
      const upR=new Float32Array(ny*bins),loR=new Float32Array(ny*bins)
      let yLo=Infinity,yHi=-Infinity
      const upP=upperSkirt.geometry.attributes.position,loP=lowerSkirt.geometry.attributes.position
      const nu=168,nv=32,st=nu+1
      const segDist2=(ax,ay,bx,by,cx,cy,dx,dy)=>{
        // Check exact 2D segment intersection first.
        const abx=bx-ax,aby=by-ay,cdx=dx-cx,cdy=dy-cy
        const den=abx*cdy-aby*cdx
        if(Math.abs(den)>1e-9){
          const acx=cx-ax,acy=cy-ay
          const t=(acx*cdy-acy*cdx)/den,u=(acx*aby-acy*abx)/den
          if(t>=0&&t<=1&&u>=0&&u<=1)return 0
        }
        const ptSeg=(px,py,sx,sy,ex,ey)=>{
          const ux=ex-sx,uy=ey-sy,l2=ux*ux+uy*uy
          const f=l2>1e-9?Math.max(0,Math.min(1,((px-sx)*ux+(py-sy)*uy)/l2)):0
          const rx=px-(sx+f*ux),ry=py-(sy+f*uy)
          return rx*rx+ry*ry
        }
        return Math.min(ptSeg(ax,ay,cx,cy,dx,dy),ptSeg(bx,by,cx,cy,dx,dy),ptSeg(cx,cy,ax,ay,bx,by),ptSeg(dx,dy,ax,ay,bx,by))
      }
      const uR=new Float32Array(nv+1),uY=new Float32Array(nv+1)
      const lR=new Float32Array(nv+1),lY=new Float32Array(nv+1)
      for(let i=0;i<nu;i+=2){
        for(let j=0;j<=nv;j++){
          const k=j*st+i
          uR[j]=Math.hypot(upP.getX(k)-px0,upP.getZ(k)-pz0);uY[j]=upP.getY(k)
          lR[j]=Math.hypot(loP.getX(k)-px0,loP.getZ(k)-pz0);lY[j]=loP.getY(k)
        }
        // Verify lower underskirt root starts strictly inside upper tunic at the same height.
        let rootGap=Infinity
        for(let j=0;j<nv;j++){
          const ya=uY[j],yb=uY[j+1]
          if((lY[0]<=ya&&lY[0]>=yb)||(lY[0]>=ya&&lY[0]<=yb)){
            const f=Math.abs(yb-ya)>1e-6?(lY[0]-ya)/(yb-ya):0
            rootGap=Math.min(rootGap,(uR[j]+f*(uR[j+1]-uR[j]))-lR[0])
          }
        }
        if(rootGap<Infinity)result.upperOutsideLower=Math.min(result.upperOutsideLower,rootGap)
        // Exact minimum distance between lower and upper meridian polylines (0 = crossing/clip).
        let minD2=Infinity
        for(let j=0;j<nv;j++){
          for(let k=0;k<nv;k++){
            const d2=segDist2(lR[j],lY[j],lR[j+1],lY[j+1],uR[k],uY[k],uR[k+1],uY[k+1])
            if(d2<minD2)minD2=d2
          }
        }
        result.upperOutsideLower=Math.min(result.upperOutsideLower,Math.sqrt(minD2))
      }
      for(let i=0;i<loP.count;i++){const y=loP.getY(i);if(y<yLo)yLo=y;if(y>yHi)yHi=y}
      for(let i=0;i<upP.count;i++){const y=upP.getY(i);if(y<yLo)yLo=y;if(y>yHi)yHi=y}
      const bin=(x,y,z)=>{
        const ia=(Math.floor(((Math.atan2(x-px0,z-pz0)+Math.PI)/(2*Math.PI))*bins)%bins+bins)%bins
        const iy=Math.min(ny-1,Math.max(0,Math.floor(((y-yLo)/Math.max(1,yHi-yLo))*ny)))
        return iy*bins+ia
      }
      for(let i=0;i<loP.count;i++){
        const x=loP.getX(i),y=loP.getY(i),z=loP.getZ(i),k=bin(x,y,z)
        loR[k]=Math.max(loR[k],Math.hypot(x-px0,z-pz0))
      }
      for(let i=0;i<upP.count;i++){
        const x=upP.getX(i),y=upP.getY(i),z=upP.getZ(i),k=bin(x,y,z)
        upR[k]=Math.max(upR[k],Math.hypot(x-px0,z-pz0))
      }
      local.multiplyMatrices(inv,sashMesh.matrixWorld)
      const sp=sashMesh.geometry.attributes.position
      for(let i=0;i<sp.count;i+=3){
        v.fromBufferAttribute(sp,i).applyMatrix4(local)
        if(v.y<yLo+10||v.y>yHi-18)continue
        const k=bin(v.x,v.y,v.z)
        const skMax=Math.max(upR[k],loR[k])
        if(skMax>0)result.sashOutsideSkirt=Math.min(result.sashOutsideSkirt,Math.hypot(v.x-px0,v.z-pz0)-skMax)
      }
      check(result.upperOutsideLower>=2.0,'underskirt pierced upper tunic '+result.upperOutsideLower.toFixed(2))
      check(result.sashOutsideSkirt>=0,'sash pierced skirt '+result.sashOutsideSkirt.toFixed(2))
    }
    for(const badge of badges){
      v.fromBufferAttribute(velvet.geometry.attributes.position,badge.userData.station)
      result.badgeError=Math.max(result.badgeError,Math.abs(v.distanceTo(badge.position)-2))
    }
    // Measure the transforms actually sent to skinning. The curled guide
    // has unequal rest lengths, so test every span separately.
    let last
    for(const {bone,index,rest} of stations){
      v.copy(rest).applyMatrix4(bone.matrix)
      const travel=v.distanceTo(rest)
      if(index===0)result.hairRootError=Math.max(result.hairRootError,travel)
      else{
        const error=Math.abs(v.distanceTo(v2)-rest.distanceTo(last))
        result.hairLengthError=Math.max(result.hairLengthError,error)
        result.hairExcursion=Math.max(result.hairExcursion,travel)
      }
      v2.copy(v)
      last=rest
    }
    for(const cuff of cuffs)result.cuffBloom=Math.max(result.cuffBloom,Math.abs(cuff.morphTargetInfluences[5]))
    check(result.hairLengthError<.001&&result.hairRootError<.001,'hair stretched or detached')
    Object.assign(result,hairCheck())
    check(result.badgeError<.001,'detached wing light')
    check(result.thigh>=37&&result.knee>=37,'leg intrusion '+result.thigh)
    check(result.capeBody>=63&&result.capeArm>=44&&result.capeForearm>=28,'cape penetration '+[result.capeBody,result.capeArm,result.capeForearm])
    check(result.shaftCape>25&&result.lampCape>145,'weapon crossed cape')
    check(result.skirtArm>31&&result.sashArm>26,'arm intrusion '+[result.skirtArm,result.sashArm])
    check(result.mask>2&&result.movingHair>4,'mask intrusion '+result.mask)
    if(motion.action==='jump'&&!motion.fade){
      // Signed centre-hem height relative to the shoulder. Measure the full
      // ascent, suspension, fall and recovery rather than just the poster.
      for(const [name,t] of Object.entries({launch:.278,apex:.49,fall:.65,impact:.815})){
        if(Math.abs(motion.phase-t)>.012||measured.has(name))continue
        phases[name]=[velvet,lining].map(o=>{
          const p=o.geometry.attributes.position
          return Math.round(p.getY(o.userData.hemCenter)-points.chest.y-52)
        })
        measured.add(name)
      }
    }
    return low
  }
  const presets=['calm','breeze','gale','breeze','calm','breeze']
  for(const [i,name] of actions.entries()){
    play(name)
    wind.setPreset(presets[i%presets.length])
    for(let f=0;f<40;f++){
      step(1/60)
      sample(f%3===0)
    }
    const n=Math.ceil(durations[name]*(name==='swing'?60:30))
    let rise=0,land=false,angle=link.rotation.x,swing=0
    for(let f=0;f<n;f++){
      if(f===Math.floor(.37*n))wind.triggerGust(1.25)
      step(durations[name]/n)
      const low=sample(true)
      rise=Math.max(rise,low)
      land||=low<.002
      swing=Math.max(swing,Math.abs(link.rotation.x-angle))
    }
    check(land,'missing support phase')
    check(name==='jump'?rise>350:name==='swing'?rise>320:name==='run'?rise>20:rise<.002,'unexpected flight height '+rise)
    check(swing>.001,'inactive lantern')
  }
  check(sweep.min.x< -800&&sweep.max.x>550&&sweep.max.z>1150&&sweep.max.y-sweep.min.y<460,'short or tilted stage-1 sweep')
  check(reverseSweep.min.x< -600&&reverseSweep.max.x>800&&reverseSweep.max.z>1150&&reverseSweep.max.y-reverseSweep.min.y<420,'short or tilted stage-2 reverse sweep')
  check(whirl1.min.x< -1000&&whirl1.max.x>900&&whirl1.min.z< -950&&whirl1.max.z>1100,'incomplete stage-1 360 spin arc')
  check(whirl2.min.x< -880&&whirl2.max.x>950&&whirl2.min.z< -900&&whirl2.max.z>1100,'incomplete stage-2 360 spin arc')
  check(slam.max.y>2040&&slam.min.y<100,'incomplete leaping cleave')
  // Let the last gust decay in crouch, then check the *direction* of both tassels
  // and the braid relative to the ground, independent of chest or head tilt.
  if(motion.action!=='crouch'){
    play('crouch')
    for(let i=0;i<45;i++)step(1/60,false)
  }
  wind.setPreset('calm')
  for(let i=0;i<180;i++)step(1/60,i===179)
  sample(true)
  const angle=v=>v.angleTo(new T.Vector3(0,-1,0))*180/Math.PI
  const plumb=o=>angle(v.set(0,-1,0).transformDirection(local.multiplyMatrices(inv,o.matrixWorld)))
  result.braidTilt=angle(pearl.getWorldPosition(v).sub(hinge.getWorldPosition(V())).transformDirection(inv))
  result.pearlTilt=plumb(pearl)
  result.goldTilt=plumb(gold)
  check(Math.max(result.braidTilt,result.pearlTilt,result.goldTilt)<6,'crouch pendulums off plumb')
  for(const mesh of [velvet,lining]){
    const pos=mesh.geometry.attributes.position
    const start=mesh.userData.hemStart
    let pooled=0
    for(let i=start;i<pos.count;i++)if(pos.getY(i)<20)pooled++
    result[mesh===velvet?'velvetPooled':'organzaPooled']=pooled/(pos.count-start)
    check(pooled>.1*(pos.count-start),'insufficient floor contact '+mesh.material.name)
  }
  check(result.hairExcursion>20&&result.hairExcursion<180,'inactive or unstable hair')
  check(result.cuffBloom>.1&&result.cuffBloom<3,'inactive or unstable cuffs')
  check(phases.launch[0]<-450&&phases.impact[0]<-420,'missing drop')
  check(phases.apex[0]>-180&&phases.fall[0]>55&&phases.fall[1]>10,'missing updraft')
  return {...Object.fromEntries(Object.entries(result).map(([k,v])=>[k,+v.toFixed(5)])),phases}
}
