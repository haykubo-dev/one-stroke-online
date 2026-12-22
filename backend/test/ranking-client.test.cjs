'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ts=require('../../infra/node_modules/typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:false}}).outputText,f);
const {RankingClient,verifyPack}=require('../../src/services/online/rankingClient.ts'),{OnlineError}=require('../../src/services/online/session.ts');
const {openLocalScope}=require('../../src/features/storage/repository.ts');
const L=require('../local/ranking-local.cjs'),R=require('../src/ranking.cjs');
test('ranking journal persists operation before sending, retries identical body after network loss, refuses second pending write and verifies exact pack hash',async()=>{
 const backing=new Map(),store={getItem:k=>backing.get(k)??null,setItem:(k,v)=>backing.set(k,v),removeItem:k=>backing.delete(k)};
 openLocalScope(store);const period=R.period('DAILY',Date.parse('2026-12-22T10:00:00Z')),t={tournamentId:period.tournamentId,entry:{entryGeneration:1,difficulty:'NORMAL'},stageCount:3,endsAt:new Date(period.endsAt).toISOString()};
 const raw=L.fixture(period,'NORMAL'),started={playId:'a',entryGeneration:1,stageCount:3,endsAt:t.endsAt,scoringVersion:'score-v1',puzzlePack:{...raw,inlineJson:raw.raw}};
 assert.equal((await verifyPack(t,started)).length,3);await assert.rejects(verifyPack(t,{...started,puzzlePack:{...started.puzzlePack,inlineJson:raw.raw+' '}}),/PACK_HASH_MISMATCH/);
 let fail=true;const calls=[];
 const session={ranking:async(method,path,opts)=>{calls.push({method,path,opts});assert(JSON.parse(backing.get('oso-local-api-v1')).one_stroke_ranking_v1);if(fail)throw new OnlineError('NETWORK_ERROR');return {score:100};}};
 let client=new RankingClient(session);
 const result={outcome:'ABANDONED',entryGeneration:1};
 await assert.rejects(client.submit(t,started,result),/NETWORK_ERROR/);const saved=client.pending;assert(saved);
 assert.throws(()=>client.start(t),/RANKING_PENDING/);
 client=new RankingClient(session);fail=false;const retry=await client.resume();
 assert.deepEqual(calls[0],calls[1]);assert.equal(retry.pending.operationId,saved.operationId);assert.equal(client.pending,null);
});
test('signed pack download failure keeps start journal; same start retries and strips URL',async()=>{
 const p=R.parse('daily-2026-12-23'),t={tournamentId:p.tournamentId,entry:{entryGeneration:1,difficulty:'NORMAL'},stageCount:3,endsAt:new Date(p.endsAt).toISOString()};
 const pack=L.fixture(p,'NORMAL'),calls=[];let fail=true;
 const session={ranking:async(_m,_p,options)=>{calls.push(options);return {playId:'a',entryGeneration:1,stageCount:3,endsAt:t.endsAt,scoringVersion:'score-v1',puzzlePack:{version:pack.version,contentHash:pack.contentHash,downloadUrl:'https://example.invalid/ranking-puzzles/daily/2026-12-23/local-v1/normal.json?test=signed'}};},
 downloadRankingPack:async()=>{if(fail)throw new OnlineError('NETWORK_ERROR');return pack.raw;}};
 const client=new RankingClient(session);await assert.rejects(client.start(t),/NETWORK_ERROR/);assert(client.pending);assert(!JSON.stringify(client.pending).includes('signed'));
 fail=false;const {response}=await client.resume();assert.deepEqual(calls[0],calls[1]);assert.equal(response.puzzlePack.downloadUrl,undefined);assert.equal((await verifyPack(t,response)).length,3);assert.equal(client.pending,null);
});
