// Render client source before bundling so Worker transforms cannot introduce
// helper references that do not exist in the browser.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const read=path=>readFileSync(path,'utf8')
const ui=read('ui.js')
const html=Function(ui+';return html')()
mkdirSync('dist/server',{recursive:true})
writeFileSync('dist/server/index.js',[read('accounts.js'),read('worker/index.js'),ui.slice(0,ui.indexOf('const html=')),'const html='+JSON.stringify(html)].join('\n'),{mode:0o600})
