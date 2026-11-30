import http from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {handle} from './app.mjs';
import {fileResponse} from './http.mjs';

const root = resolve(import.meta.dirname, '../public');
const port = Number(process.env.PORT || 3000);
const origin = process.env.APP_ORIGIN || `http://localhost:${port}`;
const env = {...process.env, APP_ORIGIN:origin, NODE_ENV:process.env.NODE_ENV || 'development'};
async function asset(path) {
  const name = resolve(root,'.' + path);
  if (!name.startsWith(root + sep)) return null;
  try { return fileResponse(name,await readFile(name)); } catch {return null;}
}
http.createServer(async (incoming,outgoing) => {
  try {
    const parts = [];
    let size = 0;
    for await (const chunk of incoming) {
      size += chunk.length;
      if (size > (incoming.url==='/api/stripe/webhook'?262144:32768)) {outgoing.writeHead(413).end(); return;}
      parts.push(chunk);
    }
    const request = new Request(new URL(incoming.url,origin), {
      method:incoming.method, headers:incoming.headers,
      body:parts.length ? Buffer.concat(parts) : undefined
    });
    const response = await handle(request,env,asset);
    const headers = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) headers['set-cookie'] = cookies;
    outgoing.writeHead(response.status,headers);
    if (incoming.method === 'HEAD' || !response.body) outgoing.end();
    else await pipeline(Readable.fromWeb(response.body),outgoing);
  } catch {if(!outgoing.headersSent) outgoing.writeHead(400); outgoing.end();}
}).listen(port,process.env.HOST || '127.0.0.1',() => console.log('Plonora is available at ' + origin));
