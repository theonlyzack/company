// Real Supabase and Mailpit. Test data is created and removed only on loopback.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const {APP_ORIGIN:origin,MAILPIT_URL:mailbox,SUPABASE_URL:supabase,SUPABASE_SECRET_KEY:admin}=process.env;
for(const u of [origin,mailbox,supabase]) assert(['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname));
const email='plonora-registration-'+randomUUID()+'@example.test';
const password='Registration!'+randomUUID();
const form={email,password,confirm_password:password,first_name:'Mobile',last_name:'Registration',country:'MA',currency:'MAD',terms:true,privacy:true};
const post=(route,body)=>fetch(origin+'/api/mobile/registration/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const options=await (await fetch(origin+'/api/mobile/registration/options')).json();
assert(options.enabled && options.countries.includes('MA') && options.currencies.includes('MAD'));
form.policy=options.policy;
let userID;
async function mail(exclude){
  for(let retry=0;retry<50;retry++){
    const list=await (await fetch(mailbox+'/api/v1/search?query='+encodeURIComponent('to:'+email))).json();
    for(const {ID} of list.messages??[]){
      if(ID===exclude)continue;
      const item=await (await fetch(mailbox+'/api/v1/message/'+encodeURIComponent(ID))).json();
      if(!item.To.some(p=>p.Address===email))continue;
      assert.match(item.HTML,/Plonora/);
      assert.match(item.HTML,/api\/confirm\?type=signup/);
      const code=item.HTML.match(/<strong>([0-9]{6,10})<\/strong>/)?.[1];
      assert(code,'Local email template must include the verification code.');
      return {ID,code};
    }
    await wait(250);
  }
  throw Error('No verification email arrived in the test inbox.');
}
const hdr={apikey:admin,Authorization:'Bearer '+admin};
try{
  for(const consent of ['terms','privacy'])assert.equal((await post('register',{...form,[consent]:false})).status,400);
  assert.equal((await post('register',{...form,policy:'expired'})).status,409);
  assert.equal((await post('register',{...form,password:'short',confirm_password:'short'})).status,400);
  assert.equal((await post('register',form)).status,200);
  const first=await mail();
  await wait(1300);
  assert.equal((await post('resend',{email})).status,200);
  const second=await mail(first.ID);
  const confirm=await post('verify',{email,code:second.code});
  assert.equal(confirm.status,200);
  assert.deepEqual(await confirm.json(),{ok:true,confirmed:true});
  assert.equal(confirm.headers.has('set-cookie'),false);
  assert.equal((await post('verify',{email,code:second.code})).status,401);
  const auth=await fetch(supabase+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:process.env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password})});
  assert.equal(auth.status,200);
  const {user,access_token}=await auth.json();userID=user.id;
  const rows=await (await fetch(supabase+'/rest/v1/profiles?select=first_name,last_name,country,currency,terms_version,privacy_version&id=eq.'+userID,{headers:{apikey:process.env.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+access_token}})).json();
  assert.deepEqual(rows,[{first_name:'Mobile',last_name:'Registration',country:'MA',currency:'MAD',terms_version:form.policy,privacy_version:form.policy}]);
  await wait(1300);
  assert.equal((await post('register',form)).status,200);
  console.log('Passed real registration, both required consents, password validation, delivered and resent codes, confirmation, single use, existing-account privacy and saved web profile.');
} finally {
  if(!userID){
    for(let page=1;page<=20;page++){
      const result=await (await fetch(supabase+'/auth/v1/admin/users?page='+page+'&per_page=100',{headers:hdr})).json();
      const found=result.users?.find(u=>u.email===email);
      if(found){userID=found.id;break;}
      if(!result.users || result.users.length<100)break;
    }
  }
  if(userID)assert.ok((await fetch(supabase+'/auth/v1/admin/users/'+userID,{method:'DELETE',headers:hdr})).ok);
}
