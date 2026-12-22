'use strict';
// Local-only synthetic QA packs and bounded base-table reads; never an AWS Lambda asset.
const {need,int,id,k,u,data,put,check,retry,hash,iso}=require('../src/core.cjs');
const {DIFFICULTIES,REWARDS}=require('../src/contract.cjs');
const R=require('../src/ranking.cjs'),C=require('../src/competition.cjs'),P=require('../src/ranking-play.cjs'),Proof=require('../src/ranking-proof.cjs');
const infoKey=p=>k('rankings',p.pk,'INFO'),courseKey=(p,d)=>k('rankings',p.pk,'COURSE#'+d),packKey=(p,d)=>k('rankings',p.pk,'PUZZLES#'+d);
const exp={DAILY:[10,15,20,30],RANKING:[40,60,80,120]};
const sort=(a,b)=>a.data.rankingOrderKey<b.data.rankingOrderKey?-1:a.data.rankingOrderKey>b.data.rankingOrderKey?1:0;
const rowLimit=1000;
function fixture(p,d){
 const i=DIFFICULTIES.indexOf(d);
 const puzzles=Array.from({length:p.type==='DAILY'?3:10},(_,j)=>{
  // Synthetic Eulerian graphs; finite and connected. A base cycle with edge
  // disjoint triangles adds difficulty. Not curated release content.
  const n=5+i*3+j, nodes=Array.from({length:n},(_,k)=>({id:k,x:Math.round(1000*Math.cos(2*Math.PI*k/n))/1000,y:Math.round(1000*Math.sin(2*Math.PI*k/n))/1000}));
  const edges=nodes.map((v,k)=>({from:v.id,to:(k+1)%n})),used=new Set(edges.map(e=>[e.from,e.to].sort((a,b)=>a-b).join(':')));
  for(let m=0;m<=i;m++){let added=false;for(let a=0;a<n&&!added;a++)for(let b=a+1;b<n&&!added;b++)for(let c=b+1;c<n&&!added;c++){const keys=[a+':'+b,b+':'+c,a+':'+c];if(keys.some(x=>used.has(x)))continue;keys.forEach(x=>used.add(x));edges.push({from:a,to:b},{from:b,to:c},{from:c,to:a});added=true;}}
  return {id:p.tournamentId+'-'+d+'-'+(j+1),schemaVersion:1,mode:'RANKING',difficulty:d,nodes,edges,rules:{undoLimit:null}};
 });
 const raw=JSON.stringify({schemaVersion:1,tournamentId:p.tournamentId,difficulty:d,version:'local-v1',puzzles});return {raw,version:'local-v1',contentHash:hash(raw)};
}
async function loadPack(db,p,d){const pack=data(await db.get(packKey(p,d)));need(pack,'PACK_NOT_REGISTERED',409);return pack;}
async function prepare(db,p,now){
 if(now<p.startsAt||now>=p.endsAt)return;
 await retry(async()=>{
  const info=await db.get(infoKey(p));if(info)return;
  const actions=[put(infoKey(p),null,{state:'OPEN',startsAt:p.startsAt,endsAt:p.endsAt,scoringVersion:'score-v1',rewardPolicyVersion:'reward-v1',fixture:true})];
  for(const d of DIFFICULTIES){const pack=fixture(p,d);Proof.pack(pack.raw,p,d,pack.version,pack.contentHash);actions.push(put(packKey(p,d),null,pack),put(courseKey(p,d),null,{activeParticipantCount:0,rankedCount:0}));}
  await db.transact(actions);
 });
}
async function ready(db,p){
 for(const d of DIFFICULTIES){const pack=await loadPack(db,p,d);Proof.pack(pack.raw,p,d,pack.version,pack.contentHash);need(data(await db.get(courseKey(p,d))),'COURSE_NOT_READY',409);}
}
async function ranked(db,p,d){return (await db.list('rankings',p.pk,'ENTRY#',{max:rowLimit})).filter(r=>r.data.difficulty===d&&r.data.best&&typeof r.data.rankingOrderKey==='string').sort(sort);}
async function entryView(db,ctx,p,final=false){
 const e=data(await db.get(k('rankings',p.pk,'ENTRY#'+ctx.playerId)));if(!e)return null;
 const c=data(await db.get(courseKey(p,e.difficulty)));need(c,'COURSE_NOT_READY',409);
 const rows=e.best?await ranked(db,p,e.difficulty):[],index=rows.findIndex(r=>r.data.playerId===ctx.playerId);
 const rank=e.best?(final?e.finalizedRank??null:index<0?null:index+1):null;
 return {difficulty:e.difficulty,entryGeneration:e.entryGeneration,bestScore:e.best?.score??null,rank,participantCount:c.activeParticipantCount,rankedCount:c.rankedCount,inRewardRange:rank!==null&&rank<=3};
}
async function overview(db,ctx,p,now,details){
 await prepare(db,p,now);
 const base=await R.details(db,ctx,p.tournamentId,now),i=data(await db.get(infoKey(p)));
 let enabled=base.status==='OPEN'&&i?.fixture===true;
 if(enabled){try{await ready(db,p);}catch(e){if(!['PACK_INVALID','PACK_NOT_REGISTERED','COURSE_NOT_READY','INVALID_INPUT'].includes(e.code))throw e;enabled=false;}}
 return {...base,status:base.status==='OPEN'&&!enabled?'SCHEDULED':base.status,competitionEnabled:enabled,reason:enabled?null:base.status==='OPEN'?'PACK_NOT_READY':base.reason,entry:await entryView(db,ctx,p,i?.state==='CLOSED'),localFixture:true,serverNow:iso(now),...(details?{scoringVersion:'score-v1',rewardPolicyVersion:'reward-v1',courses:await Promise.all(DIFFICULTIES.map(async(d,j)=>{const c=data(await db.get(courseKey(p,d)));return {difficulty:d,participantCount:c?.activeParticipantCount??0,rankedCount:c?.rankedCount??0,luxByRank:REWARDS[p.type][d],completionExp:exp[p.type][j],completionHints:p.type==='RANKING'?j+1:0};}))}:{})};
}
function pagination(q,allowed,max){
 need(q&&Object.keys(q).every(k=>allowed.includes(k)||['limit','cursor'].includes(k)));
 const limit=q.limit===undefined?20:Number(q.limit);need(int(limit,max)&&limit>0&&String(limit)===(q.limit??'20'));
 const offset=q.cursor===undefined?0:Number(q.cursor);need(int(offset,rowLimit)&&String(offset)===(q.cursor??'0'));return {limit,offset};
}
async function leaderboard(db,ctx,p,q){
 need(DIFFICULTIES.includes(q?.difficulty));const {limit,offset}=pagination(q,['difficulty'],50);
 const i=data(await db.get(infoKey(p))),c=data(await db.get(courseKey(p,q.difficulty)));need(i&&c,'NOT_FOUND',404);
 const list=await ranked(db,p,q.difficulty),final=i.state==='CLOSED',slice=list.slice(offset,offset+limit);
 const rows=await Promise.all(slice.map(async(r,j)=>{
  const profile=data(await db.get(u(r.data.playerId,'PROFILE')));
  return {rank:final?r.data.finalizedRank:offset+j+1,playerName:profile?.playerName??'—',iconId:profile?.iconId??'default',score:r.data.best.score};
 }));
 const mine=await entryView(db,ctx,p,final);
 return {difficulty:q.difficulty,participantCount:c.activeParticipantCount,rankedCount:c.rankedCount,rankStatus:final?'FINAL':i.state==='SETTLING'?'SETTLING':'PROVISIONAL',leaderboard:rows,myEntry:mine?.difficulty===q.difficulty?mine:null,nextCursor:offset+limit<list.length?String(offset+limit):null};
}
async function history(db,ctx,q){
 const {limit,offset}=pagination(q,['type'],50);need(!q.type||['DAILY','RANKING'].includes(q.type));
 const entries=await db.rankingHistory(ctx.playerId);
 const records=[];
 for(const e of entries){const p=R.parse(e.pk.replace(/^DAILY#/,'daily-').replace(/^RANKING#/,'ranking-'));if(q.type&&p.type!==q.type)continue;
  const i=data(await db.get(infoKey(p)));if(i?.state!=='CLOSED'||!e.data.best||!e.data.finalizedRank)continue;
  const c=data(await db.get(courseKey(p,e.data.difficulty))),b=e.data.best,j=DIFFICULTIES.indexOf(e.data.difficulty);
  records.push({tournamentId:p.tournamentId,type:p.type,difficulty:e.data.difficulty,rank:e.data.finalizedRank,participantCount:c.activeParticipantCount,rankedCount:c.rankedCount,score:b.score,bestTimeMs:b.elapsedMs,retryCount:b.retry,hintCount:b.hint,undoCount:b.undo,rewardGranted:e.data.rewardState==='GRANTED',rewards:{exp:exp[p.type][j],hints:p.type==='RANKING'?j+1:0,lux:REWARDS[p.type][e.data.difficulty][e.data.finalizedRank-1]??0}});
 }
 return {records:records.slice(offset,offset+limit),nextCursor:offset+limit<records.length?String(offset+limit):null};
}
// Manual dev worker. A single INFO CAS linearizes freeze against result acceptance.
// Only validated (synchronous-replayed) records enter this bounded local ranking.
async function settle(db,publicId,now){
 const p=R.parse(publicId),ik=infoKey(p);need(now>=p.endsAt,'TOURNAMENT_NOT_ENDED',409);
 await retry(async()=>{const r=await db.get(ik);need(data(r)?.fixture===true,'PACK_NOT_REGISTERED',409);if(r.data.state==='OPEN')await db.transact([put(ik,r,{...r.data,state:'SETTLING'})]);});
 if(data(await db.get(ik)).state==='CLOSED')return;
 for(const d of DIFFICULTIES){
  const rows=await ranked(db,p,d),fk=k('rankings',p.pk,'SETTLEMENT#'+d);
  for(const [j,r] of rows.entries())await retry(async()=>{const e=await db.get(k('rankings',p.pk,r.sk));need(e.data.rankingOrderKey===r.data.rankingOrderKey,'FROZEN_ENTRY_CHANGED',500);if(e.data.finalizedRank===undefined)await db.transact([put(k('rankings',p.pk,r.sk),e,{...e.data,finalizedRank:j+1})]);else need(e.data.finalizedRank===j+1,'FROZEN_RANK_CHANGED',500);});
  await retry(async()=>{const f=await db.get(fk);if(!f)await db.transact([put(fk,null,{state:'RANKS_FROZEN',rankedCount:rows.length})]);});
  for(const r of rows)await C.distribute(db,publicId,r.data.playerId,now);
 }
 await retry(async()=>{const i=await db.get(ik);if(i.data.state==='SETTLING')await db.transact([put(ik,i,{...i.data,state:'CLOSED',closedAt:iso(now)})]);});
}
const createLocalCompetition=db=>({
 async handle(route,ctx,params,query,body,op,now,acceptedAt){
  if(route===16)return {tournaments:await Promise.all(['DAILY','RANKING'].map(kind=>overview(db,ctx,R.period(kind,now),now,false)))};
  if(route===22)return history(db,ctx,query??{});
  const p=R.parse(params?.id);
  if(route===17)return overview(db,ctx,p,now,true);
  if(route===18){await prepare(db,p,now);await ready(db,p);return C.enter(db,ctx,p.tournamentId,op,body,now);}
  if(route===19){await ready(db,p);return P.start(db,ctx,p.tournamentId,op,body,now,(p,d)=>loadPack(db,p,d));}
  if(route===20)return P.submit(db,ctx,p.tournamentId,params.playId,op,body,acceptedAt,(p,d)=>loadPack(db,p,d));
  if(route===21)return leaderboard(db,ctx,p,query??{});
 }
});
module.exports={createLocalCompetition,fixture,prepare,settle,ranked};
