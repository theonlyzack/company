import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../scripts/app.mjs';
import {browser} from './client.mjs';

const origin='https://folio.test';
const env={APP_ORIGIN:origin,SUPABASE_URL:'https://project.test',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',SUPABASE_SECRET_KEY:'sb_secret_test',NODE_ENV:'development'};
const call=(req,config=env)=>handle(req,config,()=>new Response('Folio web app'));
const json=(body,status=200)=>Response.json(body,{status});
const credentials={email:'finley@example.test',password:'ThisPassword1234',confirm_password:'ThisPassword1234',first_name:'Finley',last_name:'Gray',country:'MA',currency:'MAD',terms:true,privacy:true};
const hash='email_token_hash_for_contract_tests';

// Simulates the documented Auth and PostgREST HTTP boundaries. No external credentials used.
function project() {
  const user={id:'user-1',email:credentials.email,identities:[{provider:'email'}]};
  const session={user,access_token:'session-access',refresh_token:'session-refresh',expires_in:3600};
  const row={id:user.id,onboarding_step:1,onboarding_completed:false,first_name:'Finley',last_name:'Gray',country:'MA',currency:'MAD'};
  const state={registered:false,confirmed:false,deleted:false,password:null,requests:[],challenge:null};
  const fetch=async (url,options)=>{
    const {pathname,searchParams}=new URL(url);
    const data=options.body?JSON.parse(options.body):{};
    state.requests.push({pathname,method:options.method,search:searchParams.toString(),data});
    assert.ok(options.headers.apikey);
    if (pathname==='/auth/v1/settings') return json({external:{google:true,apple:true},mailer_autoconfirm:false});
    if (pathname==='/auth/v1/signup' || pathname==='/auth/v1/otp') {
      assert.equal(data.data.terms_accepted,true);
      assert.equal(data.data.privacy_accepted,true);
      state.registered=true;
      state.password=data.password;
      return json({});
    }
    if (pathname==='/auth/v1/verify') {
      if (!state.registered || data.token_hash!==hash) return json({error_code:'otp_expired'},403);
      state.confirmed=true;
      return json(session);
    }
    if (pathname==='/auth/v1/token') {
      if (searchParams.get('grant_type')==='pkce') {
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.code_verifier));
        assert.equal(Buffer.from(digest).toString('base64url'),state.challenge);
        return json(session);
      }
      if (data.email!==user.email || !state.confirmed || state.deleted || data.password!==state.password) return json({error_code:'invalid_credentials'},400);
      return json(session);
    }
    if (pathname==='/auth/v1/recover' || pathname==='/auth/v1/resend') return json({});
    if (pathname.startsWith('/auth/v1/admin/users/')) {
      assert.equal(options.headers.apikey,env.SUPABASE_SECRET_KEY);
      assert.equal(pathname,'/auth/v1/admin/users/user-1');
      state.deleted=true;
      return json({});
    }
    assert.equal(options.headers.Authorization,'Bearer '+session.access_token);
    if (pathname==='/auth/v1/user/identities/authorize') {
      state.challenge=searchParams.get('code_challenge');
      return json({url:'https://appleid.apple.com/auth/authorize?state=test'});
    }
    if (pathname==='/auth/v1/user') {
      if (data.password) state.password=data.password;
      return json(user);
    }
    if (pathname==='/rest/v1/profiles') {
      assert.equal(searchParams.get('id'),'eq.'+user.id);
      if (options.method==='PATCH') Object.assign(row,data);
      return json([row]);
    }
    if (pathname==='/auth/v1/logout') return json({});
    throw Error('Unexpected Supabase endpoint '+pathname);
  };
  return {fetch,state,row};
}

test('Public configuration, missing credentials, server route protection and cross-origin rejection',async()=>{
  const local=req=>call(req,{NODE_ENV:'development',APP_ORIGIN:origin});
  const visit=browser(local,origin);
  assert.deepEqual(await (await visit('/api/config')).json(),{configured:false,development:true,providers:{google:false,apple:false}});
  assert.equal((await visit('/dashboard')).headers.get('location'),'/login');
  assert.equal((await visit('/settings')).headers.get('location'),'/login');
  assert.equal((await visit('/api/export')).status,401);
  assert.equal((await visit('/api/delete',{confirmation:'DELETE'})).status,401);
  const rejected=await local(new Request(origin+'/api/login',{method:'POST',headers:{origin:'https://elsewhere.test'}}));
  assert.equal(rejected.status,403);
});

test('Email registration, confirmation, login, all onboarding steps, recovery, logout and deletion',async t=>{
  const {fetch,state,row}=project();
  t.mock.method(globalThis,'fetch',fetch);
  const visit=browser(call,origin);
  const request=(action,d)=>visit('/api/'+action,d);
  for (const change of [{terms:false},{privacy:false},{password:'weak'},{email:'invalid'},{confirm_password:'different'}]) {
    assert.equal((await request('register',{...credentials,...change})).status,400);
  }
  assert.equal(state.registered,false);
  assert.equal((await request('register',credentials)).status,200);
  assert.equal((await request('login',credentials)).status,401);
  assert.equal((await request('resend',{email:credentials.email})).status,200);
  assert.equal((await visit('/api/confirm?type=signup&token_hash='+hash)).status,200);
  assert.equal(state.confirmed,false);
  const confirm=(type,token_hash=hash)=>visit('/api/confirm',{type,token_hash},true);
  assert.match((await confirm('signup',hash+'expired')).headers.get('location'),/expired/);
  assert.equal((await confirm('signup')).headers.get('location'),'/verified');
  assert.equal((await request('logout',{})).status,200);
  assert.equal((await request('login',{...credentials,password:'incorrect'})).status,401);
  const login=await request('login',{...credentials,remember:true});
  assert.equal((await login.json()).next,'/onboarding');
  assert.ok(login.headers.getSetCookie().some(c=>c.includes('session-refresh') && c.includes('HttpOnly') && c.includes('Secure') && c.includes('Max-Age=')));
  assert.equal((await visit('/dashboard')).headers.get('location'),'/onboarding');
  const step=d=>request('onboarding',d);
  assert.equal((await step({step:2,skip:true})).status,400);
  assert.equal((await step({step:7,skip:true})).status,409);
  for (const [i,fields] of [credentials,credentials,{skip:true},{income:4300},{goals:['Travel']},{expenses:'1200.50'},{skip:true}].entries()) {
    assert.equal((await step({step:i+1,...fields})).status,200);
  }
  assert.equal((await visit('/dashboard')).status,200);
  assert.equal(row.monthly_income,4300);
  const exp=await visit('/api/export');
  assert.match(exp.headers.get('Content-Disposition'),/attachment/);
  assert.equal((await exp.json()).profile.monthly_expenses,1200.5);
  assert.equal((await request('logout',{all:true})).status,200);
  assert.ok(state.requests.some(r=>r.pathname==='/auth/v1/logout' && r.search==='scope=global'));
  assert.equal((await visit('/dashboard')).headers.get('location'),'/login');
  assert.equal((await request('forgot',{email:credentials.email})).status,200);
  assert.equal((await confirm('recovery')).headers.get('location'),'/reset-password');
  const newPassword={password:'Different-password99',confirm_password:'Different-password99'};
  assert.equal((await request('reset',newPassword)).status,200);
  assert.equal((await request('login',credentials)).status,401);
  assert.equal((await (await request('login',{email:credentials.email,...newPassword})).json()).next,'/dashboard');
  assert.equal(row.monthly_income,4300);
  assert.equal((await request('delete',{confirmation:'no'})).status,400);
  assert.equal((await request('delete',{confirmation:'DELETE',user_id:'another-user'})).status,200);
  assert.equal(state.deleted,true);
  assert.equal((await visit('/api/me')).status,401);
});

for(const provider of ['google','apple']) test(provider+' sign-in uses PKCE, rejects absent flow and preserves financial data',async t=>{
  const {fetch,state,row}=project();
  t.mock.method(globalThis,'fetch',fetch);
  const visit=browser(call,origin);
  row.monthly_income=12000;
  row.onboarding_completed=true;
  assert.match((await visit('/api/callback?code=unsolicited')).headers.get('location'),/error=oauth/);
  const start=async()=>new URL((await (await visit('/api/oauth',{provider})).json()).url);
  const first=await start();
  assert.equal(first.searchParams.get('redirect_to'),origin+'/api/callback');
  assert.equal(first.searchParams.get('provider'),provider);
  assert.equal(first.searchParams.get('code_challenge_method'),'s256');
  assert.match((await visit('/api/callback?error=access_denied')).headers.get('location'),/error=oauth/);
  state.challenge=(await start()).searchParams.get('code_challenge');
  assert.equal((await visit('/api/callback?code=test-code')).headers.get('location'),'/dashboard');
  assert.equal((await (await visit('/api/me')).json()).profile.income,12000);
  assert.ok(state.requests.every(r=>r.method!=='PATCH'));
});

test('First-time social signup verifies consent and the mailbox before Apple linking',async t=>{
  const {fetch,state}=project();
  t.mock.method(globalThis,'fetch',fetch);
  const visit=browser(call,origin);
  const d={email:credentials.email,provider:'apple',terms:true,privacy:true};
  assert.equal((await visit('/api/social-register',{...d,terms:false})).status,400);
  assert.equal((await visit('/api/social-register',d)).status,200);
  assert.ok(!state.challenge);
  const verified=await visit('/api/confirm',{type:'signup',token_hash:hash},true);
  assert.equal(new URL(verified.headers.get('location')).hostname,'appleid.apple.com');
  assert.equal((await visit('/api/callback?code=test-code')).headers.get('location'),'/onboarding');
});

test('Profile edits and sensitive account actions derive the user from the session',async t=>{
  const {fetch,row,state}=project();
  state.confirmed=true;
  state.password=credentials.password;
  t.mock.method(globalThis,'fetch',fetch);
  const visit=browser(call,origin);
  const login=await visit('/api/login',credentials);
  const refresh=login.headers.getSetCookie().find(c=>c.includes('session-refresh'));
  assert.ok(refresh && !refresh.includes('Max-Age='));
  const edit=await visit('/api/profile',{...credentials,first_name:'Robin',user_id:'other',income:99999});
  assert.equal(edit.status,200);
  assert.equal(row.first_name,'Robin');
  assert.equal(row.monthly_income,undefined);
  assert.equal((await visit('/api/email',{email:'new@example.test',user_id:'other'})).status,200);
  const change={password:'Better-password-239',confirm_password:'Better-password-239',current_password:'wrong'};
  assert.equal((await visit('/api/password',change)).status,400);
  assert.equal((await visit('/api/password',{...change,current_password:credentials.password})).status,200);
  assert.equal(state.password,change.password);
});

test('Unconfigured providers and expired recovery sessions stay unavailable',async t=>{
  t.mock.method(globalThis,'fetch',async()=>json({external:{google:false,apple:false},mailer_autoconfirm:false}));
  const visit=browser(call,origin);
  const config=await (await visit('/api/config')).json();
  assert.deepEqual(config.providers,{apple:false,google:false});
  assert.equal((await visit('/api/oauth',{provider:'google'})).status,503);
  assert.equal((await visit('/api/social-register',{...credentials,provider:'apple'})).status,503);
  assert.equal((await visit('/api/reset',credentials)).status,401);
  assert.match((await visit('/reset-password')).headers.get('location'),/expired/);
});

test('An authenticated link rejects a callback session for a different user',async t=>{
  const base=project();
  base.state.confirmed=true;
  base.state.password=credentials.password;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(new URL(url).searchParams.get('grant_type')==='pkce') return json({access_token:'different-access',refresh_token:'different-refresh'});
    if(opts.headers.Authorization==='Bearer different-access') return json({id:'different-id',email:'else@example.test'});
    return base.fetch(url,opts);
  });
  const visit=browser(call,origin);
  await visit('/api/login',credentials);
  assert.equal((await visit('/api/link',{provider:'apple'})).status,200);
  const cb=await visit('/api/callback?code=other-code');
  assert.match(cb.headers.get('location'),/error=/);
  assert.ok(cb.headers.getSetCookie().every(c=>!c.includes('different-access')));
  assert.equal((await (await visit('/api/me')).json()).user.email,credentials.email);
});
