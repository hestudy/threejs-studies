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
    // Preserve a positive clearance even deep in the compression zone.
    const clearance=Math.max(.001,.019+.005*gap)
    const k=(surface+mix(clearance,gap,smooth((gap-1.67)/3.85)))/r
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
      const k=(plane(p.y)+.001)/(p.x*x+p.z*z)
      if(k>1){p.x*=k;p.z*=k}
    }
  }
}

// Station (0 MCP, 1 PIP, 2 DIP, 3 tip), half breadth, dorsal height,
// volar depth. Keep the pulps between the hinges and let the flat of the
// nail run past the apex of the terminal pad.
const phalanges=[
  [.325,.942,.995,1.08],[.52,.95,.92,1.03],[.76,.92,.88,.9],
  [1,1.06,1.13,.99],[1.2,.95,.91,.87],[1.48,.87,.83,.99],
  [1.77,.835,.81,.85],[2,.945,.998,.865],[2.22,.84,.822,.84],
  [2.49,.81,.75,.995],[2.72,.747,.69,.908],[2.9,.54,.52,.64],[3,.26,.25,.29]
]
// The thumb's first span lies in the palm. Transport its frame through
// the saddle, then roll the pulp towards the fingers (or onto the shaft).
function digit(skin,root,landmarks,r,opposition=null){
  const line=new T.CatmullRomCurve3(landmarks,false,'catmullrom',.42)
  let prev=root,last=line.getTangent(0)
  const axis=opposition?skin.points[root[3]].clone().lerp(skin.points[root[2]],.5)
    .sub(skin.points[root[7]]).normalize():V(1,0,0)
  for(const [t,w,back,front] of phalanges){
    const center=line.getPoint(t/3),tangent=line.getTangent(t/3)
    if(opposition){
      axis.applyQuaternion(new T.Quaternion().setFromUnitVectors(last,tangent))
      last=tangent
      if(t<.7)continue
    }
    const pad=axis.clone().cross(tangent).normalize()
    if(opposition){
      const target=opposition.clone().projectOnPlane(tangent).normalize()
      const twist=Math.atan2(tangent.dot(pad.clone().cross(target)),pad.dot(target))
      pad.applyAxisAngle(tangent,twist*smooth((t-.65)/1.87))
    }
    const wide=tangent.clone().cross(pad)
    const radius=r*(opposition?1+.34*(1-smooth(t/1.52)):1)
    const ring=skin.ring(Array.from({length:8},(_,k)=>{
      const a=(k-1)*PI/4,x=sin(a),z=-cos(a)
      const plate=smooth((t-2)/.56)
      const h=z<0?back*(1+(.24+.34*plate)*x*x):front
      const breadth=w*(1+.08*Math.max(0,-z))
      const bevel=t<.5?z*2.15-.85*x:0
      return center.clone().addScaledVector(wide,x*breadth*radius*1.085)
        .addScaledVector(pad,z*h*radius*1.06).addScaledVector(tangent,bevel)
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
      const ulna=i===rows.length-2?1.55*Math.max(0,X)**6:0
      const radius=i===rows.length-1?-1.12*Math.max(0,-X)**6:0
      return center.clone().addScaledVector(wide,X*w*1.017+ulna+radius)
        .addScaledVector(pad,Z*d*1.017*(1+(i>=rows.length-2?.16:0)*X*X))
    }))
    if(prev)skin.join(prev,loop)
    else skin.faces.push(loop)
    prev=loop
  })
  return prev
}

function palm(skin,wrist,rows,grip=false){
  let prev=wrist
  const rings=rows.map(([y,w,z,d,bend,arch,fullness,offset=0],j)=>{
    const loop=skin.ring(Array.from({length:j===1?19:20},(_,k)=>{
      const a=(k-4)*PI/10,side=k===9||k===19
      const u=side?Math.sign(sin(a)):((k<9?k:18-k)-4)/4
      const x=mix(sin(a),u*.935,Math.min(.99,(j+1)/3))
      const s=k<9?-1:k===9||k===19?0:1
      // A broad carpal arch narrows into the hollow. The thenar mass
      // runs diagonally out to the thumb, the ulnar heel follows digit V.
      const thenar=Math.exp(-(((x+.4+.105*j)/.405)**2))
      const heel=Math.exp(-(((x-.69)/.33)**2)),hollow=Math.exp(-(((x-.08)/.34)**2))
      const relief=s>0?[3.2,6.8,5.8,1.45][j]*thenar+
        [1.7,3.7,4.3,1.9][j]*heel-fullness*2.55*hollow:0
      const depth=side?0:d*(1-.24*x*x-.19*x**6)
      const ridge=s<0&&k%2?fullness*[1.33,1.78,1.54,.93][(k-1)/2]:0
      const cup=(1.6+1.95*fullness)*(x+.12)**2
      const p=V(offset+w*x,y+bend*x-arch*x*x,z+s*depth+relief-ridge+cup)
      if(s>0){
        const root=Math.max(0,-x)**1.85
        p.x+=root*(grip?[6,12,11,6]:[4,7,6,1])[j]
        p.z+=root*(grip?[5,10,10,4]:[1,3,3,1])[j]
      }
      // Draw the first web out into a curved saddle. Its crown sits
      // distally and palmward of the opening in the dorsal rails.
      if(j===2&&k===19)p.add(grip?V(-.6,1.6,3.2):V(-1,4,3.5))
      if(j===2&&k===18)p.y+=1.1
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
    const j=Math.floor(i/2),m=Math.min(j,3)
    const seam=i%2===0,inner=seam&&j>0&&j<4
    const r=inner?(radii[m]+radii[m-1])*.5:radii[m]
    const p=roots[m].clone()
    if(inner)p.lerp(roots[j-1],.43)
    else if(seam)p.x+=r*(j===0?-.94:.94)
    // The dorsal notch starts near the head. The volar commissure
    // continues distally with a soft bevel on the first phalanx.
    const h=inner?.795:seam?.97:grip?1.78:1.535
    back.push(vertex(p.clone().add(V(0,inner?-3.8:-2.15,-h*r))))
    front.push(vertex(p.clone().add(V(0,inner?(grip?2.5:3.95):.4,(seam?.85:1.38)*r))))
    if(seam){
      if(!inner)p.x+=j===0?-.95:.95
      p.y+=inner?(grip?-.5:.58):-1
      web.push(vertex(p))
    }
  }
  skin.join(edge,[...back,web[4],...front.slice().reverse(),web[0]])
  landmarks.forEach((points,j)=>{
    const k=j*2
    const root=[back[k],back[k+1],back[k+2],web[j+1],front[k+2],front[k+1],front[k],web[j]]
    digit(skin,root,points,radii[j])
  })
}

// Each finger has its own ray. The proximal span is about half the
// MCP-to-tip length, and the last two spans approach parity on digit V.
const radii=[5.49,5.79,5.29,4.43]
const relaxed=[
  [[-17,48,1],[-19.5,71,4.1],[-20,83.3,9.2],[-19,91.2,15.9]],
  [[-5,50,-1.8],[-5.9,75.4,3.5],[-6,87.6,12.2],[-6.5,94.6,21.5]],
  [[6.7,47.4,-.45],[7.6,70.2,7.3],[7.1,79.8,17.3],[5.7,84.6,27.3]],
  [[17,41.6,3.2],[19.1,58.6,11.7],[18.2,64.5,19.8],[16.3,67.1,28.6]]
]
const floating=[
  [[-17,48,1],[-22.2,70.5,-1.5],[-25.5,83.4,.6],[-26.7,92.8,5.5]],
  [[-5,50,-1.8],[-7,76,-3.2],[-8.1,90.7,1.3],[-9.2,100.2,8.1]],
  [[6.7,47.4,-.45],[9.6,71,3.9],[10.5,83,11],[9.6,90.2,19.6]],
  [[17,41.6,3.2],[23.1,58.9,8.9],[25.3,66.8,14.7],[25,72.1,22.6]]
]

export function openHandFrame(trailing=false){
  const origin=trailing?V(322,570,-139):V(172,500,44)
  const distal=(trailing?V(.8,-.342,-.54):V(.30,-.94,.16)).normalize()
  const across=trailing?V(-.17,.77,-.63):V(.63,0,-.79)
  const normal=across.clone().cross(distal).normalize()
  return new T.Matrix4().makeBasis(distal.clone().cross(normal),distal,normal).setPosition(origin)
}

function openHand(skin,trailing){
  const frame=openHandFrame(trailing),inv=frame.clone().invert()
  const path=trailing?[[173,674,-35,21],[222,625,-67,20],[268,594,-98,17.8],[300,577,-122,15.3]]:
    [[126,651,22,22],[136,602,26,21],[152,558,33,18],[165,522,40,15.3]]
  const rows=path.map(([x,y,z,r])=>[...V(x,y,z).applyMatrix4(inv).toArray(),r])
  const wrist=arm(skin,[...rows,[0,-8,0,14.4,12.1],[0,0,0,14.2,10.9]])
  const {thumb,edge}=palm(skin,wrist,[
    [7,15.75,-.45,10.4,-.5,.5,.39],[18,19.9,-1.35,9.65,-1,.8,.9],
    [29,22.3,-1.9,9,-1,1.3,1],[36,23,-1.95,8.65,-1.9,2.35,.84]
  ])
  knuckles(skin,edge,(trailing?floating:relaxed).map(row=>row.map(p=>V(...p))),radii,false)
  const opposition=trailing?[[-12,12,5],[-28,29,12],[-34.8,42,16.9],[-33.4,54.6,18.6]]:
    [[-12,12,5],[-26.5,30,14],[-29.2,43.8,19.8],[-25.6,55.9,22.3]]
  digit(skin,thumb,opposition.map(p=>V(...p)),6.48,V(1,0,-.45))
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
    [-35,17.3,-10,11.9,8.3,.4,.27,15.7],[-25,21.1,-14,11.2,7.2,.9,.75,7.8],
    [-15,25.4,-17.8,9.7,4.5,1.4,1,1.8],[-8,25.4,-19.5,9.3,1.4,2.1,.82,-.7]
  ],true)
  // Each phalanx has an independent bearing, elevation and distance from
  // the axis. Finger pads follow the wood while the joints stand proud.
  const grip=[
    [[11,19.75,19.95],[86,20.83,20.4],[142,20.2,19.4],[188,17.2,17.5]],
    [[17,6.85,21.25],[98,8.24,20.85],[158,8.55,19.6],[207,6,17.4]],
    [[8,-5.4,20.2],[86,-3.69,20.22],[142,-2.92,19.4],[191,-4.37,17.45]],
    [[-1,-16.85,18.95],[67,-14.5,19.15],[119,-13.05,18.45],[163,-13.45,16.99]]
  ]
  knuckles(skin,edge,grip.map(row=>row.map(([a,y,r])=>V(-y,r*sin(a*PI/180),-r*cos(a*PI/180)))),[5.95,6.11,5.54,4.75],true)
  digit(skin,thumb,[V(-5,-31,-4),V(-21.7,-20.4,6.5),V(-26.6,-10.2,15.45),V(-26.36,2.64,17.65)],6.82,V(.25,0,-1))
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
