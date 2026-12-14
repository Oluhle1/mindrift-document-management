import {execFileSync} from 'node:child_process'
import {existsSync,writeFileSync,readFileSync,copyFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const wrangler=(...args)=>execFileSync(process.platform==='win32'?'npx.cmd':'npx',['--yes','wrangler@4',...args],{stdio:'inherit',shell:process.platform==='win32'})
const dry=process.argv.includes('--check')
if(!dry&&!process.env.CLOUDFLARE_API_TOKEN&&!process.argv.includes('--resume'))wrangler('login')
if(!dry){
 const path='wrangler.json'
 const config=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
 const files=config.r2_buckets?.find(b=>b.binding==='FILES')
 if(!files)throw Error('Missing FILES binding in wrangler.json')
 if(!files.bucket_name){
  // Bind R2 explicitly before the first Worker version exists.
  const bucket='mindrift-payables-files'
  try{
   wrangler('r2','bucket','info',bucket)
  }catch{
   console.log('Checking whether the project bucket can be created…')
   try{wrangler('r2','bucket','create',bucket)}
   catch{throw Error('R2 unavailable. Check R2 activation and bucket permissions in Cloudflare, then retry with --resume.')}
  }
  if(!existsSync(path+'.bak'))copyFileSync(path,path+'.bak')
  files.bucket_name=bucket
  writeFileSync(path,JSON.stringify(config,null,2)+'\n')
 }
}
if(!existsSync('accounts.js')){
 if(existsSync('logins.txt'))throw Error('Existing login file found without account hashes. Restore the matching accounts.js or move logins.txt first.')
 const {spawnSync}=await import('node:child_process')
 const result=spawnSync(process.execPath,['accounts.mjs'])
 if(result.status!==0)throw Error('Account generation failed')
 if(result.stderr.length)writeFileSync('logins.txt',result.stderr,{mode:0o600,flag:'wx'})
 writeFileSync('accounts.js',result.stdout,{mode:0o600,flag:'wx'})
}
await import('./build-server.mjs')
if(dry)wrangler('deploy','--dry-run')
else{
 wrangler('deploy')
 wrangler('d1','migrations','apply','DB','--remote')
 console.log('Use the workers.dev URL printed above. Keep logins.txt private. Repeat deployments from the same folder.')
}
