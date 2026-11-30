const types = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', json: 'application/json'
};

export function fileResponse(path, bytes) {
  return new Response(bytes, {headers: {'Content-Type': types[path.split('.').pop()] || 'application/octet-stream'}});
}

export function secure(response, url) {
  const h = response.headers;
  h.set('Cache-Control',response.ok && url.pathname.startsWith('/_next/static/')?'public, max-age=31536000, immutable':'no-store');
  h.set('Referrer-Policy',url.pathname === '/api/confirm' ? 'strict-origin' : 'no-referrer');
  h.set('X-Content-Type-Options','nosniff');
  h.set('X-Frame-Options','DENY');
  const formAction = url.pathname === '/api/confirm' ? "'self' https://accounts.google.com https://appleid.apple.com https://account.apple.com" : "'self'";
  if (!h.has('Content-Security-Policy') || url.pathname==='/api/confirm') h.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action " + formAction);
  h.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if (url.protocol === 'https:') h.set('Strict-Transport-Security','max-age=31536000');
  return response;
}
