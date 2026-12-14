import app from './dist/server/index.js'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new DatabaseSync(':memory:')
db.exec(readFileSync('drizzle/0000.sql','utf8'))
const DB={prepare:q=>({bind:(...p)=>({first:()=>db.prepare(q).get(...p),run:()=>({meta:db.prepare(q).run(...p)}),all:()=>({results:db.prepare(q).all(...p)})}),all:()=>({results:db.prepare(q).all()})})}
let cookie=''
async function call(path,data,deny=false){
 const r=await app.fetch(new Request('https://test/'+path,{headers:{cookie,'X-DMS':'1'},method:data?'POST':'GET',body:data instanceof FormData?data:JSON.stringify(data)}),{DB,FILES:{put(){}},readDocument:()=>data.get('text')})
 const j=await r.json()
 assert.equal(r.ok,!deny,j.error||path)
 if(path==='login')cookie=r.headers.get('set-cookie').split(';')[0]
 return j
}
const logins=Object.fromEntries(readFileSync(process.argv[2],'utf8').trim().split('\n').map(x=>x.split(' ')))
const login=role=>call('login',{role,password:logins[role]})
await login('Admin')
const fd=new FormData()
fd.set('file',new File(['%PDF-1.4 test'],'a.pdf',{type:'application/pdf'}))
fd.set('text','Supplier: Test\nCredit note # CN-01\nTotal 115.00\nVAT 15.00')
const {id}=await call('upload',fd)
await call('upload',fd,true)
const fields={number:'CN-01',date:'2026-12-10',vendor:'Test',kind:'Credit note',amount:'115',vat:'15'}
const decide=(rev,action,comment='',deny=false)=>call('decision',{id,rev,action,fields,comment},deny)
await decide(0,'Submit')
await decide(1,'Approve','',true)
await login('Reviewer')
await decide(1,'Reject','',true)
await decide(1,'Reject','Correct VAT')
await login('Admin')
await decide(2,'Submit')
await login('Reviewer')
await decide(3,'Approve')
await login('Manager')
await decide(4,'Approve')
await login('Finance')
await decide(5,'Approve')
await login('Viewer')
await call('upload',fd,true)
const d=(await call('state')).docs[0]
assert.deepEqual([d.stage,d.amount,d.vat,d.history.length],[4,-11500,-1500,7])
console.log('Five roles, duplicate, rejection, resubmission, approval and signed totals passed')

const source=readFileSync('ui.js','utf8')
const model=source.slice(source.indexOf('function unusualAmounts'),source.indexOf('const outliers='))
const score=Function(model+';return unusualAmounts')()
assert.deepEqual([...score([100,101,102,103,104,5000])],[5000])
assert.equal(score([100,100,100,100]).size,0)
fd.set('file',new File(['%PDF-1.4 another'],'b.pdf',{type:'application/pdf'}))
await login('Admin')
const duplicate=await call('upload',fd)
await call('decision',{id:duplicate.id,rev:0,action:'Submit',fields:{...fields,number:'cn 01'}},true)
await call('decision',{id:duplicate.id,rev:0,action:'Submit',fields:{...fields,number:'CN-02'}})
assert.equal((await call('state')).docs.find(x=>x.id===duplicate.id).flag,true)
console.log('Isolation Forest, normalized numbers and vendor warnings passed')

const cloud=Function(readFileSync('worker/index.js','utf8').split('export default')[0]+readFileSync('worker/index.js','utf8').split('export default {fetch:handle}')[1].split('async function handle')[0]+';return cloudRead')()
const ai={toMarkdown:async()=>({data:'Tax Invoice 47 Total 12.50',format:'text'}),run:async()=>({choices:[{message:{content:JSON.stringify({kind:'Invoice',number:'INV-47',vendor:'Acme',date:'2026-12-01',amount:12.50,vat:1.63})}}]})}
assert.match(await cloud(ai,new ArrayBuffer(8),'application/pdf'),/Total: 12.50/)
assert.match(await cloud(ai,new ArrayBuffer(8),'image/png'),/VAT: 1.63/)
await assert.rejects(()=>cloud({...ai,toMarkdown:async()=>({data:'Pro forma invoice and quotation 100'})},new ArrayBuffer(8),'application/pdf'))
console.log('Cloud reader response handling passed with simulated AI responses')
