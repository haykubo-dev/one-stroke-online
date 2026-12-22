'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('../../infra/node_modules/typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:false}}).outputText,f);
const A=require('../../src/services/online/adPolicy.ts');
const cfg={...A.safeAdConfig,interstitialEnabled:true,rewardedEnabled:true};
test('ads remain off by default, initial grace, shared fullscreen and ad-removal rights enforce exact boundaries',()=>{
 let s=A.emptyAdState();assert.equal(A.interstitialAllowed(s,1,false,cfg),false);
 s.foregroundMs=600000;assert.equal(A.interstitialAllowed(s,1,false),false);assert.equal(A.interstitialAllowed(s,1,false,cfg),true);
 for(const right of [true,null])assert.equal(A.interstitialAllowed(s,1,right,cfg),false);
 s.lastFullscreenAt=1000;assert.equal(A.interstitialAllowed(s,300999,false,cfg),false);assert.equal(A.interstitialAllowed(s,301000,false,cfg),true);
 assert.equal(A.interstitialAllowed(s,500,false,cfg),false);
});
test('reward stamina only below cap; same fullscreen and 15-minute reward intervals; unsafe remote config rejected',()=>{
 const s={...A.emptyAdState(),lastFullscreenAt:1000,lastRewardAt:1000};assert.equal(A.rewardAllowed(s,900999,4,cfg),false);assert.equal(A.rewardAllowed(s,901000,4,cfg),true);assert.equal(A.rewardAllowed(s,901000,5,cfg),false);
 assert.equal(A.rewardAllowed({...s,lastFullscreenAt:900999},901000,4,cfg),false);
 assert.equal(A.isAdConfig(cfg),true);for(const change of [{version:2},{rewardedStamina:100},{bannerEnabled:true},{interstitialMinIntervalSeconds:1},{firstUseGraceSeconds:0}])assert.equal(A.isAdConfig({...cfg,...change}),false);
 assert.throws(()=>A.validateAdState({...s,foregroundMs:-1}));assert.equal(A.rewardAllowed(s,901000,4),false);
});

test('native purchase does not finish before durable server confirmation; unsuccessful retry remains unfinished',async()=>{
 global.window=new EventTarget();
 const {PurchaseClient}=require('../../src/services/online/purchaseClient.ts');
 const tx={transactionId:'10001',productId:'lux_pack_100',signedTransaction:'a.b.c'},events=[];
 let fail=true,release;
 const online={purchaseEnabled:true,ready:true,blocked:false,status:()=>({busy:false}),preparePurchase:async()=>{events.push('prepare');return 'token';},confirmPurchase:async()=>{events.push('confirm');if(fail)throw Error('offline');await new Promise(r=>{release=r;});events.push('durable');}};
 const bridge={storeUnfinished:async()=>({transactions:[tx]}),storeFinish:async()=>{events.push('finish');return {ok:true};}};
 const client=new PurchaseClient(online,bridge);await assert.rejects(client.recover(),/offline/);assert.deepEqual(events,['confirm']);
 fail=false;const recovering=client.recover();await new Promise(setImmediate);assert.equal(client.busy,true);assert.deepEqual(events,['confirm','confirm']);release();await recovering;
 assert.deepEqual(events,['confirm','confirm','durable','finish']);assert.equal(client.busy,false);
});
