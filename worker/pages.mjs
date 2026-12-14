import {getDocumentProxy,extractText} from 'unpdf'
import app from './app.js'

// Read searchable pages from the original bytes, preserving line boundaries.
async function readPDF(blob){
 const pdf=await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()),{isEvalSupported:false})
 try{
  if(pdf.numPages>20)return ''
  const {text}=await extractText(pdf)
  return text.join('\n').trim()
 }finally{await pdf.loadingTask.destroy()}
}
export default {
 fetch(request,env,ctx){
  if(!env.AI||new URL(request.url).pathname!=='/upload')return app.fetch(request,env,ctx)
  const AI={
   run:(...args)=>env.AI.run(...args),
   async toMarkdown(file,options){
    try{
     const data=await readPDF(file.blob)
     if(data.length>15)return {data,format:'text'}
    }catch{console.warn('PDF text unavailable. Trying Cloudflare conversion.')}
    return env.AI.toMarkdown(file,options)
   }
  }
  return app.fetch(request,{DB:env.DB,FILES:env.FILES,AI},ctx)
 }
}
