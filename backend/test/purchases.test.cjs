'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {MemoryStore}=require('./memory.cjs');
const {purchase,notification,ownerKey}=require('../src/purchases.cjs');
const {createNotificationHandler}=require('../src/apple-notifications.cjs');
const {createHandler}=require('../src/api.cjs');
const {redeem}=require('../src/ledger.cjs');
const {u,k,put,data,Failure}=require('../src/core.cjs');
const now=1766480400000,token='a1234567-1234-1234-1234-123456789abc',foreign='b1234567-1234-1234-1234-123456789abc';
const player='abc123def456',other='xyz123def456';
function tx(id='10001',productId='lux_pack_100',over={}){return {transactionId:id,originalTransactionId:id,productId,quantity:1,appAccountToken:token,environment:'Sandbox',bundleId:'com.onestrokeonline.game',purchaseDate:now,signedDate:now,type:productId==='remove_ads'?'Non-Consumable':'Consumable',inAppOwnershipType:'PURCHASED',...over};}
async function setup(){
 const db=new MemoryStore();let signed=tx(),latest=signed,verificationFails=false,notificationType='REFUND',uuid=crypto.randomUUID();
 async function seed(p,t){const auth=u(p,'AUTH'),session=u(p,'AUTH#SESSION#origin');await db.transact([put(auth,null,{playerId:p,accountState:'ACTIVE',deviceGeneration:1,appAccountToken:t,cognitoSub:p}),put(session,null,{deviceGeneration:1,validUntil:now/1000+100}),put(k('users','AUTH#'+p,'LINK'),null,{playerId:p}),put(u(p,'WALLET'),null,{luxBalance:20,earnedLux:20,version:1}),put(u(p,'ENTITLEMENTS'),null,{adRemoval:false,version:0}),put(u(p,'INVENTORY#PAID'),null,{version:0,items:{HINT:{serverBalance:0,confirmedUsedTotal:0},UNDO:{serverBalance:0,confirmedUsedTotal:0}}}),put(u(p,'REWARD_STATE'),null,{version:0})]);return {playerId:p,deviceGeneration:1,auth:await db.get(auth),session:await db.get(session),claims:{origin_jti:'origin'}};}
 const ctx=await seed(player,token),ctx2=await seed(other,foreign);
 const verifier={transaction:async()=>{if(verificationFails)throw new Failure('APPLE_VERIFICATION_FAILED',403);return signed;},latest:async()=>latest,notification:async()=>({notificationUUID:uuid,notificationType,signedTransaction:'a.b.c'})};
 const buy=(op='op',c=ctx,b={transactionId:signed.transactionId,signedTransaction:'a.b.c'})=>purchase(db,c,op,b,now,verifier);
 const notify=(type='REFUND',eventId=crypto.randomUUID())=>notification(db,{notificationUUID:eventId,notificationType:type,signedTransaction:'a.b.c'},verifier,now);
 return {db,ctx,ctx2,verifier,buy,notify,set:(a,b=a)=>{signed=a;latest=b;},fail:()=>verificationFails=true,notification:(type,id)=>{notificationType=type;uuid=id;},wallet:async(p=player)=>data(await db.get(u(p,'WALLET'))),ent:async()=>data(await db.get(u(player,'ENTITLEMENTS')))};
}
test('purchase uses formal product, grants exactly once across concurrent retries and operation IDs',async()=>{
 const e=await setup();await Promise.all([e.buy('a'),e.buy('b'),e.buy('a')]);assert.equal((await e.wallet()).luxBalance,120);assert.equal((await e.wallet()).earnedLux,20);assert.equal(data(await e.db.get(ownerKey('10001'))).playerId,player);
 const result=await e.buy('another');assert.equal(result.wallet.luxBalance,120);assert.equal(result.grantedAssets[0].amount,100);
 e.set(tx('10002'));await assert.rejects(e.buy('a'),{code:'IDEMPOTENCY_CONFLICT'});
 await assert.rejects(e.buy('new',e.ctx2),{code:'PURCHASE_OWNER_MISMATCH'});assert.equal((await e.wallet(other)).luxBalance,20);
});
test('invalid Apple proof, environment, quantity, bundle, product, account, mismatched latest and partial refund fail closed',async()=>{
 const e=await setup();
 for(const patch of [{quantity:2},{environment:'Production'},{bundleId:'bad'},{productId:'unknown'},{appAccountToken:foreign},{inAppOwnershipType:'FAMILY_SHARED'},{revocationPercentage:50000},{revocationDate:now}]){
  e.set(tx('10001','lux_pack_100',patch));await assert.rejects(e.buy());
 }
 e.set(tx(),tx('20000'));await assert.rejects(e.buy(),{code:'APPLE_TRANSACTION_MISMATCH'});
 e.set(tx());await assert.rejects(e.buy('x',e.ctx,{transactionId:'10001',signedTransaction:'a.b.c',amount:100000}));e.fail();await assert.rejects(e.buy());
 assert.equal((await e.wallet()).luxBalance,20);assert.equal(await e.db.get(ownerKey('10001')),null);
});
test('refund recovers only unused purchased lot; duplicate notification and reversal restore exactly recovered amount',async()=>{
 const e=await setup();await e.buy();
 // Spend earned 20 + paid 10.
 for(let i=0;i<3;i++)await redeem(e.db,e.ctx,'redeem'+i,{offerId:'hint_1',quantity:1,expectedLuxCost:10},now);
 assert.equal((await e.wallet()).luxBalance,90);
 const returned=tx('10001','lux_pack_100',{revocationDate:now+100,signedDate:now+100,revocationPercentage:100000});
 e.set(returned);const n=crypto.randomUUID();await Promise.all([e.notify('REFUND',n),e.notify('REFUND',n)]);await e.notify('REFUND');
 assert.equal((await e.wallet()).luxBalance,0);assert.equal(data(await e.db.get(ownerKey('10001'))).recovered,90);
 const reversal=tx('10001','lux_pack_100',{signedDate:now+200});e.set(returned,reversal);
 await e.notify('REFUND_REVERSED');await e.notify('REFUND');assert.equal((await e.wallet()).luxBalance,90);
 assert.equal((await e.buy('new')).wallet.luxBalance,90);assert.equal((await e.wallet()).earnedLux,0);
});
test('notification before purchase never grants; latest state handles delayed refund after reversal',async()=>{
 const e=await setup(),r=tx('10001','lux_pack_100',{signedDate:now+1,revocationDate:now+1});
 e.set(r);await e.notify();await assert.rejects(e.buy(),{code:'PURCHASE_REVOKED'});assert.equal((await e.wallet()).luxBalance,20);
 const active=tx('10001','lux_pack_100',{signedDate:now+2});e.set(r,active);await e.notify('REFUND_REVERSED');await e.notify('REFUND');assert.equal((await e.wallet()).luxBalance,20);
 e.set(active);await e.buy();assert.equal((await e.wallet()).luxBalance,120);
 e.set(r);await assert.rejects(e.notify(),{code:'APPLE_STATE_STALE'});assert.equal((await e.wallet()).luxBalance,120);
});
test('ad removal tracks independent rights, refund does not revoke another purchase',async()=>{
 const e=await setup();e.set(tx('10001','remove_ads'));await e.buy('1');e.set(tx('10002','remove_ads'));await e.buy('2');assert.equal((await e.ent()).adRemoval,true);
 e.set(tx('10001','remove_ads',{revocationDate:now+1,signedDate:now+1}));await e.notify();assert.deepEqual((await e.ent()).adTransactions,['10002']);
 e.set(tx('10002','remove_ads',{revocationDate:now+2,signedDate:now+2}));await e.notify();assert.equal((await e.ent()).adRemoval,false);
 e.set(tx('10001','remove_ads',{signedDate:now+3}));await e.notify('REFUND_REVERSED');assert.equal((await e.ent()).adRemoval,true);assert.equal((await e.wallet()).luxBalance,20);
});
test('external Apple endpoint validates input, verifies notification before durable ACK; test/consumption events never grant',async()=>{
 const e=await setup(),handle=createNotificationHandler(e.db,e.verifier,()=>now),event={routeKey:'POST /integrations/apple/store-notifications',headers:{'Content-Type':'application/json'},body:JSON.stringify({signedPayload:'a.b.c'})};
 assert.equal((await handle({...event,body:'{}'})).statusCode,400);
 for(const type of ['TEST','CONSUMPTION_REQUEST','REFUND_DECLINED']){e.notification(type,crypto.randomUUID());assert.equal((await handle(event)).statusCode,200);}
 assert.equal((await e.wallet()).luxBalance,20);
 e.notification('REFUND',crypto.randomUUID());e.fail();assert.equal((await handle(event)).statusCode,403);
});
test('API No23 default closed, requires bound authentication and idempotency when enabled',async()=>{
 const e=await setup(),config={issuer:'issuer',clientId:'client'},claims={iss:'issuer',client_id:'client',token_use:'access',sub:player,origin_jti:'origin',jti:'j',exp:now/1000+100,iat:now/1000};
 const make=purchases=>createHandler({db:e.db,identity:{},config,clock:()=>now,rate:async()=>{},purchases});
 const event={routeKey:'POST /v1/me/purchases',headers:{'content-type':'application/json','idempotency-key':'api-op'},body:JSON.stringify({transactionId:'10001',signedTransaction:'a.b.c'}),requestContext:{authorizer:{jwt:{claims}}}};
 assert.equal((await make(null)(event)).statusCode,503);const h=make(e.verifier);
 assert.equal((await h({...event,headers:{'content-type':'application/json'}})).statusCode,400);
 assert.equal((await h({...event,requestContext:{authorizer:{jwt:{claims:{...claims,origin_jti:'unbound'}}}}})).statusCode,403);
 assert.equal((await h(event)).statusCode,200);assert.equal((await h(event)).statusCode,200);assert.equal((await e.wallet()).luxBalance,120);
});

test('indexed notification binds an ungranted purchase to the account and late deleted-account notification stores no token',async()=>{
 const e=await setup(),{purchaseTokenKey,refKey}=require('../src/account-refs.cjs');
 await e.db.transact([put(purchaseTokenKey(token),null,{playerId:player})]);
 const send=()=>notification(e.db,{notificationUUID:crypto.randomUUID(),notificationType:'REFUND_REVERSED',signedTransaction:'a.b.c'},e.verifier,now,{indexedAccounts:true});
 await send();const row=data(await e.db.get(ownerKey('10001')));assert.equal(row.playerId,player);assert.equal(row.granted,false);assert.ok(await e.db.get(refKey(player,'PURCHASE',ownerKey('10001'))));assert.equal((await e.wallet()).luxBalance,20);
 await e.buy();assert.equal((await e.wallet()).luxBalance,120);
 const ak=u(player,'AUTH'),a=await e.db.get(ak);await e.db.transact([put(ak,a,{...data(a),accountState:'DELETING'})]);e.set(tx('10002'));
 await send();const retired=data(await e.db.get(ownerKey('10002')));assert.equal(retired.retired,true);assert(!('playerId' in retired));assert(!('appAccountToken' in retired));assert.equal(retired.granted,false);
});
