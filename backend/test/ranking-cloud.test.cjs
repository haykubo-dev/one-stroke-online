'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{Readable}=require('node:stream');
const {MemoryStore}=require('./memory.cjs'),{k,u,put,data}=require('../src/core.cjs');
const {DIFFICULTIES}=require('../src/contract.cjs');
const {createWorker,queueKey}=require('../src/ranking-worker.cjs');
const {createPacks,objectKey,packKey}=require('../src/ranking-packs.cjs');
const {createCloudCompetition,cursorDecode,cursorEncode}=require('../src/ranking-cloud.cjs');
const R=require('../src/ranking.cjs'),L=require('../local/ranking-local.cjs');
const sdk=require('../../infra/node_modules/@aws-sdk/client-s3'),{getSignedUrl}=require('../../infra/node_modules/@aws-sdk/s3-request-presigner');
const p=R.parse('daily-2026-12-23'),bucket='oso-dev-ranking-packs-111111111111-ap-northeast-1';
const ik=k('rankings',p.pk,'INFO'),course=d=>k('rankings',p.pk,'COURSE#'+d);
class Store extends MemoryStore{
 async page(table,pk,prefix,{cursor=null,limit=5}={}){const items=(await this.list(table,pk,prefix)).sort((a,b)=>a.sk.localeCompare(b.sk)).filter(x=>!cursor||x.sk>cursor.sk);const page=items.slice(0,limit);return {items:page,cursor:items.length>limit?{pk,sk:page.at(-1).sk}:null};}
 async indexPage(index,scope,after,limit){const rows=(await this.list('rankings',p.pk,'ENTRY#')).map(x=>({...x,...x.data})).filter(x=>x.rankingPk===scope).sort((a,b)=>a.rankingOrderKey.localeCompare(b.rankingOrderKey)).filter(x=>!after||x.rankingOrderKey>after);return {items:rows.slice(0,limit),hasMore:rows.length>limit};}
 async rankBefore(scope,key){return 1+(await this.list('rankings',p.pk,'ENTRY#')).filter(x=>x.data.rankingPk===scope&&x.data.rankingOrderKey<key).length;}
}
async function setup(){
 const db=new Store(),objects=new Map(),ops=[put(ik,null,{state:'SCHEDULED',startsAt:p.startsAt,endsAt:p.endsAt,scoringVersion:'score-v1',rewardPolicyVersion:'reward-v1',packReady:false}),put(queueKey(p),null,{tournamentId:p.tournamentId,startsAt:p.startsAt,endsAt:p.endsAt})];
 for(const d of DIFFICULTIES){const f=L.fixture(p,d),key=objectKey(p,d,f.version);objects.set(key,f.raw);ops.push(put(course(d),null,{activeParticipantCount:0,rankedCount:0}),put(packKey(p,d),null,{version:f.version,contentHash:f.contentHash,s3ObjectKey:key,s3VersionId:'version-1',stageCount:3,readiness:'READY'}));}
 await db.transact(ops);
 const client={send:async cmd=>{assert.equal(cmd.input.VersionId,'version-1');const raw=objects.get(cmd.input.Key);assert(raw);return {VersionId:'version-1',ContentLength:Buffer.byteLength(raw),Body:Readable.from([Buffer.from(raw)])};}};
 const packs=createPacks({db,bucket,client,sdk,sign:async()=>{throw Error('not used');},clock:()=>p.startsAt});
 return {db,packs,objects};
}
test('scheduled open verifies four pinned packs; corrupted S3 content never opens',async()=>{
 const {db,packs,objects}=await setup();let now=p.startsAt;
 const w=createWorker(db,packs,{clock:()=>now});const job={job:'DAILY_OPEN',scheduledTime:new Date(now).toISOString()};
 const key=objectKey(p,'MASTER','local-v1'),raw=objects.get(key);objects.set(key,raw+' ');
 await assert.rejects(w.run(job),/PACK_INVALID/);assert.equal(data(await db.get(ik)).state,'SCHEDULED');
 objects.set(key,raw);assert.equal((await w.run(job)).state,'OPEN');assert.equal(data(await db.get(ik)).packReady,true);
 assert.equal((await w.run(job)).state,'OPEN');await assert.rejects(w.run({...job,scheduledTime:new Date(now-1000).toISOString()}),/BAD_SCHEDULE/);
});
test('worker uses frozen base entries, resumable ranks and exactly-once LUX, cleans evidence TTL',async()=>{
 const {db,packs}=await setup();let now=p.startsAt,stop=false,checks=0;
 let w=createWorker(db,packs,{clock:()=>now,shouldStop:()=>stop&&++checks>2});await w.open(p);
 const players=['aaaaaaaaaaaa','bbbbbbbbbbbb'];
 const c=await db.get(course('NORMAL')),ops=[put(course('NORMAL'),c,{activeParticipantCount:2,rankedCount:2})];
 for(const [j,playerId] of players.entries()){
  const best={playerId,score:100-j,elapsedMs:100,retry:0,hint:0,undo:0,achievedAt:now+1};
  ops.push(put(k('rankings',p.pk,'ENTRY#'+playerId),null,{playerId,difficulty:'NORMAL',best,rankingPk:p.pk+'#NORMAL',rankingOrderKey:R.orderKey(best)}),put(u(playerId,'AUTH'),null,{accountState:'ACTIVE'}),put(u(playerId,'WALLET'),null,{luxBalance:0,earnedLux:0,version:0}),put(u(playerId,'REWARD_STATE'),null,{version:0}));
 }
 const proof=k('rankings',p.pk,'PROOF#x');ops.push(put(proof,null,{chunk:'test'}));await db.transact(ops);
 now=p.endsAt;stop=true;const job={job:'DAILY_CLOSE',scheduledTime:new Date(now).toISOString()};assert.equal((await w.run(job)).resume,true);assert.equal(data(await db.get(ik)).state,'SETTLING');
 stop=false;assert.equal((await w.run({job:'RESUME',tournamentId:p.tournamentId})).state,'CLOSED');
 const rank1=data(await db.get(k('rankings',p.pk,'ENTRY#'+players[0]))),rank2=data(await db.get(k('rankings',p.pk,'ENTRY#'+players[1])));
 assert.equal(rank1.finalizedRank,1);assert.equal(rank2.finalizedRank,2);assert.equal(rank1.rewardState,'GRANTED');
 const balance=data(await db.get(u(players[0],'WALLET'))).luxBalance;assert(balance>0);assert.equal(data(await db.get(proof)).expiresAt,Math.floor(now/1000)+30*86400);assert.equal(await db.get(queueKey(p)),null);
 await w.run(job);assert.equal(data(await db.get(u(players[0],'WALLET'))).luxBalance,balance);
});
test('SDK presign uses exact bucket, version and short deadline without AWS calls',async()=>{
 const {db}=await setup(),client=new sdk.S3Client({region:'ap-northeast-1',credentials:{accessKeyId:'TESTKEY',secretAccessKey:'test-secret',sessionToken:'test-session'}});
 const packs=createPacks({db,bucket,client,sdk,sign:getSignedUrl,clock:()=>p.endsAt-60000});
 const dto=await packs.deliver(data(await db.get(packKey(p,'NORMAL'))),p),url=new URL(dto.downloadUrl);
 assert.equal(url.hostname,bucket+'.s3.ap-northeast-1.amazonaws.com');assert.equal(url.searchParams.get('versionId'),'version-1');assert.equal(url.searchParams.get('X-Amz-Expires'),'60');assert.equal(dto.inlineJson,undefined);
});
test('cloud overview is disabled before worker verifies, invalid cursors are rejected and bound to course',async()=>{
 const {db,packs}=await setup(),adapter=createCloudCompetition(db,packs),ctx={playerId:'aaaaaaaaaaaa'};
 const t=await adapter.handle(17,ctx,{id:p.tournamentId},{},null,null,p.startsAt,p.startsAt);
 assert.equal(t.competitionEnabled,false);await createWorker(db,packs,{clock:()=>p.startsAt}).open(p);
 assert.equal((await adapter.handle(17,ctx,{id:p.tournamentId},{},null,null,p.startsAt,p.startsAt)).competitionEnabled,true);
 const token=await cursorEncode(db,ctx.playerId,'USER#a','abcd',p.startsAt);await assert.rejects(cursorDecode(db,ctx.playerId,token,'USER#b',/^abcd$/,p.startsAt),/INVALID_CURSOR/);await assert.rejects(cursorDecode(db,'bbbbbbbbbbbb',token,'USER#a',/^abcd$/,p.startsAt),/INVALID_CURSOR/);assert.equal(await cursorDecode(db,ctx.playerId,token,'USER#a',/^abcd$/,p.startsAt),'abcd');await assert.rejects(cursorDecode(db,ctx.playerId,token,'USER#a',/^abcd$/,p.startsAt+900000),/INVALID_CURSOR/);
 const b=await adapter.handle(21,ctx,{id:p.tournamentId},{difficulty:'NORMAL'},null,null,p.startsAt,p.startsAt);
 assert.deepEqual(b.leaderboard,[]);assert.equal(b.rankStatus,'PROVISIONAL');
});
