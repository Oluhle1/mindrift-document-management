import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync, mkdirSync} from 'node:fs'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import app from './dist/server/index.js'

const root=process.env.DATA_DIR||'data'
mkdirSync(root,{recursive:true,mode:0o700})
const db=new DatabaseSync(join(root,'documents.sqlite'))
db.exec('PRAGMA journal_mode=WAL')
if(!db.prepare("SELECT name FROM sqlite_master WHERE name='docs'").get()){
 db.exec('BEGIN;'+readFileSync('drizzle/0000.sql','utf8')+';COMMIT;')
}
db.exec('CREATE TABLE IF NOT EXISTS originals(id TEXT PRIMARY KEY, mime TEXT, bytes BLOB)')
const DB={prepare(query){
 const stmt=db.prepare(query)
 return {all:()=>({results:stmt.all()}),bind:(...args)=>({
 first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})
 })}
}}
const FILES={
 put(id,bytes,options){
 db.prepare('INSERT OR IGNORE INTO originals VALUES(?,?,?)').run(id,options.httpMetadata.contentType,new Uint8Array(bytes))
 },
 get(id){
 const file=db.prepare('SELECT mime,bytes FROM originals WHERE id=?').get(id)
 return {body:file.bytes,httpMetadata:{contentType:file.mime}}
 }
}
const execute=promisify(execFile)
let busy=false
async function readDocument(bytes,type){
 if(busy)throw Error('Another document is processing. Try again shortly.')
 busy=true
 let dir
 try{
 dir=await mkdtemp(join(tmpdir(),'mindrift-'))
 const input=join(dir,'input')
 await writeFile(input,new Uint8Array(bytes))
 const run=async (bin,...args)=>(await execute('prlimit',['--as=805306368','--cpu=15','--fsize=33554432','--',bin,...args],{
 cwd:dir,timeout:20000,maxBuffer:1000000,env:{PATH:'/usr/bin:/bin',OMP_THREAD_LIMIT:'1',LANG:'C.UTF-8'}
 })).stdout
 const ocr=image=>run('tesseract',image,'stdout','-l','eng','--psm','6')
 if(type!=='application/pdf')return await ocr(input)
 const count=Number((await run('pdfinfo',input)).match(/^Pages:\s+(\d+)/m)?.[1])
 if(!count||count>5)throw Error('PDF page limit')
 let text=''
 for(let page=1;page<=count;page++){
 const range=['-f',String(page),'-l',String(page)]
 let part=await run('pdftotext',...range,'-layout',input,'-')
 if(part.trim().length<35){
 await run('pdftoppm',...range,'-singlefile','-scale-to','2000','-png',input,'scan')
 part=await ocr('scan.png')
 }
 text+=part+'\n'
 }
 return text
 }catch{throw Error('Unreadable document. Use a clear image or an unlocked PDF of up to five pages.')}
 finally{busy=false;if(dir)await rm(dir,{recursive:true,force:true})}
}
createServer(async(req,res)=>{
 try{
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Referrer-Policy','no-referrer')
 if(req.url==='/health'){res.end('ok');return}
 const chunks=[]
 let size=0
 for await(const chunk of req){
 size+=chunk.length
 if(size>5500000){res.writeHead(413);res.end('{"error":"Maximum 5 MB"}');return}
 chunks.push(chunk)
 }
 const headers=new Headers(req.headers)
 headers.set('cf-connecting-ip',req.socket.remoteAddress)
 const request=new Request('https://internal'+req.url,{method:req.method,headers,body:size?Buffer.concat(chunks):undefined})
 const response=await app.fetch(request,{DB,FILES,readDocument})
 res.writeHead(response.status,Object.fromEntries(response.headers))
 res.end(Buffer.from(await response.arrayBuffer()))
 }catch{res.writeHead(400);res.end('{"error":"Request could not be processed"}')}
}).listen(Number(process.env.PORT||3000),'0.0.0.0')
