// Run only against a disposable loopback Supabase deployment.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHmac} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {api} from '../server/api.mjs';

const env={...process.env,FOLIO_NATIVE_AUTH_KEY:randomBytes(32).toString('base64url')};
for(const value of [env.SUPABASE_URL,env.APP_ORIGIN]) assert(['localhost','127.0.0.1','[::1]'].includes(new URL(value).hostname));
const email='native-'+randomUUID()+'@example.test', password='Folio!'+randomUUID();
const admin=env.SUPABASE_SECRET_KEY;
async function upstream(path,body,token,method='POST',key=env.SUPABASE_PUBLISHABLE_KEY){
  const response=await fetch(env.SUPABASE_URL+'/auth/v1/'+path,{method,headers:{apikey:key,
    Authorization:'Bearer '+(token||key),'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  assert.ok(response.ok,path+' HTTP '+response.status);
  return response.status===204?{}:response.json();
}
async function mobile(action,body){
  const response=await api(new Request(env.APP_ORIGIN+'/api/mobile/auth/'+action,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
  assert.ok(response.ok,action+' HTTP '+response.status);
  return response.json();
}
function totp(secret){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits=Array.from(secret.replace(/=+$/,''),x=>alphabet.indexOf(x).toString(2).padStart(5,'0')).join('');
  const key=Buffer.from(bits.match(/.{8}/g).map(s=>parseInt(s,2)));
  const time=Buffer.alloc(8);time.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const mac=createHmac('sha1',key).update(time).digest(), offset=mac[19]&15;
  return String((mac.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
const account=await upstream('admin/users',{email,password,email_confirm:true,
  user_metadata:{terms_accepted:true,privacy_accepted:true,terms_version:'2026-11-27',privacy_version:'2026-11-27'}},admin,'POST',admin);
try {
  const first=await upstream('token?grant_type=password',{email,password});
  const factor=await upstream('factors',{factor_type:'totp',friendly_name:'Local integration test'},first.access_token);
  const c=await upstream('factors/'+factor.id+'/challenge',{},first.access_token);
  await upstream('factors/'+factor.id+'/verify',{challenge_id:c.id,code:totp(factor.totp.secret)},first.access_token);
  await delay(31000-Date.now()%30000);
  const challenge=await mobile('login',{email,password});
  const proof={ticket:challenge.ticket,code:totp(factor.totp.secret)};
  const session=await mobile('verify',proof);
  assert.equal(session.userID,account.id);assert.ok(session.expiresIn<=300);
  const replay=await api(new Request(env.APP_ORIGIN+'/api/mobile/auth/verify',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(proof)}),env);
  assert.equal(replay.status,401);
  const rotated=await mobile('refresh',{refreshToken:session.refreshToken});assert.equal(rotated.userID,account.id);
  await mobile('logout',{refreshToken:rotated.refreshToken});
  const revoked=await api(new Request(env.APP_ORIGIN+'/api/mobile/auth/refresh',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({refreshToken:rotated.refreshToken})}),env);
  assert.equal(revoked.status,401);
  console.log('Local Supabase passed TOTP sign-in, used-challenge rejection, session rotation and logout.');
} finally {
  const response=await fetch(env.SUPABASE_URL+'/auth/v1/admin/users/'+account.id,{method:'DELETE',headers:{apikey:admin,Authorization:'Bearer '+admin}});
  assert.ok(response.ok,'Test account cleanup failed.');
}
