export function browser(call, origin) {
  const jar = new Map();
  return async (path, data, form=false) => {
    const headers = {cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')};
    const init = {headers,redirect:'manual'};
    if (data !== undefined) {
      init.method = 'POST';
      headers.origin = origin;
      headers['content-type'] = form?'application/x-www-form-urlencoded':'application/json';
      init.body = form?new URLSearchParams(data).toString():JSON.stringify(data);
    }
    const response = await call(new Request(origin+path,init));
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const i = pair.indexOf('=');
      if (/; Max-Age=0(?:;|$)/i.test(cookie)) jar.delete(pair.slice(0,i));
      else jar.set(pair.slice(0,i),pair.slice(i+1));
    }
    return response;
  };
}
