import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {nativeAuthentication} from '../server/mobile-auth.mjs';

test('native credentials require an enrolled second factor and validated assurance', async()=>{
  const env={FOLIO_NATIVE_AUTH_KEY:randomBytes(32).toString('base64url')};
  let enrolled=true, assurance='aal2', subject='member', revoked=false;
  const identity={id:'member',email_confirmed_at:'2026-01-01'};
  const session=()=>({access_token:'test.'+Buffer.from(JSON.stringify({sub:subject,aal:assurance,session_id:'s1',
    exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.upstream',refresh_token:'upstream-rotating-secret'});
  async function provider(path,options) {
    if(path==='/auth/v1/user')return {...identity,factors:enrolled?[{id:'factor',factor_type:'totp',status:'verified'}]:[]};
    if(path.includes('grant_type='))return session();
    if(path.endsWith('/challenge'))return {id:'single-use'};
    if(path.endsWith('/verify')){assert.equal(options.data.code,'123456');return session();}
    if(path.includes('/logout')){revoked=true;return {};}
    throw Error('Unexpected provider route');
  }
  const call=(action,body,config=env)=>nativeAuthentication(action,body,config,provider);
  const credentials={email:'native@example.test',password:'example'};
  assert.equal((await call('login',credentials,{})).status,503);
  enrolled=false;
  assert.equal((await call('login',credentials)).status,401);
  assert.equal(revoked,true);
  enrolled=true;
  const first=await (await call('login',credentials)).json();
  assert.deepEqual(Object.keys(first),['ticket']);
  assert.equal((await call('verify',{ticket:first.ticket+'x',code:'123456'})).status,401);
  assert.equal((await call('refresh',{refreshToken:first.ticket})).status,401);
  assurance='aal1';
  assert.equal((await call('verify',{ticket:first.ticket,code:'123456'})).status,401);
  assurance='aal2';
  const second=await (await call('verify',{ticket:first.ticket,code:'123456'})).json();
  assert.ok(second.accessToken && second.refreshToken && second.expiresIn<=300);
  assert.ok(!JSON.stringify(second).includes('upstream-rotating-secret'));
  assert.equal((await call('refresh',{refreshToken:second.accessToken})).status,401);
  const rotated=await (await call('refresh',{refreshToken:second.refreshToken})).json();
  assert.notEqual(rotated.accessToken,second.accessToken);
  subject='someone-else';
  assert.equal((await call('refresh',{refreshToken:rotated.refreshToken})).status,401);
  subject='member';revoked=false;
  assert.equal((await call('logout',{refreshToken:rotated.refreshToken})).status,200);assert.ok(revoked);
});
