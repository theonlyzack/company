import {nativeAuthentication, ticketKey, seal, unseal, allowAttempt} from './mobile-auth.mjs';
import {monthlyReport} from './report.mjs';
import {memberTables, memberRows, financeState, changeRecord} from './finance.mjs';
import {toolRequest, limitMember} from './tools.mjs';
// Server-only. Browsers receive opaque HttpOnly cookies and never receive Supabase keys.
const POLICY = '2026-11-27';
const PROVIDERS = ['google', 'apple'];
const TYPES = ['signup', 'email', 'email_change', 'recovery'];
const EMPLOYMENT = ['employed', 'self-employed', 'student', 'retired', 'unemployed', 'other'];
const COUNTRIES = new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
const protectedRoutes = new Set(['/account','/settings','/onboarding','/dashboard','/reset-password','/reset','/overview','/income','/expenses','/budgets','/savings','/reports','/planner','/profiles','/approvals']);
const ok = (data = {}) => Response.json({ok:true, ...data});
const redirect = location => new Response(null, {status:303, headers:{Location:location}});
class Problem extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
function requireThat(condition, message, status = 400) {
  if (!condition) throw new Problem(status, message);
}
function context(request, env) {
  const url = new URL(request.url);
  const origin = env.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : url.origin;
  const secure = new URL(origin).protocol === 'https:';
  const prefix = secure ? '__Host-folio_' : 'folio_';
  const jar = new Map();
  for (const item of (request.headers.get('cookie') || '').split(';')) {
    const i = item.indexOf('=');
    if (i > 0) jar.set(item.slice(0,i).trim(), item.slice(i+1));
  }
  const mutations = new Map();
  function set(name, value, age) {
    requireThat(/^[A-Za-z0-9_.~-]*$/.test(value), 'Invalid session data.', 502);
    const key = prefix + name;
    jar.set(key,value);
    mutations.set(key, key+'='+value+'; Path=/; HttpOnly; SameSite=Lax'+(secure?'; Secure':'')+(age == null?'':'; Max-Age='+age));
  }
  return {request,env,url,origin,secure,set,get:name=>jar.get(prefix+name),clear:name=>set(name,'',0),
    finish(response) {
      const headers = new Headers(response.headers);
      headers.set('Cache-Control','no-store, private');
      // Native form posts need a non-null Origin. The token hash must never appear in a Referer.
      headers.set('Referrer-Policy',url.pathname==='/api/confirm'?'strict-origin':'no-referrer');
      headers.set('X-Content-Type-Options','nosniff');
      headers.set('X-Frame-Options','DENY');
      for (const value of mutations.values()) headers.append('Set-Cookie',value);
      return new Response(response.body,{headers,status:response.status});
    }
  };
}
const configured = c => Boolean(c.env.SUPABASE_URL && c.env.SUPABASE_PUBLISHABLE_KEY && c.env.APP_ORIGIN);
function checkConfig(c) {
  requireThat(configured(c), 'Authentication is unavailable. Please try again later.', 503);
  requireThat(c.secure || ['localhost','127.0.0.1','[::1]'].includes(new URL(c.origin).hostname), 'HTTPS is required for sign-in.', 503);
  const upstreamUrl = new URL(c.env.SUPABASE_URL);
  requireThat(upstreamUrl.protocol === 'https:' || (upstreamUrl.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(upstreamUrl.hostname)), 'A secure Supabase connection is required.', 503);
}
async function upstream(c, path, {method='GET', data, token, admin=false, prefer}={}) {
  checkConfig(c);
  const key = admin ? c.env.SUPABASE_SECRET_KEY : c.env.SUPABASE_PUBLISHABLE_KEY;
  requireThat(key,'Account administration is unavailable.',503);
  const headers = {apikey:key, 'Content-Type':'application/json'};
  if (token || key.startsWith('eyJ')) headers.Authorization = 'Bearer '+(token || key);
  if (prefer) headers.Prefer = prefer;
  let response;
  try {
    response = await fetch(new URL(path,c.env.SUPABASE_URL), {method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(12000)});
  } catch { throw new Problem(503,'The account service is temporarily unavailable.'); }
  const body = await response.text();
  let result;
  try { result = body ? JSON.parse(body) : {}; } catch { throw new Problem(502,'The account service returned an unexpected response.'); }
  if (!response.ok) {
    const code = result.error_code || result.code;
    const message = response.status === 429 ? 'Too many attempts. Please try again later.' : 'The account service could not complete this request.';
    throw new Problem(response.status>=500?503:response.status,message,code);
  }
  return result;
}
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const digest = async str => b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str))));
function validateEmail(value) {
  const email = typeof value==='string'?value.trim():'';
  requireThat(email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email), 'Enter a valid email address.');
  return email;
}
function password(data) {
  const value = data.password;
  requireThat(typeof value==='string' && value.length>=12 && new TextEncoder().encode(value).length<=72 && /\p{L}/u.test(value) && /[^\p{L}\s]/u.test(value), 'Use at least 12 characters, including a letter and a number or symbol, within 72 bytes.');
  requireThat(value===data.confirm_password,'The passwords must match.');
  return value;
}
function name(value) {
  requireThat(typeof value==='string' && value.trim().length>0 && value.trim().length<=80,'Enter a name of up to 80 characters.');
  return value.trim();
}
function region(data) {
  requireThat(COUNTRIES.has(data.country),'Choose a country.');
  requireThat(CURRENCIES.has(data.currency),'Choose a currency.');
  return {country:data.country,currency:data.currency};
}
function consent(data) {
  requireThat(data.terms===true && data.privacy===true,'Accept both the Terms and Conditions and Privacy Policy.');
  return {terms_accepted:true,privacy_accepted:true,terms_version:POLICY,privacy_version:POLICY};
}
async function readBody(request) {
  const isForm = new URL(request.url).pathname==='/api/confirm';
  const media = isForm?'application/x-www-form-urlencoded':'application/json';
  requireThat(request.headers.get('content-type')?.split(';')[0].trim()===media,'Unsupported request format.',415);
  requireThat(Number(request.headers.get('content-length') || 0)<=16384,'Request too large.',413);
  const reader = request.body?.getReader();
  requireThat(reader,'Missing request body.');
  const decoder = new TextDecoder();
  let bytes=0, body='';
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    bytes+=value.length;
    if (bytes>16384) {await reader.cancel(); throw new Problem(413,'Request too large.');}
    body+=decoder.decode(value,{stream:true});
  }
  body+=decoder.decode();
  try {
    const parsed = isForm?Object.fromEntries(new URLSearchParams(body)):JSON.parse(body);
    requireThat(parsed && typeof parsed==='object' && !Array.isArray(parsed),'Invalid request.');
    return parsed;
  } catch { throw new Problem(400,'Invalid request.'); }
}
async function providers(c) {
  const settings = await upstream(c,'/auth/v1/settings');
  return Object.fromEntries(PROVIDERS.map(p=>[p,settings.external?.[p]===true]));
}
function clearSession(c) { for (const name of ['access','refresh','remember','recovery','flow','target','persist','social']) c.clear(name); }
function saveSession(c,session,persist) {
  requireThat(session.access_token && session.refresh_token,'Sign-in did not return a session.',502);
  c.set('access',session.access_token,persist?Number(session.expires_in)||3600:undefined);
  c.set('refresh',session.refresh_token,persist?60*60*24*30:undefined);
  c.set('remember',persist?'1':'0',persist?60*60*24*30:undefined);
  c.clear('recovery');
}
const unauthorized = () => new Problem(401,'Please sign in to continue.');
async function session(c) {
  let token=c.get('access');
  if (token) {
    try { return {token,user:await upstream(c,'/auth/v1/user',{token})}; }
    catch (e) { if (![401,403].includes(e.status)) throw e; }
  }
  const refresh=c.get('refresh');
  if (!refresh) throw unauthorized();
  try {
    const fresh=await upstream(c,'/auth/v1/token?grant_type=refresh_token',{method:'POST',data:{refresh_token:refresh}});
    saveSession(c,fresh,c.get('remember')==='1');
    token=fresh.access_token;
    return {token,user:await upstream(c,'/auth/v1/user',{token})};
  } catch(e) {
    if (![400,401,403].includes(e.status)) throw e;
    clearSession(c);
    throw unauthorized();
  }
}
function profilePath(s) {
  return '/rest/v1/profiles?id=eq.'+encodeURIComponent(s.user.id);
}
function present(row, user) {
  // Provider names are editable suggestions only. Keep a saved name, even if a later identity has different metadata.
  const metadata = [user?.user_metadata, ...(user?.identities || []).map(i=>i.identity_data)].filter(Boolean);
  function suggestedName(key) {
    if (row.onboarding_completed) return '';
    for (const value of metadata) {
      if (typeof value[key] === 'string' && value[key].trim()) return value[key].trim().slice(0,80);
    }
    return '';
  }
  return {first_name:row.first_name || suggestedName('given_name'),last_name:row.last_name || suggestedName('family_name'),country:row.country,currency:row.currency,
    employment:row.employment_status,income:row.monthly_income,expenses:row.monthly_expenses,
    goals:row.financial_goals??[],preferences:row.financial_preferences??[],
    onboarding_step:row.onboarding_completed?8:row.onboarding_step,onboarding_complete:row.onboarding_completed};
}
async function profile(c,s) {
  const [row] = await upstream(c,profilePath(s)+'&select=*',{token:s.token});
  requireThat(row,'Your financial profile could not be loaded. Please try again later.',503);
  return row;
}
async function saveFirstProviderName(c, s, row) {
  if (row.onboarding_completed || row.onboarding_step !== 1) return;
  const suggested = present(row,s.user);
  const changes = {};
  const filter = new URLSearchParams();
  for (const field of ['first_name','last_name']) {
    if (!row[field] && suggested[field]) {
      changes[field] = suggested[field];
      // A simultaneous profile edit takes precedence over the initial provider suggestion.
      filter.set(field, row[field] == null ? 'is.null' : 'eq.');
    }
  }
  if (Object.keys(changes).length) {
    await upstream(c,profilePath(s)+'&'+filter,{method:'PATCH',token:s.token,data:changes});
  }
}
const mobilePages=['/dashboard','/expenses','/planner','/modules/investments','/tools/books','/settings','/demo','/privacy'];
function destination(c,row) {
  if(!row.onboarding_completed) return '/onboarding';
  const pending=c.get('mobile_page');
  if(pending && c.get('ios')==='1') {
    c.clear('mobile_page');
    return mobilePages[Number(pending)] || '/dashboard';
  }
  return '/dashboard';
}
async function startOAuth(c,provider,{s,persist=false}={}) {
  requireThat(PROVIDERS.includes(provider),'Choose an available provider.');
  requireThat((await providers(c))[provider],'This sign-in provider is unavailable.',503);
  const verifier=b64(crypto.getRandomValues(new Uint8Array(48)));
  const params=new URLSearchParams({provider,redirect_to:c.origin+'/api/callback',code_challenge:await digest(verifier),code_challenge_method:'s256'});
  let url;
  if (s) {
    params.set('skip_http_redirect','true');
    const result=await upstream(c,'/auth/v1/user/identities/authorize?'+params,{token:s.token});
    const dest=new URL(result.url);
    const allowed=provider==='google'?['accounts.google.com']:['appleid.apple.com','account.apple.com'];
    requireThat(dest.protocol==='https:' && allowed.includes(dest.hostname),'Invalid provider redirect.',502);
    url=dest.href;
  } else {
    url=new URL('/auth/v1/authorize?'+params,c.env.SUPABASE_URL).href;
  }
  c.set('flow',verifier,600);
  c.set('target',s?.user.id || 'login',600);
  c.set('persist',persist?'1':'0',600);
  return url;
}
async function oauthCallback(c) {
  const verifier=c.get('flow'), target=c.get('target'), persist=c.get('persist')==='1';
  for (const name of ['flow','target','persist']) c.clear(name);
  const code=c.url.searchParams.get('code');
  const errorPage=target && target!=='login'?'/settings?error=link':'/login?error=oauth';
  if (!verifier || !target || !code || code.length>512 || c.url.searchParams.has('error')) return redirect(errorPage);
  try {
    const result=await upstream(c,'/auth/v1/token?grant_type=pkce',{method:'POST',data:{auth_code:code,code_verifier:verifier}});
    const s={user:await upstream(c,'/auth/v1/user',{token:result.access_token}),token:result.access_token};
    if (target!=='login') {
      requireThat(s.user.id===target && (await session(c)).user.id===target,'Account mismatch.',403);
    }
    const row=await profile(c,s);
    await saveFirstProviderName(c,s,row);
    saveSession(c,result,persist);
    return redirect(target!=='login' && row.onboarding_completed?'/settings':destination(c,row));
  } catch { return redirect(errorPage); }
}
function confirmFields(type,hash) {
  return TYPES.includes(type) && typeof hash==='string' && /^[A-Za-z0-9_-]{20,200}$/.test(hash);
}
const expired = type => type==='recovery'?'/forgot-password?error=expired':'/verify?error=expired';
function confirmationPage(c) {
  const type=c.url.searchParams.get('type'), hash=c.url.searchParams.get('token_hash');
  if (!confirmFields(type,hash)) return redirect(expired(type));
  const label=type==='recovery'?'Continue to password reset':'Confirm email address';
  const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+label+' · Plonora</title><style>body{margin:0;background:#f5f6ef;color:#123c32;font:1rem/1.55 system-ui;display:grid;min-height:100svh;place-items:center}main{padding:clamp(2rem,6vw,4rem);max-width:28rem}b{font-size:1.5rem}h1{font:normal clamp(2rem,7vw,3rem)/1.1 Georgia}button{background:#153f33;color:white;font:inherit;padding:.85rem 1.5rem;border:0;border-radius:.6rem;cursor:pointer}</style><main><b>Plonora</b><h1>'+label+'</h1><p>Continue to use this one-time link for your Plonora account.</p><form method="post" action="/api/confirm"><input type="hidden" name="type" value="'+type+'"><input type="hidden" name="token_hash" value="'+hash+'"><button>'+label+'</button></form></main></html>';
  return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com https://appleid.apple.com https://account.apple.com; frame-ancestors 'none'; base-uri 'none'"}});
}
async function confirmEmail(c, data) {
  const {type,token_hash}=data;
  if (!confirmFields(type,token_hash)) return redirect(expired(type));
  let result;
  try {result=await upstream(c,'/auth/v1/verify',{method:'POST',data:{type,token_hash}});}
  catch(e) {if (e.status>=500 || e.status===429) throw e; return redirect(expired(type));}
  if (!result.access_token) return redirect(type==='email_change'?'/verified?change=pending':expired(type));
  if (type==='recovery') {
    clearSession(c);
    c.set('recovery',result.access_token,Math.min(Number(result.expires_in)||600,600));
    return redirect('/reset-password');
  }
  const s={token:result.access_token,user:await upstream(c,'/auth/v1/user',{token:result.access_token})};
  const pending=c.get('social');
  clearSession(c);
  saveSession(c,result,false);
  if (pending && type!=='email_change') {
    const [provider,hash]=pending.split('.');
    if (PROVIDERS.includes(provider) && hash===await digest(s.user.email.toLowerCase())) {
      if (s.user.identities?.some(i=>i.provider===provider)) return redirect(destination(c,await profile(c,s)));
      try {return redirect(await startOAuth(c,provider,{s}));} catch {return redirect('/settings?error=link');}
    }
  }
  return redirect(type==='email_change'?'/verified?change=complete':'/verified');
}
async function sendEmail(c,path,data) {
  try {return await upstream(c,path,{method:'POST',data});}
  catch(e) {
    // Confirmed and pending accounts must get the same public response.
    if (!['user_already_exists','email_exists','user_not_found','email_not_confirmed'].includes(e.code)) throw e;
  }
}
async function startRegistration(c,d,social, browser = true) {
  const email=validateEmail(d.email), meta=consent(d);
  let payload, path;
  if (social) {
    requireThat(PROVIDERS.includes(d.provider),'Choose an available provider.');
    payload={email,create_user:true,data:meta};
    path='otp';
  } else {
    Object.assign(meta,{first_name:name(d.first_name),last_name:name(d.last_name)},region(d));
    payload={email,password:password(d),data:meta};
    path='signup';
  }
  const settings=await upstream(c,'/auth/v1/settings');
  requireThat(settings.mailer_autoconfirm===false,'Email confirmation must be enabled for registration.',503);
  if (social) requireThat(settings.external?.[d.provider]===true,'This sign-in provider is unavailable.',503);
  if (!browser) requireThat(await allowAttempt('registration-mail:'+email.toLowerCase(),6,Math.floor(Date.now()/1000)),'Please wait before requesting another email.',429);
  await sendEmail(c,'/auth/v1/'+path,payload);
  if (browser && social) c.set('social',d.provider+'.'+await digest(email.toLowerCase()),900);
  else if (browser) c.clear('social');
  return ok({next:'/verify',message:'Check your inbox for a confirmation link if your address is eligible.'});
}
function list(value) {
  requireThat(Array.isArray(value) && value.length<=20 && value.every(s=>typeof s==='string' && s.trim() && s.length<=100),'Choose valid preferences.');
  return [...new Set(value.map(s=>s.trim()))];
}
function amount(value) {
  if (value===null || value==='') return null;
  requireThat((typeof value==='string'||typeof value==='number') && /^\d{1,12}(\.\d{1,2})?$/.test(String(value)),'Enter a positive amount or zero with up to two decimal places.');
  return Number(value);
}
function stepChanges(d) {
  requireThat(Number.isInteger(d.step) && d.step>=1 && d.step<=7,'Choose a valid profile step.');
  if (d.skip===true) {requireThat(d.step>2,'Complete this step to continue.'); return {};}
  switch(d.step) {
    case 1:return {first_name:name(d.first_name),last_name:name(d.last_name)};
    case 2:return region(d);
    case 3:requireThat(EMPLOYMENT.includes(d.employment),'Choose your employment status.');return {employment_status:d.employment};
    case 4:return {monthly_income:amount(d.income)};
    case 5:return {financial_goals:list(d.goals)};
    case 6:return {monthly_expenses:amount(d.expenses)};
    case 7:return {financial_preferences:list(d.preferences)};
  }
}
async function onboarding(c,s,d) {
  const changes=stepChanges(d);
  const row=await profile(c,s);
  requireThat(row.onboarding_completed || d.step<=row.onboarding_step,'Finish earlier onboarding steps first.',409);
  let path=profilePath(s);
  if (!row.onboarding_completed) {
    path+='&onboarding_completed=eq.false&onboarding_step=eq.'+row.onboarding_step;
    changes.onboarding_step=Math.max(row.onboarding_step,Math.min(d.step+1,7));
    if (d.step===7) changes.onboarding_completed=true;
  }
  const rows=Object.keys(changes).length?await upstream(c,path,{method:'PATCH',token:s.token,data:changes,prefer:'return=representation'}):[row];
  requireThat(rows.length,'Your profile changed in another window. Reload to continue.',409);
  return ok({profile:present(rows[0]),next:destination(c,rows[0])});
}
const mobileReturn = 'plonora-auth://registration/complete';
async function mobileRegistration(c, action) {
  const now = Math.floor(Date.now()/1000);
  if (action === 'options' && c.request.method === 'GET') {
    const settings = await upstream(c,'/auth/v1/settings');
    const canRegister = settings.disable_signup !== true && settings.mailer_autoconfirm === false;
    const key = await ticketKey(c.env.FOLIO_NATIVE_AUTH_KEY);
    const available = PROVIDERS.filter(p => canRegister && key && settings.external?.[p] === true);
    return ok({enabled:canRegister, providers:available, countries:[...COUNTRIES], currencies:[...CURRENCIES], policy:POLICY,
      localSite:['localhost','127.0.0.1'].includes(new URL(c.origin).hostname) ? c.origin : undefined});
  }
  requireThat(c.request.method === 'POST','Method not allowed.',405);
  requireThat(!c.request.headers.has('origin') || c.request.headers.get('origin') === c.origin,'Invalid origin.',403);
  const d = await readBody(c.request);
  if (action === 'complete-link' || action === 'cancel-link') {
    const key = await ticketKey(c.env.FOLIO_NATIVE_AUTH_KEY);
    const intent = key && await unseal(key,'registration-link',d.ticket,now);
    requireThat(intent && /^[A-Za-z0-9_-]{43,128}$/.test(d.verifier || '') && await digest(d.verifier) === intent.challenge,'Provider verification expired.',401);
    const clearProof = () => upstream(c,'/auth/v1/logout?scope=local',{method:'POST',token:intent.proofToken}).catch(()=>{});
    if (action === 'cancel-link') { await clearProof(); return ok(); }
    requireThat(typeof d.code === 'string' && d.code.length > 0 && d.code.length <= 512,'Invalid provider callback.');
    const result = await upstream(c,'/auth/v1/token?grant_type=pkce',{method:'POST',data:{auth_code:d.code,code_verifier:d.verifier}});
    try {
      const s = {token:result.access_token,user:await upstream(c,'/auth/v1/user',{token:result.access_token})};
      requireThat(s.user.id === intent.sub && s.user.identities?.some(i => i.provider === intent.provider),'The provider account could not be verified.',403);
      await saveFirstProviderName(c,s,await profile(c,s));
      return ok({confirmed:true});
    } finally { await clearProof(); await upstream(c,'/auth/v1/logout?scope=local',{method:'POST',token:result.access_token}).catch(()=>{}); }
  }
  const email = validateEmail(d.email);
  if (action === 'register' || action === 'resend') {
    if (action === 'register' || d.provider) {
      requireThat(d.policy === POLICY,'Review the current Terms and Privacy Policy before continuing.',409);
      if (d.provider) requireThat(await ticketKey(c.env.FOLIO_NATIVE_AUTH_KEY),'Provider registration is unavailable.',503);
      return startRegistration(c,d,Boolean(d.provider),false);
    }
    requireThat(await allowAttempt('registration-mail:'+email.toLowerCase(),6,now),'Please wait before requesting another email.',429);
    await sendEmail(c,'/auth/v1/resend',{email,type:'signup'});
    return ok();
  }
  requireThat(action === 'verify','Page not found.',404);
  requireThat(typeof d.code === 'string' && /^[0-9]{6,10}$/.test(d.code),'Enter the code in the email.');
  requireThat(await allowAttempt('registration-code:'+email.toLowerCase(),8,now),'Too many verification attempts.',429);
  let key;
  if (d.provider) {
    consent(d);
    requireThat(d.policy === POLICY && PROVIDERS.includes(d.provider) && typeof d.challenge === 'string' && /^[A-Za-z0-9_-]{43}$/.test(d.challenge),'Invalid provider request.');
    key = await ticketKey(c.env.FOLIO_NATIVE_AUTH_KEY);
    requireThat(key && (await providers(c))[d.provider],'This provider is unavailable.',503);
  }
  let session;
  try { session = await upstream(c,'/auth/v1/verify',{method:'POST',data:{email,token:d.code,type:'email'}}); }
  catch(e) { if (e.status < 500 && e.status !== 429) throw new Problem(401,'This code is invalid or expired.'); throw e; }
  let linking = false;
  try {
    const user = await upstream(c,'/auth/v1/user',{token:session.access_token});
    requireThat(user.email_confirmed_at && user.email?.toLowerCase() === email.toLowerCase(),'Account verification failed.',401);
    if (!d.provider || user.identities?.some(i=>i.provider === d.provider)) return ok({confirmed:true});
    // An enrolled account must use its established MFA session to change sign-in methods.
    requireThat(!user.factors?.some(f => f.status === 'verified'),'Manage sign-in methods from your verified account settings.',403);
    const params = new URLSearchParams({provider:d.provider,redirect_to:mobileReturn,code_challenge:d.challenge,code_challenge_method:'s256',skip_http_redirect:'true'});
    const result = await upstream(c,'/auth/v1/user/identities/authorize?'+params,{token:session.access_token});
    const providerURL = new URL(result.url);
    const hosts = d.provider === 'google' ? ['accounts.google.com'] : ['appleid.apple.com','account.apple.com'];
    requireThat(providerURL.protocol === 'https:' && !providerURL.username && !providerURL.password && hosts.includes(providerURL.hostname),'Invalid provider redirect.',502);
    const ticket = await seal(key,'registration-link',{sub:user.id,challenge:d.challenge,provider:d.provider,proofToken:session.access_token},now+600);
    linking = true;
    return ok({url:providerURL.href,ticket});
  } finally {
    // The email proof never establishes a mobile or browser session. The separate provider
    // authorization can rely on this upstream session until its code has been exchanged.
    if (!linking) await upstream(c,'/auth/v1/logout?scope=local',{method:'POST',token:session.access_token}).catch(()=>{});
  }
}
async function routes(c) {
  const {pathname}=c.url;
  const method=c.request.method;
  if(pathname.startsWith('/api/mobile/registration/')) return mobileRegistration(c,pathname.slice('/api/mobile/registration/'.length));
  if(pathname.startsWith('/api/mobile/auth/')) {
    requireThat(method==='POST','Method not allowed.',405);
    requireThat(!c.request.headers.has('origin') || c.request.headers.get('origin')===c.origin,'Invalid origin.',403);
    const body=await readBody(c.request);
    return nativeAuthentication(pathname.slice('/api/mobile/auth/'.length),body,c.env,(path,opts)=>upstream(c,path,opts));
  }
  if (pathname==='/api/mobile-workspace' && method==='GET') {
    const page=c.url.searchParams.get('page');
    requireThat(mobilePages.includes(page),'Unknown workspace page.');
    c.set('ios','1');
    if(!['/demo','/privacy'].includes(page)) c.set('mobile_page',String(mobilePages.indexOf(page)),600);
    return redirect(page);
  }
  if ((pathname==='/api/news' && method==='GET') || (pathname==='/api/stripe/webhook' && method==='POST')) {
    requireThat(c.env.FOLIO_SERVICE_URL,'Service unavailable.',503);
    const webhook=pathname==='/api/stripe/webhook';
    const target=new URL(webhook?'/stripe/events':'/public/news',c.env.FOLIO_SERVICE_URL);
    try {
      const result=await fetch(target,{method,redirect:'error',signal:AbortSignal.timeout(30000),
        headers:webhook?{'Content-Type':'application/json','Stripe-Signature':c.request.headers.get('stripe-signature')||''}:{},
        body:webhook?await c.request.arrayBuffer():undefined});
      return new Response(result.body,{status:result.status,headers:{'Content-Type':'application/json'}});
    } catch {throw new Problem(503,'Service temporarily unavailable.');}
  }
  if (pathname==='/api/plans' && method==='GET') return Response.json({plans:await upstream(c,'/rest/v1/tool_plans?select=code,monthly_price,yearly_price,currency,daily_questions,max_active_rules&order=monthly_price.asc')});
  if (pathname.startsWith('/api/tools/') || pathname.startsWith('/api/finance/')) {
    const s=await session(c);
    const db=(path,options={})=>upstream(c,path,{...options,token:s.token});
    let data;
    if (method!=='GET') {
      requireThat(['POST','PUT','DELETE','PATCH'].includes(method),'Method not allowed.',405);
      requireThat(c.request.headers.get('origin')===c.origin,'Invalid request origin.',403);
      requireThat(limitMember(s.user.id),'Too many changes. Wait a minute and try again.',429);
      if(method!=='DELETE' || c.request.body) data=await readBody(c.request);
    }
    if(pathname.startsWith('/api/tools/')) {
      requireThat(/^\/api\/tools\/(assistant|insights|billing|automations|notifications|export|admin|overview|fx|company)(\/|$)/.test(pathname) && !pathname.includes('%'),'Unknown tool.',404);
      if(c.get('ios')==='1' && (pathname==='/api/tools/billing' || pathname.startsWith('/api/tools/billing/'))) {
        requireThat(pathname==='/api/tools/billing' && method==='GET','Purchases are unavailable in the iOS companion.',403);
        const response=await toolRequest(c.env,s.token,'/billing','GET');
        if(!response.ok)return response;
        const data=await response.json();
        return Response.json({...data,mode:'companion',plans:[data.plan],offers:[],has_customer:false});
      }
      return toolRequest(c.env,s.token,pathname.slice('/api/tools'.length)+c.url.search,method,data);
    }
    if(pathname==='/api/finance/report' && method==='GET') {
      const plan=await db('/rest/v1/tool_subscriptions?select=plan&user_id=eq.'+s.user.id);
      requireThat(['premium','pro','company'].includes(plan[0]?.plan),'Select Premium, Pro or Company in Billing to create reports.',403);
      const month=c.url.searchParams.get('month');
      requireThat(/^\d{4}-(0[1-9]|1[0-2])$/.test(month),'Select a valid report month.');
      const row=await profile(c,s);
      const tables=Object.fromEntries(await Promise.all(['income_sources','transactions','budgets','savings_goals'].map(async t=>[t,await memberRows(db,t,s.user.id)])));
      return Response.json(monthlyReport(month,row.currency||'USD',tables));
    }
    if(pathname==='/api/finance/state' && method==='GET') {
      const [row,tables]=await Promise.all([profile(c,s),financeState(db,s.user.id)]);
      return Response.json({user:{email:s.user.email},profile:present(row,s.user),is_admin:s.user.app_metadata?.role==='admin',tables});
    }
    if(pathname==='/api/finance/approval' && method==='POST') {
      requireThat(typeof data.id==='string' && /^[a-f0-9-]{36}$/i.test(data.id) && ['approve','dismiss','undo'].includes(data.decision),'Choose a valid decision.');
      const result=await db('/rest/v1/rpc/decide_savings_proposal',{method:'POST',data:{proposal_id:data.id,decision:data.decision}});
      return Response.json({status:result});
    }
    if(pathname==='/api/finance/records' && method==='POST') {
      return Response.json(await changeRecord(db,s.user.id,data,requireThat));
    }
    throw new Problem(404,'Financial endpoint unavailable.');
  }
  if (method==='GET') {
    if (pathname==='/api/config') {
      let ready=configured(c), available={google:false,apple:false};
      if (ready) {
        try {available=await providers(c);} catch {ready=false;}
      }
      const development = c.env.NODE_ENV === 'development';
      const settings = {configured:ready, development, providers:available};
      const loopback = ['localhost','127.0.0.1','[::1]'];
      if (development && loopback.includes(c.url.hostname) && c.env.MAILPIT_URL) {
        const inbox = URL.parse(c.env.MAILPIT_URL);
        if (inbox && ['http:','https:'].includes(inbox.protocol) && loopback.includes(inbox.hostname)) {
          settings.localInbox = inbox.origin;
        }
      }
      return Response.json(settings);
    }
    if (pathname==='/api/confirm') return confirmationPage(c);
    if (pathname==='/api/callback') return oauthCallback(c);
    if (pathname==='/api/me' || pathname==='/api/export') {
      const s=await session(c), row=await profile(c,s);
      const identities=s.user.identities || [];
      if (pathname==='/api/export') {
        const account = {
          id:s.user.id,
          email:s.user.email,
          created_at:s.user.created_at,
          email_confirmed_at:s.user.email_confirmed_at,
          last_sign_in_at:s.user.last_sign_in_at,
          user_metadata:s.user.user_metadata,
          providers:identities.map(i=>({provider:i.provider,email:i.identity_data?.email,created_at:i.created_at}))
        };
        const personal={exported_at:new Date().toISOString(),account,profile:row};
        if(c.env.FOLIO_SERVICE_URL) {
          const db=(path)=>upstream(c,path,{token:s.token});
          personal.finance=Object.fromEntries(await Promise.all([...memberTables,'audit_logs'].map(async t=>[t,await memberRows(db,t,s.user.id)])));
          const tools=await toolRequest(c.env,s.token,'/export','GET');
          requireThat(tools.ok,'Export temporarily unavailable. Please retry.',503);
          personal.tools=await tools.json();
        }
        return Response.json(personal,{
          headers:{'Content-Disposition':'attachment; filename="plonora-personal-data.json"'}
        });
      }
      return Response.json({user:{email:s.user.email,providers:identities.map(i=>i.provider)},profile:present(row,s.user)});
    }
    throw new Problem(404,'Page not found.');
  }
  requireThat(method==='POST','Method not allowed.',405);
  requireThat(c.request.headers.get('origin')===c.origin,'Invalid request origin.',403);
  const d=await readBody(c.request);
  if (pathname==='/api/confirm') return confirmEmail(c,d);
  if (pathname==='/api/register' || pathname==='/api/social-register') return startRegistration(c,d,pathname.endsWith('social-register'));
  if (pathname==='/api/login') {
    const email=validateEmail(d.email);
    requireThat(typeof d.password==='string' && d.password.length>0 && d.password.length<=1024,'Enter your password.');
    let result;
    try {result=await upstream(c,'/auth/v1/token?grant_type=password',{method:'POST',data:{email,password:d.password}});}
    catch(e) {if ([400,401,403,422].includes(e.status)) throw new Problem(401,'Check your email address and password, and confirm your email before signing in.'); throw e;}
    const s={token:result.access_token,user:await upstream(c,'/auth/v1/user',{token:result.access_token})};
    const row=await profile(c,s);
    clearSession(c);
    saveSession(c,result,d.remember===true);
    return ok({next:destination(c,row)});
  }
  if (pathname==='/api/forgot' || pathname==='/api/resend') {
    const email=validateEmail(d.email);
    const recover=pathname.endsWith('forgot');
    await sendEmail(c,'/auth/v1/'+(recover?'recover':'resend'),recover?{email}:{email,type:'signup'});
    return ok({message:'If the address is eligible, an email will arrive shortly.'});
  }
  if (pathname==='/api/oauth') return ok({url:await startOAuth(c,d.provider,{persist:d.remember===true})});
  if (pathname==='/api/reset') {
    const newPassword=password(d), token=c.get('recovery');
    requireThat(token,'Your recovery link has expired. Request a new link.',401);
    await upstream(c,'/auth/v1/user',{method:'PUT',token,data:{password:newPassword}});
    clearSession(c);
    // Updating the password invalidates other sessions. Discard the recovery-only session as well.
    try {await upstream(c,'/auth/v1/logout?scope=global',{method:'POST',token});}
    catch {return ok({next:'/login',message:'Your password has been updated. Session revocation could not be confirmed.'});}
    return ok({next:'/login',message:'Your password has been updated.'});
  }
  if (pathname==='/api/logout') {
    try {
      const s=await session(c);
      await upstream(c,'/auth/v1/logout?scope='+(d.all===true?'global':'local'),{method:'POST',token:s.token});
    } catch(e) {
      if (e.status!==401) throw e;
    }
    clearSession(c);
    return ok({next:'/login'});
  }
  const s=await session(c);
  if (pathname==='/api/link') return ok({url:await startOAuth(c,d.provider,{s,persist:c.get('remember')==='1'})});
  if (pathname==='/api/profile') {
    const changes={first_name:name(d.first_name),last_name:name(d.last_name),...region(d)};
    const [row]=await upstream(c,profilePath(s),{method:'PATCH',token:s.token,data:changes,prefer:'return=representation'});
    requireThat(row,'Profile unavailable.',503);
    return ok({profile:present(row)});
  }
  if (pathname==='/api/onboarding') return onboarding(c,s,d);
  if (pathname==='/api/email') {
    await upstream(c,'/auth/v1/user',{method:'PUT',token:s.token,data:{email:validateEmail(d.email)}});
    return ok({message:'Check both email inboxes to confirm the change.'});
  }
  if (pathname==='/api/password') {
    const newPassword=password(d);
    requireThat(typeof d.current_password==='string' && d.current_password.length>0,'Enter your current password or use password recovery.');
    let proof;
    try {proof=await upstream(c,'/auth/v1/token?grant_type=password',{method:'POST',data:{email:s.user.email,password:d.current_password}});}
    catch(e){if ([400,401,403,422].includes(e.status)) throw new Problem(400,'Check your current password or use password recovery.'); throw e;}
    requireThat(proof.user?.id===s.user.id,'Account verification failed.',403);
    // Supabase retains the updating session after a password change and can revoke all the others.
    try {await upstream(c,'/auth/v1/user',{method:'PUT',token:proof.access_token,data:{password:newPassword,current_password:d.current_password}});}
    catch(e) {
      await upstream(c,'/auth/v1/logout?scope=local',{method:'POST',token:proof.access_token}).catch(()=>{});
      throw e;
    }
    saveSession(c,proof,c.get('remember')==='1');
    return ok({message:'Your password has been updated.'});
  }
  if (pathname==='/api/delete') {
    requireThat(d.confirmation==='DELETE','Type DELETE to confirm account deletion.');
    if(c.env.FOLIO_SERVICE_URL) {
      const billing=await toolRequest(c.env,s.token,'/internal/close-billing','POST',{});
      requireThat(billing.ok,'Account deletion is temporarily unavailable. Please retry.',503);
    }
    await upstream(c,'/auth/v1/admin/users/'+encodeURIComponent(s.user.id),{
      method:'DELETE',admin:true,data:{should_soft_delete:false}
    });
    clearSession(c);
    return ok({next:'/login',message:'Your account has been deleted.'});
  }
  throw new Problem(404,'Page not found.');
}
function failure(e) {
  return Response.json({error:e instanceof Problem?e.message:'Unable to complete this request.'},{status:e instanceof Problem?e.status:500});
}
export async function api(request,env) {
  const c=context(request,env);
  try {return c.finish(await routes(c));}
  catch(e) {return c.finish(failure(e));}
}
export async function guardPage(request,env,render) {
  const c=context(request,env);
  const path=c.url.pathname.replace(/\/+$/,'');
  if(path==='/pricing' && c.get('ios')==='1')return c.finish(redirect('/tools/billing'));
  if (!protectedRoutes.has(path) && !/^\/(tools|modules)(\/|$)/.test(path)) return render();
  try {
    if (path==='/reset-password' || path==='/reset') {
      const token=c.get('recovery');
      if (!token) return c.finish(redirect('/forgot-password?error=expired'));
      try {await upstream(c,'/auth/v1/user',{token});}
      catch(e) {if ([401,403].includes(e.status)) return c.finish(redirect('/forgot-password?error=expired')); throw e;}
    } else {
      const s=await session(c);
      if(c.get('ios')==='1' && mobilePages[Number(c.get('mobile_page'))]===path && path!=='/dashboard')c.clear('mobile_page');
      if (path==='/tools/admin' && s.user.app_metadata?.role !== 'admin') return c.finish(new Response('Administrator access required.',{status:403}));
      if (path==='/dashboard' && !(await profile(c,s)).onboarding_completed) return c.finish(redirect('/onboarding'));
    }
    return c.finish(await render());
  } catch(e) {
    if (e.status===401) return c.finish(redirect('/login'));
    return c.finish(failure(e));
  }
}
