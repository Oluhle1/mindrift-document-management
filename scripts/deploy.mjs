import {execFileSync} from 'node:child_process'
import {existsSync,writeFileSync,readFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const wrangler=(...args)=>execFileSync(process.platform==='win32'?'npx.cmd':'npx',['--yes','wrangler@4',...args],{stdio:'inherit',shell:process.platform==='win32'})
const dry=process.argv.includes('--check')
if(!dry&&!process.env.CLOUDFLARE_API_TOKEN)wrangler('login')
if(!existsSync('accounts.js')){
 if(existsSync('logins.txt'))throw Error('Existing login file found without account hashes. Restore the matching accounts.js or move logins.txt first.')
 const {spawnSync}=await import('node:child_process')
 const result=spawnSync(process.execPath,['accounts.mjs'])
 if(result.status!==0)throw Error('Account generation failed')
 if(result.stderr.length)writeFileSync('logins.txt',result.stderr,{mode:0o600,flag:'wx'})
 writeFileSync('accounts.js',result.stdout,{mode:0o600,flag:'wx'})
}
mkdirSync('dist/server',{recursive:true})
writeFileSync('dist/server/index.js',['accounts.js','worker/index.js','ui.js'].map(f=>readFileSync(f,'utf8')).join('\n'))
if(dry)wrangler('deploy','--dry-run')
else{
 wrangler('deploy')
 wrangler('d1','migrations','apply','DB','--remote')
 console.log('Use the workers.dev URL printed above. Keep logins.txt private. Repeat deployments from the same folder.')
}
