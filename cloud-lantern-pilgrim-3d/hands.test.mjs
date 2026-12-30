// CPU checks on the same subdivided surfaces and walnut lathe as the plates.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {V} from './sculpt.js'
import {halo} from './materials.js'
import {staff} from './prop.js'
import {hand,gripHeight,openHandFrame} from './hands.js'
import {riggedCharacter} from './rig.js'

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
  const {root,step,play}=riggedCharacter(m)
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
  for(const action of ['stand','walk','run','jump','crouch']){
    play(action)
    step(.72,false)
    root.updateMatrixWorld(true)
    local.copy(axis.matrixWorld).invert()
    for(const {point,i} of pads){
      left.getVertexPosition(i,v).applyMatrix4(local)
      assert.ok(v.distanceTo(point)<.0001,action+' grip drift')
    }
  }
})
