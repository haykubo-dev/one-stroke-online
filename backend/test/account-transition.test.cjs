'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ts=require('../../infra/node_modules/typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:false}}).outputText,f);
const {restoreBackup}=require('../../src/services/online/accountRestore.ts');
const {validateAccountJournal}=require('../../src/services/online/accountJournal.ts');
const {OnlineSession}=require('../../src/services/online/session.ts');
const {openNativeScope,storage,flushStorage}=require('../../src/features/storage/repository.ts');
const {createPlayer}=require('../../src/features/player/playerStorage.ts');
const {snapshot}=require('../../src/services/online/syncModel.ts');
const {readAssets,pendingReceipts}=require('../../src/features/player/officialAssets.ts');
const {loadProgress}=require('../../src/features/puzzle/progressStorage.ts');
const p='abcdefgh1234',alias='temporary123',date='2026-12-23T02:00:00.000Z';
const profile={playerId:p,playerName:'Transferred',iconId:'dog',appAccountToken:'a1111111-1111-1111-1111-111111111111',appleLinkStatus:'LINKED',wallet:{luxBalance:100,version:2},paidInventory:{version:4,items:[{itemId:'HINT',serverBalance:3,confirmedUsedTotal:2},{itemId:'UNDO',serverBalance:1,confirmedUsedTotal:1}]},entitlements:{adRemoval:true,version:1},pendingRewards:[{rewardId:'reward-1',type:'HINT',amount:2}]};
const backup={syncVersion:7,lastSyncedAt:date,backup:{status:{exp:160,rank:2,stamina:5,staminaRecoveredAt:date},freeInventory:{HINT:6,UNDO:3},playStatistics:{totalClears:4,firstClears:1,noHintClears:2,noUndoClears:3,perfectClears:1},classicProgress:[{stageId:'s01_001',cleared:true,stars:3,bestTimeMs:2000,clearCount:4}],challengeProgress:[],appliedRewardIds:['old-reward']},serverAssets:{luxBalance:100,walletVersion:2,paidInventory:profile.paidInventory,entitlements:profile.entitlements},pendingRewards:profile.pendingRewards};
const allowed={classic:new Set(['s01_001']),challenge:new Set()},op='1'.repeat(36),transferId='transfer-1';
test('backup restore verifies catalog/rank/receipt/identity, retains aggregate statistics without inventing per-mode totals',()=>{
 const r=restoreBackup(profile,backup,p,createPlayer().settings,allowed,Date.parse(date));
 assert.equal(r.local.rank.lastRewardedRank,2);assert.equal(r.local.resources.hintCount,6);assert.equal(r.local.resources.luxCount,100);
 assert(r.local.achievements.recordedClearIds.includes('classic-milestone:s01_001:3'));
 assert.deepEqual(snapshot(r.local,r.classic,r.challenge).playStatistics,backup.backup.playStatistics);
 assert.equal(r.local.achievements.modes.CLASSIC.noHintClears,0);
 for(const changed of [
  {...backup,backup:{...backup.backup,status:{...backup.backup.status,rank:99}}},
  {...backup,backup:{...backup.backup,classicProgress:[{...backup.backup.classicProgress[0],stageId:'unknown'}]}},
  {...backup,backup:{...backup.backup,appliedRewardIds:['reward-1']}},
  {...backup,serverAssets:{...backup.serverAssets,luxBalance:-1}},
 ])assert.throws(()=>restoreBackup(profile,changed,p,createPlayer().settings,allowed),/INVALID/);
 assert.throws(()=>restoreBackup(profile,backup,'otherabc1234',createPlayer().settings,allowed),/INVALID/);
 assert.throws(()=>validateAccountJournal({kind:'deletion',phase:'PREPARED',keyId:alias,playerId:p,operationId:op,receiptBinding:'a'.repeat(64),receipt:'must-not-cross-bridge'}),/ACCOUNT_JOURNAL_INVALID/);
});
test('transfer and deletion resume from persisted journal; lost reply and local commit interruption never duplicate rewards or clear early',async()=>{
 global.window=new EventTarget();Object.defineProperty(globalThis,'navigator',{value:{language:'ja',onLine:true},configurable:true});
 let persisted={},j=null,lostComplete=true,failFinish=true,deletionDone=false,deleted=false,restoreRequests=0,postDeletes=0,cancelled=false,finishCount=0;
 const received=[];
 openNativeScope({},async entries=>{persisted={...entries};});
 const ok=data=>({httpStatus:200,envelope:{result:{status:'SUCCESS',code:'OK',requestId:null},messages:[],data}});
 const transport={mode:'native',accountEnabled:true,authorizeApple:async()=>({identityToken:'ephemeral',authorizationCode:'code'}),
  getKey:async(keyId,allowCreate)=>({publicKey:{kty:'EC',crv:'P-256',x:'x'.repeat(43),y:'y'.repeat(43)},sign:async()=>{received.push(keyId);return 'sig';}}),
  readAccountJournal:async()=>j?structuredClone(j):null,
  beginAccountJournal:async options=>{assert(!j);j=options.kind==='transfer'?{kind:'transfer',phase:'DRAFT',keyId:options.keyId,installationId:'install',operationId:op}:{kind:'deletion',phase:'PREPARED',keyId:options.keyId,playerId:options.playerId,receiptBinding:'a'.repeat(64),operationId:'2'.repeat(36)};return structuredClone(j);},
  cancelAccountJournal:async()=>{cancelled=true;j=null;},
  finishAccountJournal:async()=>{if(j.kind==='transfer'&&failFinish){failFinish=false;throw Error('INTERRUPTED_AFTER_COMMIT');}finishCount++;j=null;},
  purgeAccountStorage:async()=>{assert.deepEqual(persisted,{});deleted=true;},
  login:async(keyId,username)=>{assert.equal(keyId,received[0]);assert.equal(username,'guest-transferred');return 3600;},invalidate:async()=>{},
  request:async(method,path,opts={})=>{
   if(path==='/v1/transfers/start')return ok({transferId,appleNonce:'a'.repeat(43),signingPayload:'payload',expiresAt:date});
   if(path==='/v1/transfers/verify'){j.phase='VERIFIED';j.verified={transferId,playerName:'Transferred',iconId:'dog',lastSyncedAt:date,confirmationPayload:'confirm',expiresAt:date};return ok(j.verified);}
   if(path==='/v1/transfers/complete'){
    assert.equal(opts.operationId,op);j.phase='SUBMITTED';
    if(lostComplete){lostComplete=false;throw Error('NETWORK_ERROR');}
    j.phase='COMPLETED';j.result={transferStatus:'COMPLETED',playerId:p,authUsername:'guest-transferred',deviceGeneration:2};return ok(j.result);
   }
   if(path==='/v1/auth/challenges')return ok({challengeId:'challenge',signingPayload:'proof',purpose:opts.body.purpose});
   if(path==='/v1/auth/sessions')return ok({sessionId:'session',deviceGeneration:2,expiresAt:date});
   if(path==='/v1/me')return ok(profile);
   if(path==='/v1/me/backup'){restoreRequests++;return ok(backup);}
   if(path==='/v1/me/deletion'){postDeletes++;assert.equal(opts.operationId,'2'.repeat(36));assert.equal(opts.body.receiptBinding,'a'.repeat(64));j.phase='SUBMITTED';return ok({deletionId:j.operationId,deletionStatus:'PROCESSING'});}
   if(path==='/v1/deletions/'+j.operationId){assert.equal(opts.deletionReceipt,undefined);if(deletionDone)j.phase='COMPLETED';return ok({deletionId:j.operationId,deletionStatus:deletionDone?'COMPLETED':'PROCESSING'});}
   throw Error('Unexpected route '+path);
  }
 };
 let online=new OnlineSession(()=>true,transport);
 await online.beginTransfer();assert.equal(j.phase,'DRAFT');await online.verifyTransfer();assert.equal(j.phase,'VERIFIED');assert.equal(online.ready,false);
 await assert.rejects(online.completeTransfer(allowed),/NETWORK_ERROR/);assert.equal(j.phase,'SUBMITTED');assert.equal(online.ready,false);
 // Simulated new JS session after lost reply, native journal survives.
 online=new OnlineSession(()=>true,transport);await online.readAccountJournal();
 await assert.rejects(online.completeTransfer(allowed),/INTERRUPTED_AFTER_COMMIT/);
 assert.equal(j.phase,'COMPLETED');assert.equal(online.ready,true);assert.equal(restoreRequests,1);
 assert.equal(JSON.parse(persisted.one_stroke_player_v1).resources.hintCount,8);assert.equal(pendingReceipts().length,1);
 assert.equal(readAssets().items.HINT.localUsedTotal,2);assert.equal(loadProgress()[0].bestStars,3);
 await assert.rejects(online.register('wrong','cat'),/ACCOUNT_TRANSITION_PENDING/);
 online=new OnlineSession(()=>true,transport);await online.readAccountJournal();
 assert.equal(await online.completeTransfer(allowed),'COMPLETED');assert.equal(restoreRequests,1);assert.equal(j,null);assert.equal(finishCount,1);
 await flushStorage();assert.equal(JSON.parse(storage.getItem('one_stroke_player_v1')).resources.hintCount,8);
 await online.beginDeletion();assert.equal(j.phase,'PREPARED');assert.equal(await online.continueDeletion(),'PROCESSING');assert.equal(deleted,false);assert.equal(postDeletes,1);
 online=new OnlineSession(()=>true,transport);await online.readAccountJournal();assert.equal(await online.continueDeletion(),'PROCESSING');assert.equal(postDeletes,1);
 deletionDone=true;assert.equal(await online.continueDeletion(),'COMPLETED');assert.equal(deleted,true);assert.equal(online.ready,false);assert.equal(j,null);assert.equal(finishCount,2);assert(!cancelled);
});
