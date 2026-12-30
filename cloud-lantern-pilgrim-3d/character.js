import {drapeWind,smooth,PI,tau,sin,cos,mix,group,loft,wire,grid,plume,oval,gem,batch,V,section} from './sculpt.js'
import {portrait,tassel} from './portrait.js'
import {cape} from './cape.js'
import {staff} from './prop.js'
import {hand,gripHeight} from './hands.js'

function skirtField(x,y,z,hero,upper){
  const drop=smooth((665-y)/(upper?245:315))
  const d2=drop*drop
  const ang=Math.atan2(x,z)
  // Protect the raised front knee in hero pose and the front thighs in neutral pose from inward clip.
  const kneeGuard=hero?1-.86*Math.exp(-(((ang-.51)/.74)**2)):(z>6?.22:1)
  const backBoost=z<0?1.15:.45
  const tierScale=upper?.82:1.08
  const phase=(670-y)*.024+(-z)*.008+ang*2+.47*sin(ang)-(upper?0:.35)
  return {
    phase,
    gravity:[
      -x*.026*d2*kneeGuard,
      -(upper?10:15)*d2,
      -z*.026*d2*kneeGuard,
    ],
    drift:[
      -(hero?20:13)*d2*tierScale*backBoost,
      (hero?11:7)*d2*tierScale,
      -(hero?34:26)*d2*tierScale*kneeGuard,
    ],
    wave:[
      (x/150)*8*d2*tierScale,
      7*d2*tierScale,
      11*d2*tierScale*(.35+.65*kneeGuard),
    ],
    cross:[
      (upper?16:22)*d2*(z>15?.45:1),
      3.5*d2*(x/150),
      0,
    ],
  }
}
function skirt(g,m,hero,articulated){
  for(const upper of [false,true]){
    const tier=group(g,upper?'Upper pleated tunic':'Lower linen underskirt')
    const end=upper?436:354,start=upper?674:619
    function panel(a,t){
      const flow=a+.051*sin(3*a+t)+.032*cos(5*a-2*t)+(upper?0:.205)
      const pleat=cos(12*flow+.32*sin(3*t))+.31*cos(6*a-t)+.16*cos(24*flow+t)
      const pinch=.21*sin(17*flow+2*t)+.13*cos(9*a-4*t)
      const fold=(upper?14.8:16)*(pleat*t**1.82+pinch*t**1.22)
      // Slightly heavier catenary gravity drape along the fluted pleats.
      const flare=(upper?91:100)*t**1.19+5*sin(PI*t)-3*t**10-(upper?0:15*sin(PI*t)**.75)
      const x=(56+flare+fold)*sin(a)
      const z=(47+.86*flare+fold)*cos(a)
      const hem=7.4*pleat-6*cos(2*a)+7*sin(3*a)+2.4*cos(5*a+.5)
      const y=mix(start,end,t)-t**2*hem-2.6*t*sin(6*a+t*2)
      const knee=Math.exp(-(((a-.51)/.71)**2))
      return hero?[x-15*t*t,y+(upper?44:78)*t**1.5*knee+25*t*t*sin(a),z+117*t**2*knee-25*t*t]:[x,y,z]
    }
    grid(tier,upper?m.tunic:m.linen,articulated?168:224,articulated?32:46,(u,t)=>panel((u-.5)*tau,t),{loop:true,reverse:true})
    wire(tier,m.thread,Array.from({length:194},(_,i)=>panel((i/194-.5)*tau,1)),upper?2.1:1.65,8,true,articulated?292:undefined)
    // Turn back the hem and reveal a narrow warm facing on the underside.
    grid(tier,m.fold,articulated?168:224,articulated?6:8,(u,v)=>{
      const a=(u-.5)*tau,[x,y,z]=panel(a,1-.085*v*v)
      const fold=4.3*sin(v*PI*.66)
      return [x-sin(a)*fold,y-1.3*sin(v*PI),z-cos(a)*fold]
    },{loop:true})
    batch(tier)
    if(!articulated)drapeWind(tier,(x,y,z)=>skirtField(x,y,z,hero,upper),{
      mass:upper?'medium':'light',
      amp:hero?1.08:.92,
      speedMul:upper?.96:1.12,
      lag:upper?.1:.34,
    })
  }
}
function sashField(x,y,z,hero){
  const drop=smooth((658-y)/(hero?265:305))
  const d2=drop*drop
  if(hero){
    const phase=(-x)*.022+(665-y)*.014+(-z)*.01
    return {
      phase,
      gravity:[24*d2, -46*d2, 24*d2],
      drift:[-36*d2, 28*d2, -44*d2],
      wave:[13*d2, 18*d2, 18*d2],
      cross:[17*d2, 12*d2, 22*d2],
    }
  }
  const phase=(665-y)*.027+(-z)*.007
  return {
    phase,
    // Heavy gravity pulls the indigo ribbon deeper downward and closer to vertical plumb.
    gravity:[6*d2, -18*d2, -8*d2],
    // Sweep cleanly forward-and-outward past the right hip so it clears both forearm and skirt.
    drift:[-20*d2, 11*d2, -14*d2],
    wave:[11*d2, 6*d2, 15*d2],
    cross:[24*d2, 4*d2, 10*d2],
  }
}
function belt(g,m,hero,articulated){
  const sash=group(g,'Pressed cross-wrap and hip drape')
  // Independent warp and weft coordinates keep the three bands flat as
  // they follow the flare of the underlying garment. The last pair crosses
  // below the clasp in front and curves around the small of the back.
  const width=y=>58+3.6*smooth((675-y)/36)+Math.max(0,674-y)*.385+Math.max(0,y-690)*.48
  const base=(a,t)=>{
    const y=mix(710,611+41*cos(a)**4,t),r=width(y)
    return [sin(a)*r,y,cos(a)*(r*.88)]
  }
  grid(sash,m.indigo,112,28,(u,v)=>base(u*tau,v),{loop:true,reverse:true})
  for(let j=0;j<3;j++){
    grid(sash,m.indigo,144,24,(u,t)=>{
      const a=tau*u,dir=j===1?1:-1
      const y=706-21*j-(j===2?32:29)*t+dir*(11+4*j)*sin(a)+3*cos(2*a+.3)
      const ridge=1.7*sin(PI*t)+1.34*sin(tau*t+.58*cos(2*a))+.54*sin(3*PI*t)
      const r=width(y)+2.2+2.55*j+ridge+.74*cos(2*a+4*t)
      return [r*sin(a),y,r*.887*cos(a),u,.93-t*.76]
    },{loop:true,reverse:true})
  }
  for(const s of [-1,1]){
    grid(sash,m.indigo,104,26,(u,t)=>{
      const a=u*PI,swing=Math.max(0,sin(a))**1.49
      const y=675-(21+27*swing)*t-35*swing+4*sin(a*2)
      const r=width(y)+12.4+1.2*sin(t*PI)-1.64*cos(tau*t+.58*a)
      return [s*r*sin(a),y,r*.89*cos(a),u,1-t]
    },{reverse:s===1})
  }
  const trail=group(sash,'Gold-edged sash tail')
  const points=hero?[[0,667,66,6],[-37,625,91,27],[-75,581,116,39],[-126,545,105,45],
    [-183,520,62,47],[-221,478,20,50],[-247,435,-36,51],[-248,415,-104,57]]:
    [[-.025,665,77,8],[-.31,627,97,34],[-.565,589,117,40],[-.78,546,131,39],
    [-.795,503,148,41],[-.71,452,169,42],[-.688,405,173,43],[-.638,362,176,45]]
  function tail(u,v){
    const [x,y,z,w]=section(points,v),q=u*2-1
    const fluting=(2.2*cos(PI*q+v*4)+1.6*cos(q*6-v))*sin(PI*v)
    if(hero){
      const turn=.44+.33*sin(v*tau-1.6)
      return [x+w*q*turn,y+w*q*(.83-.22*sin(tau*v))-(9+3*v)*q*q,
        z-w*q*(.63+.52*sin(tau*v+.42))+fluting+10*(1-q*q)*sin(v*PI*3)]
    }
    const a=x+q*w/z
    const r=z+fluting+4*sin(7*v)*q-7*(1-smooth(v/.165))
    return [sin(a)*r,y+q*w*(.62-.57*v)-8*q*q,cos(a)*r*.9]
  }
  grid(trail,m.sash,48,84,(u,v)=>tail(u,v))
  for(const u of [0,1])wire(trail,m.thread,Array.from({length:72},(_,i)=>tail(u,i/71)),1.38)
  wire(trail,m.gold,Array.from({length:35},(_,i)=>tail(i/34,1)),2.2)
  const anchor=tail(.025,1)
  const end=[anchor[0]+(hero?-10:25),anchor[1]-(hero?17:38),anchor[2]-(hero?14:9)]
  plume(trail,m.indigo,[[...tail(.29,.94),10,2],[...tail(.14,.979),14,3],[...anchor,7,2],[...end,.3,.2]])
  wire(trail,m.thread,[anchor,end],1.2)
  batch(trail)
  if(!articulated)drapeWind(trail,(x,y,z)=>sashField(x,y,z,hero),{
    mass:'medium',amp:hero?1.18:1,speedMul:1.12,lag:.22,
  })
  // Mount the golden silk tassel on a synced gravity pendulum at the moving ribbon tip.
  const tipField=sashField(...end,hero)
  const tasselAnchor=group(sash,'Sash tassel anchor',...end)
  tasselAnchor.userData.anchorField={
    rest:end,
    phase:tipField.phase,gravity:tipField.gravity,drift:tipField.drift,wave:tipField.wave,cross:tipField.cross,
    mass:'medium',amp:hero?1.18:1,speedMul:1.12,lag:.22,
  }
  const tasselSwing=tassel(tasselAnchor,m,0,0,0,m.silkGold,1.14,0)
  batch(tasselSwing)
  tasselSwing.userData.pendulum={
    restX:0,restY:0,restZ:hero?-.48:-.03,
    omegaSq:23.5,damp:2.05,
    windX:hero?-.28:-.22,windZ:hero?-.36:-.20,
    crossX:.14,crossZ:.28,
    inertia:.92,maxX:.56,maxZ:.68,
    flutterFreq:4.1,seed:1.7,staticGain:hero?.52:.14,
  }
  // The gathered ends sit inside the bezel, bridging the two diagonal
  // bands to the tilted clasp even when viewed squarely edge-on.
  loft(sash,m.indigo,[[642,2,4,0,76],[650,10,11,0,72],[660,18,15,0,67],
    [669,23,17,0,63],[680,17,16,0,63],[690,9,12,0,65],[695,1,5,0,70]],
    ([x,y,z],a,v)=>[x,y,z+.75*cos(5*a+2*v)],48,4)
  gem(sash,m,0,668,80,25,29).rotation.x=-.16
  // Keep the animated ribbon out of the stationary wrap batch.
  if(articulated)trail.removeFromParent()
  batch(sash)
  if(articulated)sash.add(trail)
}
export function tunic(parent,m,hero,articulated=false){
  const g=group(parent,'Ivory • two tier travelling robes')
  loft(g,m.obsidian,[[807,32,25],[851,29,24],[882,24,24],[916,28,28],[946,42,39],[968,47,38]])
  loft(g,m.linen,[[689,48,41],[703,57,49],[715,68,60],[734,70,64],[781,78,70],[810,79,65],[833,64,54],[845,36,30],[847,9,8]],
    (p,a,t)=>{const f=(1+.058*cos(10*a+3*t)+.024*cos(16*a+2*t));return [p[0]*f,p[1]+4*cos(a*7+t),p[2]*f]},110)
  wire(g,m.thread,[[0,710,54],[0,731,65],[0,763,71],[0,804,68]],1)
  batch(g)
  skirt(g,m,hero,articulated);belt(g,m,hero,articulated)
}
export function boot(parent,m,s,hero){
  const g=group(parent,'Wraps • leather and parchment')
  // The last is lofted from the tread to the instep, independently of the high cuff.
  const toe=group(g,"Instep",0,44,0)
  const last=group(toe,"Last",0,-44,0)
  toe.rotation.x=hero?(s===1?.64:.68):0
  const foot=[[10,30,65,0,34],[17,33,68,0,34],[27,32,67,0,33],[37,29,56,0,25],[48,26,40,0,9],[60,25,30,0,0],[75,22,26,0,0]]
  loft(last,m.sole,[[1,28,63,0,34],[4,31,68,0,34],[12,32,69,0,34],[14,31,66,0,34]])
  loft(last,m.strap,[[11,31,68,0,34],[14,33,69,0,34],[17,31,67,0,34]])
  loft(last,m.boot,foot,(p,a,t)=>[p[0]+s*2*sin(t*PI),p[1]-3.5*cos(a*2)*sin(PI*t),p[2]])
  loft(g,m.boot,[[41,23,30],[51,27,32],[63,25,29],[77,23,26],[88,26,28],[111,26,29],[135,28,30],[157,29,31]])
  for(let i=0;i<3;i++){
    function binding(a,t){
      const slope=15*(i%2?-1:1)
      const y=44+24*i+25*t+slope*sin(a+.79)+2.2*cos(2*a)
      const r=27+i*.8+1.3*sin(t*PI)+cos(a*3+t*2)
      return [r*sin(a),y,(r+3)*cos(a)]
    }
    grid(g,m.boot,56,12,(u,t)=>binding(tau*u,t),{loop:true})
    wire(g,m.strap,Array.from({length:54},(_,i)=>binding(tau*i/54,1)),1.75,8,true)
  }
  loft(g,m.boot,[[116,27,32],[122,32,35],[139,30,32],[158,34,35],[174,36,39],[178,33,37],[177,24,25]],
    ([x,y,z],a,t)=>[x*(1+.034*sin(3*a+4*t)),y-9*cos(2*a)*sin((t+.11)*PI)+sin(3*a)*2,z])
  wire(g,m.strap,Array.from({length:65},(_,i)=>{
    const a=i*tau/65
    return [32*sin(a),119-12*cos(a*2),35*cos(a)]
  }),3,9,true)
  gem(g,m,s*31,115,0,9,14).rotation.y=s*PI*.5
  for(const dir of [-1,1])gem(g,m,0,110,dir*35,10,15).rotation.y=dir===1?0:PI
  batch(g)
  return g
}
function legs(parent,m,hero){
  for(const s of [-1,1]){
    const g=group(parent,'Obsidian • stride')
    const foot=boot(g,m,s,hero)
    if(hero){
      const knee=s===1?[78,414,164]:[-49,295,-28]
      const ankle=s===1?[44,236,-8]:[-59,84,-124]
      const a=V(...ankle),d=V(...knee).sub(a).normalize()
      const b=a.clone().addScaledVector(d,-56)
      foot.position.copy(b)
      foot.quaternion.setFromUnitVectors(V(0,1,0),d)
      oval(g,m.obsidian,knee,31,31,31)
      plume(g,m.obsidian,[[s*46,548,2,33,36],[s*50,478,s===1?96:0,34,34],[...knee,31,32],[...a.clone().lerp(V(...knee),.5).toArray(),27,27],[...ankle,21,21]],[1,0,0],{n:28})
    }else{
      g.position.x=s*43
      loft(g,m.obsidian,[[135,20,22],[183,23,26],[238,29,31],[273,26,29],[300,27,28,0,4],[356,30,33],[425,32,35],[534,36,43]])
      foot.rotation.y=s*.043
    }
  }
}
export function sleeve(g,m,hero,s,articulated=false){
  const cloth=group(g,'Bishop sleeve fabric')
  const front=s===1&&hero
  const rows=front?[[73,785,6,28,26],[91,768,30,46,42],[111,758,60,54,49],[129,760,93,53,47],[143,772,113,58,57]]:
    hero?[[-73,789,8,28,28],[-99,746,0,46,43],[-138,701,-10,53,51],[-179,674,-40,50,49],[-203,648,-55,58,53]]:
    [[s*77,781,0,27,28],[s*98,743,6,44,50],[s*111,692,12,47,55],[s*126,651,20,47,53],[s*136,611,26,58,60]]
  if(articulated)rows[0]=[s*64,795,-1,24,26]
  const dir=V(...rows[4]).sub(V(...rows[3])).normalize()
  const normal=front?V(1,0,0):V(0,0,1)
  const wide=normal.clone().cross(dir).normalize(),deep=dir.clone().cross(wide)
  const shoulder=V(...rows[0]),cuff=V(...rows[4]),armLen=Math.max(1,cuff.distanceTo(shoulder))
  for(const tier of [0,1]){
    function gather(a,t){
      const [x,y,z,w,d]=section(rows,t)
      const pleat=a+.052*sin(3*a+2*t)+.055*sin(2*t*PI+a)
      const pinch=Math.exp(-(((t-.81)/.09)**2))
      const frequency=.036+.076*pinch+.093*(1-t)**3
      const folds=frequency*(cos(11*pleat+1.2*t)+.34*cos(22*pleat+1.8*t))
      const q=1+folds+.071*sin(5*pleat+.6*t)+.035*cos(a*7-t)
      const cap=hero?1:1-.174*Math.exp(-(((t-.24)/.205)**2))
      const r=(tier?.82:1)*cap*q*(1-.083*pinch+.054*sin(PI*t))
      const p=V(x,y,z).addScaledVector(wide,cos(a)*w*r).addScaledVector(deep,sin(a)*d*r)
      p.addScaledVector(dir,t**3*((tier?33:0)+13*cos(3*a+.44+tier*.39)+2.8*sin(6*a))+1.6*folds)
      // Subtle gravity sag pools soft gathered fabric below the arm centerline.
      const under=Math.max(0,y-p.y)/Math.max(1,w)
      p.y-=(hero?10.5:4.8)*sin(PI*t)*(tier?.7:1)*(.35+.65*under)
      return p.toArray()
    }
    grid(cloth,m.linen,120,48,(u,t)=>gather(u*tau,tier?.71+t*.29:t),{loop:true})
    wire(cloth,m.thread,Array.from({length:104},(_,i)=>gather(i*tau/104,1)),tier?1.28:1.86,8,true)
  }
  batch(cloth)
  drapeWind(cloth,(x,y,z)=>{
    // Axial distance, not radius, controls freedom. The lower facing
    // gathers again on approach to the wrist. Pipe and fabric share the
    // same radial displacement, so inflation cannot split their seam.
    const along=(x-cuff.x)*dir.x+(y-cuff.y)*dir.y+(z-cuff.z)*dir.z
    const dist=1+along/armLen
    const loose=smooth((dist-.47)/.56)
    const k=loose*loose*(1-.91*smooth((along-9)/44))
    const bloom=.112*k
    const phase=dist*4.8+(-z)*.012
    return {
      phase,
      bloom:[bloom*(x-cuff.x-along*dir.x),bloom*(y-cuff.y-along*dir.y),bloom*(z-cuff.z-along*dir.z)],
      gravity:[0, -(hero?9:5)*k, 0],
      drift:[-(hero?9:5)*k, (hero?4:2)*k, -(hero?14:9)*k],
      wave:[3.5*k, 5*k, 6*k],
      cross:[6*k, 2.5*k, 3*k],
    }
  },{mass:'medium',amp:.9,speedMul:1.08,lag:.15,bloom:true})
}
function arms(parent,m,hero){
  for(const s of [-1,1]){
    const g=group(parent,'Gathered bishop sleeve')
    sleeve(g,m,hero,s)
    if(hero&&s===1){
      const handle=group(parent,'Grip axis',262,867,272)
      handle.rotation.order='YXZ';handle.rotation.y=-.82;handle.rotation.z=-.237
      const rod=staff(m,{angle:.237})
      rod.position.y=-gripHeight;handle.add(rod)
      hand(handle,m,'grip')
    }else{
      hand(g,m,hero?'trailing':'relaxed',s)
    }
    batch(g)
  }
}
export function character(m,hero=false){
  const g=group(null,hero?'Cloud-Lantern Pilgrim • flight':'Cloud-Lantern Pilgrim • standing')
  legs(g,m,hero);tunic(g,m,hero);arms(g,m,hero);cape(g,m,hero);portrait(g,m,hero)
  return g
}
