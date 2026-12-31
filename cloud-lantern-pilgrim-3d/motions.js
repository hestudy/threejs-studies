// Animation channels in model units, radians and seconds. +Z is forward.
// Foot heights are *tread clearance*, independent of ankle and toe angles.
import {tau,sin,cos,mix,sat,smooth} from './sculpt.js'

export const actions=['stand','walk','run','jump','crouch','swing']
export const durations={stand:4.8,walk:1.18,run:.66,jump:1.74,crouch:3.6,swing:4.0}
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
// Seconds on one continuous timeline. A player can release at either
// arrest, while the studio follows the complete phrase without blending:
// 1) Two-handed L->R sweep + momentum 360° clockwise spin (0..1.12s)
// 2) Two-handed R->L reverse sweep + momentum 360° counter-clockwise spin (1.12..2.24s)
// 3) Diagonal upward scoop over crown -> ballistic leap -> vertical smash (2.24..4.00s)
export const combo={sweep:1.12,cleave:2.24,release:2.58,touch:3.28,land:3.44,height:343,extension:578}
const recoverAt=[0,.98,2.10,3.60]
export function slamFlight(t){
  const a=sat((t-combo.release)/(combo.touch-combo.release))
  return 4*combo.height*a*(1-a) // 0.70 s at 9.8 m/s², 1.75 mm per unit
}

// Time, frontal roll, depth tilt, palm bearing, slide down the shaft.
// Both hands stay on the walnut track across all three stages, dynamically
// opening and narrowing grip spacing ("活把") between power sweeps and spins.
const sequence=keys=>keys.map(([time,...values])=>[time/durations.swing,...values])
const weapon=sequence([
  [0,.18,.10,-1.36,0],
  [.08,-.96,.24,-1.44,255],
  [.16,-2.36,.64,-1.66,492],
  [.38,-2.06,.68,-1.62,488],
  [.45,-1.45,1.16,-1.55,463],
  [.51,0,1.35,-1.58,466],
  [.58,1.06,1.08,-1.58,456],
  [.65,1.14,.54,-1.50,440],
  [.73,1.12,.44,-1.48,422],
  [.79,1.02,.66,-1.45,368],
  [.97,1.10,.52,-1.48,398],
  [1.12,1.14,.48,-1.48,420],
  [1.20,1.22,1.12,-1.53,452],
  [1.26,0,1.38,-1.56,466],
  [1.31,-1.42,1.18,-1.54,463],
  [1.37,-1.60,.58,-1.52,456],
  [1.47,-1.60,-.08,-1.46,438],
  [1.76,-1.18,-.08,-1.46,374],
  [2.02,-.96,-.04,-1.50,412],
  [2.24,-.78,.28,-1.56,448],
  [2.38,-.64,.88,-1.68,488],
  [2.50,-.18,.30,-1.64,496],
  [2.60,.28,-.38,-1.52,464],
  [2.74,.74,-.68,-1.50,452],
  [2.86,1.01,-.74,-1.50,451],
  [2.99,1.04,-.77,-1.50,451],
  [3.05,.71,-.80,-1.61,454],
  [3.12,.10,-.21,-1.49,480],
  [3.18,-.64,.76,-1.61,505],
  [3.24,-1.57,1.14,-1.56,510],
  [3.31,-2.56,.74,-1.74,510],
  [3.39,-2.56,.75,-1.74,510],
  [3.48,-2.52,.76,-1.74,510],
  [3.58,-2.16,.86,-1.68,512],
  [3.66,-1.75,.85,-1.64,510],
  [3.76,-.94,.48,-1.55,358],
  [3.88,-.12,.07,-1.41,168],
  [4.0,.18,.10,-1.36,0]
])
// Two-handed front grip center relative to the shoulder girdle midpoint.
// Upright chest-front clasp first ("合把"), then sweeps L->R into clockwise spin,
// rebounds R->L into counter-clockwise spin, and scoops upward into the leap smash.
const pair=sequence([
  [0,118,-92,272],
  [.16,138,-114,300],
  [.38,112,-104,304],
  [.45,64,-82,278],
  [.51,20,-80,280],
  [.58,2,-76,270],
  [.65,-22,-72,258],
  [.77,-32,-32,258],
  [.96,-34,-64,254],
  [1.12,-36,-72,252],
  [1.22,-22,-80,266],
  [1.30,24,-84,278],
  [1.38,98,-80,264],
  [1.49,132,-72,236],
  [1.76,118,-30,242],
  [2.02,114,-68,256],
  [2.24,104,-96,288],
  [2.38,102,-32,332],
  [2.50,90,118,346],
  [2.60,64,242,226],
  [2.74,18,309,46],
  [2.86,-20,312,-75],
  [2.99,-22,312,-78],
  [3.05,7,304,-10],
  [3.12,36,279,168],
  [3.18,109,149,311],
  [3.24,116,12,347],
  [3.31,94,-122,319],
  [3.44,94,-104,319],
  [3.52,99,-89,326],
  [3.68,155,20,336],
  [4.0,118,-92,272]
])
// Left wrist unguided fallback & clavicle/elbow pole trajectory (tracks pair
// smoothly so entering, exiting or cancelling mid-combo never snaps IK).
const fist=sequence([
  [0,132,-54,167,.43,0],
  [.15,212,-112,294,.70,-4],
  [.26,204,-96,288,.74,-2],
  [.37,112,-66,268,.78,3],
  [.52,12,-58,224,.72,-2],
  [.72,26,-18,242,.74,10],
  [.94,14,-48,230,.72,2],
  [1.12,8,-58,222,.72,-3],
  [1.31,116,-66,268,.78,4],
  [1.50,202,-52,224,.76,6],
  [1.76,178,-14,244,.76,12],
  [2.02,182,-50,238,.74,4],
  [2.24,168,-78,248,.80,-2],
  [2.38,142,-16,282,.88,8],
  [2.58,84,158,216,1.00,21],
  [2.86,60,270,45,1.28,39],
  [3.01,60,255,65,1.28,38],
  [3.18,76,162,218,1.00,21],
  [3.30,105,-96,254,.88,-8],
  [3.44,110,-86,256,.85,-12],
  [3.56,121,-60,254,.78,-5],
  [3.76,126,56,258,.61,9],
  [4.0,132,-54,167,.43,0]
])

// Proximal-to-distal spinal torsion: heel drive leads hips, waist, thorax, and arms.
// Stage 1 coils Left (+) and whips Right (-) into the clockwise spin;
// Stage 2 rebounds from the Right coil (-) and whips Left (+) into the CCW spin;
// Stage 3 uncoils upward into the full-moon arch and snaps down through impact.
function torque(t){
  return .46*pulse(t,0,.18,.21,.34)-.58*pulse(t,.22,.44,.56,1.20)
    +.62*pulse(t,1.10,1.36,1.52,2.14)-.26*pulse(t,2.08,2.24,2.30,2.50)
    +.18*pulse(t,2.44,2.80,2.98,3.22)-.22*pulse(t,3.04,3.30,3.46,3.84)
}
function swing(u,p){
  rest(0,false,p)
  const t=u*durations.swing
  const [roll,depth,bearing,slide]=stride(weapon,u)
  const [reach,raise,forward,elbow,lift]=stride(fist,u)
  const [gx,gy,gz]=stride(pair,u)
  // Left hand lowers the staff into the horizontal left-flank chamber first
  // (0..0.16s), then the right palm cups onto the horizontal rear grip (0.13..0.29s).
  p.twoHand=pulse(t,.15,.41,3.48,3.75)
  p.guide=pulse(t,.03,.16,3.52,3.72)
  p.charge=pulse(t,2.47,2.77,3.02,3.30)
  // Dynamic "活把" live-grip spacing: widen on open horizontal sweep power arcs
  // for lever torque, narrow during 360° spins & overhead smash to reduce inertia.
  p.spacing=78+46*pulse(t,.36,.44,.52,.64)+50*pulse(t,1.22,1.35,1.47,1.65)
    +8*pulse(t,.60,.74,1.90,2.20)
  p.gripX=gx;p.gripY=gy;p.gripZ=gz

  // Full-body 360° spins: Stage 1 spins -2π (clockwise right-spin),
  // Stage 2 spins +2π (counter-clockwise left-spin) cleanly back to 0.
  const spinR=.72*wave(t,.38,1.02)+.28*wave(t,.46,1.09)
  const spinL=.72*wave(t,1.38,2.08)+.28*wave(t,1.46,2.18)
  p.turn=tau*(spinL-spinR)

  const ready=pulse(t,0,.09,3.80,4.0)
  const clasp=bell(t,.06,.22,.40)
  const load1=bell(t,.10,.32,.48),sweep1=pulse(t,.34,.49,.58,.74),spin1=bell(t,.54,.79,1.07)
  const arrest1=bell(t,.92,1.12,1.28)
  const sweep2=pulse(t,1.12,1.31,1.43,1.64),spin2=bell(t,1.44,1.76,2.10)
  const gather=bell(t,2.04,2.36,2.58)
  const hang=pulse(t,2.63,2.83,3.00,3.12),arch=pulse(t,2.46,2.80,2.97,3.17)
  const smash=pulse(t,3.00,3.28,3.49,3.80),sink=bell(t,3.28,3.44,3.78)
  const guard=bell(t,3.48,3.75,4.0)

  p.out=mix(p.out,roll,ready);p.staff=mix(p.staff,depth,ready)
  // Compensate ZXY front-pass roll singularity across the FULL L->R and R->L
  // horizontal crossings so both forearms roll progressively without spikes.
  const rollLR=mix(-1.62,1.16,wave(t,.38,.62))
  const rollRL=mix(1.14,-1.60,wave(t,1.13,1.46))
  p.hook=mix(p.hook,bearing,ready)
    +(rollLR-roll)*pulse(t,.33,.38,.62,.68)
    +(rollRL-roll)*pulse(t,1.08,1.13,1.46,1.52)
  p.slide=slide
  p.reach=mix(p.reach,reach,ready);p.raise=mix(p.raise,raise,ready);p.forward=mix(p.forward,forward,ready)
  p.elbowOut=mix(p.elbowOut,elbow,ready);p.elbowBack+=-.14*ready+.69*p.charge
  p.liftL+=lift+35*p.charge+13*hang;p.protractL+=14*sweep1+15*sweep2+16*smash
  p.strike=1.08*bell(t,.30,.42,.58)+.36*spin1+1.12*bell(t,1.18,1.30,1.49)+.36*spin2+1.42*bell(t,3.20,3.31,3.54)

  // Martial footwork:
  // Stage 1: step wide into L->R bow/horse sweep -> pivot on R ball while L sweeps around -> plant L & step R to anchor.
  // Stage 2: rebound R->L sweep -> pivot on L ball while R sweeps around -> plant R & draw L into coiled jump gather.
  // Stage 3: triple-extension leap -> mid-air knee tuck & trailing leg -> staggered split touchdown -> collect step.
  const wide1=pulse(t,.08,.26,.52,.74),wide2=pulse(t,.96,1.24,1.76,2.04)
  const stepIn1=bell(t,.06,.17,.29),spinStepL1=bell(t,.48,.62,.76),spinStepR1=bell(t,.77,.89,1.01)
  const spinStepR2=bell(t,1.48,1.63,1.78),spinStepL2=bell(t,1.79,1.92,2.06)
  const pull=bell(t,2.14,2.24,2.36)
  const tuck=bell(t,2.58,2.90,3.28),trail=pulse(t,2.58,2.81,2.95,3.35)
  const split=pulse(t,2.95,3.27,3.64,3.88),collect=bell(t,3.63,3.75,3.89)
  const push=bell(t,2.48,2.59,2.76),catchToe=pulse(t,3.06,3.26,3.29,3.41)
  const flight=slamFlight(t)

  // Strictly disjoint grounded pivot & cross-steps in Stages 1 & 2 (min(hL, hR) === 0 always when grounded)
  p.hL=46*stepIn1+52*spinStepL1+48*spinStepL2+34*pull+flight+180*tuck+47*collect
  p.hR=44*spinStepR1+52*spinStepR2+flight+76*trail+32*bell(t,3.09,3.28,3.36)
  p.zL+=78*wide1+64*wide2+145*tuck+105*split
  p.zR+=-28*wide1-34*wide2-182*trail
  p.stepX=56*wide1+48*wide2+52*split
  p.footL=.26*stepIn1+.24*spinStepL1+.26*spinStepR2+.22*spinStepL2+.18*pull+.72*push+.42*tuck+.61*catchToe+.32*collect
  p.footR=.20*sweep1+.28*spinStepL1+.22*spinStepR1+.20*sweep2+.24*spinStepR2+.76*push+1.05*trail+.66*catchToe
  p.toeL=-.24*spinStepR2-.56*push-.49*catchToe
  p.toeR=-.18*sweep1-.24*spinStepL1-.18*sweep2-.56*push-.47*catchToe
  p.splayL+=.22*wide1+.20*wide2+.18*split
  p.splayR+=.16*wide1+.22*wide2
  p.trackL+=.18*wide1+.18*wide2+.21*split+.11*gather
  p.trackR+=.16*wide1+.18*wide2+.13*gather+.10*sink
  p.x+=-26*load1+36*sweep1-28*arrest1-36*sweep2+18*spin2-14*gather+24*split
  p.z+=-24*load1+38*sweep1+12*spin1-18*arrest1+38*sweep2+12*spin2-68*gather+29*smash-65*sink
  p.fold=.18*sweep1+.18*arrest1+.20*sweep2+.56*gather+.61*sink

  // Breathing elevation rhythm ("沉扫 -> 轻旋 -> 沉蓄") in Stages 1 & 2,
  // then velocity-matched free-flight parabola in Stage 3.
  const {release,touch,land}=combo
  const speed=4*combo.height/(touch-release)
  if(t<2.38){
    const stanceY=p.y-46*load1-96*sweep1-42*spin1-92*arrest1-98*sweep2-40*spin2
    p.y=mix(stanceY,381,gather)
  }else if(t<release){
    const x=(t-2.38)/(release-2.38)
    p.y=mix(381,combo.extension,smooth(x))-speed*(release-2.38)*x*x*(1-x)
  }else if(t<touch)p.y=combo.extension+flight
  else if(t<land){
    const x=(land-t)/(land-touch)
    p.y=mix(368,combo.extension,smooth(x))-speed*(land-touch)*x*x*(1-x)
  }else p.y=mix(368,p.y,wave(t,land,3.92))

  p.yaw+=.58*ready*torque(t+.042);p.waistYaw+=.78*ready*torque(t+.012);p.twist+=torque(t-.032)
  p.neckYaw+=.58*ready*torque(t+.030);p.look+=.40*ready*torque(t+.062)
  p.pelvisPitch+=.085*sweep1+.04*spin1+.08*arrest1+.088*sweep2+.04*spin2+.21*gather-.14*arch+.18*smash+.07*sink
  p.lumbar+=.14*sweep1+.05*spin1+.11*arrest1+.14*sweep2+.05*spin2+.28*gather-.24*arch+.32*smash+.09*sink
  p.lean+=.09*load1+.18*sweep1+.07*spin1+.14*arrest1+.19*sweep2+.07*spin2+.34*gather-.40*arch+.43*smash+.084*sink
  p.neckPitch+=.06*sweep1+.05*arrest1+.06*sweep2+.08*gather-.09*arch+.21*smash
  p.nod+=.05*sweep1+.05*sweep2+.16*arch+.23*smash+.10*sink
  p.tip+=-.08*load1+.11*sweep1+.06*spin1-.10*sweep2-.06*spin2-.05*arch+.09*smash
  p.bank+=-.06*load1+.08*sweep1+.05*spin1-.08*sweep2-.05*spin2-.074*arch+.085*split
  p.tilt+=-.10*load1+.12*sweep1+.06*spin1-.12*sweep2-.06*spin2-.04*arch+.035*smash
  p.ribs+=3*spin1+3*spin2+7*arch-5*sink;p.suspension+=3*spin1+3*spin2+5*arch-5*sink

  // Right arm unguided FK fallback stays moderately abducted below the cape
  // shoulder seam while out ≈ -2.06 tilts the butt upward clear of the wrist.
  p.arm+=-.42*ready+.16*clasp-.28*load1-.24*sweep1-.22*arrest1-.26*sweep2+.32*gather-.73*arch-.12*smash-.47*guard
  p.bend+=.40*ready+.06*clasp+.20*load1+.12*sweep1+.18*arrest1+.14*sweep2-.19*arch-.36*smash
  p.spread+=.35*ready+.44*clasp+.52*load1+.58*sweep1+.56*arrest1+.56*sweep2+.68*arch+.91*smash
  p.sweep+=-.14*clasp+.10*load1-.14*sweep1+.12*sweep2+.13*smash
  p.inward+=.14*ready+.16*load1-.18*smash
  p.wrist+=.18*ready+.30*sweep1+.30*sweep2+.41*smash+.22*guard
  p.pronate+=.22*ready+.22*sweep1+.22*sweep2+.32*smash;p.deviate+=.18*guard
  p.fingers+=.14*load1+.10*gather-.12*arch-.06*smash
  p.liftR+=5*load1+7*sweep1+7*sweep2+70*arch+13*hang+6*smash
  p.protractR+=9*load1+10*sweep1+10*sweep2+21*arch+18*smash
  p.slip=.28*ready+.62*sweep1+.56*spin1+.64*sweep2+.56*spin2+.73*arch+.70*smash
  p.beat=ready*sin(tau*3*u)
  return p
}

function pose(action,u,p){
  p.slide=0;p.strike=0;p.stepX=0;p.turn=0;p.spacing=78
  p.twoHand=0;p.charge=0;p.guide=0
  // During a cancelled gather the guide fades while still out in front.
  p.gripX=142;p.gripY=-82;p.gripZ=226
  if(gait(action))return travel(u,action==='run',p)
  if(action==='jump')return jump(u,p)
  if(action==='swing')return swing(u,p)
  return rest(u,action==='crouch',p)
}

// Biomechanical kinematic chain tiers & context-sensitive causal lead-lag.
// Proximal-to-distal propagation changes direction depending on whether a
// transition is top-down (gaze/lean-led initiation), bottom-up (ground-reaction
// braking & landing impact), or tight whole-body explosive preload (takeoff).
const tier={}
for(const k of ['lumbar','waistRoll','waistYaw','lean','twist','tilt','ribs','liftL','liftR','protractL','protractR'])tier[k]=1
for(const k of ['arm','spread','sweep','bend','inward','reach','raise','forward','twoHand','guide','charge','spacing','gripX','gripY','gripZ','elbowOut','elbowBack','neckPitch','neckYaw','neckRoll','suspension'])tier[k]=2
for(const k of ['staff','out','hook','slide','wrist','pronate','deviate','fingers','look','nod','tip'])tier[k]=3

const linearSpan=new Set([
  'slide','spacing','stepX','gripX','gripY','gripZ','x','y','z','zL','zR','hL','hR','width','reach','raise','forward',
  'ribs','suspension','liftL','liftR','protractL','protractR'
])
const gazeSet=new Set(['look','nod','neckPitch','neckYaw'])
const postureLeadSet=new Set(['lean','lumbar','pelvisPitch'])
const staffBraceSet=new Set(['out','staff','reach'])
const sprintPumpSet=new Set(['lean','lumbar','pelvisPitch','arm','bend'])

const bell=(x,a,p,b)=>pulse(x,a,p,p,b)

function channelLag(k,kind){
  const tr=tier[k]||0
  if(kind==='takeoff')return tr===0||sprintPumpSet.has(k)||k==='spread'?0:tr===3?.068:.034
  if(kind==='martial'){
    if(gazeSet.has(k))return 0
    if(postureLeadSet.has(k))return .016
    return [0.024,0.052,0.092,0.145][tr]
  }
  if(kind==='initiate'){
    if(gazeSet.has(k))return 0
    if(postureLeadSet.has(k))return .018
    return [0.036,0.062,0.105,0.175][tr]
  }
  if(kind==='upshift'){
    if(sprintPumpSet.has(k))return 0
    if(gazeSet.has(k))return .02
    return [0,0.052,0.095,0.155][tr]
  }
  if(kind==='descend'){
    if(postureLeadSet.has(k)||k==='nod'||k==='look')return 0
    if(staffBraceSet.has(k))return .028
    return [0.03,0.072,0.125,0.185][tr]
  }
  if(kind==='ascend'){
    if(k==='z'||k==='pelvisPitch')return 0
    return [0.038,0.112,0.162,0.212][tr]
  }
  if(kind==='land')return [0,0.082,0.142,0.202][tr]
  // 'downshift' and 'stop': bottom-up ground braking with distal whip follow-through
  return [0,0.088,0.154,0.214][tr]
}

function transitionKind(from,to){
  if(to==='jump')return 'takeoff'
  if(from==='jump')return 'land'
  if(to==='swing')return 'martial'
  if(from==='swing')return gait(to)?'initiate':to==='crouch'?'descend':'recover'
  if(gait(from)&&gait(to))return to==='run'?'upshift':'downshift'
  if(!gait(from)&&gait(to))return 'initiate'
  if(gait(from)&&!gait(to))return 'stop'
  return to==='crouch'?'descend':'ascend'
}

function transitionLength(from,to,wait){
  if(to==='jump')return from==='crouch'?.23:from==='run'?.20:.21
  if(from==='jump'){
    if(to==='crouch')return wait?.38:.46
    if(to==='run')return .32
    if(to==='walk')return .38
    if(to==='swing')return wait?.32:.36
    return .44
  }
  if(to==='swing')return from==='crouch'?.26:gait(from)?.21:.16
  if(from==='swing')return to==='crouch'?.48:gait(to)?.36:.42
  if(from==='walk'&&to==='run')return .36
  if(from==='run'&&to==='walk')return .42
  if(!gait(from)&&gait(to)){
    if(from==='crouch')return to==='run'?.44:.52
    return to==='run'?.36:.42
  }
  if(gait(from)&&!gait(to)){
    if(to==='crouch')return from==='run'?.54:.56
    return from==='run'?.52:.44
  }
  return to==='crouch'?.62:.56
}

// Quintic C2 inertialization velocity decay: zero value at tau=0 and tau=1,
// exact unit slope d/dtau = 1 at tau=0, and zero 1st & 2nd derivatives at tau=1.
function inertialDecay(tau){
  if(tau<=0||tau>=1)return 0
  const s=1-tau
  return s*s*s*tau*(1+3*tau)
}

function copyPose(dst,src){
  for(const k in src)dst[k]=src[k]
  return dst
}

export class Locomotion {
  constructor(action='stand'){
    this.action=actions.includes(action)?action:'stand'
    this.limit=3
    this.phase=0
    this.turnBase=0
    // Alternate two pose buffers with zero per-tick allocations. Track exact
    // instantaneous channel velocities so any transition or rapid interruption
    // preserves C1 position and velocity continuity across the pose channels.
    this.value=pose(this.action,0,{})
    this.spare=pose(this.action,0,{})
    this.outgoing=pose(this.action,0,{})
    this.held=pose(this.action,0,{})
    this.velocity={}
    this.inertVel={}
    for(const k in this.value){
      this.velocity[k]=0
      this.inertVel[k]=0
    }
    this.dt=1/60
    this.fade=null
    this._fade={}
  }
  get swingTime(){return this.phase*durations.swing}
  get stage(){
    if(this.action!=='swing')return 0
    const t=this.swingTime+1e-8
    return Math.min(this.limit,t<combo.sweep?1:t<combo.cleave?2:3)
  }
  get canRecover(){
    if(!this.stage)return true
    return this.stage===this.limit&&this.swingTime>=recoverAt[this.stage]
  }
  // One buffered continuation per strike. The studio calls play directly.
  attack(){
    if(!this.stage){
      this.play('swing')
      this.limit=1
    }else this.limit=Math.min(3,this.stage+1)
  }
  play(action){
    if(!actions.includes(action)||this.action===action)return
    const prevFade=this.fade
    const pending=prevFade?.wait>0
    // Resuming the original action while a retarget waits in flight
    // cancels the pending landing switch without disturbing the ballistic arc.
    if(pending&&action===prevFade.from){
      this.phase=prevFade.u
      this.turnBase=prevFade.fromTurnBase??this.turnBase
      this.fade=null
      this.action=action
      return
    }
    const from=pending?prevFade.from:this.action
    const uFrom=pending?prevFade.u:this.phase
    const prevTurnBase=pending?(prevFade.fromTurnBase??this.turnBase):this.turnBase
    // Finish the airborne trajectory even if another button is pressed.
    // Retargeting again in flight must not throw away this momentum.
    const airborne=!pending&&from==='jump'&&this.phase>=release&&this.phase<touch
    const slam=from==='swing'&&this.swingTime>=combo.release-1e-8&&this.swingTime<combo.land
    const wait=pending?prevFade.wait:airborne?(touch-this.phase)*durations.jump:slam?combo.land-this.swingTime:0
    const cycle=!pending&&!wait&&gait(from)&&gait(action)
    const kind=transitionKind(from,action)
    const length=transitionLength(from,action,wait>0)
    // If a switch interrupts an earlier ground blend (or aborts a pre-takeoff
    // jump gather), capture exact live pose + C1 channel velocities.
    const coast=!wait&&(from==='swing'||Boolean(prevFade)||(from==='jump'&&this.phase<release))
    const curr=this.value
    if(coast){
      copyPose(this.held,curr)
      for(const k in curr)this.inertVel[k]=this.velocity[k]||0
      // Anchor target heading to the nearest full 2π revolution along current
      // spin momentum so ending/cancelling a 360° spin never unwinds backwards.
      const coastTurn=curr.turn+(this.velocity.turn||0)*Math.min(.14,length*.28)
      this.turnBase=Math.round(coastTurn/tau)*tau
    }else if(from==='swing'){
      this.turnBase=prevTurnBase
    }

    // Select biomechanically phase-matched entry phase on the incoming action:
    // 1) walk <-> run: 0.5-periodic duty-factor warp aligns IC->IC and mid-stance->mid-stance
    // 2) rest -> gait: unloads trailing/light leg directly into swing without stance foot-skate
    // 3) jump -> gait: matches jump's forward-left / trailing-right touchdown into loading response
    // 4) stand <-> crouch: preserves continuous breathing & lantern-glance phase
    let nextPhase=0
    let stanceSign=1
    let swingSide='R'
    if(cycle){
      const s=sin(tau*uFrom)
      const shift=(action==='run'?-.095:.095)*s*s
      nextPhase=(uFrom+shift+1)%1
    }else if(kind==='initiate'){
      const weightRight=curr.x<-9
      stanceSign=weightRight?-1:1
      swingSide=weightRight?'L':'R'
      if(action==='walk')nextPhase=weightRight?.76:.26
      else nextPhase=weightRight?.64:.14
    }else if(kind==='land'&&gait(action)){
      nextPhase=action==='run'?.03:.08
    }else if((from==='stand'&&action==='crouch')||(from==='crouch'&&action==='stand')){
      nextPhase=uFrom
    }

    // For gait termination ('stop'), pick the braking plant leg vs. trailing collect leg
    // so one boot anchors firmly to absorb kinetic energy while the other steps cleanly home.
    let collectSide='R',plantSide='L',collectLift=0
    if(kind==='stop'){
      const restZL=action==='crouch'?21:24
      const restZR=action==='crouch'?-11:-23
      const scoreL=curr.hL*1.4+Math.abs(restZL-curr.zL)*.55
      const scoreR=curr.hR*1.4+Math.abs(restZR-curr.zR)*.55
      collectSide=scoreL>=scoreR?'L':'R'
      plantSide=collectSide==='L'?'R':'L'
      const dist=collectSide==='L'?Math.abs(restZL-curr.zL):Math.abs(restZR-curr.zR)
      collectLift=Math.min(46,Math.max(12,dist*.24+(from==='run'?10:4)))
    }

    const f=this._fade
    f.from=from
    f.u=uFrom
    f.fromTurnBase=prevTurnBase
    f.cycle=cycle
    if(action==='swing')this.limit=3
    f.kind=kind
    f.t=0
    f.length=length
    f.wait=wait
    f.coast=coast
    f.stanceSign=stanceSign
    f.swingSide=swingSide
    f.collectSide=collectSide
    f.plantSide=plantSide
    f.collectLift=collectLift
    this.fade=f
    this.phase=nextPhase
    this.action=action
  }
  step(dt){
    const prev=this.value
    const out=dt>0?this.spare:this.value
    if(dt>0){this.spare=prev;this.dt=dt}
    const totalDt=dt
    const f=this.fade,action=this.action
    if(f?.wait>0){
      const airborne=Math.min(f.wait,dt)
      f.wait-=airborne
      f.u+=airborne/durations[f.from]
      dt-=airborne
      if(dt<=0){
        pose(f.from,f.u,out)
        out.turn+=f.fromTurnBase||0
        if(totalDt>0){
          const inv=1/totalDt
          for(const k in out)this.velocity[k]=(out[k]-prev[k])*inv
        }
        return this.value=out
      }
    }
    let rate=1/durations[action]
    if(f){
      const midT=sat((f.t+.5*dt)/f.length)
      if(f.cycle){
        rate=mix(1/durations[f.from],rate,smooth(midT))
      }else if(f.kind==='initiate'){
        // First push-off stride accelerates smoothly from deliberate launch into full cadence
        rate*=mix(action==='run'?.78:.84,1,smooth(midT))
      }
    }
    this.phase=(this.phase+dt*rate)%1
    if(action==='swing'&&this.limit<3){
      const gate=this.limit===1?combo.sweep:combo.cleave
      this.phase=Math.min(this.phase,gate/durations.swing)
    }
    const next=pose(action,this.phase,out)
    next.turn+=this.turnBase
    if(f){
      const t=(f.t+=dt)/f.length
      const tNorm=sat(t)
      if(!f.coast){
        if(f.cycle){
          // Advance outgoing gait at the shared blended cadence from its own start phase
          // so duty-factor phase alignment stays C1-continuous with zero t=0 snap.
          f.u=(f.u+dt*rate)%1
        }else if(f.kind==='stop'){
          // Braking gait decelerates cadence smoothly to rest instead of treadmill-running
          const brakeCadence=1-smooth(sat(tNorm*1.12))
          f.u=(f.u+dt*brakeCadence/durations[f.from])%1
        }else if(f.from==='jump'){
          if(action==='crouch'&&f.u>=touch){
            // Ease outgoing jump smoothly to a halt right at the impact trough (u=0.807)
            // so landing momentum flows straight down into crouch without bouncing back up.
            const troughEase=1-smooth(sat((f.u-touch)/(.807-touch)))
            f.u=Math.min(.807,f.u+(dt/durations.jump)*troughEase)
          }else{
            f.u=Math.min(1,f.u+dt/durations.jump)
          }
        }else{
          f.u=(f.u+dt/durations[f.from])%1
        }
      }
      const src=f.coast?this.held:pose(f.from,f.u,this.outgoing)
      if(!f.coast)src.turn+=f.fromTurnBase||0
      const crouchTakeoff=!f.coast&&f.kind==='takeoff'&&f.from==='crouch'
      const crouchSrcY=src.y,jumpTargetY=next.y
      const targetZL=next.zL,targetZR=next.zR
      const targetSplayL=next.splayL,targetSplayR=next.splayR

      for(const k in next){
        const lag=channelLag(k,f.kind)
        // On a cancelled gather, let go before the staff rolls back
        // through vertical. The rear palm cannot follow that reversal.
        const release=f.from==='swing'&&(k==='twoHand'||k==='guide')
        const w=release?wave(tNorm,0,.44):wave(tNorm,lag,Math.min(1,.83+.78*lag))
        let val=mix(src[k],next[k],w)
        if(f.coast&&this.inertVel[k]){
          // Shorten the braking interval at high speeds instead of
          // clipping the initial derivative of a spinning limb.
          const speed=this.inertVel[k]
          let cap=linearSpan.has(k)?210:k==='turn'?1.95:.82
          // Brake before reaching either brass stop, even on a late cancel.
          if(k==='slide')cap=Math.min(cap,2*Math.max(0,speed<0?src.slide:535-src.slide))
          const brake=release ? .33 : Math.min(1,.46+1.15*lag)
          const span=Math.min(f.length*brake,cap/Math.abs(speed))
          val+=speed*span*inertialDecay(f.t/span)
        }
        next[k]=val
      }

      // Squat-jump from crouch: coil slightly deeper (324 -> ~311) then drive monotonically
      // upward into thrust (410 -> 596), eliminating standing-start double-pump (324->425->409).
      if(crouchTakeoff){
        const baseY=this.phase<.128?mix(crouchSrcY,409,wave(tNorm,.22,1)):jumpTargetY
        next.y=mix(baseY,jumpTargetY,wave(tNorm,.72,1))-13*bell(tNorm,0,.26,.74)
      }

      // ======================================================================
      // Biomechanical Transition Synergies & Anti-Skate Footwork
      // Every bell(tNorm, a, p, b) has 0 value & 0 slope at tNorm=0 and tNorm=1.
      // ======================================================================
      const kind=f.kind
      if(kind==='initiate'){
        const fast=action==='run'
        const fromCrouch=f.from==='crouch'
        const preload=bell(tNorm,0,.24,.64)
        const drive=bell(tNorm,0,.32,.86)
        const stepBoost=bell(tNorm,.08,.40,.82)
        if(fromCrouch){
          // Sprinter / hiker diagonal drive out of crouch: stay low while hips surge forward
          next.y-=(fast?26:15)*preload
          next.z+=(fast?26:17)*drive
          next.lean+=(fast?.135:.082)*drive
          next.lumbar+=(fast?.088:.052)*drive
          next.pelvisPitch+=(fast?.045:.028)*drive
          next.nod-=(fast?.055:.036)*drive
          next['h'+f.swingSide]+=(fast?28:18)*stepBoost
        }else{
          // Quiet-stance APA: COM shifts onto stance foot, ankle/trunk lean leads first stride
          next.y-=(fast?21:9)*preload
          next.x+=f.stanceSign*(fast?10:7.5)*preload
          next.bank-=f.stanceSign*.022*preload
          next.z+=(fast?14:6)*drive
          next.lean+=(fast?.128:.046)*drive
          next.lumbar+=(fast?.078:.028)*drive
          next.pelvisPitch+=(fast?.048:.018)*drive
          next.neckPitch+=(fast?.042:.015)*drive
          next.bend+=(fast?.17:.065)*drive
          next.forward+=(fast?16:7)*drive
          next['h'+f.swingSide]+=(fast?24:13)*stepBoost
        }
      }else if(kind==='upshift'){
        // Walk -> Run: stance push-off compression + forward lean + rapid elbow fold
        const preload=bell(tNorm,0,.24,.58)
        const surge=bell(tNorm,0,.32,.86)
        next.y-=13*preload
        next.z+=8*surge
        next.lean+=.076*surge
        next.lumbar+=.045*surge
        next.pelvisPitch+=.028*surge
        next.bend+=.15*surge
        next.forward+=10*surge
      }else if(kind==='downshift'){
        // Run -> Walk: braking knee cushion + upper-body forward momentum carry & settle
        const brake=bell(tNorm,0,.30,.78)
        const recoil=bell(tNorm,.42,.72,1)
        next.y-=16*brake
        next.z-=10*brake
        next.lean+=.066*brake-.02*recoil
        next.lumbar+=.042*brake-.012*recoil
        next.nod+=.046*brake-.014*recoil
        next.arm-=.11*brake
        next.spread+=.06*brake
        next.forward+=15*brake
        next.staff+=.06*brake
      }else if(kind==='stop'){
        // Gait -> Stand/Crouch: ground-reaction braking sink + conserved upper-body momentum
        // overshoot & upright recoil + single-leg braking plant with trailing collect step
        const fromRun=f.from==='run'
        const toCrouch=action==='crouch'
        const brake=bell(tNorm,0,.28,.74)
        const recoil=bell(tNorm,.46,.76,1)
        next.y-=(fromRun?(toCrouch?16:26):(toCrouch?8:10))*brake-(toCrouch?0:(fromRun?4:2)*recoil)
        next.z-=(fromRun?18:8)*brake
        next.width+=(fromRun?7:3)*brake
        next.pelvisPitch+=(fromRun?.044:.018)*brake
        next.lean+=(fromRun?.112:.042)*brake-(fromRun?.030:.011)*recoil
        next.lumbar+=(fromRun?.070:.026)*brake-(fromRun?.018:.007)*recoil
        next.neckPitch+=(fromRun?.052:.020)*brake
        next.nod+=(fromRun?.065:.025)*brake-(fromRun?.020:.008)*recoil
        next.arm-=(fromRun?.20:.075)*brake-(fromRun?.055:.018)*recoil
        next.spread+=(fromRun?.11:.042)*brake
        next.forward+=(fromRun?21:9)*brake-(fromRun?6:2)*recoil
        next.out+=(fromRun?.105:.04)*brake
        next.staff+=(fromRun?.082:.03)*brake-(fromRun?.025:.009)*recoil

        // Plant braking foot early; lift trailing collect foot in a clean non-skating step arc
        const plantHold=1-wave(tNorm,0,.28)
        next['h'+f.plantSide]*=plantHold
        const collectArc=bell(tNorm,.24,.55,.88)
        next['h'+f.collectSide]=next['h'+f.collectSide]*(1-wave(tNorm,0,.24))+f.collectLift*collectArc
        next['foot'+f.collectSide]-=.075*collectArc
      }else if(kind==='descend'){
        // Stand -> Crouch: hip-hinge counterbalance lead + staff tripod brace + bottom cushion
        // + strictly disjoint staggered foot-widening micro-steps (min(hL, hR) === 0 always!)
        const hinge=bell(tNorm,0,.34,.82)
        const cushion=bell(tNorm,.46,.74,.98)
        const stepL=bell(tNorm,.04,.24,.44)
        const stepR=bell(tNorm,.46,.66,.86)
        next.lean+=.064*hinge
        next.lumbar+=.044*hinge
        next.pelvisPitch+=.034*hinge
        next.nod-=.032*hinge
        next.out+=.078*hinge
        next.y-=7*cushion
        if(!f.coast){
          const wL=wave(tNorm,.04,.44),wR=wave(tNorm,.46,.86)
          next.zL=mix(src.zL,targetZL,wL);next.splayL=mix(src.splayL,targetSplayL,wL)
          next.zR=mix(src.zR,targetZR,wR);next.splayR=mix(src.splayR,targetSplayR,wR)
        }
        next.hL+=10.5*stepL;next.footL-=.042*stepL;next.x-=6*stepL
        next.hR+=12*stepR;next.footR-=.048*stepR;next.x+=6*stepR
      }else if(kind==='ascend'){
        // Crouch -> Stand: "Nose-over-Toes" flexion-momentum forward COM transfer & staff press
        // before leg extension, sequential spinal uncurl, and staggered stance-narrowing steps
        const prep=bell(tNorm,0,.24,.58)
        const coil=bell(tNorm,0,.16,.40)
        const crest=bell(tNorm,.58,.82,1)
        const stepL=bell(tNorm,.06,.25,.44)
        const stepR=bell(tNorm,.47,.66,.86)
        next.y+=-10*coil+4.5*crest
        next.z+=22*prep
        next.lean+=.090*prep-.018*crest
        next.lumbar+=.056*prep
        next.nod+=.040*prep
        next.raise-=10*prep
        next.ribs+=2.2*crest
        if(!f.coast){
          const wL=wave(tNorm,.06,.44),wR=wave(tNorm,.47,.86)
          next.zL=mix(src.zL,targetZL,wL);next.splayL=mix(src.splayL,targetSplayL,wL)
          next.zR=mix(src.zR,targetZR,wR);next.splayR=mix(src.splayR,targetSplayR,wR)
        }
        next.hL+=10*stepL;next.footL-=.04*stepL;next.x-=5.5*stepL
        next.hR+=11.5*stepR;next.footR-=.045*stepR;next.x+=5.5*stepR
      }else if(kind==='takeoff'){
        // Approach momentum carry into countermovement gather
        if(gait(f.from)){
          const fast=f.from==='run'
          const vaultImp=bell(tNorm,0,.44,1)
          next.y-=(fast?13:6)*bell(tNorm,0,.40,.92)
          next.z+=(fast?16:8)*vaultImp
          next.lean+=(fast?.082:.044)*vaultImp
          next.lumbar+=(fast?.048:.026)*vaultImp
        }else if(f.from==='crouch'){
          const launchImp=bell(tNorm,0,.45,1)
          next.lean+=.058*launchImp
          next.z+=14*launchImp
        }
      }else if(kind==='martial'){
        // Entry into Wushu staff form: grounded root coil + gaze/hip anticipation + non-skating stance setup
        const coil=bell(tNorm,0,.24,.68)
        next.y-=(f.from==='crouch'?6:14)*coil
        next.lean+=.045*coil
        next.lumbar+=.030*coil
        if(f.from==='crouch'){
          const clearHead=bell(tNorm,.16,.74,1)
          next.forward+=58*clearHead
          next.raise-=44*clearHead
          next.gripZ+=58*clearHead
          next.gripY-=44*clearHead
          next.gripX+=32*clearHead
        }
        if(!f.coast&&(f.from==='crouch'||gait(f.from))){
          const stepL=bell(tNorm,.04,.22,.42),stepR=bell(tNorm,.45,.64,.84)
          const wL=wave(tNorm,.04,.42),wR=wave(tNorm,.45,.84)
          next.zL=mix(src.zL,targetZL,wL);next.splayL=mix(src.splayL,targetSplayL,wL)
          next.zR=mix(src.zR,targetZR,wR);next.splayR=mix(src.splayR,targetSplayR,wR)
          next.hL=next.hL*(1-wave(tNorm,0,.18))+11*stepL
          next.hR=next.hR*(1-wave(tNorm,0,.44))+11*stepR
        }
      }else if(kind==='recover'){
        // After Stage 1's clockwise spin (right-flank arrest) or Stage 2's CCW spin
        // (left-flank gather), lift the crossing shaft cleanly clear in front of the
        // chest while the rear hand opens first.
        const time=f.u*durations.swing
        const lift=bell(tNorm,.04,.51,.97)
        if(time<=combo.sweep+1e-6){
          next.forward+=52*lift
          next.raise+=34*lift
          next.gripZ+=42*lift
          next.elbowOut+=.22*lift
        }else if(time<=combo.cleave+1e-6){
          next.forward+=46*lift
          next.raise+=44*bell(tNorm,.22,.62,.98)
          next.gripY+=46*lift
          next.gripZ+=38*lift
        }
        // Settle the ribs and hips as the weighted crook returns upright.
        const settle=bell(tNorm,0,.30,.82)
        next.y-=8*settle
        next.ribs-=1.6*settle
        // Pick up the forward boot to collect the bow stance.
        const collect=bell(tNorm,0,.39,.84)*sat((src.zL-24)/95)
        next.hL+=32*collect
        next.footL+=.16*collect
      }else if(kind==='land'){
        if(gait(action)){
          // Jump -> Walk/Run: plyometric stretch-shortening roll-out into stride
          const fast=action==='run'
          const cushion=bell(tNorm,0,.26,.66)
          const roll=bell(tNorm,0,.34,.88)
          next.y-=(fast?18:14)*cushion
          next.z+=(fast?14:10)*roll
          next.lean+=(fast?.085:.062)*roll
          next.lumbar+=.046*roll
          next.pelvisPitch+=.028*roll
        }else if(action==='crouch'){
          // Jump -> Crouch: deep shock-absorbing drop-crouch with disjoint foot widening
          const absorb=bell(tNorm,.08,.38,.86)
          const stepL=bell(tNorm,.06,.24,.42)
          const stepR=bell(tNorm,.45,.62,.80)
          next.y-=17*absorb
          next.lean+=.072*absorb
          next.lumbar+=.045*absorb
          next.nod+=.055*absorb
          next.out+=.075*absorb
          next.hL+=8.5*stepL
          next.hR+=9.5*stepR
        }
      }

      next.hL=Math.max(0,next.hL);next.hR=Math.max(0,next.hR)
      next.slip=sat(next.slip);next.fold=sat(next.fold)
      next.twoHand=sat(next.twoHand);next.guide=sat(next.guide);next.charge=sat(next.charge)
      next.slide=Math.min(535,Math.max(0,next.slide))
      next.spacing=Math.min(138,Math.max(72,next.spacing))
      if(t>=1)this.fade=null
    }
    if(totalDt>0){
      const inv=1/totalDt
      for(const k in next)this.velocity[k]=(next[k]-prev[k])*inv
    }
    return this.value=next
  }
}
