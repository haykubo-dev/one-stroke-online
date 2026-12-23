'use strict';
const {Failure,need,fields,int,id,pid,hash,uuid,iso,sec,k,u,data,put,check,retry,publicKey,verify,challenge,name,icon}=require('./core.cjs');
const {challengeRef,purchaseTokenKey}=require('./account-refs.cjs');
const lookup=sub=>k('users','AUTH#'+sub,'LINK');
const registration=id=>k('users','REGISTER#'+id,'STATE');
const chKey=id=>k('users','CHALLENGE#'+id,'STATE');
const sessionKey=(p,origin)=>u(p,'AUTH#SESSION#'+origin);
const sessionLifetime=30*86400+3600;
function active(a){return a?.accountState==='ACTIVE'&&pid(a.playerId)&&int(a.deviceGeneration)&&a.deviceGeneration>0;}
async function subject(db,sub){const l=await db.get(lookup(sub));const p=data(l)?.playerId;need(pid(p),'FORBIDDEN',403);const a=await db.get(u(p,'AUTH'));need(active(data(a))&&data(a).cognitoSub===sub,'FORBIDDEN',403);return {playerId:p,auth:a,deviceGeneration:data(a).deviceGeneration};}
function claimsValid(c,config,now){return c&&c.iss===config.issuer&&c.client_id===config.clientId&&c.token_use==='access'&&id(c.sub)&&id(c.origin_jti)&&id(c.jti)&&Number.isFinite(Number(c.exp))&&Number(c.exp)>sec(now)&&Number.isFinite(Number(c.iat))&&Number(c.iat)<=sec(now)+60;}
async function authorize(db,c,config,now,bound=true){
 need(claimsValid(c,config,now),'UNAUTHORIZED',401);
 const ctx=await subject(db,c.sub), sk=sessionKey(ctx.playerId,c.origin_jti), session=await db.get(sk);
 if(session)need(data(session).deviceGeneration===ctx.deviceGeneration&&data(session).validUntil>sec(now),'STALE_SESSION',403);
 if(bound)need(session,'SESSION_REQUIRED',403);
 return {...ctx,claims:c,session};
}
function guards(ctx){return [check(u(ctx.playerId,'AUTH'),ctx.auth),...(ctx.session?[check(sessionKey(ctx.playerId,ctx.claims.origin_jti),ctx.session)]:[])];}
async function issueRegistration(db,b,now){
 fields(b,['playerId','playerName','iconId','installationId','publicKey'],['playerId','playerName','iconId','installationId','publicKey']);
 need(pid(b.playerId)&&id(b.installationId));
 const context={playerId:b.playerId,playerName:name(b.playerName),iconId:icon(b.iconId),installationId:b.installationId,publicKey:publicKey(b.publicKey)};
 const c=challenge('REGISTER',context,now);
 await db.transact([put(registration(c.challengeId),null,{...c,state:'ISSUED'})]);
 return {registrationId:c.challengeId,signingPayload:c.signingPayload,expiresAt:iso(c.expiresAt*1000)};
}
async function register(db,identity,b,op,now,tombstones=null){
 fields(b,['registrationId','signature'],['registrationId','signature']);need(id(b.registrationId)&&id(op));
 const rk=registration(b.registrationId);
 return retry(async()=>{
  let row=await db.get(rk), r=data(row);
  need(r?.purpose==='REGISTER'&&verify(r.context.publicKey,r.signingPayload,b.signature),'INVALID_PROOF',403);
  const fp=hash({registrationId:b.registrationId,op});
  const p=r.context.playerId, ak=u(p,'AUTH');
  if(r.state==='ISSUED'){
   need(r.expiresAt>sec(now),'EXPIRED_CHALLENGE',403);
   const a=await db.get(ak);need(!a,'PLAYER_ID_CONFLICT',409);
   if(tombstones)need(!await tombstones.contains(p,sec(now)),'PLAYER_ID_CONFLICT',409);
   // Reserve before any external Cognito operation; unique server-generated username.
   // Pending work is not expired by Dynamo TTL. Completion gets an explicit retry window.
   const {expiresAt:unused,...withoutExpiry}=r;
   const pending={...withoutExpiry,state:'RESERVED',fingerprint:fp,authUsername:'guest-'+uuid(),appAccountToken:uuid(),reservedAt:iso(now),proofUntil:sec(now)+86400};
   const reservation={accountState:'REGISTERING',playerId:p,registrationId:b.registrationId,deviceGeneration:1,publicKey:r.context.publicKey};
   await db.transact([put(rk,row,pending),put(ak,null,reservation)]);
   row=await db.get(rk);r=data(row);
  }
  need(r.fingerprint===fp,'IDEMPOTENCY_CONFLICT',409);
  if(r.state==='COMPLETE'){need(r.expiresAt>sec(now),'EXPIRED_CHALLENGE',403);return {result:r.result,replayed:true};}
  need(r.state==='RESERVED'&&r.proofUntil>sec(now),'REGISTRATION_REVIEW_REQUIRED',503);
  const a=await db.get(ak);need(data(a)?.accountState==='REGISTERING'&&data(a).registrationId===b.registrationId,'REGISTRATION_REVIEW_REQUIRED',503);
  const sub=await identity.ensureGuest(r.authUsername);
  need(id(sub),'IDENTITY_UNAVAILABLE',503);
  const result={playerId:p,authUsername:r.authUsername,deviceGeneration:1,appAccountToken:r.appAccountToken};
  const auth={...data(a),accountState:'ACTIVE',erasureIndexVersion:2,cognitoSub:sub,authUsername:r.authUsername,installationId:r.context.installationId,appAccountToken:r.appAccountToken,appleLinkStatus:'UNLINKED'};
  const initial={PROFILE:{playerId:p,playerName:r.context.playerName,iconId:r.context.iconId,createdAt:iso(now),updatedAt:iso(now)},SYNC:{syncVersion:0,lastSyncedAt:null},WALLET:{luxBalance:0,earnedLux:0,version:0},'INVENTORY#PAID':{version:0,items:{HINT:{serverBalance:0,confirmedUsedTotal:0},UNDO:{serverBalance:0,confirmedUsedTotal:0}}},ENTITLEMENTS:{adRemoval:false,version:0},'REWARD_STATE':{version:0}};
  await db.transact([put(ak,a,auth),put(lookup(sub),null,{playerId:p}),put(purchaseTokenKey(r.appAccountToken),null,{playerId:p}),put(rk,row,{...r,state:'COMPLETE',result,expiresAt:sec(now)+7*86400}),...Object.entries(initial).map(([sk,d])=>put(u(p,sk),null,d))]);
  return {result,replayed:false};
 });
}
async function issueBind(db,ctx,b,now){
 fields(b,['purpose'],['purpose']);need(b.purpose==='SESSION_BIND','FEATURE_NOT_ENABLED',503);
 const c=challenge('SESSION_BIND',{playerId:ctx.playerId,generation:ctx.deviceGeneration,origin:ctx.claims.origin_jti,jti:ctx.claims.jti},now);
 await db.transact([...guards(ctx),put(chKey(c.challengeId),null,c),challengeRef(ctx.playerId,c.challengeId)]);
 return {challengeId:c.challengeId,purpose:c.purpose,signingPayload:c.signingPayload,expiresAt:iso(c.expiresAt*1000)};
}
async function bind(db,ctx,b,now){
 fields(b,['challengeId','signature'],['challengeId','signature']);need(id(b.challengeId));
 const key=chKey(b.challengeId), sk=sessionKey(ctx.playerId,ctx.claims.origin_jti);
 return retry(async()=>{
  const row=await db.get(key), ch=data(row), s=await db.get(sk);
  need(ch?.purpose==='SESSION_BIND'&&ch.expiresAt>sec(now)&&ch.context.playerId===ctx.playerId&&ch.context.generation===ctx.deviceGeneration&&ch.context.origin===ctx.claims.origin_jti&&ch.context.jti===ctx.claims.jti&&verify(data(ctx.auth).publicKey,ch.signingPayload,b.signature),'INVALID_PROOF',403);
  if(s)need(data(s).deviceGeneration===ctx.deviceGeneration&&data(s).validUntil>sec(now),'STALE_SESSION',403);
  if(ch.used){need(s&&ch.sessionId===data(s).sessionId,'INVALID_PROOF',403);return {sessionId:data(s).sessionId,deviceGeneration:ctx.deviceGeneration,expiresAt:iso(data(s).validUntil*1000)};}
  // Do not TTL the origin binding: an old lineage must never rebind to a new generation.
  const session=s?data(s):{sessionId:uuid(),deviceGeneration:ctx.deviceGeneration,validUntil:sec(now)+sessionLifetime};
  await db.transact([check(u(ctx.playerId,'AUTH'),ctx.auth),s?check(sk,s):put(sk,null,session),put(key,row,{...ch,used:true,sessionId:session.sessionId})]);
  return {sessionId:session.sessionId,deviceGeneration:ctx.deviceGeneration,expiresAt:iso(session.validUntil*1000)};
 });
}
function makeIdentity(client,poolId){
 const sdk=require('@aws-sdk/client-cognito-identity-provider');
 return {async ensureGuest(username){
  // Existing username can be retried only because it was allocated inside the reserved DB record.
  try{await client.send(new sdk.AdminCreateUserCommand({UserPoolId:poolId,Username:username,MessageAction:'SUPPRESS',TemporaryPassword:'A!9a'+uuid()+uuid()}));}catch(e){if(e.name!=='UsernameExistsException')throw e;}
  const result=await client.send(new sdk.AdminGetUserCommand({UserPoolId:poolId,Username:username}));
  if(result.UserStatus==='FORCE_CHANGE_PASSWORD')await client.send(new sdk.AdminSetUserPasswordCommand({UserPoolId:poolId,Username:username,Password:'B!8b'+uuid()+uuid(),Permanent:true}));
  const sub=result.UserAttributes?.find(x=>x.Name==='sub')?.Value;
  return sub;
 },async removeSubject(sub,username){
  need(id(sub)&&id(username),'IDENTITY_USERNAME_REQUIRED',503);
  try{
   const r=await client.send(new sdk.AdminGetUserCommand({UserPoolId:poolId,Username:username}));
   need(r.UserAttributes?.find(x=>x.Name==='sub')?.Value===sub,'IDENTITY_MISMATCH',503);
   await client.send(new sdk.AdminDeleteUserCommand({UserPoolId:poolId,Username:username}));
  }catch(e){if(e.name!=='UserNotFoundException')throw e;}
 }};

}
module.exports={lookup,registration,chKey,sessionKey,active,subject,authorize,guards,issueRegistration,register,issueBind,bind,makeIdentity};
