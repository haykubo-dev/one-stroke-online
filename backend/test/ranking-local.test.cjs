'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {startLocal}=require('../local/server.cjs'),{LocalStore}=require('../local/sqlite-store.cjs');
const L=require('../local/ranking-local.cjs'),R=require('../src/ranking.cjs'),Proof=require('../src/ranking-proof.cjs'),Play=require('../src/ranking-play.cjs');
const {data,k,u,put,hash}=require('../src/core.cjs');
const {MemoryStore}=require('./memory.cjs');
function proof(p){
 // Hierholzer: generate a valid route only from the received graph.
 const graph=new Map(p.nodes.map(n=>[n.id,[]])),used=new Set();
 p.edges.forEach((e,i)=>{graph.get(e.from).push([e.to,i]);graph.get(e.to).push([e.from,i]);});
 const stack=[p.nodes[0].id],route=[];while(stack.length){const at=stack.at(-1),e=graph.get(at).find(([,i])=>!used.has(i));if(e){used.add(e[1]);stack.push(e[0]);}else route.push(stack.pop());}route.reverse();
 const actions=route.map((n,i)=>[i?'m':'s',i*10,n]),elapsedMs=(route.length-1)*10;
 return {puzzleId:p.id,elapsedMs,retryCount:0,hintCount:0,undoCount:0,actions};
}
function completion(start,extra=0){
 const raw=start.puzzlePack.inlineJson;
 assert.equal(hash(raw),start.puzzlePack.contentHash);
 const stages=JSON.parse(raw).puzzles.map(proof);
 return {outcome:'COMPLETED',entryGeneration:start.entryGeneration,elapsedMs:stages.reduce((n,s)=>n+s.elapsedMs,0)+extra,stages,transitionElapsedMs:extra};
}
test('all 8 synthetic packs: valid Eulerian routes, hash, exact stage count; invalid edge/time/hint and counters fail',()=>{
 for(const kind of ['DAILY','RANKING'])for(const d of ['NORMAL','HARD','EXPERT','MASTER']){
  const p=R.period(kind,Date.parse('2026-12-22T10:00:00Z')),raw=L.fixture(p,d),pack=Proof.pack(raw.raw,p,d,raw.version,raw.contentHash);
  const s=proof(pack.puzzles[0]);assert.equal(Proof.stage(s,pack.puzzles[0]).edges,pack.puzzles[0].edges.length);
  assert.throws(()=>Proof.stage({...s,hintCount:1},pack.puzzles[0]),/INVALID_RESULT/);
  assert.throws(()=>Proof.stage({...s,actions:[...s.actions.slice(0,1),['m',10,999],...s.actions.slice(2)]},pack.puzzles[0]),/INVALID_PROOF/);
  assert.throws(()=>Proof.stage({...s,actions:[['h',0],['h',0],['h',0],...s.actions],hintCount:3},pack.puzzles[0]),/INVALID_PROOF/);
  assert.throws(()=>Proof.pack(raw.raw+' ',p,d,raw.version,raw.contentHash),/PACK_INVALID/);
  const stages=pack.puzzles.map(proof),body={outcome:'COMPLETED',entryGeneration:1,elapsedMs:stages.reduce((n,s)=>n+s.elapsedMs,0),transitionElapsedMs:0,stages};
  assert.throws(()=>Proof.result(body,pack,1000,700),/INVALID_TIME/);
  assert.equal(Proof.result(body,pack,1000,100000).length,stages.length);
 }
});
test('retry and undo are replayed; repeated edge is not valid unless undone or retried',()=>{
 const p=R.period('DAILY',Date.parse('2026-12-22T10:00:00Z')),pack=L.fixture(p,'NORMAL'),puzzle=JSON.parse(pack.raw).puzzles[0],s=proof(puzzle);
 const [first,second]=s.actions;
 const prefix=[first,second,['u',10],second,['r',10],['h',10]];
 const tail=s.actions.map(a=>[a[0],a[1]+10,...a.slice(2)]);
 assert.deepEqual(Proof.stage({...s,actions:[...prefix,...tail],elapsedMs:s.elapsedMs+10,retryCount:1,undoCount:1,hintCount:1},puzzle),{edges:puzzle.edges.length,retry:1,hint:1,undo:1});
 assert.throws(()=>Proof.stage({...s,actions:[first,second,['m',10,first[2]],...s.actions.slice(2)]},puzzle),/INVALID_PROOF/);
});
test('real local HTTP: authenticated entry/start/replay, forged result, server score, PB, course reset, rank, deadline replay, settlement and history',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oso-ranking-')),file=path.join(dir,'dev.sqlite');let app,db;
 let now=Date.parse('2026-12-22T14:54:00Z'); // close to JST midnight
 const p=R.period('DAILY',now),base='/v1/rankings/'+p.tournamentId,player='rANK12345678';
 const pair=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),sign=m=>crypto.sign('sha256',Buffer.from(m,'base64url'),pair.privateKey).toString('base64url');
 let token=null;
 async function req(method,pathname,body,op){
  const res=await fetch(app.origin+pathname,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{}),...(op?{'idempotency-key':op}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const j=await res.json();return {status:res.status,code:j.result.code,data:j.data};
 }
 const post=(pathname,body,op)=>req('POST',pathname,body,op),putReq=(pathname,body,op)=>req('PUT',pathname,body,op),get=p=>req('GET',p);
 const ok=r=>{assert(r.status<300,JSON.stringify(r));return r.data;};
 try{
  app=await startLocal({port:0,file,clock:()=>now});
  assert.equal((await get('/v1/rankings/current')).status,401);
  const c=ok(await post('/v1/auth/guest/challenge',{playerId:player,playerName:'Ranker',iconId:'fox',installationId:'rank-dev',publicKey:pair.publicKey.export({format:'jwk'})}));
  const reg=ok(await post('/v1/auth/guest/register',{registrationId:c.registrationId,signature:sign(c.signingPayload)},'reg'));
  const auth=ok(await post('/__oso_local/auth/challenge',{username:reg.authUsername}));token=ok(await post('/__oso_local/auth/respond',{sessionId:auth.sessionId,signature:sign(auth.signingPayload)})).accessToken;
  const bind=ok(await post('/v1/auth/challenges',{purpose:'SESSION_BIND'}));ok(await post('/v1/auth/sessions',{challengeId:bind.challengeId,signature:sign(bind.signingPayload)}));
  const current=ok(await get('/v1/rankings/current'));assert.equal(current.tournaments.length,2);assert(current.tournaments.every(t=>t.competitionEnabled&&t.status==='OPEN'));
  assert.equal((await get(base)).data.courses.length,4);
  const entry={difficulty:'NORMAL',expectedEntryGeneration:null};
  assert.equal((await post(base+'/plays',{entryGeneration:1,cachedPuzzleVersion:null},'notentered')).status,409);
  const e=ok(await putReq(base+'/entry',entry,'entry'));assert.equal(e.participantCount,1);assert.deepEqual(ok(await putReq(base+'/entry',entry,'entry')),e);
  const begin=()=>post(base+'/plays',{entryGeneration:1,cachedPuzzleVersion:null},'start1');
  const s=ok(await begin());assert.equal(ok(await begin()).playId,s.playId);
  const b=completion(s),url=base+'/plays/'+s.playId+'/result';now+=5000;
  assert.equal((await putReq(url,{...b,score:99999999},'forged')).status,400);
  const invalid=structuredClone(b);invalid.stages[0].actions[1][2]=999;
  assert.equal((await putReq(url,invalid,'forged2')).status,409);
  const r=ok(await putReq(url,b,'result1')),pack=JSON.parse(s.puzzlePack.inlineJson);
  assert.equal(r.score,R.score(pack.puzzles.map(p=>({edges:p.edges.length,retry:0,hint:0,undo:0})),b.elapsedMs));assert(r.isNewRecord);
  assert.deepEqual(ok(await putReq(url,b,'result1')),r);
  assert.equal((await putReq(url,{...b,elapsedMs:b.elapsedMs+1},'result1')).status,409);
  const board=ok(await get(base+'/leaderboard?difficulty=NORMAL'));assert.equal(board.leaderboard[0].score,r.score);assert.equal(board.myEntry.rank,1);assert.equal(board.rankedCount,1);
  const slower=ok(await post(base+'/plays',{entryGeneration:1,cachedPuzzleVersion:null},'start2'));now+=5000;
  const slowerResult=ok(await putReq(base+'/plays/'+slower.playId+'/result',completion(slower,1000),'result2'));assert.equal(slowerResult.isNewRecord,false);assert.equal(slowerResult.bestScore,r.score);
  const abandoned=ok(await post(base+'/plays',{entryGeneration:1,cachedPuzzleVersion:null},'start3'));
  const abandonedResult=ok(await putReq(base+'/plays/'+abandoned.playId+'/result',{outcome:'ABANDONED',entryGeneration:1},'abandon'));assert.equal(abandonedResult.bestScore,r.score);
  const old=ok(await post(base+'/plays',{entryGeneration:1,cachedPuzzleVersion:null},'start4'));
  const switched=ok(await putReq(base+'/entry',{difficulty:'HARD',expectedEntryGeneration:1},'switch'));assert.equal(switched.entryGeneration,2);
  assert.equal(ok(await get(base+'/leaderboard?difficulty=NORMAL')).rankedCount,0);
  assert.equal((await putReq(base+'/plays/'+old.playId+'/result',completion(old),'old')).status,409);
  const back=ok(await putReq(base+'/entry',{difficulty:'NORMAL',expectedEntryGeneration:2},'switchback'));assert.equal(back.bestScore,null);
  const final=ok(await post(base+'/plays',{entryGeneration:3,cachedPuzzleVersion:null},'start5'));now+=5000;
  const last=completion(final),lastUrl=base+'/plays/'+final.playId+'/result',lastR=ok(await putReq(lastUrl,last,'last'));
  const unaccepted=ok(await post(base+'/plays',{entryGeneration:3,cachedPuzzleVersion:null},'start6'));now=p.endsAt;
  assert.equal((await putReq(base+'/plays/'+unaccepted.playId+'/result',completion(unaccepted),'late')).status,409);
  assert.deepEqual(ok(await putReq(lastUrl,last,'last')),lastR);
  db=new LocalStore(file);await L.settle(db,p.tournamentId,now);await L.settle(db,p.tournamentId,now);
  assert.equal(data(await db.get(u(player,'WALLET'))).luxBalance,3);
  assert.equal(ok(await get(base+'/leaderboard?difficulty=NORMAL')).rankStatus,'FINAL');
  const h=ok(await get('/v1/me/ranking-history?type=DAILY'));assert.equal(h.records.length,1);assert.equal(h.records[0].rewards.lux,3);assert.equal(h.records[0].rank,1);
  assert.equal(ok(await get('/v1/me')).pendingRewards[0].type,'EXP');

 }finally{if(app)await app.close();if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('approved deadline policy: accepted before end can commit after end, freeze wins CAS race, same result retry survives freeze',async()=>{
 const C=require('../src/competition.cjs'),db=new MemoryStore(),playerId='TEST12345678',ak=u(playerId,'AUTH'),ctx={playerId,deviceGeneration:1,auth:{version:1}};
 await db.transact([put(ak,null,{accountState:'ACTIVE',deviceGeneration:1})]);
 const now=Date.parse('2026-12-22T14:59:50Z'),p=R.period('DAILY',now),ik=k('rankings',p.pk,'INFO');
 await L.prepare(db,p,now);await C.enter(db,ctx,p.tournamentId,'e',{difficulty:'NORMAL',expectedEntryGeneration:null},now);
 const load=(p,d)=>db.get(k('rankings',p.pk,'PUZZLES#'+d)).then(data);
 const issued=await Play.start(db,ctx,p.tournamentId,'s',{entryGeneration:1,cachedPuzzleVersion:null},now,load);
 const b=completion(issued);
 const r=await Play.submit(db,ctx,p.tournamentId,issued.playId,'r',b,p.endsAt-1,load);assert(r.isNewRecord);
 const late=await Play.start(db,ctx,p.tournamentId,'s2',{entryGeneration:1,cachedPuzzleVersion:null},now,load);
 await assert.rejects(Play.submit(db,ctx,p.tournamentId,late.playId,'late',completion(late),p.endsAt,load),{code:'TOURNAMENT_CLOSED'});
 const original=db.transact.bind(db);
 let frozen=false;db.transact=async actions=>{
  if(!frozen&&actions.some(a=>a.sk.startsWith('PLAY#')&&a.item?.data.state==='VALID')){
   frozen=true;const i=await db.get(ik);await original([put(ik,i,{...i.data,state:'SETTLING'})]);
  }
  return original(actions);
 };
 await assert.rejects(Play.submit(db,ctx,p.tournamentId,late.playId,'freeze',completion(late),p.endsAt-1,load),{code:'TOURNAMENT_CLOSED'});
 assert(frozen);assert.deepEqual(await Play.submit(db,ctx,p.tournamentId,issued.playId,'r',b,p.endsAt+5000,load),r);
 assert.equal(data(await db.get(k('rankings',p.pk,'PLAY#'+late.playId))).state,'STARTED');
});
test('two participants share the same pack; score and tie ordering, provisional rank, page boundary and switch counts',async()=>{
 const C=require('../src/competition.cjs'),db=new MemoryStore(),now=Date.parse('2026-12-22T10:00:00Z'),p=R.period('DAILY',now),adapter=L.createLocalCompetition(db);
 const users=['RANKUSER0001','RANKUSER0002'].map(playerId=>({playerId,deviceGeneration:1,auth:{version:1}}));
 for(const [i,ctx] of users.entries()){
  await db.transact([put(u(ctx.playerId,'AUTH'),null,{accountState:'ACTIVE',deviceGeneration:1}),put(u(ctx.playerId,'PROFILE'),null,{playerName:'QA '+i,iconId:'fox'})]);
 }
 await L.prepare(db,p,now);
 const starts=[];
 for(const ctx of users){await C.enter(db,ctx,p.tournamentId,'e',{difficulty:'NORMAL',expectedEntryGeneration:null},now);starts.push(await adapter.handle(19,ctx,{id:p.tournamentId},{},{entryGeneration:1,cachedPuzzleVersion:null},'s',now,now));}
 assert.equal(starts[0].puzzlePack.contentHash,starts[1].puzzlePack.contentHash);
 const [a,b]=users;const slower=completion(starts[0],1000),faster=completion(starts[1]);
 const ra=await adapter.handle(20,a,{id:p.tournamentId,playId:starts[0].playId},{},slower,'res',now+3000,now+3000);assert.equal(ra.rank,1);
 const rb=await adapter.handle(20,b,{id:p.tournamentId,playId:starts[1].playId},{},faster,'res',now+3000,now+3000);assert.equal(rb.rank,1);assert(rb.score>ra.score);
 const one=await adapter.handle(21,a,{id:p.tournamentId},{difficulty:'NORMAL',limit:'1'},null,null,now+3000,now+3000);
 assert.equal(one.leaderboard[0].playerName,'QA 1');assert.equal(one.myEntry.rank,2);assert.equal(one.participantCount,2);assert.equal(one.rankedCount,2);assert.equal(one.nextCursor,'1');
 const two=await adapter.handle(21,a,{id:p.tournamentId},{difficulty:'NORMAL',cursor:one.nextCursor,limit:'1'},null,null,now+3000,now+3000);assert.equal(two.leaderboard[0].playerName,'QA 0');assert.equal(two.nextCursor,null);
 await C.enter(db,b,p.tournamentId,'change',{difficulty:'HARD',expectedEntryGeneration:1},now+4000);
 const changed=await adapter.handle(21,a,{id:p.tournamentId},{difficulty:'NORMAL'},null,null,now+4000,now+4000);assert.equal(changed.myEntry.rank,1);assert.equal(changed.participantCount,1);assert.equal(changed.rankedCount,1);
});
