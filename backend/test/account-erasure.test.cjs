'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {k,u,put,data,hash}=require('../src/core.cjs');
const {MemoryStore}=require('./memory.cjs');
const {reference,purchaseTokenKey}=require('../src/account-refs.cjs');
const {createAccountErasure}=require('../src/account-erasure.cjs');
const {createClientSecret,createDynamoExclusionStore}=require('../src/account-runtime.cjs');
const p='abcdefgh1234', other='abcdefgh5678', tour='DAILY#2026-12-23';
const auth={playerId:p,accountState:'DELETING',erasureIndexVersion:2,appAccountToken:'a1111111-1111-1111-1111-111111111111',authUsername:'guest-123',registrationId:'reg-123'};
async function fixture(state='OPEN'){
 const db=new MemoryStore(),entry=k('rankings',tour,'ENTRY#'+p),play=k('rankings',tour,'PLAY#play-123'),purchase=k('users','PURCHASE#APPLE#12345','OWNER'),challenge=k('users','CHALLENGE#ch-123','STATE'),transfer=k('users','TRANSFER#tr-123','STATE');
 await db.transact([
  put(u(p,'AUTH'),null,auth),put(purchaseTokenKey(auth.appAccountToken),null,{playerId:p}),put(u(p,'SYNC'),null,{secret:'private'}),put(u(other,'PROFILE'),null,{name:'other'}),
  put(k('users','REGISTER#reg-123','STATE'),null,{playerId:p}),put(k('rankings','CURSOR#'+p,'cursor1'),null,{playerId:p}),
  put(k('rankings',tour,'INFO'),null,{state}),put(k('rankings',tour,'COURSE#NORMAL'),null,{activeParticipantCount:3,rankedCount:2}),
  put(entry,null,{playerId:p,difficulty:'NORMAL',best:{score:1}}),reference(p,'RANK',entry),
  put(play,null,{playerId:p}),reference(p,'PLAY',play),put(k('rankings',tour,'PROOF#play-123#1'),null,{secret:'proof'}),
  put(k('rankings',tour,'OP#RESULT#'+p+'#op'),null,{secret:'op'}),
  put(k('rankings',tour,'ENTRY#'+other),null,{playerId:other}),
  put(purchase,null,{playerId:p,appAccountToken:'secret',granted:true,transactionId:'12345',originalTransactionId:'12345',productId:'lux_pack_100',purchaseDate:1,signedDate:2,revoked:false}),reference(p,'PURCHASE',purchase),
  put(challenge,null,{secret:'challenge'}),reference(p,'CHALLENGE',challenge),put(k('users','APPLE_EXCHANGE#'+hash('ch-123'),'STATE'),null,{secret:'exchange'}),
  put(transfer,null,{secret:'transfer'}),reference(p,'TRANSFER',transfer)
 ]);
 return {db,entry,play,purchase,challenge,transfer};
}
test('deletion is bounded and resumable; detaches purchase and preserves other players',async()=>{
 const {db,entry,play,purchase,challenge,transfer}=await fixture();
 const e=createAccountErasure(db,{maxSteps:2,clock:()=>12345});
 assert.equal(await e.purge(p,auth,{preservePurchaseRecords:true}),false);
 let complete=false;for(let i=0;i<40&&!complete;i++)complete=await e.purge(p,auth,{preservePurchaseRecords:true});
 assert.equal(complete,true);assert.equal(await e.verify(p,auth),true);
 for(const key of [entry,play,challenge,transfer,u(p,'SYNC'),k('users','APPLE_EXCHANGE#'+hash('ch-123'),'STATE'),k('rankings',tour,'PROOF#play-123#1'),k('rankings',tour,'OP#RESULT#'+p+'#op')])assert.equal(await db.get(key),null);
 assert.ok(await db.get(u(other,'PROFILE')));assert.ok(await db.get(k('rankings',tour,'ENTRY#'+other)));
 assert.deepEqual(data(await db.get(k('rankings',tour,'COURSE#NORMAL'))),{activeParticipantCount:2,rankedCount:1});
 const retained=data(await db.get(purchase));assert.equal(retained.retired,true);assert.equal(retained.granted,true);assert.equal(retained.transactionId,'12345');assert.ok(!('playerId' in retained)&&!('appAccountToken' in retained));
 assert.equal(await e.purge(p,auth,{preservePurchaseRecords:true}),true);
});
test('settling ranking postpones erasure; legacy accounts and undefined purchase policy fail closed',async()=>{
 const {db,entry}=await fixture('SETTLING'),e=createAccountErasure(db,{maxSteps:50});
 await assert.rejects(e.ready(p,{...auth,erasureIndexVersion:undefined}),{code:'ERASURE_INDEX_REVIEW_REQUIRED'});
 await assert.rejects(e.purge(p,auth),{code:'PURCHASE_RETENTION_REVIEW'});
 assert.equal(await e.purge(p,auth,{preservePurchaseRecords:true}),false);assert.ok(await db.get(entry));
 const key=k('rankings',tour,'INFO'),row=await db.get(key);await db.transact([put(key,row,{state:'CLOSED'})]);
 assert.equal(await e.purge(p,auth,{preservePurchaseRecords:true}),true);
 assert.deepEqual(data(await db.get(k('rankings',tour,'COURSE#NORMAL'))),{activeParticipantCount:3,rankedCount:2});
});
test('Apple client secret uses short-lived ES256 JWT with raw ECDSA signature',()=>{
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const jwt=createClientSecret({clientId:'com.onestrokeonline.game',teamId:'ABCDEFGHIJ',keyId:'K123456789',privateKey:privateKey.export({format:'pem',type:'pkcs8'})},()=>1000000);
 const [h,b,s]=jwt.split('.');assert.deepEqual(JSON.parse(Buffer.from(h,'base64url')),{alg:'ES256',kid:'K123456789'});
 const payload=JSON.parse(Buffer.from(b,'base64url'));assert.equal(payload.exp-payload.iat,300);assert.equal(payload.aud,'https://appleid.apple.com');
 assert.ok(crypto.verify('sha256',Buffer.from(h+'.'+b),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')));
});
test('exclusion store uses strongly consistent read and monotonic conditional expiry',async()=>{
 class Command{constructor(input){this.input=input;}}
 const commands=[],client={send:async c=>{commands.push(c.input);if(c.input.UpdateExpression){const e=Error();e.name='ConditionalCheckFailedException';throw e;}return {Item:{expiresAt:{N:'12345'}}};}};
 const store=createDynamoExclusionStore(client,{UpdateItemCommand:Command,GetItemCommand:Command},'oso-dev-deletion-exclusion');
 await store.put('a'.repeat(64),{expiresAt:12345});assert.equal((await store.get('a'.repeat(64))).expiresAt,12345);
 assert.match(commands[0].ConditionExpression,/#e <= :e/);assert.equal(commands[1].ConsistentRead,true);
});
