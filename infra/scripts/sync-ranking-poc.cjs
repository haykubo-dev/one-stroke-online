'use strict';
// Explicit local or disposable AWS execution. Never uses production resources.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {mkdtempSync,rmSync,readFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {setTimeout:sleep}=require('node:timers/promises');
const STS=require('@aws-sdk/client-sts');
const domain=require('../../backend/poc/sync-ranking/domain.cjs');
const {U,R,key,write,value,sync,score,compare,orderKey,enter,start,submit,grantGem,gemReward,entryKey,courseKey,playKey,infoKey,userPk}=domain;
const {SQLiteStore,DynamoStore}=require('./sync-ranking/stores.cjs');
const {Outbox}=require('./sync-ranking/outbox.cjs');
const ROOT=path.resolve(__dirname,'../..');
const mode=process.argv[2];
if(!['--local','--run-disposable-cloud'].includes(mode)||process.argv.length!==3){
  console.error('Usage: node infra/scripts/sync-ranking-poc.cjs --local | --run-disposable-cloud');process.exit(1);
}
const cloud=mode==='--run-disposable-cloud';
const fresh=()=>randomBytes(9).toString('base64url');
const prefix=cloud?'CLOUD':'LOCAL';
let count=0, current='preflight';
async function step(name,fn){
  current=name; console.log('TEST: '+name);await fn();count++;console.log('PASS: '+name);
}
const denied=(fn,code)=>assert.rejects(fn,e=>e.code===code);
const authKey=p=>key(U,userPk(p),'AUTH');
const syncKey=p=>key(U,userPk(p),'SYNC');
const walletKey=p=>key(U,userPk(p),'WALLET');
const status=exp=>({exp,rank:1,stamina:3,staminaRecoveredAt:'2026-12-18T11:10:00Z'});
const prog=(stageId,clearCount=1)=>({stageId,cleared:true,stars:3,bestTimeMs:12540,clearCount});
function chain(id,n){
  return {id,schemaVersion:1,mode:'RANKING',difficulty:'NORMAL',nodes:Array.from({length:n+1},(_,i)=>({id:i,x:i,y:0})),edges:Array.from({length:n},(_,i)=>({from:i,to:i+1}))};
}
const pack={version:'poc-pack-v1',puzzles:[chain('one',20),chain('two',20),chain('three',30)]};
function evidence(elapsedMs=90000,{retry=false}={}){
  const durations=[24000,30000,35000+elapsedMs-90000];
  return {entryGeneration:1,packVersion:pack.version,scoreVersion:1,elapsedMs,transitionElapsedMs:1000,
    stages:pack.puzzles.map((p,i)=>{
      const events=[];const add=(type,node)=>events.push({type,at:events.length*10,...(node===undefined?{}:{node})});
      add('START',0);
      if(i===0){
        add('HINT');add('MOVE',1);add('MOVE',2);add('UNDO');add('UNDO');
        if(retry){add('RETRY');add('START',0);}
      }
      for(let k=1;k<=p.edges.length;k++)add('MOVE',k);
      return {puzzleId:p.id,elapsedMs:durations[i],events};
    })};
}
function makeManifest(){
  const manifest=new Map(), rows={CLASSIC:[],CHALLENGE:[]};
  const catalog=JSON.parse(readFileSync(path.join(ROOT,'public/puzzles/catalog.json'),'utf8'));
  for(const mode of ['CLASSIC','CHALLENGE']){
    const actual=catalog.filter(e=>e.mode===mode).map(e=>e.stageId??e.id);
    assert.ok(actual.every(x=>typeof x==='string'));assert.equal(new Set(actual).size,actual.length);
    // Fixture-only stable assignment for current catalog and a synthetic backlog of >= 1000 stages.
    const ids=[...actual,...Array.from({length:mode==='CLASSIC'?750:250},(_,i)=>'poc-'+mode+'-'+i)];
    for(let i=0;i<ids.length;i++){manifest.set(mode+':'+ids[i],String(1+Math.floor(i/100)).padStart(3,'0'));rows[mode].push(prog(ids[i]));}
    console.log('Catalog '+mode+': '+actual.length+' actual stages; fixture '+ids.length);
  }
  return {manifest,rows};
}
async function seed(db,k,data){await db.transact([write(k,null,data)]);}
async function updated(db,k,patch){
  const old=await db.get(k);await db.transact([write(k,old,{...value(old),...patch})]);
}
async function untilQuery(db,k,expect){
  for(let i=0;i<(cloud?18:1);i++){
    const r=await db.query(k,1);
    if(expect(r))return r;
    if(cloud)await sleep(1500);
  }
  throw Error('Expected query view did not converge (bounded wait)');
}
async function main(){
  execFileSync(process.execPath,[require.resolve('typescript/bin/tsc'),'-p',path.join(ROOT,'infra/tsconfig.sync-ranking-poc.json')],{stdio:'inherit'});
  const template=require('../admin/oso-sync-ranking-poc.json');
  const resources=template.Resources;
  assert.deepEqual(Object.keys(resources).sort(),['Rankings','TesterPolicy','Users']);
  for(const [r,name] of [[resources.Users,'users'],[resources.Rankings,'rankings']]){
    assert.equal(r.Type,'AWS::DynamoDB::Table');assert.equal(r.Properties.TableName,'oso-sync-ranking-poc-'+name);
    assert.equal(r.Properties.BillingMode,'PAY_PER_REQUEST');assert.equal(r.DeletionPolicy,'Delete');
    assert.deepEqual(r.Properties.KeySchema.map(x=>x.AttributeName),['pk','sk']);
  }
  assert.deepEqual(resources.Rankings.Properties.GlobalSecondaryIndexes.map(x=>x.IndexName),['RankingIndex','PlayerHistoryIndex']);
  assert.deepEqual(resources.TesterPolicy.Properties.Users,['one-stroke-dev']);
  assert.ok(resources.TesterPolicy.Properties.PolicyDocument.Statement.every(s=>JSON.stringify(s.Resource).includes('oso-sync-ranking-poc')&&!JSON.stringify(s.Resource).includes('*')&&!JSON.stringify(s.Action).includes('*')));
  console.log('PASS: temporary CloudFormation template static guardrails (not deployed)');
  const {verify}=require('./sync-ranking/replay.cjs');
  const {manifest,rows}=makeManifest();
  const a=fresh(), b=fresh(), c=fresh(), ctx={playerId:a,deviceGeneration:1};
  assert.equal(a.length,12);
  const id='DAILY#2099-01-01#'+fresh(); // synthetic namespace, never a real tournament
  const now=Date.now(), end=now+1200000;
  const db=cloud?new DynamoStore():new SQLiteStore();
  const temp=mkdtempSync(path.join(tmpdir(),'oso-sync-poc-'));let out;
  const first=rows.CLASSIC[0].stageId;
  const req=(base,changes)=>({baseSyncVersion:base,changes,appliedRewardIds:[]});
  try{
    if(cloud){
      assert.equal(process.env.AWS_PROFILE,'oso-dev');
      for(const k of ['AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN','AWS_ENDPOINT_URL','AWS_ENDPOINT_URL_DYNAMODB','AWS_ENDPOINT_URL_STS'])assert.ok(!process.env[k],'Unexpected AWS environment override: '+k);
      const sts=new STS.STSClient({region:'ap-northeast-1'});
      try{const identity=await sts.send(new STS.GetCallerIdentityCommand({}));assert.match(identity.Arn,/^arn:aws:iam::[0-9]{12}:user\/one-stroke-dev$/);}finally{sts.destroy();}
      await db.preflight();
    }
    await step('Fixture setup and isolated identities',async()=>{
      const actions=[];
      for(const pid of [a,b,c]){
        actions.push(write(authKey(pid),null,{accountState:'ACTIVE',deviceGeneration:1}),
          write(syncKey(pid),null,{syncVersion:0}),write(walletKey(pid),null,{gemBalance:0}));
      }
      actions.push(write(infoKey(id),null,{state:'OPEN',startsAt:now-1000,endsAt:end}));
      for(const d of ['NORMAL','HARD','EXPERT','MASTER'])actions.push(write(courseKey(id,d),null,{count:0}));
      await db.transact(actions);
    });
    await step('SQLite outbox persists; ACK loss and newer revision',async()=>{
      const file=path.join(temp,'outbox.sqlite');out=new Outbox(file);out.change(first,prog(first,1));
      const f=out.freeze('s1');out.close();out=new Outbox(file);assert.deepEqual(out.read(),f);
      const r=await sync(db,ctx,f.op,f.body,manifest,now);
      out.change(first,prog(first,2));assert.deepEqual(out.freeze('ignored'),f);
      assert.deepEqual(await sync(db,ctx,f.op,f.body,manifest,now+1),r);
      out.ack(f.op,r);assert.equal(out.get(first).isDirty,1);
      const next=out.freeze('s2');assert.equal(next.body.baseSyncVersion,1);assert.equal(next.body.changes.classicProgress[0].clearCount,2);
      const r2=await sync(db,ctx,next.op,next.body,manifest,now);
      assert.throws(()=>out.ack('s1',r));assert.equal(out.read().op,'s2');
      out.ack(next.op,r2);assert.equal(out.get(first).isDirty,0);assert.equal(out.freeze('empty'),null);
      assert.equal(value(await db.get(syncKey(a))).syncVersion,2);
    });
    await step('Same operation ID different content rejected; old base rejected',async()=>{
      await denied(()=>sync(db,ctx,'s2',req(1,{status:status(5)}),manifest,now),'IDEMPOTENCY_CONFLICT');
      await denied(()=>sync(db,ctx,'stale',req(0,{status:status(5)}),manifest,now),'SYNC_CONFLICT');
    });
    await step('Operation TTL fixture: high-water replay; old operation not reapplied',async()=>{
      await db.remove(key(U,userPk(a),'SYNC#OP#s2'));
      const r=await sync(db,ctx,'s2',req(1,{classicProgress:[prog(first,2)]}),manifest,now);
      assert.equal(r.syncVersion,2);
      await db.remove(key(U,userPk(a),'SYNC#OP#s1'));
      await denied(()=>sync(db,ctx,'s1',req(0,{classicProgress:[prog(first,1)]}),manifest,now),'SYNC_CONFLICT');
    });
    await step('Official assets and invalid stage injection denied',async()=>{
      await denied(()=>sync(db,ctx,'bad1',req(2,{gemBalance:999999}),manifest,now),'INVALID_INPUT');
      await denied(()=>sync(db,ctx,'bad2',req(2,{classicProgress:[prog('not-in-manifest')]}),manifest,now),'INVALID_INPUT');
      assert.equal(value(await db.get(walletKey(a))).gemBalance,0);
    });
    await step('Atomic cancellation across both tables, no partial writes',async()=>{
      const w=await db.get(walletKey(a)), course=await db.get(courseKey(id,'NORMAL'));
      await denied(()=>db.transact([write(walletKey(a),w,{gemBalance:999}),write(courseKey(id,'NORMAL'),{...course,version:9999},{count:999})]),'CAS_CONFLICT');
      assert.equal(value(await db.get(walletKey(a))).gemBalance,0);
      assert.equal(value(await db.get(courseKey(id,'NORMAL'))).count,0);
    });
    await step('Concurrent base-version conflict: only one accepted',async()=>{
      const p=[sync(db,ctx,'race1',req(2,{status:status(3)}),manifest,now),sync(db,ctx,'race2',req(2,{status:status(4)}),manifest,now)];
      const results=await Promise.allSettled(p);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='SYNC_CONFLICT').length,1);
      assert.equal(value(await db.get(syncKey(a))).syncVersion,3);
    });
    await step('Current catalog plus >=1000 synthetic stages: one atomic backup',async()=>{
      const body=req(3,{status:status(100),classicProgress:rows.CLASSIC,challengeProgress:rows.CHALLENGE,freeInventory:{HINT:0}});
      const r=await sync(db,ctx,'backlog',body,manifest,now);assert.equal(r.syncVersion,4);
      const got=await db.query({table:U,pk:userPk(a),prefix:'PROGRESS#'},2);
      const stages=got.items.reduce((n,i)=>n+Object.keys(i.data.stages).length,0);
      assert.equal(stages,rows.CLASSIC.length+rows.CHALLENGE.length);assert.ok(got.pages>1);
      const max=Math.max(...got.items.map(i=>Buffer.byteLength(JSON.stringify(i))));
      console.log('Backlog bytes='+Buffer.byteLength(JSON.stringify(body))+'; blocks='+got.items.length+'; largest logical JSON block='+max+'; read pages='+got.pages);
      assert.equal(value(await db.get(key(U,userPk(a),'INVENTORY#FREE'))).HINT,0);
    });
    await step('Device generation switch denies old sync including prior operation',async()=>{
      await updated(db,authKey(a),{deviceGeneration:2});
      await denied(()=>sync(db,ctx,'late',req(4,{status:status(1000)}),manifest,now),'STALE_GENERATION');
      await denied(()=>sync(db,ctx,'backlog',req(3,{status:status(100),classicProgress:rows.CLASSIC,challengeProgress:rows.CHALLENGE,freeInventory:{HINT:0}}),manifest,now),'STALE_GENERATION');
      ctx.deviceGeneration=2;
    });
    await step('Scoring examples and reward table all courses',async()=>{
      assert.equal(score(verify(pack,evidence(89900)),89900),77157);
      assert.equal(score(verify(pack,evidence()),90000),77133);
      assert.equal(score(verify(pack,evidence(90100)),90100),77109);
      const withRetry=verify(pack,evidence(90000,{retry:true}));assert.equal(withRetry[0].retry,1);assert.equal(withRetry[0].edges,20);
      assert.equal(score(withRetry,90000),77133-2987+1493);
      const all=kind=>['NORMAL','HARD','EXPERT','MASTER'].flatMap(d=>[1,2,3].map(r=>gemReward(kind,d,r))).reduce((a,b)=>a+b);
      assert.equal(all('DAILY#x'),129);assert.equal(all('RANKING#x'),650);assert.equal(129*30+650,4520);
      assert.equal(gemReward('DAILY#x','MASTER',4),0);
    });
    await step('Existing engine replay: reject bad move, incomplete, extra hint, wrong time',async()=>{
      for(const [code,mutate] of [
        ['INVALID_MOVE',x=>x.stages[0].events[2].node=99],
        ['INCOMPLETE',x=>x.stages[0].events.pop()],
        ['HINT_LIMIT',x=>x.stages[0].events.splice(2,0,{type:'HINT',at:10},{type:'HINT',at:10})],
        ['INVALID_TIME',x=>x.elapsedMs++],
        ['INVALID_INPUT',x=>x.stages[0].puzzleId='wrong']
      ]){const e=evidence();mutate(e);assert.throws(()=>verify(pack,e),x=>x.code===code);}
    });
    await step('Replay uses directional, sequence, access and portal engine rules',async()=>{
      const directional=chain('direction-sequence',2);
      directional.nodes.forEach((n,i)=>n.order=i+1);
      directional.edges.forEach(e=>e.direction='forward');
      const access=chain('access',2);access.nodes[0].keyId='key';access.edges[1].lockId='key';
      const portal=chain('portal',3);portal.nodes[1].warpId='warp';portal.nodes[2].warpId='warp';
      portal.edges.splice(1,1);
      const pack2={version:'fixture-rules',puzzles:[directional,access,portal]};
      const body={elapsedMs:3000,transitionElapsedMs:0,stages:pack2.puzzles.map((p,i)=>({puzzleId:p.id,elapsedMs:1000,
        events:[{type:'START',node:0,at:0},{type:'MOVE',node:1,at:10},{type:'MOVE',node:i===2?3:2,at:20}]}))};
      assert.deepEqual(verify(pack2,body).map(x=>x.edges),[2,2,2]);
      const invalid=structuredClone(body);invalid.stages[0].events[0].node=2;
      assert.throws(()=>verify(pack2,invalid),e=>e.code==='INVALID_MOVE');
      const invalid2=structuredClone(body);invalid2.stages[1].events=[{type:'START',node:2,at:0},{type:'MOVE',node:1,at:10}];
      assert.throws(()=>verify(pack2,invalid2),e=>e.code==='INVALID_MOVE');
      const invalid3=evidence(90000,{retry:true});invalid3.stages[0].events.pop();
      assert.throws(()=>verify(pack,invalid3),e=>e.code==='INCOMPLETE');
    });
    await step('Entry and initial result; arbitrary client score rejected',async()=>{
      const e=await enter(db,ctx,id,'entry-a','NORMAL',null,now);
      assert.equal(e.entryGeneration,1);assert.equal(value(await db.get(courseKey(id,'NORMAL'))).count,1);
      assert.deepEqual(await enter(db,ctx,id,'entry-a','NORMAL',null,now),e);
      await start(db,ctx,id,'play-a',pack,now);
      await denied(()=>submit(db,ctx,id,'play-a','result-a',{...evidence(),score:999999},pack,verify,now+100000),'INVALID_INPUT');
      const r=await submit(db,ctx,id,'play-a','result-a',evidence(),pack,verify,now+100000);
      assert.equal(r.score,77133);assert.equal(r.isNewRecord,true);
      assert.deepEqual(await submit(db,ctx,id,'play-a','result-a',evidence(),pack,verify,end+1),r);
      await denied(()=>submit(db,ctx,id,'play-a','result-a',evidence(89900),pack,verify,end+1),'IDEMPOTENCY_CONFLICT');
      await start(db,ctx,id,'worse',pack,now);
      const w=await submit(db,ctx,id,'worse','result-worse',evidence(90100),pack,verify,now+100000);
      assert.equal(w.bestScore,77133);assert.equal(w.isNewRecord,false);
    });
    await step('Tie order and real indexed pagination (cloud mode)',async()=>{
      for(const pid of [b,c]){
        const cx={playerId:pid,deviceGeneration:1};
        await enter(db,cx,id,'entry','NORMAL',null,now);await start(db,cx,id,'play',pack,now);
        await submit(db,cx,id,'play','result',evidence(),pack,verify,now+100000);
      }
      const k={table:R,index:'RankingIndex',pk:id+'#NORMAL'};
      const g=await untilQuery(db,k,r=>r.items.length===3);
      assert.ok(g.pages>=3);
      assert.deepEqual(g.items.map(i=>i.data.playerId),[a,b,c].sort());
      const fixture=Array.from({length:1000},(_,i)=>({playerId:String(i).padStart(12,'0'),score:77000+i%11,elapsedMs:90000+i%13,retry:i%5,hint:i%3,undo:i%7,achievedAt:now+i%17}));
      assert.deepEqual([...fixture].sort(compare).map(x=>x.playerId),[...fixture].sort((a,b)=>orderKey(a)<orderKey(b)?-1:1).map(x=>x.playerId));
      const h=await untilQuery(db,{table:R,index:'PlayerHistoryIndex',pk:userPk(a)},x=>x.items.length===1);
      assert.equal(h.items[0].data.playerId,a);
    });
    await step('Re-entry resets index & counts; stale play and late first result denied',async()=>{
      await start(db,ctx,id,'old-course',pack,now);
      const n=await enter(db,ctx,id,'switch','HARD',1,now+110000);
      assert.equal(n.entryGeneration,2);assert.equal(n.best,null);
      assert.equal(value(await db.get(courseKey(id,'NORMAL'))).count,2);
      assert.equal(value(await db.get(courseKey(id,'HARD'))).count,1);
      await denied(()=>submit(db,ctx,id,'old-course','old-result',evidence(),pack,verify,now+120000),'STALE_GENERATION');
      const g=await untilQuery(db,{table:R,index:'RankingIndex',pk:id+'#NORMAL'},x=>x.items.length===2&&x.items.every(i=>i.data.playerId!==a));assert.equal(g.items.length,2);
      assert.equal((await db.query({table:R,index:'RankingIndex',pk:id+'#HARD'})).items.length,0);
      await start(db,ctx,id,'late-play',pack,now+120000);
      await denied(()=>submit(db,ctx,id,'late-play','late-result',{...evidence(),entryGeneration:2},pack,verify,end+1),'TOURNAMENT_CLOSED');
    });
    await step('Frozen base entries settle; GEM exactly once across both tables',async()=>{
      await updated(db,infoKey(id),{state:'SETTLING'});
      const base=await db.query({table:R,pk:id,prefix:'ENTRY#'},1);
      const valid=base.items.filter(i=>i.data.best&&i.data.difficulty==='NORMAL').sort((a,b)=>compare(a.data.best,b.data.best));
      assert.equal(valid.length,2);
      for(let i=0;i<valid.length;i++){
        const p=valid[i].data.playerId;await updated(db,entryKey(id,p),{finalizedRank:i+1});
      }
      const winner=valid[0].data.playerId, runner=valid[1].data.playerId;
      const repeated=await Promise.all([grantGem(db,id,winner),grantGem(db,id,winner)]);
      assert.deepEqual(repeated,[3,3]);assert.equal(value(await db.get(walletKey(winner))).gemBalance,3);
      assert.equal(await grantGem(db,id,runner),2);assert.equal(await grantGem(db,id,runner),2);
      assert.equal(value(await db.get(walletKey(runner))).gemBalance,2);
      assert.equal(value(await db.get(key(U,userPk(winner),'REWARD#'+id+'#GEM'))).amount,3);
      assert.equal(value(await db.get(entryKey(id,winner))).gemRewardGranted,true);
      await denied(()=>grantGem(db,id,a),'NO_VALID_RECORD');
      assert.equal(value(await db.get(walletKey(a))).gemBalance,0);
    });
    if(cloud)console.log('Successful AWS response capacity units (not total bill): '+JSON.stringify(db.units));
    console.log(prefix+' SYNC/RANKING POC PASS ('+count+' scenarios; '+(cloud?'real DynamoDB + Node SQLite':'Node SQLite transaction model')+')');
  }finally{
    out?.close();db.close();rmSync(temp,{recursive:true,force:true});
    if(cloud)console.log('Cleanup required: delete ONLY stack oso-sync-ranking-poc in CloudFormation after collecting results (including on failure).');
  }
}
main().catch(e=>{console.error('FAIL: '+current+' / '+(e.code||e.name)+': '+e.message);process.exitCode=1;});
