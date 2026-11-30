import {readdir, readFile, mkdir, writeFile, copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const root = resolve(import.meta.dirname,'..');
const files = await readdir(resolve(root,'public'),{recursive:true,withFileTypes:true});
const assets = {};
for(const f of files.filter(f => f.isFile() && !f.name.startsWith('.'))) {
  const p = resolve(f.parentPath,f.name);
  assets[p.slice(resolve(root,'public').length)] = (await readFile(p)).toString('base64');
}
if(!assets['/index.html']) throw new Error('Missing app entry');
const modules = await Promise.all(['server/report.mjs','server/finance.mjs','server/tools.mjs','server/web.mjs','server/mobile-auth.mjs','server/api.mjs','scripts/http.mjs','scripts/app.mjs'].map(p=>readFile(resolve(root,p),'utf8')));
const source = modules.map(s=>s.replace(/^import .*?;\s*$/gm,'')).join('\n');
const target = resolve(root,'dist/server');
await mkdir(target,{recursive:true});
await mkdir(resolve(root,'dist/.openai'),{recursive:true});
await copyFile(resolve(root,'.openai/hosting.json'),resolve(root,'dist/.openai/hosting.json'));
await writeFile(resolve(target,'index.js'),source + '\nconst embeddedFiles = '+JSON.stringify(assets)+`;
export default {fetch(request,env) {
  return handle(request,env,path => {
    if (!Object.hasOwn(embeddedFiles,path)) return null;
    return fileResponse(path,Uint8Array.from(atob(embeddedFiles[path]),c=>c.charCodeAt(0)));
  });
}};
`);
console.log('Built Worker with ' + Object.keys(assets).length + ' assets.');
