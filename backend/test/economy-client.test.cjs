'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('../../infra/node_modules/typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:false}}).outputText,f);
const {atomic,openLocalScope,storage}=require('../../src/features/storage/repository.ts');
const A=require('../../src/features/player/officialAssets.ts');
const {makeOutbox,snapshot}=require('../../src/services/online/syncModel.ts'),{createPlayer}=require('../../src/features/player/playerStorage.ts');
openLocalScope({getItem:()=>null,setItem:()=>{},removeItem:()=>{}});
const paid=(version,balance,confirmed)=>({version,items:[{itemId:'HINT',serverBalance:balance,confirmedUsedTotal:confirmed},{itemId:'UNDO',serverBalance:0,confirmedUsedTotal:0}]});
test('monotonic wallet and paid inventory, concurrent consumption after ACK, stale response never resurrects balance',()=>{
 atomic(()=>A.mergeOfficial({luxBalance:20,version:2},paid(1,5,0),{adRemoval:false,version:0}));
 assert(A.consumePaid('HINT',2));assert.equal(A.availablePaid('HINT'),3);
 // one more local use while sync(response acknowledges only first two) is in flight
 assert(A.consumePaid('HINT',1));A.mergeOfficial({luxBalance:10,version:3},paid(2,3,2));assert.equal(A.availablePaid('HINT'),2);
 A.mergeOfficial({luxBalance:20,version:2},paid(1,5,0));assert.equal(A.availablePaid('HINT'),2);assert.equal(A.readAssets().wallet.luxBalance,10);
 assert.deepEqual(A.outstandingConsumption(),[{itemId:'HINT',usedTotal:3}]);
 assert.throws(()=>A.mergeOfficial({luxBalance:999,version:3}),/WALLET_VERSION_CONFLICT/);
 assert.throws(()=>A.mergeOfficial(undefined,paid(2,99,2)),/PAID_VERSION_CONFLICT/);
 assert.throws(()=>A.mergeOfficial(undefined,paid(3,2,4)),/PAID_HIGH_WATER_CONFLICT/);
});
test('receipt state survives duplicate notifications; forced ACK fields even when net state unchanged; late reward excluded from old immutable outbox',()=>{
 const p=createPlayer(1);const base=snapshot(p,[],[]);let calls=0;
 const reward={rewardId:'rank-x',type:'HINT',amount:1};
 atomic(()=>A.applyReceipts([reward],()=>calls++,1));A.applyReceipts([reward],()=>calls++,2);assert.equal(calls,1);
 assert.throws(()=>A.applyReceipts([{...reward,amount:2}],()=>{}),/REWARD_ID_CONFLICT/);
 const out=makeOutbox(base,base,0,'op',1,A.pendingReceipts(),[]);assert.deepEqual(out.payload.changes.freeInventory,{HINT:5});assert.deepEqual(out.payload.appliedRewardIds,['rank-x']);
 A.applyReceipts([{rewardId:'rank-y',type:'EXP',amount:5}],()=>calls++,2);
 A.acknowledgeReceipts(out.payload.appliedRewardIds,1);assert.deepEqual(A.pendingReceipts().map(x=>x.rewardId),['rank-y']);
 const next=makeOutbox(base,base,1,'op2',2,A.pendingReceipts(),[]);assert.deepEqual(next.payload.changes.status,base.status);
 assert.throws(()=>atomic(()=>{A.applyReceipts([{rewardId:'fail',type:'STAMINA',amount:1}],()=>{throw Error('simulated');});}),/simulated/);assert(!A.receipts().fail);
});
