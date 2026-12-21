'use strict';
// No SDK install, AWS, network or real payment. Run explicitly with --local.
const assert=require('node:assert/strict');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {Ledger,PRODUCTS,OFFERS}=require('../../backend/poc/monetization/ledger.cjs');
const {FixtureStore}=require('./monetization/fixture-store.cjs');
const {Device,defaults}=require('./monetization/device.cjs');
if(process.argv.length!==3||process.argv[2]!=='--local'){console.error('Usage: node infra/scripts/monetization-poc.cjs --local');process.exit(1);}
const temp=mkdtempSync(path.join(tmpdir(),'oso-monetization-poc-'));
let db,d,stepName='preflight',count=0;
const step=(name,fn)=>{stepName=name;console.log('TEST: '+name);fn();count++;console.log('PASS: '+name);};
const denied=(fn,code)=>assert.throws(fn,e=>e.code===code);
const transition={adsRequestAllowed:true,foreground:true,ready:true,transition:'NEXT_STAGE',saved:true};
const reward={adsRequestAllowed:true,foreground:true,ready:true,explicit:true};
const order=(offerId,expectedLuxCost)=>({offerId,quantity:1,expectedLuxCost});
try{
 const apple=new FixtureStore(), server=path.join(temp,'server.sqlite'), device=path.join(temp,'device.sqlite');
 db=new Ledger(server,apple);d=new Device(device);
 const token=randomUUID(), otherToken=randomUUID(), ctx={pid:'fixture-user',generation:1}, other={pid:'another-user',generation:1};
 const balance=()=>db.snapshot(ctx.pid).wallet.luxBalance;
 let p100,p210,p440,ad1,ad2,refund1;
 step('Catalog: four IAP products, exact LUX quantities and three prices',()=>{
   assert.deepEqual(Object.keys(PRODUCTS),['remove_ads','lux_pack_100','lux_pack_210','lux_pack_440']);
   assert.deepEqual(Object.values(PRODUCTS).map(p=>[p.lux,p.targetJPY]),[[0,1000],[100,500],[210,1000],[440,2000]]);
   assert.deepEqual(Object.values(OFFERS).map(p=>p.cost),[5,10,5]);
   db.seed(ctx.pid,token,15);db.seed(other.pid,otherToken);
 });
 step('First 10-minute grace and shared 5-minute interval across restart',()=>{
   d.advance(599);assert.equal(d.begin('interstitial',transition),null);
   d.advance(1);const a=d.begin('interstitial',transition);assert.ok(a);assert.equal(d.begin('interstitial',transition),null);
   d.shown(a);d.finishAd(a,'DISMISSED');d.advance(299);
   d.close();d=new Device(device);assert.equal(d.begin('interstitial',{...transition,transition:'NORMAL_END_HOME'}),null);
   d.advance(1);const b=d.begin('interstitial',{...transition,transition:'NORMAL_END_HOME'});assert.ok(b);d.finishAd(b,'FAILED');
 });
 step('Only safe saved transitions, no gameplay/competition/consent/no-fill',()=>{
   for(const t of ['TITLE','HOME_TAB','RETRY','RESULT_ANIMATION','SHOP','RESUME'])assert.equal(d.begin('interstitial',{...transition,transition:t}),null);
   for(const k of ['competition','playing','sending','purchase','otherPresentation'])assert.equal(d.begin('interstitial',{...transition,[k]:true}),null);
   for(const k of ['ready','foreground','adsRequestAllowed','saved'])assert.equal(d.begin('interstitial',{...transition,[k]:false}),null);
   const b=d.begin('interstitial',{...transition,transition:'COMPETITION_END_HOME'});assert.ok(b);d.finishAd(b,'FAILED');
   assert.equal(d.state().lock,null);
 });
 step('Rewarded requires explicit consent and no active fullscreen/competition',()=>{
   assert.equal(d.begin('rewarded',{...reward,explicit:false}),null);
   assert.equal(d.begin('rewarded',{...reward,competition:true}),null);
   assert.equal(d.begin('rewarded',{...reward,adsRequestAllowed:false}),null);
   d.setStamina(5);assert.equal(d.begin('rewarded',reward),null);d.setStamina(4);
 });
 step('Reward callback exactly once, survives restart, pending cap race +1',()=>{
   const a=d.begin('rewarded',reward);assert.ok(a);assert.equal(d.reward(a),false);d.shown(a);
   d.setStamina(5);assert.equal(d.reward(a),true);assert.equal(d.reward(a),false);
   d.finishAd(a,'DISMISSED');assert.equal(d.state().stamina,6);
   d.close();d=new Device(device);assert.equal(d.reward(a),false);
   d.setStamina(4);assert.equal(d.begin('rewarded',reward),null);
   assert.equal(d.begin('interstitial',transition),null);
   d.advance(899);assert.equal(d.begin('rewarded',reward),null);d.advance(1);
 });
 step('Cancel, failed/no-fill and interrupted ads do not grant; lock recovers',()=>{
   let a=d.begin('rewarded',reward);assert.ok(a);d.finishAd(a,'FAILED');assert.equal(d.reward(a),false);
   a=d.begin('rewarded',reward);d.shown(a);d.finishAd(a,'DISMISSED');assert.equal(d.state().stamina,4);
   a=d.begin('rewarded',reward);d.shown(a);d.close();d=new Device(device);d.recoverAfterProcessDeath();
   assert.equal(d.state().lock,null);assert.equal(d.reward(a),false);assert.equal(d.state().stamina,4);
 });
 step('Config rollback, unsupported banner and unsafe shorter interval rejected',()=>{
   assert.equal(d.config({...defaults,version:2,bannerEnabled:true}),false);
   assert.equal(d.config({...defaults,version:2,interstitialMinIntervalSeconds:1}),false);
   assert.equal(d.config({...defaults,version:2,interstitialEnabled:false}),true);
   assert.equal(d.config({...defaults,version:1}),false);assert.equal(d.canPreloadInterstitial(transition),false);
   assert.equal(d.config({...defaults,version:3}),true);
 });
 step('No LUX on pending/cancel; fake/foreign signatures, altered claim and environment rejected',()=>{
   // A cancelled or pending native outcome carries no verified transaction to submit.
   for(const outcome of ['cancelled','pending','failed','unverified'])assert.equal(d.recordNativeOutcome(ctx.pid,{outcome}),false);
   assert.equal(d.db.prepare('SELECT count(*) AS n FROM queue').get().n,0);
   assert.equal(balance(),15);
   p100=apple.issue(token,'lux_pack_100');p210=apple.issue(token,'lux_pack_210');p440=apple.issue(token,'lux_pack_440');
   const bad=apple.issue(token,'lux_pack_100',{quantity:2});
   denied(()=>db.purchase(ctx,bad),'INVALID_TRANSACTION');
   denied(()=>db.purchase(ctx,apple.issue(token,'lux_pack_100',{environment:'PRODUCTION'})),'WRONG_ENVIRONMENT');
   denied(()=>db.purchase(ctx,{...p100,signedTransaction:'not.a.signature'}),'INVALID_SIGNATURE');
   denied(()=>db.purchase(ctx,{...p100,transactionId:p210.transactionId}),'INVALID_TRANSACTION');
   const [h,p,s]=p100.signedTransaction.split('.'), claim=JSON.parse(Buffer.from(p,'base64url').toString());
   const tampered={...p100,signedTransaction:h+'.'+Buffer.from(JSON.stringify({...claim,productId:'lux_pack_440'})).toString('base64url')+'.'+s};
   denied(()=>db.purchase(ctx,tampered),'INVALID_SIGNATURE');
   denied(()=>db.purchase(other,p100),'PURCHASE_OWNER_CONFLICT');assert.equal(balance(),15);
 });
 step('Purchase ACK loss, durable unfinished and finish only after official commit',()=>{
   assert.equal(d.recordNativeOutcome(ctx.pid,{outcome:'verified',body:p100}),true);denied(()=>d.finishPurchase(ctx.pid,p100.transactionId,()=>{}),'NOT_COMMITTED');
   db.purchase(ctx,p100);assert.equal(balance(),115);
   db.close();db=new Ledger(server,apple);d.close();d=new Device(device);
   assert.equal(d.pending(p100.transactionId).status,'RECEIVED');
   const r=db.purchase(ctx,JSON.parse(d.pending(p100.transactionId).body));assert.equal(r.wallet.luxBalance,115);
   denied(()=>d.storeOfficial(other.pid,r,p100.transactionId),'PURCHASE_COMMIT_MISMATCH');
   denied(()=>d.storeOfficial(ctx.pid,{...r,transactionId:p210.transactionId},p100.transactionId),'PURCHASE_COMMIT_MISMATCH');
   assert.equal(d.pending(p100.transactionId).status,'RECEIVED');
   d.storeOfficial(ctx.pid,r,p100.transactionId);
   assert.throws(()=>d.finishPurchase(ctx.pid,p100.transactionId,()=>{throw Error('finish temporary failure');}));
   d.close();d=new Device(device);assert.equal(d.pending(p100.transactionId).status,'COMMITTED');
   let finishes=0;assert.equal(d.finishPurchase(ctx.pid,p100.transactionId,()=>finishes++),true);
   assert.equal(d.finishPurchase(ctx.pid,p100.transactionId,()=>finishes++),false);assert.equal(finishes,1);
   assert.equal(d.pending(p100.transactionId).body,null);assert.equal(balance(),115);
 });
 step('Three consumables exactly once and separate advertisement entitlement',()=>{
   db.purchase(ctx,p210);db.purchase(ctx,p210);db.purchase(ctx,p440);
   assert.equal(balance(),765);
   const old=db.snapshot(ctx.pid);
   ad1=apple.issue(token,'remove_ads');const r=db.purchase(ctx,ad1);
   assert.equal(r.entitlements.adRemoval,true);assert.equal(r.wallet.luxBalance,765);
   d.storeOfficial(ctx.pid,r);d.storeOfficial(ctx.pid,old);assert.equal(d.state().adRemoval,true);
   denied(()=>d.storeOfficial(other.pid,db.snapshot(other.pid)),'ACCOUNT_MISMATCH');
   assert.equal(d.canPreloadInterstitial(transition),false);
   d.advance(900);assert.equal(d.begin('interstitial',transition),null);
   d.setStamina(4);const a=d.begin('rewarded',reward);assert.ok(a);d.shown(a);d.reward(a);d.finishAd(a,'DISMISSED');
 });
 step('Cross-account replay and stale generation rejected',()=>{
   denied(()=>db.purchase(other,p100),'PURCHASE_OWNER_CONFLICT');
   db.fixtureChangeDevice(ctx.pid,2);denied(()=>db.purchase(ctx,p210),'STALE_GENERATION');
   denied(()=>db.redeem(ctx,'old',order('hint_1',10)),'STALE_GENERATION');ctx.generation=2;
 });
 step('Exchange 5/10/5: exact price, idempotency, one stamina receipt',()=>{
   const r=db.redeem(ctx,'stamina',order('stamina_1',5));assert.equal(balance(),760);
   assert.deepEqual(db.redeem(ctx,'stamina',order('stamina_1',5)),r);assert.equal(balance(),760);
   denied(()=>db.redeem(ctx,'stamina',order('hint_1',10)),'IDEMPOTENCY_CONFLICT');
   denied(()=>db.redeem(ctx,'wrong',order('hint_1',1)),'OFFER_PRICE_CHANGED');
   denied(()=>db.redeem(ctx,'wrong2',{...order('undo_1',5),luxBalance:100000}),'INVALID_INPUT');
   db.redeem(ctx,'hint',order('hint_1',10));db.redeem(ctx,'undo',order('undo_1',5));assert.equal(balance(),745);
   assert.deepEqual(db.snapshot(ctx.pid).paid,{hint:1,undo:1});
   const before=d.state().stamina;
   assert.equal(d.applyStaminaReceipt('redeem-stamina',1),true);d.close();d=new Device(device);
   assert.equal(d.applyStaminaReceipt('redeem-stamina',1),false);assert.equal(d.state().stamina,before+1);
 });
 step('Atomic failed exchange and nonnegative balance on repeated spend',()=>{
   const small={pid:'small',generation:1};db.seed(small.pid,randomUUID(),5);
   db.redeem(small,'one',order('undo_1',5));
   denied(()=>db.redeem(small,'two',order('undo_1',5)),'INSUFFICIENT_LUX');
   assert.equal(db.snapshot(small.pid).wallet.luxBalance,0);assert.equal(db.snapshot(small.pid).paid.undo,1);
   const before=db.snapshot(ctx.pid);
   // Simulated failure between debit and grant: SQL trigger forces rollback.
   db.db.exec("CREATE TRIGGER poc_abort BEFORE INSERT ON op WHEN NEW.operation='rollback' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
   assert.throws(()=>db.redeem(ctx,'rollback',order('hint_1',10)));
   db.db.exec('DROP TRIGGER poc_abort');assert.deepEqual(db.snapshot(ctx.pid),before);
 });
 step('Refund recovers only unused purchased lot; earned-first FIFO',()=>{
   // 15 earned and 5 purchased spent; first purchased lot now 95.
   assert.equal(db.purchaseById(p100.transactionId).remaining,95);
   assert.equal(db.purchaseById(p210.transactionId).remaining,210);
   const before=balance();
   const no=apple.notice('REFUND_DECLINED',p100.transactionId);db.notification(no);assert.equal(balance(),before);
   apple.change(p100.transactionId,'REFUNDED');refund1=apple.notice('REFUND',p100.transactionId);
   db.notification(refund1);assert.equal(balance(),before-95);
   assert.equal(db.notification(refund1),'DUPLICATE');
   db.notification(apple.notice('REFUND',p100.transactionId));assert.equal(balance(),before-95);
   assert.equal(db.purchaseById(p100.transactionId).remaining,0);
   assert.equal(db.purchaseById(p100.transactionId).recovered,95);
 });
 step('Refund reversal restores actual recovered amount once; stale notice no downgrade',()=>{
   const before=balance();apple.change(p100.transactionId,'ACTIVE');
   const reversed=apple.notice('REFUND_REVERSED',p100.transactionId);db.notification(reversed);
   db.notification(reversed);db.notification(apple.notice('REFUND',p100.transactionId));assert.equal(balance(),before+95);
   assert.equal(db.purchaseById(p100.transactionId).remaining,95);
   db.purchase(ctx,p100);assert.equal(balance(),before+95);
 });
 step('Refund before grant; unknown notification and forged notice fail closed',()=>{
   const p=apple.issue(token,'lux_pack_100'), before=balance();
   apple.change(p.transactionId,'REFUNDED');db.notification(apple.notice('REFUND',p.transactionId));
   assert.equal(db.purchase(ctx,p).status,'REFUNDED');assert.equal(balance(),before);
   denied(()=>db.notification('bad.notice.signature'),'INVALID_SIGNATURE');
   denied(()=>db.notification(apple.notice('UNKNOWN',p.transactionId)),'UNSUPPORTED_NOTIFICATION');
   apple.change(p.transactionId,'ACTIVE');db.notification(apple.notice('REFUND_REVERSED',p.transactionId));
   assert.equal(balance(),before);
   db.purchase(ctx,p);db.purchase(ctx,p);assert.equal(balance(),before+100);
 });
 step('Fully spent refunded lot and earned funds are never made negative',()=>{
   const c={pid:'refund-fixture',generation:1}, t=randomUUID();db.seed(c.pid,t,0);
   const p=apple.issue(t,'lux_pack_100');db.purchase(c,p);
   for(let i=0;i<10;i++)db.redeem(c,'spend'+i,order('hint_1',10));
   assert.equal(db.snapshot(c.pid).wallet.luxBalance,0);
   apple.change(p.transactionId,'REFUNDED');db.notification(apple.notice('REFUND',p.transactionId));
   assert.equal(db.snapshot(c.pid).wallet.luxBalance,0);
   apple.change(p.transactionId,'ACTIVE');db.notification(apple.notice('REFUND_REVERSED',p.transactionId));
   assert.equal(db.snapshot(c.pid).wallet.luxBalance,0);
   const e={pid:'earned-fixture',generation:1}, et=randomUUID();db.seed(e.pid,et,50);
   const ep=apple.issue(et,'lux_pack_100');db.purchase(e,ep);
   apple.change(ep.transactionId,'REFUNDED');db.notification(apple.notice('REFUND',ep.transactionId));
   assert.equal(db.snapshot(e.pid).wallet.luxBalance,50);
 });
 step('Multiple non-consumable rights: revoke only target; reverse once; no LUX transfer',()=>{
   ad2=apple.issue(token,'remove_ads');db.purchase(ctx,ad2);
   apple.change(ad1.transactionId,'REFUNDED');db.notification(apple.notice('REFUND',ad1.transactionId));
   assert.equal(db.snapshot(ctx.pid).entitlements.adRemoval,true);
   apple.change(ad2.transactionId,'REFUNDED');db.notification(apple.notice('REFUND',ad2.transactionId));
   const none=db.snapshot(ctx.pid);assert.equal(none.entitlements.adRemoval,false);d.storeOfficial(ctx.pid,none);
   assert.equal(d.state().adRemoval,false);
   apple.change(ad1.transactionId,'ACTIVE');db.notification(apple.notice('REFUND_REVERSED',ad1.transactionId));
   const again=db.snapshot(ctx.pid);d.storeOfficial(ctx.pid,again);d.storeOfficial(ctx.pid,none);
   assert.equal(d.state().adRemoval,true);
   denied(()=>db.purchase(other,ad1),'PURCHASE_OWNER_CONFLICT');assert.equal(db.snapshot(other.pid).wallet.luxBalance,0);
 });
 step('Free items first; paid cumulative consumption and stale ACK stay consistent',()=>{
   for(let i=0;i<4;i++)db.redeem(ctx,'paid-hint-'+i,order('hint_1',10));
   const initial=db.paidState(ctx);assert.equal(initial.items.hint.serverBalance,5);
   d.initializePaid(initial,{hint:2,undo:0});
   assert.equal(d.paidDisplay('hint'),7);
   assert.equal(d.consumeItem('hint'),'FREE');assert.equal(d.consumeItem('hint'),'FREE');
   assert.equal(d.consumeItem('hint'),'PAID');assert.equal(d.consumeItem('hint'),'PAID');
   const ack=db.consumePaid(ctx,{hint:2});
   assert.equal(ack.items.hint.serverBalance,3);
   assert.equal(d.consumeItem('hint'),'PAID'); // newer local use during in-flight sync
   assert.equal(d.paidAck(ack),true);assert.equal(d.paidDisplay('hint'),2);
   assert.deepEqual(db.consumePaid(ctx,{hint:2}),ack);assert.equal(d.paidAck(initial),false);
   d.close();d=new Device(device);assert.equal(d.paidDisplay('hint'),2);
   const n=db.consumePaid(ctx,{hint:3});d.paidAck(n);assert.equal(d.paidDisplay('hint'),2);
 });
 step('Invalid paid counters, cross-asset rollback, and old generation blocked',()=>{
   const before=db.paidState(ctx);denied(()=>db.consumePaid(ctx,{hint:2}),'CONSUMPTION_REGRESSION');
   denied(()=>db.consumePaid(ctx,{hint:4,undo:999}),'CONSUMPTION_EXCEEDS_BALANCE');
   assert.deepEqual(db.paidState(ctx),before);
   db.fixtureChangeDevice(ctx.pid,3);
   denied(()=>db.consumePaid(ctx,{hint:4}),'STALE_GENERATION');
   ctx.generation=3;
   const moved=db.paidState(ctx);assert.equal(moved.items.hint.confirmedUsedTotal,0);assert.equal(moved.items.hint.serverBalance,before.items.hint.serverBalance);
   denied(()=>d.paidAck(moved),'STALE_GENERATION');
 });
 step('Deleted/inactive account not resurrected by stale purchase or refund fixture',()=>{
   db.fixtureDisable(other.pid);const p=apple.issue(otherToken,'lux_pack_100');
   denied(()=>db.purchase(other,p),'ACCOUNT_INACTIVE');
   apple.change(p.transactionId,'REFUNDED');
   denied(()=>db.notification(apple.notice('REFUND',p.transactionId)),'OWNER_REVIEW_REQUIRED');
   assert.equal(db.snapshot(other.pid).wallet.luxBalance,0);
 });
 console.log('LOCAL MONETIZATION POC PASS ('+count+' scenarios; fixture signatures and SQLite only)');
}catch(e){console.error('FAIL: '+stepName+' / '+(e.code||e.name)+': '+e.message);process.exitCode=1;}
finally{d?.close();db?.close();rmSync(temp,{recursive:true,force:true});}
