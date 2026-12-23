'use strict';
// Shared competition domain: trusted pack provider + conditional base-table writes.
// The local adapter is the only caller until AWS storage/clock/settlement gates pass.
const {need,fields,id,int,k,u,data,put,check,retry,hash,operation,iso,uuid}=require('./core.cjs');
const {guards}=require('./auth.cjs');
const {reference}=require('./account-refs.cjs');
const R=require('./ranking.cjs'),Proof=require('./ranking-proof.cjs');
const infoKey=p=>k('rankings',p.pk,'INFO'),entryKey=(p,id)=>k('rankings',p.pk,'ENTRY#'+id),
 courseKey=(p,d)=>k('rankings',p.pk,'COURSE#'+d),playKey=(p,id)=>k('rankings',p.pk,'PLAY#'+id);
const available=(p,info,now)=>data(info)?.state==='OPEN'&&data(info).startsAt===p.startsAt&&data(info).endsAt===p.endsAt&&now>=p.startsAt&&now<p.endsAt;
async function start(db,ctx,tournamentId,op,b,now,loadPack,deliver=null){
 fields(b,['entryGeneration','cachedPuzzleVersion'],['entryGeneration','cachedPuzzleVersion']);
 need(id(op)&&int(b.entryGeneration)&&b.entryGeneration>0&&(b.cachedPuzzleVersion===null||id(b.cachedPuzzleVersion)));
 const p=R.parse(tournamentId),ik=infoKey(p),ek=entryKey(p,ctx.playerId),ok=k('rankings',p.pk,'OP#PLAY#'+ctx.playerId+'#'+op),fp=hash([ctx.deviceGeneration,b]);
 return retry(async()=>{
  const [i,e,o]=await Promise.all([ik,ek,ok].map(key=>db.get(key)));
  need((!deliver||data(i)?.packReady===true)&&available(p,i,now),'TOURNAMENT_CLOSED',409);
  need(data(e)?.entryGeneration===b.entryGeneration,'ENTRY_CONFLICT',409);
  const course=data(await db.get(courseKey(p,e.data.difficulty)));need(course,'COURSE_NOT_READY',409);
  const pack=await loadPack(p,e.data.difficulty);Proof.pack(pack.raw,p,e.data.difficulty,pack.version,pack.contentHash);
  const packDto=()=>deliver?deliver(pack,p):{version:pack.version,contentHash:pack.contentHash,downloadUrl:null,urlExpiresAt:null,inlineJson:pack.raw};
  if(o){const saved=operation(o,fp);need(e.data.activePlayId===saved.playId&&saved.puzzlePack.contentHash===pack.contentHash,'PLAY_INVALIDATED',409);const prior=data(await db.get(playKey(p,saved.playId)));need(prior?.state==='STARTED','PLAY_INVALIDATED',409);return {...saved,puzzlePack:await packDto()};}
  const playId=uuid(),pk=playKey(p,playId),result={playId,entryGeneration:e.data.entryGeneration,stageCount:p.type==='DAILY'?3:10,serverIssuedAt:iso(now),endsAt:iso(p.endsAt),scoringVersion:'score-v1',puzzlePack:{version:pack.version,contentHash:pack.contentHash}};
  await db.transact([...guards(ctx),check(ik,i),put(ek,e,{...e.data,activePlayId:playId}),put(pk,null,{playerId:ctx.playerId,deviceGeneration:ctx.deviceGeneration,entryGeneration:e.data.entryGeneration,difficulty:e.data.difficulty,issuedAt:now,version:pack.version,contentHash:pack.contentHash,state:'STARTED'}),put(ok,null,{fingerprint:fp,result}),reference(ctx.playerId,'PLAY',pk)]);
  return {...result,puzzlePack:await packDto()};
 });
}
async function submit(db,ctx,tournamentId,playId,op,b,acceptedAt,loadPack,{rankReader=null,requirePackReady=false}={}){
 need(id(playId)&&id(op));const p=R.parse(tournamentId),ik=infoKey(p),ek=entryKey(p,ctx.playerId),pk=playKey(p,playId),ok=k('rankings',p.pk,'OP#RESULT#'+ctx.playerId+'#'+op),fp=hash([ctx.deviceGeneration,playId,b]);
 return retry(async()=>{
  const [i,e,play,o]=await Promise.all([ik,ek,pk,ok].map(key=>db.get(key)));
  if(o)return operation(o,fp); // same durable acceptance, even after deadline or course switch
  need((!requirePackReady||data(i)?.packReady===true)&&available(p,i,acceptedAt),'TOURNAMENT_CLOSED',409);
  const a=data(play),entry=data(e);
  need(a&&a.playerId===ctx.playerId&&a.deviceGeneration===ctx.deviceGeneration,'PLAY_NOT_FOUND',404);
  need(a.state==='STARTED'&&entry?.activePlayId===playId&&a.entryGeneration===entry.entryGeneration&&a.entryGeneration===b?.entryGeneration,'PLAY_INVALIDATED',409);
  const pack=await loadPack(p,a.difficulty);need(pack.version===a.version&&pack.contentHash===a.contentHash,'PACK_INVALID',409);
  const verified=Proof.result(b,Proof.pack(pack.raw,p,a.difficulty,a.version,a.contentHash),a.issuedAt,acceptedAt);
  const ck=courseKey(p,a.difficulty),c=await db.get(ck);need(c&&int(c.data.rankedCount)&&int(c.data.activeParticipantCount),'COURSE_NOT_READY',409);
  let best=entry.best,isNewRecord=false,rec=null;
  if(verified){
   rec={score:R.score(verified,b.elapsedMs),elapsedMs:b.elapsedMs,retry:verified.reduce((n,s)=>n+s.retry,0),hint:verified.reduce((n,s)=>n+s.hint,0),undo:verified.reduce((n,s)=>n+s.undo,0),achievedAt:acceptedAt,playerId:ctx.playerId};
   isNewRecord=!best||R.orderKey(rec)<R.orderKey(best);if(isNewRecord)best=rec;
  }
  const rankedCount=c.data.rankedCount+(isNewRecord&&!entry.best?1:0);
  const next={...entry,state:best?'RANKED':'ENTERED',activePlayId:null,best,...(best?{rankingPk:p.pk+'#'+a.difficulty,rankingOrderKey:R.orderKey(best)}:{})};
  // Bounded LOCAL base-table rank. Each result and course change writes COURSE,
  // so its CAS prevents accepting a stale cohort snapshot during this transaction.
  // AWS must replace this read strategy with the configured GSI/read model.
  const rank=best?(rankReader?await rankReader(p.pk+'#'+a.difficulty,R.orderKey(best)).catch(()=>null):1+(await db.list('rankings',p.pk,'ENTRY#',{max:1000})).filter(x=>x.data.playerId!==ctx.playerId&&x.data.difficulty===a.difficulty&&x.data.rankingOrderKey&&x.data.rankingOrderKey<R.orderKey(best)).length):null;
  const result={score:rec?.score??null,bestScore:best?.score??null,isNewRecord,rank,rankStatus:'PROVISIONAL',participantCount:c.data.activeParticipantCount,rankedCount,acceptedAt:iso(acceptedAt)};
  // Keep evidence in separately bounded string chunks per stage: never put the
  // entire 512 KiB body in a single DynamoDB item. CAS with INFO fences freeze.
  const evidence=[];
  if(verified)for(const [j,s] of b.stages.entries()){
   const raw=JSON.stringify(s),chunks=raw.match(/[\s\S]{1,60000}/g)??[];
   for(const [n,chunk] of chunks.entries())evidence.push(put(k('rankings',p.pk,'PROOF#'+playId+'#'+j+'#'+n),null,{chunk}));
  }
  await db.transact([...guards(ctx),check(ik,i),put(ek,e,next),put(ck,c,{...c.data,rankedCount}),put(pk,play,{...a,state:verified?'VALID':'ABANDONED',acceptedAt,proofHash:hash(b),evidenceParts:evidence.length,result}),put(ok,null,{fingerprint:fp,result}),...evidence]);
  return result;
 });
}
module.exports={start,submit,available};
