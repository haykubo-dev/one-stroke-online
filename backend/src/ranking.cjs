'use strict';
const {DIFFICULTIES,REWARDS}=require('./contract.cjs');
const {need,int,pid,k,data,iso}=require('./core.cjs');
const offset=9*3600000;
function period(kind,now){
 const d=new Date(now+offset),y=d.getUTCFullYear(),m=d.getUTCMonth(),day=d.getUTCDate();
 const daily=kind==='DAILY';const date=d.toISOString().slice(0,daily?10:7);
 return {tournamentId:(daily?'daily-':'ranking-')+date,pk:kind+'#'+date,type:kind,startsAt:Date.UTC(y,m,daily?day:1,daily?3:10)-offset,endsAt:(daily?Date.UTC(y,m,day+1):Date.UTC(y,m+1,1))-offset};
}
function parse(publicId){
 need(typeof publicId==='string'&&/^(daily-\d{4}-\d{2}-\d{2}|ranking-\d{4}-\d{2})$/.test(publicId),'NOT_FOUND',404);
 const daily=publicId.startsWith('daily-'),date=publicId.slice(daily?6:8);
 const time=Date.parse(date+(daily?'':'-01')+'T00:00:00+09:00');need(Number.isFinite(time),'NOT_FOUND',404);
 const p=period(daily?'DAILY':'RANKING',time);need(p.tournamentId===publicId,'NOT_FOUND',404);return p;
}
function score(stages,elapsedMs){
 need(Array.isArray(stages)&&[3,10].includes(stages.length)&&int(elapsedMs,999999999999)&&elapsedMs>0);
 for(const s of stages)need(int(s.edges,1000000)&&s.edges>0&&int(s.retry,999999999999)&&int(s.hint,2)&&int(s.undo,999999999999));
 const E=stages.reduce((n,s)=>n+s.edges,0),B=BigInt(E)*2000n;
 return E*137+Number(30000n*BigInt(stages.length)*B/(B+BigInt(elapsedMs)))+stages.reduce((n,s)=>n+(s.retry>=5?0:Math.floor(2987/2**s.retry))+Math.max(0,1000-500*s.hint)+Math.max(0,500-100*Math.min(s.undo,5)),0);
}
function orderKey(r){
 const MAX=999999999999;need([r.score,r.elapsedMs,r.retry,r.hint,r.undo].every(x=>int(x,MAX))&&int(r.achievedAt)&&pid(r.playerId));
 return [MAX-r.score,r.elapsedMs,r.retry,r.hint,r.undo].map(x=>String(x).padStart(12,'0')).concat(String(r.achievedAt).padStart(16,'0'),r.playerId).join('#');
}
async function overview(db,ctx,p,now,detail=false){
 const row=await db.get(k('rankings',p.pk,'INFO')), info=data(row);
 // No job/pack has been deployed. Never expose an OPEN event on the basis of wall clock alone.
 let status=now<p.startsAt?'SCHEDULED':now>=p.endsAt?'SETTLING':'SCHEDULED';
 if(info){need(info.startsAt===p.startsAt&&info.endsAt===p.endsAt,'CORRUPT_TOURNAMENT',500);
  if(info.state==='CLOSED')status='CLOSED';else if(now>=p.endsAt)status='SETTLING';
  else if(now>=p.startsAt&&info.state==='OPEN')status='OPEN';
 }
 // Competitive writes deliberately not exposed in this increment.
 const base={tournamentId:p.tournamentId,type:p.type,status,startsAt:iso(p.startsAt),endsAt:iso(p.endsAt),competitionEnabled:false,entry:null,reason:!info?'PACK_NOT_REGISTERED':'COMPETITION_NOT_ENABLED'};
 if(!detail)return base;
 const courses=await Promise.all(DIFFICULTIES.map(async difficulty=>{const c=data(await db.get(k('rankings',p.pk,'COURSE#'+difficulty)));return {difficulty,participantCount:c?.activeParticipantCount??0,luxByRank:REWARDS[p.type][difficulty]};}));
 return {...base,stageCount:p.type==='DAILY'?3:10,rewardRankLimit:3,courses};
}
async function current(db,ctx,now){return {tournaments:await Promise.all(['DAILY','RANKING'].map(kind=>overview(db,ctx,period(kind,now),now)))};}
async function details(db,ctx,publicId,now){return overview(db,ctx,parse(publicId),now,true);}
module.exports={period,parse,score,orderKey,current,details};
