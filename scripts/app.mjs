import {workspacePage,renderWeb} from '../server/web.mjs';
import {api, guardPage} from '../server/api.mjs';
import {secure} from './http.mjs';

export async function handle(request, env, asset) {
  const url = new URL(request.url);
  try {
    let result;
    if (url.pathname.startsWith('/api/')) {
      result = await api(request, env);
    } else if (url.pathname === '/account' && request.method === 'GET') {
      result = new Response(null, {status:303, headers:{Location:'/settings'}});
    } else if (request.method !== 'GET' && request.method !== 'HEAD') {
      result = new Response('Method not allowed', {status:405});
    } else {
      const render = async () => {
        if(env.FOLIO_WEB_URL && workspacePage(url.pathname)) return renderWeb(request,env);
        if (/^\/(?:login|signup|register|forgot(?:-password)?|verify|verified|reset(?:-password)?|settings|onboarding|terms|privacy|auth\/error|dashboard)?\/?$/.test(url.pathname)) {
          return asset('/index.html');
        }
        return (await asset(url.pathname)) || new Response('Not found',{status:404});
      };
      result = await guardPage(request,env,render);
    }
    return secure(result,url);
  } catch {
    return secure(Response.json({error:'Folio could not complete the request. Please try again.'},{status:503}),url);
  }
}
