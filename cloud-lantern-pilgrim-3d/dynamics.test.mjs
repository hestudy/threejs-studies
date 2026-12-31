// Run with node --test cloud-lantern-pilgrim-3d/dynamics.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {V} from './sculpt.js'
import {drag,wave} from './dynamics.js'
import {WindSimulation} from './physics.js'
import {actions,combo,durations,Locomotion,slamFlight} from './motions.js'

test('a panel catches normal flow and sheds tangential flow on either face',()=>{
  const normal=V(0,1,0),out=V()
  assert.equal(drag(out,V(),normal).lengthSq(),0)
  const shear=drag(out,V(1,0,0),normal).length()
  const pressure=drag(out,V(0,1,0),normal).y
  assert.ok(shear>0&&pressure>4*shear)
  assert.equal(drag(out,V(0,-2,0),normal).y,-4*pressure)
  const air=V(.5,-1.5,.8)
  const front=drag(out,air,normal).clone()
  assert.ok(front.dot(air)>0)
  assert.ok(drag(out,air,normal.negate()).distanceTo(front)<1e-10)
})

test('one short impulse peaks progressively later down the cloth and settles',()=>{
  const field=wave(48),stations=[.2,.6,1],peaks=[0,0,0],frames=[0,0,0]
  field.step(0,0)
  for(let frame=0;frame<120;frame++){
    field.step(frame<3?1:0,1/60)
    for(const [i,s] of stations.entries()){
      const y=field.at(s)
      if(y>peaks[i]){peaks[i]=y;frames[i]=frame}
    }
  }
  assert.ok(frames[0]<frames[1]&&frames[1]<frames[2])
  assert.ok(peaks[0]>peaks[2]&&peaks[2]>.1)
  for(const s of stations)assert.ok(Math.abs(field.at(s))<1e-6)
})

test('a gust leads in the light layer and replays identically at 30 and 60 fps',()=>{
  const a=new WindSimulation('calm'),b=new WindSimulation('calm')
  for(const sim of [a,b])sim.triggerGust(1.25)
  for(let frame=0;frame<180;frame++){
    if(frame===24)for(const sim of [a,b])sim.setPreset('gale')
    if(frame===66)for(const sim of [a,b])sim.setPreset('calm')
    a.step(1/30);b.step(1/60);b.step(1/60)
    assert.deepEqual(a.layers,b.layers)
    if(frame===8)assert.ok(a.layers.light.drift.x>a.layers.heavy.drift.x)
  }
  assert.ok(a.layers.heavy.drift.x<.15&&a.layers.light.drift.x<.15)
})

test('all pairwise action transitions and mid-fade interruptions maintain C1 continuity',()=>{
  const dt=1/240
  const linearCols=new Set([
    'slide','stepX','x','y','z','zL','zR','hL','hR','width','reach','raise','forward',
    'ribs','suspension','liftL','liftR','protractL','protractR'
  ])
  for(const from of actions){
    for(const to of actions){
      if(from===to)continue
      const loco=new Locomotion(from)
      // Advance source action into an active mid-cycle phase
      for(let i=0;i<85;i++)loco.step(dt)
      const before={...loco.value}
      const velBefore={...loco.velocity}
      loco.play(to)
      const after={...loco.value}
      // play() alone must never snap current pose
      for(const k in before)assert.equal(after[k],before[k],`${from}->${to} snapped ${k}`)
      const next={...loco.step(dt)}
      // First micro-step must match pre-switch velocity smoothly (no position jump)
      for(const k in before){
        const stepDelta=Math.abs(next[k]-before[k])
        const maxExpected=Math.abs(velBefore[k])*dt*2.5+(linearCols.has(k)?1.8:.025)
        assert.ok(stepDelta<=maxExpected,`${from}->${to} C0/C1 jump on ${k}: ${stepDelta} > ${maxExpected}`)
      }
      // Settle completely
      for(let i=0;i<420;i++)loco.step(1/60)
      assert.equal(loco.fade,null,`${from}->${to} failed to settle`)
    }
  }

  // Rapid multi-switch stress test (interrupting lagged distal channels mid-flight)
  const rapid=new Locomotion('stand')
  const sequence=['run','crouch','jump','walk','stand','run','stand','crouch','walk']
  let prev={...rapid.value}
  for(const act of sequence){
    rapid.play(act)
    for(let f=0;f<7;f++){
      const cur=rapid.step(1/60)
      assert.ok(Number.isFinite(cur.y)&&Number.isFinite(cur.lean)&&Number.isFinite(cur.staff))
      assert.ok(Math.abs(cur.y-prev.y)<95,`rapid switch y jump ${Math.abs(cur.y-prev.y)}`)
      assert.ok(cur.hL>=0&&cur.hR>=0)
      prev={...cur}
    }
  }
})

test('biomechanical transition signatures: APA, crouch nose-over-toes, monotonic squat-jump, and braking collect step',()=>{
  // 1. Crouch -> Stand: "nose-over-toes" forward trunk pitch leads upward extension,
  //    and staggered foot-narrowing micro-steps never float both feet simultaneously.
  {
    const loco=new Locomotion('crouch')
    for(let i=0;i<30;i++)loco.step(1/60)
    const startLean=loco.value.lean
    loco.play('stand')
    let peakLean=startLean,maxHL=0,maxHR=0,maxMinH=0
    while(loco.fade){
      const p=loco.step(1/60)
      peakLean=Math.max(peakLean,p.lean)
      maxHL=Math.max(maxHL,p.hL)
      maxHR=Math.max(maxHR,p.hR)
      maxMinH=Math.max(maxMinH,Math.min(p.hL,p.hR))
    }
    assert.ok(peakLean>startLean+.04,'crouch->stand should pitch trunk forward before rising')
    assert.ok(maxHL>8&&maxHR>9,'crouch->stand should lift each foot in staggered micro-steps')
    assert.equal(maxMinH,0,'staggered micro-steps must keep one foot planted at all times')
  }

  // 2. Crouch -> Jump: deep preload coil (<316) followed by strictly monotonic upward thrust (zero double-pump)
  {
    const loco=new Locomotion('crouch')
    for(let i=0;i<20;i++)loco.step(1/60)
    const crouchY=loco.value.y
    loco.play('jump')
    const ys=[]
    for(let i=0;i<32;i++)ys.push(loco.step(1/60).y)
    let minIdx=0
    for(let i=1;i<ys.length;i++)if(ys[i]<ys[minIdx])minIdx=i
    assert.ok(ys[minIdx]<crouchY-6,'crouch->jump should coil slightly deeper before thrust')
    for(let i=minIdx+1;i<ys.length;i++){
      assert.ok(ys[i]>=ys[i-1]-.05,`crouch->jump double-pumped at frame ${i}: ${ys[i-1]} -> ${ys[i]}`)
    }
  }

  // 3. Run -> Stand: braking COM absorption sink + upper-body forward momentum carry + trailing collect step
  {
    const loco=new Locomotion('run')
    for(let i=0;i<25;i++)loco.step(1/60)
    loco.play('stand')
    let minY=Infinity,maxCollectH=0
    const collectSide=loco.fade.collectSide
    for(let i=0;i<36;i++){
      const p=loco.step(1/60)
      minY=Math.min(minY,p.y)
      if(i>=8)maxCollectH=Math.max(maxCollectH,p['h'+collectSide])
    }
    assert.ok(minY<535,'run->stand should absorb kinetic energy via braking knee/pelvis sink')
    assert.ok(maxCollectH>12,'run->stand trailing leg should execute a non-skating collect step')
  }

  // 4. Airborne Jump -> Crouch: preserves flight until touchdown, then drops monotonically into crouch without rebound bounce
  {
    const loco=new Locomotion('jump')
    while(loco.phase<.40)loco.step(1/60)
    loco.play('crouch')
    assert.ok(loco.fade.wait>0,'airborne retarget must wait until touchdown')
    while(loco.fade?.wait>0)loco.step(1/60)
    const ys=[]
    while(loco.fade)ys.push(loco.step(1/60).y)
    let minIdx=0
    for(let i=1;i<ys.length;i++)if(ys[i]<ys[minIdx])minIdx=i
    // Monotonic descent from touchdown into impact cushion trough, then gentle settle <= 332 (no standing rebound)
    for(let i=1;i<=minIdx;i++){
      assert.ok(ys[i]<=ys[i-1]+.05,`jump->crouch bounced during descent at ${i}: ${ys[i-1]} -> ${ys[i]}`)
    }
    for(let i=minIdx;i<ys.length;i++){
      assert.ok(ys[i]<332,`jump->crouch rebounded upward after impact trough: ${ys[i]}`)
    }
  }
})

test('one strike per tap, with at most one continuation buffered',()=>{
  for(const strikes of [1,2,3]){
    const loco=new Locomotion()
    loco.attack()
    for(let tick=1;tick<=168;tick++){
      if((tick===20&&strikes>=2)||(tick===65&&strikes===3)){
        loco.attack()
        loco.attack() // two taps in one stage cannot skip the next one
      }
      loco.step(1/60)
      assert.equal(loco.stage,Math.min(strikes,tick<48?1:tick<96?2:3))
      if(tick===39||tick===87&&strikes>1||tick===140&&strikes===3)assert.equal(loco.canRecover,false)
    }
    if(strikes<3){
      assert.ok(Math.abs(loco.swingTime-(strikes===1?combo.sweep:combo.cleave))<1e-7)
      assert.equal(loco.canRecover,true)
    }
  }
})

test('sweep and standing cleave stay grounded, leap follows a single ballistic arc',()=>{
  const loco=new Locomotion('swing')
  const last={...loco.value}
  let maxSlide=0,peak=0
  for(let frame=1;frame<=Math.round(60*durations.swing);frame++){
    const p=loco.step(1/60),t=frame/60
    if(t<=1.45||t>=3.13)assert.equal(p.twoHand,0)
    if(t>=1.74&&t<=2.85)assert.equal(p.twoHand,1,'both hands must hold through landing')
    if(t>=2.24&&t<=2.36){
      assert.equal(p.charge,1)
      assert.ok(p.gripY>300&&p.gripZ<0,'draw the hands back over the crown')
      assert.ok(p.lean<-.3&&p.nod>0,'open the chest and spot the landing')
    }
    const lift=slamFlight(t)
    if(lift>0){
      assert.ok(Math.min(p.hL,p.hR)>=lift-1e-6)
      assert.ok(Math.abs(p.y-combo.extension-lift)<1e-6)
    }else assert.ok(Math.min(p.hL,p.hR)<1e-6)
    if(frame===159)assert.ok(p.hL<1e-6&&p.hR>30,'staggered touchdown')
    maxSlide=Math.max(maxSlide,p.slide)
    peak=Math.max(peak,lift)
  }
  assert.ok(maxSlide>500&&peak>340)
  for(const name in last)assert.ok(Math.abs(loco.value[name]-last[name])<1e-6,name+' does not loop')
})

test('a retarget in the jumping strike waits for the landing cushion',()=>{
  for(const target of actions.filter(a=>a!=='swing')){
    const loco=new Locomotion('swing'),control=new Locomotion('swing')
    for(let i=1;i<=168;i++){
      if(i===133)loco.play('stand')
      if(i===141)loco.play(target)
      const a=loco.step(1/60),b=control.step(1/60)
      if(i<=167)assert.deepEqual(a,b)
    }
    assert.ok(loco.fade.wait<=0)
    for(let i=0;i<36;i++)loco.step(1/60)
    assert.equal(loco.fade,null)
  }
})

test('interrupting a strike or its recovery preserves velocity and grip limits',()=>{
  for(const t of [.32,.47,.71,.80,1.31,1.52,1.60,1.78,2.87,3.03,3.31]){
    for(const target of actions.filter(a=>a!=='swing')){
      const loco=new Locomotion('swing')
      for(let i=0;i<Math.round(240*t);i++)loco.step(1/240)
      const before={...loco.value},speed={...loco.velocity}
      loco.play(target)
      const dt=1e-7,next=loco.step(dt)
      for(const name of ['out','hook','staff','slide','forward','reach','raise','lean','twist','y',
        'twoHand','guide','charge','gripX','gripY','gripZ']){
        const derivative=(next[name]-before[name])/dt
        assert.ok(Math.abs(derivative-speed[name])<.01+.001*Math.abs(speed[name]),`${target} at ${t} ${name} changed speed ${speed[name]} -> ${derivative}`)
      }
      while(loco.fade){
        const {slide}=loco.step(1/60)
        assert.ok(slide>=0&&slide<=535,'grip ran into a brass stop')
      }
    }
  }
})
