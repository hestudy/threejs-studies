// Animation channels in model units, radians and seconds. +Z is forward.
// Foot heights are *tread clearance*, independent of ankle and toe angles.
import {tau,sin,cos,mix,sat,smooth} from './sculpt.js'

export const actions=['stand','walk','run','jump','crouch']
export const durations={stand:4.8,walk:1.18,run:.66,jump:1.74,crouch:3.6}
const gait=a=>a==='walk'||a==='run'
const wave=(x,a,b)=>smooth((x-a)/(b-a))
const pulse=(x,a,b,c,d)=>wave(x,a,b)*(1-wave(x,c,d))

// Nonuniform, periodic Hermite interpolation. Use the harmonic mean at
// interior knots to keep flat contacts flat and prevent negative heights.
const strideSample=new Float64Array(6)
const slope=(l,r)=>l*r<=0?0:2*l*r/(l+r)
const offsets=[['L',0],['R',.5]]
function stride(keys,u){
  let i=0
  while(keys[i+1][0]<=u)i++
  const a=keys[i],b=keys[i+1],d=b[0]-a[0],f=(u-a[0])/d
  const prev=keys[i-1]||keys.at(-2),next=keys[i+2]||keys[1]
  for(let j=1;j<a.length;j++){
    const v=a[j],delta=(b[j]-v)/d
    const left=slope((v-prev[j])/(a[0]-prev[0]+(i===0?1:0)),delta)
    const right=slope(delta,(next[j]-b[j])/(next[0]-b[0]+(i+2===keys.length?1:0)))
    strideSample[j-1]=mix(v,b[j],smooth(f))+d*f*(1-f)*((1-f)*left-f*right)
  }
  return strideSample
}
// Phase, sagittal ankle coordinate, sole clearance, instep, toe hinge,
// toe-out and knee tracking. Stance speed eases only at the two rockers.
// The returning foot is travelling backwards *before* initial contact.
const walk=[
  [0,155,0,-.255,0,.085,.087],[.065,112,0,0,0,.096,.14],
  [.18,46,0,0,0,.096,.132],[.36,-57,0,0,0,.096,.076],
  [.475,-114,0,.18,-.175,.091,.06],[.545,-145,0,.42,-.406,.08,.067],
  [.61,-171,0,.735,-.61,.065,.105],[.67,-181,26,.92,-.29,.09,.15],
  [.73,-118,57,.695,-.075,.124,.18],[.797,-11,48,.282,0,.12,.147],
  [.872,115,32,-.034,0,.081,.079],[.944,176,25,-.244,0,.068,.06],
  [1,155,0,-.255,0,.085,.087]
]
const run=[
  [0,113,0,-.052,0,.049,.058],[.055,55,0,.007,-.007,.062,.105],
  [.152,-49,0,.047,-.046,.062,.087],[.242,-141,0,.375,-.36,.048,.053],
  [.324,-217,0,.948,-.681,.028,.045],[.394,-277,86,1.24,-.25,.033,.075],
  [.466,-298,203,1.44,-.069,.084,.111],[.553,-246,255,1.46,0,.121,.14],
  [.641,-126,196,1.25,0,.089,.099],[.748,76,158,.824,0,.03,.041],
  [.831,194,122,.348,0,.019,.027],[.901,210,82,.011,0,.021,.03],
  [.959,160,27,-.093,0,.033,.039],[1,113,0,-.052,0,.049,.058]
]
// Double support is followed by a low at 12% and a single-support vault.
// Running compresses earlier in stance and unloads into an aerial arc.
const vault=[[0,543],[.23,534],[.61,558],[.8,554],[1,543]]
const spring=[[0,539],[.278,493],[.5,519],[.66,554],[.83,566],[1,539]]

// A short inspiration, a longer release and a small end-expiratory pause.
function breathing(u){
  return 2*pulse(u,0,.36,.408,.962)-1
}
function rest(u,low,p){
  const a=tau*u,s=sin(a),c=cos(a)
  const b=breathing(u),shoulders=breathing((u+.959)%1)
  const shift=.83*sin(a-.14)+.17*sin(2*a+.52)
  // The eyes find the crystal before the ribs follow. Keep a second,
  // slower sweep for the return to the horizon.
  const glance=pulse(u,.03,.2,.268,.529),away=pulse(u,.53,.741,.785,.992)
  const interest=pulse(u,.085,.263,.33,.626)
  p.x=-3+21*shift;p.y=555.5+3.65*shift**2+1.45*b;p.z=-4+4.1*c
  p.yaw=-.048-.063*shift;p.pelvisPitch=.059+.02*sin(a+.7);p.bank=.056*shift
  p.lumbar=.047-.025*b;p.waistYaw=-.046-.043*sin(a-.58);p.waistRoll=.032*sin(a-.55)
  p.lean=.04-.036*b+.011*c;p.twist=-.071+.105*interest-.04*away;p.tilt=-.055*shift+.012*c
  p.ribs=3*b;p.suspension=1.45*sin(a-.95)
  p.neckPitch=-.012-.033*shoulders+.03*interest;p.neckYaw=-.082+.19*interest-.097*away;p.neckRoll=-.03+.032*c
  p.look=-.11+.381*glance-.168*away;p.nod=-.056+.095*glance-.061*away-.034*sin(a-.62)
  p.tip=-.042-.092*interest+.054*away+.029*s
  // Right arm FK. Positive arm angles carry the elbow behind the body.
  p.arm=.19+.091*sin(a+.46);p.bend=.32+.105*sin(a-.48);p.spread=.056+.033*c
  p.sweep=-.066+.057*s;p.inward=.092+.036*c;p.wrist=.093+.107*sin(a-1.2)
  p.pronate=-.09+.112*cos(a-.85);p.deviate=.06*sin(2*a-.6);p.fingers=.145+.109*sin(a-1.49)
  p.liftR=4*shoulders-1;p.liftL=3.4*shoulders+2;p.protractR=1-4*b;p.protractL=5-3*b
  // Left wrist target in the shoulder's unrotated frame. The offset
  // elbow pole allows the lifted arm to open without breaking the grip.
  p.reach=132-12*shift;p.raise=-46+8*shoulders+8*interest;p.forward=155+12*c-8*interest
  p.elbowOut=.43-.14*shift;p.elbowBack=-.34+.105*c
  p.staff=.154+.067*sin(a-.88);p.out=.14+.044*c;p.hook=-1.27+.095*sin(a-1.28)
  p.slip=0;p.beat=0;p.fold=0
  p.zL=24;p.hL=0;p.footL=0;p.toeL=0;p.zR=-23;p.hR=0;p.footR=0;p.toeR=0;p.width=54
  p.splayL=.119;p.splayR=.157;p.trackL=.144-.045*shift;p.trackR=.162+.042*shift
  if(low){
    p.x=-6+9*shift;p.y=324+3.8*b+1.45*c;p.z=-107+4.6*sin(a-.27);p.fold=1
    p.yaw=.036+.043*c;p.pelvisPitch=.231+.026*sin(a+.6);p.bank=.024*shift
    p.zL=21;p.zR=-11;p.width=80;p.splayL=.286;p.splayR=.253;p.trackL=.293+.021*s;p.trackR=.262-.017*s
    p.footL=.111;p.toeL=-.111;p.footR=.057;p.toeR=-.057
    p.lumbar=.355-.042*b;p.waistYaw=-.012+.041*cos(a-.41);p.waistRoll=.026*sin(a-.43)
    p.lean=.436-.045*shoulders;p.twist=-.099+.148*interest-.067*away;p.tilt=-.036*shift+.026*c
    p.neckPitch=.137-.05*shoulders;p.neckYaw=-.125+.22*interest-.105*away;p.neckRoll=-.054+.039*c
    p.look=-.18+.44*glance-.193*away;p.nod=-.123+.14*glance-.068*away+.036*sin(a+.64)
    p.tip=-.119-.049*interest+.087*c
    p.arm=-.132+.077*shift;p.bend=.88+.088*sin(a-.73);p.spread=.368+.023*c
    p.sweep=-.06+.046*c;p.inward=.184+.025*s;p.wrist=.291+.107*sin(a-.96)
    p.pronate=.203+.105*c;p.deviate=.115+.058*sin(a-.34);p.fingers=.147+.078*sin(a-1.33)
    p.liftL=5+4*shoulders;p.protractR=7-2.5*b;p.protractL=10-3*b
    p.reach=188-8*shift;p.raise=-68+7*shoulders;p.forward=171+12*cos(a-.46)
    p.elbowOut=.64+.078*cos(a-.49);p.elbowBack=-.22+.08*s
    p.staff=.517+.05*sin(a-.91);p.out=.824+.024*c;p.hook=-1.345+.065*sin(a-1.2)
  }
  return p
}

function travel(u,fast,p){
  const a=tau*u,step=2*a,side=sin(a+(fast?.47:-.04))
  const [y]=stride(fast?spring:vault,(2*u)%1)
  const load=cos(step-(fast?1.75:1.445))
  const drive=sin(step-(fast?1.88:2.47))
  const pelvis=cos(a+(fast?.83:.16)),thorax=cos(a+(fast?.49:-.177))
  const swing=a+(fast?.618:-.08),front=cos(swing),forearm=cos(swing-.478)
  const carry=cos(swing-.27),weight=cos(step-(fast?2.48:2.12))
  p.x=(fast?10:19)*side;p.y=y;p.z=fast?-10+4*drive:-2+2*drive;p.width=fast?36:42
  p.yaw=-(fast?.219:.138)*pelvis;p.bank=(fast?.059:.053)*sin(a+(fast?.734:.388))
  p.pelvisPitch=fast?.143+.042*drive:.064+.024*load
  p.lumbar=fast?.247+.047*sin(step-2.32):.081+.026*cos(step-1.91)
  p.waistYaw=-(fast?.109:.065)*cos(a+(fast?.542:-.08));p.waistRoll=(fast?.029:.035)*side
  p.lean=fast?.328+.051*sin(step-2.72):.081+.025*cos(step-2.38)
  p.twist=(fast?.237:.149)*thorax;p.tilt=-(fast?.067:.043)*sin(a+.065)
  p.ribs=(fast?4.7:2.8)*cos(step-(fast?2.12:1.82))
  p.suspension=(fast?5.5:3.1)*cos(step-(fast?2.57:2.05))
  p.neckPitch=fast?.178+.021*sin(step-3.17):.035+.021*cos(step-2.88)
  p.neckYaw=-.045+(fast?.114:.075)*cos(a+(fast?.13:-.53));p.neckRoll=-.023*sin(a-.38)
  p.look=-.061-.041*cos(a-.57);p.nod=(fast?.044:-.045)+.016*sin(step-3.42);p.tip=-.024+.018*cos(a-.78)
  p.arm=fast?.589-.864*front+.055*sin(2*swing):.151-.556*front+.032*sin(2*swing)
  p.bend=fast?1.435+.354*forearm-.105*sin(swing):.392+.164*forearm-.061*sin(swing)
  p.spread=fast?.405+.051*sin(swing)-.053*front:.145+.036*sin(swing)
  p.sweep=(fast?.109:.101)*thorax
  p.inward=fast?.109+.096*forearm:.122+.081*forearm
  p.wrist=(fast?.016:.048)+.165*sin(swing-.94);p.pronate=-.059+.137*cos(swing-.89)
  p.deviate=.056+.083*sin(2*swing-1.14);p.fingers=(fast?.421:.106)+.117*cos(swing-1.24)
  p.liftR=(fast?6:3)*front-3*weight;p.liftL=3-(fast?6:3)*carry-3.5*weight
  p.protractR=(fast?11:7)*front;p.protractL=5-(fast?10:6)*carry
  p.reach=fast?173+18*carry:139+13*carry
  p.raise=fast?-29-38*carry-13*weight:-32-13*carry-7*weight
  p.forward=fast?165-57*carry:166-48*carry
  p.elbowOut=(fast?.58:.45)+.195*sin(swing-.4);p.elbowBack=-.33-.21*carry
  p.staff=fast?.354-.122*cos(swing-.905)+.046*weight:.296-.109*cos(swing-.734)+.03*weight
  p.out=fast?.429+.035*sin(swing-.79):.265+.059*cos(swing-.89)
  p.hook=(fast?-1.416:-1.253)+.139*sin(swing-.671)
  p.slip=fast?1:.28;p.beat=sin(a-.51);p.fold=0
  for(const [id,offset] of offsets){
    const [z,h,foot,toe,splay,track]=stride(fast?run:walk,(u+offset)%1)
    p['z'+id]=z;p['h'+id]=h;p['foot'+id]=foot;p['toe'+id]=toe
    p['splay'+id]=splay;p['track'+id]=track
  }
  return p
}

// Match the velocity of the ballistic arc at toe release and touchdown.
// Traversed backwards, the same Hermite segment brakes the falling mass.
const release=.223,touch=.737,height=428
function thrust(t,base,top,duration){
  return mix(base,top,smooth(t))-4*height*duration/(touch-release)*t*t*(1-t)
}
function jump(u,p){
  rest(0,false,p)
  const air=sat((u-release)/(touch-release)),flight=4*air*(1-air)
  const gather=pulse(u,0,.128,.128,release),land=pulse(u,touch,.807,.807,.988)
  const compress=gather+land
  const hip=pulse(u,0,.111,.121,.231)+pulse(u,.706,.795,.795,.961)
  const lumbar=pulse(u,.018,.13,.13,.25)+pulse(u,.724,.807,.807,.976)
  const bow=pulse(u,.027,.138,.138,.268)+pulse(u,.736,.815,.815,.979)
  const prep=pulse(u,.002,.119,.13,.218),lift=pulse(u,.122,.278,.305,.617)
  const open=pulse(u,.2,.384,.486,.72),reach=pulse(u,.146,.318,.377,.755)
  const tuck=pulse(u,release,.425,.45,touch),trail=pulse(u,release,.383,.513,touch)
  const toe=pulse(u,.169,.23,.243,.351),catchToe=pulse(u,.602,.722,.735,.786)
  const sweep=pulse(u,.123,.269,.29,.483),float=pulse(u,.293,.53,.567,.769)
  const brake=pulse(u,.606,.738,.753,.877),settle=pulse(u,.733,.807,.807,.966)
  const nod=pulse(u,.74,.812,.818,.953),lag=pulse(u,.75,.817,.821,.97)
  const rebound=pulse(u,.824,.929,.929,1)
  const chin=pulse(u,.031,.156,.223,.524),spot=pulse(u,.412,.676,.713,.812)
  const base=p.y
  if(u<.128)p.y=mix(base,409,wave(u,0,.128))
  else if(u<release)p.y=thrust((u-.128)/(release-.128),409,596,release-.128)
  else if(u<touch)p.y=mix(596,583,air)+height*flight
  else if(u<.807)p.y=thrust((.807-u)/(.807-touch),408,583,.807-touch)
  else p.y=mix(408,base,wave(u,.807,.982))+5*rebound

  p.x+=9*open-6*compress
  p.z+=-85*compress+16*open
  p.pelvisPitch+=.235*hip-.127*open-.045*lift
  p.yaw+=-.221*open+.051*compress
  p.bank+=.054*tuck-.028*land
  p.width+=-13*open+5*compress
  p.trackL+=.164*compress-.092*open
  p.trackR+=.149*compress-.08*open
  p.splayL+=.078*compress-.091*open
  p.splayR+=.072*compress-.057*open
  p.zL+=128*tuck+19*catchToe
  p.zR-=187*trail+12*catchToe
  p.hL=height*flight+224*tuck
  p.hR=height*flight+40*trail
  p.footL=.725*toe+.414*tuck+.535*catchToe
  p.footR=.758*toe+.985*trail+.586*catchToe
  p.toeL=-.558*toe-.403*catchToe
  p.toeR=-.535*toe-.429*catchToe
  p.fold=.65*compress
  p.lumbar+=.323*lumbar-.132*open
  p.waistYaw-=.133*open
  p.waistRoll+=.041*reach
  p.lean+=.426*bow-.175*open-.059*rebound
  p.twist+=.17*sweep-.213*float
  p.tilt-=.105*reach-.044*land
  p.ribs+=6*lift+4*open-4*settle
  p.suspension+=3*lift-5*nod
  p.neckPitch+=.153*bow-.135*chin+.074*spot
  p.neckYaw+=.083*lift-.129*float
  p.neckRoll-=.048*reach
  p.look+=.112*lift-.104*float+.061*spot
  p.nod+=-.212*chin+.161*spot+.251*nod-.067*rebound
  p.tip-=.065*open-.042*spot

  p.arm+=.824*prep-1.708*sweep+.549*float-.749*brake+.153*lag
  p.bend+=.061*prep+.269*sweep-.169*float+.252*settle
  p.spread+=.329*prep+.43*sweep+.851*float+.521*brake+.251*settle
  p.inward+=.134*sweep-.095*float
  p.sweep+=-.245*sweep-.202*float
  p.wrist+=-.173*prep+.173*lift-.184*float+.254*lag-.117*rebound
  p.pronate+=.185*lift+.383*float-.146*settle
  p.deviate+=.112*sweep-.194*float+.121*settle
  p.fingers+=.111*prep-.316*reach-.147*float+.147*lag
  p.liftR+=14*lift+6*float-8*lag
  p.protractR+=-9*prep+14*sweep-7*float+9*brake
  p.liftL+=17*reach-9*settle
  p.protractL+=-6*prep+12*reach+8*settle
  p.reach+=42*compress+22*open+24*brake
  p.raise+=-25*prep+143*reach+46*lift-46*lag+23*rebound
  p.forward+=-65*prep+77*lift+49*open+65*brake+21*lag
  p.elbowOut+=.23*lift+.16*brake
  p.elbowBack+=.194*open-.152*settle
  p.staff+=.432*gather+.281*lift+.067*open+.216*brake+.366*lag
  p.out+=.46*gather+.214*lift+.124*open+.17*brake+.47*lag
  p.hook+=.177*lift+.107*float-.131*settle
  return p
}
function pose(action,u,p){
  if(gait(action))return travel(u,action==='run',p)
  if(action==='jump')return jump(u,p)
  return rest(u,action==='crouch',p)
}

// The feet and pelvis transfer weight together. The ribs, hands and gaze
// each finish a little later. Never interpolate bone matrices or IK results.
const delay={}
for(const k of ['lumbar','waistRoll','waistYaw','lean','twist','tilt','ribs','arm','spread','sweep','liftL','liftR','protractL','protractR'])delay[k]=.09
for(const k of ['bend','inward','elbowOut','elbowBack','reach','raise','forward','neckPitch','neckYaw','neckRoll','suspension'])delay[k]=.155
for(const k of ['staff','out','hook','wrist','pronate','deviate','fingers','look','nod','tip'])delay[k]=.212

export class Locomotion {
  constructor(action='stand'){
    this.action=actions.includes(action)?action:'stand'
    this.phase=0
    // Alternate two pose buffers. Only an interrupted cross-fade needs
    // persistent snapshots of the previous channel values.
    this.value=pose(this.action,0,{})
    this.spare={}
    this.outgoing={}
  }
  play(action){
    if(!actions.includes(action)||this.action===action)return
    const from=this.action
    // Finish the airborne trajectory even if another button is pressed.
    // Retargeting again in flight must not throw away this momentum.
    const airborne=from==='jump'&&this.phase>=release&&this.phase<touch
    const pending=this.fade?.wait>0
    const cycle=!pending&&gait(from)&&gait(action)
    const wait=airborne?(touch-this.phase)*durations.jump:pending?this.fade.wait:0
    const length=action==='jump'?.22:action==='crouch'?(wait?.38:.64):from==='crouch'?.54:cycle?.35:.412
    // If a switch interrupts an earlier blend, coast from the last two
    // actual samples instead of snapping to the outgoing clip's phase.
    const coast=!wait&&(this.fade||(from==='jump'&&this.phase<release))
    this.fade={from:pending?'jump':from,u:pending?this.fade.u:this.phase,cycle,t:0,length,wait,
      held:coast?{...this.value}:null,previous:coast&&this.previous?{...this.previous}:null,dt:this.dt}
    if(!cycle)this.phase=0
    this.action=action
  }
  step(dt){
    const f=this.fade,action=this.action
    const out=dt>0?this.spare:this.value
    if(dt>0){this.spare=this.previous=this.value;this.dt=dt}
    if(f?.wait>0){
      const airborne=Math.min(f.wait,dt)
      f.wait-=airborne
      f.u+=airborne/durations.jump
      dt-=airborne
      if(dt<=0)return this.value=jump(f.u,out)
    }
    let rate=1/durations[action]
    if(f?.cycle)rate=mix(1/durations[f.from],rate,smooth((f.t+.5*dt)/f.length))
    this.phase=(this.phase+dt*rate)%1
    const next=pose(action,this.phase,out)
    if(f){
      f.u=f.cycle?this.phase:f.from==='jump'?Math.min(1,f.u+dt/durations.jump):(f.u+dt/durations[f.from])%1
      const src=f.held||pose(f.from,f.u,this.outgoing),t=(f.t+=dt)/f.length
      const drift=f.held&&f.previous ? .048*(1-Math.exp(-f.t/.048))/f.dt:0
      for(const k in next){
        const lag=delay[k]||0
        const v=drift?src[k]+(src[k]-f.previous[k])*drift:src[k]
        next[k]=mix(v,next[k],wave(t,lag,.827+.816*lag))
      }
      next.hL=Math.max(0,next.hL);next.hR=Math.max(0,next.hR)
      next.slip=sat(next.slip);next.fold=sat(next.fold)
      if(t>=1)this.fade=null
    }
    return this.value=next
  }
}
