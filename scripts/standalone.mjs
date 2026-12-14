// Publish this installed MindRift Worker as a separate Cloudflare Pages project.
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,existsSync,mkdirSync,mkdtempSync,copyFileSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const config=JSON.parse(readFileSync('wrangler.json','utf8').replace(/^\uFEFF/,''))
const id=config.d1_databases?.find(x=>x.binding==='DB')?.database_id
const bucket=config.r2_buckets?.find(x=>x.binding==='FILES')?.bucket_name
if(config.name!=='mindrift-payables'||!id||/^0{8}-/.test(id)||bucket!=='mindrift-payables-files'||!existsSync('accounts.js')){
 throw Error('Run from the original MindRift deployment folder with its existing D1 ID, R2 bucket and accounts.js.')
}
const name='mindrift-dms-oluhle'
const marker=resolve('.wrangler',name+'.created')
const stage=mkdtempSync(join(tmpdir(),'mindrift-pages-'))
const windows=process.platform==='win32'
const run=(...args)=>execFileSync(windows?'npx.cmd':'npx',['--yes','wrangler@4','pages',...args],{cwd:stage,stdio:'inherit',shell:windows})
try{
 await import('./build-server.mjs')
 mkdirSync(join(stage,'public'))
 // Install pinned build dependencies outside the public directory. Only the
 // bundled Worker goes to Pages. Keep account hashes out of npm's install step.
 writeFileSync(join(stage,'package.json'),'{"private":true,"type":"module"}')
 execFileSync(windows?'npm.cmd':'npm',['install','--no-audit','--no-fund','--ignore-scripts','unpdf@3.1.0','esbuild@0.25.12'],{cwd:stage,stdio:'inherit',shell:windows})
 copyFileSync('dist/server/index.js',join(stage,'app.js'))
 copyFileSync('worker/pages.mjs',join(stage,'entry.mjs'))
 const esbuild=createRequire(join(stage,'package.json'))('esbuild')
 try{
  await esbuild.build({absWorkingDir:stage,entryPoints:['entry.mjs'],bundle:true,conditions:['workerd'],
  platform:'browser',format:'esm',minify:true,outfile:'public/_worker.js'})
 }finally{
  // Release the native esbuild executable before Windows removes node_modules.
  await esbuild.stop()
 }
 console.log('Built Pages Worker with server-side PDF text extraction.')
 const settings={name,pages_build_output_dir:'./public',compatibility_date:config.compatibility_date,
  d1_databases:[{binding:'DB',database_name:'mindrift-payables-db',database_id:id}],
  r2_buckets:[{binding:'FILES',bucket_name:bucket}],ai:{binding:'AI'}}
 writeFileSync(join(stage,'wrangler.json'),JSON.stringify(settings,null,2))
 if(!existsSync(marker)){
  run('project','create',name,'--production-branch','main')
  mkdirSync('.wrangler',{recursive:true})
  writeFileSync(marker,name)
 }
 run('deploy','public','--project-name',name,'--branch','main')
 console.log('Open the production pages.dev domain listed in Cloudflare Pages for '+name+'. Keep using the existing MindRift credentials.')
}finally{
 try{
  rmSync(stage,{recursive:true,force:true,maxRetries:6,retryDelay:200})
 }catch(error){
  // Cleanup must not mask the result of the actual deployment.
  console.warn('Temporary folder cleanup failed ('+error.code+'). Remove this folder after the process closes:',stage)
 }
}
