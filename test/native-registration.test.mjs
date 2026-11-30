import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {api} from '../server/api.mjs';

test('native registration presents the current web legal text',()=>{
  const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  const native=JSON.parse(readFileSync(new URL('../../ios-app/Folio/Assets.xcassets/RegistrationPolicy.dataset/policy.json',import.meta.url)));
  const web=JSON.parse(vm.runInNewContext(js.slice(js.indexOf('const termsCopy ='),js.indexOf('function legalPage('))+';JSON.stringify({terms:termsCopy,privacy:privacyCopy})'));
  assert.deepEqual(native.terms,web.terms);assert.deepEqual(native.privacy,web.privacy);
});

for(const provider of ['google','apple'])test('native '+provider+' registration binds email, PKCE and identity',async t=>{
  const origin='https://plonora.test', email=provider+'@example.test';
  const env={APP_ORIGIN:origin,SUPABASE_URL:'https://project.test',SUPABASE_PUBLISHABLE_KEY:'public',FOLIO_NATIVE_AUTH_KEY:randomBytes(32).toString('base64url')};
  const user={id:'account-A',email,email_confirmed_at:'now',identities:[],factors:[]};
  const payload={email,provider,code:'12345678',terms:true,privacy:true,policy:'2026-11-27'};
  const verifier=randomBytes(32).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  let writes=0,exchanges=0;
  const url=(provider==='apple'?'https://appleid.apple.com':'https://accounts.google.com')+'/authorize';
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    const u=new URL(input), data=init.body && JSON.parse(init.body);
    if(u.pathname.endsWith('/settings'))return Response.json({external:{[provider]:true},mailer_autoconfirm:false});
    if(u.pathname.endsWith('/verify'))return Response.json({access_token:'email-proof'});
    if(u.pathname.endsWith('/user'))return Response.json(user);
    if(u.pathname.endsWith('/authorize')){
      assert.equal(init.headers.Authorization,'Bearer email-proof');
      assert.equal(u.searchParams.get('redirect_to'),'plonora-auth://registration/complete');
      assert.equal(u.searchParams.get('code_challenge'),challenge);
      assert.equal(u.searchParams.get('provider'),provider);
      return Response.json({url});
    }
    if(u.pathname.endsWith('/token')){exchanges++;assert.equal(data.code_verifier,verifier);return Response.json({access_token:'new-proof'});}
    if(u.pathname.endsWith('/profiles')){if(init.method==='PATCH')writes++;return Response.json([{onboarding_completed:true,first_name:'Saved'}]);}
    if(u.pathname.endsWith('/logout'))return Response.json({});
    throw Error('Unexpected upstream request.');
  });
  function req(path,body){return api(new Request(origin+'/api/mobile/registration/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),env);}
  assert.deepEqual((await (await req('options')).json()).providers,[provider]);
  assert.equal((await req('verify',{...payload,challenge,terms:false})).status,400);
  user.factors=[{status:'verified'}];assert.equal((await req('verify',{...payload,challenge})).status,403);user.factors=[];
  const pending=await (await req('verify',{...payload,challenge})).json();
  assert.equal(pending.url,url);assert.ok(pending.ticket);assert.equal(pending.access_token,undefined);
  assert.equal((await req('complete-link',{ticket:pending.ticket,verifier:'wrong',code:'authorization'})).status,401);assert.equal(exchanges,0);
  user.id='account-B';user.identities=[{provider}];
  assert.equal((await req('complete-link',{ticket:pending.ticket,verifier,code:'authorization'})).status,403);
  user.id='account-A';user.identities=[];
  assert.equal((await req('complete-link',{ticket:pending.ticket,verifier,code:'authorization'})).status,403);
  user.identities=[{provider}];
  assert.deepEqual(await (await req('complete-link',{ticket:pending.ticket,verifier,code:'authorization'})).json(),{ok:true,confirmed:true});
  assert.equal(writes,0);
  assert.equal((await req('cancel-link',{ticket:pending.ticket,verifier})).status,200);
});
