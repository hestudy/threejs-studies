import * as T from 'three'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {tau,sin,cos,PI,mix} from './sculpt.js'

export function random(seed=729){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}
export function canvas(w,h=w){
  const c=document.createElement('canvas')
  c.width=w; c.height=h
  return c.getContext('2d',{willReadFrequently:true})
}
export function texture(ctx,srgb=true){
  const t=new T.CanvasTexture(ctx.canvas)
  if(srgb)t.colorSpace=T.SRGBColorSpace
  t.anisotropy=8
  return t
}
function fill(c,color){
  c.fillStyle=color; c.fillRect(0,0,c.canvas.width,c.canvas.height)
}
export function gradient(c,stops,h=c.canvas.height){
  const g=c.createLinearGradient(0,0,0,h)
  stops.forEach(([v,color])=>g.addColorStop(v,color))
  fill(c,g)
}
function line(c,pts,w,col){
  c.strokeStyle=col;c.lineWidth=w
  c.beginPath()
  for(const [x,y] of pts)c.lineTo(x,y)
  c.stroke()
}
function sparkle(c,x,y,w,h,col,inset=0){
  c.save()
  c.translate(x,y)
  c.fillStyle=col
  c.beginPath()
  c.moveTo(0,-h)
  c.quadraticCurveTo(1,0,w,0);c.quadraticCurveTo(1,0,0,h)
  c.quadraticCurveTo(-1,0,-w,0);c.quadraticCurveTo(-1,0,0,-h)
  c.fill()
  if(inset){
    c.scale(inset,inset)
    c.fillStyle='#fff6d1'
    c.beginPath(); c.moveTo(-w,0);c.lineTo(0,h);c.lineTo(w,0);c.lineTo(0,-h);c.fill()
  }
  c.restore()
}
function grain(c,count,intensity=.07,length=60,lean=0){
  const rand=random(),{width:w,height:h}=c.canvas
  for(let j=0;j<count;j++){
    const x=rand()*w,y=rand()*(h+length)-length,l=length*rand()
    line(c,[[x,y],[x+lean*l+rand()*2-1,y+l]],.3+rand()*1.7,rand()>.5?'rgba(255,242,206,'+intensity+')':'rgba(49,22,38,'+intensity+')')
  }
}
// Work in cut-pattern space. Gold leaf and relief share a coverage mask so
// highlights stay registered to the embroidery when the cloth deforms.
function fabric(c,stitch,rough=.82){
  const {width:w,height:h}=c.canvas
  const rgb=c.getImageData(0,0,w,h),a=rgb.data
  const normal=canvas(w,h),orm=canvas(w,h)
  const n=normal.createImageData(w,h),r=orm.createImageData(w,h)
  const mask=stitch?.getImageData(0,0,w,h).data
  const rand=random(872),tile=48
  // Two-over, one-under twill. A compact tile is evaluated once per finish.
  const weave=new Float32Array(tile*tile)
  for(let i=0;i<tile*tile;i++){
    const u=i%tile,v=Math.floor(i/tile),l=tau/4
    const top=.5+.5*cos((u-v)*l/3)
    weave[i]=top*cos(l*u)+(1-top)*cos(l*v)
  }
  const waves=Array.from({length:w},(_,x)=>[
    sin(tau*x/w*13),cos(tau*x/w*21),sin(tau*x/w*7),cos(tau*x/w*3)])
  for(let y=0;y<h;y++){
    const j=y%tile,row=j*tile,up=((j+1)%tile)*tile,down=((j+tile-1)%tile)*tile
    const b=cos(y*.011),d=sin(y*.023),e=sin(y*.009),f=cos(y*.033)
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4,k=x%tile
      const coverage=mask?mask[i+3]/255:0,slub=weave[row+k]+rand()*.33-.16
      const [w0,w1,w2,w3]=waves[x]
      const value=1+.016*w0*b+.013*w1*d+.022*w2*e+.01*w3*f+.018*slub
      for(let p=0;p<3;p++)a[i+p]*=value
      const dx=weave[row+(k+1)%tile]-weave[row+(k+tile-1)%tile]
      const dy=weave[up+k]-weave[down+k]
      const tx=mask&&x>0&&x<w-1?(mask[i+7]-mask[i-1])/255:0
      const ty=mask&&y>0&&y<h-1?(mask[i+4*w+3]-mask[i-4*w+3])/255:0
      // Canvas Y points down and the texture V points up.
      n.data[i]=128-12*dx-68*tx
      n.data[i+1]=128+12*dy+68*ty
      n.data[i+2]=255;n.data[i+3]=255
      r.data[i]=255
      r.data[i+1]=255*(mix(rough,.32,coverage)+.06*slub)
      r.data[i+2]=201*coverage;r.data[i+3]=255
    }
  }
  c.putImageData(rgb,0,0);normal.putImageData(n,0,0);orm.putImageData(r,0,0)
  if(stitch)c.drawImage(stitch.canvas,0,0)
  const packed=texture(orm,false)
  return {map:texture(c),normalMap:texture(normal,false),normalScale:new T.Vector2(.65,.65),
    roughnessMap:packed,metalnessMap:packed,metalness:1,roughness:1}
}
// Embroidery is in pattern space, so piping and the linked stars follow every scallop.
function mantle(lower){
  const w=3072,h=1536,n=9, step=w/n
  const c=canvas(w,h),e=canvas(w,h),r=canvas(w,h)
  gradient(c,lower?[[0,'#161d37'],[.39,'#13274a'],[.59,'#234975'],[.73,'#755376'],[.85,'#d87648'],[.965,'#ffc154'],[1,'#ffe199']]
    :[[0,'#25395f'],[.18,'#14274a'],[.49,'#13386a'],[.74,'#12618a'],[.89,'#379bc3'],[1,'#776482']])
  gradient(e,lower?[[0,'#000000'],[.62,'#090418'],[.8,'#76261a'],[.925,'#ed7430'],[1,'#ffcd56']]:[[0,'#01040d'],[.79,'#093150'],[1,'#542b32']])

  const rand=random(233)
  for(let i=0;i<2100;i++){
    const x=w*rand(),y=h*rand()
    const d=1+rand()*(y/h> .76?3.5:2)
    if(rand()<.74&&y/h<.79)continue
    for(const ctx of [c,e]){
      ctx.fillStyle='rgba(255,217,136,'+(.2+rand()*.67)+')'
      ctx.beginPath();ctx.ellipse(x,y,d*.65,d*1.15,0,0,tau);ctx.fill()
    }
  }
  for(const ctx of [e,r]){
    const gold=ctx===e?'#de8b2b':'#ffcb60',shine=ctx===r?'#fff2b9':'#ffc351'
    for(let k=0;k<n;k++){
      const x=(k+.5)*step
      const arc=s=>[x+s*step*.5,h*(.916-.077*s*s)]
      line(ctx,Array.from({length:81},(_,i)=>arc(i/40-1)),4,gold)
      for(const sign of [-1,1]){
        const edge=x+sign*step/2
        line(ctx,[[edge,h],[edge,h*.84],[edge+sign*4,h*.73]],3,gold)
        sparkle(ctx,edge,h*.84,24,52,gold,.21)
        sparkle(ctx,...arc(sign*.56),16,24,gold)
        sparkle(ctx,...arc(sign*.35),7,11,shine)
        sparkle(ctx,x+sign*step*.31,h*.94,8,13,gold)
      }
      if(!lower){
        const pts=[[x-64,h*.916],[x,h*.866],[x+64,h*.916],[x,h*.964],[x-64,h*.916]]
        line(ctx,pts,3,gold)
        sparkle(ctx,...arc(0),42,66,gold,.36)
        sparkle(ctx,x,h*.978,10,16,shine)
      }else{
        line(ctx,[arc(0),[x,h]],3,gold)
        sparkle(ctx,...arc(0),24,46,shine,.23)
      }
    }
    line(ctx,[[0,h-7],[w,h-7]],14,gold)
    line(ctx,[[0,h-9],[w,h-9]],3,shine)
    for(const x of [7,w-7])line(ctx,[[x,0],[x,h]],13,gold)
  }
  // Fade only the luminous organza edge. The lining above remains opaque.
  const maps=fabric(c,r,lower?.71:.78)
  if(lower){
    c.globalCompositeOperation='destination-in'
    gradient(c,[[0,'#fff'],[.65,'#fff'],[.84,'#ffffffed'],[1,'#ffffffcb']])
  }
  return {...maps,emissiveMap:texture(e)}
}
function cloth(kind){
  const sash=kind==='sash',ivory=kind==='ivory',indigo=kind==='indigo'
  const w=sash?384:1536,h=sash?1152:768
  const c=canvas(w,h),gold=canvas(w,h)
  gradient(c,sash?[[0,'#15223e'],[.25,'#334974'],[.83,'#25345e'],[1,'#42598b']]:
    indigo?[[0,'#243659'],[.42,'#314773'],[.88,'#1c3055'],[1,'#293e66']]:
    [[0,'#ead2b8'],[.42,'#fff5e2'],[.8,'#fff2dd'],[1,'#f4daba']])
  if(ivory){
    line(gold,[[0,751],[w,751]],6,'#e4a23b')
    line(gold,[[0,684],[w,684]],3.6,'#e4a23b')
    for(let j=0;j<=16;j++){
      const x=96*j,w=j%2?11:28,h=j%2?18:51
      if(j%2===0)line(gold,[[x-w,684],[x,684-h],[x+w,684],[x,684+h],[x-w,684]],3.3,'#e9ac47')
      sparkle(gold,x,684,w,h,'#f4b442',.29)
    }
  }
  if(sash){
    const rand=random(89)
    for(let j=0;j<89;j++)sparkle(gold,rand()*w,rand()*h,1+rand()*3,2+rand()*4,'#ffcb72')
    for(const y of [h-32,h-13])line(gold,[[0,y],[w,y]],y===h-32?4:10,'#f6bd51')
    sparkle(gold,w*.5,h*.83,83,94,'#ffcc61',.25)
    sparkle(gold,w*.5,h*.72,19,29,'#ffdb85')
    for(const s of [-1,1])sparkle(gold,w*(.5+.28*s),h*.89,17,22,'#ffd47c')
  }
  return fabric(c,ivory||sash?gold:null,sash||indigo?.68:.83)
}
function bootLeather(){
  const c=canvas(1536,768)
  gradient(c,[[0,'#c8a483'],[.25,'#ddb68c'],[.82,'#bb916e'],[1,'#946d54']])
  grain(c,58000,.045,50)
  for(const y of [751,759])line(c,[[0,y],[1536,y]],y===751?6:2,'#805338')
  for(let i=0;i<=1536;i+=12)line(c,[[i,741],[i+5,741]],2,'#ffe4b5')
  return texture(c)
}
function wood(){
  const c=canvas(512,2048),rand=random(341)
  fill(c,'#68402e')
  for(let i=0;i<1400;i++){
    const x=rand()*512,y=rand()*2400-400,amp=rand()*11,r=rand()
    const pts=Array.from({length:43},(_,j)=>[x+amp*sin((y+j*13)*.009+x*.021)+2*sin(j*.35),y+j*13])
    line(c,pts,1+rand()*8,r<.5?'#2e171a25':'#efa45c32')
  }
  grain(c,28000,.13,130)
  return texture(c)
}
function ceramic(){
  const c=canvas(1024)
  gradient(c,[[0,'#fff4dd'],[.5,'#fff3dc'],[1,'#ead3af']])
  const rand=random(371)
  for(let i=0;i<41000;i++){
    c.fillStyle=rand()>.5?'#eed6be44':'#fffaeb55'
    c.fillRect(rand()*1024,rand()*1024,1+rand()*2,1+rand()*3)
  }
  return texture(c)
}
// The V axis follows each hand-drawn guide. Periodic across U, including
// the normal derivative, so the cylindrical seam disappears at grazing angles.
function hair(){
  const w=768,h=512,c=canvas(w,h),normal=canvas(w,h)
  gradient(c,[[0,'#cbbfb9'],[.44,'#f6eee2'],[.78,'#fbf4e8'],[1,'#fff8eb']])
  const img=c.getImageData(0,0,w,h),n=normal.createImageData(w,h)
  const fiber=x=>.38*sin(13*x+.83*sin(5*x))+.25*sin(29*x+.64*cos(9*x))+
    .19*sin(83*x+1.7*sin(14*x))+.16*cos(157*x+1.3*cos(32*x))+.12*sin(242*x)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const v=y/h,i=4*(y*w+x),a=x*tau/w+.027*sin(6*v)+.012*sin(2*v+tau*x/w*9)
    const f=fiber(a),q=1+.054*f+.021*sin(5*a+v*2)
    for(let k=0;k<3;k++)img.data[i+k]*=q
    n.data[i]=128+36*(fiber(a+.008)-fiber(a-.008))
    n.data[i+1]=128+2*sin(5*v)*f;n.data[i+2]=255;n.data[i+3]=255
  }
  c.putImageData(img,0,0);normal.putImageData(n,0,0)
  const map=texture(c),normalMap=texture(normal,false)
  map.wrapS=normalMap.wrapS=T.RepeatWrapping
  return {map,normalMap,normalScale:new T.Vector2(.46,.3)}
}

// Shifted longitudinal Kajiya–Kay lobes. The derivative frame follows each
// ribbon, including the individual strands of the braid and tassels.
const silkLight=`
  vec3 Tflow = -normalize(tbn[1] + vec3(1.e-7));
  vec3 keyDir = normalize(mix(vec3(-.55,.74,.48),vec3(.56,.73,.39),lateSun));
  vec3 halfDir = normalize(geometryViewDir+keyDir);
  float along = dot(normalize(Tflow+.13*normal),halfDir);
  float glimmer = dot(normalize(Tflow-.23*normal),halfDir);
  float wrap = smoothstep(-.68,1.,dot(normal,keyDir));
  float ribbon = (.225*exp(-27.*along*along)+.056*exp(-12.*glimmer*glimmer))*wrap;
  float tip = smoothstep(.58,1.,1.-vMapUv.y);
  float low = 1.-smoothstep(.115,.64,dot(outgoingLight,vec3(.25,.61,.14)));
  vec3 bounce = mix(vec3(.84,.72,.84),vec3(1.,.79,.54),.41*wrap+tip*.44);
  outgoingLight = outgoingLight*.81 + diffuseColor.rgb * bounce * (.051+.081*low+.038*wrap+.035*tip);
  outgoingLight *= mix(vec3(.82,.79,.9),vec3(1.),smoothstep(.08,.72,1.-vMapUv.y));
  outgoingLight += ribbon*vec3(1.,.88,.7)*(.55+.45*diffuseColor.g);
  outgoingLight += (.04+.18*lateSun)*tip*vec3(1.,.61,.21)*(.5+.5*wrap);
  outgoingLight += (.065+.4*lateSun)*grazing*vec3(1.,.72,.45)*(.43+sunward);
`
// A cool diffuse floor keeps the inside of the pleats chromatic. The thread
// reflection is confined to the mask, including its antialiased edge.
const clothLight=`
  float foldShade=1.-smoothstep(.01,.36,dot(outgoingLight,vec3(.28,.56,.16)));
  outgoingLight += foldShade*(1.-metalnessFactor)*(.064*diffuseColor.rgb+vec3(.006,.005,.016));
  float gleam=pow(saturate(dot(normal,normalize(vec3(-.4,.56,.78)))),8.);
  outgoingLight += metalnessFactor*vec3(1.,.58,.135)*(.36+.6*gleam+.38*grazing);
`
// Broad, low-energy grazing light on the matte obsidian. Keep the warm
// edge local to the hands, with the same base pigment as the neck and legs.
const handLight=`
  float softEdge=pow(1.-saturate(dot(normal,geometryViewDir)),2.);
  outgoingLight+=softEdge*mix(vec3(.009,.011,.026),vec3(.043,.025,.012),sunward);
`
const organzaLight=`
  float thin=smoothstep(.58,.99,1.-vMapUv.y);
  vec3 towardSun=normalize(vec3(.59,.53,-.71));
  float through=pow(saturate(dot(-normal,towardSun)),2.);
  float fresnel=pow(1.-saturate(dot(normal,geometryViewDir)),2.);
  outgoingLight+=vec3(1.,.41,.104)*thin*(.077+.19*fresnel+lateSun*(.068+.41*through+.18*fresnel));
  diffuseColor.a*=1.-thin*(.026+.22*fresnel)*(1.-metalnessFactor);
`
export function environment(renderer,scene){
  const pmrem=new T.PMREMGenerator(renderer),studio=new RoomEnvironment()
  const room=pmrem.fromScene(studio,.02)
  scene.environment=room.texture
  studio.dispose();pmrem.dispose()
  return room
}
export function palette(){
  const std=(color,roughness=.65,metalness=0,options={})=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide,...options})
  const basic=(hex,k=1)=>new T.MeshBasicMaterial({color:new T.Color(hex).multiplyScalar(k),side:T.DoubleSide})
  const porcelain=ceramic(),silk=hair(),linen=cloth('linen'),sash=cloth('sash'),boots=bootLeather()
  const floss=(color,roughness,sheen)=>new T.MeshPhysicalMaterial({
    ...silk,color,roughness,sheen,sheenColor:'#ffecd8',sheenRoughness:.47,specularIntensity:.42,
    side:T.DoubleSide
  })
  const textile=(maps,color,sheen,warm=false,extra={})=>new T.MeshPhysicalMaterial({
    ...maps,color,sheen,sheenRoughness:warm?.66:.54,sheenColor:warm?'#ffe1b6':'#819bde',
    specularIntensity:warm?.38:.48,side:T.DoubleSide,...extra
  })
  const m={
    gold:std('#f3a831',.245,.88,{envMapIntensity:1.5}),
    edge:std('#ffe199',.22,.68,{emissive:'#ec921e',emissiveIntensity:.24}),
    brass:std('#d99131',.255,.93,{envMapIntensity:1.55}),
    bronze:std('#90421a',.38,.73),
    thread:std('#fbbb55',.44,.49,{emissive:'#d47318',emissiveIntensity:.19}),
    porcelain:new T.MeshPhysicalMaterial({map:porcelain,color:0xf2eee7,roughness:.42,clearcoat:.27,clearcoatRoughness:.32,side:T.DoubleSide}),
    socket:std('#2c1b22',.47), obsidian:std('#3d3846',.77),
    hand:new T.MeshPhysicalMaterial({color:'#3d3846',roughness:.565,specularIntensity:.78,
      sheen:.085,sheenRoughness:.78,sheenColor:'#d9b8b2'}),
    hair:floss('#ded5dd',.47,.35),hairShade:floss('#c5b9c5',.54,.28),
    braid:floss('#ebd5c9',.47,.32),silkPearl:floss('#ffedcc',.46,.39),silkGold:floss('#ffb950',.43,.44),
    tunic:textile(cloth('ivory'),'#e9dbd1',.24,true),
    linen:textile(linen,'#e7dcd0',.24,true),
    fold:std('#be916a',.87),boot:std('#f0e1d2',.65,0,{map:boots}),
    strap:std('#b17a4b',.64),sole:std('#673f31',.72),
    sash:textile(sash,'#ffffff',.32),indigo:textile(cloth('indigo'),'#e5e7f5',.3),navy:std('#101e39',.75),
    mantle:textile(mantle(false),'#ffffff',.26,false,{emissive:'#ffffff',emissiveIntensity:.42}),
    lining:textile(mantle(true),'#ffffff',.24,true,{emissive:'#ffffff',emissiveIntensity:.49,transparent:true,depthWrite:false}),
    wood:std('#ffefd3',.48,0,{map:wood()}),
    crystal:new T.MeshPhysicalMaterial({color:'#f4efff',vertexColors:true,flatShading:true,roughness:.17,metalness:.13,
      transparent:true,opacity:.31,depthWrite:false,side:T.DoubleSide,ior:1.53,iridescence:.09,
      clearcoat:.41,clearcoatRoughness:.18,envMapIntensity:1.45}),
    facets:basic('#ffda92',1.85),light:basic('#ffc554',3.45),core:basic('#fff7c5',4.4),
    fire:basic('#ffa82d',2.3),wax:std('#ffebbd',.4,0,{emissive:'#ffad4a',emissiveIntensity:.38}),
  }
  for(const [key,mat] of Object.entries(m))mat.name=key
  const sun={value:0}
  Object.defineProperty(m,'sun',{value:sun})
  for(const mat of Object.values(m)){
    if(mat.isMeshBasicMaterial)continue
    const light=[m.hair,m.hairShade,m.braid,m.silkPearl,m.silkGold].includes(mat)?silkLight:
      mat===m.hand?handLight:mat===m.lining?clothLight+organzaLight:mat.metalnessMap?clothLight:''
    mat.customProgramCacheKey=()=>light
    // A narrow warm grazing lobe simulates light scattered through down and fine cloth.
    mat.onBeforeCompile=shader=>{
      shader.uniforms.lateSun=sun
      shader.fragmentShader='uniform float lateSun;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        float grazing = pow(max(0.,1.-abs(normal.z)),3.);
        float sunward = smoothstep(-.75,.78,dot(normal.xy,vec2(.73,.68)));
        ${light}
        outgoingLight += lateSun * grazing * (.13 + 1.4 * sunward) * vec3(1.,.47,.12);
        outgoingLight += metalnessFactor * .29 * vec3(1.,.58,.13) * pow(max(dot(normal,normalize(vec3(-.37,-.49,.81))),0.),15.);
        #include <opaque_fragment>`)
    }
  }
  m.crystal.customProgramCacheKey=()=>'frost'
  m.crystal.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float frost=pow(1.-abs(normal.z),1.5);
      float glint=pow(max(dot(normal,normalize(vec3(-.35,.73,.6))),0.),22.);
      outgoingLight += vec3(.12,.15,.43)*frost + vec3(.65,.73,1.)*glint;
      diffuseColor.a = .19+.57*frost+.15*glint;
      #include <opaque_fragment>`)
  }
  return m
}
export function halo(parent,x,y,z,size,color='#ff9f24',opacity=.8){
  if(!halo.map){
    const c=canvas(128),g=c.createRadialGradient(64,64,0,64,64,64)
    for(const [s,a] of [[0,1],[.13,.81],[.34,.38],[.63,.09],[1,0]])g.addColorStop(s,'rgba(255,255,255,'+a+')')
    fill(c,g); halo.map=texture(c)
  }
  const o=new T.Sprite(new T.SpriteMaterial({map:halo.map,color,opacity,blending:T.AdditiveBlending,depthWrite:false}))
  o.position.set(x,y,z);o.scale.set(size,size,1);o.renderOrder=5;parent.add(o)
  return o
}
