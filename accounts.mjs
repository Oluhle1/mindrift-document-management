import {randomBytes,pbkdf2Sync} from 'node:crypto'
const hashes={}
for(const role of ['Admin','Reviewer','Manager','Finance','Viewer']){
 const password=randomBytes(15).toString('base64url')
 console.error(role,password)
 hashes[role]=pbkdf2Sync(password,role,100000,32,'sha256').toString('hex')
}
console.log('const hashes='+JSON.stringify(hashes))
