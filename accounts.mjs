import {randomBytes,pbkdf2Sync} from 'node:crypto'
const hashes={}
const roles=['Admin','Reviewer','Manager','Finance','Viewer']
const configured=roles.map(role=>process.env['DMS_'+role.toUpperCase()])
const random=!configured.some(Boolean)
if(random&&process.env.NODE_ENV==='production')throw Error('Configure the five DMS passwords')
if(!random&&(new Set(configured).size!==5||configured.some(v=>!v||v.length<14)))throw Error('Provide five unique passwords of 14+ characters')
for(const [i,role] of roles.entries()){
 const password=random?randomBytes(15).toString('base64url'):configured[i]
 if(random)console.error(role,password)
 hashes[role]=pbkdf2Sync(password,role,100000,32,'sha256').toString('hex')
}
console.log('const hashes='+JSON.stringify(hashes))
