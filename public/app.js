import { paintSculpture } from '/sculpture.js';
import { icon, brandMark, google, apple } from '/icons.js';
import { countries } from '/regions.js';

const root = document.getElementById('app');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const phase = window.location.pathname.replace(/\/+$/,'') || '/login';
const query = new URLSearchParams(window.location.search);
const login = '<span class="top-prefix">Have an account? </span><a href="/login">Sign in</a>';
const signup = '<span class="top-prefix">New to Plonora? </span><a href="/signup">Create an account</a>';
let config = {configured:false,development:false,providers:{}};
let account, disconnectArt, editStep;
const heading = (kicker,title,description) => `<div class="eyebrow">${esc(kicker)}</div><h1 id="heading">${esc(title)}</h1><p class="lede">${esc(description)}</p>`;
const brand = (mobile=false) => `<a class="brand ${mobile?'mobile-brand':''}" href="/" aria-label="Plonora home">${brandMark}Plonora</a>`;
function shell(content, nav='',wide=false){
  disconnectArt?.();
  root.innerHTML = `<div class="layout"><aside class="brand-panel" aria-label="Plonora personal finance"><div class="brandline">${brand()}<span class="edition">Personal finance</span></div><div class="brand-story"><h2>Your finances,<br><em>in focus.</em></h2><p>A personal workspace for your income, expenses, and financial goals.</p></div><div class="sculpture-wrap"><canvas aria-hidden="true"></canvas></div><div class="brand-foot"><span>© ${new Date().getFullYear()} Plonora</span><span class="monogram">${icon('shield')} Private workspace</span></div></aside><div class="workspace"><header class="page-top">${brand(true)}<nav class="top-nav" aria-label="Account navigation">${nav}</nav></header><main tabindex="-1" class="panel-body ${wide?'wide':''}" id="main">${content}</main><footer class="page-foot"><span class="mobile-copy">© ${new Date().getFullYear()} Plonora</span><a href="/privacy">Privacy policy</a><a href="/terms">Terms of use</a></footer></div></div>`;
  disconnectArt = paintSculpture(root.querySelector('canvas'));
  document.title = `Plonora · ${root.querySelector('h1')?.textContent || 'Personal finance'}`;
}
const message = '<div id="status" class="notice" role="status" aria-live="polite" tabindex="-1"></div>';
function status(text,error=false) {
  const el = document.getElementById('status');
  if (!el) return;
  el.classList.toggle('error',error);
  el.textContent=text;
  if(error && (phase==='/login' || phase==='/auth/error')){
    const link=document.createElement('a');
    link.href='/verify';link.textContent='Resend verification email';
    el.append(document.createElement('br'),link);
  }
  if(text) el.focus();
}
async function api(action,body){
  const opts = {credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}};
  if(body!==undefined){opts.method='POST';opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
  let response;
  try{response=await fetch(`/api/${action}`,opts);}catch{throw new Error('Could not reach Plonora. Check your internet connection and try again.');}
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(data.error || 'This request could not be completed. Please try again.');error.status=response.status;throw error;}
  return data;
}
function field(name,label,opts={}){
  const {type='text',value='',placeholder='',auto='off',required=true,symbol='',min,max,step,help='',maxLength}=opts;
  const toggle=type==='password';
  const toggleLabel=`Show ${label.toLowerCase()}`;
  return `<div class="field"><label for="${name}">${esc(label)}</label><div class="input-wrap ${symbol?'with-icon':''} ${toggle?'with-toggle':''}">${symbol?icon(symbol):''}<input id="${name}" name="${name}" type="${type}" autocomplete="${auto}" ${required?'required':''} value="${esc(value)}" placeholder="${esc(placeholder)}" ${min!==undefined?`min="${min}"`:''} ${max!==undefined?`max="${max}"`:''} ${step!==undefined?`step="${step}"`:''} ${maxLength?`maxlength="${maxLength}"`:''} ${help?`aria-describedby="${name}-help"`:''}>${toggle?`<button aria-label="${esc(toggleLabel)}" aria-pressed="false" title="${esc(toggleLabel)}" data-toggle="${name}" data-label="${esc(label.toLowerCase())}" type="button" class="pass-toggle">${icon('eye')}</button>`:''}</div>${help?`<span class="hint" id="${name}-help">${esc(help)}</span>`:''}</div>`;
}
const email = (value='') => field('email','Email address',{type:'email',value,auto:'email',symbol:'mail',placeholder:'you@example.com',maxLength:254});
const password = (name='password',label='Password',isNew=false) => field(name,label,{type:'password',symbol:'lock',placeholder:label==='Password'?'Enter your password':'Re-enter your password',auto:isNew?'new-password':'current-password',help:isNew && name==='password'?'Use at least 12 characters, including a letter and a number or symbol. Maximum 72 bytes.':''});
function select(name,label,options,value='',prompt='Select an option'){
  return `<div class="field"><label for="${name}">${label}</label><div class="select-wrap"><select required id="${name}" name="${name}"><option value="">${prompt}</option>${options.map(([code,text])=>`<option value="${esc(code)}"${value===code?' selected':''}>${esc(text)}</option>`).join('')}</select>${icon('down')}</div></div>`;
}
const names = new Intl.DisplayNames(['en'],{type:'region'});
const denominations = new Intl.DisplayNames(['en'],{type:'currency'});
const countryOptions=countries.map(c=>[c,names.of(c)]).sort((a,b)=>a[1].localeCompare(b[1]));
const currencyOptions=Intl.supportedValuesOf('currency').map(c=>[c,`${c} · ${denominations.of(c)}`]);
const geography = (p={}) => `<div class="two">${select('country','Country',countryOptions,p.country,'Select country')}${select('currency','Currency',currencyOptions,p.currency,'Select currency')}</div>`;
const nameFields=(p={})=>`<div class="two">${field('first_name','First name',{value:p.first_name,auto:'given-name',maxLength:80})}${field('last_name','Last name',{value:p.last_name,auto:'family-name',maxLength:80})}</div>`;
const submit = (label,variant='primary')=>`<button type="submit" class="button ${variant}">${esc(label)}</button>`;
const checkbox = (name,label,required=false) => `<label class="check"><input type="checkbox" name="${name}" value="yes" ${required?'required':''}><span>${label}</span></label>`;
const consent = () => checkbox('terms','I accept the <a href="/terms" target="_blank" rel="noopener">Terms and Conditions</a>.',true)+checkbox('privacy','I accept the <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.',true);
const providers=['google','apple'];
const providerName = id => id==='google'?'Google':id==='apple'?'Apple':id==='email'?'Email and password':String(id);
function socialButtons(mode) {
  const enabled=providers.filter(id=>config.providers?.[id]);
  return enabled.length?`<div class="divider">or continue with</div><div class="provider-list">${enabled.map(id=>`<button type="button" class="button secondary social" aria-label="Continue with ${providerName(id)}" data-provider="${id}" data-mode="${mode}">${id==='google'?google:apple}Continue with ${providerName(id)}</button>`).join('')}</div>`:'';
}
function configNote(){
  if(!config.development) return !config.configured ? '<p class="notice unavailable" role="status">Account access is temporarily unavailable.</p>' : '';
  const missing=providers.filter(p=>!config.providers?.[p]).map(providerName);
  const note=!config.configured?'Development setup: connect Supabase to enable account access.':missing.length?`Development setup: configure ${missing.join(' and ')} in Supabase to enable social sign-in.`:'';
  return note?`<aside class="dev">${icon('info')}<span>${esc(note)}</span></aside>`:'';
}
function loginPage(){
  shell(heading('Account access','Welcome back.','Sign in to your personal financial workspace.')+(!config.development?configNote():'')+message+`<form class="stack" data-action="login">${email()}${password()}<div class="row">${checkbox('remember','Remember me')}<a href="/forgot-password">Forgot password?</a></div>${submit('Sign in')}</form>`+socialButtons('login')+(config.development?configNote():''),signup);
  if(query.has('error'))status(query.get('error')==='oauth'?'Sign-in was cancelled or could not be completed. You can try again or create an account.':'Your sign-in link could not be used. Please try again.',true);
  else if(query.has('reset'))status('Your password has been updated. Sign in with your new password.');
}
function signupPage(){
  shell(heading('New account','Create your account.','Set up your Plonora workspace. You can add financial details later.')+(!config.development?configNote():'')+message+`<form class="stack" data-action="register">${nameFields()}${email()}${password('password','Password',true)}${password('confirm_password','Confirm password',true)}${geography()}${consent()}${submit('Create account')}</form>`+socialButtons('signup')+(config.development?configNote():''),login);
}
function socialRegistration(provider){
  shell(heading('New account',`Continue with ${providerName(provider)}.`,`Verify your email and accept the account terms before connecting ${providerName(provider)}.`)+message+`<form class="stack" data-action="social-register"><input name="provider" type="hidden" value="${provider}">${email()}${consent()}${submit('Send verification email')}<a class="button quiet" href="/signup">Back to registration</a></form>`,login);
}
function inboxPage(action,notice='',address=''){
  const recovery=action==='forgot';
  const local = config.localInbox
    ? `<p>Development emails are delivered to the local test inbox on this computer.</p><a class="button secondary" href="${esc(config.localInbox)}" target="_blank" rel="noopener noreferrer">Open local test inbox</a>`
    : '';
  shell(heading('Account access',recovery?'Reset your password.':'Verify your email.',recovery?'Enter the email you use for Plonora to request a password reset link.':'Open the verification email to confirm your address. You can request a fresh link below.')+local+message+`<form data-action="${action}" class="stack">${email(address)}${submit(recovery?'Send reset link':'Resend verification email')}<a class="button quiet" href="/login">Back to sign in</a></form>`);
  if(notice)status(notice);
  else if(query.has('error'))status('This link has expired or has already been used. Request a new one below.',true);
}
function resetPage(){
  shell(heading('Account recovery','Choose a new password.','Enter your new password, then sign in again.')+message+`<form class="stack" data-action="reset">${password('password','New password',true)}${password('confirm_password','Confirm password',true)}${submit('Save new password')}<a class="button quiet" href="/forgot-password">Request another reset link</a></form>`);
}
function verifiedPage(){
  if(query.get('change')==='pending'){
    shell(heading('Email change','Check your other inbox.','One address is confirmed. Open the confirmation email at your other address to finish the change.')+'<a class="button secondary" href="/settings">Back to account settings</a>');
    return;
  }
  shell(`<div class="success-mark">${icon('check')}</div>`+heading('Email verification','Email verified.','Your email address has been confirmed.')+`<a class="button primary" href="/dashboard">Continue to your workspace</a><a class="button quiet" href="/login">Back to sign in</a>`);
}
const jobs=[['employed','Employed'],['self-employed','Self-employed'],['student','Student'],['retired','Retired'],['unemployed','Not currently employed'],['other','Other']];
const steps=[
 ['Personal information','How should we address you?'],
 ['Country and currency','Choose your country and the currency for your financial overview.'],
 ['Employment status','Choose the option that best describes your current situation.'],
 ['Monthly income','Enter your usual monthly take-home income, if you’d like to share it.'],
 ['Financial goals','Choose the goals you would like to work toward.'],
 ['Monthly expenses','Enter your typical total monthly expenses, if you’d like to share them.'],
 ['Financial preferences','Choose what you would like to focus on in your workspace.']
];
const goalOptions=['Build an emergency fund','Save for a purchase','Reduce debt','Grow my investments','Plan for retirement'];
const prefOptions=['Track spending','Plan a monthly budget','Review savings progress','Keep a simple overview'];
function multi(name,options,selected){
  return `<fieldset><legend>Choose any that apply</legend><div class="options">${[...new Set([...options,...(selected||[])])].map(item=>`<label class="check choice"><input type="checkbox" name="${name}" value="${esc(item)}" ${(selected||[]).includes(item)?'checked':''}><span>${esc(item)}</span></label>`).join('')}</div></fieldset>`;
}
function stepInputs(n,p){
  switch(n){
    case 1:return nameFields(p);
    case 2:return geography(p);
    case 3:return select('employment','Employment status',jobs,p.employment);
    case 4:case 6:{
      const name=n===4?'income':'expenses';
      return field(name,`Monthly ${name} (${p.currency || 'preferred currency'})`,{type:'number',step:'.01',min:0,max:999999999999.99,value:p[name]??'',placeholder:'0.00',required:false});
    }
    case 5:return multi('goals',goalOptions,p.goals);
    case 7:return multi('preferences',prefOptions,p.preferences);
  }
}
function onboardingPage(){
  const p=account.profile||{};
  const n=editStep || Math.max(1,Math.min(7,Number(p.onboarding_step)||1));
  const [title,desc]=steps[n-1];
  const editing=!!p.onboarding_complete;
  shell(heading(editing?'Profile preferences':`Profile setup · Step ${n} of 7`,title+'.',desc)+message+(!editing?`<div class="progress" aria-label="Step ${n} of 7">${steps.map((_,i)=>`<i class="${i<n-1?'done':i===n-1?'current':''}" aria-hidden="true"><b>${i<n-1?'✓':i+1}</b></i>`).join('')}</div>`:'')+`<form class="stack" data-action="onboarding"><input type="hidden" value="${n}" name="step">${stepInputs(n,p)}${submit(editing?'Save changes':n===7?'Finish setup':'Continue')}${n>2&&!editing?'<button type="submit" name="skip" value="yes" formnovalidate class="button quiet">Skip for now</button>':''}${editing?'<a class="button quiet" href="/settings">Back to settings</a>':''}</form>`,editing?'<a href="/settings">Account settings</a>':sessionNav());
}
const sessionNav=()=>'<button type="button" data-signout class="nav-link">Sign out</button>';
function dashboardPage(){
  const p=account.profile||{};
  const money=v=>v===null||v===undefined?'Not added':new Intl.NumberFormat('en',{style:'currency',currency:p.currency||'USD'}).format(Number(v));
  const goals=p.goals || [];
  shell(heading('Financial overview',p.first_name?`Hello, ${p.first_name}.`:'Your dashboard.','A snapshot of the financial details you’ve shared.')+message+`<div class="dash-grid"><section class="card"><h2>Monthly income</h2><p class="metric">${esc(money(p.income))}</p></section><section class="card"><h2>Monthly expenses</h2><p class="metric">${esc(money(p.expenses))}</p></section></div><section class="section"><h2>Your financial goals</h2>${goals.length?`<ul>${goals.map(g=>`<li>${esc(g)}</li>`).join('')}</ul>`:'<p>Add a financial goal to your profile when you’re ready.</p>'}</section><a class="button secondary" href="/settings">Manage your account</a>`,sessionNav(),true);
}
const preferenceLink = (n,label) => `<a href="/onboarding?step=${n}">${label}</a>`;
function settingsPage(){
  const p=account.profile||{}, user=account.user, connected=user.providers||[];
  const isEmail=connected.includes('email');
  const possible=providers.filter(id=>config.providers?.[id]&&!connected.includes(id));
  shell(heading('Your workspace','Account settings.','Manage your personal details, sign-in methods, and data.')+message+
    `<section class="section"><h2>Profile</h2><form class="stack" data-action="profile">${nameFields(p)}${geography(p)}${submit('Save profile')}</form></section>
    <section class="section"><h2>Financial profile</h2><div class="edit-links">${steps.slice(2).map(([label],idx)=>preferenceLink(idx+3,label)).join('')}</div></section>
    <section class="section"><h2>Email address</h2><p>Current address: ${esc(user.email)}</p><form class="stack" data-action="email">${field('email','New email address',{type:'email',auto:'email',maxLength:254})}${submit('Send change confirmation','secondary')}</form></section>
    <section class="section"><h2>Password</h2>${isEmail?`<form class="stack" data-action="password">${password('current_password','Current password')}${password('password','New password',true)}${password('confirm_password','Confirm password',true)}${submit('Change password','secondary')}<a href="/forgot-password">Set or recover your password</a></form>`:'<p>Request a reset email to set a password for this account.</p><a href="/forgot-password">Set a password</a>'}</section>
    <section class="section"><h2>Connected sign-in methods</h2><p>${esc(connected.map(providerName).join(', ') || 'See your verified account details.')}</p>${possible.length?`<div class="stack">${possible.map(id=>`<button class="button secondary social" data-provider="${id}" data-mode="link">${id==='google'?google:apple}Connect ${providerName(id)}</button>`).join('')}</div>`:''}</section>
    <section class="section"><h2>Sessions and personal data</h2><div class="stack"><a href="/api/export" download class="button secondary">Download personal data</a><button type="button" class="button secondary" data-signout>Sign out of this session</button><button type="button" class="button secondary" data-signout="all">Sign out of all sessions</button></div></section>
    <details class="section danger"><summary>Delete account</summary><p class="helper">This permanently deletes your Plonora account and financial profile and cancels any active web subscription. Download a copy first if you want to keep your data.</p><form class="stack" data-action="delete">${field('confirmation','Type DELETE to confirm')}${submit('Permanently delete account')}</form></details>`,'<a href="/dashboard">Dashboard</a>',true);
}
const termsCopy = [['Using Plonora','Plonora provides a personal workspace for recording your financial preferences, income, expenses, and goals. You decide which optional financial details to share.'],['Your account','Use an email address you control, keep your sign-in methods private, and enter accurate account information. You are responsible for the activity you authorize.'],['Personal financial information','The overview reflects information you enter. Plonora does not execute transactions or provide personalized investment, tax, or legal advice.'],['Closing your account','You may download your personal data and delete your account from Account settings. Deletion removes your account and associated financial profile.']];
const privacyCopy = [['Information you provide','Plonora stores your email, profile details, country, currency, and record of consent. Employment, income, expenses, goals, and preferences are optional.'],['How information is used','Account details enable sign-in and recovery. Financial details populate your private workspace. Supabase provides authentication and database storage. If you choose Google or Apple, that provider handles its own sign-in and may share a verified email and profile details. An Apple private relay address can be used as your email.'],['Cookies and account access','Plonora uses session cookies to keep you signed in and temporary cookies to verify authentication requests. Selecting Remember me allows the session to persist across browser restarts.'],['Payments and connected services','When you use web subscriptions, Stripe handles payment details and sends Plonora the billing status. News opens on the publisher’s site. Embedded market charts request data from their providers. Optional AI explanations may share the financial information you authorize with the configured model provider.'],['Your controls','Use Account settings to change your information, view connected sign-in methods, download your personal data, sign out, or delete your account.']];
function legalPage(isTerms){
  shell(heading('Account information',isTerms?'Terms and Conditions.':'Privacy Policy.','Effective November 27, 2026.')+`<div class="legal">${(isTerms?termsCopy:privacyCopy).map(([h,p])=>`<h2>${h}</h2><p>${p}</p>`).join('')}</div><a class="button quiet" href="/login">Back to sign in</a>`,login,true);
}
async function boot(){
  try {config=await api('config');}
  catch(error){shell(heading('Account access','Connection unavailable.','Plonora could not load your account settings. Try again in a moment.')+`<a class="button primary" href="${esc(phase)}">Try again</a>`);return;}
  if(['/onboarding','/dashboard','/settings'].includes(phase)){
    try{account=await api('me');}
    catch(e){if(e.status===401){location.replace('/login');return;}shell(heading('Your workspace','Unable to load profile.',e.message)+`<a class="button secondary" href="${esc(phase)}">Try again</a>`);return;}
    if(!account.profile?.onboarding_complete && phase==='/dashboard'){location.replace('/onboarding');return;}
    if(phase==='/onboarding'&&account.profile?.onboarding_complete){
      const n=Number(query.get('step'));
      if(n>=1&&n<=7&&Number.isInteger(n))editStep=n;
      else{location.replace('/dashboard');return;}
    }
  }
  switch(phase) {
    case '/login':case '/auth/error':loginPage();break;
    case '/register':case '/signup':signupPage();break;
    case '/forgot':case '/forgot-password':inboxPage('forgot');break;
    case '/verify':inboxPage('resend');break;
    case '/verified':verifiedPage();break;
    case '/reset':case '/reset-password':resetPage();break;
    case '/dashboard':dashboardPage();break;
    case '/onboarding':onboardingPage();break;
    case '/settings':
      settingsPage();
      if(query.get('error')==='link')status('The sign-in method could not be connected. Try again or choose another method.',true);
      break;
    case '/terms':case '/privacy':legalPage(phase==='/terms');break;
    default:shell(heading('Navigation','Page not found.','Use the link below to return to Plonora.')+'<a class="button primary" href="/login">Go to sign in</a>');
  }
}
async function runControl(button,fn){
  if(button?.disabled)return;
  if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
  try{await fn();}catch(e){status(e.message,true);}
  finally{if(button){button.disabled=false;button.removeAttribute('aria-busy');}}
}
root.addEventListener('click',async e=>{
  const toggle=e.target.closest('[data-toggle]');
  if(toggle){
    const input=toggle.parentElement.querySelector('input');
    const show=input.type==='password';
    input.type=show?'text':'password';
    const label=`${show?'Hide':'Show'} ${toggle.dataset.label}`;
    toggle.setAttribute('aria-label',label);toggle.title=label;toggle.setAttribute('aria-pressed',String(show));toggle.innerHTML=icon(show?'hide':'eye');return;
  }
  const button=e.target.closest('[data-provider],[data-signout]');
  if(!button)return;
  await runControl(button,async()=>{
    if(button.hasAttribute('data-signout')){await api('logout',{all:button.dataset.signout==='all'});location.assign('/login');return;}
    const {provider,mode}=button.dataset;
    if(mode==='signup'){socialRegistration(provider);document.getElementById('main').focus();return;}
    const result=await api(mode==='link'?'link':'oauth',{provider,remember:!!root.querySelector('[name=remember]')?.checked});
    location.assign(result.url);
  });
});
root.addEventListener('submit',async e=>{
  const form=e.target.closest('form[data-action]');
  if(!form)return;
  e.preventDefault();
  const submitter=e.submitter || form.querySelector('[type=submit]');
  await runControl(submitter,async()=>{
    const action=form.dataset.action, fd=new FormData(form), body=Object.fromEntries(fd);
    for(const key of ['terms','privacy','remember'])if(form.elements.namedItem(key))body[key]=fd.has(key);
    if(action==='onboarding'){
      body.step=Number(body.step);body.skip=submitter?.name==='skip';
      if(body.step===5)body.goals=fd.getAll('goals');
      if(body.step===7)body.preferences=fd.getAll('preferences');
      for(const key of ['income','expenses'])if(key in body)body[key]=body[key]===''?null:Number(body[key]);
    }
    if('confirm_password' in body){
      if(body.password!==body.confirm_password)throw new Error('Your passwords do not match. Please enter them again.');
      if(body.password.length<12 || new TextEncoder().encode(body.password).length>72 || !/\p{L}/u.test(body.password) || !/[^\p{L}\s]/u.test(body.password))throw new Error('Use at least 12 characters including a letter and a number or symbol, within 72 bytes.');
    }
    const result=await api(action,body);
    if(action==='onboarding' && editStep){location.assign('/settings');return;}
    if(action==='onboarding'){if(!editStep && result.next==='/dashboard'){try{sessionStorage.setItem('folio-setup-celebration','1')}catch{}}location.assign(result.next || '/onboarding');return;}
    if(result.url){location.assign(result.url);return;}
    if(action==='register'||action==='social-register'){
      history.replaceState(null,'','/verify');
      inboxPage('resend',config.localInbox?'Open the latest confirmation message addressed to you in the local test inbox.':result.message,body.email);
      return;
    }
    if(action==='reset'){location.assign('/login?reset=1');return;}
    if(result.next){location.assign(result.next);return;}
    if(action==='delete'){location.assign('/login');return;}
    if(action==='login'){location.assign('/dashboard');return;}
    if(action==='email'||action==='password')form.reset();
    status(result.message||({forgot:'If an account can receive mail at this address, a password reset link will arrive shortly.',resend:'If this address is eligible, a verification email will arrive shortly.',profile:'Your profile has been saved.',email:'Check your inbox to confirm your email change.',password:'Your password has been updated.'})[action]||'Changes saved.');
  });
});
boot();

