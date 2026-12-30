// One continuous quad cage from the sleeve to all five tips. In hand space
// +X runs from index to little finger, +Y points distally, +Z into the palm.
import * as T from 'three'
import {V,mesh,PI,sin,cos,mix,smooth} from './sculpt.js'

const mean=points=>points.reduce((a,p)=>a.add(p),V()).divideScalar(points.length)

// Catmull-Clark on a closed cage. Sharing the web edges before subdivision
// gives a single smooth normal field, even inside the thumb-index saddle.
function subdivide(points,faces){
  const n=points.length,edges=new Map(),out=[]
  const result=points.map(()=>V()),degree=new Uint8Array(n)
  for(const face of faces){
    const center=mean(face.map(i=>points[i]))
    const f=result.push(center)-1
    const border=face.map((a,k)=>{
      const b=face[(k+1)%face.length],key=Math.min(a,b)*n+Math.max(a,b)
      let e=edges.get(key)
      if(e===undefined){
        e=result.push(points[a].clone().add(points[b]))-1
        edges.set(key,e)
      }
      result[e].add(center)
      // Each oriented half-edge contributes F + 2R to the vertex stencil.
      result[a].add(center).add(points[a]).add(points[b])
      degree[a]++
      return e
    })
    face.forEach((a,k)=>out.push([a,border[k],f,border.at(k-1)]))
  }
  for(const e of edges.values())result[e].multiplyScalar(.25)
  points.forEach((p,i)=>{
    const d=degree[i]
    result[i].multiplyScalar(1/(d*d)).addScaledVector(p,1-3/d)
  })
  return [result,out]
}

class Skin {
  points=[]
  faces=[]
  ring(coords){return coords.map(p=>this.points.push(p)-1)}
  join(a,b,thumbOpening=false){
    for(let i=0;i<a.length;i++){
      if(thumbOpening&&i>=18)continue
      const j=(i+1)%a.length
      this.faces.push([a[i],b[i],b[j],a[j]])
    }
  }
  surface(frame,side,wood){
    let p=this.points,f=this.faces
    for(let i=0;i<3;i++)[p,f]=subdivide(p,f)
    const xyz=new Float32Array(p.length*3),indices=[]
    p.forEach(v=>{
      v.applyMatrix4(frame)
      v.x*=side
    })
    for(const [a,b,c,d] of f){
      if(side===1)indices.push(a,b,c,a,c,d)
      else indices.push(a,d,c,a,c,b)
    }
    if(wood)fitGrip(p,indices,wood)
    p.forEach((v,i)=>v.toArray(xyz,3*i))
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.BufferAttribute(xyz,3))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    return geo
  }
}

export const gripHeight=742

// Read the actual lathe rings around the handle. The shaft is a faceted
// taper: using the nominal radius alone leaves slivers of light at the pads.
function fitGrip(points,triangles,wood){
  const pos=wood.geometry.attributes.position
  let stride=1
  while(pos.getY(stride)===pos.getY(0))stride++
  const step=2*PI/(stride-1),apothem=cos(step/2)
  const rings=[]
  for(let i=0;i<pos.count;i+=stride){
    const y=pos.getY(i)-gripHeight
    const r=Math.hypot(pos.getX(i),pos.getZ(i))
    rings.push([y,r*apothem])
  }
  const facets=rings.slice(1).map(([y,r],j)=>{
    const [prevY,prevR]=rings[j]
    return {y,at:h=>mix(prevR,r,(h-prevY)/(y-prevY))}
  })
  const support=y=>facets.find(f=>f.y>y).at
  // Ease into contact on the soft side of the pads, retaining the full
  // knuckle silhouette. A small positive slope keeps the tip folds distinct.
  for(const p of points){
    const r=Math.hypot(p.x,p.z)
    if(r>20)continue
    const a=Math.atan2(p.x,p.z)/step
    const surface=support(p.y)(p.y)/cos((a-Math.floor(a)-.5)*step)
    const gap=r-surface
    const k=(surface+gap*mix(.002,1,smooth((gap-1.82)/4.2)))/r
    p.x*=k;p.z*=k
  }
  // A chord between two seated vertices can still cut a corner of the
  // shaft. Put each triangle outside its nearest supporting facet plane.
  for(let i=0;i<triangles.length;i+=3){
    const a=points[triangles[i]],b=points[triangles[i+1]],c=points[triangles[i+2]]
    if(Math.min(a.x*a.x+a.z*a.z,b.x*b.x+b.z*b.z,c.x*c.x+c.z*c.z)>16*16)continue
    const angle=Math.atan2(a.x+b.x+c.x,a.z+b.z+c.z)
    const phi=step*(Math.floor(angle/step)+.5),x=sin(phi),z=cos(phi)
    const plane=support((a.y+b.y+c.y)/3)
    for(const p of [a,b,c]){
      const k=plane(p.y)/(p.x*x+p.z*z)
      if(k>1){p.x*=k;p.z*=k}
    }
  }
}

const bones=[
  // Joint stations, half-width and depth relative to the proximal phalanx.
  [0,1.04,1.08],[.18,.975,1.01],[.345,.93,.908],[.445,1.046,1.066],[.514,.954,.92],
  [.62,.887,.91],[.682,.844,.84],[.745,.95,.97],[.805,.89,.862],[.89,.818,.86],
  [.945,.716,.735],[.978,.545,.58],[1,.27,.285]
]
// MCP, PIP, DIP and tip (CMC, MCP, IP and tip for the thumb).
function digit(skin,root,landmarks,r,widthAxis,thumb=false){
  const line=new T.CatmullRomCurve3(landmarks,false,'catmullrom',.42)
  const stations=[0,.445,.745,1]
  let prev=root,lastTangent
  for(const [t,w,d] of bones){
    const j=t<stations[1]?0:t<stations[2]?1:2
    const u=(j+(t-stations[j])/(stations[j+1]-stations[j]))/3
    const center=line.getPoint(u),tangent=line.getTangent(u)
    if(thumb&&lastTangent)widthAxis.applyQuaternion(new T.Quaternion().setFromUnitVectors(lastTangent,tangent))
    lastTangent=tangent
    if(thumb&&t<.34)continue
    const pad=widthAxis.clone().cross(tangent).normalize()
    const wide=tangent.clone().cross(pad).normalize()
    const radius=r*(thumb?1+.25*(1-smooth(t/.72)):1)
    const ring=skin.ring(Array.from({length:8},(_,k)=>{
      const a=(k-1)*PI/4,x=sin(a),z=-cos(a)
      const dorsal=z<0?1+.135*x*x:1
      return center.clone().addScaledVector(wide,x*w*radius*1.11)
        .addScaledVector(pad,z*d*radius*dorsal*1.055)
    }))
    skin.join(prev,ring);prev=ring
  }
  skin.faces.push(prev.slice().reverse())
}

// Twenty vertices per section. Dorsal and palmar rails share side ridges.
// The wrist section is part of the forearm spline, never an overlapping cuff.
function arm(skin,rows){
  let prev
  rows.forEach(([x,y,z,w,d=w],i)=>{
    const center=V(x,y,z)
    const tangent=V(...rows[Math.min(i+1,rows.length-1)]).sub(V(...rows[Math.max(0,i-1)])).normalize()
    const wide=tangent.clone().cross(V(0,0,1)).normalize(),pad=wide.clone().cross(tangent)
    const loop=skin.ring(Array.from({length:20},(_,k)=>{
      const a=(k-4)*PI/10,X=sin(a),Z=-cos(a)
      const ulna=i===rows.length-2?1.25*Math.max(0,X)**6:0
      const radius=i===rows.length-1?-.9*Math.max(0,-X)**6:0
      return center.clone().addScaledVector(wide,X*w*1.017+ulna+radius)
        .addScaledVector(pad,Z*d*1.017)
    }))
    if(prev)skin.join(prev,loop)
    else skin.faces.push(loop)
    prev=loop
  })
  return prev
}

function palm(skin,wrist,rows){
  let prev=wrist
  const rings=rows.map(([y,w,z,d,bend,arch,fullness,offset=0],j)=>{
    const loop=skin.ring(Array.from({length:j===1?19:20},(_,k)=>{
      const a=(k-4)*PI/10,side=k===9||k===19
      const u=side?Math.sign(sin(a)):((k<9?k:18-k)-4)/4
      const x=mix(sin(a),u*.935,Math.min(.99,(j+1)/3))
      const s=k<9?-1:k===9||k===19?0:1
      const thenar=Math.exp(-(((x+.59)/.43)**2)),heel=Math.exp(-(((x-.63)/.37)**2))
      const hollow=Math.exp(-(((x-.08)/.39)**2))
      const relief=s>0?fullness*(3.6*thenar+2.1*heel-1.65*hollow):0
      const depth=side?0:d*(1-.33*x*x-.14*x**6)
      // Leave low, tapering ridges over the four extensor tendons.
      const ridge=s<0&&k%2?fullness*[.75,1,.84,.58][(k-1)/2]:0
      const p=V(offset+w*x,y+bend*x-arch*x*x,z+s*depth+relief-ridge+fullness*1.6*x*x)
      if(s>0){
        const root=Math.max(0,-x)**1.85
        p.x+=root*(offset?[6,12,14,6]:[4,7,6,1])[j]
        p.z+=root*(offset?[6,12,12,4]:[2,5,4,2])[j]
      }
      return p
    }))
    skin.join(prev,loop,j===1||j===2);prev=loop
    return loop
  })
  const [a,b,c]=rings
  const thumb=[a[0],b[0],c[0],c[19],c[18],b[18],a[18],a[19]]
  return {thumb,edge:prev}
}

// Share the MCP bridge and the web between adjacent roots. The palm folds
// into the four shallow arches of the dorsal knuckles and volar pads.
function knuckles(skin,edge,landmarks,radii,grip){
  const roots=landmarks.map(([p])=>p)
  const back=[],front=[],web=[]
  const vertex=p=>skin.points.push(p)-1
  for(let i=0;i<=8;i++){
    const j=Math.floor(i/2),m=j===4?3:j
    const r=radii[m],seam=i%2===0
    const p=roots[m].clone()
    if(seam){
      if(j===0||j===4)p.x+=r*(j===0?-.94:.94)
      else p.lerp(roots[j-1],.5)
    }
    p.y-=seam?4.2:5.3
    const depth=r*(seam?.92:1.39)
    back.push(vertex(p.clone().add(V(0,0,-depth))))
    front.push(vertex(p.clone().add(V(0,0,depth))))
    if(seam){
      if(j===0||j===4)p.x+=j===0?-.95:.95
      p.y+=j&&j<4?(grip?4.5:6):.6
      web.push(vertex(p))
    }
  }
  skin.join(edge,[...back,web[4],...front.slice().reverse(),web[0]])
  landmarks.forEach((points,j)=>{
    const k=j*2
    const root=[back[k],back[k+1],back[k+2],web[j+1],front[k+2],front[k+1],front[k],web[j]]
    digit(skin,root,points,radii[j],V(1,0,0))
  })
}

const radii=[5.68,5.93,5.42,4.63]
const relaxed=[
  [[-17,48,1],[-19,68,4.9],[-19.2,80.7,11],[-18.4,89.6,19.6]],
  [[-5,50,-1],[-5.4,72,2.4],[-5.3,86,10.8],[-5.2,95.8,21.7]],
  [[6.7,48,0],[7.1,68.7,5.3],[7,80.8,14.8],[6.6,88.4,25.6]],
  [[17.4,43,2.1],[19,60,9.1],[18.7,69.5,19.3],[17.7,75,29.2]]
]
const floating=[
  [[-17,48,2],[-20.8,67.8,2.9],[-24.6,80.8,5.6],[-26.2,90,14.2]],
  [[-5,50,-1],[-7.2,72.7,-2.7],[-8.9,88.7,-.1],[-10.8,100.5,7.8]],
  [[6.7,48,-.2],[8.7,69,2.1],[9.7,82,7.4],[7.8,91,16.9]],
  [[17.4,43,1.4],[21.8,59.3,5.6],[23.6,69.2,11.3],[22,77.2,19.4]]
]

function openHand(skin,trailing){
  const origin=trailing?V(322,570,-139):V(172,500,44)
  const distal=(trailing?V(.8,-.342,-.54):V(.30,-.94,.16)).normalize()
  const across=trailing?V(-.17,.77,-.63):V(.63,0,-.79)
  const normal=across.clone().cross(distal).normalize()
  const frame=new T.Matrix4().makeBasis(distal.clone().cross(normal),distal,normal).setPosition(origin)
  const inv=frame.clone().invert()
  const path=trailing?[[173,674,-35,21],[222,625,-67,20],[268,594,-98,17.8],[300,577,-122,15.3]]:
    [[126,651,22,22],[136,602,26,21],[152,558,33,18],[165,522,40,15.3]]
  const rows=path.map(([x,y,z,r])=>[...V(x,y,z).applyMatrix4(inv).toArray(),r])
  const wrist=arm(skin,[...rows,[0,-8,0,14,12.3],[0,0,0,13.9,11.7]])
  const {thumb,edge}=palm(skin,wrist,[
    [7,15.2,0,11.6,-.5,.5,.37],[18,19.6,-.6,11,-1,.8,.9],
    [29,22,-1.2,10.1,-1,1.1,1],[37,23,-1,9.4,-1.4,2.1,.6]
  ])
  knuckles(skin,edge,(trailing?floating:relaxed).map(row=>row.map(p=>V(...p))),radii,false)
  const opposition=trailing?[[-20,21,6],[-28,31,13],[-33,43,18],[-31.5,56,19]]:
    [[-19,21,7],[-26.5,33,16],[-28,46,21],[-24.5,57,23]]
  digit(skin,thumb,opposition.map(p=>V(...p)),6.65,V(0,1,0),true)
  return frame
}

function closedHand(skin,handle){
  // Keep the socket in the same frame as the shaft. Transform only the
  // proximal landmarks from character space, then loft right through the wrist.
  handle.updateMatrix()
  const frame=new T.Matrix4().makeBasis(V(0,-1,0),V(1,0,0),V(0,0,1))
  const inverse=handle.matrix.clone().multiply(frame).invert()
  const path=[[121,753,81,21],[144,765,124,21],[177,797,173,18.5],[206,822,212,16.3]]
  const rows=path.map(([x,y,z,r])=>[...V(x,y,z).applyMatrix4(inverse).toArray(),r])
  const wrist=arm(skin,[...rows,[32,-50,-6,15.3,13.1],[23,-42,-8,14.9,12.6]])
  const {thumb,edge}=palm(skin,wrist,[
    [-35,17.3,-10,12.4,8.3,.4,.27,15.7],[-25,21.1,-14,12.1,7.2,.9,.75,7.8],
    [-15,25.4,-17,10.5,4.5,1.4,1,1.8],[-9,26.4,-18.4,9.2,1.4,2.1,.6,-.7]
  ])
  // Each phalanx has an independent bearing, elevation and distance from
  // the axis. Finger pads follow the wood while the joints stand proud.
  const grip=[
    [[4,20.3,19.6],[68,22.5,20.3],[132,22.1,19.6],[199,17.8,17.25]],
    [[11,7.05,20.5],[81,8.7,20.7],[145,9.5,19.8],[218,6.5,17.6]],
    [[6,-6.35,20],[72,-3.8,20.2],[134,-1.65,19.45],[205,-3.9,17.42]],
    [[-7,-17.85,19.1],[55,-15.55,19.3],[110,-12.55,18.6],[180,-12.25,17.4]]
  ]
  knuckles(skin,edge,grip.map(row=>row.map(([a,y,r])=>V(-y,r*sin(a*PI/180),-r*cos(a*PI/180)))),[6.02,6.18,5.65,4.98],true)
  digit(skin,thumb,[V(-11,-28,-1),V(-22.3,-20,5.1),V(-28.1,-12,14.35),V(-29.1,1.6,17.65)],6.85,V(-.36,1,-.35),true)
  return frame
}

export function hand(parent,m,pose,side=1){
  const skin=new Skin(),grip=pose==='grip'
  const frame=grip?closedHand(skin,parent):openHand(skin,pose==='trailing')
  const wood=grip?parent.getObjectByProperty('material',m.wood):null
  const obj=mesh(parent,skin.surface(frame,side,wood),m.hand)
  obj.name=pose+' hand'
  return obj
}
