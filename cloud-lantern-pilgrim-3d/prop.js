import * as T from 'three'
import {PI,tau,sin,cos,group,loft,wire,oval,plume,gem,mesh,star,batch} from './sculpt.js'
import {halo,random} from './materials.js'

function turned(parent,mat,rings,sides=56){
  return loft(parent,mat,rings.map(([y,r])=>[y,r,r]),null,sides,4)
}
function band(parent,m,y,scale=1,height=scale){
  const g=group(parent,'Double-beaded ferrule',0,y)
  g.scale.set(scale,height,scale)
  turned(g,m.brass,[[-21,12],[-20,16],[-18,17.5],[-15,16],[-7,17],[-3,18],[0,19.3],[3,18],[7,17],[15,16],[18,17.5],[20,16],[21,12]])
  for(const k of [-16,0,16]){
    turned(g,m.edge,[[k-1,k===0?18:16],[k,k===0?19.7:17],[k+1,k===0?18:16]])
  }
}
function eyelet(g,m,x,y,rx,ry,r,rot=0){
  const ring=mesh(g,new T.TorusGeometry(1,.27,12,48),m.brass,x,y,0)
  ring.scale.set(rx,ry,r/.27);ring.rotation.y=rot
}
function glass(g,m){
  const rings=[[.1,106],[51,64],[100,0],[51,-56],[.1,-99]]
  const p=(j,k)=>{
    const a=(k+(j===2?.5:0))*tau/8
    return [sin(a)*rings[j][0],rings[j][1],cos(a)*rings[j][0]]
  }
  const pos=[],col=[],uv=[]
  const colors=['#4b59a6','#5c65a2','#a2acfd','#eeb993','#ffd08b']
  const rand=random(3)
  for(let j=0;j<4;j++)for(let k=0;k<8;k++){
    const tint=.65+rand()*.7
    for(const [h,i] of [[j,k],[j+1,k],[j,k+1],[j,k+1],[j+1,k],[j+1,k+1]]){
      pos.push(...p(h,i));col.push(...new T.Color(colors[h]).multiplyScalar(tint).toArray());uv.push(i/8,h/4)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(col,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.computeVertexNormals()
  const obj=mesh(g,geo,m.crystal);obj.renderOrder=2
  for(let i=0;i<8;i++){
    for(let j=0;j<4;j++)wire(g,m.facets,[p(j,i),p(j+1,i)],.57,5)
    for(const j of [1,3])wire(g,m.facets,[p(j,i),p(2,i-1)],.49,5)
    wire(g,m.facets,[p(2,i),p(2,i+1)],.65,6)
    oval(g,m.light,p(2,i),1.25,1.7,1.25,10)
  }
}
function candle(g,m){
  turned(g,m.wax,[[-91,2],[-82,20],[-78,26],[-35,26.5],[-30,25],[-29,22],[-31,17],[-32,.05]])
  for(const [a,len,w] of [[.81,16,3.6],[-.94,10,2.3],[2.4,20,3.9]]){
    const x=sin(a),z=cos(a)
    plume(g,m.wax,[[x*24,-30,z*24,w,2],[x*26,-34,z*26,w,1.6],[x*26,-30-len,z*26,w*.73,1.6],[x*26,-33-len,z*26,.2,.2]],[x,0,z])
  }
  wire(g,m.obsidian,[[0,-32,0],[0,-21,0],[1,-14,0]],1.55)
  const flame=group(g,'Candlelight',0,-21,0)
  loft(flame,m.fire,[[0,.2,.2],[5,8,8],[17,13,12],[30,10,9,1],[48,4.5,4,0],[62,.1,.1,-2]])
  loft(flame,m.core,[[1,.1,.1],[8,9,8],[19,10,9],[28,6.8,6],[43,1,1,-1],[51,.1,.1,0]],([x,y,z],a)=>[x+2.5*sin(a),y,z+5*cos(a)])
  const point=new T.PointLight(0xffbf55,8500,249,2)
  point.position.set(0,2,0);g.add(point)
  halo(g,0,1,11,180,'#ff840c',1.25)
  halo(g,0,2,26,79,'#ffab16',.8)
  halo(g,0,6,85,110,"#ffaf23",.75)
  return flame
}
// A single radial unit is repeated four times, including the chased center veins.
function calyx(g,m){
  const bud=group(g,'Quadrifoliate lotus')
  plume(bud,m.brass,[[0,114,4,6,6],[0,100,17,13,7],[0,87,40,16,7],[0,70,64,12,6],[0,44,82,.2,.2]],[0,1,0],{n:24,shape:a=>1+.13*cos(4*a)})
  plume(bud,m.gold,[[0,-98,6,4,3],[0,-92,22,13,7],[0,-82,52,17,9],[0,-63,79,15,8],[0,-43,96,8,5],[0,-24,105,.1,.1]],[0,1,0],{n:24,shape:a=>1+.14*cos(4*a)})
  plume(bud,m.edge,[[0,114,6,.4],[0,107,20,1.7],[0,94,44,1.6],[0,75,69,1],[0,45,82,.1]],[1,0,0])
  plume(bud,m.edge,[[0,-99,8,.4],[0,-97,26,1.6],[0,-88,57,1.5],[0,-68,81,1.2],[0,-42,99,.75],[0,-25,105,.1]],[1,0,0])
  for(let i=1;i<4;i++){const copy=bud.clone();copy.rotation.y=i*PI/2;g.add(copy)}
}
export function lantern(m,{top=false}={}){
  const g=group(null,'Starlight • crystal candle lantern')
  const housing=group(g,'Star crystal & brass')
  calyx(housing,m)
  glass(g,m)
  turned(housing,m.brass,[[103,4],[108,15],[111,18],[115,17],[123,15],[132,8],[133,.1]])
  turned(housing,m.edge,[[108,13],[110,18.4],[112,14]])
  turned(housing,m.brass,[[-139,.1],[-129,3.5],[-112,10],[-104,16],[-101,21],[-97,19],[-93,9]])
  turned(housing,m.edge,[[-105,13],[-102,20.4],[-100,20.4],[-98,16]])
  housing.rotation.y=top?0:PI*.162
  if(!top)eyelet(g,m,0,145,12,18,4,1.25)
  batch(g)
  candle(g,m)
  const rand=random(423)
  for(let i=0;i<25;i++){
    const a=rand()*tau,r=21+rand()*34
    const y=rand()*86-41
    star(g,m.light,r*sin(a),y,r*cos(a),.6+rand(),1+rand()*2,.5)
  }
  return g
}
// Shared by the brass sweep, the floor support solver and impact probes.
export const strikePoint=[121,1116,0]
export const crookPath=[[0,934,0,19],[0,981,0,19],[9,1025,0,18],[31,1061,0,17],[66,1092,0,15.5],[107,1109,0,14.8],[149,1111,0,13.4],[179,1100,0,12.5],[200,1078,0,11.8],[204,1053,0,11.5],[194,1031,0,10.3],[174,1021,0,9],[156,1025,0,7],[154,1037,0,6.4],[164,1041,0,5],[167,1034,0,1]]

export function staff(m,{angle=0}={}){
  const g=group(null,'Starlight • traveller’s crook')
  const pole=group(g,'Walnut & burnished brass')
  // A cylindrical hand track, flanked by the two raised brass stops.
  // Every section from the power grip to the walking grip has the same
  // facets, so sliding never drives the knuckles through a collar.
  turned(pole,m.wood,[[58,.1],[65,13.2],[132,13.2],[216,13.2],[345,13.2],
    [486,13.2],[615,13.2],[742,13.2],[820,13.2],[861,13.2],[874,11]])
  band(pole,m,104,1,.56);band(pole,m,812)
  // Ribbed, tapered ground ferrule
  loft(pole,m.brass,[[0,.1,.1],[8,3,3],[42,12,12],[66,16.8,16.8],[71,15,15],[79,15,15],[88,16,16],[90,12,12]],
    ([x,y,z],a,t)=>[x*(1+.024*cos(10*a)),y,z*(1+.024*cos(10*a))],60)
  for(const k of [68,86])turned(pole,m.edge,[[k-2,15],[k,17.3],[k+2,15]])
  band(pole,m,860,.83)
  turned(pole,m.brass,[[867,13],[884,17],[904,20],[947,19.6],[962,18.7],[977,17.2]])
  plume(pole,m.brass,crookPath,[0,0,1],{n:32,steps:150})
  eyelet(pole,m,161,1029,12,14,4)
  for(const s of [-1,1]){
    plume(pole,m.gold,[[s*15,918,-9,4,4],[s*20,934,2,7,5],[s*12,946,17,10,5],[s*-7,961,20,9,5],[s*-20,975,9,6,5],[s*-24,995,0,.1,.1]],[0,0,1],{shape:a=>1+.15*cos(4*a)})
    plume(pole,m.edge,[[s*20,924,3,.2],[s*20,936,12,1.3],[s*10,948,23,1.6],[s*-12,965,23,1.3],[s*-22,981,8,.2]],[0,0,1])
    gem(pole,m,0,906,s*17,28,36).rotation.y=s===1?0:PI
  }
  // Chased return on the reverse face of the socket.
  for(const s of [-1,1]){
    plume(pole,m.gold,[[s*17,920,-3,4,3],[s*17,937,-14,6,4],[s*-4,957,-20,10,5],[s*-20,982,-7,.1,.1]],[0,0,1])
  }
  batch(pole)
  const link=group(g,'Gravity pivot',165,1021,0)
  link.rotation.order='YXZ'
  link.rotation.z=angle
  // Weighted 2-axis brass & crystal pendulum; maxZ stays inside the 0.25 rad shaft clearance.
  link.userData.pendulum={
    restX:0,restY:0,restZ:angle,
    omegaSq:11.2,damp:1.18,
    windX:-.16,windZ:angle>.05?-.14:.11,
    crossX:.21,crossZ:.11,
    twist:.24,inertia:.65,
    maxX:.34,maxZ:.18,maxY:.36,
    flutterFreq:2.1,seed:3.1,
    staticGain:angle>.05?.28:0,
  }
  const light=lantern(m)
  light.position.y=-161;link.add(light)
  return g
}
