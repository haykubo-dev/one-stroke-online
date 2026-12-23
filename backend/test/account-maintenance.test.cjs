'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {MemoryStore}=require('./memory.cjs');
const {k,u,put,data,hash}=require('../src/core.cjs');
const {inventory,applyIndex,certifyIndex,auditRestore}=require('../src/account-index-audit.cjs');
const {refKey,purchaseTokenKey}=require('../src/account-refs.cjs');
const {createDynamoExclusionStore}=require('../src/account-runtime.cjs');
const p='abcdefgh1234',token='a1111111-1111-1111-1111-111111111111',tour='DAILY#2026-12-23',entry=k('rankings',tour,'ENTRY#'+p),play=k('rankings',tour,'PLAY#play'),purchase=k('users','PURCHASE#APPLE#123','OWNER');
const auth={playerId:p,cognitoSub:'sub-1',accountState:'ACTIVE',registrationId:'reg-1',appAccountToken:token};
const rows=(db,table)=>[...db.items].filter(([s])=>JSON.parse(s)[0]===table).map(([,r])=>structuredClone(r));
const report=db=>inventory(rows(db,'users'),rows(db,'rankings'),{usernameBySub:new Map([['sub-1','guest-123']])});
test('legacy audit rebuilds every association, associates ungranted purchase, certifies only after second audit',async()=>{
 const db=new MemoryStore();
 await db.transact([put(u(p,'AUTH'),null,auth),put(k('users','AUTH#sub-1','LINK'),null,{playerId:p}),put(k('users','CHALLENGE#ch','STATE'),null,{context:{sub:'sub-1'}}),put(k('users','APPLE_EXCHANGE#'+hash('ch'),'STATE'),null,{expiresAt:100}),put(entry,null,{playerId:p}),put(play,null,{playerId:p}),put(k('rankings',tour,'PROOF#play#1#1'),null,{chunk:'proof'}),put(k('rankings',tour,'OP#RESULT#'+p+'#op'),null,{result:1}),put(k('rankings',tour,'PUZZLES#NORMAL'),null,{}),put(k('users','RATE#BIND#123','SALT'),null,{secret:'s',expiresAt:100}),put(purchase,null,{playerId:null,granted:false,transactionId:'123',appAccountToken:token})]);
 const plan=report(db);assert.deepEqual({...plan.issues},{});assert.equal(plan.missing,6);
 await assert.rejects(certifyIndex(db,plan),{code:'INDEX_REVIEW_REQUIRED'});
 await applyIndex(db,plan);assert.equal(data(await db.get(purchase)).playerId,p);assert.ok(await db.get(purchaseTokenKey(token)));assert.ok(await db.get(refKey(p,'PLAY',play)));assert.ok(await db.get(refKey(p,'RANK',entry)));
 const verified=report(db);assert.deepEqual({...verified.issues},{});assert.equal(verified.missing,0);await certifyIndex(db,verified);
 assert.equal(data(await db.get(u(p,'AUTH'))).erasureIndexVersion,2);assert.equal(data(await db.get(u(p,'AUTH'))).authUsername,'guest-123');
 const result=await auditRestore(report(db),{contains:async id=>id===p},1000,{backupAt:999});assert.equal(result.allowed,false);assert.equal(result.excluded,1);
 await assert.rejects(auditRestore(report(db),{contains:async()=>false},10000000,{backupAt:1}),{code:'RESTORE_WINDOW_INVALID'});
 await db.transact([put(k('rankings',tour,'PROOF#unknown#1#1'),null,{chunk:'orphan'})]);const corrupt=report(db);assert.equal(corrupt.issues.PROOF_OWNER_REVIEW,1);await assert.rejects(applyIndex(db,corrupt),{code:'INDEX_REVIEW_REQUIRED'});
});
test('explicit exclusion expiry sweeper queries the index and never deletes concurrently extended record',async()=>{
 class Query{constructor(input){this.input=input;}}
 class Delete{constructor(input){this.input=input;}}
 const seen=[],client={send:async cmd=>{seen.push(cmd.input);if(cmd instanceof Query)return {Items:[{digest:{S:'a'.repeat(64)},expiresAt:{N:'99'}},{digest:{S:'b'.repeat(64)},expiresAt:{N:'99'}}]};if(cmd.input.Key.digest.S.startsWith('b')){const e=Error();e.name='ConditionalCheckFailedException';throw e;}return {};}};
 const store=createDynamoExclusionStore(client,{QueryCommand:Query,DeleteItemCommand:Delete},'oso-dev-deletion-exclusion');
 assert.deepEqual(await store.purgeExpired(100),{examined:2,deleted:1,pending:false});assert.equal(seen[0].IndexName,'ExpiresAtIndex');assert.match(seen[1].ConditionExpression,/#e=:e AND #e<=:n/);
});
