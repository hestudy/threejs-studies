import {group,grid,plume,wire,gem,star,PI,tau,abs,sin,cos,mix,smooth,batch,drapeWind,section} from './sculpt.js'
import {halo} from './materials.js'

// Hem stations run from the lifted leading edge across the nine gores.
// Keep the high crest behind the shoulder, then let the free lip turn over.
const flightHem=[
  [-630,884,-360],[-630,794,-502],[-545,684,-606],[-416,605,-663],[-312,542,-695],
  [-164,509,-705],[-34,547,-700],[73,531,-659],[151,585,-586],[196,601,-556],[214,632,-498]
]
function pattern(s,t,lower,hero){
  // In flight the organza is sewn into the underside below the badges.
  // Its free hem has a shorter fold cycle than the heavier outer velvet.
  const trainPanel=hero&&lower
  const release=trainPanel?.034+.966*smooth((t-.56)/.35):0
  // Ease the transverse speed at each notch. In conjunction with the
  // sinusoidal longitudinal easing this gives the petals rounded ends.
  const q=s*4.5,petal=abs(cos(PI*q)),notch=1-petal
  s+=.69*sin(tau*q)/(4.5*tau)*t**4
  const f=abs(s),a=s*(2.05-(lower&&!hero?.32:.16)*t)
  const phase=q*tau+.62*sin(5*s+3.4*t)*sin(PI*t)
  const fold=cos(phase)-.21*cos(2*phase)+.27*cos(12*s+3*t)
  const shoulder=[sin(a)*(lower&&!hero?70:85),843-15*f*f,-cos(a)*(lower&&!hero?59:79)]
  if(hero){
    const [hx,hy,hz]=section(flightHem,.5+.5*s)
    const v=t-(.103-.047*release)*notch*t**5
    const lag=release*.37,bow=sin(PI*v),reach=smooth((.45-s)/1.22)
    const wave=sin(tau*v-.31-lag)
    const draft=bow*(-24-73*wave)*(reach*.65+.35)
    const ripple=sin(9*s-3.25*t+lag)*v*v
    // Subtle gravity belly catenary along mid-span gives the velvet palpable weight.
    const belly=-(lower?10:19)*sin(PI*v)**1.45*(.55+.45*reach)
    const x=mix(shoulder[0],hx+release*(145-77*v**3+21*sin(9*s)),v)
      +bow*(46*sin(a)-32-22*wave)-v*(16*fold+8*ripple)
    const z=mix(shoulder[2],hz-release*(193+16*v**3+21*sin(9*s)),v)
      -bow*(34*cos(a)-9*wave)+v*(12*fold+12*ripple)
    const y=mix(shoulder[1],hy-release*(136*v**5-18+24*cos(9*s)),v)
      +draft+belly+v*(5.4*fold+14*ripple)+reach*38*bow*v
    return [x,y,z]
  }
  const endY=lower?294+106*Math.exp(-((f/.32)**4))+152*f**5:
    380+39*smooth(f/.25)+167*f**2.32-10*Math.exp(-((f/.079)**2))
  // Preserve full upper-shoulder clearance over the bishop sleeve cap while deepening gravity drape below.
  const spread=t+.082*sin(PI*t)-.018*sin(2*PI*t)
  const swell=(lower?16:19)*fold*t**1.34
  const hem=notch*t**5
  const w=(lower?70:85)+(lower?236:212)*spread+swell-hem*(lower?24:21)
  const depth=(lower?59:79)+(lower?107:102)*t+swell
  const train=lower?138+36*smooth(f/.32):139
  const x=sin(a)*w
  const y=mix(shoulder[1],endY,t)+hem*(lower?47:42)+5*sin(11*s)*t*t-6.5*t**2.4*(1-notch*.45)
  let z=-cos(a)*depth-train*t+hem*16-(lower?22:43)*sin(t*PI)**2
  z+=t**5*((lower?-26:19)*cos(a)+9*sin(9*s))
  if(lower)z+=(98-75*smooth((f-.12)/.34))*t**2.8
  return [x,y,z]
}
// Shared rest-space gravity + wind displacement field for velvet, organza,
// rolled gold hem piping, shoulder facings and spine-mounted wing-light badges.
function capeField(x,y,z,hero,lower=false){
  if(hero){
    const tail=smooth((75-z)/660)
    const span=smooth(Math.hypot(x*.82,z-20)/690)
    const k=(.35*tail+.65*span)*tail
    const belly=.48*sin(PI*tail)+.72*tail*tail
    const lScale=lower?1.26:1
    const phase=(-z)*.0135+(-x)*.0092+(840-y)*.0065-(lower?.48:0)
    return {
      phase,
      gravity:[26*k, -(58+(lower?22:0))*belly, 40*k],
      drift:[-(46+(lower?20:0))*k, (34+(lower?22:0))*k, -(62+(lower?26:0))*k],
      wave:[14*k*lScale, 28*k*lScale, 24*k*lScale],
      cross:[24*k*lScale, 17*k*sin(x*.006)*lScale, 22*k*lScale],
    }
  }
  // Keep upper shoulder cap pinned cleanly over the bishop sleeve, releasing softly below y = 765.
  const drop=smooth((788-y)/452)
  const d2=drop*drop
  const back=smooth((36-z)/255)
  const lowHem=smooth((630-y)/245)
  const lScale=lower?1.22:1
  const phase=(835-y)*.0205+(-z)*.007+abs(x)*.0048-(lower?.56:0)
  return {
    phase,
    // Heavy calm gravity pulls the lower bell downward and gently inward toward plumb vertical.
    gravity:[
      -x*.064*d2*lowHem,
      -(lower?26:21)*d2,
      (lower?15:18)*d2*smooth((-z-82)/185),
    ],
    // Curved aerodynamic sweep aft (-Z) and upward (+Y) keeping rounded scalloped tips soft.
    drift:[
      -(lower?30:23)*d2*(.5+.5*back),
      (lower?36:25)*d2*(.35+.65*back),
      -(lower?78:60)*d2*(.48+.52*back),
    ],
    wave:[
      (x>=0?1:-1)*11*d2*lScale,
      15*d2*lScale,
      27*d2*lScale,
    ],
    cross:[
      38*d2*lScale,
      7*d2*(x/260)*lScale,
      -13*d2*(x/260)*lScale,
    ],
  }
}
function wind(obj,hero,lower=false){
  // The sewn region rides the same slow warp as the velvet. Release
  // only the exposed organza into a second, faster travelling mode.
  drapeWind(obj,(x,y,z)=>{
    const field=capeField(x,y,z,hero,false)
    if(lower){
      const lip=hero?smooth((-z-443)/355):smooth((485-y)/167)
      const light=capeField(x,y,z,hero,true)
      for(let i=0;i<3;i++){
        field.gravity[i]=mix(field.gravity[i],light.gravity[i],lip)
        field.drift[i]=mix(field.drift[i],light.drift[i],lip)
        field.wave[i]*=1-.53*lip
      }
      field.flutterPhase=light.phase+lip*2.8
      field.flutter=light.wave.map(v=>.8*v*lip)
    }
    return field
  },{mass:'heavy',amp:hero?1.12:1,speedMul:.94,
    flutter:lower?{mass:'light',amp:1.13,speedMul:1.24,lag:.42}:null})
}
function insignia(g,m,hero){
  const crest=group(g,'Winged sun & four flight lights')
  const spine=y=>{
    let lo=0,hi=1
    for(let i=0;i<22;i++){
      const mid=(lo+hi)*.5
      if(pattern(0,mid,false,hero)[1]>y)lo=mid;else hi=mid
    }
    return pattern(0,(lo+hi)/2,false,hero)
  }
  function mount(y){
    const [x,,z]=spine(y)
    const o=group(crest,'Flight badge',x,y,z-2)
    o.rotation.order='YXZ'; o.rotation.y=PI
    o.scale.z=.53
    const pitch=-Math.atan((z-spine(y-4)[2])/4)
    o.rotation.x=pitch
    // Keep every badge and its additive glow halo locked to the live deformed cape spine.
    const f=capeField(x,y,z-2,hero,false)
    o.userData.anchorField={
      rest:[x,y,z-2],
      baseRot:[pitch,PI,0],
      tiltX:1,tiltY:.5,
      phase:f.phase,gravity:f.gravity,drift:f.drift,wave:f.wave,cross:f.cross,
      mass:'heavy',amp:hero?1.12:1,speedMul:.94,lag:0,
    }
    return o
  }
  const badge=mount(hero?788:770)
  gem(badge,m,0,0,3,16,24)
  star(badge,m.edge,0,0,12,9,16,4)
  for(const s of [-1,1])for(let i=0;i<3;i++){
    plume(badge,m.gold,[[s*13,2-i*6,3,1,1],[s*24,14-i*8,4,4,3],[s*(46-i*7),21-i*11,4,5,3],[s*(59-i*9),35-i*15,1,.1,.1]],[0,0,1],{shape:a=>1+.11*cos(4*a)})
  }
  batch(badge)
  for(let i=0;i<4;i++){
    const o=mount((hero?747:707)-i*(hero?26:67))
    star(o,m.gold,0,0,1,19,26,6);star(o,m.light,0,0,5,16,22,6);star(o,m.core,0,0,9,10,15,5)
    batch(o)
    halo(o,0,0,21,73,'#ff9215',1.06)
  }
}
export function cape(parent,m,hero,articulated=false){
  const g=group(parent,'Ninth sky • double scalloped mantle')
  // The action solver weaves its two moving panels directly onto this cowl.
  if(!articulated)for(const lower of [true,false]){
    const layer=group(g,lower?'Sunset organza':'Constellation velvet')
    const obj=grid(layer,lower?m.lining:m.mantle,360,72,(u,t)=>{
      if(hero&&lower)return [...pattern(u*2-1,.56+.44*t,true,true),u,.48*(1-t**1.82)]
      return pattern(u*2-1,t,lower,hero)
    })
    if(lower)obj.renderOrder=1
    // Rolled gold cord closes the silhouette even at an edge-on angle.
    const hem=Array.from({length:361},(_,i)=>pattern(i/180-1,1,lower,hero))
    wire(layer,lower?m.edge:m.thread,hem,lower?1.34:2.04,8,false,540)
    wind(layer,hero,lower)
  }
  // Separate short shoulder overlay with a curved, rolled front border.
  if(!articulated)for(const sign of [-1,1]){
    const overlay=group(g,'Shoulder facing')
    const leading=hero&&sign===-1
    const returnEdge=leading?[[0,824,100],[-120,782,52],[-226,744,-32],[-333,731,-121],
      [-447,755,-215],[-556,812,-290],[-599,861,-327],pattern(-1,1,false,true)]:null
    function yoke(u,t){
      if(leading){
        // Sew both longitudinal edges into the first notch. The facing
        // curls back into the wind instead of ending in a rectangular cut.
        const front=section(returnEdge,t),back=pattern(-1,t,false,true)
        const billow=sin(PI*u)*sin(PI*t)
        return [mix(back[0],front[0],u)-29*billow,mix(back[1],front[1],u)+7*billow,
          mix(back[2],front[2],u)+27*billow]
      }
      const f=.34+.66*u, v=t*(.08+(hero?.54:.84)*u)
      const p=pattern(sign*f,v,false,hero)
      const front=smooth((u-.58)/.42),wrap=smooth(u/.57)
      const reach=hero?74:169
      const lift=hero?27:128
      const z=hero?82:29
      const xEdge=sign*(reach*t+17*sin(t*PI))
      const yEdge=824-lift*t+9*sin(t*PI)
      const tuck=smooth((p[1]-784)/46)
      p[0]=mix(p[0]+sign*wrap*(12+26*t)-tuck*sign*14,xEdge,front)
      p[1]=mix(p[1]+5-8*t,yEdge,front)
      p[2]=mix(p[2]-9+11*u+18*tuck,mix(98,z,t)+29*sin(PI*t),front)
      return p
    }
    grid(overlay,m.mantle,73,54,(u,t)=>[...yoke(u,t),u*.31+.35,1-.565*t])
    if(!leading)wire(overlay,m.thread,Array.from({length:67},(_,i)=>yoke(i/66,1)),1.6)
    wire(overlay,m.thread,Array.from({length:68},(_,i)=>yoke(1,i/67)),1.7)
    for(const t of [.48,.75,.89]){
      const p=yoke(.975,t)
      star(overlay,m.thread,p[0],p[1],p[2]+2,6,8,2)
    }
    batch(overlay)
    wind(overlay,hero,false)
  }
  insignia(g,m,hero)
  // A bias cut falls into a shallow V at the nape and a deeper one at the
  // clasp. The four ridges share a surface, with a narrow return underneath.
  const cowl=group(g,'Bias-folded indigo cowl')
  const folds=[[0,0,0],[.06,4,2],[.29,13,3],[.48,21,.5],[.55,25,-3],[.64,33,1],
    [.8,44,5],[.94,52,2],[1,53,-1],[1.05,48,-2],[1.09,40,-3]]
  function ring(a,t){
    const [v,r,f]=section(folds,t),front=(1+cos(a))*.5,back=1-front
    const bias=sin(2*a+.43)*sin(PI*v)
    const radius=55+r+3*bias
    const y=880-58*v-(36-28*v)*front**5+14*sin(a)**2*v-15*back**5*v+f+6*bias
    return [sin(a)*radius,y,cos(a)*(54+.84*r+2.7*bias+5*front)]
  }
  grid(cowl,m.indigo,128,60,(u,t)=>ring(u*tau,t),{loop:true,reverse:true})
  for(const [t,r] of [[.028,1.64],[.077,.56],[.78,.63]]){
    wire(cowl,t<.03?m.gold:m.thread,Array.from({length:112},(_,i)=>ring(i/112*tau,t)),r,8,true)
  }
  plume(cowl,m.gold,[[0,820,74,9,4],[0,803,79,20,4],[0,742,84,.1,.1]])
  plume(cowl,m.indigo,[[0,819,78,7,4],[0,803,83,16,4],[0,753,88,.1,.1]])
  gem(cowl,m,0,824,102,23,31)
  batch(cowl)
  return g
}
