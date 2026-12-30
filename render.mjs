import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const mime={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css'}
const server=createServer(async(req,res)=>{
 try{const pathname=new URL(req.url,'http://127.0.0.1').pathname
 const file=pathname==='/'?'index.html':pathname.slice(1)
 if(file.includes('..'))throw Error()
 const ext=file.slice(file.lastIndexOf('.'))
 res.setHeader('Content-Type',mime[ext]||'application/octet-stream')
 res.end(await readFile(file))}catch{res.writeHead(404);res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080}})
 const errors=[]
 page.on('console',m=>{
  if(m.type()==='error')errors.push(m.text())
  else console.log(m.text())
 })
 page.on('pageerror',e=>errors.push(e.message))
 for(const [view,path] of [
  ['birdseye','zelda-autumn-field-birdseye.png'],
  ['closeup','zelda-autumn-closeup.png'],
  ['water','zelda-autumn-water-closeup.png']
 ]){
  await page.goto(`http://127.0.0.1:${server.address().port}/?render=1&view=${view}`)
  await page.waitForFunction(()=>window.done,null,{timeout:180000})
  const status=await page.evaluate(()=>{
   const gl=document.querySelector('canvas').getContext('webgl2')
   return gl.isContextLost()?'context lost':gl.getError()
  })
  if(status||errors.length)throw new Error(`WebGL ${status} ${errors.join('\n')}`)
  await page.screenshot({path,timeout:120000})
  console.log(path)
 }
}finally{await browser.close();server.close()}
