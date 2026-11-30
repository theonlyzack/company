// Exercise an already-running local Folio, Supabase and Mailpit installation.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {checkWorkspace} from './workspace-live.mjs';
import {browser} from './client.mjs';

const origin=process.env.APP_ORIGIN || 'http://localhost:3000';
const mailbox=process.env.MAILPIT_URL || 'http://127.0.0.1:54324';
for(const endpoint of [origin,mailbox]) {
  if(!['localhost','127.0.0.1','[::1]'].includes(new URL(endpoint).hostname)) throw Error('Use loopback services for disposable integration accounts.');
}
const email='folio-'+randomUUID()+'@example.test';
const initial='Start!'+randomUUID(), replacement='Reset!'+randomUUID();
const reg={email,password:initial,confirm_password:initial,first_name:'Ari',last_name:'Test',country:'MA',currency:'MAD',terms:true,privacy:true};
const visit=browser(req=>fetch(req),origin);
const post=(action,body)=>visit('/api/'+action,body);
const data=async response=>{
  const payload=await response.json();
  assert.ok(response.ok,'HTTP '+response.status+' '+(payload.error||''));
  return payload;
};
async function redeem(type,recipient=email) {
  for(let i=0;i<60;i++) {
    const list=await (await fetch(mailbox+'/api/v1/search?query='+encodeURIComponent('to:'+recipient))).json();
    for(const {ID} of list.messages||[]) {
      const mail=await (await fetch(mailbox+'/api/v1/message/'+encodeURIComponent(ID))).json();
      if (!mail.To?.some(person => person.Address.toLowerCase() === recipient.toLowerCase())) continue;
      const hrefs=[...(mail.HTML||'').matchAll(/href=["']([^"']+)/gi)].map(m=>m[1].replaceAll('&amp;','&'));
      const link=hrefs.map(h=>new URL(h,origin)).find(u=>u.pathname==='/api/confirm' && u.searchParams.get('type')===type);
      if(!link) continue;
      assert.equal(link.origin,origin);
      const preview=await visit(link.pathname+link.search);
      assert.equal(preview.status,200);
      return visit('/api/confirm',Object.fromEntries(link.searchParams),true);
    }
    await delay(500);
  }
  throw Error('No '+type+' message arrived in local Mailpit.');
}
assert.equal((await visit('/dashboard')).headers.get('Location'),'/login');
assert.equal((await post('register',{...reg,terms:false})).status,400);
await data(await post('register',reg));
assert.equal((await post('login',{email,password:initial})).status,401);
assert.equal((await redeem('signup')).headers.get('Location'),'/verified');
await data(await post('logout',{}));
assert.equal((await post('login',{email,password:'incorrect'})).status,401);
assert.equal((await data(await post('login',{email,password:initial,remember:true}))).next,'/onboarding');
const fields=[reg,reg,{skip:true},{income:5600},{goals:['Travel']},{expenses:1250},{skip:true}];
for(const [i,d] of fields.entries()) await data(await post('onboarding',{step:i+1,...d}));
assert.equal((await visit('/dashboard')).status,200);
assert.equal((await data(await visit('/api/me'))).profile.income,5600);
assert.equal((await data(await visit('/api/export'))).profile.monthly_expenses,1250);
if(process.env.FOLIO_SERVICE_URL) await checkWorkspace(visit);
await data(await post('logout',{all:true}));
await data(await post('forgot',{email}));
assert.equal((await redeem('recovery')).headers.get('Location'),'/reset-password');
assert.equal((await visit('/reset-password')).status,200);
await data(await post('reset',{password:replacement,confirm_password:replacement}));
assert.equal((await post('login',{email,password:initial})).status,401);
assert.equal((await data(await post('login',{email,password:replacement}))).next,'/dashboard');
assert.equal((await data(await visit('/api/me'))).profile.income,5600);
const changed='Changed!'+randomUUID();
await data(await post('password',{current_password:replacement,password:changed,confirm_password:changed}));
assert.equal((await data(await visit('/api/me'))).user.email,email);
const updatedEmail='updated-'+email;
await data(await post('email',{email:updatedEmail}));
const oldInbox=await redeem('email_change',email);
assert.match(oldInbox.headers.get('Location'),/^\/verified/);
const newInbox=await redeem('email_change',updatedEmail);
assert.match(newInbox.headers.get('Location'),/^\/verified/);
await data(await post('logout',{}));
assert.equal((await data(await post('login',{email:updatedEmail,password:changed}))).next,'/dashboard');
await data(await post('delete',{confirmation:'DELETE'}));
assert.equal((await post('login',{email:updatedEmail,password:changed})).status,401);
assert.equal((await visit('/api/me')).status,401);
console.log('Local stack passed: consent, registration, delivered verification and reset emails, login errors, onboarding, protected dashboard, repeat login, export, global logout, recovery, password change, secure email change and deletion.');
