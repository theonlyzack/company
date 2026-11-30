// Native clients receive purpose-specific encrypted Folio tickets, never Supabase API keys.
const nativeEncoder = new TextEncoder();
const nativeDecoder = new TextDecoder();
const attempts = new Map();

function nativeBase64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
function nativeBytes(value) {
  return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')), char=>char.charCodeAt(0));
}

export async function ticketKey(raw) {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  const value = nativeBytes(raw);
  if (value.length !== 32) return null;
  return crypto.subtle.importKey('raw',value,'AES-GCM',false,['encrypt','decrypt']);
}

export async function seal(key, purpose, data, exp) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:nativeEncoder.encode('folio.v1.'+purpose)},
    key,nativeEncoder.encode(JSON.stringify({...data,exp})));
  return nativeBase64(iv)+'.'+nativeBase64(new Uint8Array(encrypted));
}

export async function unseal(key,purpose,value,now) {
  try {
    if(typeof value !== 'string' || value.length>12000) return null;
    const [nonce,cipher,...extra]=value.split('.');
    if(extra.length || !nonce || !cipher) return null;
    const iv=nativeBytes(nonce);
    if(iv.length!==12) return null;
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:nativeEncoder.encode('folio.v1.'+purpose)},
      key,nativeBytes(cipher));
    const payload=JSON.parse(nativeDecoder.decode(bytes));
    return Number.isSafeInteger(payload.exp) && payload.exp>now ? payload : null;
  } catch { return null; }
}

function nativeFailure(status) {
  const error=status===429?'Too many attempts. Try again later.':status===503?'Secure sign-in is unavailable.':'Sign-in could not be verified.';
  return Response.json({error},{status});
}

export async function allowAttempt(id,limit,now) {
  const hash=nativeBase64(new Uint8Array(await crypto.subtle.digest('SHA-256',nativeEncoder.encode(id))));
  let state=attempts.get(hash);
  if(!state || state.until<=now) {
    if(attempts.size>=4096) {
      for(const [k,s] of attempts) if(s.until<=now) attempts.delete(k);
      if(attempts.size>=4096 && !attempts.has(hash)) return false;
    }
    state={until:now+300,count:0}; attempts.set(hash,state);
  }
  return ++state.count<=limit;
}

async function nativeSession(key, auth, session, subject, sessionID, absoluteExpiry) {
  // The token comes from Supabase over the trusted server connection; /user verifies it independently.
  const user=await auth('/auth/v1/user',{token:session.access_token});
  const claims=JSON.parse(nativeDecoder.decode(nativeBytes(session.access_token.split('.')[1])));
  const now=Math.floor(Date.now()/1000);
  if(!user.id || user.id!==subject || claims.sub!==subject || claims.aal!=='aal2' ||
     !claims.session_id || (sessionID && sessionID!==claims.session_id) ||
     !session.refresh_token || !Number.isSafeInteger(claims.exp)) return nativeFailure(401);
  const end=Math.min(now+300,claims.exp,absoluteExpiry);
  if(end<=now) return nativeFailure(401);
  const common={sub:user.id,sid:claims.session_id};
  return Response.json({userID:user.id,expiresIn:end-now,
    accessToken:await seal(key,'access',{...common,token:session.access_token},end),
    refreshToken:await seal(key,'refresh',{...common,token:session.refresh_token},absoluteExpiry)});
}

export async function nativeAuthentication(action,body,env,auth) {
  const key=await ticketKey(env.FOLIO_NATIVE_AUTH_KEY);
  if(!key) return nativeFailure(503);
  const now=Math.floor(Date.now()/1000);
  try {
    if(action==='login') {
      const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254 ||
        typeof body.password!=='string'||!body.password.length||body.password.length>1024) return nativeFailure(401);
      if(!await allowAttempt('login:'+email,10,now)) return nativeFailure(429);
      const result=await auth('/auth/v1/token?grant_type=password',{method:'POST',data:{email,password:body.password}});
      const token=result.access_token;
      const user=await auth('/auth/v1/user',{token});
      const factor=user.factors?.find(f=>f.factor_type==='totp' && f.status==='verified');
      if(!user.email_confirmed_at || !factor) {
        await auth('/auth/v1/logout?scope=local',{method:'POST',token}).catch(()=>{});
        return nativeFailure(401);
      }
      const challenge=await auth('/auth/v1/factors/'+encodeURIComponent(factor.id)+'/challenge',{method:'POST',token,data:{}});
      if(!challenge.id) return nativeFailure(503);
      return Response.json({ticket:await seal(key,'mfa',{sub:user.id,token,factor:factor.id,id:challenge.id},now+180)});
    }
    if(action==='verify') {
      const ticket=await unseal(key,'mfa',body.ticket,now);
      if(!ticket || typeof body.code!=='string' || !/^\d{6}$/.test(body.code)) return nativeFailure(401);
      if(!await allowAttempt('verify:'+ticket.id,5,now)) return nativeFailure(429);
      const verified=await auth('/auth/v1/factors/'+encodeURIComponent(ticket.factor)+'/verify',
        {method:'POST',token:ticket.token,data:{challenge_id:ticket.id,code:body.code}});
      return await nativeSession(key,auth,verified,ticket.sub,null,now+30*86400);
    }
    if(action==='refresh' || action==='logout') {
      const ticket=await unseal(key,'refresh',body.refreshToken,now);
      if(!ticket) return nativeFailure(401);
      const rotated=await auth('/auth/v1/token?grant_type=refresh_token',{method:'POST',data:{refresh_token:ticket.token}});
      if(action==='logout') {
        await auth('/auth/v1/logout?scope=local',{method:'POST',token:rotated.access_token});
        return Response.json({ok:true});
      }
      return await nativeSession(key,auth,rotated,ticket.sub,ticket.sid,ticket.exp);
    }
    return nativeFailure(404);
  } catch(error) {
    return nativeFailure(error.status===429?429:(error.status>=400 && error.status<500)?401:503);
  }
}
