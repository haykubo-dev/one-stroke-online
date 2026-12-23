'use strict';
// PHASE 14-08: account domain. Adapters must be explicitly injected; never trust client Apple claims.
const crypto=require('node:crypto');
const {need,fields,id,hash,uuid,iso,sec,k,u,data,put,check,del,publicKey,verify,challenge,operation}=require('./core.cjs');
const A=require('./auth.cjs');
const {challengeRef,transferRef,purchaseTokenKey}=require('./account-refs.cjs');
const random=()=>crypto.randomBytes(32).toString('base64url');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const secret=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const signed=x=>typeof x==='string'&&x.length>0&&x.length<=20000;
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const appleKey=subject=>k('users','APPLE#'+hash(subject),'LINK');
const transferKey=x=>k('users','TRANSFER#'+x,'STATE');
const deletionKey=x=>k('users','DELETE#'+x,'STATE');
const workKey=(kind,x)=>k('users','ACCOUNT_WORK#'+kind,x);
const authKey=p=>u(p,'AUTH');
const opKey=(p,purpose,op)=>u(p,'ACCOUNT#OP#'+purpose+'#'+op);
const proofContext=(ctx,purpose,op,fp)=>({playerId:ctx.playerId,generation:ctx.deviceGeneration,origin:ctx.claims.origin_jti,purpose,operationId:op,fingerprint:fp});
const sessionGuard=ctx=>check(A.sessionKey(ctx.playerId,ctx.claims.origin_jti),ctx.session);
const linkSigningPayload=(payload,body)=>Buffer.from(JSON.stringify({purpose:'APPLE_LINK_REQUEST',challengePayload:payload,fingerprint:hash(body)})).toString('base64url');
async function issueAccountChallenge(db,ctx,b,now){
  fields(b,['purpose','operationId','fingerprint'],['purpose','operationId','fingerprint']);
  need(ctx.session&&['APPLE_LINK','APPLE_UNLINK','ACCOUNT_DELETE'].includes(b.purpose)&&id(b.operationId)&&hex(b.fingerprint),'INVALID_PROOF',403);
  const c=challenge(b.purpose,proofContext(ctx,b.purpose,b.operationId,b.fingerprint),now);
  if(b.purpose==='APPLE_LINK')c.appleNonce=random();
  await db.transact([...A.guards(ctx),put(A.chKey(c.challengeId),null,c),challengeRef(ctx.playerId,c.challengeId)]);
  return {challengeId:c.challengeId,purpose:c.purpose,signingPayload:c.signingPayload,expiresAt:iso(c.expiresAt*1000),...(c.appleNonce?{appleNonce:c.appleNonce}:{})};
 }
function createAccounts(db,{apple,vault,identity,erasure,tombstones}){
 need(apple&&vault&&identity&&erasure&&tombstones,'ACCOUNT_ADAPTER_REQUIRED',503);
 const issue=(ctx,b,now)=>issueAccountChallenge(db,ctx,b,now);
 async function proof(ctx,purpose,op,fp,h,now,linkBody=null){
  need(id(h['x-oso-challenge'])&&signed(h['x-oso-signature']),'INVALID_PROOF',403);
  const key=A.chKey(h['x-oso-challenge']),row=await db.get(key),c=data(row);
  need(c?.purpose===purpose&&c.expiresAt>sec(now)&&hash(c.context)===hash(proofContext(ctx,purpose,op,fp))&&verify(data(ctx.auth).publicKey,linkBody?linkSigningPayload(c.signingPayload,linkBody):c.signingPayload,h['x-oso-signature']),'INVALID_PROOF',403);
  return {key,row,c};
 }
 // Apple nonce is issued before Apple credentials; the proof fingerprint covers the challenge-independent
 // intent (empty body for link). The final signature additionally covers the exact credential body; the nonce binds the Apple response.
 async function link(ctx,b,op,h,now){
  fields(b,['challengeId','identityToken','authorizationCode'],['challengeId','identityToken','authorizationCode']);
  need(id(b.challengeId)&&signed(b.identityToken)&&signed(b.authorizationCode)&&b.challengeId===h['x-oso-challenge']);
  const fp=hash({}),pr=await proof(ctx,'APPLE_LINK',op,fp,h,now,b),p=ctx.playerId,ak=authKey(p),ok=opKey(p,'APPLE_LINK',op),requestFingerprint=hash(b);
  const prior=await db.get(ok);if(prior)return operation(prior,requestFingerprint);
  need(!pr.c.used&&data(ctx.auth).appleLinkStatus==='UNLINKED','APPLE_LINK_STATE',409);
  // Reserve a challenge before code exchange; adapters must persist/recover exchange results or fail closed.
  const exchange=await apple.exchange({identityToken:b.identityToken,authorizationCode:b.authorizationCode,nonce:pr.c.appleNonce,operationId:pr.c.challengeId,guard:A.guards(ctx)});
  need(typeof exchange?.subject==='string'&&exchange.subject.length>0&&typeof exchange.revocationToken==='string'&&exchange.revocationToken.length>0,'INVALID_APPLE_IDENTITY',403);
  const lk=appleKey(exchange.subject),owner=await db.get(lk);
  need(!owner,'APPLE_ALREADY_LINKED',409);
  const encrypted=await vault.encrypt(exchange.revocationToken,{playerId:p,linkId:pr.c.challengeId});
  const auth=data(ctx.auth),reward=auth.appleRewardGranted?null:{rewardId:uuid(),type:'STAMINA',amount:5};
  const result={appleLinked:true,reward};
  const actions=[sessionGuard(ctx),put(ak,ctx.auth,{...auth,appleLinkStatus:'LINKED',appleLookup:lk.pk,appleLinkId:pr.c.challengeId,appleToken:encrypted,appleLinkedAt:sec(now),appleRewardGranted:true}),put(lk,null,{playerId:p,linkId:pr.c.challengeId}),put(pr.key,pr.row,{...pr.c,used:true}),put(ok,null,{fingerprint:requestFingerprint,result,expiresAt:sec(now)+30*86400})];
  if(reward){const rk=u(p,'REWARD_STATE'),rs=await db.get(rk);actions.push(put(rk,rs,{version:data(rs).version+1}),put(u(p,'REWARD#'+reward.rewardId),null,{...reward,status:'PENDING'}));}
  await db.transact(actions);return result;
 }
 async function finishUnlink(p,now){
  const ak=authKey(p),a=await db.get(ak),auth=data(a);if(auth?.appleLinkStatus!=='UNLINKING')return {appleLinked:false};
  const w=workKey('UNLINK',p),wr=await db.get(w);
  need(wr,'ACCOUNT_WORK_MISSING',503);
  await apple.revoke(await vault.decrypt(auth.appleToken,{playerId:p,linkId:auth.appleLinkId}));
  const lk=k('users',auth.appleLookup,'LINK'),l=await db.get(lk);
  const {appleLookup,appleLinkId,appleToken,appleLinkedAt,...rest}=auth;
  await db.transact([put(ak,a,{...rest,appleLinkStatus:'UNLINKED'}),del(w,wr),...(data(l)?.linkId===appleLinkId?[del(lk,l)]:[])]);
  return {appleLinked:false};
 }
 async function unlink(ctx,op,h,now){
  const p=ctx.playerId,ak=authKey(p),ok=opKey(p,'APPLE_UNLINK',op),fp=hash({}),pr=await proof(ctx,'APPLE_UNLINK',op,fp,h,now);
  const prior=await db.get(ok);if(prior){operation(prior,fp);return data(await db.get(ak))?.appleLinkStatus==='UNLINKED'?{appleLinked:false}:{appleLinked:false,appleLinkStatus:'UNLINKING'};}
  const auth=data(ctx.auth);need(!pr.c.used&&auth.appleLinkStatus==='LINKED','APPLE_LINK_STATE',409);
  await db.transact([sessionGuard(ctx),put(ak,ctx.auth,{...auth,appleLinkStatus:'UNLINKING'}),put(workKey('UNLINK',p),null,{playerId:p}),put(pr.key,pr.row,{...pr.c,used:true}),put(ok,null,{fingerprint:fp,result:{appleLinked:false,appleLinkStatus:'UNLINKING'},expiresAt:sec(now)+30*86400})]);
  try{return await finishUnlink(p,now);}catch{return {appleLinked:false,appleLinkStatus:'UNLINKING'};}
 }
 async function start(b,now){
  fields(b,['installationId','publicKey'],['installationId','publicKey']);need(id(b.installationId));
  const t=challenge('TRANSFER_VERIFY',{installationId:b.installationId,publicKey:publicKey(b.publicKey)},now);
  const appleNonce=random();
  await db.transact([put(transferKey(t.challengeId),null,{...t,appleNonce,state:'ISSUED'})]);
  return {transferId:t.challengeId,appleNonce,signingPayload:t.signingPayload,expiresAt:iso(t.expiresAt*1000)};
 }
 async function verifyTransfer(b,now){
  fields(b,['transferId','identityToken','authorizationCode','signature'],['transferId','identityToken','authorizationCode','signature']);
  need(id(b.transferId)&&signed(b.identityToken)&&signed(b.authorizationCode));
  const tk=transferKey(b.transferId),row=await db.get(tk),t=data(row);
  need(t&&t.expiresAt>sec(now)&&verify(t.context.publicKey,t.signingPayload,b.signature),'INVALID_PROOF',403);
  const fp=hash(b);if(t.state==='VERIFIED'){need(t.fingerprint===fp,'IDEMPOTENCY_CONFLICT',409);return t.result;}
  need(t.state==='ISSUED','INVALID_TRANSFER_STATE',409);
  const ex=await apple.exchange({identityToken:b.identityToken,authorizationCode:b.authorizationCode,nonce:t.appleNonce,operationId:b.transferId});
  need(typeof ex?.subject==='string'&&ex.subject.length>0,'INVALID_APPLE_IDENTITY',403);
  const lk=appleKey(ex.subject),l=await db.get(lk),p=data(l)?.playerId;
  need(p,'APPLE_NOT_LINKED',403);
  const ak=authKey(p),a=await db.get(ak),auth=data(a);
  need(A.active(auth)&&auth.appleLinkStatus==='LINKED'&&auth.appleLinkId===data(l).linkId&&hash(auth.publicKey)!==hash(t.context.publicKey),'TRANSFER_NOT_AVAILABLE',403);
  const [profile,sync]=await Promise.all([db.get(u(p,'PROFILE')),db.get(u(p,'SYNC'))]);
  const confirm=challenge('TRANSFER_COMPLETE',{transferId:b.transferId,playerId:p,oldGeneration:auth.deviceGeneration,newKey:t.context.publicKey,installationId:t.context.installationId,linkId:auth.appleLinkId},now);
  const result={transferId:b.transferId,playerName:data(profile).playerName,iconId:data(profile).iconId,lastSyncedAt:data(sync).lastSyncedAt,confirmationPayload:confirm.signingPayload,expiresAt:iso(confirm.expiresAt*1000)};
  await db.transact([check(ak,a),check(lk,l),put(tk,row,{...t,state:'VERIFIED',expiresAt:confirm.expiresAt,fingerprint:fp,confirmation:confirm,result}),transferRef(p,b.transferId)]);return result;
 }
 async function complete(b,op,now){
  fields(b,['transferId','signature'],['transferId','signature']);need(id(b.transferId)&&id(op));
  const tk=transferKey(b.transferId),row=await db.get(tk),t=data(row),c=t?.confirmation;
  need(c&&verify(t.context.publicKey,c.signingPayload,b.signature),'INVALID_PROOF',403);
  if(t.state==='COMPLETED'){need(t.operationId===op&&t.expiresAt>sec(now),'INVALID_TRANSFER_STATE',409);return t.finalResult;}
  if(t.state==='PROCESSING'){need(t.operationId===op,'IDEMPOTENCY_CONFLICT',409);return finishTransfer(b.transferId,now);}
  need(t.state==='VERIFIED'&&t.expiresAt>sec(now),'INVALID_TRANSFER_STATE',409);
  const p=c.context.playerId,ak=authKey(p),a=await db.get(ak),auth=data(a);
  need(A.active(auth)&&auth.deviceGeneration===c.context.oldGeneration&&auth.appleLinkStatus==='LINKED'&&auth.appleLinkId===c.context.linkId,'STALE_GENERATION',409);
  // New Cognito subject, not merely global sign-out: unbound old JWTs cannot bind to the new subject.
  const username='guest-'+uuid(),generation=auth.deviceGeneration+1;
  const {expiresAt,...pending}=t;
  const w=workKey('TRANSFER',b.transferId);
  await db.transact([put(ak,a,{...auth,accountState:'TRANSFERRING',deviceGeneration:generation,publicKey:t.context.publicKey,installationId:t.context.installationId}),put(tk,row,{...pending,state:'PROCESSING',operationId:op,newUsername:username}),put(w,null,{transferId:b.transferId})]);
  return finishTransfer(b.transferId,now);
 }
 async function username(auth){
  if(id(auth.authUsername))return auth.authUsername;
  const r=data(await db.get(A.registration(auth.registrationId)));
  need(r?.result?.playerId===auth.playerId&&id(r.result.authUsername),'IDENTITY_USERNAME_REQUIRED',503);
  return r.result.authUsername;
 }
 async function finishTransfer(tid,now){
  const tk=transferKey(tid),row=await db.get(tk),t=data(row);
  if(t?.state==='COMPLETED')return t.finalResult;
  need(t?.state==='PROCESSING','INVALID_TRANSFER_STATE',409);
  const p=t.confirmation.context.playerId,ak=authKey(p),a=await db.get(ak),auth=data(a);
  need(auth?.accountState==='TRANSFERRING'&&auth.deviceGeneration===t.confirmation.context.oldGeneration+1,'STALE_GENERATION',409);
  try{
   const newSub=await identity.ensureGuest(t.newUsername);need(id(newSub)&&newSub!==auth.cognitoSub,'IDENTITY_UNAVAILABLE',503);
   await identity.removeSubject(auth.cognitoSub,await username(auth));
   const oldLookup=A.lookup(auth.cognitoSub),old=await db.get(oldLookup),w=workKey('TRANSFER',tid),wr=await db.get(w);
   const result={playerId:p,authUsername:t.newUsername,deviceGeneration:auth.deviceGeneration,transferStatus:'COMPLETED'};
   await db.transact([put(ak,a,{...auth,accountState:'ACTIVE',cognitoSub:newSub,authUsername:t.newUsername}),put(A.lookup(newSub),null,{playerId:p}),...(old?[del(oldLookup,old)]:[]),put(tk,row,{...t,state:'COMPLETED',finalResult:result,expiresAt:sec(now)+7*86400}),del(w,wr)]);
   return result;
  }catch{return {transferStatus:'PROCESSING'};}
 }
 async function requestDeletion(ctx,b,op,h,now){
  fields(b,['confirmed','receiptBinding'],['confirmed','receiptBinding']);need(b.confirmed===true&&hex(b.receiptBinding)&&/^[A-Za-z0-9_-]{32,100}$/.test(op));
  const p=ctx.playerId,ak=authKey(p),dk=deletionKey(op),pr=await proof(ctx,'ACCOUNT_DELETE',op,hash(b),h,now);
  if(erasure.ready)await erasure.ready(p,data(ctx.auth));
  need(!pr.c.used&&data(ctx.auth).appleLinkStatus!=='UNLINKING','ACCOUNT_BUSY',409);
  await db.transact([sessionGuard(ctx),put(ak,ctx.auth,{...data(ctx.auth),accountState:'DELETING'}),put(dk,null,{playerId:p,receiptBinding:b.receiptBinding,state:'PROCESSING'}),put(workKey('DELETE',op),null,{deletionId:op}),put(pr.key,pr.row,{...pr.c,used:true})]);
  return {deletionId:op,deletionStatus:'PROCESSING'};
 }
 async function finishDeletion(did,now){
  const dk=deletionKey(did);let row=await db.get(dk),d=data(row);
  if(d?.state==='COMPLETED')return;
  need(d?.state==='PROCESSING','INVALID_DELETION_STATE',409);
  const p=d.playerId,ak=authKey(p),a=await db.get(ak),auth=data(a);
  need(auth?.accountState==='DELETING','ACCOUNT_WORK_MISSING',503);
  // Independent durable exclusion record before irreversible steps. Adapter owns backup isolation,
  // complete key enumeration (including rank refs, purchases, registration and challenges), and verification.
  await tombstones.record(p,sec(now)+42*86400);
  if(!d.externalComplete){
   if(auth.appleToken)await apple.revoke(await vault.decrypt(auth.appleToken,{playerId:p,linkId:auth.appleLinkId}));
   await identity.removeSubject(auth.cognitoSub,await username(auth));
   await db.transact([check(ak,a),put(dk,row,{...d,externalComplete:true})]);
   row=await db.get(dk);d=data(row);
  }
  const complete=await erasure.purge(p,auth,{preservePurchaseRecords:true});
  if(complete===false)return;
  await tombstones.record(p,sec(now)+42*86400);
  need(await erasure.verify(p,auth),'DELETION_VERIFICATION_REQUIRED',503);
  const lookup=A.lookup(auth.cognitoSub),l=await db.get(lookup),lk=auth.appleLookup?k('users',auth.appleLookup,'LINK'):null,al=lk?await db.get(lk):null;
  const w=workKey('DELETE',did),wr=await db.get(w),token=typeof auth.appAccountToken==='string'?purchaseTokenKey(auth.appAccountToken):null,tokenRow=token?await db.get(token):null;
  if(tokenRow)need(data(tokenRow).playerId===p,'ERASURE_REFERENCE_CORRUPT',503);
  await db.transact([del(ak,a),...(tokenRow?[del(token,tokenRow)]:[]),...(l?[del(lookup,l)]:[]),...(al&&data(al).playerId===p?[del(lk,al)]:[]),put(dk,row,{receiptBinding:d.receiptBinding,state:'COMPLETED',completedAt:iso(now),expiresAt:sec(now)+7*86400}),del(w,wr)]);
 }
 async function status(did,h,now){
  const receipt=h['x-oso-deletion-receipt'];need(id(did)&&secret(receipt),'INVALID_PROOF',403);
  const d=data(await db.get(deletionKey(did)));need(d&&same(d.receiptBinding,hash(receipt))&&(!d.expiresAt||d.expiresAt>sec(now)),'INVALID_PROOF',403);
  return {deletionId:did,deletionStatus:d.state,completedAt:d.completedAt??null};
 }
 async function notify(payload,now){
  const e=await apple.notification(payload);
  need(typeof e?.subject==='string'&&Number.isSafeInteger(e.eventTime)&&e.eventTime<=sec(now)+60&&typeof e.eventId==='string'&&e.eventId.length>0&&['consent-revoked','account-deleted','email-disabled','email-enabled'].includes(e.type),'INVALID_APPLE_NOTIFICATION',403);
  if(['email-disabled','email-enabled'].includes(e.type))return; // no email data is collected
  const marker=k('users','APPLE_AUTH_EVENT#'+hash(e.eventId),'STATE');
  if(await db.get(marker))return;
  const lk=appleKey(e.subject),l=await db.get(lk);if(!l)return;
  const p=data(l).playerId,ak=authKey(p),a=await db.get(ak),auth=data(a);
  if(!['ACTIVE','TRANSFERRING'].includes(auth?.accountState)||auth.appleLinkStatus!=='LINKED'||auth.appleLinkId!==data(l).linkId||e.eventTime<auth.appleLinkedAt)return;
  const {appleLookup,appleLinkId,appleToken,appleLinkedAt,...rest}=auth;
  await db.transact([put(ak,a,{...rest,appleLinkStatus:'UNLINKED'}),del(lk,l),put(marker,null,{expiresAt:sec(now)+7*86400})]);
 }
 async function runWork(now,{shouldStop=()=>false}={}){
  // Known work partitions, never table Scan. Pending work has no TTL.
  const result={processed:0,failures:0,pending:0};
  for(const kind of ['UNLINK','TRANSFER','DELETE']){
   const pk='ACCOUNT_WORK#'+kind;
   let cursor=null;
   do{
    if(shouldStop())return result;
    const page=db.page?await db.page('users',pk,'',{cursor,limit:25}):{items:await db.list('users',pk,'',{max:1000}),cursor:null};
    cursor=page.cursor;
    for(const row of page.items){
     if(shouldStop())return result;
     try{
      if(kind==='UNLINK')await finishUnlink(row.sk,now);
      else if(kind==='TRANSFER')await finishTransfer(row.sk,now);
      else await finishDeletion(row.sk,now);
      result.processed++;
      if(await db.get(workKey(kind,row.sk)))result.pending++;
     }catch{result.failures++;/* work remains durable, no secrets in logs */}
    }
   }while(cursor);
  }
  return result;
 }
 return {issue,link,unlink,start,verifyTransfer,complete,requestDeletion,status,notify,runWork};
}
module.exports={createAccounts,issueAccountChallenge,appleKey,transferKey,deletionKey,linkSigningPayload};
