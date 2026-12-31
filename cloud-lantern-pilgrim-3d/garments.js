// Action-only cloth. All distances are in character units. Bend angles are
// integrated along the warp, so a steeply rising hem costs horizontal reach.
import * as T from 'three'
import {group,grid,V,PI,tau,sin,cos,mix,sat,smooth} from './sculpt.js'
import {wave,waveSteps,drag,response} from './dynamics.js'
const {abs,hypot,max,min,sqrt,tanh}=Math

function dynamic(mesh,fabric){
  mesh.userData.fabric=fabric
  mesh.frustumCulled=false
  const {position,normal}=mesh.geometry.attributes
  position.setUsage(T.DynamicDrawUsage)
  normal.setUsage(T.DynamicDrawUsage)
  return position
}
function finish(mesh){
  // Area-weighted normals for indexed cloth, accumulated in place. Avoid
  // allocating triangle objects or uploading a second set of morph normals.
  const {index,attributes:{position,normal}}=mesh.geometry
  const p=position.array,n=normal.array,idx=index.array
  n.fill(0)
  for(let i=0;i<idx.length;i+=3){
    const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2]
    const u=p[b]-p[a],v=p[b+1]-p[a+1],w=p[b+2]-p[a+2]
    const r=p[c]-p[a],s=p[c+1]-p[a+1],t=p[c+2]-p[a+2]
    const x=v*t-w*s,y=w*r-u*t,z=u*s-v*r
    n[a]+=x;n[a+1]+=y;n[a+2]+=z
    n[b]+=x;n[b+1]+=y;n[b+2]+=z
    n[c]+=x;n[c+1]+=y;n[c+2]+=z
  }
  for(let i=0;i<n.length;i+=3){
    const gain=1/(sqrt(n[i]**2+n[i+1]**2+n[i+2]**2)||1)
    n[i]*=gain;n[i+1]*=gain;n[i+2]*=gain
  }
  position.needsUpdate=normal.needsUpdate=true
}
// A rolled border built in the surface frame follows the exact edge samples.
function binding(parent,mat,surface,indices,radius){
  const obj=grid(parent,mat,8,indices.length-1,()=>[0,0,0])
  const p=dynamic(obj,'cape')
  const {position,normal}=surface.geometry.attributes
  const n=V(),dir=V(),b=V(),v=V(),r=V(),origin=V()
  return ()=>{
    for(let j=0;j<indices.length;j++){
      const i=indices[j]
      origin.fromBufferAttribute(position,i)
      n.fromBufferAttribute(normal,i)
      dir.fromBufferAttribute(position,indices[min(j+1,indices.length-1)])
        .sub(v.fromBufferAttribute(position,indices[max(0,j-1)])).normalize()
      b.crossVectors(n,dir).normalize()
      for(let k=0;k<=8;k++){
        r.copy(n).multiplyScalar(cos(k*PI/4)).addScaledVector(b,sin(k*PI/4))
        p.setXYZ(9*j+k,origin.x+radius*r.x,origin.y+radius*r.y,origin.z+radius*r.z)
        obj.geometry.attributes.normal.setXYZ(9*j+k,r.x,r.y,r.z)
      }
    }
    p.needsUpdate=obj.geometry.attributes.normal.needsUpdate=true
  }
}
// Smooth contact instead of a hard y clamp. The remaining arc rolls out
// behind the point of first contact, with a small upward curl at the edge.
function softPositive(d,w){return d<=-w?0:d>=w?d:(d+w)**2/(4*w)}
function capsule(a,b,radius,radiusEnd=radius){
  const d=V(),v=V()
  let inv,A
  return {
    set(points){A=points[a];d.subVectors(points[b],A);inv=1/max(1,d.lengthSq())},
    project(p,margin=0){
      const dx=p.x-A.x,dy=p.y-A.y,dz=p.z-A.z
      const u=sat((dx*d.x+dy*d.y+dz*d.z)*inv)
      const rad=mix(radius,radiusEnd,u)+margin
      v.set(dx-u*d.x,dy-u*d.y,dz-u*d.z)
      const l2=v.lengthSq()
      if(l2>=(rad+12)**2)return
      const dist=sqrt(l2)
      p.addScaledVector(v,softPositive(rad-dist,12)/max(.01,dist))
    }
  }
}
// Keep the layers on the inside of the free arm's swept path. Evaluate
// a rounded envelope in the sagittal plane so a crossing hand cannot
// flip a whole fold to the opposite side of the limb in one time step.
export function armEnvelope(points){
  const {shoulderR:shoulder,elbowR:elbow,wristR:wrist,fingersR:fingers}=points
  const tip=V()
  const segments=[
    {a:shoulder,b:elbow,d:V(),r:44,dr:18,inv:0},
    {a:elbow,b:wrist,d:V(),r:44,dr:-12,inv:0},
    {a:wrist,b:tip,d:V(),r:36,dr:-2,inv:0}
  ]
  function constrain(point,margin,drop=0,trail=0){
    const x=point.x,y=point.y-drop,z=point.z-trail
    if(x>elbow.x+92)return x
    let bound=-Infinity
    for(let i=0;i<segments.length;i++){
      const {a,d,r,dr,inv}=segments[i]
      const dy=y-a.y,dz=z-a.z,u=sat((dy*d.y+dz*d.z)*inv)
      const gap=(dy-u*d.y)**2+(dz-u*d.z)**2
      bound=max(bound,a.x+u*d.x+(r+dr*u)-gap/135)
    }
    return x+softPositive(bound+margin-x,18)
  }
  constrain.update=()=>{
    tip.lerpVectors(wrist,fingers,1.72)
    for(const segment of segments){
      const d=segment.d.subVectors(segment.b,segment.a)
      segment.inv=1/max(1,d.y*d.y+d.z*d.z)
    }
  }
  return constrain
}
// Smooth cylindrical outer-radius field built from a live garment layer
// so outer garments (upper tunic, indigo sash tail, cape) stay strictly outside it.
function radialField(ny=28,na=72){
  const gridR=new Float32Array(ny*na)
  const tmp=new Float32Array(ny*na),drape=new Float32Array(ny*na)
  let oy=0,ox=0,oz=0,yMin=0,yMax=1
  const idx=(iy,ia)=>iy*na+((ia%na+na)%na)
  function radius(i,f,y){
    const h=sat((y-yMin)/(yMax-yMin))*(ny-1),j=min(ny-2,Math.floor(h))
    return mix(mix(drape[idx(j,i)],drape[idx(j,i+1)],f),
      mix(drape[idx(j+1,i)],drape[idx(j+1,i+1)],f),h-j)-1.14*max(0,yMin-y,y-yMax)
  }
  return {
    build(origin,meshes){
      ox=origin.x;oy=origin.y;oz=origin.z
      yMin=Infinity;yMax=-Infinity
      for(const {pos} of meshes)for(let i=0;i<pos.count;i++){
        const y=pos.getY(i);if(y<yMin)yMin=y;if(y>yMax)yMax=y
      }
      yMin-=6;yMax+=6
      gridR.fill(0)
      for(const {pos} of meshes)for(let i=0;i<pos.count;i++){
        const dx=pos.getX(i)-ox,y=pos.getY(i),dz=pos.getZ(i)-oz
        const r=sqrt(dx*dx+dz*dz)
        const ang=Math.atan2(dx,dz)
        const fa=((ang+PI)/tau)*na
        const ia=Math.floor(fa)%na
        const fy=sat((y-yMin)/max(1,yMax-yMin))*(ny-1)
        const iy=Math.round(fy)
        const k=idx(iy,ia)
        if(r>gridR[k])gridR[k]=r
      }
      // Dilate across neighboring azimuth bins only so the envelope rides cleanly over pleat crests
      // without bleeding wide lower-hem flare upward into waist/arm height.
      for(let iy=0;iy<ny;iy++)for(let ia=0;ia<na;ia++){
        let m=gridR[idx(iy,ia)]
        m=max(m,gridR[idx(iy,ia-1)],gridR[idx(iy,ia+1)])
        tmp[idx(iy,ia)]=m
      }
      // The soft ribbon lies across several pleats at once. Bound the
      // slope between rows and bridge empty cells around a raised knee,
      // otherwise neighbouring threads jump between the two skirt hems.
      const dy=(yMax-yMin)/(ny-1)
      for(let k=na;k<tmp.length;k++)tmp[k]=max(tmp[k],tmp[k-na]-6.9*dy)
      for(let k=tmp.length-na-1;k>=0;k--)tmp[k]=max(tmp[k],tmp[k+na]-1.14*dy)
      for(let j=0;j<ny;j++)for(let i=0;i<na;i++){
        const k=idx(j,i)
        drape[k]=max(tmp[k],tmp[idx(j,i-1)]-7,tmp[idx(j,i+1)]-7,
          tmp[idx(j,i-2)]-16,tmp[idx(j,i+2)]-16)
      }
    },
    // Project diagonally up and out. A radial-only push would pull the
    // ribbon off its clasp when the thigh rises to nearly horizontal.
    drapeRibbon(v,extra=0){
      const dx=v.x-ox,dz=v.z-oz,r=sqrt(dx*dx+dz*dz)
      const a=(Math.atan2(dx,dz)+PI)*na/tau-.5,i=Math.floor(a)
      const h0=v.y-13*max(smooth((oy+65-v.y)/37),smooth((r-105)/54))
      const margin=25+extra-7*smooth((v.y-oy-29)/35)
      const need=radius(i,a-i,h0)+margin-r
      if(need<=0||r<1)return
      // The upward slope bound makes the clearance monotonically
      // increasing along this ray even under a curled hem.
      let lo=0,hi=need*2.2
      for(let j=0;j<8;j++){
        const d=.5*(lo+hi)
        if(radius(i,a-i,h0+.46*d)+margin>r+d)lo=d
        else hi=d
      }
      v.x+=hi*dx/r;v.z+=hi*dz/r;v.y+=hi*.46
    },
    sample(x,y,z){
      const a=(Math.atan2(x-ox,z-oz)+PI)*na/tau-.5,i=Math.floor(a)
      return max(0,radius(i,a-i,y))
    },

  }
}
function socketFrame(group,frame,pivot){
  group.matrix.copy(frame).invert()
  group.matrix.elements[13]+=pivot
  group.matrixWorldNeedsUpdate=true
}

export function mantleSolver(mantle,m){
  const cloth=group(mantle,'Gravity drape')
  cloth.matrixAutoUpdate=false
  const crest=mantle.getObjectByName('Winged sun & four flight lights')
  cloth.add(crest)
  const bodyGuard=capsule('pelvis','chest',96,90),neckGuard=capsule('chest','neck',76,72)
  // Tapered capsules match the full puffed bishop sleeve silhouette (r≈66 at cuff) and forearms.
  const armCapsules=['L','R'].flatMap(id=>[
    capsule('shoulder'+id,'elbow'+id,56,73),
    capsule('elbow'+id,'wrist'+id,48,40),
  ])
  const thighCapsules=['L','R'].map(id=>capsule('hip'+id,'knee'+id,45,42))
  const handTip={wristR:null,tipR:V()}
  const handR=capsule('wristR','tipR',34,26)
  const nu=180,nv=40,stride=nu+1
  const panels=[false,true].map(light=>{
    const layer=group(cloth,light?'Sunset organza':'Constellation velvet')
    const mesh=grid(layer,light?m.lining:m.mantle,nu,nv,()=>[0,0,0])
    mesh.userData.hemCenter=nv*stride+nu/2
    mesh.userData.hemStart=nv*stride
    if(light)mesh.renderOrder=1
    const pos=dynamic(mesh,'cape')
    const border=Array.from({length:stride},(_,i)=>nv*stride+i)
    if(!light)for(let j=nv-1;j>=0;j--){
      border.unshift(j*stride)
      border.push(j*stride+nu)
    }
    const trim=binding(layer,light?m.edge:m.thread,mesh,border,light?1.36:2.05)
    const columns=[]
    for(let i=0;i<=nu;i++){
      const u=2*i/nu-1,q=4.5*u,petal=abs(cos(PI*q))
      const s=u+.62*sin(tau*q)/(4.5*tau),f=abs(s)
      const rim=f**3,side=f*f
      const length=(light?762:694)-(light?213:222)*side-32*rim-(1-petal)*(light?57:47)
      const folds=cos(q*tau)-.21*cos(2*q*tau)+.19*cos(12*s)
      const y0=843-14*side-(light?6:0)
      columns.push({s,rim,side,length,folds,y0})
    }
    return {light,pos,mesh,trim,columns,solve:light?response(30,.44,.74):response(21,.5,.54)}
  })
  const xAxis=V(),yAxis=V(),normal=V(),matrix=new T.Matrix4(),temp=V(),vA=V(),vB=V(),nIn=V()
  const du=V(),dv=V(),tan=V(),tail=V(),mA=V(),mB=V()
  const cumLen=new Float32Array(nv+1),vColLen=new Float32Array(nu+1)
  const armL=wave(36),armR=wave(36),roll=wave(32)
  const vPos=panels[0].pos,contact=V()
  // Each transverse row shares its time-varying loads across all 181
  // columns, including the exposed border.
  const rows=Array.from({length:nv+1},(_,j)=>({
    t:j/nv,h:max(0,(j-.5)/nv),left:0,right:0,lag:0,bow:0,load:0,lining:0
  }))
  // Helper: compute smooth macro inward normal of velvet at column i, row j.
  // Span exactly one full 9-gore flute period (20 cols) so flutes cancel to zero even at boundaries
  // (i = 0, 180), and match neighbor rows by true 3D arc length so du stays strictly orthogonal to dv.
  function macroInward(i,j,out){
    const iL=max(0,min(nu-20,i-10)),iR=iL+20
    const jU=max(0,j-2),jD=min(nv,j+2)
    const lenI=vColLen[i]
    const jL=min(nv,max(0,Math.round(j*lenI/vColLen[iL])))
    const jR=min(nv,max(0,Math.round(j*lenI/vColLen[iR])))
    du.fromBufferAttribute(vPos,jR*stride+iR).sub(mA.fromBufferAttribute(vPos,jL*stride+iL))
    dv.fromBufferAttribute(vPos,jD*stride+i).sub(mB.fromBufferAttribute(vPos,jU*stride+i))
    out.crossVectors(dv,du)
    if(out.lengthSq()<1e-6)out.set(0,0,1)
    else out.normalize()
    return out
  }
  function badges(pos){
    for(const badge of crest.children){
      const j=Math.round((843-badge.userData.anchorField.rest[1])/537*nv)
      const k=j*stride+nu/2
      xAxis.fromBufferAttribute(pos,k-1).sub(temp.fromBufferAttribute(pos,k+1)).normalize()
      yAxis.fromBufferAttribute(pos,k-stride).sub(temp.fromBufferAttribute(pos,k+stride)).normalize()
      normal.crossVectors(xAxis,yAxis).normalize()
      yAxis.crossVectors(normal,xAxis)
      badge.quaternion.setFromRotationMatrix(matrix.makeBasis(xAxis,yAxis,normal))
      badge.position.fromBufferAttribute(pos,k).addScaledVector(normal,2)
      badge.userData.station=k
    }
  }
  return (state,dt)=>{
    const {pose,frames,points,chest,flow,wind,skirtOuter,spin=0}=state
    socketFrame(cloth,frames.chest,729)
    for(const c of armCapsules)c.set(points)
    for(const c of thighCapsules)c.set(points)
    handTip.wristR=points.wristR
    handTip.tipR.lerpVectors(points.wristR,points.fingersR,1.75)
    handR.set(handTip);bodyGuard.set(points);neckGuard.set(points)
    const yaw=pose.twist,cy=cos(yaw),sy=sin(yaw)
    const spinCent=tanh((spin/7.8)**2),spinSwirl=tanh(spin/6.8)
    const slip=flow**.84
    const liftArm=smooth((pose.arm-.34)/1.06)
    const body=points.chest
    const skOx=points.pelvis.x,skOz=points.pelvis.z
    const velvetPanel=panels[0],organzaPanel=panels[1]
    // Transmit differential shoulder/elbow motion only to the adjacent
    // gores. A rotating thorax should not tow the whole hem rigidly.
    armL.step(tanh((chest.velocity.z-state.elbowL.velocity.z)/600),dt)
    armR.step(tanh((chest.velocity.z-state.elbowR.velocity.z)/600),dt)
    roll.step(yaw+.38*spinSwirl,dt)

    // Solve the supporting velvet against the body, sleeves, skirt and floor.
    {
      const {pos,columns,solve}=velvetPanel
      const {free,bounce,trail,swing,pulse,pressure:ram,cross}=solve(chest,state,dt)
      if(state.display){
        const breeze=wind.layers.heavy
        const carry=smooth(pose.slide/330)
        const drift=sat(.77*breeze.drift.x+.27*wind.gustEnergy)
        const pool=pose.fold**2
        const pressure=(1-.9*pool)*(.20*drift+.61*slip+.31*ram+.26*spinCent)
        const breathing=.004*pose.ribs
        const current=wind.time*11.5
        const amplitude=.17*(slip+.28*abs(free)+.24*spinCent)+.04*breeze.waveAmp.x
        const spread=1+.115*slip+.072*free+.042*drift+.065*spinCent-.1*pool
        const sweepBack=smooth(pose.charge/.84)
        const sway=32*swing+19*breeze.cross.x+24*cross+14*spinSwirl
        for(const row of rows){
          const h=row.h
          row.left=armL.at(h);row.right=armR.at(h)
          row.lag=roll.at(row.t)-yaw
          row.bow=slip*(-.61*sin(2*PI*h-.15)+.19*h)+.2*free*sin(PI*(h-.4))
          row.load=(.21*bounce*(1-h)+.27*trail*h+.29*pulse.at(h))*(.47+.53*slip)
        }
        for(let i=0;i<=nu;i++){
          const col=columns[i],{s,rim,side,length,folds,y0}=col
          // Both elevated humeri draw the cape collar behind the deltoids.
          const collar=(2.76-1.7*sweepBack)*s
          temp.set(88*sin(collar),y0-729,-79*cos(collar)-38*sweepBack).applyMatrix4(frames.chest)
          const startX=cy*(temp.x-body.x)-sy*(temp.z-body.z)
          let pooled=0,y=temp.y,z=sy*(temp.x-body.x)+cy*(temp.z-body.z)
          const xEnd=272*sin(1.61*s)*spread
          const paidOut=length+pool*38*(1-side)
          const lengthYZ=sqrt(max(1,paidOut**2-(xEnd-startX)**2))
          const ds=lengthYZ/nv
          const arm=liftArm*smooth((-s-.11)/.5)
          const phase=current+3.8*s+1.6*sin(6*s)
          const bias=.093+.095*side+.024*folds+.14*pool
          const updraft=smooth((free-1.04)/.54)
          // The forward leap carries the heavy panel aft. Let the hem
          // lift on descent without flipping the whole mantle over the head.
          const base=pressure+bias+free*(.97-.48*carry)+.12*updraft+breathing
          const lift=smooth((abs(s)-.1)/.7)
          const fan=.73*sin(1.56*s)
          for(let j=0;j<=nv;j++){
            const {t,h,left,right,lag,bow,load}=rows[j]
            if(j){
              const shoulder=1-smooth(h/(.28+.34*rim))
              const arch=1.04+.38*pose.lean+.55*side+.18*arm+.18*slip
              const sleeve=.22*lift*(s>0?left:right)*sin(PI*h)
              const pocket=.18*ram*(1-side)*sin(PI*h)-.16*slip*h*h
              const wave=amplitude*sin(phase-7.7*h)*h
              let a=mix(base+bow+load+wave+sleeve+pocket,arch,shoulder)
              a+=arm*.74*(1-smooth((h-.22)/.31))*(1-shoulder)
              a=min(2.74-1.02*carry*smooth(h/.32),max(-.045,a))
              // Leave generous vertical clearance above floor so organza lining fits cleanly underneath.
              const low=y-ds*cos(a),floor=17.5
              const next=low>floor+12?low:floor+softPositive(low-floor,12)
              const dy=min(ds,max(-ds,y-next))
              // A supported warp turns out along a fan on the ground.
              // Divide the spare horizontal arc between X and Z instead
              // of piling every column into the same aft direction.
              const advance=next===low?ds*sin(a):sqrt(max(0,ds*ds-dy*dy))
              const radial=fan*smooth((33-next)/15)
              pooled+=advance*radial
              z-=advance*sqrt(1-radial*radial)
              y=next
            }
            const width=t+(.14+.29*side)*sin(PI*t)*(1-.44*t)
            // Real velvet flattens softly as it pools onto stone so deep troughs never dip below floor lining.
            const floorFlat=.32+.68*smooth((y-18)/55)
            const flute=folds*17*t**1.36*floorFlat
          const lagVal=lag+.20*spinSwirl*(1-t*.35)
          const x=mix(startX,xEnd,width)+sway*t*t+flute*sin(s*1.66)+pooled+z*lagVal*.38
          const clearance=smooth((-s-.21)/.64)*smooth(t/.51)
          const behind=max(0,body.z-points.wristR.z+22)
          const aft=z-flute*cos(1.5*s)-42*pose.fold*sin(PI*t)-x*lagVal*.38
            -clearance*behind*(1-.84*slip)
            let px=body.x+cy*x+sy*aft,py=y,pz=body.z-sy*x+cy*aft
            if(py<36)py+=5*(.55+.45*sin(9*s+10*t))*smooth((36-py)/20)*smooth((t-.75)/.25)
            contact.set(px,py,pz)
            if(contact.y<body.y+112)bodyGuard.project(contact)
            if(contact.y>body.y-80)neckGuard.project(contact,2.5*pose.charge)
            if(contact.y>body.y-460&&contact.y<body.y+135+230*pose.charge){
              for(const cap of armCapsules)cap.project(contact)
              handR.project(contact)
              // When the arm rises towards the ear it can press the
              // collar back into the neck. Restore the lining allowance.
              if(contact.y>body.y-12)neckGuard.project(contact,2.5*pose.charge)
              if(pose.charge>0)for(const cap of armCapsules)cap.project(contact,8*pose.charge)
            }
            for(const cap of thighCapsules)cap.project(contact)
            px=contact.x;py=contact.y;pz=contact.z
            if(skirtOuter&&py<points.pelvis.y+145){
              const skR=max(skirtOuter.sample(px,py,pz),skirtOuter.sample(px,py-16,pz),skirtOuter.sample(px,py+12,pz))
              if(skR>0){
                const dx=px-skOx,dz=pz-skOz,r=sqrt(dx*dx+dz*dz)
                const need=skR+19.0
                const push=softPositive(need-r,10)*smooth((points.pelvis.y+145-py)/36)
                if(push>0&&r>1){
                  const k=(r+push)/r
                  px=skOx+dx*k;pz=skOz+dz*k
                }
              }
            }
            pos.setXYZ(j*stride+i,px,py,pz)
          }
        }
      }
    }

    // Step 2: Build Sunset Organza strictly underneath Constellation Velvet in the overlap
    // using velvet's smooth macro inward normal (averaging across flutes so zero pleat kinks occur),
    // then extend the free glowing amber scalloped tips organically past the velvet hem.
    {
      const {pos:oPos,mesh:oMesh,columns:oCols,solve:oSolve,trim:oTrim}=organzaPanel
      const {mesh:vMesh,columns:vCols,trim:vTrim}=velvetPanel
      const {free,bounce,trail,pressure,cross,pulse}=oSolve(chest,state,dt)
      if(state.display){
        const breeze=wind.layers.light
        const pool=pose.fold**2
        const current=wind.time*18.5
        for(const row of rows)row.lining=pulse.at(row.t)
        for(let c=0;c<=nu;c++){
          let L=0
          for(let r=1;r<=nv;r++)L+=vA.fromBufferAttribute(vPos,r*stride+c).distanceTo(vB.fromBufferAttribute(vPos,(r-1)*stride+c))
          vColLen[c]=max(1,L)
        }
        for(let i=0;i<=nu;i++){
          const oCol=oCols[i],vCol=vCols[i]
          const {s,side}=oCol
          // Measure true 3D Euclidean polyline length of the solved velvet column.
          cumLen[0]=0
          for(let j=1;j<=nv;j++){
            vA.fromBufferAttribute(vPos,j*stride+i)
            vB.fromBufferAttribute(vPos,(j-1)*stride+i)
            cumLen[j]=cumLen[j-1]+vA.distanceTo(vB)
          }
          const vTotal=max(1,cumLen[nv])
          const extraLen=max(46,(oCol.length-vCol.length)+pool*18*(1-side))
          const oTotal=vTotal+extraLen
          const phase=current+4.1*s+1.6*sin(6*s)+.55*breeze.phase
          // Precompute velvet hem point & exit tangent along column i for seamless free-tip extension.
          const kHem=nv*stride+i,kPrev=(nv-2)*stride+i
          vA.fromBufferAttribute(vPos,kHem)
          tan.copy(vA).sub(vB.fromBufferAttribute(vPos,kPrev)).normalize()
          macroInward(i,nv,nIn)
          const hemGap=7.2+2.0*sin(phase-10)*(slip+.35*abs(free))
          tail.copy(vA).addScaledVector(nIn,max(5.8,hemGap))
          tail.y=max(6.4,tail.y)
          let prevArc=0,vIdx=0
          for(let j=0;j<=nv;j++){
            const t=j/nv,arc=t*oTotal
            let px,py,pz
            if(arc<=vTotal){
              // Zone A: Strictly inside velvet's actual 3D arc length — offset smoothly along macro inward normal.
              while(vIdx<nv-1&&cumLen[vIdx+1]<arc)vIdx++
              const seg=max(1e-4,cumLen[vIdx+1]-cumLen[vIdx])
              const frac=sat((arc-cumLen[vIdx])/seg)
              const k0=vIdx*stride+i,k1=(vIdx+1)*stride+i
              vA.fromBufferAttribute(vPos,k0).lerp(vB.fromBufferAttribute(vPos,k1),frac)
              macroInward(i,Math.round(vIdx+frac),nIn)
              const breath=(1.25*sin(phase-9.5*t)*(slip+.35*abs(free)+.15*breeze.waveAmp.x)
                +.62*rows[j].lining)*smooth(t/.4)
              let gap=max(6.4,min(8.2,7.0+1.2*smooth(t/.5)+breath))
              if(nIn.y<-.35)gap=min(gap,max(5.2,(vA.y-6.2)/max(.35,-nIn.y)))
              px=vA.x+nIn.x*gap;py=vA.y+nIn.y*gap;pz=vA.z+nIn.z*gap
              if(py<6.2)py=6.2
              prevArc=arc
            }else{
              // Zone B: Exposed translucent amber scalloped hem extending cleanly past velvet's edge!
              const stepLen=arc-max(vTotal,prevArc)
              const tipT=sat((arc-vTotal)/extraLen)
              const nearFloor=smooth((28-tail.y)/18)
              const flutter=(1-nearFloor)*(.34*slip+.28*abs(free)+.12*breeze.waveAmp.x)
                *sin(phase-11-3.4*tipT)*tipT
              const wakeLift=(1-nearFloor)*(.18*pressure+.16*max(0,free)+.12*bounce+
                .14*trail+.23*rows[j].lining)*tipT+flutter
              // On the floor, glide horizontally aft past the velvet edge instead of curling upward through velvet.
              const dirX=tan.x-nIn.x*wakeLift+.21*cross*tipT
              const dirY=mix(tan.y-nIn.y*wakeLift,0,nearFloor*.85)
              const dirZ=tan.z-nIn.z*wakeLift
              const invL=1/max(.001,sqrt(dirX*dirX+dirY*dirY+dirZ*dirZ))
              tail.x+=dirX*invL*stepLen
              tail.y+=dirY*invL*stepLen
              tail.z+=dirZ*invL*stepLen
              if(tail.y<6.4+10){
                const floorY=6.4+2.2*(.5+.5*sin(9*s+10*t))*tipT
                tail.y=floorY+softPositive(tail.y-floorY,10)
              }
              px=tail.x;py=tail.y;pz=tail.z
              prevArc=arc
            }
            // Only free tips can leave the support of the velvet guard.
            if(arc>vTotal&&skirtOuter&&py<points.pelvis.y+120){
              const skR=skirtOuter.sample(px,py,pz)
              if(skR>0){
                const dx=px-skOx,dz=pz-skOz,r=sqrt(dx*dx+dz*dz)
                const need=skR+6.0
                if(r<need&&r>1){
                  const k=need/r
                  px=skOx+dx*k;pz=skOz+dz*k
                }
              }
            }
            // Beyond the velvet there is no supporting shell. Catch the
            // returning wrist independently, including the rolled binding,
            // and carry the deflection on to the next free section.
            if(arc>vTotal){
              tail.set(px,py,pz)
              for(const cap of armCapsules)cap.project(tail)
              handR.project(tail)
              px=tail.x;py=tail.y;pz=tail.z
            }
            oPos.setXYZ(j*stride+i,px,py,pz)
          }
        }
        finish(vMesh);vTrim();badges(vPos)
        finish(oMesh);oTrim()
      }
    }
  }
}

function seamNormals(mesh,cols){
  const n=mesh.geometry.attributes.normal
  for(let i=0;i<n.count;i+=cols){
    const j=i+cols-1
    const x=n.getX(i)+n.getX(j),y=n.getY(i)+n.getY(j),z=n.getZ(i)+n.getZ(j)
    const length=sqrt(x*x+y*y+z*z)||1
    n.setXYZ(i,x/length,y/length,z/length);n.setXYZ(j,x/length,y/length,z/length)
  }
}

// Retain the authored pleats, turned facings and all piping in a common
// meridional coordinate system. Keep upper tunic smoothly outside lower
// underskirt analytically (zero grid shelves), then export skirtOuter for sash & cape.
export function robeSolver(tiers){
  const legsLow=['L','R'].map(id=>capsule('hip'+id,'knee'+id,39.5,38.5))
  const legsHigh=['L','R'].map(id=>capsule('hip'+id,'knee'+id,43.5,42.5))
  const armLow=capsule('elbowR','wristR',40,36),armHigh=capsule('elbowR','wristR',38,34)
  const outerField=radialField(30,72)
  const ordered=[...tiers].sort((a,b)=>(a.name.startsWith('Lower')?0:1)-(b.name.startsWith('Lower')?0:1))
  const layers=ordered.map(tier=>{
    const light=tier.name.startsWith('Lower')
    const pieces=tier.children.filter(o=>o.isMesh).map(mesh=>{
      const pos=dynamic(mesh,'skirt')
      const data=[]
      for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)
        const r=hypot(x,z/.86),a=Math.atan2(x,z/.86)
        const ease=light?max(0,(42+.27*(674-y))-r)*smooth((y-420)/85):0
        const t=sat((664-y)/(light?306:230))
        const dx=x+ease*sin(a),dz=z+.86*ease*cos(a)
        const h=sat((654-y)/302),station=min(waveSteps-1,Math.floor(h*waveSteps))
        data.push({x:dx,y,z:dz,t,angle:4*(a-t),side:sin(a),radial:cos(a),radius:hypot(dx,dz),
          h,station,fraction:h*waveSteps-station,r:smooth((654-y)/128),exposedLower:light?smooth((448-y)/68):1,
          left:smooth((sin(a)+.55)/1.1),front:smooth((cos(a)+.36)/.98)})
      }
      return {mesh,pos,data,cols:mesh.geometry.type==='TubeGeometry'?9:169}
    })
    return {light,pieces,solve:light?response(27,.51,.58):response(24,.55,.52)}
  })
  const allPieces=layers.flatMap(l=>l.pieces)
  const kickL=wave(48),kickR=wave(48),hips=wave(41)
  function thigh(knee,hip){
    return max(0,Math.atan2(knee.z-hip.z,hip.y-knee.y)-.09)
  }
  const normal=V(),force=V(),contact=V()
  return (state,dt)=>{
    const {pose,points,pelvis,wind,flow,spin=0}=state
    const spinCent=tanh((spin/7.5)**2),spinSwirl=tanh(spin/7.2)
    for(const leg of legsLow)leg.set(points)
    for(const leg of legsHigh)leg.set(points)
    armLow.set(points);armHigh.set(points)
    const origin=points.pelvis,yaw=pose.yaw,cy=cos(yaw),sy=sin(yaw)
    const L=thigh(points.kneeL,points.hipL),R=thigh(points.kneeR,points.hipR)
    // Velocity relative to each hip separates a stride from a whole-body
    // leap. The knee pushes the near pleats first, then the free linen.
    kickL.step(tanh((state.kneeL.velocity.z-state.hipL.velocity.z)/780),dt)
    kickR.step(tanh((state.kneeR.velocity.z-state.hipR.velocity.z)/780),dt)
    hips.step(pose.bank+.4*pose.yaw+.20*spinSwirl,dt)
    const constrain=state.constrainArm
    // Solve both spring responses first so the overlapping upper zone of the lower
    // underskirt never exceeds the outer upper tunic's flare angle (smooth analytical separation).
    const respLower=layers[0].solve(pelvis,state,dt)
    const respUpper=layers[1].solve(pelvis,state,dt)
    for(let li=0;li<layers.length;li++){
      const {light,pieces}=layers[li]
      const resp=light?respLower:respUpper
      const layer=wind.layers[light?'light':'medium']
      const flutter=wind.time*(light?15:11)
      const leftKick=kickL.stations,rightKick=kickR.stations,bank=hips.stations
      const top=respUpper.pulse.stations,under=resp.pulse.stations
      for(const {mesh,pos,data,cols} of pieces){
        for(let i=0;i<pos.count;i++){
          const {x,y,z,t,angle:phase,left,front,side,radial,radius,h,r,exposedLower,station:j,fraction:f}=data[i]
          // Blend lower skirt motion smoothly to upper skirt motion inside overlap, releasing below hem.
          const free=light?mix(min(respLower.free,respUpper.free),respLower.free,exposedLower):respUpper.free
          const bounce=light?mix(respUpper.bounce,respLower.bounce,exposedLower):respUpper.bounce
          const trail=light?mix(respUpper.trail,respLower.trail,exposedLower):respUpper.trail
          const swing=light?mix(respUpper.swing,respLower.swing,exposedLower):respUpper.swing
          const wave=sin(phase+flutter)*(.018*layer.waveAmp.x+.052*flow+.032*abs(free))*(light?.35+.65*exposedLower:1)
          // Use a common material distance through the overlap. At the
          // exposed hem the lighter linen sheds load and flutters faster.
          const kick=mix(mix(rightKick[j],rightKick[j+1],f),mix(leftKick[j],leftKick[j+1],f),left)
          const pulse=mix(mix(top[j],top[j+1],f),mix(under[j],under[j+1],f),exposedLower)
          const hip=mix(bank[j],bank[j+1],f)
          normal.set(cy*side+sy*radial,.38,-sy*side+cy*radial).normalize()
          drag(force,pelvis.relative,normal)
          const windward=tanh(force.dot(normal))
          // Alternating lobes vent at the sides of the lifted skirt. The
          // overlap rides one pocket, the free linen rolls under.
          const lobe=.82+.13*sin(phase*.5+1.8*h+state.gait)+.08*side*windward
          const pocket=free*lobe*(.93-.61*front)
          const drive=mix(R,L,left)
          const back=1-front
          const knee=(drive*.87+.13*max(L,R))*front
          // Guaranteed analytical angle & radial margin: outer tunic sits smoothly outside lower overlap
          // and lower exposed hem never out-lifts upper tunic during rapid airborne drops.
          const layerOffset=light?-.09+.03*exposedLower:.068
          const flare=t*(.12*bounce+.072*trail+.12*pulse+wave+.048*layer.drift.x*back
            +flow*.13*back+(light?.55:.79)*pocket+(light?.13:.21)*spinCent)+r*layerOffset
            +h*(.12*kick*front+.087*windward+.005*pose.ribs)
          const curl=light?.094*smooth((411-y)/52)*abs(free):0
          const angle=max(-.068,min(1.84,r*knee+flare*(1-.63*knee)-curl))
          const distance=max(0,566-y),sn=sin(angle),cs=cos(angle)
          const arc=distance*sn+(cs-1)*max(0,radius-66)*.71
          let dx=x+side*(arc-distance*sin(r*knee)*.87)+swing*12*t*t
            +h*h*(43*(hip-pose.bank-.4*yaw)+14*resp.cross)
          const depth=z+radial*arc+.14*distance*sin(r*knee)
          let py=y+distance*(1-cs)+(.48*max(0,radius-64)+21)*sn
          const radialScale=(light?.945+.055*exposedLower:1.055)*(1+.11*r*knee+.12*t*pose.fold)
          dx*=radialScale
          const dz=depth*(light?.945+.055*exposedLower:1.045)
          let px=origin.x+cy*dx+sy*dz,pz=origin.z-sy*dx+cy*dz
          py+=origin.y-566
          contact.set(px,py,pz)
          contact.x=constrain(contact,light?36:26)
          for(const leg of (light?legsLow:legsHigh))leg.project(contact)
          const arm=light?armLow:armHigh
          arm.project(contact)
          contact.toArray(pos.array,3*i)
        }
        if(state.display){finish(mesh);seamNormals(mesh,cols)}
      }
    }
    // The tassel samples its constrained anchor at every physics tick,
    // including ticks between rendered frames.
    outerField.build(origin,allPieces)
    state.skirtOuter=outerField
  }
}

// A biased ribbon is woven around a moving centreline and smoothly guided
// outside the live deformed two-tier skirt with continuous radial projection (zero discontinuities).
export function ribbonSolver(sash){
  const trail=sash.getObjectByName('Gold-edged sash tail'),tip=sash.getObjectByName('Sash tassel anchor')
  const solve=response(23,.43,.62)
  const torsion=wave(39),twist=new T.Quaternion()
  const n=32,guide=Array.from({length:n+1},()=>V()),rot=guide.map(()=>new T.Quaternion())
  // Bind one immutable material coordinate to each vertex of the cloth,
  // piping and knot so no per-tick conversion back from rest XYZ is needed.
  function bind(x,y,z){
    const t=sat((665-y)/350)*n,i=min(n-1,Math.floor(t)),u=t/n
    const center=-115*smooth(u/.52)+10*smooth((u-.52)/.47)
    return {i,f:t-i,bias:x-center,depth:z-67-60*smooth(u/.88),
      margin:2.5+8.5*smooth((u-.65)/.35),tipWeight:smooth((u-.8)/.2)}
  }
  const end=bind(...tip.userData.anchorField.rest)
  const pieces=trail.children.filter(o=>o.isMesh).map(mesh=>{
    const pos=dynamic(mesh,'sash')
    const rest=Array.from({length:pos.count},(_,i)=>bind(pos.getX(i),pos.getY(i),pos.getZ(i)))
    return {mesh,pos,rest}
  })
  const thighR=capsule('hipR','kneeR',46,44)
  const q=new T.Quaternion(),dir=V(),v=V(),base=V(),local=new T.Matrix4()
  function map({i,f,bias,depth,margin,tipWeight},state,draft){
    const {skirtOuter,constrainArm:constrain}=state
    q.slerpQuaternions(rot[i],rot[i+1],f)
    base.lerpVectors(guide[i],guide[i+1],f)
    v.set(bias,0,depth).applyQuaternion(q)
    v.add(base)
    skirtOuter.drapeRibbon(v,5*smooth(state.pose.slide/340))
    thighR.project(v)
    // Keep the ribbon between the live skirt and the passing forearm.
    const before=v.x
    v.x=constrain(v,margin)
    // Reserve space for the flared silk strands below the knot, too.
    // Ease this correction into the last span of ribbon above the knot.
    if(tipWeight>0){
      const limit=max(constrain(v,25,22,9*draft),
        constrain(v,34,56,27*draft))
      v.x=mix(v.x,limit,tipWeight)
    }
    if(v.x>before){
      const bound=v.x
      skirtOuter.drapeRibbon(v,5*smooth(state.pose.slide/340))
      v.x=max(v.x,bound)
    }
    v.y=max(83,v.y)
    v.applyMatrix4(local)
  }
  return (state,dt)=>{
    const {points,frames,spine,flow,wind,skirtOuter}=state
    const constrain=state.constrainArm
    thighR.set(points)
    const {free,bounce,trail:whip,swing,pulse,pressure,cross}=solve(spine,state,dt)
    torsion.step(state.pose.waistYaw+.34*swing-.31*cross,dt)
    local.copy(frames.spine).invert();local.elements[13]+=665
    const knee=points.kneeR,hip=points.hipR
    const bend=sat((knee.z-hip.z-13)/231)
    const draft=.84*flow+.18*pressure+.22*wind.layers.medium.drift.x
    const phase=wind.time*15
    guide[0].set(0,0,76).applyMatrix4(frames.spine)
    for(let i=1;i<=n;i++){
      const t=(i-.5)/n,loft=smooth(free/1.1),loose=smooth((t-.18+.11*loft)/(.61-.17*loft))
      const wave=(.13*draft+.047*wind.layers.medium.waveAmp.x)*sin(phase-9*t)
      const bendWave=.21*pulse.at(t)+.26*(torsion.at(t)-torsion.at(0))
      // During jump bloom (loft > 0), lift the ribbon gently forward-and-outward over the flaring skirt.
      const forward=.48+.54*bend+.22*loft
      const swingBack=loose*(draft*1.23+.62*free+.21*bounce+.24*whip+wave+bendWave)
      const a=forward*(1-loose)-swingBack
      const b=(.52+.06*draft+.24*bend+.12*loft)*(1-loose)+loose*(.08+.16*bend+.19*swing+.10*free+wave-.14*cross)
      dir.set(-sin(b),-cos(a)*cos(b),sin(a)*cos(b))
      guide[i].copy(guide[i-1]).addScaledVector(dir,442/n)
      guide[i].y=max(82,guide[i].y)
      // Smoothly lift centerline outside the live skirt envelope, then stay strictly inside the arm envelope.
      skirtOuter.drapeRibbon(guide[i])
      guide[i].x=constrain(guide[i],4+8*smooth((t-.55)/.45))
    }
    // Smooth the centerline slightly after collision projection so ribbon bends stay silky continuous.
    for(let pass=0;pass<2;pass++)for(let i=1;i<n;i++){
      guide[i].x=mix(guide[i].x,.5*(guide[i-1].x+guide[i+1].x),.32)
      guide[i].z=mix(guide[i].z,.5*(guide[i-1].z+guide[i+1].z),.32)
    }
    for(let i=1;i<=n;i++){
      dir.subVectors(guide[i],guide[i-1])
      const u=i/n
      const turn=u*(torsion.at(u)+.27*sin(phase-7*u)*sat(draft+.33*abs(free)))
      if(dir.lengthSq()>1e-4)rot[i].setFromUnitVectors(down,dir.normalize())
        .multiply(twist.setFromAxisAngle(down,turn))
    }
    if(state.display)for(const {mesh,pos,rest} of pieces){
      for(let i=0;i<pos.count;i++){
        map(rest[i],state,draft)
        v.toArray(pos.array,3*i)
      }
      finish(mesh)
    }
    map(end,state,draft)
    tip.position.copy(v)
  }
}
const down=V(0,-1,0)
