import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const ui=readFileSync('ui.js','utf8')
const output=Function(ui+';return html')()
mkdirSync('docs',{recursive:true})
writeFileSync('docs/index.html',output)
