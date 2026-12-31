import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFile,mkdir} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve,extname,sep} from 'node:path'
const folder=fileURLToPath(new URL('.',import.meta.url)),root=resolve(folder,'..')
const mime={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css'}
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname)
    const file=resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''))
    if(!file.startsWith(root+sep))throw Error('Outside workspace')
    res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream')
    res.end(await readFile(file))
  }catch{res.writeHead(404);res.end()}
})
const views={
  character:'character-turnaround',
  prop:'prop-turnaround',
  hero:'hero-3quarter',
  details:'closeup-details',
  'wind-study':'wind-sway-study',
  hands:'hands-grip-closeup',
  'actions-sheet':'actions-sheet',
  'action-physics':'action-physics-study',
}
const requested=process.argv.slice(2)
const special=new Set(['interactive','video','actions-video'])
const viewArgs=requested.filter(a=>!special.has(a))
const renderAll=requested.length===0
await mkdir(resolve(folder,'renders'),{recursive:true})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const url=origin+'/cloud-lantern-pilgrim-3d/'
let browser
try{
  browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:1920,height:1080}})
  const errors=[]
  page.on('console',msg=>{
    if(msg.type()==='error'||/webgl.*error|gl_invalid|context lost/i.test(msg.text()))errors.push(msg.text())
    if(['warning','error'].includes(msg.type()))console.log(msg.text())
  })
  page.on('pageerror',e=>{console.error(e);errors.push(e.stack)})
  page.on('response',response=>{if(response.status()>=400)errors.push(response.status()+' '+response.url())})
  page.on('request',req=>{if(!req.url().startsWith(origin)&&!req.url().startsWith('data:'))errors.push('External request '+req.url())})
  async function check(){
    const status=await page.evaluate(()=>{
      const gl=document.querySelector('canvas').getContext('webgl2')
      return gl.isContextLost()?'context lost':gl.getError()
    })
    if(status||errors.length)throw Error('WebGL '+status+' '+errors.join('\n'))
  }
  for(const [view,name] of Object.entries(views)){
    if(!renderAll&&!viewArgs.includes(view))continue
    await page.goto(url+'?render=1&view='+view,{timeout:120000})
    if(errors.length)throw Error(errors.join('\n'))
    await page.waitForFunction(()=>window.done,null,{timeout:120000})
    await check()
    const path=resolve(folder,'renders',name+'.png')
    await page.screenshot({path,timeout:120000})
    console.log(name+'.png • WebGL 0, no errors')
  }
  for(const mode of ['video','actions-video']){
    if(!requested.includes(mode))continue
    const actions=mode==='actions-video'
    const name=actions?'actions-demo.mp4':'wind-sway-demo.mp4'
    const vidPath=resolve(folder,'renders',name)
    await page.setViewportSize({width:1280,height:720})
    await page.goto(url+(actions?'?render=1&view=actions&reel=1&wind=breeze':'?render=1&view=hero&wind=calm&t=0.05'),{timeout:120000})
    await page.waitForFunction(()=>window.done,null,{timeout:120000})
    await check()
    const ff=spawn('ffmpeg',[
      '-y','-f','image2pipe','-vcodec','png','-r','30','-i','-',
      '-c:v','libx264','-pix_fmt','yuv420p','-crf','19','-preset','medium','-movflags','+faststart',vidPath
    ],{stdio:['pipe','ignore','pipe']})
    let ffErr=''
    ff.stderr.on('data',d=>{ffErr+=d.toString()})
    const totalFrames=actions?450:180
    for(let i=0;i<totalFrames;i++){
      // Timeline (6s @ 30fps): 0..1.2s Calm gravity settle -> 1.2..2.6s Breeze -> 2.6..4.4s Gale + Gust -> 4.4..6.0s Calm gravity return
      const sec=i/30
      const preset=actions?null:sec<1.2?'calm':sec<2.6?'breeze':sec<4.4?'gale':'calm'
      const gust=actions?0:i===78?1.35:i===114?.95:0
      await page.evaluate(({dt,preset,gust})=>window.stepMotion(dt,preset,gust),{dt:1/30,preset,gust})
      const buf=await page.screenshot({type:'png'})
      if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r))
    }
    ff.stdin.end()
    const code=await new Promise(r=>ff.on('close',r))
    if(code!==0)throw Error('ffmpeg failed: '+ffErr)
    await check()
    console.log(name+' • '+totalFrames+' frames @ 30fps, WebGL 0, no errors')
  }
  if(requested.includes('interactive')){
    await page.setViewportSize({width:1920,height:1080})
    await page.goto(url)
    for(const choice of ['#wind','#gust','#wind','#wind','#spin','#spin','#sky','#pose','#wire','#wire','[data-view="character"]','[data-view="front"]','[data-view="side"]','[data-view="back"]','[data-view="prop"]','[data-view="portrait"]','[data-view="lantern"]','[data-view="hero"]']){
      await page.locator(choice).click()
      await page.evaluate(()=>new Promise(requestAnimationFrame))
      await check()
    }
    await page.keyboard.press('Space')
    for(let i=0;i<6;i++)await page.evaluate(()=>new Promise(requestAnimationFrame))
    await check()
    await page.locator('[data-view=actions]').click()
    const controls=async()=>{
      const names=['stand','walk','run','jump','crouch','swing']
      const assertActive=async action=>{
        const active=page.locator('[data-action][aria-pressed=true]')
        if(await active.count()!==1||await active.getAttribute('data-action')!==action)throw Error('Action failed '+action)
        await page.evaluate(()=>new Promise(requestAnimationFrame))
        await check()
      }
      for(const action of names){
        await page.locator('[data-action='+action+']').click()
        await assertActive(action)
      }
      for(const i of [2,4,6,1,5,3]){
        await page.keyboard.press(String(i));await assertActive(names[i-1])
      }
      for(const id of ['wind','gust','sky','spin','spin','sky','wire','wire','wind','wind']){
        await page.locator('#'+id).click()
        await check()
      }
      const collisions=await page.evaluate(()=>{
        const visible=[...document.querySelectorAll('button,header')].filter(o=>o.offsetWidth)
        const result=[]
        visible.forEach((o,i)=>{
          const a=o.getBoundingClientRect()
          if(a.left<0||a.top<0||a.right>innerWidth||a.bottom>innerHeight||o.scrollWidth>o.clientWidth+1)result.push(o.textContent)
          for(const other of visible.slice(i+1)){
            const b=other.getBoundingClientRect()
            if(a.right>b.left&&a.left<b.right&&a.bottom>b.top&&a.top<b.bottom)result.push(o.textContent+' × '+other.textContent)
          }
        })
        return result
      })
      if(collisions.length)throw Error('HUD overlap or overflow: '+collisions.join(', '))
    }
    await controls()
    await page.setViewportSize({width:390,height:844})
    await controls()
    await page.mouse.move(151,380)
    await page.mouse.down()
    await page.mouse.move(263,419,{steps:6})
    await page.mouse.up()
    await page.mouse.wheel(0,150)
    await page.evaluate(()=>new Promise(requestAnimationFrame))
    await check()
    await page.locator('[data-view=hero]').click()
    await page.evaluate(()=>new Promise(requestAnimationFrame))
    await check()
    console.log('Interactive controls • Actions, 1–6, Wind, Gust, lighting, orbit, mobile 390 × 844 • WebGL 0, no errors')
    await page.goto(url+'?render=1&view=actions&action=stand&wind=calm',{timeout:120000})
    await page.waitForFunction(()=>window.done,null,{timeout:120000})
    const measurements=await page.evaluate(async()=>{
      const {checkMotion}=await import('./motion-checks.js')
      return checkMotion(window.pilgrim)
    })
    await check()
    console.log('Motion cycles • max tread error and minimum clearances in model units',measurements)
  }
}finally{await browser?.close();server.close()}
