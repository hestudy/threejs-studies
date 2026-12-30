import {V,drapeWind,group,grid,loft,plume,wire,oval,gem,star,batch,section,cos,sin,PI,tau,abs,sat,mix,smooth} from './sculpt.js'
import {halo} from './materials.js'

// Each column carries the inner crescent, the brow and the cheek contour.
// The depth field is shared by the shell, its inlay and the recessed eye beds.
function mask(g,m){
  const columns=[
    [0,1017,0,973,0,908],[16,1019,14,976,16,921],[33,1026,30,982,32,932],
    [47,1039,46,990,49,945],[53,1056,58,1006,62,965],
    [54,1076,63,1034,69,997],[49,1093,61,1068,65,1045],[45,1103,45,1103,45,1103]
  ]
  const eye=t=>[9+54*t,949+41*t+4*sin(PI*t)+3*sin(PI*2*t)]
  function depth(x,y){
    const t=sat((abs(x)-9)/54)
    const pit=5*powSin(t,.64)*Math.exp(-(((y-eye(t)[1])/11)**2))
    const spine=(6+4*sat((970-y)/70))*Math.exp(-abs(x)*.108)
    return 111-.25*(y-940)-7*sat((951-y)/39)-.0034*Math.max(0,y-996)**2-.0102*x*x+spine-pit
  }
  function powSin(t,n){return Math.max(0,sin(PI*t))**n}
  for(const s of [-1,1]){
    function face(u,v,offset=0){
      const [x0,y0,x1,y1,x2,y2]=section(columns,u)
      const x=mix(mix(x0,x1,v),mix(x1,x2,v),v)
      const y=mix(mix(y0,y1,v),mix(y1,y2,v),v)
      return [s*x,y,depth(x,y)+offset]
    }
    grid(g,m.porcelain,92,66,(u,v)=>face(u,v),{reverse:s>0})
    grid(g,m.fold,52,22,(u,v)=>face(u,v,-5),{reverse:s<0})
    for(const v of [0,1]){
      grid(g,m.porcelain,96,7,(u,t)=>{
        const p=face(u,v,-5*t)
        p[1]+=sin(t*PI)*(1-v*2)*2; p[0]+=sin(t*PI)*s*(v===1?1:-1)
        return p
      })
      wire(g,m.thread,Array.from({length:61},(_,i)=>face(i/60,v,-2.3)),v===1?.84:1.14)
    }
    const arc=[[0,967],[5,981],[16,993],[33,1005],[49,1021],[57,1044],[57.7,1066],[53,1086],[45,1103]]
    function inlay(path,r,mat){
      const points=Array.from({length:52},(_,i)=>{
        const [x,y]=section(path,i/51)
        return [s*x,y,depth(x,y)+1,r*(.06+.94*powSin(i/51,.43)),r*.47]
      })
      plume(g,mat,points,[0,0,1],{steps:92,n:9})
    }
    inlay(arc,2.45,m.gold)
    inlay(arc.map(([x,y])=>[x+.9,y-1]),.74,m.edge)
    function lid(t,v,k=1,offset=0){
      const [x,cy]=eye(t)
      const y=cy+(v*2-1)*10.3*powSin(t,.85)*k+offset
      return [x*s,y,depth(x,y)]
    }
    // The narrow outer canthi taper to a hairline instead of circular pupils.
    grid(g,m.socket,68,14,(t,v)=>{
      const p=lid(t,v); p[2]+=1.23;return p
    })
    for(const v of [0,1]){
      const pts=Array.from({length:58},(_,i)=>{
        const t=i/57,p=lid(t,v);p[2]+=1.45
        return [...p,1.55*powSin(t,.48)+.12,1.2]
      })
      plume(g,v?m.bronze:m.gold,pts,[0,0,1],{steps:92,n:10})
    }
    for(const k of [1,.54]){
      grid(g,k===1?m.light:m.core,42,10,(u,v)=>{
        const p=lid(.48+(u-.5)*.67*k,v,.61*k*powSin(u,.63),-2.2)
        p[2]+=2.7+(1.7+1-k)*sin(v*PI)*sin(u*PI)+1-k
        return p
      })
    }
    halo(g,s*34,969,depth(34,969)+2,43,'#ff9c17',.31)
  }
  const jewel=gem(g,m,0,999,depth(0,999)-3,9.5,13.4)
  jewel.rotation.x=-.38
  wire(g,m.thread,[[0,972,depth(0,972)],[0,946,depth(0,946)],[0,908,depth(0,908)]],.5)
}
function hair(g,m,hero,articulated){
  const mane=group(g,'Wind-swept silver')
  // A recessed, pearl-coloured foundation closes the gaps between the waves.
  loft(mane,m.hairShade,[[908,1,1,0,-50],[922,64,46,0,-50],[947,92,71,0,-41],
    [992,108,87,0,-31],[1040,95,76,0,-25],[1068,61,49,0,-24],[1078,1,1,0,-22]],articulated?([x,y,z])=>[x,y,z-11*smooth((y-978)/40)*smooth(z/22)]:null,76)

  // Bishop frames carry a curved lens section along each guide. Transporting
  // the width axis prevents flips where a curl turns back towards the camera.
  const nape=articulated?mane:group(mane,'Nape curls')
  const flyaway=articulated?mane:group(mane,'Outer curls')
  let count=0
  function lock(rows,normal,shade=false){
    const phase=++count*2.4
    let prev,wide,deep,center,w,h
    const at=t=>V(...section(rows,t))
    const obj=grid(count<=9?nape:flyaway,shade?m.hairShade:m.hair,28,54,(u,t)=>{
      if(u===0){
        const row=section(rows,t)
        center=V(...row);w=Math.max(.2,row[3]);h=Math.max(.17,row[4])
        const dir=at(t+.002).sub(at(t-.002)).normalize()
        if(!prev)wide=V(...normal).cross(dir).normalize()
        else {
          const axis=prev.clone().cross(dir)
          wide.applyAxisAngle(axis.clone().normalize(),Math.atan2(axis.length(),prev.dot(dir)))
        }
        deep=dir.clone().cross(wide)
        prev=dir
      }
      const a=tau*u+.13*sin(phase+t*PI), l=cos(a), b=sin(a)
      const p=center.clone().addScaledVector(wide,w*l)
        .addScaledVector(deep,h*(b*(1-.20*l*l)+.29*(.5-l*l)+.032*cos(5*a+t*2+phase)))
      // Compress the near temple under the pin. Free ends stream aft in flight.
      if(p.x<0)p.x+=13*smooth((-p.x-65)/65)*smooth((1056-p.y)/68)
      // Fit the front fringe inside the curved porcelain shell.
      if(p.y>954){
        const x=abs(p.x),y=p.y
        const clearance=99-.25*(y-940)-.0034*Math.max(0,y-996)**2-.0102*x*x
        const overlap=p.z-clearance+5
        p.z-=.93*(overlap+Math.sqrt(overlap*overlap+14))*.5*(1-smooth((x-(articulated?69:55))/33))*smooth((y-954)/41)
      }
      if(hero){
        const free=smooth((41-p.z)/162)*(.27+.73*t*t)
        p.z-=free*(92+10*cos(phase));p.y+=free*(21+11*sin(phase));p.x-=free*22
      }
      return p.toArray()
    },{loop:true})
    if(articulated)obj.userData.guide={rows,phase}
    // Blend towards the larger head volume where locks meet, preserving the
    // sculpted normal along each free lip.
    const {normal:n,position:p,uv}=obj.geometry.attributes
    for(let i=0;i<n.count;i++){
      const v=V(p.getX(i),1.42*(p.getY(i)-985),p.getZ(i)+34).normalize()
      const a=V().fromBufferAttribute(n,i)
      a.lerp(v,.34*smooth((uv.getY(i)-.08)/.48)*smooth((a.dot(v)+.48)/.68)).normalize()
      n.setXYZ(i,a.x,a.y,a.z)
    }
  }
  // Staggered downy nape. The underlayer curls under the occiput while
  // the upper row spills sideways from a shared parting.
  for(let i=-4;i<=4;i++){
    const a=i*.345,f=sin(2.13*i),n=[sin(a),0,-cos(a)]
    const p=(r,y,off,w,d)=>[r*sin(a+off),y,-36-r*1.07*cos(a+off),w,d]
    lock([p(62,1032,-.14,10,9),p(89,992,-.1,31,22),p(106,952,.03,32,22),
      p(112,924+8*f,.11,24,16),p(109,905+9*f,.08,11,8),p(101,895+8*f,-.055,.4,.33)],n,i%3===0)
  }
  for(let i=-3;i<=3;i++){
    const a=i*.385,side=i<0?-1:1, f=cos(i*2.28+.6)
    const p=(r,y,off,w,d)=>[r*sin(a+side*off),y,-29-r*1.08*cos(a+side*off),w,d]
    lock([p(48,1060,-.33,8,7),p(94,1038,-.23,33,22),p(119,999,-.09,35,24),
      p(133,966+9*f,.09,30,20),p(142,951+8*f,.28,18,11),p(144,949+9*f,.43,8,5),
      p(139,954+10*f,.54,.45,.36)],[sin(a),.22,-cos(a)])
  }
  for(let i=-2;i<=2;i++){
    const a=.42*i,sign=i<0?-1:1
    const p=(r,y,o,w,d)=>[r*sin(a+o*sign)-9*(1-r/140),y,-28-r*1.09*cos(a+o*sign),w,d]
    lock([p(2,1068,0,6,6),p(50,1070,-.21,33,21),p(91,1051,-.13,39,23),
      p(119,1022,.055,32,20),p(132,1005+6*i,.27,18,13),p(136,1002+6*i,.411,8,6),
      p(130,1006+6*i,.476,.38,.28)],[0,1,-.4])
  }
  for(const s of [-1,1]){
    const bang=(rows,n=[.36,.14,1])=>lock(rows.map(([x,y,z,w,d])=>[s*x,y,z,w,d]),[s*n[0],n[1],n[2]])
    // Face-framing layers tuck behind the jaw and sweep away from the cheek.
    // Sweep the outer temple across the rear waves rather than up out
    // of the crown. The two ends turn in opposite directions in profile.
    bang([[31,1052,0,6,6],[78,1041,-38,20,16],[112,1026,-72,24,18],
      [116,1019,-103,19,14],[110,1019,-130,10,8],[101,1031,-154,.36,.28]],[.85,.38,-.37])
    bang([[81,1001,4,7,6],[117,987,-36,24,19],[132,972,-74,25,18],
      [124,960,-115,20,14],[116,962,-142,10,7],[105,973,-166,.4,.28]],[.9,.2,-.28])
    bang([[35,1042,15,7,6],[61,1014,28,19,15],[70,967,33,23,17],[66,933,30,17,12],[52,915,28,8,6],[39,910,22,.4,.3]])
    bang([[59,1020,14,8,7],[78,987,21,24,17],[96,952,17,27,19],[119,930,-6,19,12],[126,914,-29,9,6],[120,900,-47,.4,.3]])
    bang([[75,1006,-15,9,9],[101,974,-26,27,20],[121,949,-53,29,19],[136,930,-84,16,12],[140,913,-107,7,5],[136,900,-120,.4,.3]],[.8,0,.55])
    bang([[5,1056,13,8,7],[47,1047,26,30,19],[77,1013,25,28,21],[103,981,13,25,19],[136,965,-18,17,12],[152,965,-42,8,6],[161,975,-69,.4,.3]])
    bang([[1,1058,9,7,6],[39,1061,23,26,18],[79,1044,20,30,21],[110,1017,-2,23,17],[131,1011,-28,16,11],[141,1016,-52,8,6],[144,1027,-73,.34,.23]])
    bang([[18,1056,-3,7,7],[62,1067,-9,24,19],[96,1051,-27,26,19],[121,1032,-58,19,12],[126,1034,-84,9,7],[122,1047,-103,.4,.3]],[.57,.77,.33])
    // Concave front fringe, below the open crescent.
    bang([[2,1061,18,6,5],[11,1043,36,19,15],[26,1026,43,20,14],[47,1025,33,13,9],[62,1031,22,4,3],[70,1038,11,.4,.3]])
  }
  lock([[7,1050,26,6,5],[-9,1073,16,17,14],[-36,1093,-6,19,14],[-66,1098,-31,13,10],[-86,1093,-53,7,5],[-101,1081,-69,.36,.3]],[0,.6,1])
  lock([[1,1056,11,6,6],[-38,1061,26,17,13],[-76,1053,18,20,14],[-105,1056,-2,13,9],[-119,1069,-20,6,5],[-118,1084,-37,.4,.3]],[0,0,1])
  lock([[6,1052,-21,6,5],[34,1073,-39,17,13],[67,1077,-69,16,12],[99,1069,-90,11,8],[117,1069,-102,5,4],[130,1077,-114,.3,.26]],[0,.9,.62])
  if(articulated)return
  for(const layer of [nape,flyaway]){
    batch(layer)
    const fine=layer===flyaway
    drapeWind(layer,(x,y,z,t)=>{
      // The UV follows the transported guide even when a lock turns
      // back on itself. Keep the foundation and temple under the pin.
      const radial=smooth((Math.hypot(x,z+26)-72)/94)
      const maskSafe=smooth((30-z)/51)
      const k=radial*maskSafe*smooth(t/.64)*(.4+.6*t)
      const phase=5.1*t-z*.006+x*.007+(fine?0:.51)
      return {
        phase,
        gravity:[-x*.024*k, -(hero?22:13)*k, (hero?17:7)*k],
        drift:[-(hero?18:13)*k, (hero?21:13)*k, -(hero?42:32)*k],
        wave:[7.5*k, (hero?15:10)*k, (hero?15:12)*k],
        cross:[(hero?15:17)*k, 5.5*k, 8*k],
      }
    },{mass:fine?'light':'medium',amp:fine?1.14:.84,speedMul:fine?1.32:1.03,lag:fine?.12:.32})
  }
}
export function tassel(parent,m,x,y,z,mat=m.silkGold,s=1,angle=0){
  const g=group(parent,'Bound silk tassel',x,y,z)
  g.rotation.z=angle;g.scale.setScalar(s)
  oval(g,m.gold,[0,0,0],8.6,8.1,8.6)
  for(let j=0;j<3;j++){
    const r=6.7-j*.27
    loft(g,j===1?m.gold:m.edge,[[-4-j*2,r-.7],[-5-j*2,r],[-6.2-j*2,r-.7]],null,28,2)
  }
  // Three staggered rings of floss with individual, gently curling ends.
  for(const [k,n] of [[0,17],[1,11],[2,5]]){
    for(let i=0;i<n;i++){
      const a=(i+.34*k)*tau/n,f=sin(i*7.66+k*3),h=54+2.7*f+1.6*cos(4*a)-.8*k
      const p=(t,r,w,d)=>{
        const u=a+.17*sin(t*3+f),l=r*(1-k*.38)
        return [l*sin(u)-1.6*t*t,-8-t*(h-8),l*cos(u)+.7*t*t,w,d]
      }
      plume(g,mat,[p(0,3.6,1.42,1.4),p(.34,9.4,2.59,2.63),p(.76,14,3.45,3.25),
        p(.94,15.2+f,3.02,2.55),p(1,15.7+f,1.9,1.8),p(1.043,16+f,.34,.28)],
        [sin(a),0,cos(a)],{n:10,steps:18})
    }
  }
  return g
}
function braidField(x,y,z,hero){
  const k=smooth(-y/132), k2=k*k
  return {
    phase:(-y)*.028-.4,
    gravity:[2*k2, -4*k2, -2*k2],
    drift:[-(hero?11:8)*k2, (hero?5:3)*k2, -(hero?15:11)*k2],
    wave:[5.5*k2, 2.2*k2, 6.8*k2],
    cross:[10*k2, 1.5*k2, 4*k2],
  }
}
function braid(g,m,hero){
  const b=group(g,'Right • interlaced braid',-107,996,41)
  b.rotation.y=-.50
  // Star-feather hairpin stays pinned to the temple while the braid hangs on a gravity hinge below it.
  const hinge=group(b,'Braid gravity hinge',0,-4,0)
  hinge.rotation.order='YXZ'
  hinge.userData.pendulum={
    restX:hero?.18:0,restY:0,restZ:hero?-.07:0,
    omegaSq:18.5,damp:1.95,
    windX:.22,windZ:-.15,
    crossX:.10,crossZ:.21,
    inertia:.45,maxX:.46,maxZ:.38,
    flutterFreq:3.1,seed:.8,staticGain:hero?.48:.08,
  }
  const plait=group(hinge,'Over and under')
  for(let i=0;i<3;i++){
    const pts=Array.from({length:49},(_,j)=>{
      const t=j/48,a=t*PI*3.86+i*tau/3
      const f=.65+.35*sin(PI*t)**.4
      return [8.4*f*sin(a)-9*t-3*sin(PI*t),14-134*t,5.2*f*sin(2*a)+t*3-6*(1-t)**6,
        8.1*f,7.2*f]
    })
    plume(plait,m.braid,pts,[0,0,1],{steps:128,n:22,shape:a=>1+.025*cos(4*a)})
  }
  batch(plait)
  drapeWind(plait,(x,y,z)=>braidField(x,y,z,hero),{mass:'medium',amp:hero?1.1:.85,speedMul:1.08,lag:.18})
  // Nested secondary gravity pendulum for the bound pearl silk tassel.
  const tip=[-9,-126,3]
  const tipF=braidField(...tip,hero)
  const tasselAnchor=group(hinge,'Braid tassel anchor',...tip)
  tasselAnchor.userData.anchorField={
    rest:tip,
    phase:tipF.phase,gravity:tipF.gravity,drift:tipF.drift,wave:tipF.wave,cross:tipF.cross,
    mass:'medium',amp:hero?1.1:.85,speedMul:1.08,lag:.18,
  }
  const tasselSwing=tassel(tasselAnchor,m,0,0,0,m.silkPearl,1.07,0)
  batch(tasselSwing)
  tasselSwing.userData.pendulum={
    restX:0,restY:0,restZ:hero?-.12:-.02,
    omegaSq:27.5,damp:2.25,
    windX:.26,windZ:-.20,
    crossX:.12,crossZ:.28,
    inertia:.82,maxX:.52,maxZ:.54,
    flutterFreq:4.3,seed:2.4,staticGain:hero?.36:.06,
  }
  for(const [dx,dy,w] of [[-74,58,15],[-61,1,10]]){
    const f=(t,h,z,r,d)=>[dx*t,dy*t+h,9+z,r,d]
    plume(b,m.gold,[f(0,0,0,2,2),f(.34,0,0,w*.82,6),f(.69,-4,0,w,6),f(1,0,0,.1,.1)],[0,0,1],{shape:a=>1+.1*cos(4*a)})
    plume(b,m.edge,[f(0,0,7,.4,.4),f(.33,0,7,1.35,1.35),f(.69,-4,7,1,1),f(1,0,0,.1,.1)],[0,0,1])
  }
  for(const j of [-1,1]){
    const pin=group(b,'Pole star',j===1?0:-8,0,j===1?16:-7)
    pin.rotation.y=j===1?0:PI+.25
    if(j===-1)pin.scale.setScalar(.77)
    star(pin,m.bronze,0,0,0,25,31,10);star(pin,m.gold,0,0,3,22,28,13)
    star(pin,m.edge,0,0,10,13,19,9)
  }
}
export function portrait(parent,m,hero,articulated=false){
  const head=group(parent,'Crescent avian mask',0,897,0)
  const g=group(head,'Portrait',0,-897)
  loft(g,m.obsidian,[[906,12,18,0,23],[913,26,34,0,36],[918,35,44,0,34],[929,43,51,0,32],[966,60,57,0,8],[993,64,47,0,3],[1004,45,39,0,2],[1012,1,1,0,0]])
  hair(g,m,hero,articulated)
  mask(g,m);braid(g,m,hero)
  const mane=g.getObjectByName('Wind-swept silver')
  if(articulated)mane.removeFromParent()
  batch(g)
  if(articulated)g.add(mane)
  if(hero){head.rotation.x=-.215;head.rotation.y=.066}
  return head
}
