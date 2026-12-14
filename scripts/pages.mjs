import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const ui=readFileSync('ui.js','utf8')
const local=readFileSync('local.js','utf8')
const output=Function(ui+';return html')().replace('<script>',()=>'<script>\n'+ui.slice(0,ui.indexOf('const html='))+local+'\n;')
mkdirSync('docs',{recursive:true})
writeFileSync('docs/index.html',output)
