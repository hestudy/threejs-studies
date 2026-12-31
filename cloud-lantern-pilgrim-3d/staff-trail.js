import * as T from 'three'
import {V,smooth} from './sculpt.js'
import {halo} from './materials.js'
import {strikePoint} from './prop.js'

// One short strip on the outer third of the lever. Store fixed-tick samples
// in world space: the old end must stay behind when the pivot comes around.
export function staffTrail(root,rod){
  const count=24,geo=new T.BufferGeometry(),indices=[]
  const samples=Array.from({length:count},()=>({tip:V(),inner:V(),power:0}))
  const position=new T.BufferAttribute(new Float32Array(count*6),3).setUsage(T.DynamicDrawUsage)
  const uv=new T.BufferAttribute(new Float32Array(count*4),2)
  const strength=new T.BufferAttribute(new Float32Array(count*2),1).setUsage(T.DynamicDrawUsage)
  for(let i=0;i<count;i++){
    const a=i*2
    uv.setXY(a,0,i/(count-1));uv.setXY(a+1,1,i/(count-1))
    if(i)indices.push(a-2,a-1,a,a,a-1,a+1)
  }
  geo.setIndex(indices)
  geo.setAttribute('position',position);geo.setAttribute('uv',uv);geo.setAttribute('strength',strength)
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute float strength;
      varying vec3 arc;
      void main(){
        arc=vec3(uv,strength);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 arc;
      void main(){
        float r=arc.x,age=arc.y;
        float edge=exp(-65.*abs(r-.92));
        float silk=exp(-10.*abs(r-.88));
        float thread=exp(-82.*abs(r-.61+.10*age));
        float alpha=(.61*r+silk*.40+edge*.64+thread*.59)
          *smoothstep(0.,.42,r)*(1.-smoothstep(.95,1.,r));
        vec3 c=mix(vec3(.079,.14,.66),vec3(1.,.39,.048),smoothstep(.52,.86,r));
        c+=vec3(1.,.91,.60)*(edge*2.5+silk*.38+thread);
        gl_FragColor=vec4(c,alpha*arc.z*pow(1.-age,1.18));
        #include <colorspace_fragment>
      }`
  })
  const arc=new T.Mesh(geo,material)
  arc.name='Starlight • staff wake'
  arc.frustumCulled=false;arc.renderOrder=4;arc.visible=false
  root.add(arc)
  const crystal=rod.getObjectByName('Starlight • crystal candle lantern')
  const light=crystal.getObjectByProperty('isPointLight',true)
  const flare=halo(crystal,0,0,0,390,'#ffb74b',0)
  flare.visible=false
  const inverse=new T.Matrix4(),point=V()
  let age=count,index=0,glow=0,baseLight
  return function update(p,dt,display){
    if(p.slide<1&&age>=count)return
    if(p.slide>=1)age=0
    else age++
    baseLight??=light.intensity
    rod.updateWorldMatrix(true,false)
    const previous=samples[index]
    index=(index+1)%count
    const sample=samples[index]
    sample.tip.fromArray(strikePoint).applyMatrix4(rod.matrixWorld)
    sample.inner.set(0,712,0).applyMatrix4(rod.matrixWorld)
    const scale=rod.matrixWorld.getMaxScaleOnAxis()
    const speed=dt>0?sample.tip.distanceTo(previous.tip)/(dt*scale):0
    const strikeGain=.42+.58*Math.min(1,p.strike*1.15)
    sample.power=smooth((speed-1350)/4400)*smooth((p.slide-125)/115)*strikeGain
    glow=Math.max(sample.power,glow*.78,1.42*p.strike)
    if(age===count)glow=0
    light.intensity=baseLight*(1+1.9*glow)
    flare.visible=glow>.01;flare.material.opacity=.50*glow
    arc.visible=age<count
    if(!display||!arc.visible)return
    inverse.copy(root.matrixWorld).invert()
    for(let i=0;i<count;i++){
      const {tip,inner,power}=samples[(index-i+count)%count]
      const taper=(1-i/(count-1))*(.4+.6*power)
      point.lerpVectors(tip,inner,taper).applyMatrix4(inverse)
      position.setXYZ(2*i,point.x,point.y,point.z)
      point.copy(tip).applyMatrix4(inverse)
      position.setXYZ(2*i+1,point.x,point.y,point.z)
      strength.setX(2*i,power);strength.setX(2*i+1,power)
    }
    position.needsUpdate=strength.needsUpdate=true
  }
}
