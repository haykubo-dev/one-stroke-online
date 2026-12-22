'use strict';
const {need,int,pid,k,data,put,check,del,retry,hash,sec,fields}=require('./core.cjs');
const {DIFFICULTIES}=require('./contract.cjs');
const R=require('./ranking.cjs'),C=require('./competition.cjs');
const {packKey,validateMeta}=require('./ranking-packs.cjs');
const CAP=500,BATCH=20;
const infoKey=p=>k('rankings',p.pk,'INFO'),queueKey=p=>k('rankings','OPS#RANKING','PENDING#'+p.tournamentId);
const courseKey=(p,d)=>k('rankings',p.pk,'COURSE#'+d),freezeKey=(p,d)=>k('rankings',p.pk,'SETTLEMENT#'+d);
const prefixes=['PROOF#','PLAY#','OP#','SETTLEMENT#'];
function createWorker(db,packs,{clock=Date.now,shouldStop=()=>false}={}){
 async function open(p){
  const now=clock(),ik=infoKey(p);need(now>=p.startsAt&&now<p.endsAt,'OUTSIDE_OPEN_WINDOW',409);
  return retry(async()=>{
   const i=await db.get(ik);if(!i)return {state:'NOT_REGISTERED'};
   if(i.data.state!=='SCHEDULED')return {state:i.data.state};
   need(i.data.startsAt===p.startsAt&&i.data.endsAt===p.endsAt&&i.data.scoringVersion==='score-v1'&&i.data.rewardPolicyVersion==='reward-v1','BAD_INFO',409);
   const actions=[];
   for(const d of DIFFICULTIES){
    const ck=courseKey(p,d),pk=packKey(p,d),[c,m]=await Promise.all([db.get(ck),db.get(pk)]);
    need(c?.data.activeParticipantCount===0&&c.data.rankedCount===0,'BAD_COURSE',409);validateMeta(data(m),p,d);await packs.read(m.data,p,d);
    actions.push(check(ck,c),check(pk,m));
   }
   need(clock()<p.endsAt,'OUTSIDE_OPEN_WINDOW',409);
   await db.transact([put(ik,i,{...i.data,state:'OPEN',packReady:true}),...actions]);return {state:'OPEN'};
  });
 }
 async function close(p){
  need(clock()>=p.endsAt,'EARLY_CLOSE',409);const ik=infoKey(p),qk=queueKey(p);
  await retry(async()=>{
   const [i,q]=await Promise.all([db.get(ik),db.get(qk)]);if(!i||i.data.state==='CLOSED'||i.data.state==='SETTLING')return;
   need(['SCHEDULED','OPEN'].includes(i.data.state)&&q,'BAD_INFO',409);
   const next=i.data.state==='SCHEDULED'?{...i.data,state:'CLOSED',closedAt:clock(),closeReason:'NOT_OPENED'}:{...i.data,state:'SETTLING'};
   await db.transact([put(ik,i,next),check(qk,q)]);
  });
  const i=await db.get(ik);if(!i)return {state:'NOT_REGISTERED'};
  if(i.data.state==='CLOSED')return cleanup(p);
  need(i.data.state==='SETTLING'&&i.data.packReady===true&&i.data.rewardPolicyVersion==='reward-v1','BAD_INFO',409);
  // Freeze via INFO CAS before reading strongly consistent source entries.
  const entries=await db.list('rankings',p.pk,'ENTRY#',{max:CAP*4});
  need(entries.every(x=>pid(x.data.playerId)&&x.sk==='ENTRY#'+x.data.playerId&&DIFFICULTIES.includes(x.data.difficulty)),'BAD_ENTRY',409);
  const cohorts=new Map();
  for(const d of DIFFICULTIES){
   const c=data(await db.get(courseKey(p,d))),participants=entries.filter(x=>x.data.difficulty===d),ranked=participants.filter(x=>x.data.best);
   need(c&&c.activeParticipantCount===participants.length&&c.rankedCount===ranked.length&&participants.length<=CAP,'BAD_COHORT',409);
   need(ranked.every(x=>x.data.best.playerId===x.data.playerId&&x.data.rankingPk===p.pk+'#'+d&&R.orderKey(x.data.best)===x.data.rankingOrderKey),'BAD_ORDER',409);
   ranked.sort((a,b)=>a.data.rankingOrderKey<b.data.rankingOrderKey?-1:a.data.rankingOrderKey>b.data.rankingOrderKey?1:0);
   cohorts.set(d,{ranked,fingerprint:hash(ranked.map(x=>[x.data.playerId,x.data.rankingOrderKey]))});
  }
  // Every course must be fully frozen before any reward is issued.
  for(const d of DIFFICULTIES){
   const {ranked,fingerprint}=cohorts.get(d),fk=freezeKey(p,d);
   while(true){
    if(shouldStop())return {state:'SETTLING',resume:true};
    const f=await db.get(fk);
    if(!f){await retry(async()=>{if(!await db.get(fk))await db.transact([check(ik,i),put(fk,null,{state:'FREEZING',fingerprint,rankedCount:ranked.length,rankCursor:0,rewardCursor:0})]);});continue;}
    need(f.data.fingerprint===fingerprint,'COHORT_CHANGED',409);
    if(f.data.state!=='FREEZING'){need(['RANKS_FROZEN','DONE'].includes(f.data.state),'BAD_CHECKPOINT',409);break;}
    const from=f.data.rankCursor,to=Math.min(from+BATCH,ranked.length);need(int(from,ranked.length),'BAD_CHECKPOINT',409);
    const actions=[check(ik,i)];
    for(let j=from;j<to;j++){const row=await db.get(k('rankings',p.pk,ranked[j].sk));need(row?.data.rankingOrderKey===ranked[j].data.rankingOrderKey&&(!row.data.finalizedRank||row.data.finalizedRank===j+1),'BAD_RANK',409);actions.push(put(k('rankings',p.pk,row.sk),row,{...row.data,finalizedRank:j+1}));}
    actions.push(put(fk,f,{...f.data,rankCursor:to,state:to===ranked.length?'RANKS_FROZEN':'FREEZING'}));
    try{await db.transact(actions);}catch(e){if(e.code!=='CAS_CONFLICT')throw e;if(data(await db.get(ik))?.state==='CLOSED')return cleanup(p);}
   }
  }
  for(const d of DIFFICULTIES){
   const {ranked,fingerprint}=cohorts.get(d),fk=freezeKey(p,d);
   while(true){
    if(shouldStop())return {state:'SETTLING',resume:true};
    const f=await db.get(fk);need(f?.data.fingerprint===fingerprint,'BAD_CHECKPOINT',409);
    if(f.data.state==='DONE')break;
    const cursor=f.data.rewardCursor;need(f.data.state==='RANKS_FROZEN'&&int(cursor,ranked.length),'BAD_CHECKPOINT',409);
    if(cursor<ranked.length){try{await C.distribute(db,p.tournamentId,ranked[cursor].data.playerId,clock());}catch(e){const current=data(await db.get(fk));if(current?.state==='DONE'||current?.rewardCursor>cursor)continue;throw e;}}
    try{await db.transact([check(ik,i),put(fk,f,{...f.data,rewardCursor:Math.min(cursor+1,ranked.length),state:cursor+1>=ranked.length?'DONE':'RANKS_FROZEN'})]);}catch(e){if(e.code!=='CAS_CONFLICT')throw e;if(data(await db.get(ik))?.state==='CLOSED')return cleanup(p);}
   }
  }
  await retry(async()=>{const live=await db.get(ik);if(live.data.state==='CLOSED')return;need(live.version===i.version,'BAD_INFO',409);const done=await Promise.all(DIFFICULTIES.map(d=>db.get(freezeKey(p,d))));need(done.every(x=>x?.data.state==='DONE'),'BAD_CHECKPOINT',409);await db.transact([put(ik,live,{...live.data,state:'CLOSED',closedAt:clock()}),...done.map((x,j)=>check(freezeKey(p,DIFFICULTIES[j]),x))]);});
  return cleanup(p);
 }
 async function cleanup(p){
  const ik=infoKey(p),qk=queueKey(p),i=await db.get(ik);need(i?.data.state==='CLOSED'&&int(i.data.closedAt),'BAD_INFO',409);
  while(!shouldStop()){
   const q=await db.get(qk);if(!q)return {state:'CLOSED'};
   const phase=q.data.cleanupPhase??0;need(int(phase,prefixes.length),'BAD_CHECKPOINT',409);
   if(phase===prefixes.length){try{await db.transact([del(qk,q)]);}catch(e){if(e.code!=='CAS_CONFLICT')throw e;}continue;}
   const page=await db.page('rankings',p.pk,prefixes[phase],{cursor:q.data.cleanupCursor??null,limit:5});
   const expiresAt=sec(i.data.closedAt)+30*86400;
   const actions=page.items.map(x=>put(k('rankings',p.pk,x.sk),x,{...x.data,expiresAt}));
   actions.push(put(qk,q,{...q.data,cleanupPhase:page.cursor?phase:phase+1,cleanupCursor:page.cursor}));
   try{await db.transact(actions);}catch(e){if(e.code!=='CAS_CONFLICT')throw e;}
  }
  return {state:'CLOSED',resume:true};
 }
 async function resume(p){if(clock()>=p.endsAt)return close(p);if(clock()>=p.startsAt)return open(p);return {state:'SCHEDULED'};}
 async function recovery(){
  const rows=await db.list('rankings','OPS#RANKING','PENDING#',{max:256}),failures=[];
  for(const q of rows.sort((a,b)=>a.data.endsAt-b.data.endsAt)){
   if(shouldStop())break;
   try{const p=R.parse(q.data.tournamentId);if(clock()>=p.startsAt)await resume(p);}catch(e){failures.push(q.data.tournamentId);console.error(JSON.stringify({event:'ranking_recovery_failure',tournamentId:q.data.tournamentId,code:e.code??e.name}));}
  }
  need(!failures.length,'RECOVERY_PARTIAL_FAILURE',503);return {state:'RECOVERY_COMPLETE'};
 }
 async function run(event){
  fields(event,['job','scheduledTime','tournamentId'],['job']);
  if(event.job==='RESUME'){need(event.scheduledTime===undefined);return resume(R.parse(event.tournamentId));}
  const now=clock(),t=Date.parse(event.scheduledTime);need(Number.isFinite(t)&&t<=now&&event.tournamentId===undefined,'BAD_SCHEDULE',409);
  if(event.job==='RECOVERY')return recovery();
  need(['DAILY_OPEN','DAILY_CLOSE','RANKING_OPEN','RANKING_CLOSE'].includes(event.job),'BAD_JOB');
  const [kind,action]=event.job.split('_'),p=R.period(kind,action==='CLOSE'?t-1:t);
  need(t===(action==='CLOSE'?p.endsAt:p.startsAt),'BAD_SCHEDULE',409);
  return action==='CLOSE'?close(p):now<p.endsAt?open(p):close(p);
 }
 return {run,open,close};
}
async function handler(event,context){const db=require('./store.cjs').awsStore(),packs=require('./ranking-packs.cjs').awsPacks(db);return createWorker(db,packs,{shouldStop:()=>context.getRemainingTimeInMillis()<12000}).run(event);}
module.exports={createWorker,handler,queueKey};
