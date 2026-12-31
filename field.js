import * as T from 'three'
import {plantTrees,mapleLeaf} from './trees.js'
import {plantRice} from './rice.js'
import {createStream,channelDepth} from './water.js'
import {createPilgrim} from './pilgrim.js'
import {createStoneRegistry,createRiceInteraction,createWaterEffects} from './interactions.js'
const params=new URLSearchParams(location.search)
const renderMode=params.has('render')
const isMobileDevice=!renderMode&&Boolean(
 window.matchMedia?.('(pointer: coarse)').matches||
 (navigator.maxTouchPoints>0&&/Android|iPhone|iPad|iPod|Mobile|MicroMessenger/i.test(navigator.userAgent))
)
const stageRoot=document.getElementById('stage-root')||document.body
const scene=new T.Scene(), camera=new T.PerspectiveCamera(30,16/9,.2,160)
camera.position.set(0,32,46);camera.lookAt(0,0,0)
const renderer=new T.WebGLRenderer({antialias:true,stencil:true,preserveDrawingBuffer:true})
renderer.setSize(1920,1080,false);stageRoot.append(renderer.domElement)
scene.background=new T.Color(0xffefcc)
scene.fog=new T.Fog(0xffe6ba,52,101)
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
scene.add(new T.HemisphereLight(0xfff6ef,0x938ab0,1.36))
const sun=new T.DirectionalLight(0xffedbd,2.53)
sun.position.set(-37,38,5);sun.castShadow=true
Object.assign(sun.shadow.camera,{left:-38,right:38,top:38,bottom:-38,near:1,far:110})
const shadowRes=isMobileDevice?2048:4096
sun.shadow.mapSize.set(shadowRes,shadowRes);sun.shadow.normalBias=.035;sun.shadow.bias=-.00016;sun.shadow.radius=2
scene.add(sun)
let seed=821
function r(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const {sin,cos,abs,sqrt,hypot,PI,exp,max,min}=Math,rand=(a,b)=>a+(b-a)*r(),pick=a=>a[Math.floor(r()*a.length)],V=(...a)=>new T.Vector3(...a),C=c=>new T.Color(c),clamp=x=>max(0,min(1,x)),smooth=x=>clamp(x)**2*(3-2*clamp(x))
const river=z=>-12+4.8*sin(z*.205+.55)+2.3*sin(z*.093), width=z=>2.25+.46*sin(.55*z)+.25*cos(z*1.2)
const bank=(x,z)=>abs(x-river(z))-width(z)
const yard=(x,z)=>hypot((x-9)*.78,z+6)
function h(x,z){
 let d=bank(x,z),v=.68+.34*sin(.25*x+.15*z)+.34*cos(.34*z)+.15*sin(x*.6+z*.24)
 v+=(1.8+1.2*sin(x*.36)+1.4*cos(.36*z+x*.15))*smooth((-z-13)/10)+max(0,-z-24)*.25
 v+= (1.3+sin(z*.38))*smooth((abs(x)-17)/9)
 v+= (1.12-v)*smooth((7-yard(x,z))/3)
 return -.35+.7*smooth((d+.7)/1.1)+(v-.35)*smooth(d/2.6)-channelDepth(x,z,d)
}
const trail=z=>5.5+3.15*sin(z*.28+.12)+.11*z
const lane=x=>3.4-2.1*sin((x+7)*.24)
function road(x,z){return min(abs(x-trail(z))*.89-1.03,x<9?abs(z-lane(x))-.84:99,(yard(x,z)-4.6)*.85)}
const windUniforms={
 uTime:{value:0},
 uWind:{value:renderMode?0:1},
 uWindDir:{value:new T.Vector2(0.96,-0.28)},
 uOffsetA:{value:new T.Vector2(0,0)},
 uOffsetB:{value:new T.Vector2(0,0)},
 uGustEnv:{value:1},
}
const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
function batch(){
 let p=[],c=[]
 function tri(a,b,d,col){p.push(...a,...b,...d);for(let i=0;i<3;i++)c.push(col.r,col.g,col.b)}
 function finish(shadow=true,material=mat){
 let g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3))
 g.computeVertexNormals()
 let mesh=new T.Mesh(g,material);mesh.castShadow=shadow;mesh.receiveShadow=true;scene.add(mesh);p=[];c=[];return mesh}
 return {tri,finish}
}
const props=batch()
const cube=new T.BoxGeometry().toNonIndexed(),ico=new T.IcosahedronGeometry(),round=new T.IcosahedronGeometry(1,1),cone=new T.ConeGeometry(1,1,8).toNonIndexed()
function shape(g,x,y,z,w,b,d,color,q,variation=0){
 let m=new T.Matrix4().compose(V(x,y,z),q||new T.Quaternion(),V(w,b,d)),pt=V(),arr=g.attributes.position,col=C(color)
 for(let i=0;i<arr.count;i+=3){
 let get=j=>pt.fromBufferAttribute(arr,i+j).applyMatrix4(m).toArray()
 props.tri(get(0),get(1),get(2),variation?col.clone().multiplyScalar(rand(1-variation,1+variation)):col)
 }}
const rot=(a,b,c)=>new T.Quaternion().setFromEuler(new T.Euler(a,b,c,'YXZ'))
const box=(x,y,z,w,b,d,c,ry=0,rx=0,rz=0)=>shape(cube,x,y,z,w,b,d,c,rot(rx,ry,rz))
const ball=(x,y,z,w,b,d,c,f=false)=>shape(f?round:ico,x,y,z,w,b,d,c,rot(rand(-.25,.25),r()*6,.1),.105)
function beam(a,b,s,c,d=s){
 let v=V(...b).sub(V(...a)),p=V(...a).addScaledVector(v,.5)
 shape(cube,...p,s,v.length(),d,c,new T.Quaternion().setFromUnitVectors(V(0,1,0),v.normalize()))}
const land=new T.PlaneGeometry(86,82,680,650);land.rotateX(-PI/2);land.translate(0,0,-15)
let pos=land.attributes.position,colors=[]
for(let i=0;i<pos.count;i++){
 let x=pos.getX(i),z=pos.getZ(i),d=bank(x,z),a=road(x,z)+.09*sin(5*x+4*z)+rand(-.085,.085)
 pos.setY(i,h(x,z))
 let col=C(0x899735).lerp(C(0xb5b645),.5+.48*sin(x*1.4+sin(z))*cos(z*.8)).lerp(C(0xb77b19),smooth((a-.32)*2)*smooth(d-1)).lerp(C(0xe3af69),smooth(.6-a*3)).lerp(C(0x947050),smooth((.32-d)*4))
 col.multiplyScalar(rand(.92,1.06));colors.push(...col.toArray())
}
land.setAttribute('color',new T.Float32BufferAttribute(colors,3));land.computeVertexNormals()
let ground=new T.Mesh(land,mat);ground.receiveShadow=true;ground.renderOrder=-2;scene.add(ground)
// Preserve the farm layout independently of the former water geometry.
seed=1761180506
const obstacles=[]
const colliders={boxes:[],segments:[],circles:[],houses:[]}
const stoneRegistry=createStoneRegistry()
const wood=0x6a3a25,trim=0x472e29,oak=0xa46132
const stones=[0x777673,0x696969,0x999184,0xada28a]
for(let i=0;i<500;i++){
 let z=rand(-34,21),x=river(z)+pick([-1,1])*(width(z)+rand(-.58,.56)),s=.081+r()**3*.64
 if(abs(z-lane(x))>1){
  const y=h(x,z)
  ball(x,y,z,s,s*.8,s*.86,pick(stones))
  if(abs(y)<s*.72)obstacles.push([x,z,.76*sqrt(s*s-(y/.8)**2)])
  stoneRegistry.add({x,z,rx:s*.96,rz:s*.9,yBase:y-s*.8,yTop:y+s*.8,climbable:s>=.16,repelWeight:1})
 }}
for(let i=0;i<1500;i++){
 let x=rand(-29,28),z=rand(-34,20)
 if(road(x,z)<.15&&bank(x,z)>.55){
  const sx=rand(.06,.23),y=h(x,z)
  ball(x,y,z,sx,.031,.08,pick([0xbe8951,0xffdc95]))
  if(sx>.14)stoneRegistry.add({x,z,rx:sx,rz:.09,yBase:y-.03,yTop:y+.035,climbable:false,repelWeight:.35})
 }}
function deck(x){return .97+.44*cos((x+7)*.386)}
for(let i=0;i<=28;i++){
 let x=-11+i*8/28
 box(x,deck(x),lane(x),.282,.16,2.35+rand(-.09,.1),pick([oak,0xb87541,0xc28850]),.39,0,-.15*sin((x+7)*.386))
 for(let side of [-1,1])if(i%4===0){
 let p=t=>[t-.4*side,deck(t),lane(t)+side*.94]
 let [a,b,c]=p(x)
 const foot=min(b-.755,h(a,c)-.21)
 box(a,(b+1.195+foot)/2,c,.17,b+1.195-foot,.17,wood)
 if(foot<0)obstacles.push([a,c,.105])
 box(a,b+1.14,c,.22,.1,.22,oak)
 if(i)for(let dy of [-.18,.48,.93]){
 let u=p(x-8/7);u[1]+=dy;beam(u,[a,b+dy,c],dy<0?.23:.11,dy<0?trim:oak)}
 }}
function fence(points){
 let last
 for(let [x,z] of points){
 let y=h(x,z)
 box(x,y+.61,z,.16,1.36,.16,wood,0,0,rand(-.08,.08))
 if(last){
  for(let k of [.44,.94])beam([last[0],last[1]+k,last[2]],[x,y+k,z],.12,oak,.095)
  colliders.segments.push({ax:last[0],az:last[2],bx:x,bz:z,r:.16})
 }
 last=[x,y,z]}}
fence(Array.from({length:9},(_,i)=>[10+i*1.62,1.4+.45*sin(i*.62)]))
fence(Array.from({length:7},(_,i)=>[trail(6+i*1.6)-1.6,6+i*1.6]))
fence(Array.from({length:5},(_,i)=>[-3.1+i*1.6,-1.2+.6*cos(i*.65)]))
function house(X,Z,angle,S){
 colliders.boxes.push({x:X,z:Z,angle,hx:2.48*S,hz:2.92*S})
 let y=h(X,Z),cs=cos(angle),sn=sin(angle)
 colliders.houses.push({
  x:X,y,z:Z,angle,scale:S,
  wallHx:2.52,wallHz:2.98,wallMinY:-0.4,wallMaxY:2.86,
  roofHx:3.12,roofHz:3.42,roofMinY:2.42,roofRidgeY:5.72,roofSlope:0.96
 })
 function P(x,b,z){return [X+S*(x*cs+z*sn),y+b*S,Z+S*(z*cs-x*sn)]}
 function B(x,b,z,w,t,d,c,rz=0){box(...P(x,b,z),w*S,t*S,d*S,c,angle,0,rz)}
 function L(a,b,s,c){beam(P(...a),P(...b),s*S,c)}
 B(0,1.32,0,4.8,3,5.45,0xffe0a0)
 for(let side of [-1,1]){
 props.tri(P(-2.4,2.77,side*2.72),P(2.4,2.77,side*2.72),P(0,5.3,side*2.72),C(0xffdea1))
 for(let i=-2;i<=2;i++)B(i*1.13,1.47,side*2.75,.13,2.94,.14,wood)
 for(let i=-2;i<=2;i++)B(side*2.42,1.43,i*1.28,.15,2.9,.16,wood)
 for(let b of [.5,2.74]){B(0,b,side*2.78,4.9,.19,.18,wood);B(side*2.42,b,0,.17,.18,5.5,wood)}
 for(let j=0;j<9;j++){B(j*.55-2.2,.14,side*2.76,.53,.61,.24,pick(stones));B(side*2.43,.14,j*.61-2.44,.23,.61,.59,pick(stones))}
 for(let j of [-1.65,1.65]){
 B(j,1.7,side*2.84,.92,1.2,.12,trim);B(j,1.7,side*2.91,.68,.91,.05,0xf29c44)
 B(j,1.7,side*2.96,.075,1,.07,wood);B(j,1.7,side*2.96,.76,.075,.07,wood)
 B(j,1.05,side*2.94,1.09,.13,.29,oak)}
 B(0,3.8,side*2.79,.92,1.17,.16,wood);B(0,3.8,side*2.89,.72,.96,.08,0x402934)
 for(let j=-1;j<=1;j++)B(j*.22,3.8,side*2.95,.06,1,.06,oak)
 B(side*1.45,3.89,0,4.25,.21,6.65,trim,-side*PI/4)
 for(let i=0;i<13;i++){
 let u=(i+.52)*.23
 for(let j=0;j<13;j++)B(side*u,5.5-u,j*.51-3.06,.405,.14,.507,pick([0x344558,0x40546a,0x45586a,0x46586a,0x506375]),-side*.68)}
 for(let j of [-1,1])L([0,5.54,j*3.34],[side*3.07,2.46,j*3.34],.22,oak)
 L([side*2.15,2.8,2.91],[side*.6,4.29,2.91],.14,wood)
 }
 B(0,5.56,0,.31,.26,6.92,wood)
 B(0,1.25,2.87,1.39,2.55,.17,trim)
 for(let i=-2;i<=2;i++)B(i*.23,1.2,2.98,.22,2.32,.09,oak)
 for(let b of [.55,1.93])B(0,b,3.05,1.23,.12,.08,wood)
 for(let i=0;i<3;i++){
  const sp=P(0,.23-i*.1,3.12+i*.3)
  B(0,.23-i*.1,3.12+i*.3,1.83,.24,.42,pick(stones))
  stoneRegistry.add({x:sp[0],z:sp[2],rx:1.02*S,rz:.32*S,angle:-angle,yBase:y-.1,yTop:sp[1]+.14*S,climbable:false,repelWeight:.85})
 }
 B(1.43,4.97,-1.4,.79,2.5,.82,0xad7053);B(1.43,6.2,-1.4,1,.22,1,trim)
 for(let i=0;i<5;i++)B(1.43,4.53+.34*i,-1.4,.82,.06,.86,0xe1aa80)
}
house(9,-6,-.43,1.22)
house(16,-11,.26,.72)
// Keep placement independent of the number of twigs and leaves in each tree.
const trees=[], pines=[]
function tree(x,z,s,palette){ trees.push([x,z,s,palette]) }
const maple=[0xb33014,0xe25314,0xff8421,0xffb834],gold=[0xdb7412,0xffaa13,0xffcd32,0xffec68],red=[0x902520,0xbf301d,0xe64b22,0xf48826],green=[0x52672c,0x78912c,0xa4b43b,0xcdcf51]
for(let p of [[14,-3,1.18,maple],[17,-4,.83,gold],[5,-11,1.2,gold],[-12,1,1.07,red],[-15,2,.83,gold],[-4,-7,.82,gold],[-20,11,1.5,maple],[18,11,1.34,red],[21,9,1,gold],[-12,18,1.08,gold],[-9,19,1.14,maple],[-22,-12,1.38,maple],[23,-14,1.2,green]])tree(...p)
seed=1947643303
for(let i=0;i<40;i++){
 let x=rand(-35,35),z=rand(-35,-19)
 if(bank(x,z)>1.1&&road(x,z)>1.4)tree(x,z,rand(.55,1.33),pick([maple,red,gold,green]))}
seed=270500471
for(let i=0;i<210;i++){
 let x=rand(-40,40),z=rand(-46,-25),s=rand(.6,1.72)
 if(bank(x,z)>=1)pines.push([x,z,s])
}
for(const [tx,tz,ts] of trees)colliders.circles.push({x:tx,z:tz,r:.36*ts})
for(const [px,pz,ps] of pines)colliders.circles.push({x:px,z:pz,r:.16*ps})
const foliage=mat.clone()
foliage.customProgramCacheKey=()=>'foliage-wind-v3'
foliage.onBeforeCompile=shader=>{
 Object.assign(shader.uniforms,windUniforms)
 shader.vertexShader=shader.vertexShader
  .replace('#include <common>',`#include <common>
   attribute float aSway;
   uniform float uTime;
   uniform float uWind;
   uniform vec2 uWindDir;
   uniform vec2 uOffsetA;
   uniform vec2 uOffsetB;
   uniform float uGustEnv;
   float fHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   float fNoise(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.0-2.0*f);
    return mix(mix(fHash(i),fHash(i+vec2(1.0,0.0)),f.x),mix(fHash(i+vec2(0.0,1.0)),fHash(i+vec2(1.0,1.0)),f.x),f.y);
   }`)
  .replace('#include <begin_vertex>',`#include <begin_vertex>
   vec2 pA=position.xz*0.075-uOffsetA;
   vec2 pB=position.xz*0.16-uOffsetB;
   float nMacro=fNoise(pA+vec2(fNoise(pB)*1.3,fNoise(pB+5.2)*1.3));
   float gust=smoothstep(0.32,0.88,nMacro)*uGustEnv;
   float ph=fNoise(position.xz*1.65)*6.2831;
   float rustle=sin(uTime*2.83+ph+position.y*1.7)*0.55+sin(uTime*4.71+ph*1.7-position.x*1.3)*0.45;
   vec2 perp=vec2(-uWindDir.y,uWindDir.x);
   float push=uWind*aSway*(0.025+0.16*gust+0.044*rustle);
   float crossSway=uWind*aSway*(0.04*gust+0.028*sin(uTime*2.19+ph*2.1))*(fNoise(pB+3.7)-0.5);
   transformed.x+=uWindDir.x*push+perp.x*crossSway;
   transformed.z+=uWindDir.y*push+perp.y*crossSway;
   transformed.y+=sin(uTime*2.41+ph+position.z*0.9)*0.048*uWind*aSway*(0.5+gust);`)
 shader.fragmentShader=shader.fragmentShader
  .replace('#include <map_fragment>',`
   #ifdef USE_MAP
   vec4 paint=texture2D(map,vMapUv);
   vec3 pigment=paint.rgb/max(paint.a,.001);
   diffuseColor.a*=paint.a;
   diffuseColor.rgb*=vec3(.37+pigment.r*.85,.13+pigment.r*.68+pigment.g*.69,.36+pigment.r*.8);
   diffuseColor.rgb+=pigment.b*vec3(.42,.24,.054);
   #endif`)
  .replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
  .replace('#include <opaque_fragment>',`
   outgoingLight+=diffuseColor.rgb*vec3(.27,.19,.105);
   #include <opaque_fragment>`)
}
const occlusionUniforms={
 uOccCam:{value:new T.Vector3(0,32,46)},
 uOccTarget:{value:new T.Vector3(0,1.2,0)},
 uOccParams:{value:new T.Vector4(0,0.92,0.18,0.32)},
 uOccFootY:{value:0},
}
function applyOcclusionCutout(material,tag){
 material.stencilWrite=true
 material.stencilRef=0
 material.stencilFunc=T.AlwaysStencilFunc
 material.stencilZPass=T.ReplaceStencilOp
 const prevCompile=material.onBeforeCompile
 const prevKey=material.customProgramCacheKey
 material.customProgramCacheKey=()=>(prevKey?prevKey.call(material):tag)+'+occ-dither-v1'
 material.onBeforeCompile=(shader,rdr)=>{
  if(prevCompile)prevCompile.call(material,shader,rdr)
  Object.assign(shader.uniforms,occlusionUniforms)
  shader.vertexShader='varying vec3 vOccWorld;\n'+shader.vertexShader.replace(
   '#include <project_vertex>',
   '#include <project_vertex>\nvOccWorld=(modelMatrix*vec4(transformed,1.0)).xyz;'
  )
  shader.fragmentShader=`
   uniform vec3 uOccCam;
   uniform vec3 uOccTarget;
   uniform vec4 uOccParams;
   uniform float uOccFootY;
   varying vec3 vOccWorld;
  `+shader.fragmentShader.replace(
   '#include <clipping_planes_fragment>',
   `#include <clipping_planes_fragment>
   if(uOccParams.x>0.001){
    vec3 seg=uOccTarget-uOccCam;
    float segLen=length(seg);
    if(segLen>0.42){
     vec3 dir=seg/segLen;
     vec3 rel=vOccWorld-uOccCam;
     float along=dot(rel,dir);
     if(along>0.08&&along<segLen-0.10){
      vec3 perpVec=rel-dir*along;
      // Slightly taller vertical window frames standing human silhouette cleanly
      perpVec.y*=0.72;
      float perpDist=length(perpVec);
      float tRay=clamp(along/segLen,0.0,1.0);
      float coneR=mix(0.46,uOccParams.y,tRay);
      if(perpDist<coneR){
       float radialFade=1.0-smoothstep(coneR*0.34,coneR,perpDist);
       float depthFade=smoothstep(0.08,0.34,along)*(1.0-smoothstep(segLen-uOccParams.w-0.26,segLen-uOccParams.w,along));
       float footGuard=smoothstep(uOccFootY+0.08,uOccFootY+0.38,vOccWorld.y);
       float cutAmt=uOccParams.x*radialFade*depthFade*footGuard;
       float keepAlpha=1.0-cutAmt*(1.0-uOccParams.z);
       if(keepAlpha<0.995){
        float occIgn=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(0.06711056,0.00583715))));
        if(occIgn>=keepAlpha)discard;
       }
      }
     }
    }
   }`
  )
 }
 material.needsUpdate=true
}
plantTrees({scene,bark:mat,foliage,trees,pines,h,applyOcclusion:renderMode?null:applyOcclusionCutout})
for(let i=0;i<2200;i++){
 let x=rand(-30,30),z=rand(-25,18),s=rand(.12,.54)
 if(bank(x,z)>.28&&road(x,z)>.1&&(bank(x,z)<1.07||abs(road(x,z)-.4)<.27||trees.some(([a,b])=>hypot(x-a,z-b)<2))){
 ball(x,h(x,z),z,s*1.3,s,s,pick([0x71832b,0x929b26,0xb0b839,0x50672d]))}}
let scarfOrigin=null
// The field keeper
{
 const x=-.25,z=7.65,y=h(x,z)
 scarfOrigin={x,y,z}
 colliders.circles.push({x,z,r:.38})
 box(x,y+1.3,z,.14,2.8,.14,wood)
 beam([x-1.14,y+2.12,z+.21],[x+1.1,y+2.32,z-.21],.11,wood)
 shape(cone,x,y+1.93,z,.46,1,.37,0x356073)
 for(let k of [-1,1]){
 beam([x,y+2.24,z],[x+k*.81,y+2.24+k*.074,z-k*.16],.29,0x396575)
 for(let j=0;j<12;j++)beam([x+k*.77,y+2.21,z-k*.16],[x+k*rand(.92,1.14),y+rand(2.04,2.37),z-k*.19+rand(-.13,.13)],.032,0xffc252)}
 ball(x,y+2.64,z,.35,.37,.34,0xffd492,true)
 for(let k of [-1,1])ball(x+.06+k*.129,y+2.67,z+.309,.036,.054,.029,trim)
 ball(x,y+2.94,z,.68,.095,.66,0xf1a42a,true)
 shape(cone,x,y+3.15,z,.42,.57,.42,0xe49422)
 ball(x,y+3.02,z,.38,.087,.38,0x9c2f16)
 ball(x,y+2.36,z,.41,.17,.41,0xe63319,true)
 if(renderMode){
  for(let j=0;j<12;j++){
   let point=(i,t)=>[x+i*.143,y+2.34+.15*sin(.66*i)+i*.029+t,z-.12-i*.04]
   props.tri(point(j,0),point(j,.2),point(j+1,.2),C(0xf03517))
   props.tri(point(j,0),point(j+1,.2),point(j+1,0),C(0xe62a12))}
 }
}
for(let i=0;i<18;i++){
 let x=rand(10.9,14.2),z=rand(-.58,.84),s=rand(.18,.42),y=h(x,z)+s*.73
 for(let j=0;j<7;j++)ball(x+cos(.898*j)*s*.55,y,z+sin(.898*j)*s*.55,s*.51,s*.87,s*.51,0xe86b10)
 box(x,y+s*.88,z,.07,.22,.07,wood)
 stoneRegistry.add({x,z,rx:s*1.02,rz:s*1.02,yBase:h(x,z),yTop:y+s*.9,climbable:false,repelWeight:.85})
 if(s>.27)colliders.circles.push({x,z,r:s*.72})}
const litter=mapleLeaf()
for(let i=0;i<550;i++){
 let [a,b,s]=pick(trees),x=a+rand(-3,4)*s,z=b+rand(-3,3)*s,y=h(x,z)+.04
 if(bank(x,z)<0)continue
 let airborne=i%4===0
 if(airborne)y+=rand(1,4)
 let lc=pick([0xffb323,0xf17b12,0xd34913]),ry=r()*6,rx=r()
 if(renderMode||!airborne)shape(litter,x,y,z,.76,.76,.76,lc,rot(airborne?rx:.09,ry,0))}
const scenery=props.finish()
const waterEffects=createWaterEffects({scene,getHeight:h,river})
const updateWater=createStream({
 scene,ground,scenery,river,width,h,obstacles,windUniforms,litter,
 stoneRegistry,waterUniforms:waterEffects.uniforms
})
if(!renderMode)applyOcclusionCutout(scenery.material,'scenery')
let liveWindRef=null
const riceInteraction=createRiceInteraction({
 scene,getHeight:h,road,bank,
 wind:{
  getStrength:()=>liveWindRef?liveWindRef.getStrength():windUniforms.uWind.value,
  sampleAt:(x,z)=>liveWindRef?liveWindRef.sampleAt(x,z):null,
 }
})
const straw=mat.clone()
straw.stencilWrite=true
straw.stencilRef=0
straw.stencilFunc=T.AlwaysStencilFunc
straw.stencilZPass=T.ReplaceStencilOp
straw.customProgramCacheKey=()=>'straw-wind-trample-v4'
straw.onBeforeCompile=shader=>{
 Object.assign(shader.uniforms,windUniforms,riceInteraction.uniforms)
 shader.vertexShader=shader.vertexShader
  .replace('#include <common>',`#include <common>
   attribute float aSway;
   attribute vec2 aRepel;
   uniform float uTime;
   uniform float uWind;
   uniform vec2 uWindDir;
   uniform vec2 uOffsetA;
   uniform vec2 uOffsetB;
   uniform float uGustEnv;
   uniform sampler2D uTrampleMap;
   uniform vec4 uTrampleBounds;
   uniform vec4 uActorRice;
   uniform vec4 uActorRiceMotion;
   uniform vec4 uHandRice;
   uniform vec4 uRiceShockwave;
   varying float vGust;
   varying float vTrample;
   float wHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   float wNoise(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.0-2.0*f);
    return mix(mix(wHash(i),wHash(i+vec2(1.0,0.0)),f.x),mix(wHash(i+vec2(0.0,1.0)),wHash(i+vec2(1.0,1.0)),f.x),f.y);
   }`)
  .replace('#include <begin_vertex>',`#include <begin_vertex>
   vec2 root=(modelMatrix[3]+instanceMatrix[3]).xz;
   // The gust field is evaluated in world space at the root of each tuft.
   vec2 q=vec2(wNoise(root*0.095-uOffsetB),wNoise(root*0.095-uOffsetB+vec2(5.2,1.3)));
   float pocket=wNoise(root*0.068-uOffsetA+(q-0.5)*1.75);
   float eddy=wNoise(root*0.185-uOffsetB*1.35+vec2(2.7,8.4));
   float gustRaw=smoothstep(0.26,0.88,pocket*0.72+eddy*0.28);
   float gust=gustRaw*gustRaw*uGustEnv;
   float clumpSeed=wNoise(root*1.65)*6.2831;
   float stiff=0.78+0.44*wNoise(root*1.35+vec2(17.3,9.1));
   float trem=sin(uTime*2.37+clumpSeed)*0.5+sin(uTime*4.13+clumpSeed*1.618)*0.32+sin(uTime*6.91+clumpSeed*2.41)*0.18;
   float bend=uWind*stiff*(0.055*uGustEnv+0.64*gust+0.075*(0.45+gust)*trem);
   vec2 perp=vec2(-uWindDir.y,uWindDir.x);
   float swirl=(eddy-0.5)*0.42+sin(uTime*1.79+clumpSeed*1.3)*0.12;
   float lateral=uWind*stiff*(0.18+0.55*gust)*swirl;
   vec2 push=uWindDir*bend+perp*lateral;

   // Persistent 2D viscoelastic lodging (B) & underdamped cantilever whip-back recoil (A)
   vec2 tramUv=clamp((root-uTrampleBounds.xy)/uTrampleBounds.zw,0.0,1.0);
   vec4 tramSample=texture2D(uTrampleMap,tramUv);
   vec2 tramDir=tramSample.rg*2.0-1.0;
   float tramAmt=tramSample.b;
   float tramOsc=(tramSample.a-0.50196)*2.0;

   // Live analytical body V-furrow parting, free-hand panicle skimming ("拂穗") & landing shockwave
   vec2 livePush=vec2(0.0);
   float liveFlatten=0.0;
   float panicleTip=smoothstep(0.32,0.95,clamp(aSway,0.0,1.2));
   if(uActorRice.w>0.001){
    vec2 toRoot=root-uActorRice.xy;
    float dAct=length(toRoot);
    float rad=max(0.1,uActorRice.z);
    if(dAct<rad*1.45){
     float prox=1.0-smoothstep(0.0,rad,dAct);
     float halo=1.0-smoothstep(rad*0.42,rad*1.45,dAct);
     vec2 outDir=dAct>0.02?toRoot/dAct:uActorRiceMotion.xy;
     vec2 movePerp=vec2(-uActorRiceMotion.y,uActorRiceMotion.x);
     float sideSign= dot(toRoot,movePerp)>=0.0?1.0:-1.0;
     // Bilateral parting: central foot core bends forward, lateral shoulders part into V-furrow
     float centerCore=1.0-smoothstep(0.0,0.26,dAct);
     vec2 vFurrow=normalize(movePerp*sideSign*0.68+uActorRiceMotion.xy*0.32+outDir*0.35+vec2(1e-5,0.0));
     vec2 wakeDir=uActorRiceMotion.z>0.5
      ?outDir
      :normalize(mix(vFurrow,uActorRiceMotion.xy*0.78+outDir*0.22,centerCore*0.72)+vec2(1e-5,0.0));
     float brushOsc=sin(uTime*15.5+clumpSeed*2.3)*0.17*uActorRiceMotion.w*halo;
     vec2 brushPerp=vec2(-wakeDir.y,wakeDir.x);
     float pushMag=prox*uActorRice.w*mix(1.26,1.54,uActorRiceMotion.z);
     livePush+=wakeDir*pushMag+brushPerp*brushOsc;
     liveFlatten=max(liveFlatten,prox*uActorRice.w);
    }
   }
   // Right-hand panicle brushing ("拂穗") delicately deflects upper grain panicles
   if(uHandRice.w>0.001){
    vec2 toHand=root-uHandRice.xy;
    float dHand=length(toHand);
    if(dHand<uHandRice.z*1.35){
     float hProx=(1.0-smoothstep(0.0,uHandRice.z*1.35,dHand))*panicleTip;
     vec2 hDir=dHand>0.02?toHand/dHand:vec2(1.0,0.0);
     float hTrem=sin(uTime*18.5+clumpSeed*3.1)*0.14*uHandRice.w;
     livePush+=hDir*(hProx*uHandRice.w*0.58)+vec2(-hDir.y,hDir.x)*(hProx*hTrem);
    }
   }
   if(uRiceShockwave.w>0.001){
    vec2 toWave=root-uRiceShockwave.xy;
    float dWave=length(toWave);
    float ring=1.0-smoothstep(0.0,0.42,abs(dWave-uRiceShockwave.z));
    if(ring>0.001){
     vec2 wDir=dWave>0.02?toWave/dWave:vec2(0.0,1.0);
     livePush+=wDir*(ring*uRiceShockwave.w*1.38);
     liveFlatten=max(liveFlatten,ring*uRiceShockwave.w*0.86);
    }
   }

   float totalFlat=clamp(max(tramAmt,liveFlatten),0.0,1.0);
   push*=(1.0-0.62*totalFlat);
   float tramLen=length(tramDir);
   if(tramLen>0.01&&(tramAmt>0.003||abs(tramOsc)>0.008)){
    vec2 unitTram=tramDir/tramLen;
    // Combine slow basal creep lodging + fast underdamped cantilever whip-back recoil!
    // Panicle-heavy upper stem amplifies the elastic recoil oscillation relative to stiffer basal internodes.
    float recoilAmp=tramOsc*(0.42+0.68*panicleTip)*stiff;
    push+=unitTram*(tramAmt*1.58+recoilAmp*0.92);
   }
   push+=livePush;

   // Stone anti-clipping: subtle outward lean away from adjacent rocks & block inward wind/trample clip
   push+=aRepel*0.72;
   float repelLen=length(aRepel);
   if(repelLen>0.001){
    vec2 awayStone=aRepel/repelLen;
    float intoStone=min(0.0,dot(push,awayStone));
    push-=awayStone*intoStone*clamp(repelLen*2.5,0.0,0.97);
   }

   float satCoeff=mix(1.25,0.56,totalFlat);
   push*=inversesqrt(1.0+dot(push,push)*satCoeff);
   vec2 right=normalize(instanceMatrix[0].xz);
   // Basal-hinge cantilever curvature when lodged vs quadratic elastic beam curvature in breeze,
   // plus P-Delta tip-heavy panicle droop amplification under large deflection angles
   float swayNorm=clamp(aSway,0.0,1.15);
   float beamShape=mix(swayNorm,pow(max(swayNorm,0.0001),0.74),totalFlat*0.65);
   float pushSq=min(0.95,dot(push,push)*0.86);
   float pDeltaDroop=1.0+0.16*panicleTip*pushSq;
   transformed.xz+=beamShape*vec2(dot(push,right),dot(push,vec2(-right.y,right.x)));
   transformed.y-=beamShape*(1.0-sqrt(max(0.05,1.0-pushSq)))*pDeltaDroop;
   vGust=gust*uWind*clamp(aSway,0.0,1.0)*(1.0-0.5*totalFlat);
   vTrample=totalFlat*clamp(aSway,0.0,1.0);`)
 shader.fragmentShader=shader.fragmentShader
  .replace('#include <common>','#include <common>\nvarying float vGust;\nvarying float vTrample;')
  .replace('#include <color_fragment>',`#include <color_fragment>
   diffuseColor.rgb*=(1.0+0.16*clamp(vGust,0.0,1.5))*(1.0-0.11*vTrample);
   diffuseColor.rgb+=vec3(0.06,0.045,0.008)*clamp(vGust,0.0,1.3);`)
  .replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
}
const updateRice=plantRice({scene,straw,trees,h,road,bank,lane,rand,stoneRegistry})
scene.onBeforeRender=(_renderer,_scene,view)=>{updateRice(view);updateWater()}
renderer.shadowMap.autoUpdate=!renderMode
renderer.shadowMap.needsUpdate=true
if(renderMode){
 const view=params.get('view')||'birdseye'
 const pilgrim=createPilgrim({
  scene,renderer,getHeight:h,getDeck:deck,getLane:lane,river,width,colliders,
  stoneRegistry,riceInteraction,waterEffects
 })
 pilgrim.stageForRender(view)
 if(view==='closeup'){
  const x=-14.62,z=4.85
  camera.position.set(x,h(x,z)+1.2,z)
  camera.fov=58
  camera.lookAt(-10.13,2.69,.37)
  camera.updateProjectionMatrix()
 }
 if(view==='water'){
  camera.position.set(-7.22,2.35,9.18)
  camera.fov=50
  camera.lookAt(-6.32,.08,5.77)
  camera.updateProjectionMatrix()
 }
 renderer.shadowMap.needsUpdate=true
 renderer.render(scene,camera);window.done=true
}else{
 Promise.all([import('./controls.js'),import('./wind.js')]).then(([{attachControls},{createScarfMesh,createWindSystem}])=>{
  const scarfMat=mat.clone()
  scarfMat.stencilWrite=true
  scarfMat.stencilRef=0
  scarfMat.stencilFunc=T.AlwaysStencilFunc
  scarfMat.stencilZPass=T.ReplaceStencilOp
  const scarf=createScarfMesh(scene,scarfOrigin.x,scarfOrigin.y,scarfOrigin.z,scarfMat)
  const wind=createWindSystem({scene,getHeight:h,windUniforms,scarf})
  liveWindRef=wind
  const pilgrim=createPilgrim({
   scene,renderer,getHeight:h,getDeck:deck,getLane:lane,river,width,colliders,wind,
   stoneRegistry,riceInteraction,waterEffects
  })
  attachControls({scene,camera,renderer,stageRoot,isMobileDevice,getHeight:h,getDeck:deck,getLane:lane,wind,pilgrim,colliders,occlusionUniforms})
  window.done=true
 })
}
