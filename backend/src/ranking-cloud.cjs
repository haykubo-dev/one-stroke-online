'use strict';
const {need,k,u,data,int,pid,iso,put,uuid,sec}=require('./core.cjs');
const {DIFFICULTIES,REWARDS}=require('./contract.cjs');
const R=require('./ranking.cjs'),P=require('./ranking-play.cjs'),C=require('./competition.cjs');
const {guards}=require('./auth.cjs');
const CAP=500; // DEV safety fence, per course; remove only after load/settlement UAT.
const exp={DAILY:[10,15,20,30],RANKING:[40,60,80,120]};
const ik=p=>k('rankings',p.pk,'INFO'),ck=(p,d)=>k('rankings',p.pk,'COURSE#'+d);
const skPattern=/^\d{12}(#\d{12}){4}#\d{16}#[A-Za-z0-9_-]{12}$/;
const historyPattern=/^\d{4}-\d{2}-\d{2}#(DAILY#\d{4}-\d{2}-\d{2}|RANKING#\d{4}-\d{2})$/;
// Opaque server-held cursor. Never reveal base/index keys or player IDs to clients.
async function cursorDecode(db,player,raw,scope,pattern,now){
 if(raw===undefined)return null;
 need(typeof raw==='string'&&/^[a-f0-9-]{36}$/.test(raw),'INVALID_CURSOR');
 const x=data(await db.get(k('rankings','CURSOR#'+player,raw)));
 need(x?.scope===scope&&typeof x.after==='string'&&pattern.test(x.after)&&x.expiresAt>sec(now),'INVALID_CURSOR');return x.after;
}
async function cursorEncode(db,player,scope,after,now,ctx=null){
 const token=uuid();
 await db.transact([...(ctx?guards(ctx):[]),put(k('rankings','CURSOR#'+player,token),null,{scope,after,expiresAt:sec(now)+900})]);return token;
}
function query(q,keys){q=q??{};need(Object.keys(q).every(x=>['limit','cursor',...keys].includes(x)));const n=q.limit===undefined?20:Number(q.limit);need(int(n,50)&&n>0&&String(n)===(q.limit??'20'));return {...q,limit:n};}
async function entry(db,ctx,p,i){
 const e=data(await db.get(k('rankings',p.pk,'ENTRY#'+ctx.playerId)));if(!e)return null;
 const c=data(await db.get(ck(p,e.difficulty)));need(c,'COURSE_NOT_READY',409);
 const rank=e.best?(i?.state==='CLOSED'?e.finalizedRank??null:await db.rankBefore(p.pk+'#'+e.difficulty,e.rankingOrderKey).catch(()=>null)):null;
 return {difficulty:e.difficulty,entryGeneration:e.entryGeneration,bestScore:e.best?.score??null,rank,participantCount:c.activeParticipantCount,rankedCount:c.rankedCount,inRewardRange:rank!==null&&rank<=3};
}
async function overview(db,ctx,p,now){
 const i=data(await db.get(ik(p))),base=await R.details(db,ctx,p.tournamentId,now);
 const competitionEnabled=base.status==='OPEN'&&i?.packReady===true;
 const courses=await Promise.all(DIFFICULTIES.map(async(d,j)=>{const c=data(await db.get(ck(p,d)));return {difficulty:d,participantCount:c?.activeParticipantCount??0,rankedCount:c?.rankedCount??0,luxByRank:REWARDS[p.type][d],completionExp:exp[p.type][j],completionHints:p.type==='RANKING'?j+1:0};}));
 return {...base,competitionEnabled,entry:await entry(db,ctx,p,i),reason:competitionEnabled?null:base.reason,courses,localFixture:false,serverNow:iso(now),scoringVersion:'score-v1',rewardPolicyVersion:'reward-v1'};
}
async function board(db,ctx,p,q,now){
 q=query(q,['difficulty']);need(DIFFICULTIES.includes(q.difficulty));
 const scope=p.pk+'#'+q.difficulty,after=await cursorDecode(db,ctx.playerId,q.cursor,scope,skPattern,now),i=data(await db.get(ik(p))),c=data(await db.get(ck(p,q.difficulty)));need(i&&c,'NOT_FOUND',404);
 const page=await db.indexPage('RankingIndex',scope,after,q.limit),rows=[];
 const firstRank=i.state==='CLOSED'||!page.items.length?null:await db.rankBefore(scope,page.items[0].rankingOrderKey).catch(()=>null);
 for(const [offset,index] of page.items.entries()){
  if(index.pk!==p.pk||index.rankingPk!==scope||!index.sk.startsWith('ENTRY#')||!skPattern.test(index.rankingOrderKey))continue;
  const e=data(await db.get(k('rankings',index.pk,index.sk)));if(!e?.best||e.rankingPk!==scope||e.rankingOrderKey!==index.rankingOrderKey||!pid(e.playerId)||index.sk!=='ENTRY#'+e.playerId)continue;
  const [auth,profile]=await Promise.all(['AUTH','PROFILE'].map(s=>db.get(u(e.playerId,s)).then(data)));
  if(auth?.accountState!=='ACTIVE'||!profile)continue;
  const rank=i.state==='CLOSED'?e.finalizedRank??null:firstRank===null?null:firstRank+offset;
  rows.push({rank,playerName:profile.playerName,iconId:profile.iconId,score:e.best.score});
 }
 const mine=await entry(db,ctx,p,i),last=page.items.at(-1);
 return {difficulty:q.difficulty,participantCount:c.activeParticipantCount,rankedCount:c.rankedCount,rankStatus:i.state==='CLOSED'?'FINAL':i.state==='SETTLING'?'SETTLING':'PROVISIONAL',leaderboard:rows,myEntry:mine?.difficulty===q.difficulty?mine:null,nextCursor:page.hasMore&&last?await cursorEncode(db,ctx.playerId,scope,last.rankingOrderKey,now,ctx):null};
}
async function history(db,ctx,q,now){
 q=query(q,['type']);need(!q.type||['DAILY','RANKING'].includes(q.type));
 const scope='USER#'+ctx.playerId,binding=scope+'#'+(q.type??'ALL'),after=await cursorDecode(db,ctx.playerId,q.cursor,binding,historyPattern,now);
 const page=await db.indexPage('PlayerHistoryIndex',scope,after,q.limit),records=[];
 for(const idx of page.items){
  if(idx.historyPk!==scope||idx.sk!=='ENTRY#'+ctx.playerId||!historyPattern.test(idx.historySk))continue;
  const p=R.parse(idx.pk.replace(/^DAILY#/,'daily-').replace(/^RANKING#/,'ranking-'));if(q.type&&p.type!==q.type)continue;
  const [e,i]=await Promise.all([db.get(k('rankings',idx.pk,idx.sk)).then(data),db.get(ik(p)).then(data)]);
  if(i?.state!=='CLOSED'||!e?.best||!e.finalizedRank||e.playerId!==ctx.playerId||e.historySk!==idx.historySk)continue;
  const c=data(await db.get(ck(p,e.difficulty))),j=DIFFICULTIES.indexOf(e.difficulty);
  records.push({tournamentId:p.tournamentId,type:p.type,difficulty:e.difficulty,rank:e.finalizedRank,participantCount:c.activeParticipantCount,rankedCount:c.rankedCount,score:e.best.score,bestTimeMs:e.best.elapsedMs,retryCount:e.best.retry,hintCount:e.best.hint,undoCount:e.best.undo,rewardGranted:e.rewardState==='GRANTED',rewards:{exp:e.rewardState==='GRANTED'?exp[p.type][j]:0,hints:e.rewardState==='GRANTED'&&p.type==='RANKING'?j+1:0,lux:e.rewardState==='GRANTED'?(REWARDS[p.type][e.difficulty][e.finalizedRank-1]??0):0}});
 }
 const last=page.items.at(-1);return {records,nextCursor:page.hasMore&&last?await cursorEncode(db,ctx.playerId,binding,last.historySk,now,ctx):null};
}
function createCloudCompetition(db,packs){
 return {async handle(route,ctx,params,q,body,op,now,acceptedAt){
  if(route===16)return {tournaments:await Promise.all(['DAILY','RANKING'].map(kind=>overview(db,ctx,R.period(kind,now),now)))};
  if(route===22)return history(db,ctx,q,now);
  const p=R.parse(params?.id);
  if(route===17)return overview(db,ctx,p,now);
  if(route===21)return board(db,ctx,p,q,now);
  if(route===18)return C.enter(db,ctx,p.tournamentId,op,body,now,{maxCourse:CAP,requirePackReady:true});
  if(route===19)return P.start(db,ctx,p.tournamentId,op,body,now,packs.load,packs.deliver);
  if(route===20)return P.submit(db,ctx,p.tournamentId,params.playId,op,body,acceptedAt,packs.load,{requirePackReady:true,rankReader:(scope,key)=>db.rankBefore(scope,key)});
  need(false,'NOT_FOUND',404);
 }};
}
module.exports={createCloudCompetition,CAP,cursorDecode,cursorEncode};
