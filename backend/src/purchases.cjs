'use strict';
// Only an injected trusted verifier may supply transaction facts. Never accept client amounts.
const {need,fields,id,int,k,u,data,put,check,retry,hash,iso}=require('./core.cjs');
const {guards}=require('./auth.cjs');
const {ensureReference,purchaseTokenKey}=require('./account-refs.cjs');
const PRODUCTS=Object.freeze(Object.fromEntries(Object.entries(require('./contract.cjs').PRODUCTS).map(([id,p])=>[id,p.lux])));
const ownerKey=tx=>k('users','PURCHASE#APPLE#'+tx,'OWNER');
const txnId=x=>typeof x==='string'&&/^\d{1,32}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const jws=x=>typeof x==='string'&&x.length<=30000&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
function facts(t){
 need(t&&txnId(t.transactionId)&&txnId(t.originalTransactionId)&&Object.hasOwn(PRODUCTS,t.productId)&&t.quantity===1&&uuid(t.appAccountToken)&&t.environment==='Sandbox'&&t.bundleId==='com.onestrokeonline.game'&&int(t.purchaseDate)&&int(t.signedDate)&&['Consumable','Non-Consumable'].includes(t.type)&&t.type===(PRODUCTS[t.productId]?'Consumable':'Non-Consumable')&&t.inAppOwnershipType==='PURCHASED','INVALID_APPLE_TRANSACTION',403);
 // Partial refund rules are not enabled. 100000 is 100% in Apple's millipercent representation.
 need(t.revocationPercentage==null||t.revocationPercentage===100000||(t.revocationPercentage===0&&t.revocationDate==null),'APPLE_PARTIAL_REFUND_REVIEW',503);
 need(t.revocationDate==null||int(t.revocationDate),'INVALID_APPLE_TRANSACTION',403);
 return {transactionId:t.transactionId,originalTransactionId:t.originalTransactionId,productId:t.productId,appAccountToken:t.appAccountToken.toLowerCase(),purchaseDate:t.purchaseDate,signedDate:t.signedDate,revoked:t.revocationDate!=null};
}
const immutable=t=>[t.transactionId,t.originalTransactionId,t.productId,t.appAccountToken,t.purchaseDate];
function match(a,b){need(hash(immutable(a))===hash(immutable(b)),'APPLE_TRANSACTION_MISMATCH',403);}
function stateRows(w,e){
 const wallet=structuredClone(data(w)),ent=structuredClone(data(e));
 need(wallet&&int(wallet.luxBalance)&&int(wallet.earnedLux)&&wallet.earnedLux<=wallet.luxBalance&&int(wallet.version)&&ent&&typeof ent.adRemoval==='boolean'&&int(ent.version),'CORRUPT_STATE',500);
 return {wallet,ent};
}
function setAd(ent,tx,active){
 // Do not overwrite a legacy or imported entitlement with unknown provenance.
 need(!ent.adRemoval||Array.isArray(ent.adTransactions),'AD_ENTITLEMENT_REVIEW',503);
 const ids=new Set(ent.adTransactions??[]);if(active)ids.add(tx);else ids.delete(tx);
 need(ids.size<=1000,'AD_ENTITLEMENT_REVIEW',503);
 ent.adTransactions=[...ids].sort();ent.adRemoval=ids.size>0;ent.version++;
}
const response=(t,w,e)=>({transactionId:t.transactionId,productId:t.productId,grantedAssets:PRODUCTS[t.productId]?[{type:'LUX',amount:PRODUCTS[t.productId]}]:[{type:'AD_REMOVAL',amount:1}],wallet:{luxBalance:w.luxBalance,version:w.version},entitlements:{adRemoval:e.adRemoval,version:e.version}});
async function purchase(db,ctx,op,b,now,verifier){
 fields(b,['transactionId','signedTransaction','purpose'],['transactionId','signedTransaction']);
 need(id(op)&&txnId(b.transactionId)&&jws(b.signedTransaction)&&[undefined,'PURCHASE','RESTORE_ENTITLEMENT'].includes(b.purpose));
 const proof=facts(await verifier.transaction(b.signedTransaction));need(proof.transactionId===b.transactionId&&proof.appAccountToken===data(ctx.auth)?.appAccountToken?.toLowerCase(),'PURCHASE_OWNER_MISMATCH',403);
 need(b.purpose!=='RESTORE_ENTITLEMENT'||proof.productId==='remove_ads','INVALID_RESTORE');
 const p=ctx.playerId,ok=ownerKey(proof.transactionId),wk=u(p,'WALLET'),ek=u(p,'ENTITLEMENTS'),tk=u(p,'TX#PURCHASE_OP#'+op),lk=u(p,'LUX_LOT#APPLE#'+proof.transactionId);
 const fp=hash([ctx.deviceGeneration,proof.transactionId,proof.productId,b.purpose??'PURCHASE']);
 return retry(async()=>{
  const [o,w,e,t,l]=await Promise.all([ok,wk,ek,tk,lk].map(key=>db.get(key)));
  const latest=facts(await verifier.latest(proof.transactionId));match(proof,latest);
  if(t)need(data(t).fingerprint===fp,'IDEMPOTENCY_CONFLICT',409);
  const prev=data(o);if(prev){need(!prev.retired,'PURCHASE_OWNER_MISMATCH',403);match(prev,latest);need(!prev.playerId||prev.playerId===p,'PURCHASE_OWNER_MISMATCH',403);need(latest.signedDate>=prev.signedDate&&(latest.signedDate!==prev.signedDate||latest.revoked===prev.revoked),'APPLE_STATE_STALE',503);}
  need(!latest.revoked&&(!prev?.granted||!prev.revoked),'PURCHASE_REVOKED',409);
  const {wallet,ent}=stateRows(w,e),actions=[...guards(ctx),await ensureReference(db,p,'PURCHASE',ok)],amount=PRODUCTS[latest.productId];
  if(!prev?.granted){
   if(amount){need(!l&&int(wallet.luxBalance+amount),'LEDGER_INCONSISTENT',500);wallet.luxBalance+=amount;wallet.version++;actions.push(put(wk,w,wallet),check(ek,e),put(lk,null,{transactionId:latest.transactionId,state:'ACTIVE',remaining:amount,issuedAt:latest.purchaseDate}));}
   else{setAd(ent,latest.transactionId,true);actions.push(put(ek,e,ent),check(wk,w));}
   actions.push(put(ok,o,{...latest,playerId:p,granted:true,recovered:0,updatedAt:iso(now)}));
  }else{actions.push(check(ok,o),check(wk,w),check(ek,e));}
  if(!t)actions.push(put(tk,null,{fingerprint:fp,transactionId:latest.transactionId,productId:latest.productId,createdAt:iso(now)}));else actions.push(check(tk,t));
  await db.transact(actions);return response(latest,wallet,ent);
 });
}
async function notification(db,n,verifier,now,{indexedAccounts=false}={}){
 need(n&&uuid(n.notificationUUID)&&typeof n.notificationType==='string','INVALID_APPLE_NOTIFICATION',403);
 const nk=k('users','APPLE_NOTIFICATION#'+n.notificationUUID.toLowerCase(),'EVENT');
 const changing=['REFUND','REFUND_REVERSED','REVOKE'].includes(n.notificationType);
 return retry(async()=>{
  const old=await db.get(nk);if(old)return;
  const marker={type:n.notificationType,processedAt:iso(now)};
  if(!changing){await db.transact([put(nk,null,{...marker,disposition:['TEST','REFUND_DECLINED'].includes(n.notificationType)?'NO_ASSET_CHANGE':'MANUAL_REVIEW'})]);return;}
  const proof=facts(await verifier.transaction(n.signedTransaction));const ok=ownerKey(proof.transactionId),o=await db.get(ok),prev=data(o);
  const latest=facts(await verifier.latest(proof.transactionId));match(proof,latest);
  if(prev?.retired){
   need(prev.transactionId===latest.transactionId&&prev.originalTransactionId===latest.originalTransactionId&&prev.productId===latest.productId&&prev.purchaseDate===latest.purchaseDate,'APPLE_TRANSACTION_MISMATCH',403);
   need(latest.signedDate>=prev.signedDate&&(latest.signedDate!==prev.signedDate||latest.revoked===prev.revoked),'APPLE_STATE_STALE',503);
   await db.transact([put(ok,o,{...prev,signedDate:latest.signedDate,revoked:latest.revoked,updatedAt:iso(now)}),put(nk,null,{...marker,transactionId:latest.transactionId,disposition:'RETIRED_ACCOUNT'})]);return;
  }
  if(prev){match(prev,latest);need(latest.signedDate>=prev.signedDate&&(latest.signedDate!==prev.signedDate||latest.revoked===prev.revoked),'APPLE_STATE_STALE',503);}
  // After the maintenance/index gate, a late notification cannot retain a player
  // token on a new unowned row or recreate a deleted account.
  let owner=prev?.playerId??null,ownerAuth=null,tokenKey=null,tokenRow=null;
  if(indexedAccounts){
   tokenKey=purchaseTokenKey(latest.appAccountToken);tokenRow=await db.get(tokenKey);
   if(tokenRow){
    owner=data(tokenRow).playerId;need(typeof owner==='string'&&(!prev?.playerId||prev.playerId===owner),'APPLE_ACCOUNT_REVIEW',503);
    ownerAuth=await db.get(u(owner,'AUTH'));need(data(ownerAuth)?.appAccountToken?.toLowerCase()===latest.appAccountToken,'APPLE_ACCOUNT_REVIEW',503);
    need(['ACTIVE','DELETING'].includes(data(ownerAuth).accountState),'APPLE_ACCOUNT_REVIEW',503);
   }else need(!prev?.playerId,'APPLE_ACCOUNT_REVIEW',503);
   if(!tokenRow||data(ownerAuth).accountState==='DELETING'){
    const {appAccountToken:ignored,...facts}=latest;
    await db.transact([check(tokenKey,tokenRow),...(ownerAuth?[check(u(owner,'AUTH'),ownerAuth)]:[]),put(ok,o,{...facts,retired:true,granted:prev?.granted??false,retiredAt:iso(now)}),put(nk,null,{...marker,transactionId:latest.transactionId,disposition:'RETIRED_ACCOUNT'})]);return;
   }
  }
  const next={...latest,playerId:owner,granted:prev?.granted??false,recovered:prev?.recovered??0,updatedAt:iso(now)};
  const actions=[put(ok,o,next),put(nk,null,{...marker,transactionId:latest.transactionId,disposition:'RECONCILED'})];
  if(indexedAccounts)actions.push(check(tokenKey,tokenRow),check(u(owner,'AUTH'),ownerAuth),await ensureReference(db,owner,'PURCHASE',ok));
  if(prev?.granted&&prev.revoked!==latest.revoked){
   const p=prev.playerId,ak=u(p,'AUTH'),wk=u(p,'WALLET'),ek=u(p,'ENTITLEMENTS'),lk=u(p,'LUX_LOT#APPLE#'+latest.transactionId);
   const [a,w,e,l]=await Promise.all([ak,wk,ek,lk].map(key=>db.get(key)));
   // A deleted/non-active user must never be re-created by a late store event.
   need(data(a)?.accountState==='ACTIVE'&&data(a)?.appAccountToken?.toLowerCase()===latest.appAccountToken,'APPLE_ACCOUNT_REVIEW',503);
   const {wallet,ent}=stateRows(w,e);if(indexedAccounts)need(a?.version===ownerAuth?.version,'CAS_CONFLICT',409);else actions.push(check(ak,a));
   const amount=PRODUCTS[latest.productId];
   if(amount){
    const lot=data(l);need(lot&&lot.transactionId===latest.transactionId&&int(lot.remaining,amount)&&int(next.recovered,amount),'LEDGER_INCONSISTENT',500);
    if(latest.revoked){need(lot.state==='ACTIVE'&&wallet.luxBalance-wallet.earnedLux>=lot.remaining,'LEDGER_INCONSISTENT',500);next.recovered=lot.remaining;wallet.luxBalance-=lot.remaining;actions.push(put(lk,l,{...lot,state:'REFUNDED',remaining:0}));}
    else{need(lot.state==='REFUNDED'&&lot.remaining===0&&int(wallet.luxBalance+next.recovered),'LEDGER_INCONSISTENT',500);wallet.luxBalance+=next.recovered;actions.push(put(lk,l,{...lot,state:'ACTIVE',remaining:next.recovered}));next.recovered=0;}
    wallet.version++;actions.push(put(wk,w,wallet),check(ek,e));
   }else{setAd(ent,latest.transactionId,!latest.revoked);actions.push(put(ek,e,ent),check(wk,w));}
   actions[0]=put(ok,o,next);
  }
  await db.transact(actions);
 });
}
module.exports={purchase,notification,facts,PRODUCTS,ownerKey,jws};
