import * as T from 'three'

const {cos,sin,PI,hypot,abs,min,max}=Math
const V=(x,y,z)=>new T.Vector3(x,y,z)
const C=hex=>new T.Color(hex)
const up=V(0,1,0)
const radial=a=>V(cos(a),0,sin(a))
const clamp=x=>min(1,max(0,x))

// Indexed sections share vertices along blade ridges and around grain hulls.
// The flex value follows the joint along the stem, never the height of a
// dangling grain. A whole panicle therefore travels with its own neck.
function geometry() {
  const positions=[],normals=[],colors=[],sway=[],indices=[]
  function vertex(p,n,c,weight) {
    positions.push(p.x,p.y,p.z)
    normals.push(n.x,n.y,n.z)
    colors.push(c.r,c.g,c.b)
    sway.push(weight)
    return sway.length-1
  }
  function stitch(a,b,c,d) { indices.push(a,b,c,c,b,d) }
  function tube(path,startRadius,endRadius,color,weight) {
    path.forEach((p,i)=>{
      const t=i/(path.length-1)
      const along=path[min(i+1,path.length-1)].clone().sub(path[max(i-1,0)]).normalize()
      const side=V().crossVectors(along,V(.22,0,1)).normalize()
      const across=V().crossVectors(along,side)
      const k=sway.length
      for(let j=0;j<3;j++) {
        const a=j*2*PI/3
        const normal=side.clone().multiplyScalar(cos(a)).addScaledVector(across,sin(a))
        const point=p.clone().addScaledVector(normal,startRadius+(endRadius-startRadius)*t)
        vertex(point,normal.addScaledVector(up,.92).normalize(),color(t),weight(t))
        const next=k+(j+1)%3
        if(i) stitch(k+j-3,next-3,k+j,next)
      }
    })
  }
  function blade(start,angle,rise,reach,drop,width,twist,base,tip,weight,detail,tipFlex=.78) {
    const out=radial(angle), side=radial(angle+PI/2)
    const segments=[5,3,2][detail], folded=detail===0
    const stride=folded?3:2
    for(let i=0;i<=segments;i++) {
      const t=i/segments
      const point=start.clone().addScaledVector(out,reach*(.29*t+.71*t*t))
        .addScaledVector(up,rise*t-drop*t*t)
      const color=base.clone().lerp(tip,t)
      const flex=weight+(1-weight)*t*tipFlex
      const k=sway.length
      if(i===segments) {
        vertex(point,up,color,flex)
        indices.push(k-stride,k-stride+1,k)
        if(folded) indices.push(k-2,k-1,k)
        break
      }
      const w=width*(.47+.6*sin(PI*(.13+.87*t)))*(1-t*t*.53)
      const axis=side.clone().applyAxisAngle(out,twist*t)
      for(let j=0;j<stride;j++) {
        const u=2*j/(stride-1)-1
        const p=point.clone().addScaledVector(axis,w*u)
        if(u===0) p.y+=w*.39
        const normal=V(0,1,0).addScaledVector(axis,u*.34).addScaledVector(out,t*.45)
        vertex(p,normal.normalize(),color.clone().multiplyScalar(u===0?1.21:1+u*.12),flex)
        if(i&&j) stitch(k+j-stride-1,k+j-stride,k+j-1,k+j)
      }
    }
  }
  function grain(base,axis,width,color,flex,awn) {
    const along=axis.clone().normalize()
    const right=V().crossVectors(along,V(1,0,.2)).normalize()
    const across=V().crossVectors(along,right)
    const tip=base.clone().add(axis)
    const k=vertex(base,up,color.clone().multiplyScalar(.72),flex)
    vertex(tip,up,color.clone().multiplyScalar(1.07),flex)
    for(let i=0;i<4;i++) {
      const t=i*PI/2
      const d=right.clone().multiplyScalar(cos(t)).addScaledVector(across,sin(t))
      const normal=d.clone().addScaledVector(up,1.28).normalize()
      const flank=color.clone().multiplyScalar(.86+.17*cos(t))
      vertex(base.clone().addScaledVector(axis,.31).addScaledVector(d,width),normal,flank,flex)
      vertex(base.clone().addScaledVector(axis,.69).addScaledVector(d,width*.88),normal,color,flex)
      const a=k+i*2+2,b=k+2+(i+1)%4*2
      indices.push(k,b,a,k+1,a+1,b+1)
      stitch(a,b,a+1,b+1)
    }
    if(awn) {
      const m=vertex(tip.clone().addScaledVector(right,.0022),up,color,flex)
      vertex(tip.clone().addScaledVector(axis,.85).addScaledVector(up,-.014),up,color,flex)
      indices.push(k+1,m,m+1)
    }
  }
  function finish() {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.setAttribute('aSway',new T.Float32BufferAttribute(sway,1))
    g.setIndex(indices)
    return g
  }
  return {vertex,stitch,blade,tube,grain,finish}
}

// Three representations share the exact same roots, leaf directions, bent
// centerlines, colors and wind weights. Only the cross sections change.
function tuft(detail) {
  const g=geometry()
  for(let stem=0;stem<4;stem++) {
    const a=stem*2.4+.2, spread=radial(a)
    const dir=radial([.22,1.15,-1.05,-.19][stem])
    const side=V().crossVectors(dir,up)
    const H=[1.05,.95,1,1.11][stem]
    const sag=[.40,.29,.33,.45][stem]
    const flex=H*.94
    const culm=t=>spread.clone().multiplyScalar(.028+t*.084)
      .addScaledVector(dir,t*t*.109)
      .addScaledVector(up,(-.055+.95*t)*H)
    const head=t=>culm(1).addScaledVector(dir,.222*t+.057*sin(PI*t))
      .addScaledVector(up,H*(.273*t-sag*t*t))
    const root=C(0x745018),straw=C(0xf5b430),husk=C(0xffd659),light=C(0xfffebc)
    const steps=[4,2,1][detail]
    if(detail===0) {
      g.tube([0,.25,.50,.75,1].map(culm),.011,.005,
        t=>root.clone().lerp(straw,t),t=>t*t*flex)
      g.tube([0,.125,.25,.375,.50,.625,.75,.875,1].map(head),.005,.002,
        t=>straw.clone().lerp(husk,t),()=>flex)
    } else {
      for(let j=0;j<=steps;j++) {
        const t=j/steps
        const left=culm(t).addScaledVector(side,-.016)
        const k=g.vertex(left,up,root.clone().lerp(straw,t),t*t*flex)
        g.vertex(culm(t).addScaledVector(side,.016),up,root.clone().lerp(straw,t),t*t*flex)
        if(j) g.stitch(k-2,k-1,k,k+1)
      }
    }
    for(let j=0;j<(detail===2?2:3);j++) {
      const t=[.25,.50,.75][j]
      // Anchor precisely to the rendered segment (including its wind weight).
      const low=Math.floor(t*steps)/steps, high=low+1/steps, f=(t-low)*steps
      const base=culm(low).lerp(culm(high),f)
      const weight=((1-f)*low*low+f*high*high)*flex
      const tip=C(0xffdf59).lerp(C(0xecc645),.5*cos(stem*1.6+j)+.5)
      g.blade(base,a+2.51*j,[1.05,.92,.57][j]*H,[.39,.36,.267][j],
        [.53,.51,.35][j]+.117*sin(stem+j*2.8),[.023,.026,.017][j]*(detail===2?1.40:1),
        .93*cos(stem*1.7-j),root.clone().lerp(C(0xc69224),t),tip,weight,detail)
    }
    if(detail===0) {
      // Alternating secondary branches, each with a short row of husks.
      // The outer ones droop further as the rachis turns downward.
      for(let i=1;i<=8;i++) {
        const t=i/8, anchor=head(t)
        const s=i%2?1:-1
        const d=dir.clone().multiplyScalar(.049*(1.3-t))
          .addScaledVector(side,s*(.018+.023*(1-t)))
          .addScaledVector(up,-.037-.028*t)
        const end=anchor.clone().add(d)
        const k=g.vertex(anchor.clone().addScaledVector(dir,-.0035),up,husk,flex)
        g.vertex(anchor.clone().addScaledVector(dir,.0035),up,husk,flex)
        g.vertex(end.clone().addScaledVector(dir,-.002),up,husk,flex)
        g.vertex(end.clone().addScaledVector(dir,.002),up,husk,flex)
        g.stitch(k,k+1,k+2,k+3)
        for(let j=0;j<3;j++) {
          const from=anchor.clone().addScaledVector(d,.16+j*.396)
          const axis=d.clone().multiplyScalar(.42).addScaledVector(up,-.019)
            .addScaledVector(dir,j===1?-.014:.010).addScaledVector(side,j===1?-.018*s:.005*s)
          const tint=husk.clone().lerp(light,.55+.38*sin(i*3.9+j+stem*.7))
          g.grain(from,axis,.0088+.0013*cos(j+i),tint,flex,j===2)
        }
      }
    } else {
      const mid=detail===1
      const segments=mid?7:3
      for(let j=0;j<=segments;j++) {
        const t=j/segments
        const p=head(t)
        const w=(.009+.021*sin(PI*t))*(mid ? .52 : 1.54)
        const cross=side.clone().multiplyScalar(w).addScaledVector(up,mid ? .005 : .023)
        const color=husk.clone().lerp(light,.52+.24*sin(j+stem))
        const k=g.vertex(p.clone().sub(cross),up,color,flex)
        g.vertex(p.clone().add(cross),up,color,flex)
        if(j) g.stitch(k-2,k-1,k,k+1)
      }
      // Individual pendent spikelets break up the outline at walking distance.
      if(mid) for(let j=1;j<=7;j++) {
        const t=j/7, sign=j%2?1:-1
        const p=head(t)
        const d=dir.clone().multiplyScalar(.059*(1.24-t))
          .addScaledVector(side,.034*sign).addScaledVector(up,-.08-.022*t)
        const midPoint=p.clone().addScaledVector(d,.54)
        const edge=side.clone().multiplyScalar(.012).addScaledVector(dir,.016*sign)
        const k=g.vertex(p,up,husk,flex)
        g.vertex(midPoint.clone().sub(edge),up,light,flex)
        g.vertex(midPoint.clone().add(edge),up,husk,flex)
        g.vertex(p.clone().add(d),up,husk,flex)
        g.stitch(k,k+1,k+2,k+3)
      }
    }
  }
  return g.finish()
}

function verge(flower) {
  const g=geometry()
  for(let j=0;j<8;j++) {
    g.blade(V(0,-.035,0),j*2.4,.55+.17*cos(j*2),.18+.11*sin(j*4),
      .19+.08*cos(j),.028,sin(j),C(0x50632e),C(0xe5dd4b),0,1,.37)
  }
  if(flower) {
    const center=V(.04,.52,.02)
    g.tube([V(),center],.009,.006,()=>C(0x61973b),t=>t*.48)
    for(let j=0;j<6;j++) {
      const angle=j*PI/3
      const tip=center.clone().addScaledVector(radial(angle),.086).addScaledVector(up,.029)
      const side=radial(angle+PI/2)
      const middle=center.clone().lerp(tip,.62)
      const k=g.vertex(center,up,C(0xffb90f),.48)
      g.vertex(middle.clone().addScaledVector(side,.035),up,C(flower),.48)
      g.vertex(middle.clone().addScaledVector(side,-.035),up,C(flower),.48)
      g.vertex(tip,up,C(flower),.48)
      g.stitch(k,k+1,k+2,k+3)
    }
  }
  return g.finish()
}

export function plantRice({scene,straw,trees,h,road,bank,lane,rand,stoneRegistry}) {
  const patches=[]
  const grass=[null,0xfffbe3,0xff582f,0xffca11].map(verge)
  const matrix=new T.Matrix4()
  const tilesX=16, tilesZ=14, dx=66/tilesX, dz=56.1/tilesZ
  const grid=11
  const margins=grass.map(()=>[])
  function pack(list,matrices,colors,repels) {
    list.forEach(({x,y,z,angle,scale,tint,repelX=0,repelZ=0},i)=>{
      matrix.makeRotationY(angle).scale(V(scale,scale,scale))
      matrix.setPosition(x,y,z).toArray(matrices,i*16)
      tint.toArray(colors,i*3)
      if(repels){
        repels[i*2]=repelX
        repels[i*2+1]=repelZ
      }
    })
  }

  for(let ix=0;ix<tilesX;ix++)for(let iz=0;iz<tilesZ;iz++) {
    const X=-33+ix*dx,Z=-32+iz*dz
    const cells=Array.from({length:9},()=>[])
    for(let j=0;j<grid;j++)for(let k=0;k<grid;k++) {
      const x=X+(j+rand(.02,.98))*dx/grid,z=Z+(k+rand(.02,.98))*dz/grid
      const d=bank(x,z),a=road(x,z)
      if(d<.19||a<-.03||(x>13&&x<19&&z< -8&&z>-14))continue
      const y=h(x,z)
      const edge=(x>10.5&&x<14.7&&z>-.9&&z<1.27)||d<1.1||a<.58||
        trees.some(([u,v,s])=>abs(x-u)<s&&hypot(x-u,z-v)<s)
      if(edge) {
        for(let m=0;m<3;m++) {
          let u=x+rand(-.16,.16),v=z+rand(-.16,.16)
          const flower=rand(0,1)<.17 ? Math.floor(rand(1,4)) : 0
          let sc=rand(.55,1.25)
          const tint=flower?C(0xffffff):C(0x8acb75).lerp(C(0xfffcdd),rand(0,1))
          const ang=rand(0,6.28)
          let repelX=0,repelZ=0
          if(stoneRegistry){
            const uy=h(u,v)
            const q=stoneRegistry.queryFoliage(u,v,uy,true)
            if(q.culled)continue
            u+=q.offsetX;v+=q.offsetZ
            sc*=q.scaleMul
            repelX=q.repelX;repelZ=q.repelZ
          }
          margins[flower].push({x:u,y:h(u,v),z:v,angle:ang,scale:sc,tint,repelX,repelZ})
        }
        continue
      }
      const flow=sin(x*.88+z*1.54+sin(x*.9-z*.56)*1.36)
      const patch=.44+.32*sin(.64*x+.58*z+1.8*sin(z*.6))+.15*cos(1.5*z-.54*x)+.18*flow
      let scale=rand(.88,1.09)*(1+.079*flow)
      const tint=C(0xe3a13b).lerp(C(0xfffee9),clamp(patch+rand(-.05,.30)))
        .multiplyScalar(rand(.83,1.17))
      const angle=flow*.61+rand(-1.13,1.13)
      let px=x,pz=z,py=y,repelX=0,repelZ=0
      if(stoneRegistry){
        const q=stoneRegistry.queryFoliage(px,pz,py,false)
        if(q.culled)continue
        px+=q.offsetX;pz+=q.offsetZ;py=h(px,pz)
        scale*=q.scaleMul
        repelX=q.repelX;repelZ=q.repelZ
      }
      cells[Math.floor(j/4)*3+Math.floor(k/4)].push({x:px,y:py,z:pz,scale,tint,angle,repelX,repelZ})
    }
    for(const cell of cells) {
      const count=cell.length
      if(!count)continue
      const matrices=new Float32Array(count*16), colors=new Float32Array(count*3), repels=new Float32Array(count*2)
      pack(cell,matrices,colors,repels)
      const bounds=new T.Sphere().setFromPoints(cell.map(({x,y,z})=>V(x,y+.55,z)))
      bounds.radius+=1.75 // includes the fully bent tips, not just the roots
      patches.push({matrices,colors,repels,count,bounds,level:-1})
    }
  }
  margins.forEach((plants,i)=>{
    const list=plants.filter(({x,z})=>x< -11.62||x> -2.38||abs(z-lane(x))>1.53)
    const mesh=new T.InstancedMesh(grass[i],straw,list.length)
    mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(list.length*3),3)
    const repelAttr=new T.InstancedBufferAttribute(new Float32Array(list.length*2),2)
    pack(list,mesh.instanceMatrix.array,mesh.instanceColor.array,repelAttr.array)
    mesh.geometry.setAttribute('aRepel',repelAttr)
    mesh.receiveShadow=true
    scene.add(mesh)
  })
  return riceVisibility(scene,straw,patches)
}

// Frustum-cull small patches, then pack them into at most three draw calls.
// A stationary camera needs no uploads, even as the wind keeps animating.
function riceVisibility(scene,straw,patches) {
  const total=patches.reduce((n,p)=>n+p.count,0)
  const meshes=[0,1,2].map(level=>{
    const geo=tuft(level)
    const repelAttr=new T.InstancedBufferAttribute(new Float32Array(total*2),2)
    repelAttr.setUsage(T.DynamicDrawUsage)
    geo.setAttribute('aRepel',repelAttr)
    const mesh=new T.InstancedMesh(geo,straw,total)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(total*3),3)
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
    mesh.userData.repelAttr=repelAttr
    mesh.frustumCulled=false
    mesh.receiveShadow=true
    mesh.count=0
    scene.add(mesh)
    return mesh
  })
  const frustum=new T.Frustum(), projection=new T.Matrix4()
  return camera=>{
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    let dirty=false
    for(const patch of patches) {
      let level=-1
      if(frustum.intersectsSphere(patch.bounds)) {
        const d=camera.position.distanceTo(patch.bounds.center)
        const near=patch.level===0?5.85:5.45
        const middle=patch.level===1?14.5:14
        level=d<near?0:d<middle?1:2
      }
      if(level!==patch.level) {
        patch.level=level
        dirty=true
      }
    }
    if(!dirty)return
    for(const mesh of meshes)mesh.count=0
    for(const patch of patches) {
      if(patch.level<0)continue
      const mesh=meshes[patch.level]
      mesh.instanceMatrix.array.set(patch.matrices,mesh.count*16)
      mesh.instanceColor.array.set(patch.colors,mesh.count*3)
      mesh.userData.repelAttr.array.set(patch.repels,mesh.count*2)
      mesh.count+=patch.count
    }
    for(const mesh of meshes) {
      mesh.visible=mesh.count>0
      if(!mesh.visible)continue
      for(const attr of [mesh.instanceMatrix,mesh.instanceColor,mesh.userData.repelAttr]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0,mesh.count*attr.itemSize)
        attr.needsUpdate=true
      }
    }
  }
}
