// Coherent gravity-drape & multi-mass wind sway solver.
// Drives 5-channel morph targets (gravity, drift, waveCos, waveSin, cross),
// synced surface anchors (back wing-light badges, tassel attachment tips),
// articulated 2-axis damped gravity pendulums (lantern, braid, silk tassels),
// and wind-reactive candle flame tilt.
import {PI,sin,cos,abs,sat,mix} from './sculpt.js'

export const WIND_PRESETS={
  calm:  {label:'Calm',  base:.04, gust:.06, turbulence:.14, gravityBias:.96, waveBase:.36, speed:.65, sway:.14},
  breeze:{label:'Breeze',base:.54, gust:.38, turbulence:.48, gravityBias:.24, waveBase:.78, speed:1.05, sway:.62},
  gale:  {label:'Gale',  base:1.02,gust:.48, turbulence:.82, gravityBias:-.34,waveBase:1.22,speed:1.52, sway:1.05},
}

const MASS_PROFILES={
  // Light fabrics & outer hair tips react quickly and float higher in gusts.
  light: {stiff:15.5, damp:3.25, gain:1.26, gravityGain:.82, waveGain:1.24, crossGain:1.22, speedMul:1.26},
  // Mid-weight linen skirt tiers, sash ribbon, bishop sleeve cuffs.
  medium:{stiff:10.4, damp:2.95, gain:1.00, gravityGain:1.00, waveGain:1.00, crossGain:1.00, speedMul:1.00},
  // Heavy lined constellation velvet mantle settles deeper and lags gusts.
  heavy: {stiff:6.6,  damp:2.45, gain:.86,  gravityGain:1.18, waveGain:.88,  crossGain:.86,  speedMul:.84},
}

const massKeys=Object.keys(MASS_PROFILES)

function spring(st,target,stiff,damp,dt){
  const acc=(target-st.x)*stiff-st.v*damp
  st.v+=acc*dt
  st.x+=st.v*dt
}

export class WindSimulation{
  constructor(preset='breeze'){
    this.presetName=WIND_PRESETS[preset]?preset:'breeze'
    this.layers={}
    this.weightsBuffer={gravity:0,drift:0,waveCos:0,waveSin:0,cross:0,phase:0}
    this.reset(this.presetName)
  }

  setPreset(name){
    if(!WIND_PRESETS[name])return
    this.presetName=name
  }

  triggerGust(strength=1.15){
    this.gustVel+=strength*3.4
    this.gustEnergy=Math.min(1.65,this.gustEnergy+strength*.35)
  }

  reset(preset=this.presetName){
    this.presetName=WIND_PRESETS[preset]?preset:'breeze'
    const p=WIND_PRESETS[this.presetName]
    this.time=0
    this.gustEnergy=0
    this.gustVel=0
    this.dirAngle=0
    this.windLevel=p.base
    this.crossLevel=0
    this.wavePhase=0
    this.hoverY=0
    this.hoverVel=0
    this.hoverAcc=0
    for(const [key,prof] of Object.entries(MASS_PROFILES)){
      const gTarget=p.gravityBias*prof.gravityGain
      this.layers[key]={
        drift:{x:p.base*prof.gain,v:0},
        gravity:{x:gTarget,v:0},
        cross:{x:0,v:0},
        waveAmp:{x:p.waveBase*prof.waveGain,v:0},
        phase:0,
      }
    }
    this.pendulums=new WeakMap()
  }

  // Deterministic static evaluation for fixed plate renders without wind drift.
  setStaticDrape(gravity=.42,drift=0,waveAmp=0,cross=0){
    this.windLevel=drift
    this.crossLevel=cross
    for(const [key,prof] of Object.entries(MASS_PROFILES)){
      this.layers[key]={
        drift:{x:drift*prof.gain,v:0},
        gravity:{x:gravity*prof.gravityGain,v:0},
        cross:{x:cross*prof.crossGain,v:0},
        waveAmp:{x:waveAmp*prof.waveGain,v:0},
        phase:0,
      }
    }
  }

  step(dt){
    if(!(dt>0&&Number.isFinite(dt)))return
    const sub=Math.ceil(dt*240),h=dt/sub
    const p=WIND_PRESETS[this.presetName]
    for(let s=0;s<sub;s++){
      this.time+=h
      const t=this.time
      // Damped gust impulse envelope (rises quickly, decays organically).
      const gAcc=-5.8*this.gustEnergy-3.1*this.gustVel
      this.gustVel+=gAcc*h
      this.gustEnergy=Math.max(0,this.gustEnergy+this.gustVel*h)

      // Multi-harmonic natural wind wave + smooth gust swells.
      const swell=.52+.48*sin(t*.73-.6)*cos(t*.31+.4)
      const ripple=.5*sin(t*1.67+.2)+.32*sin(t*2.83+1.1)+.18*cos(t*4.15-.7)
      const gustWave=Math.max(0,sin(t*.47-.35))**2.4
      const targetWind=Math.max(0,p.base+p.gust*(.45*swell+.55*gustWave)+p.turbulence*.18*ripple+this.gustEnergy)

      // Gentle swirling lateral cross-breeze (non-repeating ratio frequencies).
      const targetCross=(.62*sin(t*.91+.4)+.38*cos(t*1.53-.8)+.28*sin(t*2.41+1.3)*this.gustEnergy)*p.sway
      this.dirAngle=.45*sin(t*.37+.2)+.22*cos(t*.79)
      this.windLevel=mix(this.windLevel,targetWind,Math.min(1,h*5.5))
      this.crossLevel=mix(this.crossLevel,targetCross,Math.min(1,h*4.5))

      // Hover acceleration used to couple lantern & tassel inertia.
      this.hoverY=sin(t*1.41)
      this.hoverVel=1.41*cos(t*1.41)
      this.hoverAcc=-1.41*1.41*this.hoverY

      // Update differential-mass cloth/hair spring responders.
      for(const key of massKeys){
        const prof=MASS_PROFILES[key],layer=this.layers[key]
        const wTarget=targetWind*prof.gain
        // Stronger wind lifts cloth against gravity; calm wind lets gravity pull deep.
        const gTarget=Math.max(-.48,Math.min(1.15,(p.gravityBias+.22*(1-sat(targetWind))-.52*Math.max(0,targetWind-.35))*prof.gravityGain))
        const waveTarget=(p.waveBase*.45+sat(targetWind*.82)*1.08+this.gustEnergy*.75)*prof.waveGain
        spring(layer.drift,wTarget,prof.stiff,prof.damp,h)
        spring(layer.gravity,gTarget,prof.stiff*.72,prof.damp*1.12,h)
        spring(layer.cross,targetCross*prof.crossGain,prof.stiff*.85,prof.damp*.96,h)
        spring(layer.waveAmp,waveTarget,prof.stiff*.9,prof.damp,h)
        layer.phase+=h*(1.15+1.55*sat(this.windLevel*.75)+.85*this.gustEnergy)*p.speed*prof.speedMul
      }
      this.wavePhase=this.layers.medium.phase
    }
  }

  // Deterministically simulate from rest to target timestamp (for render / video capture).
  simulateTo(seconds,preset=this.presetName,gustEvents=[],onStep){
    this.reset(preset)
    const fps=60,total=Math.max(0,Math.round(seconds*fps))
    const fired=new Set()
    for(let i=0;i<total;i++){
      const now=i/fps
      for(let g=0;g<gustEvents.length;g++){
        if(!fired.has(g)&&now>=gustEvents[g].t){
          fired.add(g)
          this.triggerGust(gustEvents[g].strength??1.1)
        }
      }
      this.step(1/fps)
      onStep?.(1/fps)
    }
  }

  // Evaluate shared morph weights for a given mass class & phase lag.
  // Softly saturate linear morph channels with tanh so strong gusts bend smoothly
  // without linear polygon over-stretching or limb clipping.
  weights(spec,out={}){
    const mass=spec.mass||'medium'
    const layer=this.layers[mass]||this.layers.medium
    const ampScale=spec.amp??1
    const gravScale=spec.gravityScale??1
    const driftScale=spec.driftScale??1
    const crossScale=spec.crossScale??1
    const phase=layer.phase*(spec.speedMul??1)-(spec.lag??0)
    // Velocity of the mass response adds a brief ripple at the leading
    // edge of a gust. This vanishes in the authored static drape.
    const puff=Math.tanh(layer.drift.v*.48)
    const rawDrift=layer.drift.x*driftScale
    const drift=1.32*Math.tanh(rawDrift/1.32)
    const gravity=Math.max(-.46,Math.min(1.08,layer.gravity.x*gravScale))
    const wAmp=1.35*Math.tanh((layer.waveAmp.x*ampScale+.21*abs(puff))/1.35)
    const cross=1.18*Math.tanh(((layer.cross.x+.095*this.dirAngle*layer.drift.x)*crossScale)/1.18)
    out.gravity=gravity
    out.drift=drift
    out.waveCos=wAmp*cos(phase)
    out.waveSin=wAmp*sin(phase)
    out.cross=cross
    out.phase=phase
    return out
  }

  applyMorph(obj){
    const spec=obj.userData.windRig
    if(!spec||!obj.morphTargetInfluences||obj.morphTargetInfluences.length<5)return
    const w=this.weights(spec,this.weightsBuffer)
    obj.morphTargetInfluences[0]=w.gravity
    obj.morphTargetInfluences[1]=w.drift
    obj.morphTargetInfluences[2]=w.waveCos
    obj.morphTargetInfluences[3]=w.waveSin
    obj.morphTargetInfluences[4]=w.cross
    if(spec.bloom)obj.morphTargetInfluences[5]=.36*w.drift+.19*w.waveSin
    if(spec.flutter){
      const lip=this.weights(spec.flutter,this.weightsBuffer)
      obj.morphTargetInfluences[5]=lip.waveCos
      obj.morphTargetInfluences[6]=lip.waveSin
    }
  }

  applyAnchor(obj,dt=1/60){
    const a=obj.userData.anchorField
    if(!a)return
    const w=this.weights(a,this.weightsBuffer)
    const s=sin(a.phase),c=cos(a.phase)
    const waveScalar=w.waveCos*c+w.waveSin*s
    const dx=w.gravity*a.gravity[0]+w.drift*a.drift[0]+waveScalar*a.wave[0]+w.cross*a.cross[0]
    const dy=w.gravity*a.gravity[1]+w.drift*a.drift[1]+waveScalar*a.wave[1]+w.cross*a.cross[1]
    const dz=w.gravity*a.gravity[2]+w.drift*a.drift[2]+waveScalar*a.wave[2]+w.cross*a.cross[2]
    // Sample actual acceleration, independent of draw rate. Seed the
    // history from the first two samples to avoid a launch on view changes.
    const data=obj.userData
    const x=a.rest[0]+dx,z=a.rest[2]+dz
    if(dt>0){
      const vx=(x-obj.position.x)/dt,vz=(z-obj.position.z)/dt
      const blend=1-Math.exp(-dt*20)
      const ready=data._vx!==undefined
      data._ax=mix(data._ax||0,ready?(vx-data._vx)/dt:0,blend)
      data._az=mix(data._az||0,ready?(vz-data._vz)/dt:0,blend)
      if(data._sampled){data._vx=vx;data._vz=vz}
      data._sampled=true
    }
    obj.position.set(x,a.rest[1]+dy,z)
    if(a.baseRot){
      const pitch=(a.tiltX??0)*(dz*-.0032+dy*.0018)
      const yaw=(a.tiltY??0)*(dx*.0026)
      obj.rotation.set(a.baseRot[0]+pitch,a.baseRot[1]+yaw,a.baseRot[2])
    }
  }

  applyPendulum(obj,dt,staticMode=false){
    const p=obj.userData.pendulum
    if(!p)return
    let st=this.pendulums.get(obj)
    if(!st){
      st={ax:0,vx:0,az:0,vz:0,ay:0,vy:0}
      this.pendulums.set(obj,st)
    }
    const restX=p.restX??0,restY=p.restY??0,restZ=p.restZ??0
    if(staticMode){
      // Even in static renders, reflect authentic wind tilt vs calm plumb gravity.
      const w=this.windLevel
      const tiltX=(p.windX??0)*w*(p.staticGain??.55)
      const tiltZ=(p.windZ??0)*w*(p.staticGain??.55)
      obj.rotation.x=restX+Math.max(-(p.maxX??.45),Math.min(p.maxX??.45,tiltX))
      obj.rotation.y=restY
      obj.rotation.z=restZ+Math.max(-(p.maxZ??.45),Math.min(p.maxZ??.45,tiltZ))
      return
    }
    if(!(dt>0&&Number.isFinite(dt)))return
    const sub=Math.ceil(dt*240),h=dt/sub
    const omegaSq=p.omegaSq??14.5
    const damp=p.damp??1.65
    const parent=obj.parent
    const axIn=Math.tanh((parent?.userData._ax??0)/440)
    const azIn=Math.tanh((parent?.userData._az??0)/440)
    const t=this.time
    const flutter=sin(t*(p.flutterFreq??3.3)+(p.seed??0))*.5+.5*cos(t*(p.flutterFreq??3.3)*1.61+(p.seed??0)*2.1)
    const cross=this.crossLevel
    const wLevel=this.windLevel+this.gustEnergy*.85
    const torqueX=(p.windX??0)*wLevel*(1+.35*flutter)+(p.crossX??0)*cross+(p.inertia??0)*(azIn*2.6+this.hoverAcc*.018)
    const torqueZ=(p.windZ??0)*wLevel*(1+.35*flutter)+(p.crossZ??0)*cross+(p.inertia??0)*(-axIn*2.6-this.hoverAcc*.014)
    const torqueY=(p.twist??0)*(cross*.8+wLevel*.25*sin(t*1.7+(p.seed??0)))

    for(let s=0;s<sub;s++){
      const accX=-omegaSq*sin(st.ax)-damp*st.vx+torqueX
      st.vx+=accX*h; st.ax+=st.vx*h
      const accZ=-omegaSq*sin(st.az)-damp*st.vz+torqueZ
      st.vz+=accZ*h; st.az+=st.vz*h
      const accY=-omegaSq*.35*st.ay-damp*1.2*st.vy+torqueY
      st.vy+=accY*h; st.ay+=st.vy*h
    }
    const maxX=p.maxX??.48,maxZ=p.maxZ??.48,maxY=p.maxY??.35
    st.ax=Math.max(-maxX,Math.min(maxX,st.ax))
    st.az=Math.max(-maxZ,Math.min(maxZ,st.az))
    st.ay=Math.max(-maxY,Math.min(maxY,st.ay))
    obj.rotation.x=restX+st.ax
    obj.rotation.y=restY+st.ay
    obj.rotation.z=restZ+st.az
  }

  applyFlame(flame,seconds){
    const w=this.windLevel+this.gustEnergy*.7
    const flicker=.085*sin(8.1*seconds)+.042*cos(15.3*seconds)+.045*w*sin(21.4*seconds)
    flame.scale.y=1+flicker
    flame.scale.x=1-.035*flicker
    // Gently lean flame tip with draft while keeping it upright inside the lantern.
    flame.rotation.z=-.09*w-.06*sin(seconds*6.3)*sat(w+.2)
    flame.rotation.x=.06*this.crossLevel+.04*cos(seconds*5.7)*sat(w+.2)
  }
}
