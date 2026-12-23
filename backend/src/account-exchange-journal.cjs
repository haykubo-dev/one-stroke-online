'use strict';
const {need,k,hash,sec,put,data}=require('./core.cjs');
// A single authorization code is exchanged at most once per durable operation.
// A lost upstream response is intentionally not guessed; operator/re-auth recovery is required.
function createExchangeJournal(db,vault,clock=Date.now){
 return {
  async run(operationId,context,exchange,guard=[]){
   const key=k('users','APPLE_EXCHANGE#'+hash(operationId),'STATE'),fingerprint=hash(context),binding={linkId:'exchange-'+hash(operationId)},now=sec(clock());
   const row=await db.get(key),d=data(row);
   if(row){
    need(d.fingerprint===fingerprint,'IDEMPOTENCY_CONFLICT',409);
    need(d.state==='COMPLETE'&&d.expiresAt>now,'APPLE_EXCHANGE_REAUTH_REQUIRED',503);
    return {subject:context.subject,revocationToken:await vault.decrypt(d.encrypted,binding)};
   }
   // Reservation before external call. TTL is cleanup, not authorization.
   await db.transact([...guard,put(key,null,{state:'EXCHANGING',fingerprint,expiresAt:now+600})]);
   const result=await exchange();
   need(result.subject===context.subject&&typeof result.revocationToken==='string','INVALID_APPLE_IDENTITY',403);
   const encrypted=await vault.encrypt(result.revocationToken,binding),reserved=await db.get(key);
   need(data(reserved)?.state==='EXCHANGING'&&data(reserved).fingerprint===fingerprint,'APPLE_EXCHANGE_REAUTH_REQUIRED',503);
   await db.transact([put(key,reserved,{state:'COMPLETE',fingerprint,encrypted,expiresAt:sec(clock())+600})]);
   return result;
  }
 };
}
module.exports={createExchangeJournal};
