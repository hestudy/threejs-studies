// +Z forward. Units match the unscaled skeleton. The leap's apex and
// time of flight set gravity, and the stance-foot speed sets the air scale.
import {V,sat,mix} from './sculpt.js'
const {exp,tanh,abs}=Math
export const gravity=8*428/(1.74*.514)**2
export const speed=1140

// Backward Euler, undamped frequency in rad/s. Seed at equilibrium so
// opening the running pose does not fire a spurious launch impulse.
export function spring(rate,damping){
  let value,velocity=0
  return function integrate(target,dt){
    if(value===undefined)value=target
    const k=rate*rate*dt
    velocity=(velocity+k*(target-value))/(1+dt*(2*damping*rate+k))
    value+=velocity*dt
    return value
  }
}

// A small cascade carries *actual* changes of load down the material,
// including non-periodic events such as a single step, gust or landing.
export const waveSteps=5
export function wave(rate,damping=.58){
  const modes=Array.from({length:waveSteps},()=>spring(rate,damping))
  const stations=new Float64Array(modes.length+1)
  return {
    stations,
    step(load,dt){
      stations[0]=load
      for(let i=0;i<modes.length;i++)stations[i+1]=modes[i](stations[i],dt)
    },
    at(t){
      const x=sat(t)*modes.length,i=Math.min(modes.length-1,Math.floor(x))
      return mix(stations[i],stations[i+1],x-i)
    }
  }
}

// Reduced-order drag on a panel with unit normal n. Relative air velocity
// is normalized by speed. Skin friction is much weaker than normal pressure.
export function drag(out,air,n){
  const vn=air.dot(n)
  return out.copy(air).addScaledVector(n,-vn).multiplyScalar(.14)
    .addScaledVector(n,vn*abs(vn))
}

export function response(rate,damping,gain){
  const sway=spring(rate*.56,.58),first=spring(rate,damping),second=spring(rate*.74,damping)
  const float=spring(rate*1.29,.55),billow=spring(rate*.83,.64),cross=spring(rate*.72,.62)
  const normal=V(),force=V()
  const result={free:0,bounce:0,trail:0,swing:0,pressure:0,cross:0,pulse:wave(rate*2.3)}
  return function solve({velocity:v,acceleration:a,relative},state,dt){
    const {air,impact,gait}=state
    // The sail rotates into the stream, spilling normal pressure as it
    // opens. Falling into still air fills the pocket from underneath.
    const incline=Math.min(1.32,Math.max(.19,.3+.48*result.pressure+.6*result.free))
    normal.set(0,Math.sin(incline),-Math.cos(incline))
    drag(force,relative,normal)
    result.pressure=billow(tanh(-force.z*1.18),dt)
    result.cross=cross(tanh(relative.x*1.5),dt)
    const vy=v.y/speed,ay=a.y/gravity
    const suspended=air*sat(-ay)*(.34+.66*exp(-.94*vy*vy))
    const lift=.87*suspended+.19*air+gain*(.67*relative.y*abs(relative.y)+.33*force.y)-.115*tanh(ay)
    result.free=float(Math.max(-.72,Math.min(1.72,lift))*air-.69*impact,dt)
    const push=-tanh(.55*ay+vy*.48)
    result.bounce=first(push,dt)
    result.trail=second(result.bounce,dt)
    result.pulse.step(push-.74*impact,dt)
    result.swing=sway(-.68*tanh(a.x/1800)-.32*tanh(v.x/215)+.49*gait,dt)
    return result
  }
}
