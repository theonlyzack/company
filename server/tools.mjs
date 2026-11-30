export async function toolRequest(env, token, path, method, data) {
  if (!env.FOLIO_SERVICE_URL || !env.FOLIO_SERVICE_KEY) {
    return Response.json({error:'The financial tools service is not configured.'},{status:503});
  }
  const base=new URL(env.FOLIO_SERVICE_URL);
  const url=new URL(base.origin);
  url.pathname=path.split('?')[0];
  url.search=path.includes('?')?path.slice(path.indexOf('?')):'';
  try {
    const upstream=await fetch(url,{method,redirect:'error',headers:{
      Authorization:'Bearer '+token,'X-Folio-Service-Key':env.FOLIO_SERVICE_KEY,'Content-Type':'application/json'
    },body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(65000)});
    return new Response(upstream.body,{status:upstream.status,headers:{'Content-Type':upstream.headers.get('Content-Type')||'application/json'}});
  } catch {
    return Response.json({error:'Financial tools are temporarily unavailable. Try again shortly.'},{status:503});
  }
}

// Bounds bursts at the gateway. Auth and external AI usage also have their own service limits.
const usage = new Map();
export function limitMember(user,now=Date.now()) {
  if (usage.size>1000) for(const [key,entry] of usage) if(entry.until<=now) usage.delete(key);
  const entry=usage.get(user);
  if(!entry || entry.until<=now) {usage.set(user,{until:now+60000,count:1}); return true;}
  return ++entry.count<=120;
}
