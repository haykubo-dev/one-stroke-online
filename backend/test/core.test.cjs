'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {MemoryStore}=require('./memory.cjs');
const {createHandler}=require('../src/api.cjs'),{createTrigger}=require('../src/cognito.cjs');
const A=require('../src/auth.cjs'),U=require('../src/users.cjs'),R=require('../src/ranking.cjs'),L=require('../src/ledger.cjs');
const {routes,OFFERS,PRODUCTS}=require('../src/contract.cjs');
const {u,put,del,k,data,hash}=require('../src/core.cjs');
const {validate}=require('../src/store.cjs');
const {limit}=require('../src/rate.cjs');
const gen=()=>crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const sign=(pair,payload)=>crypto.sign('sha256',Buffer.from(payload,'base64url'),pair.privateKey).toString('base64url');
const pid='aB3kL9mN2xYz';
const config={issuer:'https://example.invalid/pool',clientId:'test-client'};
function env(economy=false){
 let now=Date.parse('2026-12-22T10:00:00Z');const db=new MemoryStore(),pair=gen();let count=0;
 const identity={async ensureGuest(){count++;return 'fake-sub';}};
 const claims={iss:config.issuer,client_id:config.clientId,token_use:'access',sub:'fake-sub',origin_jti:'origin-a',jti:'jwt-a',exp:Math.floor(now/1000)+3600,iat:Math.floor(now/1000)};
 const handler=createHandler({db,identity,config,clock:()=>now,rate:async()=>{},economy});
 async function call(route,body,op,auth=claims,params){
  const r=await handler({routeKey:route,requestContext:{requestId:'test',http:{sourceIp:'192.0.2.1'},authorizer:{jwt:{claims:auth}}},headers:{'Content-Type':'application/json',...(op?{'Idempotency-Key':op}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),pathParameters:params});
  const out=JSON.parse(r.body);return {status:r.statusCode,code:out.result.code,data:out.data,...out};
 }
 async function challenge(){return (await call('POST /v1/auth/guest/challenge',{playerId:pid,playerName:'テスト',iconId:'fox',installationId:'test-install',publicKey:pair.publicKey.export({format:'jwk'})})).data;}
 async function register(){const c=await challenge(),b={registrationId:c.registrationId,signature:sign(pair,c.signingPayload)};const res=await call('POST /v1/auth/guest/register',b,'registration-1');assert.equal(res.status,201);return {c,b,res};}
 async function bind(){const c=(await call('POST /v1/auth/challenges',{purpose:'SESSION_BIND'})).data;const b={challengeId:c.challengeId,signature:sign(pair,c.signingPayload)};assert.equal((await call('POST /v1/auth/sessions',b)).status,200);return b;}
 return {db,pair,claims,call,challenge,register,bind,identity,count:()=>count,now:()=>now,advance:ms=>now+=ms};
}
async function ready(economy=false){const e=env(economy);await e.register();await e.bind();return e;}
const route='POST /v1/me/sync';
const status={exp:480,rank:3,stamina:3,staminaRecoveredAt:'2026-12-22T10:00:00.000Z'};
const stage={stageId:'access_001',cleared:true,stars:3,bestTimeMs:12540,clearCount:1};
test('24 contract routes, 10 initially enabled, no legacy currency route',()=>{assert.equal(routes.length,24);assert.equal(routes.filter(r=>r.enabled).length,10);assert.equal(new Set(routes.map(r=>r.key)).size,24);assert.equal(routes.at(-1).path,'/v1/me/lux-redemptions');assert.equal(OFFERS.hint_1.cost,10);assert.equal(PRODUCTS.remove_ads.targetJPY,1000);});
test('register proof, same operation replay, different operation denied, zero formal wallet',async()=>{const e=env();const {b,res}=await e.register();const again=await e.call('POST /v1/auth/guest/register',b,'registration-1');assert.equal(again.status,200);assert.deepEqual(again.data,res.data);assert.equal(e.count(),1);assert.equal((await e.call('POST /v1/auth/guest/register',b,'different')).status,409);assert.equal(data(await e.db.get(u(pid,'WALLET'))).luxBalance,0);});
test('invalid signature and malicious public key rejected',async()=>{const e=env();const c=await e.challenge();assert.equal((await e.call('POST /v1/auth/guest/register',{registrationId:c.registrationId,signature:sign(gen(),c.signingPayload)},'op')).status,403);
 assert.equal((await e.call('POST /v1/auth/guest/challenge',{playerId:pid,playerName:'<x>',iconId:'fox',installationId:'x',publicKey:e.pair.privateKey.export({format:'jwk'})})).status,400);assert.equal(e.count(),0);});
test('registration expired and playerId collision do not create second identity',async()=>{const e=env(),c=await e.challenge();e.advance(301000);assert.equal((await e.call('POST /v1/auth/guest/register',{registrationId:c.registrationId,signature:sign(e.pair,c.signingPayload)},'a')).status,403);await e.register();const c2=await e.challenge();assert.equal((await e.call('POST /v1/auth/guest/register',{registrationId:c2.registrationId,signature:sign(e.pair,c2.signingPayload)},'b')).status,409);assert.equal(e.count(),1);});
test('registration external failure resumes same reservation',async()=>{const e=env(),c=await e.challenge(),b={registrationId:c.registrationId,signature:sign(e.pair,c.signingPayload)};const called=[];e.identity.ensureGuest=async username=>{called.push(username);if(called.length===1)throw Error('fixture network failure');return 'fake-sub';};assert.equal((await e.call('POST /v1/auth/guest/register',b,'same')).status,503);assert.equal((await e.call('POST /v1/auth/guest/register',b,'same')).status,201);assert.equal(called[0],called[1]);});
test('unbound access token, ID token, wrong issuer and foreign client rejected',async()=>{const e=env();await e.register();assert.equal((await e.call('GET /v1/me')).status,403);for(const patch of [{token_use:'id'},{iss:'evil'},{client_id:'other'},{exp:0}])assert.equal((await e.call('GET /v1/me',undefined,undefined,{...e.claims,...patch})).status,401);});
test('bind challenge replay only same lineage, refresh stable, old generation denied',async()=>{const e=env();await e.register();const b=await e.bind();assert.equal((await e.call('POST /v1/auth/sessions',b)).status,200);
 assert.equal((await e.call('GET /v1/me',undefined,undefined,{...e.claims,jti:'new-jwt'})).status,200);
 assert.equal((await e.call('POST /v1/auth/sessions',b,undefined,{...e.claims,origin_jti:'origin-b'})).status,403);
 const a=await e.db.get(u(pid,'AUTH'));await e.db.transact([put(u(pid,'AUTH'),a,{...a.data,deviceGeneration:2})]);assert.equal((await e.call('GET /v1/me')).status,403);assert.equal((await e.call('POST /v1/auth/challenges',{purpose:'SESSION_BIND'})).status,403);});
test('Cognito custom auth challenge is one-use and cannot authenticate unknown user',async()=>{const e=env();await e.register();const trigger=createTrigger(e.db,e.now);const request={userAttributes:{sub:'fake-sub'}};
 const c=await trigger({triggerSource:'CreateAuthChallenge_Authentication',request});const p=c.response.publicChallengeParameters;
 const req={...request,privateChallengeParameters:{id:p.id},challengeAnswer:sign(e.pair,p.message)};
 assert.equal((await trigger({triggerSource:'VerifyAuthChallengeResponse_Authentication',request:req})).response.answerCorrect,true);
 assert.equal((await trigger({triggerSource:'VerifyAuthChallengeResponse_Authentication',request:req})).response.answerCorrect,false);
 assert.equal((await trigger({triggerSource:'VerifyAuthChallengeResponse_Authentication',request:{...req,userNotFound:true}})).response.answerCorrect,false);
 const def=await trigger({triggerSource:'DefineAuthChallenge_Authentication',request:{session:[{challengeName:'CUSTOM_CHALLENGE',challengeResult:true}]}});assert.equal(def.response.issueTokens,true);});
test('profile whitelist and idempotency, name fee not bypassed',async()=>{const e=await ready();const a=await e.call('PATCH /v1/me/profile',{iconId:'owl'},'profile');assert.equal(a.data.iconId,'owl');assert.deepEqual((await e.call('PATCH /v1/me/profile',{iconId:'owl'},'profile')).data,a.data);assert.equal((await e.call('PATCH /v1/me/profile',{iconId:'fox'},'profile')).status,409);assert.equal((await e.call('PATCH /v1/me/profile',{playerName:'変更'},'name')).status,503);assert.equal((await e.call('PATCH /v1/me/profile',{luxBalance:100},'bad')).status,400);});
test('sync/backup and retry preserve state; no wallet mutation',async()=>{const e=await ready(),b={baseSyncVersion:0,changes:{status,challengeProgress:[stage]},appliedRewardIds:[]};const first=await e.call(route,b,'sync-1');assert.equal(first.status,200);assert.equal(first.data.syncVersion,1);assert.deepEqual((await e.call(route,b,'sync-1')).data,first.data);
 const snap=(await e.call('GET /v1/me/backup')).data;assert.deepEqual(snap.backup.challengeProgress,[stage]);assert.equal(snap.serverAssets.luxBalance,0);
 assert.equal((await e.call(route,{...b,changes:{status:{...status,exp:500}}},'sync-1')).status,409);assert.equal((await e.call(route,b,'sync-2')).status,409);assert.equal((await e.call(route,{baseSyncVersion:1,changes:{luxBalance:200},appliedRewardIds:[]},'hack')).status,400);});
test('simultaneous writes with equal syncVersion cannot both commit',async()=>{const e=await ready(),b={baseSyncVersion:0,changes:{status},appliedRewardIds:[]};const results=await Promise.all([e.call(route,b,'a'),e.call(route,b,'b')]);assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);});
test('invalid stages and forged rewards rejected with no partial sync',async()=>{const e=await ready();for(const changes of [{challengeProgress:[{...stage,stageId:'unknown'}]},{challengeProgress:[stage,stage]},{status:{...status,rank:0}}])assert.equal((await e.call(route,{baseSyncVersion:0,changes,appliedRewardIds:[]},'bad')).status,400);assert.equal((await e.call(route,{baseSyncVersion:0,changes:{status},appliedRewardIds:['fake']},'fake')).status,409);assert.equal(data(await e.db.get(u(pid,'SYNC'))).syncVersion,0);});
test('paid high water and reward ACK commit with sync; regression and excess denied',async()=>{const e=await ready();const i=await e.db.get(u(pid,'INVENTORY#PAID')),rs=await e.db.get(u(pid,'REWARD_STATE')),rk=u(pid,'REWARD#r1');await e.db.transact([put(u(pid,'INVENTORY#PAID'),i,{version:1,items:{...i.data.items,HINT:{serverBalance:5,confirmedUsedTotal:0}}}),put(rk,null,{rewardId:'r1',type:'STAMINA',amount:1,status:'PENDING'}),put(u(pid,'REWARD_STATE'),rs,{version:1})]);
 const b={baseSyncVersion:0,changes:{status},appliedRewardIds:['r1'],paidConsumption:[{itemId:'HINT',usedTotal:2}]};const r=await e.call(route,b,'s');assert.equal(r.status,200);assert.deepEqual(r.data.paidInventory.items.find(x=>x.itemId==='HINT'),{itemId:'HINT',serverBalance:3,confirmedUsedTotal:2});assert.equal(data(await e.db.get(rk)).status,'ACKED');assert.deepEqual((await e.call(route,b,'s')).data,r.data);
 for(const usedTotal of [1,6])assert.equal((await e.call(route,{baseSyncVersion:1,changes:{},appliedRewardIds:[],paidConsumption:[{itemId:'HINT',usedTotal}]},'bad-'+usedTotal)).status,409);
});
test('LUX ledger earned-first + FIFO lot, one effect and no negative wallet',async()=>{const e=await ready(),ctx=await A.authorize(e.db,e.claims,config,e.now());const wk=u(pid,'WALLET'),w=await e.db.get(wk);await e.db.transact([put(wk,w,{luxBalance:20,earnedLux:3,version:1}),put(u(pid,'LUX_LOT#a'),null,{state:'ACTIVE',remaining:7,issuedAt:1}),put(u(pid,'LUX_LOT#b'),null,{state:'ACTIVE',remaining:10,issuedAt:2})]);
 const b={offerId:'hint_1',quantity:1,expectedLuxCost:10};const r=await L.redeem(e.db,ctx,'op',b,e.now());assert.equal(r.wallet.luxBalance,10);assert.equal(data(await e.db.get(u(pid,'LUX_LOT#a'))).remaining,0);assert.deepEqual(await L.redeem(e.db,ctx,'op',b,e.now()),r);await L.redeem(e.db,ctx,'op2',b,e.now());await assert.rejects(L.redeem(e.db,ctx,'op3',b,e.now()),{code:'INSUFFICIENT_LUX'});});
test('ranking calendar and score golden vectors agree with prior PoC',()=>{const prior=require('../poc/sync-ranking/domain.cjs');const stages=[{edges:10,retry:0,hint:1,undo:2},{edges:15,retry:2,hint:0,undo:0},{edges:20,retry:5,hint:2,undo:7}];
 assert.equal(R.score(stages,90000),prior.score(stages,90000));const x={playerId:pid,score:77133,elapsedMs:90000,retry:0,hint:1,undo:2,achievedAt:1797580800000};assert.equal(R.orderKey(x),prior.orderKey(x));assert.ok(R.orderKey({...x,score:77134})<R.orderKey(x));
 assert.equal(new Date(R.parse('daily-2026-12-18').startsAt).toISOString(),'2026-12-17T18:00:00.000Z');assert.equal(new Date(R.parse('ranking-2028-02').endsAt).toISOString(),'2028-02-29T15:00:00.000Z');assert.throws(()=>R.parse('daily-2026-02-30'));});
test('missing pack never opens competition / disabled purchase, deletion and exchange',async()=>{const e=await ready();const r=await e.call('GET /v1/rankings/current');assert.equal(r.status,200);assert.equal(r.data.tournaments.length,2);assert.ok(r.data.tournaments.every(t=>t.status!=='OPEN'&&!t.competitionEnabled));for(const route of ['POST /v1/me/purchases','POST /v1/me/lux-redemptions','POST /v1/me/deletion'])assert.equal((await e.call(route,{})).status,503);});
test('short-window limiter atomic, next window expires logically',async()=>{const db=new MemoryStore(),now=1_000_000;await limit(db,'test','192.0.2.1',now,60,1);await assert.rejects(limit(db,'test','192.0.2.1',now,60,1),{code:'RATE_LIMITED'});await limit(db,'test','192.0.2.1',now+60000,60,1);assert.ok(!JSON.stringify([...db.items]).includes('192.0.2.1'));});
test('DynamoDB transaction guard rejects oversized items, duplicates, actions',()=>{const key=u(pid,'test');assert.throws(()=>validate([put(key,null,{blob:'x'.repeat(310*1024)})]),{code:'ITEM_LIMIT'});assert.throws(()=>validate([put(key,null,{}),put(key,null,{})]),{code:'DUPLICATE_TRANSACTION_TARGET'});assert.throws(()=>validate(Array.from({length:91},(_,i)=>put(u(pid,'x'+i),null,{}))),{code:'TRANSACTION_LIMIT'});});
test('Dynamo adapter issues strongly consistent reads and scoped atomic requests',async()=>{
 const {DynamoStore}=require('../src/store.cjs'),SDK=require('../../infra/node_modules/@aws-sdk/client-dynamodb');const calls=[];
 const d=new DynamoStore({send:async cmd=>{calls.push(cmd);return {}; }},{users:'dev-users',rankings:'dev-rankings'},SDK);
 const key=u(pid,'TEST');await d.get(key);assert.equal(calls[0].input.ConsistentRead,true);
 await d.transact([put(key,null,{luxBalance:0,expiresAt:100})]);const item=calls[1].input.TransactItems[0].Put;assert.equal(item.TableName,'dev-users');assert.deepEqual(item.Item.expiresAt,{N:'100'});assert.equal(item.ConditionExpression,'attribute_not_exists(#p)');
});
test('650 fixture stages, regular status and 50 ACKs fit one bounded sync transaction',async()=>{
 const e=await ready(),ctx=await A.authorize(e.db,e.claims,config,e.now()),manifest=new Map(),classicProgress=[],challengeProgress=[];
 for(const [mode,count,out] of [['CLASSIC',500,classicProgress],['CHALLENGE',150,challengeProgress]])for(let i=0;i<count;i++){const stageId=mode+'-'+i;manifest.set(mode+':'+stageId,String(Math.floor(i/100)));out.push({...stage,stageId});}
 for(let i=0;i<50;i++)await e.db.transact([put(u(pid,'REWARD#r'+i),null,{rewardId:'r'+i,type:'STAMINA',amount:1,status:'PENDING'})]);
 const b={baseSyncVersion:0,changes:{status,classicProgress,challengeProgress},appliedRewardIds:Array.from({length:50},(_,i)=>'r'+i)};
 assert.ok(Buffer.byteLength(JSON.stringify(b))<256*1024);const res=await U.sync(e.db,ctx,b,'large',manifest,e.now());assert.equal(res.syncVersion,1);assert.equal(res.pendingRewards.length,0);const restored=await U.snapshot(e.db,ctx,true);assert.equal(restored.backup.classicProgress.length,500);assert.equal(restored.backup.challengeProgress.length,150);
});
test('internal ranking entry changes course atomically, old best/index removed and same course retained',async()=>{
 const e=await ready(),ctx=await A.authorize(e.db,e.claims,config,e.now()),p=R.period('DAILY',e.now()),C=require('../src/competition.cjs');
 const ik=k('rankings',p.pk,'INFO'),ck=d=>k('rankings',p.pk,'COURSE#'+d),ek=k('rankings',p.pk,'ENTRY#'+pid);
 await e.db.transact([put(ik,null,{state:'OPEN',startsAt:p.startsAt,endsAt:p.endsAt}),...['NORMAL','HARD'].map(d=>put(ck(d),null,{activeParticipantCount:0}))]);
 const first=await C.enter(e.db,ctx,p.tournamentId,'entry-1',{difficulty:'NORMAL',expectedEntryGeneration:null},e.now());assert.equal(first.entryGeneration,1);
 const entry=await e.db.get(ek);await e.db.transact([put(ek,entry,{...entry.data,best:{score:1},rankingPk:p.pk+'#NORMAL',rankingOrderKey:'001'})]);
 const same=await C.enter(e.db,ctx,p.tournamentId,'entry-2',{difficulty:'NORMAL',expectedEntryGeneration:1},e.now());assert.equal(same.bestScore,1);
 const changed=await C.enter(e.db,ctx,p.tournamentId,'entry-3',{difficulty:'HARD',expectedEntryGeneration:1},e.now());assert.equal(changed.entryGeneration,2);assert.equal(data(await e.db.get(ek)).rankingOrderKey,undefined);assert.equal(data(await e.db.get(ck('NORMAL'))).activeParticipantCount,0);assert.equal(data(await e.db.get(ck('HARD'))).activeParticipantCount,1);
 await assert.rejects(C.enter(e.db,ctx,p.tournamentId,'late',{difficulty:'NORMAL',expectedEntryGeneration:2},p.endsAt),{code:'TOURNAMENT_CLOSED'});
});
test('internal reward settlement pays LUX once and emits EXP/HINT receipts only after frozen rank',async()=>{
 const e=await ready(),p=R.period('RANKING',e.now()),C=require('../src/competition.cjs'),ik=k('rankings',p.pk,'INFO'),ek=k('rankings',p.pk,'ENTRY#'+pid),fk=k('rankings',p.pk,'SETTLEMENT#MASTER');
 await e.db.transact([put(ik,null,{state:'SETTLING',rewardPolicyVersion:'reward-v1'}),put(ek,null,{difficulty:'MASTER',best:{score:100},finalizedRank:2}),put(fk,null,{state:'FREEZING'})]);
 await assert.rejects(C.distribute(e.db,p.tournamentId,pid,p.endsAt),{code:'RANKS_NOT_FROZEN'});
 const f=await e.db.get(fk);await e.db.transact([put(fk,f,{state:'RANKS_FROZEN'})]);
 assert.deepEqual(await C.distribute(e.db,p.tournamentId,pid,p.endsAt),{lux:100,exp:120,hint:4});
 assert.deepEqual(await C.distribute(e.db,p.tournamentId,pid,p.endsAt),{lux:100,exp:120,hint:4});assert.equal(data(await e.db.get(u(pid,'WALLET'))).luxBalance,100);
 const result=(await e.call('GET /v1/me')).data;assert.deepEqual(result.pendingRewards.map(r=>r.type).sort(),['EXP','HINT']);
});

test('explicit DEV economy route is authenticated, price checked, idempotent and atomic under concurrent overspend',async()=>{
 const e=await ready(true),wk=u(pid,'WALLET'),old=await e.db.get(wk),path='POST /v1/me/lux-redemptions';
 await e.db.transact([put(wk,old,{luxBalance:10,earnedLux:10,version:1})]);
 const b={offerId:'hint_1',quantity:1,expectedLuxCost:10};
 assert.equal((await e.call(path,b)).status,400);
 assert.equal((await e.call(path,b,'unauth',{...e.claims,origin_jti:'unbound'})).status,403);
 assert.equal((await e.call(path,{...b,expectedLuxCost:1},'bad-price')).code,'OFFER_PRICE_CHANGED');
 assert.equal((await e.call(path,{...b,quantity:2},'bad-quantity')).status,400);
 const results=await Promise.all([e.call(path,b,'race-a'),e.call(path,b,'race-b')]);
 assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
 const idx=results.findIndex(x=>x.status===200),op=idx===0?'race-a':'race-b';
 assert.deepEqual((await e.call(path,b,op)).data,results[idx].data);
 assert.equal((await e.call(path,{...b,offerId:'undo_1',expectedLuxCost:5},op)).code,'IDEMPOTENCY_CONFLICT');
 assert.equal(data(await e.db.get(wk)).luxBalance,0);
 assert.equal(data(await e.db.get(u(pid,'INVENTORY#PAID'))).items.HINT.serverBalance,1);
 assert.equal((await e.call('POST /v1/me/purchases',{},'no-purchase')).status,503);
});
test('latest sync replay survives operation TTL deletion; changed payload remains rejected',async()=>{
 const e=await ready(),body={baseSyncVersion:0,changes:{status},appliedRewardIds:[]};
 const first=await e.call(route,body,'ttl-op');assert.equal(first.status,200);
 const key=u(pid,'SYNC#OP#ttl-op'),old=await e.db.get(key);await e.db.transact([del(key,old)]);
 assert.deepEqual((await e.call(route,body,'ttl-op')).data,first.data);
 assert.equal((await e.call(route,{...body,changes:{status:{...status,stamina:4}}},'ttl-op')).code,'IDEMPOTENCY_CONFLICT');
});
