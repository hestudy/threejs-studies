import * as T from 'three'

const {sin, cos, PI, max, min} = Math
const V = (x,y,z) => new T.Vector3(x,y,z)
const up = V(0,1,0)
const radial = a => V(cos(a),0,sin(a))
const clamp = n => min(1,max(0,n))

// A curled, five-lobed leaf, shared by the canopy fringe, litter and the
// wind simulation. The centerline rises out of the two folded halves.
export function mapleLeaf() {
  const p=[]
  const outline=[[0,-.085],[.063,-.087],[.041,-.035],[.108,-.02],[.079,.001],
    [.09,.034],[.036,.022],[.041,.075],[.019,.068],[0,.129]]
  for(const side of [-1,1]) {
    const points=outline.map(([x,z])=>[x*side,.19*x+.7*z*z,z])
    for(let i=1;i<points.length;i++) {
      const [a,b]=side<0?[i-1,i]:[i,i-1]
      p.push(0,.024,-.013,...points[a],...points[b])
    }
  }
  p.push(-.005,.005,-.077,.004,.005,-.077,.008,-.005,-.14)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.computeVertexNormals()
  return g
}

// The mask contains four different branching sprays. R = value, G = warmth,
// B = midrib / sun flecks. All paint, including the silhouettes, is generated here.
function leafAtlas(random) {
  const canvas = document.createElement('canvas')
  const size = 512
  canvas.width = canvas.height = size * 2
  const ctx = canvas.getContext('2d')
  const tint = (value, warmth, light=0) =>
    `rgb(${value|0},${warmth|0},${light|0})`
  function line(x,y,u,v,w,col) {
    ctx.strokeStyle = col
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.lineTo(u,v)
    ctx.stroke()
  }
  function leaf(x,y,angle,len,width,maple) {
    // Fit the outer leaves inside their tile so tips never end at a square cut.
    const reach=Math.min(244-Math.abs(x),y+500,-y)
    const shrink=Math.min(1,Math.max(.42,reach/len))
    len*=shrink
    width*=shrink
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(angle)
    ctx.scale(len,width)
    const value = random(128,237), warm = random(51,217)
    // A slightly asymmetric fold along the main vein.
    for (const side of [-1,1]) {
      ctx.beginPath()
      ctx.moveTo(0,0)
      if (maple) {
        ctx.lineTo(.13,.26*side)
        ctx.lineTo(.07,.58*side)
        ctx.lineTo(.38,.33*side)
        ctx.lineTo(.49,.92*side)
        ctx.lineTo(.57,.28*side)
        ctx.lineTo(.79,.53*side)
        ctx.lineTo(.71,.18*side)
        ctx.lineTo(1,0)
      } else {
        ctx.bezierCurveTo(.18,side*.95,.55,side*1.22,1,0)
      }
      ctx.lineTo(.46,-side*.045)
      ctx.fillStyle = tint(value+side*13,warm+side*14)
      ctx.fill()
    }
    line(.025,0,.88,0,.026,tint(value+16,warm+23,95))
    ctx.restore()
  }
  for (let tile=0; tile<4; tile++) {
    ctx.save()
    ctx.translate((tile%2+.5)*size, (1+Math.floor(tile/2))*size)
    ctx.scale(size/512,size/512)
    ctx.beginPath()
    ctx.rect(-248,-504,496,501)
    ctx.clip()
    const pine = tile===3
    const tip = random(-21,21)
    const wood = tint(54,80)
    line(0,0,tip,-414,pine?10:5,wood)
    for (let k=0;k<(pine?14:8);k++) {
      const side = k%2===0 ? 1 : -1
      const t = k/(pine?14:8)
      const x=tip*t*.86, y=-43-340*t
      const u=side*random(141,191)*(1-.67*t*t)
      const v=-random(53,111)
      line(x,y,x+u,y+v,pine?5:3,wood)
      const count=pine?15:5
      for(let i=0;i<count;i++) {
        const f=(i+1)/count
        const angle=Math.atan2(v,u)+(i%2?1:-1)*random(.32,1.02)
        leaf(x+u*f,y+v*f,angle,pine?random(42,85):random(69,107),
          pine?random(6,13):random(28,50),tile<2)
      }
    }
    for(let i=0;i<8;i++) {
      const t=i/8
      leaf(tip*t,-100-301*t,-PI/2+random(-.43,.43),random(70,106),
        pine?11:42,tile<2)
    }
    ctx.restore()
  }
  const texture = new T.CanvasTexture(canvas)
  texture.premultiplyAlpha = true
  texture.anisotropy = 4
  return texture
}

// Long brush strokes follow the rings of the trunk and its forks.
// The separate deterministic sequence leaves crown placement untouched.
function barkGrain() {
  const canvas=document.createElement('canvas')
  canvas.width=384
  canvas.height=768
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#e2d7cd'
  ctx.fillRect(0,0,384,768)
  for(let i=1;i<=176;i++) {
    const x=i*137%384, y=i*241%768, length=34+i*83%177
    const w=1+i*17%7, lean=sin(i*5.16)*9
    ctx.fillStyle=i%4===0?'#fffbf5':'rgba(74,53,52,.31)'
    ctx.beginPath()
    ctx.moveTo(x,y-length*.5)
    ctx.lineTo(x+lean,y-.15*length)
    ctx.lineTo(x+lean*.6+w,y+.11*length)
    ctx.lineTo(x,y+.5*length)
    ctx.lineTo(x+lean*.47-w,y)
    ctx.closePath()
    ctx.fill()
  }
  const texture=new T.CanvasTexture(canvas)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  return texture
}

function batch(scene, material, flexing=false) {
  const p=[], n=[], c=[], uv=[], sway=[], idx=[]
  function vertex(point, normal, color, u=0, v=0, flex=0) {
    p.push(point.x,point.y,point.z)
    n.push(normal.x,normal.y,normal.z)
    c.push(color.r,color.g,color.b)
    if(material.map)uv.push(u,v)
    if(flexing)sway.push(flex)
  }
  function tri(a,b,d) { idx.push(a,b,d) }
  function quad(a,b,d,e) { idx.push(a,b,d,b,e,d) }
  function finish() {
    const g = new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(p,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(n,3))
    g.setAttribute('color',new T.Float32BufferAttribute(c,3))
    if(material.map)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    if(flexing)g.setAttribute('aSway',new T.Float32BufferAttribute(sway,1))
    g.setIndex(idx)
    const mesh = new T.Mesh(g,material)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
  }
  return {vertex,tri,quad,finish, count:()=>p.length/3}
}

export function plantTrees({scene,bark,foliage,trees,pines,h,applyOcclusion}) {
  let seed = 17371
  function random(a,b) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return a+(b-a)*seed/4294967296
  }
  const fringeMat=foliage.clone()
  fringeMat.onBeforeCompile=foliage.onBeforeCompile
  fringeMat.customProgramCacheKey=foliage.customProgramCacheKey
  const fringe=batch(scene,fringeMat,true)
  const blade=mapleLeaf().attributes.position
  foliage.map=leafAtlas(random)
  foliage.alphaTest=.29
  foliage.alphaToCoverage=true
  const barkMat=bark.clone()
  barkMat.map=barkGrain()
  if(applyOcclusion){
    applyOcclusion(foliage,'foliage')
    applyOcclusion(fringeMat,'fringe')
    applyOcclusion(barkMat,'bark')
  }
  const wood=batch(scene,barkMat)
  let leaves=batch(scene,foliage,true)

  // Continuous polygon rings along a tapering, bent limb. Bark stripes
  // continue through the bends instead of restarting on each segment.
  function limb(points,radii,sides=5) {
    const first = wood.count()
    const main=points.length>=5
    if(main) {
      const expanded=[]
      for(let i=1;i<radii.length;i++)expanded.push(radii[i-1],(radii[i-1]+radii[i])*.5)
      radii=[...expanded,radii.at(-1)]
      points=new T.CatmullRomCurve3(points).getPoints(radii.length-1)
    }
    const tangent = points.at(-1).clone().sub(points[0]).normalize()
    const across = V().crossVectors(tangent,Math.abs(tangent.y)>.85?V(1,0,0):up).normalize()
    const other = V().crossVectors(tangent,across)
    let firstFacet,firstBulge
    for (let j=0; j<=sides; j++) {
      const edge=j%sides
      const a=2*PI*edge/sides
      const d=across.clone().multiplyScalar(cos(a)).addScaledVector(other,sin(a))
      const facet=j===sides ? firstFacet : new T.Color(0x885638).multiplyScalar(random(.55,1.24))
      const bulge=j===sides ? firstBulge : random(.87,1.15)
      if(j===0) { firstFacet=facet; firstBulge=bulge }
      for (let i=0; i<points.length; i++) {
        const k=first+j*points.length+i, next=k+points.length
        const point=points[i].clone().addScaledVector(d,radii[i]*bulge*(1+.05*sin(edge*37+i*.81)))
        const tone=facet.clone().multiplyScalar(i===0 ? .74 : .98+.12*sin(i+edge))
        wood.vertex(point,d,tone,j/sides,i/(points.length-1))
        if(i&&j<sides) wood.quad(k-1,next-1,k,next)
      }
    }
  }

  // Each twig carries a curved, rolled fan. A shared crown normal keeps
  // neighboring sprays softly lit while the tips bend away independently.
  function spray(root,dir,width,roll,center,color,tile,fringed=false) {
    const first=leaves.count(), pine=tile===3
    const right=V().crossVectors(dir,up).normalize().applyAxisAngle(dir.clone().normalize(),roll)
    const length=dir.length()
    const steps=pine?1:2
    const mirror=random(0,1)<.5
    const amp=random(.67,1.12)*(pine ? .57 : 1)
    for(let j=0;j<=2;j++) {
      const t=j/2
      for(let i=0;i<=steps;i++) {
        const u=i/steps-.5
        const point=root.clone().addScaledVector(dir,t).addScaledVector(right,width*u)
        point.y+=length*(t*(1-t)*.59-u*u*.38)
        const normal=point.clone().sub(center)
        normal.y=normal.y*.86+.65
        normal.addScaledVector(right,u*.28).normalize()
        const tone=color.clone().multiplyScalar(.77+t*.29)
        leaves.vertex(point,normal,tone,((tile%2)+.5+(mirror?-u:u)*.99)*.5,
          (1-Math.floor(tile/2)+.003+t*.994)*.5,amp*(.14+.86*t))
        const k=first+j*(steps+1)+i
        if(i&&j) leaves.quad(k-steps-2,k-steps-1,k-1,k)
      }
    }
    // Actual folded leaves on the tips of low, exposed branches. Match
    // the parent fan's local bend at the attachment point.
    if(fringed) {
      const joint=root.clone().addScaledVector(dir,.80)
      joint.y+=length*.059
      const localUp=V().crossVectors(right,dir).normalize()
      for(const turn of [-.88,.24,1.12]) {
        const axis=dir.clone().normalize().applyAxisAngle(localUp,turn)
        axis.addScaledVector(up,-.46).normalize()
        const across=V().crossVectors(axis,localUp).normalize()
        const normal=joint.clone().sub(center).addScaledVector(up,.63).normalize()
        const first=fringe.count()
        for(let i=0;i<blade.count;i++) {
          const x=blade.getX(i), t=(blade.getZ(i)+.14)*length
          const point=joint.clone().addScaledVector(axis,t)
            .addScaledVector(across,x*length).addScaledVector(localUp,blade.getY(i))
          const tint=color.clone().multiplyScalar(1.18+t*1.29+x*1.5)
          fringe.vertex(point,normal,tint,0,0,amp*(.828+t*.87))
          if(i%3===2) fringe.tri(first+i-2,first+i-1,first+i)
        }
      }
    }
  }

  for(const [x,z,s,palette] of trees) {
    const base=V(x,h(x,z),z)
    const points=[base.clone().addScaledVector(up,-.24)]
    const phase=random(0,2*PI)
    for(const y of [.38,1.52,2.34,3.28,4.28,5.08]) {
      points.push(base.clone().addScaledVector(up,y*s)
        .addScaledVector(radial(phase+y*.73),s*(.04+.064*y)))
    }
    limb(points,[.43,.305,.258,.209,.146,.091,.032].map(v=>v*s),9)
    for(let i=0;i<5;i++) {
      const end=base.clone().addScaledVector(radial(phase+i*1.257),random(.57,.89)*s)
      end.y=h(end.x,end.z)-.12
      limb([points[1],end],[.19*s,.05*s])
    }
    const colors=palette.map(c=>new T.Color(c))
    const golden=palette[0]===0xdb7412
    for(let i=0;i<13;i++) {
      const a=phase+2.4*i+random(-.24,.24)
      const radialDir=radial(a), side=radial(a+PI*.5)
      const node=min(points.length-2,2+Math.floor(i/3))
      const start=points[node].clone().lerp(points[node+1],.16+.24*sin(2.67*i+phase))
      const distance=s*(i<7?random(1.57,2.17):i<11?random(.97,1.54):random(.28,.75))
      const hub=base.clone().addScaledVector(radialDir,distance)
      hub.y+=s*(2.96+i*.207+random(-.33,.43))
      const elbow=start.clone().lerp(hub,.52).addScaledVector(side,random(-.34,.34)*s)
      elbow.y-=.24*s
      const collar=start.clone().lerp(elbow,.47).addScaledVector(up,.088*s)
      const wrist=elbow.clone().lerp(hub,.56).addScaledVector(side,.11*sin(i+phase)*s)
      wrist.y-=.042*s
      limb([start,collar,elbow,wrist,hub],[.134*s,.098*s,.076*s,.052*s,.029*s],6)
      const shade=random(-.34,.26)+i*.088
      const span=s*random(.82,1.12)
      for(let j=0;j<6;j++) {
        const b=j*2.4+a
        const fork=hub.clone().addScaledVector(radial(b),span*random(.37,.84))
        fork.y+=span*(random(-.18,.27)+.13*j)
        const joint=hub.clone().lerp(fork,.5).addScaledVector(up,-.095*span)
        limb([hub,joint,fork],[.047*s,.028*s,.009*s],4)
        const tint=shade+random(.02,.63)
        for(let k=0;k<9;k++) {
          const angle=b+k*2.4+random(-.44,.44)
          const lift=(k/8-.42)*1.72+random(-.24,.24)
          const dir=radial(angle).addScaledVector(up,lift).normalize()
            .multiplyScalar(random(.74,1.26)*span)
          const mix = min(2.98,max(0,tint+lift*.51+random(.08,.97)))
          const color=colors[Math.floor(mix)].clone().lerp(colors[Math.ceil(mix)],mix%1)
          color.multiplyScalar(.8+.36*clamp(.24+lift*.61+i*.039))
          spray(fork,dir,random(.78,1.3)*span,random(-.87,.87),hub,color,
            golden?2:Math.floor(random(0,2)),!golden&&z>-18&&k<3&&j<4)
        }
      }
    }
  }
  leaves.finish()
  fringe.finish()
  leaves=batch(scene,foliage,true)
  for(const [x,z,s] of pines) {
    const base=V(x,h(x,z),z)
    const top=base.clone().addScaledVector(up,5.88*s)
    limb([base.clone().addScaledVector(up,-.26),top],[.157*s,.028*s],6)
    const phase=random(0,6.28)
    for(let j=0;j<12;j++) {
      const t=j/11, width=(1.69-1.28*t)*s
      const hub=base.clone().addScaledVector(up,s*(1.23+t*4.53+random(-.09,.09)))
      const color=new T.Color(0x204946).lerp(new T.Color(0x6b965c),t*.82)
      const count=11-Math.floor(t*5)
      for(let i=0;i<count;i++) {
        const dir=radial(phase+i*2*PI/count+j*2.4).multiplyScalar(width*random(.81,1.14))
        dir.y=(-.39+.88*t+random(-.26,.25))*s
        spray(hub,dir,width*random(.93,1.24),random(-.53,.53),hub,
          color.clone().multiplyScalar(random(.81,1.24)),3)
      }
    }
  }
  leaves.finish()
  wood.finish()
}
