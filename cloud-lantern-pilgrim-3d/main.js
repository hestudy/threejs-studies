import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
import {character} from './character.js'
import {gripHeight} from './hands.js'
import {staff,lantern} from './prop.js'
import {environment,halo,palette,random} from './materials.js'
import {atelier,sky,actionPlate} from './backdrop.js'
import {showcase,showPlate,exhibit,study} from './showcase.js'
import {actions} from './motions.js'
import {group,plume,PI,sin,cos,wire,star} from './sculpt.js'
import {WindSimulation,WIND_PRESETS} from './physics.js'

const query=new URLSearchParams(location.search),fixed=query.has('render')
document.body.classList.toggle('render',fixed)
const scene=new T.Scene(),camera=new T.OrthographicCamera(-960,960,540,-540,1,12000)
const renderer=new T.WebGLRenderer({alpha:false,antialias:true,preserveDrawingBuffer:fixed,powerPreference:'high-performance'})
document.body.appendChild(renderer.domElement)
renderer.setPixelRatio(fixed?1:Math.min(devicePixelRatio,1.65))
renderer.toneMapping=T.NeutralToneMapping
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
environment(renderer,scene)
const controls=new OrbitControls(camera,renderer.domElement)
controls.enableDamping=true;controls.dampingFactor=.082
controls.minZoom=.36;controls.maxZoom=7;controls.autoRotateSpeed=.95
const target=new T.WebGLRenderTarget(innerWidth,innerHeight,{type:T.HalfFloatType,samples:fixed?4:2})
const composer=new EffectComposer(renderer,target)
const bloom=new UnrealBloomPass(new T.Vector2(innerWidth,innerHeight),.24,.31,2.24)
composer.addPass(new RenderPass(scene,camera))
composer.addPass(bloom);composer.addPass(new OutputPass())
const m=palette()
const library=new Map()
function model(kind){
  if(!library.has(kind)){
    const obj=kind==='staff'?staff(m):kind==='lamp'?lantern(m):kind==='top'?lantern(m,{top:true}):character(m,kind==='hero')
    library.set(kind,obj)
  }
  return library.get(kind).clone()
}
const hemi=new T.HemisphereLight(),key=new T.DirectionalLight(),rim=new T.DirectionalLight(),fill=new T.DirectionalLight()
scene.add(hemi,key,rim,fill)
key.castShadow=true; key.shadow.mapSize.setScalar(fixed?4096:2048)
key.shadow.normalBias=1.75;key.shadow.bias=-.00019;key.shadow.radius=3
Object.assign(key.shadow.camera,{top:1480,bottom:-1480,left:-1480,right:1480,near:900,far:6800})
key.shadow.camera.updateProjectionMatrix()
const backdrops=new Map()
const WIND_ORDER=['calm','breeze','gale']
const windSim=new WindSimulation(query.get('wind')||'breeze')
let view,hero,daylight,spinning=false,wireframe=false,stage,actors=[],wings=[],motesList=[],windMorphs=[],anchors=[],pendulums=[],flames=[],sheets=false

const reel=fixed&&query.has('reel')
let live,plate
const moments=()=>view==='action-physics'?study:view==='actions-sheet'?exhibit:null
function lighting(){
  const name=daylight?'sky':moments()?view:fixed&&['character','prop','details','wind-study','hands'].includes(view)?view:'studio'
  if(!backdrops.has(name))backdrops.set(name,name==='sky'?sky():moments()?actionPlate(moments()):atelier(view,name!=='studio'))
  scene.background=backdrops.get(name)
  m.sun.value=daylight?1:.1
  scene.environmentIntensity=daylight?.46:.43
  hemi.color.set(daylight?'#c3dcff':'#e8efff')
  hemi.groundColor.set(daylight?'#ffc797':'#f2ba94')
  hemi.intensity=daylight?.38:.28
  key.position.set(daylight?1940:-1640,2480,daylight?1260:1590)
  key.color.set(daylight?'#ffdea5':'#fff6ea');key.intensity=daylight?1.66:1.87
  rim.position.set(daylight?1230:1450,1240,-1980)
  rim.color.set(daylight?'#ffae4a':'#ffd097');rim.intensity=daylight?4.1:1.63
  fill.position.set(daylight?-1600:1850,450,1050)
  fill.color.set(daylight?'#91b5ff':'#bddeff');fill.intensity=daylight?.88:.51
  if(view==='hands'&&!daylight){
    key.position.set(-1420,2150,2150)
    key.intensity=2.09
    rim.position.set(1550,1650,-1430)
    rim.intensity=3.25
    fill.intensity=.8
    scene.environmentIntensity=.6
  }
  if(view==='actions'||moments()){
    if(!daylight){
      key.position.set(-1180,2950,1860);key.intensity=2.03
      rim.intensity=2.05;fill.intensity=.65
    }
    key.shadow.radius=2
  }else key.shadow.radius=3
  bloom.strength=daylight?.30:.22
  document.body.classList.toggle('studio',!daylight)
}
function registerActor(root,sim=windSim){
  root.traverse(o=>{
    if(o.userData.windRig)windMorphs.push({obj:o,sim})
    if(o.userData.anchorField)anchors.push({obj:o,sim})
    if(o.userData.pendulum)pendulums.push({obj:o,sim})
    if(o.name==='Candlelight')flames.push({obj:o,sim})
  })
}
function place(kind,x,y,scale,angle=0,centerY=0,sim=windSim){
  const pivot=group(stage,kind,x,y,0)
  const obj=model(kind)
  obj.position.y=-centerY
  pivot.add(obj);pivot.rotation.y=angle;pivot.scale.setScalar(scale)
  registerActor(pivot,sim)
  actors.push({pivot,x,y,angle,kind,sim})
  return pivot
}
function butterflies(){
  const rand=random(422)
  const motes=group(stage,'Sunlit moths')
  for(const [x,y,z,k,a] of [[-675,214,85,.72,.58],[-519,325,180,.42,-.31],[170,313,138,.56,-.51],[196,410,72,.94,.23],[262,341,70,.49,.35],[507,82,220,.67,-.66],[635,146,123,.48,-.35],[-630,-142,20,.48,.38]]){
    const b=group(motes,'Lantern moth',x,y,z)
    b.rotation.z=a;b.scale.setScalar(k)
    for(const s of [-1,1]){
      const w=group(b,'Silk')
      plume(w,m.light,[[0,0,0,.1,.1],[s*10,11,0,5,2],[s*18,23,4,6,2],[s*23,33,7,.1,.1]])
      plume(w,m.light,[[0,0,0,.1,.1],[s*11,1,1,5,2],[s*22,5,5,.1,.1]])
      wire(w,m.core,[[0,0,3],[s*12,14,4],[s*21,30,7]],1)
      wings.push({w,b,x,y,z,s,a})
    }
    halo(b,0,8,0,102,'#ff921e',.68)
  }
  for(let i=0;i<99;i++){
    const x=(rand()-.5)*1450,y=149*sin(x*.007)+rand()*447-142,z=rand()*380-170,r=.3+rand()**2*1.6
    const mote=star(motes,m.light,x,y,z,r,r*1.42,.26)
    motesList.push({mote,phase:rand()*6.28,speed:.6+rand()*.9})
  }
}
function syncWindHud(){
  const btn=document.querySelector('#wind')
  if(!btn)return
  const preset=WIND_PRESETS[windSim.presetName]
  btn.textContent='Wind: '+preset.label
  btn.setAttribute('aria-pressed',String(windSim.presetName!=='calm'))
}
// Detail plates use the production meshes, including the original walnut UVs.
// Clip in sheet coordinates, leaving hero materials and shadow casters alone.
const studyFinishes=new Map()
function handStudy(){
  const flight=model('hero'),standing=model('neutral')
  const grip=flight.getObjectByName('grip hand')
  const wood=grip.parent.getObjectByProperty('material',m.wood)
  function panel(name,x,y,scale,yaw,roll,pitch,center,height,objects){
    const pivot=group(stage,name,x,y)
    pivot.scale.setScalar(scale)
    pivot.rotation.set(pitch,yaw,roll,'ZXY')
    const anchor=group(pivot,'Focal point',...center.map(n=>-n))
    const clip=[new T.Plane(new T.Vector3(1,0,0),274-x),new T.Plane(new T.Vector3(-1,0,0),274+x),
      new T.Plane(new T.Vector3(0,1,0),height/2-y),new T.Plane(new T.Vector3(0,-1,0),height/2+y)]
    for(const [obj,dy=0] of objects){
      const key=name+obj.material.name
      if(!studyFinishes.has(key)){
        const mat=obj.material.clone()
        mat.onBeforeCompile=obj.material.onBeforeCompile
        mat.customProgramCacheKey=obj.material.customProgramCacheKey
        mat.clippingPlanes=clip;mat.clipShadows=true
        studyFinishes.set(key,mat)
      }
      const copy=new T.Mesh(obj.geometry,studyFinishes.get(key))
      copy.castShadow=copy.receiveShadow=true
      copy.position.y=dy
      anchor.add(copy)
    }
    actors.push({pivot,kind:'hands'})
  }
  const hold=[[grip],[wood,-gripHeight]]
  panel('Knuckles',-605,0,5.99,-2.47,.17,.43,[-13,1,-4],750,hold)
  panel('Opposition',0,0,6.1,.19,-.18,-.26,[-11,1,1],750,hold)
  panel('Flight',605,193,4.02,.99,-.137,.17,[-354,548,-164],364,[[flight.getObjectByName('trailing hand')]])
  panel('Rest',605,-193,4.03,-2.64,1.20,.04,[-184,457,52],364,[[standing.getObjectByName('relaxed hand')]])
}
function layout(){
  if(stage)scene.remove(stage)
  stage=group(scene,'Exhibition')
  actors=[];wings=[];motesList=[];windMorphs=[];anchors=[];pendulums=[];flames=[]
  const acting=view==='actions'
  live?.showStage(acting)
  document.body.classList.toggle('acting',acting)
  document.body.classList.toggle('reel',acting&&reel)
  sheets=['action-physics','actions-sheet','character','prop','details','wind-study','hands'].includes(view)
  const kind=hero?'hero':'neutral'
  renderer.localClippingEnabled=view==='hands'
  if(acting){
    live??=showcase(m,windSim,query.get('action'),reel)
    stage.add(live.actor)
    actionHeight=subjectHeight();actionWidth=subjectWidth()
  }else if(moments()){
    plate??=group(null,'Five actions')
    if(!plate.children.length)showPlate(plate,m,moments())
    stage.add(plate)
  }else if(view==='hands'){
    handStudy()
  }else if(view==='character'){
    for(let i=0;i<3;i++)place(kind,[-568,0,568][i],-396,.702,i*PI*.5)
  }else if(view==='prop'){
    place('staff',-757,-396,.702)
    place('staff',-330,-396,.702,-PI/2)
    place('staff',94,-396,.702,PI)
    place('lamp',565,175,1.4)
    place('top',565,-248,1.47).rotation.x=PI/2
  }else if(view==='details'){
    place('neutral',-401,48,2.72,.78,976)
    place('staff',234,17,2.07,-.06,948)
  }else if(view==='wind-study'){
    // Side-by-side 3-phase gravity-to-wind comparison: Calm drape -> Breeze -> Peak Gust.
    const configs=[
      {preset:'calm',  t:1.4, x:-600, gusts:[]},
      {preset:'breeze',t:2.3, x:0,    gusts:[]},
      {preset:'gale',  t:2.05,x:600,  gusts:[{t:1.55,strength:1.25}]},
    ]
    for(const cfg of configs){
      const sim=new WindSimulation(cfg.preset)
      place(kind,cfg.x,hero?-18:-382,hero?.54:.64,hero?.82:.72,hero?580:0,sim)
      // Run anchors and hinges on the exact same timeline as the panels.
      sim.simulateTo(cfg.t,cfg.preset,cfg.gusts,dt=>{
        for(const a of anchors)if(a.sim===sim)sim.applyAnchor(a.obj,dt)
        for(const p of pendulums)if(p.sim===sim)sim.applyPendulum(p.obj,dt)
      })
    }
  }else if(view==='portrait'){
    place(kind,40,-5,2.72,.79,958)
  }else if(view==='lantern'){
    place('lamp',0,-8,2.88,.17)
  }else{
    const angle={hero:.82,front:0,side:PI/2,back:PI}[view]??.82
    place(kind,view==='hero'?-22:0,fixed?0:-6,hero?(fixed?.772:.736):.816,angle,hero?587:554)
    if(view==='hero'&&hero&&daylight)butterflies()
  }
  for(const material of Object.values(m))material.wireframe=wireframe
  lighting();resize()
  camera.position.set(0,0,3900);camera.up.set(0,1,0)
  controls.target.set(0,0,0);camera.zoom=1;camera.updateProjectionMatrix()
  if(acting||moments()){
    const h=acting?framing().center:view==='action-physics'?295:346
    controls.target.set(acting?54:0,h,0)
    camera.position.copy(controls.target).add(new T.Vector3(0,acting?491:193,3900))
  }
  controls.autoRotate=spinning&&!sheets
  controls.update()
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)))
  document.querySelector('#pose').disabled=['prop','lantern','details','hands'].includes(view)
  document.querySelector('#pose').textContent=hero?'Hero pose':'Neutral pose'
  document.querySelector('#sky').textContent=daylight?'Golden hour':'Atelier'
  for(const [id,state] of Object.entries({pose:hero,sky:daylight,spin:spinning,wire:wireframe})){
    document.querySelector('#'+id).setAttribute('aria-pressed',String(state))
  }
  syncWindHud()
}
// Keep the floor and the crook inside the space between the two toolbars.
// Reframe on action changes without resetting the user's zoom or orbit.
function subjectHeight(){
  // A retargeted leap still needs its overhead room until touchdown.
  if(live.rig.motion.fade?.wait>0)return live.rig.motion.fade.from==='swing'?2200:1680
  if(live.rig.motion.action==='swing'){
    if(fixed)return 2200
    const t=live.rig.motion.swingTime
    const ramp=(a,b)=>T.MathUtils.smoothstep(t,a,b)
    return 1290+240*ramp(.35,.75)+750*ramp(2.15,2.62)-990*ramp(3.06,3.62)
  }
  return {jump:1680,crouch:914,stand:1150,walk:1150,run:1200}[live.rig.motion.action]
}
let actionHeight,actionWidth
function subjectWidth(){
  return live.rig.motion.action==='swing'?2870:1380+100*T.MathUtils.smoothstep(subjectHeight(),1200,1680)
}
function framing(){
  if(reel)return {span:1440,center:575}
  if(fixed)return {span:Math.max(actionHeight+280,actionWidth*innerHeight/innerWidth),center:actionHeight/2}
  const top=innerWidth<=800?143:96
  const bottom=innerWidth<=800?161:145+16*T.MathUtils.smoothstep(actionWidth,1450,2870)
  const span=Math.max((actionHeight+88)*innerHeight/Math.max(innerHeight*.46,innerHeight-top-bottom),
    actionWidth*innerHeight/innerWidth)
  return {span,center:actionHeight/2+(top-bottom)*.5*span/innerHeight}
}
function resize(){
  renderer.setSize(innerWidth,innerHeight)
  composer.setSize(innerWidth,innerHeight)
  const aspect=innerWidth/innerHeight
  const span=sheets?1830:view==='portrait'?1010:view==='hero'||hero?1470:view==='lantern'?720:665
  const h=view==='actions'?framing().span:fixed?1080:Math.max(1115,span/aspect)*(innerWidth<720?1.24:1)
  camera.top=h/2;camera.bottom=-h/2;camera.left=-h*aspect/2;camera.right=h*aspect/2
  camera.updateProjectionMatrix()
}
function select(name){
  view=name
  hero=name==='hero'||(name==='wind-study'&&query.get('pose')==='hero')
  daylight=name==='hero'||(name==='wind-study'&&query.get('pose')==='hero')
  layout()
}
function applySimulation(dt,seconds,staticMode=false){
  if(view==='actions'){
    live.step(dt)
    if(!fixed&&(Math.abs(actionHeight-subjectHeight())>.01||Math.abs(actionWidth-subjectWidth())>.01)){
      const old=framing().center
      actionHeight+=(subjectHeight()-actionHeight)*(1-Math.exp(-dt*6))
      actionWidth+=(subjectWidth()-actionWidth)*(1-Math.exp(-dt*12))
      const {span,center}=framing(),delta=center-old
      camera.position.y+=delta;controls.target.y+=delta
      camera.top=span/2;camera.bottom=-span/2
      camera.right=camera.top*innerWidth/innerHeight;camera.left=-camera.right
      camera.updateProjectionMatrix()
    }
    return
  }
  if(!staticMode){
    for(const {pivot,x,y,angle,kind,sim} of actors){
      if(kind==='hero'||kind==='neutral'){
        const w=sim.windLevel+sim.gustEnergy*.6
        // Hero floats buoyantly on the thermal draft; neutral gently settles under gravity.
        const bob=kind==='hero'?(9.5+3.5*w)*sin(seconds*1.38):1.8*sin(seconds*1.35)
        pivot.position.y=y+bob
        pivot.position.x=x+(kind==='hero'?-5.5*w*sin(seconds*.92):0)
        pivot.scale.y=pivot.scale.x*(1+.0035*sin(seconds*1.57))
        if(kind==='hero'){
          pivot.rotation.z=-.018*sim.crossLevel-.012*sim.gustEnergy
          pivot.rotation.x=.014*sin(seconds*1.05)*w
        }
      }
    }
  }
  for(const {obj,sim} of windMorphs)sim.applyMorph(obj)
  for(const {obj,sim} of anchors)sim.applyAnchor(obj,dt)
  for(const {obj,sim} of pendulums)sim.applyPendulum(obj,dt,staticMode)
  for(const {obj,sim} of flames)sim.applyFlame(obj,staticMode?0:seconds)
  if(!staticMode){
    const w=windSim.windLevel+windSim.gustEnergy*.85
    for(const {w:wing,b,x,y,s,a} of wings){
      const flapSpeed=6.8+3.8*w
      wing.rotation.y=s*(.62+.68*sin(seconds*flapSpeed+a*12))
      b.position.x=x-28*w*sin(seconds*.65+a*7)-18*windSim.gustEnergy
      b.position.y=y+13*sin(seconds*1.85+a*23)+9*w*cos(seconds*1.2+a*9)
    }
    for(const {mote,phase,speed} of motesList){
      mote.position.x=-16*w*speed*sin(seconds*.7+phase)
      mote.position.y=9*speed*sin(seconds*1.1+phase)
    }
  }
}
let lastTime=0
function frame(t){
  const seconds=t*.001
  const dt=lastTime?Math.min(.05,seconds-lastTime):1/60
  if(sheets&&spinning)for(const {pivot,kind} of actors){
    if(kind!=='top')pivot.rotation.y+=dt*.36
  }
  lastTime=seconds
  controls.update()
  if(view!=='actions')windSim.step(dt)
  applySimulation(dt,seconds,false)
  composer.render()
  requestAnimationFrame(frame)
}
const aliases={'hands-grip-closeup':'hands','character-turnaround':'character','prop-turnaround':'prop','hero-3quarter':'hero','closeup-details':'details','mask':'portrait'}
const initial=query.get('view')||(query.has('action')?'actions':'hero')
select(aliases[initial]||initial)
if(fixed){
  if(view==='actions'){
    const steps=Math.round((Number(query.get('t'))||0)*60)
    for(let i=0;i<steps;i++)live.step(1/60)
    window.pilgrim=live.rig
  }else if(view==='wind-study'){
    for(const {obj,sim} of windMorphs)sim.applyMorph(obj)
    for(const {obj,sim} of flames)sim.applyFlame(obj,sim.time)
  }else if(query.has('t')){
    const tSec=parseFloat(query.get('t'))||0
    const gustAt=query.has('gust')?[{t:parseFloat(query.get('gust')),strength:1.25}]:[]
    windSim.reset(query.get('wind')||'breeze')
    const steps=Math.max(1,Math.round(tSec*60))
    const fired=new Set()
    for(let i=0;i<steps;i++){
      const now=i/60
      for(let g=0;g<gustAt.length;g++)if(!fired.has(g)&&now>=gustAt[g].t){fired.add(g);windSim.triggerGust(gustAt[g].strength)}
      windSim.step(1/60)
      applySimulation(1/60,now,false)
    }
  }else{
    // Canonical high-res plates show authentic gravity drape without random motion skew.
    if(view==='hero')windSim.setStaticDrape(.18,.12,0,0)
    else if(view==='prop')windSim.setStaticDrape(0,0,0,0)
    else windSim.setStaticDrape(.48,0,0,0)
    applySimulation(1/60,0,true)
  }
  // Expose deterministic frame stepper for smooth video/sequence capture in render.mjs.
  let time=0
  window.stepMotion=(dt,preset,gustStrength)=>{
    if(preset)windSim.setPreset(preset)
    if(gustStrength)windSim.triggerGust(gustStrength)
    if(view!=='actions')windSim.step(dt)
    applySimulation(dt,windSim.time,false)
    if(reel){
      time+=dt
      const ease=(a,b)=>.5-.5*cos(PI*T.MathUtils.clamp((time-a)/(b-a),0,1))
      const air=ease(6.62,7.29)-ease(7.62,8.41),low=ease(8.8,9.68)
      const attack=ease(10.65,11.31)
      const focus=575+234*air-134*low+645*attack
      camera.zoom=1440/(1440+512*air-241*low+1280*attack)
      controls.target.y=focus;camera.position.y=focus+491
      live.actor.rotation.y=.82+.22*ease(1.3,5.85)-.167*ease(7.6,10.8)-.5*attack
      camera.updateProjectionMatrix()
      controls.update()
    }
    composer.render()
  }
  composer.render()
  window.done=true
}else{
  addEventListener('resize',resize)
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>select(b.dataset.view))
  document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>live.play(b.dataset.action))
  document.querySelector('#pose').onclick=()=>{hero=!hero;if(view==='character'&&hero)view='hero';layout()}
  document.querySelector('#sky').onclick=e=>{
    daylight=!daylight
    const moths=stage.getObjectByName('Sunlit moths')
    if(moths){moths.removeFromParent();wings=[];motesList=[]}
    if(daylight&&view==='hero'&&hero)butterflies()
    lighting()
    e.currentTarget.setAttribute('aria-pressed',String(daylight))
    e.currentTarget.textContent=daylight?'Golden hour':'Atelier'
  }
  document.querySelector('#wind').onclick=()=>{
    const next=WIND_ORDER[(WIND_ORDER.indexOf(windSim.presetName)+1)%WIND_ORDER.length]
    windSim.setPreset(next)
    if(next==='gale')windSim.triggerGust(.9)
    syncWindHud()
  }
  document.querySelector('#gust').onclick=e=>{
    const btn=e.currentTarget
    windSim.triggerGust(1.25)
    btn.setAttribute('aria-pressed','true')
    setTimeout(()=>btn.setAttribute('aria-pressed','false'),340)
  }
  addEventListener('keydown',e=>{
    if(view==='actions'&&!e.repeat&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&/^[1-6]$/.test(e.key)){
      live.play(actions[Number(e.key)-1])
    }
    if(e.code==='Space'&&!e.repeat&&document.activeElement?.tagName!=='BUTTON'){
      e.preventDefault();windSim.triggerGust(1.25)
    }
  })
  document.querySelector('#spin').onclick=e=>{
    spinning=!spinning;controls.autoRotate=spinning&&!sheets
    e.currentTarget.setAttribute('aria-pressed',String(spinning))
  }
  document.querySelector('#wire').onclick=e=>{
    wireframe=!wireframe
    for(const material of [...Object.values(m),...studyFinishes.values()])material.wireframe=wireframe
    e.currentTarget.setAttribute('aria-pressed',String(wireframe))
  }
  requestAnimationFrame(frame)
}
