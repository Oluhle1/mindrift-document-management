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
fd.set('file',new File(['%PDF-1.4 test\n%%EOF'],'a.pdf',{type:'application/pdf'}))
fd.set('text','Supplier: Test\nCredit note # CN-01\nTotal 115.00\nVAT 15.00')
const {id}=await call('upload',fd)
assert.equal((await call('upload',fd,true)).error,'Duplicate file')
const fields={number:'CN-01',date:'2026-12-10',vendor:'Test',kind:'Credit note',amount:'115',vat:'15'}
const decide=(rev,action,comment='',deny=false)=>call('decision',{id,rev,action,fields,comment},deny)
assert.deepEqual((await decide(0,'Submit')).notified,['Reviewer'])
await decide(1,'Approve','',true)
await login('Reviewer')
await decide(1,'Reject','',true)
assert.deepEqual((await decide(1,'Reject','Correct VAT')).notified,['Admin'])
await login('Admin')
assert.deepEqual((await decide(2,'Submit')).notified,['Reviewer'])
await login('Reviewer')
assert.deepEqual((await decide(3,'Approve')).notified,['Manager'])
await login('Manager')
assert.deepEqual((await decide(4,'Approve')).notified,['Finance','Admin'])
await login('Finance')
assert.deepEqual((await decide(5,'Approve')).notified,[])
await login('Viewer')
await call('upload',fd,true)
const d=(await call('state')).docs[0]
assert.deepEqual([d.stage,d.amount,d.vat,d.history.length],[4,-11500,-1500,7])
const rejected=d.history.find(e=>e.action==='Reject')
assert.equal(rejected.user,'Reviewer')
assert.equal(rejected.comment,'Correct VAT')
assert.match(rejected.time,/^\d{4}-\d{2}-\d{2}T/)
assert.deepEqual(d.history.filter(e=>e.action==='Approve').map(e=>e.user),['Reviewer','Manager','Finance'])
console.log('Five roles, duplicate file, rejection audit, resubmission, three approvals and signed totals passed')

const source=readFileSync('ui.js','utf8')
for(const feature of ['AI Insights','Audit trail','Notifications','Credit notes','exactly 3 stages'])assert.match(source,new RegExp(feature))
const rules=Function(source.split('const html=')[0]+';return {normalize,duplicateInvoiceMessage,vendorAmountWarning}')()
const prior=[{id:'a',num:'INV01',data:JSON.stringify({vendor:'Acme Trading',number:'INV-01',amount:-11500})}]
for(const typed of ['inv-01','INV 01','Inv–01','inv / 01'])assert.equal(rules.normalize(typed),'INV01')
assert.match(rules.duplicateInvoiceMessage(prior,'b','inv - 01'),/inv - 01 matches existing INV-01/)
assert.equal(rules.duplicateInvoiceMessage(prior,'b','INV-02'),'')
for(const vendor of ['acme trading','ACME-TRADING','Acme  Trading'])assert.match(rules.vendorAmountWarning(prior,'b',vendor,-11500),/same vendor and amount as INV-01/)
assert.equal(rules.vendorAmountWarning(prior,'b','Acme Trading',11500),'')
assert.equal(rules.vendorAmountWarning(prior,'a','Acme Trading',-11500),'')
console.log('Invoice number formatting and vendor-amount warnings passed')
const model=source.slice(source.indexOf('function unusualAmounts'),source.indexOf('const outliers='))
const score=Function(model+';return unusualAmounts')()
assert.deepEqual([...score([100,101,102,103,104,5000])],[5000])
assert.equal(score([100,100,100,100]).size,0)
fd.set('file',new File(['%PDF-1.4 another\n%%EOF'],'b.pdf',{type:'application/pdf'}))
await login('Admin')
const duplicate=await call('upload',fd)
assert.match((await call('decision',{id:duplicate.id,rev:0,action:'Submit',fields:{...fields,number:'cn - 01'}},true)).error,/cn - 01 matches existing CN-01/)
await call('decision',{id:duplicate.id,rev:0,action:'Submit',fields:{...fields,number:'CN-02',vendor:'TEST'}})
assert.match((await call('state')).docs.find(x=>x.id===duplicate.id).flag,/same vendor and amount as CN-01/)
console.log('Isolation Forest, normalized numbers and vendor warnings passed')

const cloud=Function(source.split('const html=')[0]+readFileSync('worker/index.js','utf8').split('export default')[0]+readFileSync('worker/index.js','utf8').split('export default {fetch:handle}')[1].split('async function handle')[0]+';return cloudRead')()
const ai={toMarkdown:async()=>({data:'Tax Invoice 47 Total 12.50',format:'text'}),run:async()=>({choices:[{message:{content:JSON.stringify({kind:'Invoice',heading:'Tax Invoice',number:'INV-47',vendor:'Acme',date:'2026-12-01',amount:12.50,vat:1.63})}}]})}
assert.equal((await cloud(ai,new ArrayBuffer(8),'application/pdf')).amount,1250)
assert.equal((await cloud(ai,new ArrayBuffer(8),'image/png')).vat,163)
await assert.rejects(()=>cloud({...ai,toMarkdown:async()=>({data:'Pro forma invoice and quotation 100'})},new ArrayBuffer(8),'application/pdf'))
console.log('Cloud reader response handling passed with simulated AI responses')

// Test access at the Worker boundary, independently of browser buttons.
async function request(path,session='',body,origin='https://test'){
 const headers={cookie:session,'X-DMS':'1'}
 return app.fetch(new Request(origin+'/'+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined}),{DB,FILES:{get:()=>({body:'original',httpMetadata:{contentType:'application/pdf'}})}})
}
const state=async(session,origin)=> (await request('state',session,null,origin)).json()
const signIn=async(role,prior='')=>{
 const res=await request('login',prior,{role,password:logins[role]})
 assert.equal(res.status,200)
 const header=res.headers.get('Set-Cookie')
 for(const attribute of ['__Host-sid=','HttpOnly','Secure','SameSite=Strict','Max-Age=28800','Path=/'])assert.ok(header.includes(attribute))
 return header.split(';')[0]
}
assert.equal((await request('login','',{role:'Admin',password:logins.Viewer})).status,401)
assert.equal((await request('login','',{role:'Unknown',password:'invalid'})).status,401)
for(const path of ['upload','decision','file/'+id]){
 assert.equal((await request(path,'',path.startsWith('file')?null:{})).status,401)
}
const sessions={}
for(const role of Object.keys(logins)){
 sessions[role]=await signIn(role)
 assert.equal((await state(sessions[role])).user,role)
 if(role!=='Admin')assert.equal((await request('upload',sessions[role],{role:'Admin'})).status,403)
}
const original=await signIn('Viewer')
assert.deepEqual(await state(original,'https://second.example'),{})
const renewed=await signIn('Manager',original)
assert.deepEqual(await state(original),{})
assert.equal((await state(renewed)).user,'Manager')
const closed=await request('logout',renewed,{})
assert.match(closed.headers.get('set-cookie'),/Max-Age=0/)
assert.deepEqual(await state(renewed),{})
const key='matrix'
for(const [stage,allowed] of [[1,['Reviewer']],[2,['Manager']],[3,['Finance','Admin']]]){
 for(const role of Object.keys(logins)){
  db.prepare('INSERT OR REPLACE INTO docs VALUES(?,?,?,?,?,?,?)').run(key,'Admin',stage,'TESTMATRIX','{}','[]',0)
  const visible=['Viewer','Admin',...allowed].includes(role)
  assert.equal((await state(sessions[role])).docs.some(d=>d.id===key),visible)
  assert.equal((await request('file/'+key,sessions[role])).status,visible?200:403)
  for(const action of ['Approve','Reject']){
   db.prepare("UPDATE docs SET stage=?,rev=0,history='[]' WHERE id=?").run(stage,key)
   const reply=await request('decision',sessions[role],{id:key,rev:0,action,comment:'test',role:allowed[0]})
   assert.equal(reply.status,allowed.includes(role)?200:403,role+' '+action+' '+stage)
   const saved=db.prepare('SELECT rev FROM docs WHERE id=?').get(key)
   assert.equal(saved.rev,allowed.includes(role)?1:0)
  }
 }
}
db.exec('UPDATE sessions SET expires=0')
assert.deepEqual(await state(sessions.Admin),{})
assert.equal((await request('upload',sessions.Admin,{})).status,401)
db.exec('UPDATE attempts SET count=60,untiltime=9999999999999')
assert.equal((await request('login','',{role:'Admin',password:logins.Admin})).status,429)
console.log('All roles, 30 approval/rejection checks, file visibility, role claims, cookie rotation, expiry, logout and throttling passed')

// Validate the raw PDF before trusting a model result or falling back to text.
const invoiceText='TAX INVOICE\nInvoice No: INV-403\nPurchase Order No: PO-110\nTotal: R 115.00'
const unavailable=async()=>{throw Error('Model unavailable')}
for(const run of [ai.run,unavailable]){
 for(const title of ['ACCOUNT STATEMENT','PAYMENT RECEIPT','PURCHASE ORDER','PRO FORMA INVOICE','QUOTATION','DELIVERY NOTE']){
  const data=title+'\nInvoice Number: INV-403\nTotal: 115.00'
  await assert.rejects(()=>cloud({run,toMarkdown:async()=>({data})},new ArrayBuffer(8),'application/pdf'),/Only issued/)
 }
}
assert.equal((await cloud({run:unavailable,toMarkdown:async()=>({data:invoiceText})},new ArrayBuffer(8),'application/pdf')).amount,11500)
await assert.rejects(()=>cloud({run:unavailable},new ArrayBuffer(8),'image/png'),/Image extraction failed/)
for(const heading of ['Receipt','Credit note','']){
 const run=async()=>({response:JSON.stringify({kind:'Invoice',number:'INV-44',amount:5,heading})})
 await assert.rejects(()=>cloud({run},new ArrayBuffer(8),'image/jpeg'))
}
const validate=Function('check',source.split('const html=')[0]+';return uploadType')((ok,msg)=>{if(!ok)throw Error(msg)})
for(const size of [5242880,5242881]){
 const bytes=new Uint8Array(size)
 bytes.set(new TextEncoder().encode('%PDF-1.7'))
 bytes.set(new TextEncoder().encode('%%EOF'),size-5)
 const file=new File([bytes],'test.pdf',{type:'application/pdf'})
 if(size===5242880)assert.equal(validate(file,bytes.buffer),'application/pdf')
 else assert.throws(()=>validate(file,bytes.buffer),/Maximum/)
}
console.log('Cloud reader rejection, model outage and exact 5 MiB size checks passed')

const extractFields=Function('check',source.split('const html=')[0]+';return extract')((ok,message)=>assert.ok(ok,message))
const regional=extractFields('Durban Trading (Pty) Ltd\nTax Invoice No. INV-980\nDue date: 31/12/2026\nInvoice Date: 5 December 2026\nVAT 15% R 1,500.00\nTotal incl. VAT: R 11,500.00\nBalance due: R 0.00')
assert.deepEqual(regional,{vendor:'Durban Trading (Pty) Ltd',number:'INV-980',date:'2026-12-05',amount:1150000,vat:150000,kind:'Invoice'})
const creditFields=extractFields('Credit Note\nVendor: Acme\nOriginal invoice number: INV-402\nCredit note number: CN-103\nDate: 7/9/2026\nTotal: R 1 150,00')
assert.deepEqual(creditFields,{vendor:'Acme',number:'CN-103',date:'2026-09-07',amount:115000,vat:null,kind:'Credit note'})
for(const [label,expected] of [['VAT 15%',null],['VAT: 0.00',0],['VAT Reg No: 4111111111',null],['VAT amount R 15,00',1500]]){
 const parsed=extractFields('Invoice # 403\nFrom: KZN Trading\nDate: 14/12/2026\n'+label+'\nTotal R115.00')
 assert.equal(parsed.vat,expected,label)
}
const cloudDraft=await cloud({toMarkdown:ai.toMarkdown,run:async()=>({response:JSON.stringify({kind:'Invoice',vendor:'Example Ltd',number:'INV-47',amount:'12,50',vat:null,date:'2026-02-31'})})},new ArrayBuffer(8),'application/pdf')
assert.equal(cloudDraft.date,'')
assert.equal(cloudDraft.vat,null)
assert.equal(cloudDraft.amount,1250)
console.log('Regional dates, decimal formats, credit references, gross totals, missing VAT and explicit zero VAT passed')

const convertedPdf=await cloud({run:unavailable,toMarkdown:async(file,opts)=>{
 assert.equal(opts.conversionOptions.output.format,'text')
 return [{data:'| **TAX INVOICE** |\n| Invoice No: INV-403 |\n| Total | R 115.00 |'}]
}},new ArrayBuffer(8),'application/pdf')
assert.equal(convertedPdf.amount,11500)
await assert.rejects(()=>cloud({toMarkdown:unavailable},new ArrayBuffer(8),'application/pdf'),/conversion unavailable/)
const imageCredit=await cloud({run:async()=>({response:{kind:'Credit Note',heading:'Credit Note',number:'CN-001',amount:115,vat:15}})},new ArrayBuffer(8),'image/png')
assert.equal(imageCredit.kind,'Credit note')
assert.equal(imageCredit.amount,11500)

for(const title of ['TAX INVOICE','CREDIT NOTE']){
 const data='Example Ltd '+title+'\nNumber: 403\nTotal\nR\n115.00'
 const draft=await cloud({run:unavailable,toMarkdown:async()=>({data})},new ArrayBuffer(8),'application/pdf')
 assert.equal(draft.amount,11500)
 assert.equal(draft.kind,title==='TAX INVOICE'?'Invoice':'Credit note')
}
for(const title of ['ACCOUNT STATEMENT','PAYMENT RECEIPT','QUOTATION','PURCHASE ORDER','PRO FORMA INVOICE']){
 const data='Example Ltd '+title+'\nTax Invoice 403\nTotal R 115.00'
 await assert.rejects(()=>cloud({run:unavailable,toMarkdown:async()=>({data})},new ArrayBuffer(8),'application/pdf'),/Only issued/)
}
const referenced=await cloud({run:unavailable,toMarkdown:async()=>({data:'Contents\nPage 1\nDurban Office Supplies (Pty) Ltd\nTAX INVOICE\nInvoice number: INV-5501\nInvoice date: 14 December 2026\nPurchase order no: PO-220\nTotal incl. VAT: R 1,150.00\nThis document is a tax invoice, not a receipt.\nQuote ref: Q-19 is closed.'})},new ArrayBuffer(8),'application/pdf')
assert.equal(referenced.kind,'Invoice')
assert.equal(referenced.number,'INV-5501')
assert.equal(referenced.amount,115000)
