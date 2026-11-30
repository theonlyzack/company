// Run the three application processes. Supabase and its database run separately.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
for(const name of ['.env.local','.env.services.local']) {
  if(existsSync(resolve(root,name))) process.loadEnvFile(resolve(root,name));
}
const env={...process.env};
env.FOLIO_WEB_URL ||= 'http://127.0.0.1:3050';
env.FOLIO_SERVICE_URL ||= 'http://127.0.0.1:3051';
if(!env.FOLIO_SERVICE_KEY || !env.FOLIO_DATABASE_URL) {
  console.error('Set FOLIO_SERVICE_KEY and FOLIO_DATABASE_URL before starting the financial workspace.');
  process.exit(1);
}
const children=[];
let stopping=false;
function stop(code=0) {
  if(stopping)return;
  stopping=true;
  for(const child of children) child.kill('SIGTERM');
  process.exitCode=code;
}
function run(file,args,options) {
  const child=spawn(file,args,{cwd:root,stdio:'inherit',...options});
  children.push(child);
  child.on('error',error=>{console.error(error.message);stop(1);});
  child.on('exit',code=>stop(code || 0));
}
const web=new URL(env.FOLIO_WEB_URL), service=new URL(env.FOLIO_SERVICE_URL);
const dev=process.argv.includes('--dev');
env.FOLIO_RENDER_DEV=dev?'1':'0';
const rendererEnv={PATH:env.PATH,HOME:env.HOME,TMPDIR:env.TMPDIR,NEXT_TELEMETRY_DISABLED:'1',NODE_ENV:dev?'development':'production'};
rendererEnv.FOLIO_NEWS_SERVICE_ORIGIN = service.origin;
run(process.execPath,['node_modules/next/dist/bin/next',dev?'dev':'start','-H',web.hostname,'-p',web.port],{cwd:resolve(root,'web'),env:rendererEnv});
const python=env.FOLIO_PYTHON || (existsSync(resolve(root,'.venv/bin/python'))?resolve(root,'.venv/bin/python'):'python3');
run(python,['-m','uvicorn','service.main:app','--host',service.hostname,'--port',service.port],{env});
run(process.execPath,['scripts/dev.mjs'],{env});
process.on('SIGINT',()=>stop());
process.on('SIGTERM',()=>stop());
