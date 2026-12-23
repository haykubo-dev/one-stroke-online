'use strict';
const crypto=require('node:crypto');
const {need,sec}=require('./core.cjs');
const ISS='https://appleid.apple.com';
// Live adapter is NOT wired to a Lambda. Requires Apple credentials, real-device nonce validation,
// a secure durable exchange journal, and retry/reconciliation tests before enabling.
function createAppleAccountVerifier({clientId,clientSecret,journal,fetcher=fetch,clock=Date.now}){
 need(typeof clientId==='string'&&clientId.length>0&&typeof clientSecret==='function'&&journal,'APPLE_CONFIG_REQUIRED',503);
 async function json(url,options){const r=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(8000)});need(r.ok,'APPLE_DEPENDENCY_ERROR',503);return r.json();}
 async function verifyJwt(token,notification=false){
  need(typeof token==='string'&&token.length<=20000&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token),'INVALID_APPLE_IDENTITY',403);
  let h,p;const [a,b,c]=token.split('.');try{h=JSON.parse(Buffer.from(a,'base64url'));p=JSON.parse(Buffer.from(b,'base64url'));}catch{need(false,'INVALID_APPLE_IDENTITY',403);}
  need(h?.alg==='RS256'&&typeof h.kid==='string'&&p?.iss===ISS&&p.aud===clientId&&(notification&&p.exp===undefined||Number.isSafeInteger(p.exp)&&p.exp>sec(clock()))&&Number.isSafeInteger(p.iat)&&p.iat<=sec(clock())+60,'INVALID_APPLE_IDENTITY',403);
  const {keys}=await json(ISS+'/auth/keys');const key=keys?.find(k=>k.kid===h.kid&&k.kty==='RSA'&&k.alg==='RS256'&&k.use==='sig');
  need(key&&crypto.verify('RSA-SHA256',Buffer.from(a+'.'+b),crypto.createPublicKey({key,format:'jwk'}),Buffer.from(c,'base64url')),'INVALID_APPLE_IDENTITY',403);return p;
 }
 function identity(p,nonce){need(typeof p.sub==='string'&&p.sub.length>0&&p.nonce===nonce,'INVALID_APPLE_IDENTITY',403);return p.sub;}
 async function form(path,values){
  const r=await fetcher(ISS+path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...values,client_id:clientId,client_secret:await clientSecret()}),redirect:'error',signal:AbortSignal.timeout(8000)});
  need(r.ok,'APPLE_DEPENDENCY_ERROR',503);return r;
 }
 return {
  async exchange({identityToken,authorizationCode,nonce,operationId,guard=[]}){
   const sub=identity(await verifyJwt(identityToken),nonce);
   // Journal must bind request and operation, serialize code exchange, save encrypted results,
   // and refuse uncertain exchange outcomes. A consumed code is never silently accepted.
   return journal.run(operationId,{subject:sub,nonce,authorizationCodeHash:crypto.createHash('sha256').update(authorizationCode).digest('hex')},async()=>{
    const r=await form('/auth/token',{grant_type:'authorization_code',code:authorizationCode}),d=await r.json();
    need(identity(await verifyJwt(d.id_token),nonce)===sub&&typeof d.refresh_token==='string'&&d.refresh_token.length>0,'INVALID_APPLE_IDENTITY',403);
    return {subject:sub,revocationToken:d.refresh_token};
   },guard);
  },
  async revoke(token){await form('/auth/revoke',{token,token_type_hint:'refresh_token'});},
  async notification(payload){
   const p=await verifyJwt(payload,true);need(typeof p.jti==='string'&&p.jti.length>0&&p.jti.length<=256,'INVALID_APPLE_NOTIFICATION',403);let e;try{e=typeof p.events==='string'?JSON.parse(p.events):p.events;}catch{need(false,'INVALID_APPLE_NOTIFICATION',403);}
   need(e&&typeof e.sub==='string'&&Number.isSafeInteger(e.event_time),'INVALID_APPLE_NOTIFICATION',403);
   const eventTime=e.event_time>100000000000?Math.floor(e.event_time/1000):e.event_time;
   return {subject:e.sub,type:e.type,eventTime,eventId:p.jti};
  }
 };
}
module.exports={createAppleAccountVerifier};
