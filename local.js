const roles=['Uploader','Reviewer','Manager','Finance','Approved']
const normalize=s=>s.toUpperCase().replace(/[^A-Z0-9]/g,'')
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
const encode=s=>new TextEncoder().encode(s)
const digest=async b=>hex(await crypto.subtle.digest('SHA-256',b))
const check=(ok,msg='Access denied')=>{if(!ok)throw new Error(msg)}

const demoRoles=['Admin','Reviewer','Manager','Finance','Viewer']
const dbReady=new Promise((resolve,reject)=>{
 const open=indexedDB.open('mindrift-dms-v1',1)
 open.onupgradeneeded=()=>{for(const name of ['documents','files'])open.result.createObjectStore(name)}
 open.onsuccess=()=>resolve(open.result)
 open.onerror=()=>reject(open.error)
})
async function storeData(mode,run){
 const db=await dbReady
 return new Promise((resolve,reject)=>{
 const tx=db.transaction(['documents','files'],mode)
 const docs=tx.objectStore('documents'),files=tx.objectStore('files')
 const query=docs.getAll()
 let result
 query.onsuccess=()=>{
 try{result=run(query.result,docs,files)}catch(e){tx.abort();reject(e)}
 }
 tx.oncomplete=()=>resolve(result instanceof IDBRequest?result.result:result)
 tx.onabort=()=>reject(tx.error||Error('Storage unavailable'))
 })
}
async function localApi(route,payload){
 const user=sessionStorage.getItem('mindrift-role')
 if(route==='login'){
 check(demoRoles.includes(payload.role))
 sessionStorage.setItem('mindrift-role',payload.role)
 return {}
 }
 if(route==='logout'){sessionStorage.removeItem('mindrift-role');return {}}
 if(route==='state')return !demoRoles.includes(user)?{}:storeData('readonly',rows=>({user,docs:rows.filter(d=>canReadDocument(user,d)).map(d=>({...d,...JSON.parse(d.data)})).sort((a,b)=>b.history[0].time.localeCompare(a.history[0].time))}))
 check(demoRoles.includes(user))
 if(route==='file')return storeData('readonly',(rows,docs,files)=>{check(canReadDocument(user,rows.find(d=>d.id===payload)));return files.get(payload)})
 check(user!=='Viewer')
 const event=(action,comment='',stage=0)=>({user,action,comment,stage,time:new Date().toISOString()})
 if(route==='upload'){
 check(user==='Admin','Only Admin can upload new documents')
 const form=payload,f=form.get('file'),raw=form.get('text')
 check(f?.size>0&&f.size<=5242880,'Maximum 5 MB')
 const b=await f.arrayBuffer(),id=await digest(b),sig=hex(b.slice(0,8))
 const type=sig.startsWith('255044462d')?'application/pdf':sig.startsWith('ffd8ff')?'image/jpeg':sig==='89504e470d0a1a0a'?'image/png':''
 check(type&&type===f.type,'Upload a PDF, JPEG or PNG')
 check(typeof raw==='string'&&!/\b(?:pro[ -]?forma|quotation)\b/i.test(raw.slice(0,140))&&/\b(invoice|credit\s*note)\b/i.test(raw)&&/\b(total|amount|vat|balance)\b/i.test(raw)&&/\d/.test(raw),'Could not identify an invoice or credit note')

 return storeData('readwrite',(rows,docs,files)=>{
 check(!rows.some(d=>d.id===id),'Duplicate file')
 files.add(f,id)
 docs.add({id,owner:user,stage:0,rev:0,num:null,data:JSON.stringify(extract(raw)),history:[event('Uploaded')]},id)
 return {id}
 })
 }
 return storeData('readwrite',(rows,docs)=>{
 const {id,rev,action,comment='',fields}=payload
 const doc=rows.find(d=>d.id===id)
 check(doc&&doc.rev===rev,'Record changed. Refresh first.')
 let {stage,num}=doc,data=JSON.parse(doc.data),history=doc.history
 check(typeof comment==='string'&&comment.length<=500,'Maximum 500 characters')
 if(action==='Submit'){
 check(doc.owner===user&&[0,-1].includes(stage))
 const {vendor,date,number,kind,amount,vat}=fields
 check([vendor,number].every(x=>typeof x==='string'&&normalize(x)&&x.length<=100)&&/^\d{4}-\d\d-\d\d$/.test(date)&&new Date(date).toISOString().startsWith(date)&&['Invoice','Credit note'].includes(kind),'Check document details')
 check([vat,amount].every(x=>/^\d{1,10}(\.\d{1,2})?$/.test(x))&&+amount>0&&+vat<=+amount,'Enter positive gross and VAT (zero VAT allowed)')
 num=normalize(number)
 const sign=kind==='Invoice'?1:-1
 data={vendor,date,number,kind,amount:sign*Math.round(amount*100),vat:sign*Math.round(vat*100)}
 check(!rows.some(d=>d.id!==id&&d.num===num),'Duplicate document number')
 const match={results:rows.filter(d=>d.id!==id&&d.num)}
 data.flag=match.results.some(r=>{const d=JSON.parse(r.data);return normalize(d.vendor)===normalize(vendor)&&d.amount===data.amount})
 stage=1
 }else{
 check(stage>=1&&stage<=3&&(roles[stage]===user||stage===3&&user==='Admin'))
 check(action==='Approve'||action==='Reject'&&comment.trim(),'A rejection reason is required')
 if(action==='Approve')check(!history.some(e=>e.action==='Approve'&&e.user===user&&e.stage!==stage),'Separate approvers required')
 stage=action==='Approve'?stage+1:-1
 }
 history.push(event(action,comment,doc.stage))

 docs.put({...doc,stage,num,data:JSON.stringify(data),history,rev:rev+1},id)
 return {}
 })
}
