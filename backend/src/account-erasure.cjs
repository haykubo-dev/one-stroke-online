'use strict';
const {need,k,u,data,check,del,put,int,pid,hash}=require('./core.cjs');
const {refKey,purchaseTokenKey}=require('./account-refs.cjs');
const {registration}=require('./auth.cjs');
const {DIFFICULTIES}=require('./contract.cjs');
const tour=x=>typeof x==='string'&&/^(DAILY#\d{4}-\d{2}-\d{2}|RANKING#\d{4}-\d{2})$/.test(x);
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const protectedKey=p=>u(p,'AUTH');
function createAccountErasure(db,{maxSteps=12,shouldStop=()=>false,clock=Date.now}={}){
 async function ready(p,auth){
  need(pid(p)&&auth?.playerId===p&&auth.erasureIndexVersion===2&&validId(auth.authUsername)&&validId(auth.registrationId)&&typeof auth.appAccountToken==='string','ERASURE_INDEX_REVIEW_REQUIRED',503);
  need(data(await db.get(purchaseTokenKey(auth.appAccountToken)))?.playerId===p,'ERASURE_INDEX_REVIEW_REQUIRED',503);
 }
 async function page(table,pk,prefix,limit=20){
  if(db.page)return (await db.page(table,pk,prefix,{limit})).items;
  return (await db.list(table,pk,prefix,{max:1000})).slice(0,limit);
 }
 async function guard(p){const a=await db.get(protectedKey(p));need(data(a)?.accountState==='DELETING','INVALID_DELETION_STATE',409);return check(protectedKey(p),a);}
 async function remove(p,rows,table){if(!rows.length)return false;await db.transact([await guard(p),...rows.map(r=>del(k(table,r.pk,r.sk),r))]);return true;}
 async function one(p,target){
  const row=await db.get(target);if(!row)return false;
  await db.transact([await guard(p),del(target,row)]);return true;
 }
 async function removeRef(p,r){await db.transact([await guard(p),del(u(p,r.sk),r)]);}
 async function removeRefTarget(p,r){
  const {kind,target:t}=data(r)||{};
  need(t&&r.sk===refKey(p,kind,t).sk,'ERASURE_REFERENCE_CORRUPT',503);
  if(kind==='CHALLENGE'||kind==='TRANSFER'){
   const prefix=kind==='CHALLENGE'?'CHALLENGE#':'TRANSFER#';
   need(t.table==='users'&&t.sk==='STATE'&&t.pk.startsWith(prefix)&&validId(t.pk.slice(prefix.length)),'ERASURE_REFERENCE_CORRUPT',503);
   const cid=t.pk.slice(prefix.length);
   // Journal reservation is conditioned with the current auth for link, and CAS prevents a
   // previously reserved exchange from re-creating the row after this delete.
   if(await one(p,k('users','APPLE_EXCHANGE#'+hash(cid),'STATE')))return;
   if(await one(p,t))return;
  }else if(kind==='PLAY'){
   need(t.table==='rankings'&&tour(t.pk)&&t.sk.startsWith('PLAY#')&&validId(t.sk.slice(5)),'ERASURE_REFERENCE_CORRUPT',503);
   const play=await db.get(t);if(play)need(data(play).playerId===p,'ERASURE_REFERENCE_CORRUPT',503);
   if(await remove(p,await page('rankings',t.pk,'PROOF#'+t.sk.slice(5)+'#'),'rankings'))return;
   if(await one(p,t))return;
  }else if(kind==='RANK'){
   need(t.table==='rankings'&&tour(t.pk)&&t.sk==='ENTRY#'+p,'ERASURE_REFERENCE_CORRUPT',503);
   const infoKey=k('rankings',t.pk,'INFO'),info=await db.get(infoKey),entry=await db.get(t);
   if(entry){
    need(data(entry).playerId===p&&DIFFICULTIES.includes(data(entry).difficulty)&&info,'ERASURE_REFERENCE_CORRUPT',503);
    if(data(info).state==='SETTLING')return false; // never change a frozen cohort; settlement skips DELETING accounts
    const actions=[await guard(p),check(infoKey,info),del(t,entry)];
    if(data(info).state==='OPEN'){
     const ck=k('rankings',t.pk,'COURSE#'+data(entry).difficulty),course=await db.get(ck),c=data(course);
     need(int(c?.activeParticipantCount)&&c.activeParticipantCount>0&&int(c.rankedCount)&&c.rankedCount>=(data(entry).best?1:0),'CORRUPT_COURSE',503);
     actions.push(put(ck,course,{...c,activeParticipantCount:c.activeParticipantCount-1,rankedCount:c.rankedCount-(data(entry).best?1:0)}));
    }else need(data(info).state==='CLOSED','ERASURE_RANK_STATE',503);
    await db.transact(actions);return;
   }
   for(const prefix of ['OP#ENTRY#','OP#PLAY#','OP#RESULT#'])if(await remove(p,await page('rankings',t.pk,prefix+p+'#'),'rankings'))return;
  }else if(kind==='PURCHASE'){
   need(t.table==='users'&&/^PURCHASE#APPLE#\d{1,32}$/.test(t.pk)&&t.sk==='OWNER','ERASURE_REFERENCE_CORRUPT',503);
   const row=await db.get(t),o=data(row);
   if(o&&!o.retired){
    need(o.playerId===p&&o.transactionId===t.pk.slice('PURCHASE#APPLE#'.length)&&typeof o.granted==='boolean','ERASURE_PURCHASE_REVIEW',503);
    // Keep transaction facts and consumed marker until retention policy is approved.
    // Drop playerId and appAccountToken, never regrant a retired purchase.
    const next={retired:true,transactionId:o.transactionId,originalTransactionId:o.originalTransactionId,productId:o.productId,purchaseDate:o.purchaseDate,signedDate:o.signedDate,revoked:o.revoked,granted:o.granted,retiredAt:new Date(clock()).toISOString()};
    await db.transact([await guard(p),put(t,row,next),del(u(p,r.sk),r)]);return;
   }
  }else need(false,'ERASURE_REFERENCE_CORRUPT',503);
  await removeRef(p,r);
 }
 async function purge(p,auth,{preservePurchaseRecords}={}){
  await ready(p,auth);need(preservePurchaseRecords===true,'PURCHASE_RETENTION_REVIEW',503);
  // Repeated bounded work. Reference is deleted only after target(s) are removed.
  for(let i=0;i<maxSteps&&!shouldStop();i++){
   let ref=null;
   for(const kind of ['PLAY','RANK','CHALLENGE','TRANSFER','PURCHASE']){
    ref=(await page('users','USER#'+p,'ERASE#'+kind+'#',1))[0];
    if(ref)break;
   }
   if(ref){if(await removeRefTarget(p,ref)===false)return false;continue;}
   // Unknown reference kind must fail closed, never silently remove it with generic rows.
   need(!(await page('users','USER#'+p,'ERASE#',1)).length,'ERASURE_REFERENCE_CORRUPT',503);
   if(await one(p,registration(auth.registrationId)))continue;
   if(await remove(p,await page('rankings','CURSOR#'+p,''),'rankings'))continue;
   const rows=(await page('users','USER#'+p,'')).filter(r=>r.sk!=='AUTH');
   if(await remove(p,rows,'users'))continue;
   return true;
  }
  return false;
 }
 async function verify(p,auth){
  await ready(p,auth);
  const rows=await page('users','USER#'+p,'',2);
  return rows.length===1&&rows[0].sk==='AUTH'&&data(rows[0])?.accountState==='DELETING'&&!await db.get(registration(auth.registrationId))&&!(await page('rankings','CURSOR#'+p,'',1)).length;
 }
 return {ready,purge,verify};
}
module.exports={createAccountErasure};
