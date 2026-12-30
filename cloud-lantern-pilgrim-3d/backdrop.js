import {canvas,texture,random,gradient} from './materials.js'
import {sat,smooth,mix,PI,sin,cos,tau} from './sculpt.js'

function wash(c,x,y,r,stops,sy=1){
  c.save(); c.translate(x,y); c.scale(1,sy)
  const g=c.createRadialGradient(0,0,0,0,0,r)
  for(const [t,color] of stops)g.addColorStop(t,color)
  c.fillStyle=g;c.fillRect(-r,-r,2*r,2*r);c.restore()
}
function stroke(c,x,y,X,Y,width=1,color='#99581748'){
  c.beginPath();c.moveTo(x,y);c.lineTo(X,Y)
  c.strokeStyle=color;c.lineWidth=width;c.stroke()
}
function text(c,str,x,y,sz,spacing,color='#24324e'){
  c.fillStyle=color;c.font=sz+'px Georgia, serif';c.letterSpacing=spacing+'px'
  c.textAlign='center';c.fillText(str,x,y)
}
function mark(c,x,y,r){
  c.fillStyle='#c68732';c.beginPath()
  c.moveTo(x,y-r);c.lineTo(x+r*.7,y);c.lineTo(x,y+r);c.lineTo(x-r*.7,y);c.fill()
  c.fillStyle='#fff3cf';c.beginPath();c.arc(x,y,r*.27,0,tau);c.fill()
}
function label(c,str,x,y){
  text(c,str,x,y,21,4)
}
export function atelier(view,sheet){
  const c=canvas(2880,1620)
  c.scale(1.5,1.5)
  gradient(c,[[0,'#efdeca'],[.34,'#f9eedf'],[.8,'#f9ebd9'],[1,'#f2decb']],1080)
  wash(c,957,490,1130,[[0,'#fffaf0aa'],[1,'#fff5e100']],.67)
  const rand=random(671)
  for(let i=0;i<150000;i++){
    const x=rand()*1920,y=rand()*1080
    stroke(c,x,y,x+rand()*8,y+rand()*4-2,.5+rand(),rand()<.5?'#a9663007':'#ffffff26')
  }
  if(!sheet)return texture(c)
  const hands=view==='hands',chars=view==='character',props=view==='prop',windStudy=view==='wind-study'
  if(chars||props||windStudy){
    const floor=936, height=windStudy?708:778
    const end=chars||windStudy?1837:1174
    for(const h of (chars||windStudy?[1070,879,810,660,579,454,368,310,175,0]:[1124,1020,905,860,757,613,328,86,0])){
      const y=floor-height*h/1108
      stroke(c,84,y,end,y,h===0?1.8:.8,h===0?'#a6643577':'#bf86583d')
    }
    const X=windStudy?[360,960,1560]:chars?[392,960,1528]:[260,630,1000]
    const names=windStudy?['CALM · GRAVITY DRAPE','BREEZE · GENTLE SWAY','GUST · PEAK BILLOW']:['FRONT VIEW','SIDE VIEW','BACK VIEW']
    for(const [i,str] of names.entries()){
      label(c,str,X[i],989)
      if(chars||windStudy)wash(c,X[i],floor,162,[[0,'#5d37296b'],[.57,'#944b3128'],[1,'#76412a00']],.083)
    }
    if(props){
      stroke(c,1203,145,1203,984)
      for(const [str,y] of [['LANTERN  ELEVATION',597],['TOP  VIEW',975]]){
        label(c,str,1525,y)
        stroke(c,1287,y+20,1510,y+20);stroke(c,1540,y+20,1763,y+20);mark(c,1525,y+20,6)
      }
    }
  }
  const title=props?'STARLIGHT LANTERN STAFF':'CLOUD-LANTERN PILGRIM'
  const subtitle=windStudy?'GRAVITY DRAPE    /    WIND SWAY STUDY':chars?'CHARACTER    /    ORTHOGRAPHIC TURNAROUND':props?'PROP    /    ORTHOGRAPHIC TURNAROUND':'PORTRAIT    /    STARLIGHT CRYSTAL'
  if(chars||props||windStudy){
    text(c,title,960,85,51,8)
    text(c,subtitle,960,119,16,5,'#ab6921')
    for(const x of [480,1295])stroke(c,x,113,x+142,113,1.5,'#c6883b')
  }
  if(hands){
    text(c,title,960,85,51,8)
    text(c,'HANDS    /    GESTURE STUDY',960,119,16,5,'#ab6921')
    for(const x of [587,1191])stroke(c,x,113,x+142,113,1.5,'#c6883b')
    for(const x of [658,1262])stroke(c,x,148,x,1009)
    for(const [x,name,detail] of [[355,'STAFF GRIP','KNUCKLE ARCH'],[960,'STAFF GRIP','THUMB OPPOSITION'],[1565,'OPEN HAND','FLIGHT  /  REST']]){
      for(const y of [164,916])stroke(c,x-274,y,x+274,y,1.2)
      mark(c,x,916,6)
      label(c,name,x,968)
      text(c,detail,x,1001,15,3.6,'#995817')
    }
    stroke(c,1291,540,1839,540)
  }
  if(!chars&&!props&&!windStudy&&!hands){
    stroke(c,1015,115,1015,966)
    text(c,'CRESCENT MASK',485,99,24,6)
    text(c,'STARLIGHT LANTERN',1458,99,24,6)
  }
  for(const y of [24,1056]){
    stroke(c,25,y,946,y,1.8,'#c38736')
    stroke(c,974,y,1895,y,1.8,'#c38736')
    mark(c,960,y,10)
  }
  for(const x of [25,1895])stroke(c,x,24,x,1056,1.8,'#c38736')
  return texture(c)
}
// Paint a fixed celestial backdrop once. A warped density field and a second,
// sunward sample form the pink undersides and back-lit edges of cloud banks.
export function sky(){
  const c=canvas(1920,1080),rand=random(8123)
  const lattice=Float32Array.from({length:65536},()=>rand()-.5)
  const at=(x,y)=>lattice[(x&255)+((y&255)<<8)]
  function noise(x,y){
    const i=Math.floor(x),j=Math.floor(y),a=smooth(x-i),b=smooth(y-j)
    return mix(mix(at(i,j),at(i+1,j),a),mix(at(i,j+1),at(i+1,j+1),a),b)
  }
  function fbm(x,y,n){
    let a=.55,q=0
    for(let j=0;j<n;j++){
      q+=a*noise(x,y)
      const next=x*1.84+y*.94
      y=y*1.84-x*.94+72;x=next;a*=.51
    }
    return q
  }
  gradient(c,[[0,'#0b2859'],[.28,'#224f89'],[.56,'#689ad0'],[.72,'#f7b585'],[.86,'#ffcf8d'],[1,'#e78e83']])
  wash(c,1340,798,910,[[0,'#fffbd7'],[.14,'#ffdc8ef2'],[.39,'#ffae686f'],[1,'#ffbf7700']])
  c.save();c.translate(1330,791)
  for(let i=0;i<44;i++){
    c.rotate(rand()*.22)
    c.fillStyle='#ffeba309';c.beginPath();c.moveTo(0,0);c.lineTo(-rand()*221,-2048);c.lineTo(9,-2048);c.fill()
  }
  c.restore()
  wash(c,1340,790,141,[[0,'#fffef0'],[.24,'#fffed8'],[.26,'#ffed98cb'],[1,'#ffd99300']])
  const data=c.getImageData(0,0,1920,1080),pix=data.data
  const fronts=[
    [[-70,668,204],[83,793,206],[280,841,183],[437,908,201],[623,906,144],[790,921,128],[1030,860,93],[1150,885,104],[1480,872,119],[1600,820,124],[1817,760,202],[1921,640,220]],
    [[-60,946,300],[182,976,249],[430,1104,278],[616,1130,206],[889,1192,239],[1053,1058,184],[1245,1000,124],[1413,996,178],[1619,935,189],[1782,935,272],[1996,850,219]]
  ]
  for(let y=0,i=0;y<1080;y++)for(let x=0;x<1920;x++,i+=4){
    const grain=rand()*5-2
    const n=fbm(x/271+y/310,y/134,6),veil=Math.max(0,n+.02)*.27
    for(let k=0;k<3;k++)pix[i+k]=mix(pix[i+k],238,veil)+grain
    if(y<331)continue
    const wx=x/72,wy=y/65,detail=fbm(wx,wy,7),curl=fbm(wx+detail,wy+detail,5)
    for(let layer=0;layer<2;layer++){
      let d=-1000
      for(const [cx,cy,r] of fronts[layer]){
        const dx=x-cx,dy=y-cy
        if(dx*dx>(r+130)**2)continue
        d=Math.max(d,r-Math.sqrt(dx*dx+dy*dy))
      }
      d+=n*170+detail*79+curl*52
      if(d< -43)continue
      const a=smooth((d+34)/68)*.45+.55*smooth((d+2)/12)
      const rim=Math.exp(-Math.abs(d-10)/44)
      const hot=Math.exp(-Math.abs(x-1340)/510)
      const q=sat(.22+rim*.62+detail*.7+hot*.58+curl*.46)
      const tint=[mix(131,255,sat(q*1.86)),mix(115,225,q),mix(151,159,q)]
      for(let k=0;k<3;k++)pix[i+k]=mix(pix[i+k],tint[k]+37*rim+grain,a*(layer?1:.81))
    }
  }
  c.putImageData(data,0,0)
  for(let i=0;i<325;i++){
    const x=rand()*1920,y=rand()*939,r=.3+rand()**5*2
    wash(c,x,y,r*3.5,[[0,'#fff4c7b8'],[.28,'#ffde933f'],[1,'#ffe7c000']])
  }
  return texture(c)
}

// The action plate uses one shared ground rule. A second register of
// captions keeps the translated action names clear of the cast shadows.
export function actionPlate(exhibit){
  const c=canvas(2880,1620)
  c.scale(1.5,1.5)
  gradient(c,[[0,'#efdeca'],[.34,'#f9eedf'],[.8,'#f9ebd9'],[1,'#f2decb']],1080)
  wash(c,957,490,1130,[[0,'#fffaf0aa'],[1,'#fff5e100']],.67)
  const rand=random(671)
  for(let i=0;i<130000;i++){
    const x=rand()*1920,y=rand()*1080
    stroke(c,x,y,x+rand()*8,y+rand()*4-2,.5+rand(),rand()<.5?'#a9663007':'#ffffff26')
  }
  text(c,'CLOUD-LANTERN PILGRIM',960,85,51,8)
  const study=!!exhibit[0].label
  text(c,study?'GRAVITY   /   ACTION PHYSICS':'LOCOMOTION   /   FIVE ACTIONS',960,124,17,5,'#a36121')
  for(const x of [544,1234])stroke(c,x,118,x+142,118,1.5,'#c6883b')
  for(const y of [24,1056]){
    stroke(c,25,y,946,y,1.8,'#c38736')
    stroke(c,974,y,1895,y,1.8,'#c38736')
    mark(c,960,y,10)
  }
  for(const x of [25,1895])stroke(c,x,24,x,1056,1.8,'#c38736')
  const floor=study?835:886
  for(const dy of [488,368,265,136,0])stroke(c,66,floor-dy,1854,floor-dy,dy===0?1.55:.8,dy===0?'#a6643577':'#bf865835')
  exhibit.forEach(({x,name,label,detail},i)=>{
    wash(c,x,floor,154,[[0,'#5d372943'],[.57,'#944b3120'],[1,'#76412a00']],.096)
    text(c,label||name.toUpperCase(),x,study?932:962,study?21:25,study?2.3:5)
    text(c,detail||['站立','走动','跑步','跳跃','蹲下'][i],x+1,study?980:1002,19,5,'#9e5a22')
    const y=study?973:995
    for(const dx of (study?[-110,66]:[-88,44]))stroke(c,x+dx,y,x+dx+44,y,1,'#bc844a')
    mark(c,x,study?876:918,6)
  })
  return texture(c)
}
