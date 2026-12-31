import * as T from 'three'
import {riggedCharacter} from './rig.js'
import {WindSimulation} from './physics.js'
import {actions,durations} from './motions.js'
import {canvas,texture} from './materials.js'
import {group,PI,tau} from './sculpt.js'

export const exhibit=[
  // Shared scale, poses sampled in cycles after settling the cloth.
  {name:'stand',x:205,origin:175,u:.712,yaw:.646},
  {name:'walk',x:535,origin:489,u:.012,yaw:.904},
  {name:'run',x:919,origin:908,u:.385,yaw:1.073},
  {name:'jump',x:1350,origin:1363,u:.478,yaw:.844},
  {name:'crouch',x:1695,origin:1661,u:.497,yaw:.856}
]
export const study=[
  {name:'run',label:'RUN · STRIDE WAVE',detail:'步伐起伏',x:222,origin:252,u:.138,yaw:1.065},
  {name:'jump',label:'JUMP · LAUNCH',detail:'起跳',x:583,origin:557,u:.275,yaw:.431},
  {name:'jump',label:'JUMP · DESCENT',detail:'下落',x:1012,origin:1025,u:.609,yaw:.968},
  {name:'jump',label:'JUMP · LANDING',detail:'落地缓冲',x:1383,origin:1342,u:.797,yaw:.839},
  {name:'crouch',label:'CROUCH · GRAVITY POOL',detail:'蹲伏垂坠',x:1712,origin:1674,u:.369,yaw:.868}
]
const names=['站立','走动','跑步','跳跃','蹲下','挥棍']
const cues=[0,1.8,4.2,6.6,8.8,11.0]
const ink='#a6652a'
function seal(){
  const c=canvas(1536),r=768
  c.translate(r,r)
  const haze=c.createRadialGradient(0,0,0,0,0,r)
  haze.addColorStop(0,'#fff9e833');haze.addColorStop(.73,'#fff4db50')
  haze.addColorStop(.86,'#d4b89159');haze.addColorStop(1,'#eedac000')
  c.fillStyle=haze;c.fillRect(-r,-r,2*r,2*r)
  for(const [radius,width,color] of [[608,2,'#a67547a1'],[629,4,'#fff7dce0'],[637,1.6,'#a5693adc'],[672,1.5,'#ba8f6095']]){
    c.strokeStyle=color;c.lineWidth=width
    c.beginPath();c.arc(0,0,radius,0,tau);c.stroke()
  }
  for(let i=0;i<80;i++){
    c.rotate(tau/80)
    if(i%10===0){
      c.beginPath();c.moveTo(0,573);c.lineTo(14,632);c.lineTo(0,694);c.lineTo(-14,632);c.closePath()
      c.fillStyle='#fff6d9';c.fill();c.lineWidth=2;c.strokeStyle=ink;c.stroke()
    }else{
      c.fillStyle='#b88048aa';c.fillRect(-1,645,2,i%5===0?23:9)
    }
  }
  return texture(c)
}
let ring,contact
function receiver(g,sheet){
  const mat=new T.ShadowMaterial({color:0x573d46,opacity:sheet?.19:.31,depthWrite:false})
  const plane=new T.Mesh(new T.PlaneGeometry(7200,7200),mat)
  plane.rotation.x=-PI/2
  plane.receiveShadow=true;plane.renderOrder=1
  g.add(plane)
}
function ground(g,sheet){
  function layer(size,mat,h){
    const plane=new T.Mesh(new T.PlaneGeometry(size,size),mat)
    plane.rotation.x=-PI/2;plane.position.y=h;g.add(plane)
    return plane
  }
  if(!sheet){
    receiver(g,false)
    ring??=seal()
    layer(1670,new T.MeshBasicMaterial({map:ring,transparent:true,depthWrite:false}),-.2)
  }
  if(!contact){
    const c=canvas(256),fade=c.createRadialGradient(128,128,0,128,128,128)
    fade.addColorStop(0,'#522d28af');fade.addColorStop(.39,'#64323467');fade.addColorStop(1,'#71363400')
    c.fillStyle=fade;c.fillRect(0,0,256,256);contact=texture(c)
  }
  return ['L','R'].map(()=>{
    const shade=layer(1,new T.MeshBasicMaterial({map:contact,transparent:true,depthWrite:false}),.1)
    shade.renderOrder=2
    return shade
  })
}
function create(m,wind,action,sheet){
  const rig=riggedCharacter(m,action,wind)
  const actor=group(null,'Pilgrim • '+action),shadows=ground(actor,sheet)
  actor.add(rig.root)
  rig.root.add(...shadows)
  const update=()=>{
    const p=rig.motion.value
    shadows.forEach((s,i)=>{
      const side=i?'R':'L',h=p['h'+side]
      s.position.set(i?-p.width:p.width+p.stepX,.1,p['z'+side]+33+29*p['foot'+side])
      s.scale.set(168+h,266+h,1)
      s.material.opacity=.69/(1+h*.024)
    })
  }
  return {actor,rig,update}
}

export function showPlate(g,m,moments){
  receiver(g,true)
  for(const {name,origin,u,yaw} of moments){
    const {actor,rig,update}=create(m,new WindSimulation(name==='jump'?'breeze':'calm'),name,true)
    actor.scale.setScalar(moments===study?.346:.375)
    actor.position.x=origin-960
    actor.rotation.y=yaw??(name==='run'?1.04:.95)
    g.add(actor)
    const steps=Math.round((u+(name==='stand'||name==='crouch'?0:1))*durations[name]*60)
    for(let i=0;i<steps;i++)rig.step(1/60,i===steps-1)
    update()
  }
}
export function showcase(m,wind,initial,reel){
  const {actor,rig,update}=create(m,wind,initial,false)
  const caption=document.querySelector('#caption'),buttons=document.querySelectorAll('[data-action]')
  const angle=()=>rig.motion.action==='swing'?.37+.25*rig.motion.value.charge:.925
  actor.rotation.y=angle()
  const sync=()=>{
    const action=rig.motion.action
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.action===action)))
    if(reel)caption.textContent=action.toUpperCase()+'  ·  '+names[actions.indexOf(action)]
  }
  const play=name=>{rig.play(name);sync()}
  sync();update()
  const label=document.querySelector('header small'),original=label.textContent
  const titles=['','01 / 03　旋风平扫','02 / 03　回风反扫','03 / 03　腾空劈山']
  let elapsed=0,cue=-1,stage=0
  function showStage(visible=true){
    const current=visible?rig.motion.stage:0
    if(current===stage)return
    stage=current
    label.textContent=stage?'✦  '+titles[stage]:original
  }
  function step(dt){
    if(reel){
      const index=cues.findLastIndex(t=>elapsed+1e-6>=t)
      if(cue!==index){play(actions[index]);cue=index}
      // One leap with a full recovery before settling into the crouch.
      if(index===3&&elapsed+dt>=cues[3]+durations.jump-1e-6)rig.play('stand')
    }
    actor.rotation.y+=(angle()-actor.rotation.y)*(1-Math.exp(-dt*9))
    rig.step(dt)
    showStage()
    elapsed+=dt;update()
  }
  return {actor,rig,play,step,showStage}
}
