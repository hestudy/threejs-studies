// CPU checks on the same subdivided surfaces and walnut lathe as the plates.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {V} from './sculpt.js'
import {halo} from './materials.js'
import {staff} from './prop.js'
import {hand,gripHeight,openHandFrame} from './hands.js'
import {riggedCharacter,handSpacing} from './rig.js'
import {combo,durations} from './motions.js'

// The lamp's sprite and material identities suffice without a DOM or WebGL.
const m=new Proxy({},{get:(cache,name)=>cache[name]??=new T.MeshStandardMaterial({name})})
const handle=new T.Group()
handle.position.set(262,867,272)
handle.rotation.set(0,-.82,-.237,'YXZ')
halo.map=new T.Texture()
const rod=staff(m,{angle:.237})
rod.position.y=-gripHeight
handle.add(rod)
const grip=hand(handle,m,'grip').geometry

function vertices(geo){
  const {position}=geo.attributes
  return Array.from({length:position.count},(_,i)=>V().fromBufferAttribute(position,i))
}

// Sweep along X. Only test edges against non-incident triangles whose
// boxes overlap, in both directions (a crossing can start on either face).
function checkCrossings(faces){
  const ray=new T.Ray(),hit=V()
  function crosses(a,b){
    for(let j=0;j<3;j++){
      const p=a[j]
      ray.origin.copy(p)
      ray.direction.subVectors(a[(j+1)%3],p)
      if(ray.intersectTriangle(...b,false,hit)&&hit.distanceToSquared(p)<=ray.direction.lengthSq())return true
    }
    return false
  }
  faces.sort((a,b)=>a.box.min.x-b.box.min.x)
  for(let i=0;i<faces.length;i++){
    const {tri,box}=faces[i]
    for(let j=i+1;j<faces.length&&faces[j].box.min.x<=box.max.x;j++){
      const other=faces[j]
      if(!box.intersectsBox(other.box)||tri.some(v=>other.tri.includes(v)))continue
      if(crosses(tri,other.tri)||crosses(other.tri,tri))assert.fail('Self-intersection at '+hit.toArray())
    }
  }
}

function checkSkin(geo){
  const points=vertices(geo),indices=geo.index.array,n=geo.attributes.normal
  const edges=new Map(),faces=[],normal=V(),area=V(),ab=V(),ac=V()
  let volume=0
  for(let i=0;i<indices.length;i+=3){
    const a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]]
    area.crossVectors(ab.subVectors(b,a),ac.subVectors(c,a))
    assert.ok(area.lengthSq()>1e-8,'collapsed or nonfinite triangle')
    volume+=a.dot(area)
    for(let k=0;k<3;k++){
      const u=indices[i+k],v=indices[i+(k+1)%3]
      const key=Math.min(u,v)*points.length+Math.max(u,v)
      // One low-to-high half-edge and one high-to-low, exactly once.
      const bit=u<v?1:2,seen=edges.get(key)||0
      assert.equal(seen&bit,0,'repeated directed edge')
      edges.set(key,seen|bit)
      normal.fromBufferAttribute(n,u)
      assert.ok(Math.abs(normal.lengthSq()-1)<1e-5&&normal.dot(area)>0,'invalid or folded normal')
    }
    const tri=[a,b,c]
    faces.push({tri,box:new T.Box3().setFromPoints(tri)})
  }
  for(const mask of edges.values())assert.equal(mask,3,'open seam')
  assert.equal(points.length-edges.size+faces.length,2)
  assert.ok(volume>0,'inward winding')
  checkCrossings(faces)
}

test('closed arm, webs and tips have consistent normals and no crossings',()=>{
  checkSkin(grip)
  checkSkin(hand(new T.Group(),m,'trailing',-1).geometry)
  checkSkin(hand(new T.Group(),m,'relaxed').geometry)
})

test('every grip triangle clears the shaft and all five pads and palm make contact',()=>{
  // Extract supporting planes directly from the actual wood triangles.
  // The two ring intervals at the grip form a convex, faceted taper.
  const wood=rod.getObjectByProperty('material',m.wood).geometry
  const shaft=vertices(wood),planes=[],idx=wood.index.array
  for(const p of shaft)p.y-=gripHeight
  for(let i=0;i<idx.length;i+=3){
    const a=shaft[idx[i]],b=shaft[idx[i+1]],c=shaft[idx[i+2]]
    if(Math.min(a.y,b.y,c.y)>40||Math.max(a.y,b.y,c.y)<-40)continue
    planes.push(new T.Plane().setFromCoplanarPoints(a,b,c))
  }
  const skin=vertices(grip),index=grip.index.array
  // Require one separating plane for all three corners, even on edges
  // that bridge a facet boundary and would pass a vertex-only check.
  for(let i=0;i<index.length;i+=3){
    const a=skin[index[i]],b=skin[index[i+1]],c=skin[index[i+2]]
    if(Math.min(a.y,b.y,c.y)>40||Math.max(a.y,b.y,c.y)<-40)continue
    assert.ok(planes.some(p=>p.distanceToPoint(a)>0&&p.distanceToPoint(b)>0&&p.distanceToPoint(c)>0),
      'triangle intersects the handle at '+a.toArray())
  }
  // Height and bearing (degrees from the back of the shaft) isolate
  // individual pulps, independently of cage or subdivision vertex order.
  const contacts={
    thumb:[24,30,184,226],index:[16,21,160,186],middle:[5,10,175,201],
    ring:[-6,-2,160,187],little:[-16,-11,139,161],
    heel:[-21,-13,295,318],palm:[0,12,335,354]
  }
  for(const [name,[low,high,start,end]] of Object.entries(contacts)){
    const seated=skin.filter(v=>{
      if(v.y<low||v.y>high)return false
      const angle=(Math.atan2(v.x,-v.z)*180/Math.PI+360)%360
      return angle>=start&&angle<=end&&planes.every(p=>p.distanceToPoint(v)<.04)
    })
    assert.ok(seated.length>=12,name+' has only '+seated.length+' contact samples')
  }
})

test('the animated grip stays on the shaft and the thumb stays off the four-finger hinge',()=>{
  const {root,step,play,joints,motion}=riggedCharacter(m)
  const axis=root.getObjectByName('Grip axis')
  const left=root.getObjectByName('grip hand'),right=root.getObjectByName('relaxed hand')
  const {position,skinWeight}=right.geometry.attributes
  const local=openHandFrame().invert(),v=V()
  let thumb=0,fingers=0
  for(let i=0;i<position.count;i++){
    v.fromBufferAttribute(position,i)
    v.x*=-1
    v.applyMatrix4(local)
    if(v.x< -22&&v.z>15&&v.y<60){
      assert.equal(skinWeight.getW(i),0)
      thumb++
    }
    if(v.y>72){
      assert.equal(skinWeight.getW(i),1)
      fingers++
    }
  }
  assert.ok(thumb>100&&fingers>100)
  const pads=vertices(grip).map((point,i)=>({point,i})).filter(({point})=>Math.hypot(point.x,point.z)<14)
  assert.ok(pads.length>100)
  const pole=axis.getObjectByName('Starlight • traveller’s crook')
  const identity=new T.Quaternion(),previousRoll=new T.Quaternion(),previousRight=new T.Quaternion()
  for(const action of ['stand','walk','run','jump','crouch','swing']){
    play(action)
    step(.72,false)
    const frames=action==='swing'?Math.round(60*durations.swing):1
    for(let f=0;f<frames;f++){
      if(f>0)step(1/60,false)
      root.updateMatrixWorld(true)
      const height=gripHeight-motion.value.slide
      assert.ok(height>195&&height<=gripHeight,'grip left the walnut track')
      if(action!=='swing')assert.equal(height,gripHeight)
      if(action==='swing'){
        assert.ok(joints.wristL.quaternion.angleTo(identity)<1.22,'wrist overflexion')
        assert.ok(joints.wristR.quaternion.angleTo(identity)<1.22,'rear wrist overflexion')
        if(f>0)assert.ok(joints.forearmL.quaternion.angleTo(previousRoll)<.45,'abrupt forearm roll')
        if(f>0)assert.ok(joints.forearmR.quaternion.angleTo(previousRight)<.5,'abrupt rear forearm roll')
        previousRoll.copy(joints.forearmL.quaternion)
        previousRight.copy(joints.forearmR.quaternion)
        local.copy(pole.matrixWorld).invert().multiply(right.matrixWorld)
        if(motion.value.twoHand>0){
          // Include the approach and release. Check the skinned, morphed
          // fingers, not just the two IK targets.
          for(let i=0;i<position.count;i+=13){
            right.getVertexPosition(i,v).applyMatrix4(local)
            if(v.y>=65&&v.y<=820)assert.ok(Math.hypot(v.x,v.z)>=13.2,'rear hand crossed walnut')
          }
        }
        if(motion.value.twoHand===1){
          const rear=height-(motion.value.spacing??handSpacing)
          assert.ok(rear>140,'rear grip on brass stop')
          for(const {point,i} of pads){
            right.getVertexPosition(i,v).applyMatrix4(local)
            assert.ok(Math.abs(v.y-rear-point.y)<.001,'rear grip slid along shaft')
            const r=Math.max(13.24,Math.hypot(point.x,point.z))
            assert.ok(Math.abs(Math.hypot(v.x,v.z)-r)<.001,'rear grip lifted off shaft')
          }
        }
      }
      // A detached shaft would still pass a wrist-only test.
      local.copy(pole.matrixWorld).invert().multiply(left.matrixWorld)
      for(const {point,i} of pads){
        left.getVertexPosition(i,v).applyMatrix4(local)
        v.y-=height
        assert.ok(v.distanceTo(point)<.0001,action+' grip drift')
      }
    }
  }
})

test('ending on stage 1 or stage 2 opens the rear hand before the staff rolls upright',()=>{
  const {root,joints,motion,step,play}=riggedCharacter(m)
  const rod=root.getObjectByName('Starlight • traveller’s crook')
  const local=new T.Matrix4(),head=V(),nearest=V(),axis=new T.Line3(V(),V(0,990,0))
  for(const gate of [combo.sweep,combo.cleave]){
    for(const target of ['stand','walk','run']){
      play('swing')
      step(gate,false)
      const roll=joints.forearmR.quaternion.clone()
      play(target)
      for(let i=0;i<28;i++){
        step(1/60,false)
        root.updateMatrixWorld(true)
        assert.ok(roll.angleTo(joints.forearmR.quaternion)<.5,target+' rear wrist reversal at '+gate)
        roll.copy(joints.forearmR.quaternion)
        local.copy(rod.matrixWorld).invert()
        head.setFromMatrixPosition(joints.head.matrixWorld).applyMatrix4(local)
        axis.closestPointToPoint(head,true,nearest)
        assert.ok(head.distanceTo(nearest)>142,target+' shaft crossed the head at '+gate)
      }
      assert.equal(motion.value.twoHand,0)
    }
  }
})
