// Keys ignore spaces, dashes and capitals so near-identical invoice numbers and vendor names match.
function normalize(value){
 return String(value??'').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g,'')
}
function duplicateInvoiceMessage(records,id,number){
 const key=normalize(number)
 for(const row of records){
  if(row.id===id||row.num!==key)continue
  const data=typeof row.data==='string'?JSON.parse(row.data):row.data
  return 'Duplicate invoice number. '+String(number).trim()+' matches existing '+data.number+'. Spaces, dashes and capitals are ignored.'
 }
 return ''
}
function vendorAmountWarning(records,id,vendor,amount){
 for(const row of records){
  if(row.id===id||!row.num)continue
  const data=typeof row.data==='string'?JSON.parse(row.data):row.data
  if(normalize(data.vendor)===normalize(vendor)&&data.amount===amount)return 'Possible duplicate · same vendor and amount as '+data.number
 }
 return ''
}
// Shared by the Worker and the standalone demo. Apply before returning records or originals.
function canReadDocument(role,doc){
 if(!role||!doc)return false
 if(doc.owner===role)return true
 if(doc.stage===0)return false
 if(role==='Admin'||role==='Viewer')return true
 if(role==='Reviewer'&&doc.stage===1)return true
 if(role==='Manager'&&doc.stage===2)return true
 if(role==='Finance'&&[3,4].includes(doc.stage))return true
 const history=typeof doc.history==='string'?JSON.parse(doc.history):doc.history
 return history.some(e=>e.user===role&&['Approve','Reject'].includes(e.action))
}
// Shared by the server and demo. Only the server's own reader supplies production text.
function uploadType(file,bytes){
 check(file instanceof Blob&&file.size>0,'Choose a non-empty document.')
 check(file.size<=5*1024*1024,'Maximum file size is 5 MiB (5,242,880 bytes).')
 const type=({pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'})[file.name?.split('.').pop()?.toLowerCase()]
 check(type&&type===file.type&&/\.(pdf|png|jpe?g)$/i.test(file.name),'Choose a PDF, PNG or JPEG with a matching file extension.')
 const data=new Uint8Array(bytes)
 const starts=prefix=>prefix.every((n,i)=>data[i]===n)
 const ends=suffix=>suffix.every((n,i)=>data[data.length-suffix.length+i]===n)
 let valid=false
 if(type==='application/pdf'){
  const decoder=new TextDecoder()
  valid=/^%PDF-\d\.\d/.test(decoder.decode(data.subarray(0,9)))&&/%%EOF[\s\0]*$/.test(decoder.decode(data.slice(-1024)))
 }else if(type==='image/png'){
  valid=data.length>=45&&starts([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82])&&ends([73,69,78,68,174,66,96,130])
 }else valid=data.length>16&&starts([255,216,255])&&ends([255,217])
 check(valid,'The file appears damaged or its contents do not match its type.')
 return type
}
function issuedKind(raw){
 const error='Only issued invoices and credit notes are accepted. Check the document heading and total.'
 check(typeof raw==='string'&&raw.length<=500000,error)
 const text=raw.normalize('NFKC').replace(/\r/g,'\n').replace(/[‐‑–—]/g,'-')
 const lines=text.split('\n').map(l=>l.trim().replace(/^[#*|_\s]+/,'').replace(/[ \t]+/g,' ')).filter(Boolean)
 const header=lines.slice(0,24).join('\n').slice(0,2500)
 // An order number on an invoice is a reference, not an order heading.
 const other=/^(?:(?:bank|account|customer|monthly|vendor|supplier|credit card) statement|statement(?: of account[s]?)?|(?:payment|cash|sales|tax|official)?\s*receipt(?!\s*(?:no\b|number\b|nr\b|ref\b|reference\b|#|:))|proof of payment|remittance advice|delivery note(?!\s*(?:no\b|number\b|nr\b|ref\b|reference\b|#|:))|packing slip|(?:sales|purchase) order(?!\s*(?:no\b|number\b|ref\b|reference\b|#|:))|quotation(?!\s*(?:no\b|number\b|nr\b|ref\b|reference\b|#|:))|quote(?!\s*(?:no\b|number\b|nr\b|ref\b|reference\b|#|:))|estimate(?!\s*(?:no\b|number\b|nr\b|ref\b|reference\b|#|:))|order confirmation|debit note|payslip)\b/im
 check(!other.test(header)&&!/\b(?:pro[ -]?forma|draft invoice|invoice template|not (?:a |an )?(?:tax )?invoice|cancelled invoice)\b/i.test(header),error)
 const heading=/^(?:(?:original|copy|duplicate|commercial|vat|tax|retail|sales|simplified|standard)\s+)*(invoice|credit[ -]?note)\b(?!\s+(?:reference|ref\b|date|summary|statement|list|history|payment|receipt|reminder|details|query|request|copy request|balance))/i
 const firstHeading=header.split('\n').findIndex(line=>heading.test(line))
 check(firstHeading>=0,error)
 const before=lines.slice(0,firstHeading).join('\n')
 check(!/^(?:sales|purchase) order\b/im.test(before),error)
 const title=lines[firstHeading].match(heading)[1]

 const kind=/^credit/i.test(title)?'Credit note':'Invoice'
 // A credit note may list the original invoice number as a secondary field.
 check(/\b(?:total|amount due|amount payable|balance due|credit amount|amount credited)\b[^\n]{0,55}(?:\n\s*)?(?:R|ZAR)?\s*[-(]?\s*\d/i.test(text),error)
 check(/\b\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b|\b(?:invoice|credit[ -]?note|document|inv|cn)\s*(?:number|no\.?|nr|#|ref|:)?\s*[:#-]?\s*[A-Z0-9/_-]*\d|\b(?:number|no\.?)\s*[:#]?\s*[A-Z0-9/_-]*\d/i.test(text),error)
 return kind
}
function issueDate(value){
 const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
 const match=String(value??'').match(/\b(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})|(\d{1,2})[\s-]+([a-z]{3,9})[,\s-]+(\d{4})|([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4}))\b/i)
 if(!match)return ''
 const y=match[1]||match[6]||match[9]||match[12]
 const m=match[2]||match[5]||months.indexOf((match[8]||match[10]).slice(0,3).toLowerCase())+1
 const day=match[3]||match[4]||match[7]||match[11]
 const iso=[y,String(m).padStart(2,'0'),day.padStart(2,'0')].join('-')
 const date=new Date(iso+'T00:00:00Z')
 return Number.isFinite(date.valueOf())&&date.toISOString().startsWith(iso)?iso:''
}
function readCents(value){
 if(typeof value!=='string'&&typeof value!=='number')return null
 const s=String(value).trim().replace(/^(?:ZAR|R)\s*/i,'').replace(/[\s()−-]/g,'')
 if(!/^(?:\d{1,10}|\d{1,3}(?:[,.]\d{3})+)(?:[.,]\d{1,2})?$/.test(s))return null
 const decimal=s.match(/[.,](\d{1,2})$/)
 const whole=(decimal?s.slice(0,-decimal[0].length):s).replace(/[,.]/g,'')
 if(whole.length>10)return null
 return Number(whole)*100+Number((decimal?.[1]||'').padEnd(2,'0'))
}
function extract(raw){
 const kind=issuedKind(raw)
 const credit=kind==='Credit note'
 const lines=raw.normalize('NFKC').split(/[\r\n]+/).map(x=>x.trim()).filter(Boolean)
 const vendorLabel=/^(?:supplier|vendor|seller|issued by|from|trading as)(?: name)?\s*[:\-]\s*(.+)$/i
 const labelled=lines.map(l=>l.match(vendorLabel)?.[1]).find(Boolean)
 const company=lines.slice(0,5).find(l=>/[a-z]{2}/i.test(l)&&!/\b(invoice|credit|date|bill to|customer|address|vat|tax|total|amount|buyer|number|due|reference|sold to|order|tel|reg|email|account|balance|page|from|vendor|supplier)\b|[@:]/i.test(l))
 const vendor=(labelled||company||'').split(/\s{2,}|\s+\|\s+/)[0].trim()
 const dateLines=lines.filter(l=>!/\b(due date|due by|due on|payment date|order date|delivery date|original invoice|pay by)\b/i.test(l))
 const labelledDate=lines.map(l=>l.match(credit?/\b(?:credit[ -]?note date|issue date|date of issue)\s*[:\-]?\s*(.*)/i:/\b(?:invoice date|issue date|date of issue)\s*[:\-]?\s*(.*)/i)?.[1]).map(issueDate).find(Boolean)
 const date=labelledDate||dateLines.filter(l=>/^date\b/i.test(l)).map(issueDate).find(Boolean)||dateLines.map(issueDate).find(Boolean)||''
 const prefix=credit?/^(?:tax\s+)?(?:credit[ -]?note|cn)\b/i:/^(?:(?:original|commercial|sales|tax|vat)\s+)*(?:invoice|inv)\b/i
 function reference(l){
  const clean=l.split(/\s{2,}(?=[A-Za-z]+[ :])|\s+\b(?:date|invoice date|due date|purchase order|vat|total)\b/i)[0]
  const ref=clean.replace(/^(?:number|no\.?|nr|reference|ref)?\s*[:#-]?\s*/i,'').trim()
  return ref.length<=100&&/\d/.test(ref)&&!issueDate(ref)&&/^[a-z0-9][a-z0-9._/ -]*$/i.test(ref)?ref:''
 }
 const number=lines.filter(l=>prefix.test(l)).map(l=>reference(l.replace(prefix,'').trim())).find(Boolean)||
  lines.filter(l=>/^(?:document\s+)?(?:number|no\.?|nr|#)\s*[:#-]?\s*/i.test(l)).map(l=>reference(l.replace(/^document\s+/i,''))).find(Boolean)||
  raw.match(credit?/\bCN[- /]?\d+\b/i:/\bINV[- /]?\d+\b/i)?.[0]||''
 function money(labels,skip){
  for(const label of labels){
   for(let i=lines.length-1;i>=0;i--){
    const line=lines[i]
    if(skip.test(line)||!label.test(line))continue
    const tail=line.slice(line.match(label).index+line.match(label)[0].length)
    const cleaned=tail.replace(/\d+(?:[.,]\d+)?\s*%/g,'')
    const next=lines[i+1]||''
    const val=(!/\d/.test(cleaned)&&/^(?:R|ZAR)?\s*[-(]?\s*\d[\d ,.]*\)?$/i.test(next))?next:cleaned
    const last=val.match(/\d+(?:[ .,'\u00a0]\d{3})*(?:[.,]\d{1,2})?/g)?.at(-1)
    if(last)return readCents(last.replaceAll("'",''))
   }
  }
  return null
 }
 const amount=money([/\b(?:grand total|total incl(?:usive)?\.?(?: of)? vat|gross total|invoice total|total payable|credit amount|amount credited)\b/i,/\btotal\b/i,/\b(?:amount due|balance due|amount payable)\b/i],/\b(?:sub\s*total|total vat|total tax|total excl\w*|total paid|total before|vat total|tax total|total discount|total quantity)\b/i)
 const vat=money([/\b(?:total vat|vat amount|vat total|tax amount|total tax)\b/i,/^(?:vat|tax|output vat|value added tax)\b/i],/\b(?:registration|reg|number|no|invoice|inclusive|exclusive|id)\b/i)
 return {vendor,number,kind,date,amount:amount||null,vat}
}
const html='<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>MindRift · Payables</title><style>'+String.raw`
*{box-sizing:border-box}body{margin:0;background:#f4f5ef;color:#183830;font:15px/1.55 system-ui}header,nav,.row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{background:#113a32;color:white;padding:18px 6%}b.logo{font: bold 29px Georgia;letter-spacing:-1px;margin-right:24px}b.logo:before{content:"◩";color:#dbfb76;margin-right:10px}main{width:min(1120px,92%);margin:42px auto}h1{font:normal clamp(32px,5vw,48px) Georgia;letter-spacing:-1.5px;margin:12px 0 26px}h2{font:24px Georgia}button,input,select{font:inherit;border:1px solid #d7dfd7;border-radius:9px;padding:10px 14px;background:white;color:inherit;max-width:100%}button{cursor:pointer;font-weight:600}button:hover{box-shadow:0 0 0 2px #91ae83}nav button,header button{background:none;border:0;color:#e0eae5}button.active,.primary{background:#d8f77b;color:#153a31;border-color:transparent}.end{margin-left:auto}.panel,article{background:white;padding:24px;border-radius:16px;border:1px solid #e0e5dd;margin-bottom:18px;overflow:auto}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:15px}article strong{display:block;font:30px Georgia;margin-top:10px}small,label{color:#526960;font-size:13px}input,select{display:block;width:100%;margin:6px 0 14px}table{width:100%;border-collapse:collapse;text-align:left;white-space:nowrap}td,th{padding:15px 12px;border-bottom:1px solid #edf0eb}th{font-size:13px;color:#60746b}span{padding:5px 10px;border-radius:18px;font-size:13px;background:#fff1cf;color:#79540a}.s4{background:#dcf6e6;color:#146243}.red,.s-1{color:#b03328}a{color:#176348}.login{max-width:440px;margin:8vh auto;padding:36px}.hero{background:#17493e;color:white}.hero small{color:#dcf77b}#err{color:#ae3224;font-weight:bold}#err:not(:empty){padding:16px;background:#ffede8;margin-bottom:14px}progress{accent-color:#42735e}hr{border:0;border-bottom:1px solid #eee}
`+'</style><header></header><main><div id="err"></div><section></section></main><script>('+client.toString()+')()</script>'
function client(){

const $=s=>document.querySelector(s),out=$('section'),head=$('header'),error=$('#err')
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const money=x=>{const n=Number(x)/100,formatted=Math.abs(n).toLocaleString('en-ZA',{style:'currency',currency:'ZAR'});return n<0?'-'+formatted:formatted}
const pages=typeof localApi==='function'
let docs,user,page='Documents',selected,filters={},knownWaiting=0
const status=d=>d.stage===4?'Approved':d.stage===-1?'Rejected':d.stage===0?'Draft':'Pending'
const next=d=>['Uploader','Reviewer','Manager','Finance / Admin','Complete'][d.stage]||'Uploader'
const mine=d=>d.stage>0&&d.stage<4&&next(d).includes(user)||d.stage===-1&&d.owner===user
async function api(path,data){
 if(pages)return localApi(path,data)
 const r=await fetch('/'+path,data?{method:'POST',headers:{'X-DMS':'1'},body:data instanceof FormData?data:JSON.stringify(data)}:{})
 const j=await r.json()
 if(!r.ok)throw Error(j.error)

 return j
}
function fail(e){error.textContent=e.message;scrollTo(0,0)}
function select(key,list,v){return `<select name="${key}">${list.map(x=>`<option ${x===v?'selected':''}>${x}</option>`).join('')}</select>`}
function input(key,label,v='',type='text',required=true){return `<label>${label}<input name="${key}" type="${type}" value="${esc(v)}" ${required?'required':''} ${type==='number'?'step=".01"':''}></label>`}
const workspaces={
 Admin:['Document intake','Upload invoices and credit notes, fix returned documents and cover final approval when needed.',['Documents','Inbox','Reports','Upload']],
 Reviewer:['Invoice review','Check the original against the extracted fields and flag possible duplicates before sending to the manager.',['Inbox','History']],
 Manager:['Manager approval','Review spending, vendor details and the reviewer’s decision before sending to Finance.',['Inbox','History']],
 Finance:['Final approval','Reconcile gross, VAT and credits. Your approval completes the document.',['Inbox','Approved','Reports']],
 Viewer:['Read-only register','Inspect submitted documents and activity, or export a filtered report.',['Documents','Reports']]
}
async function load(p,id){
 const prior=user
 error.textContent=''
 ;({user,docs}=await api('state'))

 if(prior!==user)filters={}
 knownWaiting=(docs||[]).filter(mine).length
 const workspace=workspaces[user]
 const tabs=workspace?.[2]||[]
 if(!tabs.includes(p))p=tabs[0]
 page=p;selected=docs?.find(d=>d.id===id)
 head.innerHTML='<b class="logo">MindRift</b>'
 if(pages&&!user){
 out.innerHTML='<form class="panel login"><small>DOCUMENT MANAGEMENT</small><h1>Choose a role</h1><p>Use sample documents only. This demo saves records in this browser and lets you switch roles to test each approval.</p>'+select('role',demoRoles)+'<button class="primary">Open workspace →</button></form>'
 return
 }
 if(!user){out.innerHTML=`<form class="panel login"><small>PAYABLES WORKSPACE</small><h1>Sign in</h1>Account${select('role',['Admin','Reviewer','Manager','Finance','Viewer'])}${input('password','Password','','password')}<button class="primary">Sign in →</button></form>`;return}
 head.innerHTML+=`<nav>${tabs.map(x=>`<button class="${x===p?'active':''}" data-page="${x}">${x==='Upload'?'+ ':''}${x}${x==='Inbox'?' · '+docs.filter(mine).length:''}</button>`).join('')}</nav><div class="end">${user}</div><button data-page="Exit">${pages?'Switch role':'Sign out'}</button>`
 if(selected)return detail(selected)
 if(p==='Upload'){out.innerHTML=`<h1>Upload a document</h1><form class="panel"><h2>Invoice or credit note</h2><p>Upload one issued invoice or credit note. Keep the heading, reference and total visible.</p><small>PDF, PNG or JPEG · Maximum 5 MiB · English · ZAR. For scans, use PNG or JPEG. Statements, receipts, quotations and purchase orders are excluded.</small><input required type=file name=file accept=".pdf,.png,.jpg,.jpeg"><button class="primary">Read document →</button> ${pages?'<button type="button" data-sample="Invoice">Try sample invoice</button> <button type="button" data-sample="Credit note">Try sample credit note</button>':''}<p id="progress"></p></form>`;return}
 if(p==='Reports')return report()
 const rows=p==='Inbox'?docs.filter(mine):p==='History'?docs.filter(d=>d.history.some(e=>e.user===user&&['Approve','Reject'].includes(e.action))||d.owner===user):p==='Approved'?docs.filter(d=>d.stage===4):docs
 const title=p==='History'?'My decisions':p==='Approved'?'Approved documents':user==='Admin'&&p==='Inbox'?'Corrections and final approvals':workspace[0]
 const metric=(label,value)=>'<article><small>'+label+'</small><strong>'+value+'</strong></article>'
 const overview=p==='Inbox'?'<div class="grid"><article class="hero"><small>Waiting for you</small><strong>'+rows.length+'</strong></article>'+metric('Queue total',money(total(rows)))+metric(user==='Reviewer'?'Possible duplicates':user==='Finance'?'VAT to check':'Credit notes',user==='Reviewer'?rows.filter(d=>d.flag).length:user==='Finance'?money(total(rows,'vat')):rows.filter(d=>d.amount<0).length)+'</div>':p==='History'?'':cards(rows.filter(d=>d.stage===4),'Approved spend',rows)
 const intro=p==='Inbox'&&user!=='Admin'?'STEP '+({Reviewer:1,Manager:2,Finance:3})[user]+' OF 3':p.toUpperCase()
 out.innerHTML=`<small>${pages?'LOCAL DEMO':'PAYABLES'} / ${intro}</small><h1 style="margin-bottom:6px">${title}</h1><p style="margin:0 0 24px;color:#526960">${p==='History'?'Documents you previously approved or returned.':p==='Approved'?'Finalised invoices and credit notes.':workspace[1]}</p>`+(p==='Inbox'?'<p>Approval process · exactly 3 stages · 1 Reviewer · 2 Manager · 3 Finance. Admin can cover stage 3.</p>':'')+notifications(docs)+overview+(rows.length?table(rows):p==='Inbox'?'': '<div class="panel">No documents here yet.</div>')
}
function notifications(list){
 const items=(list||[]).filter(mine)
 if(user==='Viewer'||page==='Upload'||page==='Reports')return ''
 if(page!=='Inbox'&&!items.length)return ''
 const body=items.map(d=>`<li><button type="button" data-id="${d.id}">${esc(d.number)||'Document'} · ${esc(d.vendor)||'Unknown vendor'} · ${d.amount==null?'Amount pending':money(d.amount)}</button> is waiting for ${d.stage===-1?'your correction':esc(user)+' · step '+d.stage+' of 3'}.</li>`).join('')
 return `<div class="panel" aria-label="Notifications"><h2>Notifications</h2><p>In-app alert for the next approver. A document appears here when it reaches your stage, and the inbox count refreshes every 30 seconds.</p>${body?'<ul>'+body+'</ul>':'<p>No documents are waiting for you.</p>'}</div>`
}
const total=(rows,k='amount')=>rows.reduce((a,d)=>a+d[k],0)
function cards(rows,title,all=rows){const credits=rows.filter(d=>d.amount<0);return `<div class="grid"><article class="hero"><small>${title}</small><strong>${money(total(rows))}</strong></article><article><small>Credit notes</small><strong class="red">${money(total(credits))}</strong></article><article><small>Net VAT</small><strong>${money(total(rows,'vat'))}</strong></article><article><small>Pending approval</small><strong>${all.filter(d=>status(d)==='Pending').length}</strong></article></div>`}
function table(rows){return `<div class="panel">${rows.length?`<table><tr><th>Document</th><th>Vendor</th><th>Date</th><th>Gross</th><th>Status</th><th>Next</th><th></th></tr>${rows.map(d=>`<tr><td>${esc(d.number)||'Draft'}<br><small>${d.kind}</small></td><td>${esc(d.vendor)}${d.flag?' ⚠':''}</td><td>${esc(d.date)}</td><td class="${d.amount<0?'red':''}">${d.amount==null?'Check amount':money(d.amount)}</td><td><span class="s${d.stage}">${status(d)}</span></td><td>${next(d)}</td><td><button data-id="${d.id}">Open ↗</button></td></tr>`).join('')}</table>`:'No documents here yet.'}</div>`}
function detail(d){
 const edit=d.stage<1&&d.owner===user
 const initial=d.original||(d.stage===0?d:null)
 const labels={vendor:'Vendor',number:d.kind==='Credit note'?'Credit note number':'Invoice number',date:'Issue date',amount:'Gross including VAT (R)',vat:'VAT amount (R)'}
 const show=(doc,k)=>['amount','vat'].includes(k)&&doc[k]!=null?(Math.abs(doc[k])/100).toFixed(2):doc[k]??''
 const missing=Object.keys(labels).filter(k=>show(d,k)==='')
 const field=(k,type='text')=>input(k,labels[k]+(edit&&missing.includes(k)?' · Enter value':''),show(d,k),type)
 const comparison=initial?'<details class="panel"><summary>Original extraction · '+esc(initial.reader||'Document')+'</summary><table><tr><th>Field</th><th>Extracted</th><th>Saved</th></tr>'+Object.keys(labels).map(k=>'<tr><td>'+labels[k]+'</td><td>'+esc(show(initial,k)||'Missing')+'</td><td>'+esc(show(d,k)||'Missing')+'</td></tr>').join('')+'</table></details>':''
 const hint=edit?'<p><b>'+esc(initial?.reader||'Document')+'</b> · Check all five fields against the original before submitting. Enter positive amounts for credit notes.</p>'+(missing.length?'<p class="red">Missing values · '+missing.map(k=>labels[k]).join(', ')+'. Enter 0 for VAT only if no VAT applies.</p>':''):'' 
 const tips={1:'Compare the original with the vendor, number, date and amounts below.',2:'Review the spending and the first approval in the audit trail.',3:'Check the VAT and signed total. This is the final decision.'}
 const guidance=edit&&d.stage===-1?'Returned for correction · '+esc(d.history.at(-1).comment):mine(d)&&!edit?'Step '+d.stage+' of 3 · '+tips[d.stage]:edit?'Verify the extracted fields before submitting.':'Read only · '+status(d)
 const banner='<div class="panel"><b>'+guidance+'</b>'+(edit?'':'<p>Net before VAT '+money(d.amount-d.vat)+' · VAT '+money(d.vat)+' · Gross '+money(d.amount)+'</p>')+'</div>'
 const warning=d.flag===true?'Possible duplicate · same vendor and amount.':d.flag||''
 out.innerHTML=banner+`<a href="/file/${d.id}">Download original ↓</a><h1>${edit?'Review extracted fields':esc(d.number)}</h1>${hint}${warning?'<p class="red">'+esc(warning)+'</p>':''}<form class="panel"><fieldset style="border:none;padding:0" ${edit?'':'disabled'}><div class="grid"><label>Type${select('kind',['Invoice','Credit note'],d.kind)}</label>${field('vendor')}${field('number')}${field('date','date')}${field('amount','number')}${field('vat','number')}</div></fieldset>${edit?'<button class="primary">Submit</button>':mine(d)?input('comment','Comment · required for rejection','','text',false)+'<button class="primary">Approve</button> <button class="red">Reject</button>':''}</form>${comparison}<h2>Audit trail</h2><div class="panel"><table><tr><th>Who</th><th>Action</th><th>When</th><th>Comment</th></tr>${d.history.map(e=>`<tr><td>${esc(e.user)}</td><td>${esc(e.action)}${e.stage>0?' · step '+e.stage+' of 3':''}</td><td>${esc(new Date(e.time).toLocaleString())}</td><td>${esc(e.comment)||'—'}</td></tr>`).join('')}</table></div>`
}
const script=url=>new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=url;s.onload=resolve;s.onerror=()=>reject(Error('Unable to load document library. Check connection.'));document.head.append(s)})
async function read(file){
 if(file.size>5242880)throw Error('Maximum 5 MB')
 const cdn='https://cdn.jsdelivr.net/npm/'
 let worker
 async function ocr(img){
 if(!worker){if(!window.Tesseract)await script(cdn+'tesseract.js@5.1.1/dist/tesseract.min.js');worker=await Tesseract.createWorker('eng')}
 return (await worker.recognize(img)).data.text
 }
 try{
 if(file.type!=='application/pdf')return await ocr(file)
 const pdf=await import(cdn+'pdfjs-dist@4.10.38/build/pdf.min.mjs')
 pdf.GlobalWorkerOptions.workerSrc=cdn+'pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'
 const doc=await pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise
 let raw=''
 for(let i=1;i<=Math.min(5,doc.numPages);i++){
 const p=await doc.getPage(i)
 let t=(await p.getTextContent()).items.map(x=>x.str+(x.hasEOL?'\n':' ')).join('')
 if(t.trim().length<30){
 const c=document.createElement('canvas'),v=p.getViewport({scale:2})
 c.width=v.width;c.height=v.height
 await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise
 t=await ocr(c)
 }
 raw+=t+'\n'
 }
 return raw
 }finally{if(worker)await worker.terminate()}
}


let exportRows
function report(){
 const f=filters
 const rows=docs.filter(d=>d.stage&&(user!=='Finance'||[3,4].includes(d.stage))&&(!f.from||d.date>=f.from)&&(!f.to||d.date<=f.to)&&(!f.vendor||d.vendor.toLowerCase().includes(f.vendor.toLowerCase()))&&(!f.status||f.status==='All'||status(d)===f.status)&&(!f.min||d.amount>=Math.round(f.min*100))&&(!f.max||d.amount<=Math.round(f.max*100)))
 const mode=f.mode||'Spend summary'
 const key=d=>mode==='Vendor analysis'?d.vendor.trim().toUpperCase():mode==='Approval status'?status(d):d.date.slice(0,7)
 const summary=Object.entries(Object.groupBy(rows,key)).sort(([a],[b])=>a.localeCompare(b)).map(([k,g])=>[k,g.length,(total(g)-total(g,'vat'))/100,total(g,'vat')/100,total(g)/100])
 const months=Object.entries(Object.groupBy(rows,d=>d.date.slice(0,7))).sort().slice(-2)
 const top=Object.entries(Object.groupBy(rows,d=>d.vendor)).sort((a,b)=>total(b[1])-total(a[1]))[0]
 const amounts=rows.filter(d=>d.amount>0).map(d=>d.amount).sort((a,b)=>a-b)
 // One-dimensional isolation forest, trained on the current invoice selection.
 function unusualAmounts(values){
  if(values.length<4)return new Set()
  let seed=143
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  const size=Math.min(values.length,128),limit=Math.ceil(Math.log2(size))
  const cost=[0,0]
  for(let n=2;n<=size;n++)cost[n]=cost[n-1]+2/n
  function grow(a,depth){
   const min=Math.min(...a),max=Math.max(...a)
   if(min===max||depth===limit)return ()=>depth+cost[a.length]
   const cut=min+random()*(max-min)
   const left=grow(a.filter(x=>x<=cut),depth+1)
   const right=grow(a.filter(x=>x>cut),depth+1)
   return x=>x<=cut?left(x):right(x)
  }
  const trees=Array.from({length:64},()=>{
   const a=values.slice()
   for(let i=0;i<size;i++){
    const j=i+Math.floor(random()*(a.length-i))
    ;[a[i],a[j]]=[a[j],a[i]]
   }
   return grow(a.slice(0,size),0)
  })
  return new Set(values.filter(x=>x>values[Math.floor(values.length/2)]&&
   2**(-trees.reduce((sum,t)=>sum+t(x),0)/trees.length/cost[size])>0.62))
 }
 const outliers=unusualAmounts(amounts)
 const unusual=rows.filter(d=>outliers.has(d.amount))
 const invoices=rows.filter(d=>d.amount>0),credits=rows.filter(d=>d.amount<0)
 const line=(label,group)=>[label,group.length,(total(group)-total(group,'vat'))/100,total(group,'vat')/100,total(group)/100]
 exportRows=[[mode,'Count','Ex VAT','VAT','Gross'],...summary,line('Invoices',invoices),line('Credit notes',credits),line('Net total',rows),[],['Date','Vendor','Number','Kind','Status','VAT','Gross'],...rows.map(d=>[d.date,d.vendor,d.number,d.kind,status(d),d.vat/100,d.amount/100])]
 const trend=months.length===2?months[0][0]+' to '+months[1][0]+' · '+money(total(months[1][1])-total(months[0][1])):'Two months of records are needed.'
 const anomaly=amounts.length<4?'Isolation Forest needs at least four invoices.':'Isolation Forest · unusually high invoices · '+(unusual.map(d=>esc(d.number)).join(', ')||'None')
 const spend=top?esc(top[0])+' '+money(total(top[1])):'No data'
 out.innerHTML=`<h1>Reports</h1><p>Filter by date, vendor, status and signed amount. Credit notes are negative and reduce gross and VAT in this table and in the PDF and Excel files.</p>${user==='Finance'?'<p>Final approval queue and approved documents only.</p>':''}<form class="panel"><div class="grid"><label>Report${select('mode',['Spend summary','Vendor analysis','Approval status','VAT report'],mode)}</label><label>Status${select('status',['All','Pending','Approved','Rejected'],f.status)}</label>${['from','to','vendor','min','max'].map((k,i)=>input(k,['From','To','Vendor','Minimum signed ZAR','Maximum signed ZAR'][i],f[k],['date','date','text','number','number'][i],false)).join('')}</div><button class="primary">Apply filters</button> <button type=button data-export="PDF">PDF ↓</button> <button type=button data-export="Excel">Excel ↓</button></form>`+cards(rows,'Filtered spend')+`<div class="panel"><h2>${esc(mode)}</h2><table>${exportRows.slice(0,summary.length+4).map((r,i)=>'<tr>'+r.map((v,j)=>'<td>'+(i&&j>1?money(v*100):esc(v))+'</td>').join('')+'</tr>').join('')}</table><h2>AI Insights</h2><h3>Trends</h3><p>${trend}</p><h3>Anomalies</h3><p>${anomaly} Credit notes are excluded from the forest and still reduce net spend.</p><h3>Spending insights</h3><p>Highest net spend · ${spend}. Credit notes in this filter · ${money(total(credits))}.</p></div>`+table(rows)
}
async function download(type){
 const cdn='https://cdn.jsdelivr.net/npm/'
 if(type==='Excel'){
 if(!window.XLSX)await script(cdn+'xlsx@0.18.5/dist/xlsx.full.min.js')
 const book=XLSX.utils.book_new()
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(exportRows),'Payables')
 XLSX.writeFile(book,'MindRift.xlsx')
 }else{
 if(!window.jspdf)await script(cdn+'jspdf@3.0.3/dist/jspdf.umd.min.js')
 if(!window.jspdfAutoTable&&!window.jspdf.jsPDF.API.autoTable)await script(cdn+'jspdf-autotable@5.0.2/dist/jspdf.plugin.autotable.min.js')
 const pdf=new jspdf.jsPDF()
 pdf.text('MindRift / Payables (ZAR)',14,16)
 pdf.autoTable({startY:22,body:exportRows.map(r=>[...r,...Array(Math.max(0,7-r.length)).fill('')])})
 pdf.save('MindRift.pdf')
 }
}
document.onclick=async e=>{
 if(pages&&e.target.matches('a[href^="/file/"]')){
 e.preventDefault()
 try{
 const blob=await api('file',e.target.pathname.split('/').pop()),a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download='original.'+blob.type.split('/')[1];a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }catch(err){fail(err)}
 return
 }
 const {page:p,id,export:x}=e.target.dataset
 try{
 if(pages&&e.target.dataset.sample){
 const kind=e.target.dataset.sample,credit=kind==='Credit note'
 const canvas=document.createElement('canvas')
 canvas.width=900;canvas.height=650
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,900,650);ctx.fillStyle='#143a33';ctx.font='28px sans-serif'
 const lines=['Supplier: Durban Office Supplies',kind+' number: '+(credit?'CN':'INV')+'-'+Date.now(),new Date().toISOString().slice(0,10),'VAT: '+(credit?'15.00':'150.00'),'Total: '+(credit?'115.00':'1150.00')]
 lines.forEach((l,i)=>ctx.fillText(l,50,90+i*85))
 const fd=new FormData()
 fd.set('file',await new Promise(resolve=>canvas.toBlob(resolve)),'sample.png')
 fd.set('text',lines.join('\n'))
 return await load('Documents',(await api('upload',fd)).id)
 }
 if(x)await download(x)
 if(id)await load(page,id)
 if(p){if(p==='Exit'){await api('logout',{});filters={}}await load(p)}
 }catch(e){fail(e)}
}
document.onsubmit=async e=>{
 e.preventDefault()
 const b=e.submitter,fd=new FormData(e.target),v=Object.fromEntries(fd)
 b.disabled=true;error.textContent=''
 try{
 if(!user){
 await api('login',v)
 }
 else if(selected){
 const action=b.textContent,stage=selected.stage
 await api('decision',{id:selected.id,rev:selected.rev,action,fields:v,comment:v.comment||''})
 await load()
 const notice=document.createElement('p')
 notice.className='panel'
 notice.setAttribute('role','status')
 notice.textContent=action==='Submit'?'Submitted. Reviewer is notified for approval step 1 of 3.':action==='Reject'?'Rejected. The uploader is notified and your comment is on the audit trail.':stage===3?'Final approval recorded. Step 3 of 3 is complete.':stage===1?'Approved. Manager is notified for step 2 of 3.':'Approved. Finance and Admin are notified for step 3 of 3.'
 out.prepend(notice)
 return
 }
 else if(page==='Reports'){filters=v;return report()}
 else if(page==='Upload'){
 $('#progress').textContent='Reading document… Scans may take a minute.'
 if(v.file.size>5242880)throw Error('Maximum file size is 5 MiB (5,242,880 bytes).')
 if(!/\.(pdf|jpe?g|png)$/i.test(v.file.name)||!['application/pdf','image/png','image/jpeg'].includes(v.file.type))throw Error('Choose a PDF, JPEG or PNG file.')
 if(!head.dataset.ocr)fd.set('text',await read(v.file))
 const {id}=await api('upload',fd)
 return await load('Documents',id)
 }
 await load()
 }catch(e){fail(e);if($('#progress'))$('#progress').textContent=''}finally{b.disabled=false}
}
load().catch(fail)
setInterval(async()=>{if(user&&$('nav')){try{const s=await api('state');if(s.user!==user)return load();const waiting=s.docs.filter(mine);const inbox=$('nav [data-page=Inbox]');if(inbox)inbox.textContent='Inbox · '+waiting.length;if(waiting.length>knownWaiting){const note=document.createElement('p');note.className='panel';note.setAttribute('role','status');const added=waiting.length-knownWaiting;note.textContent='Notification · '+added+' document'+(added>1?'s are':' is')+' waiting for your approval.';out.prepend(note)}knownWaiting=waiting.length}catch{}}},30000)
}

