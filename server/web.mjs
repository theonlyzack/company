export function workspacePage(path) {
  return path==='/' || /^\/(news|features|pricing|about|faq|dashboard|overview|income|expenses|budgets|savings|reports|planner|profiles|approvals|modules|tools|demo|_next|media|fonts)(\/|$)/.test(path);
}

export async function renderWeb(request,env) {
  const target=new URL(env.FOLIO_WEB_URL || 'http://127.0.0.1:3050');
  const incoming=new URL(request.url);
  target.pathname=incoming.pathname;
  target.search=incoming.search;
  const nonce=btoa(Array.from(crypto.getRandomValues(new Uint8Array(18)),b=>String.fromCharCode(b)).join(''));
  const policy="default-src 'self'; script-src 'self' 'nonce-"+nonce+"'"+(env.FOLIO_RENDER_DEV==='1'?" 'unsafe-eval'":"")+"; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'"+(!['/','/about','/features','/pricing','/faq','/news'].includes(incoming.pathname)?" wss://ws.kraken.com":"")+"; frame-src https://www.tradingview-widget.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
  // Keep user cookies and private keys in the gateway. The renderer receives navigation headers only.
  const headers=new Headers({'Content-Security-Policy':policy});
  for(const name of ['accept','rsc','next-router-state-tree','next-router-prefetch','next-url','next-router-segment-prefetch']) {
    const value=request.headers.get(name);
    if(value) headers.set(name,value);
  }
  const upstream=await fetch(target,{headers,method:request.method,redirect:'manual'});
  const output=new Headers();
  for(const name of ['content-type','vary','location']) if(upstream.headers.has(name)) output.set(name,upstream.headers.get(name));
  output.set('Content-Security-Policy',policy);
  return new Response(upstream.body,{status:upstream.status,headers:output});
}
