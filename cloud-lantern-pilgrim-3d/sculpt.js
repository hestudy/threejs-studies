// Distances are in plate units. Y is up, +Z is the face of the model.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const {sin,cos,PI,pow,abs,sqrt}=Math, tau=2*PI
export const mix=(a,b,t)=>a+(b-a)*t
export const sat=x=>Math.min(1,Math.max(0,x))
export const smooth=x=>sat(x)**2*(3-2*sat(x))
export const V=(...a)=>new T.Vector3(...a)
export function group(parent,name,x=0,y=0,z=0){
  const g=new T.Group()
  g.name=name; g.position.set(x,y,z); parent?.add(g)
  return g
}
export function mesh(parent,geo,mat,x=0,y=0,z=0){
  const obj=new T.Mesh(geo,mat)
  obj.position.set(x,y,z); obj.castShadow=obj.receiveShadow=!mat.transparent&&!mat.isMeshBasicMaterial
  parent.add(obj)
  return obj
}
export function oval(parent,mat,center,rx,ry=rx,rz=rx,n=28){
  const obj=mesh(parent,new T.SphereGeometry(1,n,Math.floor(n*.75)),mat,...center)
  obj.scale.set(rx,ry,rz); return obj
}
// Cubic interpolation of control sections; does not require uniform knot spacing.
export function section(rows,t){
  const q=sat(t)*(rows.length-1), k=Math.min(rows.length-2,Math.floor(q)), f=q-k
  const a=rows[Math.max(k-1,0)],b=rows[k],c=rows[k+1],d=rows[Math.min(k+2,rows.length-1)]
  return b.map((v,i)=>v+f*.5*(c[i]-a[i]+f*(2*a[i]-5*v+4*c[i]-d[i]+f*(3*(v-c[i])+d[i]-a[i]))))
}
export function grid(parent,mat,nu,nv,fn,{reverse=false,loop=false}={}){
  const pos=[],idx=[],uv=[],colors=[]
  for(let j=0;j<=nv;j++) for(let i=0;i<=nu;i++){
    const u=i/nu,v=j/nv, [x,y,z,s=u,t=1-v,col]=fn(u,v)
    pos.push(x,y,z); uv.push(s,t)
    if(col)colors.push(...col)
    if(i&&j){
      const d=j*(nu+1)+i,c=d-1,b=d-nu-1,a=b-1
      if(reverse) idx.push(a,c,b,b,c,d)
      else idx.push(a,b,c,b,d,c)
    }
  }
  if(pos.some(v=>!Number.isFinite(v)))throw Error("Invalid surface "+parent.name+" / "+mat.name)
  const geo=new T.BufferGeometry()
  geo.setIndex(idx)
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  if(colors.length)geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.computeVertexNormals()
  if(loop){
    const n=geo.attributes.normal, t=V(),s=V()
    for(let i=0;i<n.count;i+=nu+1){
      t.fromBufferAttribute(n,i).add(s.fromBufferAttribute(n,i+nu)).normalize()
      n.setXYZ(i,t.x,t.y,t.z); n.setXYZ(i+nu,t.x,t.y,t.z)
    }
  }
  return mesh(parent,geo,mat)
}
// Body of revolution with independent horizontal and sagittal radii and optional fold field.
// Section format [height, half-width, half-depth, center X, center Z].
export function loft(parent,mat,rows,warp,n=56,sub=5){
  rows=rows.map(([y,rx,rz=rx,x=0,z=0])=>[y,rx,rz,x,z])
  let last=-1,ring
  return grid(parent,mat,n,(rows.length-1)*sub,(u,v)=>{
    if(last!==v){ring=section(rows,v);last=v}
    const [y,rx,rz=rx,x=0,z=0]=ring,a=(u-.5)*tau
    const p=[x+sin(a)*rx,y,z+cos(a)*rz]
    return warp?warp(p,a,v,ring):p
  },{loop:true,reverse:rows[0][0]>rows.at(-1)[0]})
}
export function wire(parent,mat,pts,r=.9,n=8,closed=false,steps){
  const path=new T.CatmullRomCurve3(pts.map(p=>V(...p)),closed,'catmullrom',.5)
  return mesh(parent,new T.TubeGeometry(path,steps||Math.max(12,pts.length*3),r,n,closed),mat)
}
// Swept elliptical cross sections. Project a reference normal into each moving frame.
// Data [x,y,z,width,depth], optional torsion, central ridge or flute profile.
export function plume(parent,mat,rows,normal=[0,0,1],opts={}){
  let last,point,dir,wide,deep,w,h
  const {twist=0,shape=null,n=16,steps=(rows.length-1)*7}=opts
  return grid(parent,mat,n,steps,(u,v)=>{
    if(last!==v){
      last=v
      const row=section(rows,v)
      point=V(...row); w=Math.max(.035,row[3]);h=Math.max(.035,row[4]??w)
      dir=V(...section(rows,v+.001)).sub(V(...section(rows,v-.001))).normalize()
      wide=V(...normal).cross(dir)
      if(wide.lengthSq()<.00001)wide=V(1,0,0).cross(dir)
      wide.normalize().applyAxisAngle(dir,twist*v)
      deep=dir.clone().cross(wide).normalize()
    }
    const a=u*tau, scale=shape?shape(a,v):1
    return point.clone().addScaledVector(wide,w*cos(a)*scale).addScaledVector(deep,h*sin(a)*scale).toArray()
  },{loop:true})
}
// Two bevels and a pyramidal inset keep the gem readable at turnaround scale.
export function gem(parent,m,x,y,z,w,h,light=false){
  const g=group(parent,'Lozenge',x,y,z)
  const rings=[[.92,0],[1,w*.16],[.81,w*.33],[.68,w*.26],[.58,w*.37],[.001,w*.66]]
  const mats=[m.bronze,m.gold,m.edge,m.bronze,light?m.light:m.gold]
  for(let j=0;j<rings.length-1;j++){
    const arr=[]
    const p=(i,k)=>[sin(i*PI/2)*w*rings[k][0],cos(i*PI/2)*h*rings[k][0],rings[k][1]]
    for(let i=0;i<4;i++)arr.push(...p(i,j),...p(i,j+1),...p(i+1,j),...p(i+1,j),...p(i,j+1),...p(i+1,j+1))
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(arr,3))
    geo.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(arr.length*2/3),2))
    geo.computeVertexNormals()
    mesh(g,geo,mats[j])
  }
  return g
}
export function star(parent,mat,x,y,z,w,h,depth=5){
  const arr=[]
  for(let i=0;i<8;i++){
    const p=k=>[x+w*cos(k*PI/4)*(k%2?.39:1),y+h*sin(k*PI/4)*(k%2?.39:1),z+(k%2?0:depth*.19)]
    arr.push(...p(i),...p(i+1),x,y,z+depth)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(arr,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(48),2))
  geo.computeVertexNormals()
  return mesh(parent,geo,mat)
}
// Batch static parts by finish, leaving articulated parent nodes intact.
export function batch(g){
  g.updateWorldMatrix(true,true)
  const inv=g.matrixWorld.clone().invert(), bins=new Map()
  function collect(o){
    if(o!==g&&(o.userData.pendulum||o.userData.anchorField||o.userData.windRig))return
    if(o.isMesh&&!o.material.transparent&&!o.morphTargetInfluences){
      const k=o.material
      if(!bins.has(k))bins.set(k,[])
      bins.get(k).push(o)
    }
    for(const child of o.children)collect(child)
  }
  collect(g)
  for(const [mat,list] of bins){
    if(list.length<2)continue
    const geos=list.map(o=>{
      const geo=o.geometry.clone()
      const matrix=inv.clone().multiply(o.matrixWorld)
      geo.applyMatrix4(matrix)
      if(!geo.index)geo.setIndex(Array.from({length:geo.attributes.position.count},(_,i)=>i))
      if(matrix.determinant()<0){
        const indices=geo.index.array
        for(let i=0;i<indices.length;i+=3){
          const tmp=indices[i];indices[i]=indices[i+1];indices[i+1]=tmp
        }
      }
      o.removeFromParent()
      return geo
    })
    mesh(g,mergeGeometries(geos),mat).name=mat.name
    geos.forEach(geo=>geo.dispose())
  }
}

// Two quadrature morphs represent a continuous travelling wave. Evaluate the
// displacement in rest space so piping, panels and bindings stay sewn together.
export function breeze(root,field,speed=1.7){
  root.traverse(obj=>{
    if(!obj.isMesh)return
    const geo=obj.geometry, pos=geo.attributes.position
    const sine=pos.clone(), cosine=pos.clone()
    for(let i=0;i<pos.count;i++){
      const [phase,dx,dy,dz]=field(pos.getX(i),pos.getY(i),pos.getZ(i))
      const s=sin(phase),c=cos(phase)
      sine.setXYZ(i,c*dx,c*dy,c*dz)
      cosine.setXYZ(i,s*dx,s*dy,s*dz)
    }
    geo.morphTargetsRelative=true
    geo.morphAttributes.position=[sine,cosine]
    // Store normal deltas as well, preserving smoothed UV seams at rest.
    const ref=new T.BufferGeometry()
    ref.setIndex(geo.index)
    const original=pos.clone()
    ref.setAttribute('position',original)
    ref.computeVertexNormals()
    const base=ref.attributes.normal.clone()
    geo.morphAttributes.normal=[sine,cosine].map(offset=>{
      for(let i=0;i<pos.array.length;i++)original.array[i]=pos.array[i]+offset.array[i]
      ref.computeVertexNormals()
      const delta=ref.attributes.normal.clone()
      for(let i=0;i<delta.array.length;i++)delta.array[i]-=base.array[i]
      return delta
    })
    ref.dispose()
    obj.updateMorphTargets()
    obj.userData.breeze=speed
  })
}

// Five-channel physically-driven cloth & hair morph builder:
//   [0] gravity  — heavy plumb sag & deeper vertical drape when wind calms
//   [1] drift    — downwind aerodynamic push & lift during breeze/gusts
//   [2] waveCos  — quadrature cosine basis for travelling cloth ripples
//   [3] waveSin  — quadrature sine basis (cos(phase - wt) propagates anchor -> hem)
//   [4] cross    — orthogonal cross-breeze pendulum sweep
// Evaluates every mesh in the same rest-space field so piping, hems and linings stay welded.
export function drapeWind(root,field,spec={}){
  root.traverse(obj=>{
    if(!obj.isMesh)return
    const geo=obj.geometry,pos=geo.attributes.position
    const count=pos.count
    const mGrav=new T.Float32BufferAttribute(new Float32Array(count*3),3)
    const mDrift=new T.Float32BufferAttribute(new Float32Array(count*3),3)
    const mWaveC=new T.Float32BufferAttribute(new Float32Array(count*3),3)
    const mWaveS=new T.Float32BufferAttribute(new Float32Array(count*3),3)
    const mCross=new T.Float32BufferAttribute(new Float32Array(count*3),3)
    const bloom=spec.bloom?mCross.clone():null
    const flutter=spec.flutter?[mCross.clone(),mCross.clone()]:null
    for(let i=0;i<count;i++){
      const r=field(pos.getX(i),pos.getY(i),pos.getZ(i),1-geo.attributes.uv.getY(i))
      const ph=r.phase,c=cos(ph),s=sin(ph)
      mGrav.setXYZ(i,r.gravity[0],r.gravity[1],r.gravity[2])
      mDrift.setXYZ(i,r.drift[0],r.drift[1],r.drift[2])
      mWaveC.setXYZ(i,c*r.wave[0],c*r.wave[1],c*r.wave[2])
      mWaveS.setXYZ(i,s*r.wave[0],s*r.wave[1],s*r.wave[2])
      mCross.setXYZ(i,r.cross[0],r.cross[1],r.cross[2])
      if(bloom)bloom.setXYZ(i,...r.bloom)
      if(flutter){
        const a=r.flutterPhase,v=r.flutter
        flutter[0].setXYZ(i,cos(a)*v[0],cos(a)*v[1],cos(a)*v[2])
        flutter[1].setXYZ(i,sin(a)*v[0],sin(a)*v[1],sin(a)*v[2])
      }
    }
    const morphs=[mGrav,mDrift,mWaveC,mWaveS,mCross]
    if(bloom)morphs.push(bloom)
    if(flutter)morphs.push(...flutter)
    geo.morphTargetsRelative=true
    geo.morphAttributes.position=morphs
    // Precompute exact normal deltas for every morph basis so lighting & silk sheen
    // respond crisply to gravity folds and travelling wind ripples.
    const ref=new T.BufferGeometry()
    ref.setIndex(geo.index)
    const work=pos.clone()
    ref.setAttribute('position',work)
    ref.computeVertexNormals()
    const base=ref.attributes.normal.clone()
    geo.morphAttributes.normal=morphs.map(offset=>{
      for(let i=0;i<pos.array.length;i++)work.array[i]=pos.array[i]+offset.array[i]
      ref.computeVertexNormals()
      const delta=ref.attributes.normal.clone()
      for(let i=0;i<delta.array.length;i++)delta.array[i]-=base.array[i]
      return delta
    })
    ref.dispose()
    obj.updateMorphTargets()
    obj.userData.windRig={
      mass:spec.mass||'medium',
      bloom:spec.bloom,flutter:spec.flutter,
      amp:spec.amp??1,
      gravityScale:spec.gravityScale??1,
      driftScale:spec.driftScale??1,
      crossScale:spec.crossScale??1,
      speedMul:spec.speedMul??1,
      lag:spec.lag??0,
    }
  })
}
