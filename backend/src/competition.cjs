'use strict';
// Shared domain; public AWS competition writes stay disabled until staging gates pass.
const {DIFFICULTIES,REWARDS}=require('./contract.cjs');
const {need,fields,id,int,pid,k,u,data,put,check,retry,hash,operation,iso}=require('./core.cjs');
const {guards}=require('./auth.cjs');
const {ensureReference}=require('./account-refs.cjs');
const {parse}=require('./ranking.cjs');
const infoKey=p=>k('rankings',p.pk,'INFO');
const courseKey=(p,d)=>k('rankings',p.pk,'COURSE#'+d);
const entryKey=(p,player)=>k('rankings',p.pk,'ENTRY#'+player);
async function enter(db,ctx,publicId,op,b,now,{maxCourse=null,requirePackReady=false}={}){
 fields(b,['difficulty','expectedEntryGeneration'],['difficulty','expectedEntryGeneration']);
 need(id(op)&&DIFFICULTIES.includes(b.difficulty)&&(b.expectedEntryGeneration===null||int(b.expectedEntryGeneration)));
 const p=parse(publicId),ek=entryKey(p,ctx.playerId),ik=infoKey(p),ok=k('rankings',p.pk,'OP#ENTRY#'+ctx.playerId+'#'+op);
 const fp=hash([ctx.deviceGeneration,b]);
 return retry(async()=>{
  const [e,info,o]=await Promise.all([ek,ik,ok].map(key=>db.get(key)));if(o)return operation(o,fp);
  need((!requirePackReady||data(info)?.packReady===true)&&data(info)?.state==='OPEN'&&data(info).startsAt===p.startsAt&&data(info).endsAt===p.endsAt&&now>=p.startsAt&&now<p.endsAt,'TOURNAMENT_CLOSED',409);
  const previous=data(e);need((previous?.entryGeneration??null)===b.expectedEntryGeneration,'ENTRY_CONFLICT',409);
  const ck=courseKey(p,b.difficulty),course=await db.get(ck);need(data(course)&&int(course.data.activeParticipantCount),'COURSE_NOT_READY',409);
  const changed=previous?.difficulty!==b.difficulty;
  if(changed&&maxCourse!==null)need(course.data.activeParticipantCount<maxCourse,'COURSE_CAPACITY',409);
  const entry=changed?{playerId:ctx.playerId,difficulty:b.difficulty,entryGeneration:(previous?.entryGeneration??0)+1,state:'ENTERED',best:null,historyPk:'USER#'+ctx.playerId,historySk:p.pk.split('#')[1]+(p.type==='RANKING'?'-01':'')+'#'+p.pk,enteredAt:iso(now)}:previous;
  const result={difficulty:b.difficulty,entryGeneration:entry.entryGeneration,participantCount:course.data.activeParticipantCount+(changed?1:0),rankedCount:course.data.rankedCount??0,bestScore:entry.best?.score??null,rank:null};
  const actions=[...guards(ctx),check(ik,info),put(ok,null,{fingerprint:fp,result}),await ensureReference(db,ctx.playerId,'RANK',ek)];
  if(changed){
   actions.push(put(ek,e,entry),put(ck,course,{...course.data,activeParticipantCount:course.data.activeParticipantCount+1}));
   if(previous){const priorKey=courseKey(p,previous.difficulty),prior=await db.get(priorKey);need(int(data(prior)?.activeParticipantCount)&&prior.data.activeParticipantCount>0,'CORRUPT_COURSE',500);actions.push(put(priorKey,prior,{...prior.data,activeParticipantCount:prior.data.activeParticipantCount-1,rankedCount:Math.max(0,(prior.data.rankedCount??(previous.best?1:0))-(previous.best?1:0))}));}
  }else actions.push(check(ek,e),check(ck,course));
  await db.transact(actions);return result;
 });
}
const completion={DAILY:[10,15,20,30],RANKING:[40,60,80,120]};
// Only from a trusted, frozen base-table entry after authoritative validation/settlement.
// No client-input rank, score, participant count, or reward amount accepted.
async function distribute(db,publicId,playerId,now){
 need(pid(playerId));const p=parse(publicId),ek=entryKey(p,playerId),ik=infoKey(p),ak=u(playerId,'AUTH'),wk=u(playerId,'WALLET'),rs=u(playerId,'REWARD_STATE');
 return retry(async()=>{
  const [entry,info,a,w,rewardState]=await Promise.all([ek,ik,ak,wk,rs].map(key=>db.get(key)));
  const e=data(entry),i=data(info);need(i?.state==='SETTLING'&&i.rewardPolicyVersion==='reward-v1'&&now>=p.endsAt,'INVALID_SETTLEMENT',409);
  need(e&&DIFFICULTIES.includes(e.difficulty)&&e.best&&int(e.finalizedRank)&&e.finalizedRank>=1,'NO_VALID_RECORD',409);
  const fk=k('rankings',p.pk,'SETTLEMENT#'+e.difficulty),freeze=await db.get(fk);
  need(data(freeze)?.state==='RANKS_FROZEN','RANKS_NOT_FROZEN',409);
  if(data(a)?.accountState!=='ACTIVE'){
   // Never issue rewards to removed/frozen accounts. Only skip explicitly deleted
   // identities; temporary other states require operator review.
   need(!a||['DELETED','DELETING'].includes(a.data.accountState),'ACCOUNT_INACTIVE',403);
   if(e.rewardState==='GRANTED')return {skipped:true,previouslyGranted:true};
   if(e.rewardState!=='SKIPPED_INACTIVE')await db.transact([check(ak,a),check(ik,info),check(fk,freeze),put(ek,entry,{...e,rewardState:'SKIPPED_INACTIVE'})]);
   return {skipped:true};
  }
  if(e.rewardState==='SKIPPED_INACTIVE')return {skipped:true};
  const idx=DIFFICULTIES.indexOf(e.difficulty),lux=REWARDS[p.type][e.difficulty][e.finalizedRank-1]??0;
  const benefit={lux,exp:completion[p.type][idx],hint:p.type==='RANKING'?idx+1:0};
  const detail={tournamentId:p.tournamentId,difficulty:e.difficulty,rank:e.finalizedRank,rewardPolicyVersion:i.rewardPolicyVersion,...benefit};
  const types=[['EXP',benefit.exp],['HINT',benefit.hint],['LUX',benefit.lux]].filter(([,n])=>n>0);
  const records=await Promise.all(types.map(([type])=>db.get(u(playerId,'REWARD#'+p.pk+'#'+type))));
  if(e.rewardState==='GRANTED'){need(records.every(x=>x&&x.data.fingerprint===hash(detail)),'REWARD_CONFLICT',409);return benefit;}
  need(records.every(v=>!v),'REWARD_CONFLICT',409);
  need(int(data(w)?.luxBalance)&&int(data(w)?.earnedLux)&&int(data(w)?.version)&&int(data(rewardState)?.version)&&int(w.data.luxBalance+lux),'CORRUPT_STATE',500);
  const actions=[check(ak,a),check(ik,info),check(fk,freeze),put(ek,entry,{...e,rewardState:'GRANTED'}),put(rs,rewardState,{version:rewardState.data.version+1})];
  if(lux){actions.push(put(wk,w,{...w.data,luxBalance:w.data.luxBalance+lux,earnedLux:w.data.earnedLux+lux,version:w.data.version+1}),put(u(playerId,'TX#'+p.pk+'#LUX'),null,{...detail,createdAt:iso(now)}));}
  else actions.push(check(wk,w));
  for(const [type,amount] of types){const rewardId='rank-'+hash([p.pk,playerId,type]).slice(0,48);actions.push(put(u(playerId,'REWARD#'+p.pk+'#'+type),null,{rewardId,type,amount,status:type==='LUX'?'GRANTED':'PENDING',fingerprint:hash(detail),...detail,grantAt:iso(now)}));}
  await db.transact(actions);return benefit;
 });
}
module.exports={enter,distribute};
