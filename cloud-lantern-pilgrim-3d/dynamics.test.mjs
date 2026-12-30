// Run with node --test cloud-lantern-pilgrim-3d/dynamics.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {V} from './sculpt.js'
import {drag,wave} from './dynamics.js'
import {WindSimulation} from './physics.js'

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
