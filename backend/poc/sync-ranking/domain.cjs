'use strict';
// Disposable PoC domain only. ctx and now are trusted server inputs, never request body.
const {createHash}=require('node:crypto');
const U='users', R='rankings';
class Rejected extends Error { constructor(code){super(code);this.code=code;} }
const reject=(code)=>{throw new Rejected(code);};
function need(value,code='INVALID_INPUT'){if(!value)reject(code);}
const integer=(n,max=999999999999)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
function fields(o,allowed){need(plain(o)&&Object.keys(o).every(k=>allowed.includes(k)));}
function canonical(o){
  if(Array.isArray(o))return '['+o.map(canonical).join(',')+']';
  if(plain(o))return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canonical(o[k])).join(',')+'}';
  return JSON.stringify(o);
}
const fingerprint=o=>createHash('sha256').update(canonical(o)).digest('hex');
const userPk=id=>'USER#'+id;
const key=(table,pk,sk)=>({table,pk,sk});
const get=(db,k)=>db.get(k);
const value=(item)=>item?.data;
const write=(k,old,data)=>({kind:'put',...k,expected:old?old.version:null,item:{pk:k.pk,sk:k.sk,version:(old?.version??0)+1,data}});
const check=(k,old)=>({kind:'check',...k,expected:old?old.version:null});
const idOK=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
async function auth(db,ctx){
  need(typeof ctx.playerId==='string'&&/^[A-Za-z0-9_-]{12}$/.test(ctx.playerId)&&integer(ctx.deviceGeneration),'UNAUTHORIZED');
  const k=key(U,userPk(ctx.playerId),'AUTH'), item=await get(db,k);
  need(value(item)?.accountState==='ACTIVE','ACCOUNT_INACTIVE');
  need(value(item).deviceGeneration===ctx.deviceGeneration,'STALE_GENERATION');
  return check(k,item);
}
const opFingerprint=(ctx,body)=>fingerprint({generation:ctx.deviceGeneration,body});
function replay(data,fp){need(data.fingerprint===fp,'IDEMPOTENCY_CONFLICT');return data.result;}
async function retry(fn){
  // All plans use strong reads + CAS and are recomputed on conditional conflicts.
  for(let i=0;i<3;i++){try{return await fn();}catch(e){if(e.code!=='CAS_CONFLICT'||i===2)throw e;await new Promise(r=>setTimeout(r,50*(i+1)));}}
}
async function sync(db,ctx,opId,body,manifest,now){
  need(idOK(opId));fields(body,['baseSyncVersion','changes','appliedRewardIds']);
  need(integer(body.baseSyncVersion));
  // Paid consumption and reward ACK are separate, deliberately not implemented by this sync subset.
  need(Array.isArray(body.appliedRewardIds)&&body.appliedRewardIds.length===0,'UNSUPPORTED_POC_FIELD');
  fields(body.changes,['status','classicProgress','challengeProgress','freeInventory']);
  const changes=body.changes, groups=new Map();
  if(changes.status!==undefined){
    fields(changes.status,['exp','rank','stamina','staminaRecoveredAt']);
    for(const f of ['exp','rank','stamina'])need(integer(changes.status[f]));
    need(typeof changes.status.staminaRecoveredAt==='string'&&Number.isFinite(Date.parse(changes.status.staminaRecoveredAt)));
  }
  if(changes.freeInventory!==undefined){
    fields(changes.freeInventory,['HINT','UNDO','RETRY']);
    need(Object.keys(changes.freeInventory).length>0&&Object.values(changes.freeInventory).every(x=>integer(x,1e9)));
  }
  for(const [prop,mode] of [['classicProgress','CLASSIC'],['challengeProgress','CHALLENGE']]){
    if(changes[prop]===undefined)continue;
    need(Array.isArray(changes[prop])&&changes[prop].length<=10000);
    const seen=new Set();
    for(const p of changes[prop]){
      fields(p,['stageId','cleared','stars','bestTimeMs','clearCount']);
      const block=manifest.get(mode+':'+p.stageId);
      need(block&&!seen.has(p.stageId));seen.add(p.stageId);
      need(typeof p.cleared==='boolean'&&integer(p.stars,3)&&integer(p.clearCount,1e9)&&
        (p.bestTimeMs===null||integer(p.bestTimeMs,1e12-1)));
      const sk='PROGRESS#'+mode+'#'+block;
      if(!groups.has(sk))groups.set(sk,[]);
      groups.get(sk).push(p);
    }
  }
  need(groups.size||changes.status||changes.freeInventory);
  need(Buffer.byteLength(JSON.stringify(body))<=256*1024,'POC_PAYLOAD_LIMIT');
  const fp=opFingerprint(ctx,body), pk=userPk(ctx.playerId);
  return retry(async()=>{
    const a=await auth(db,ctx), sk=key(U,pk,'SYNC'), ok=key(U,pk,'SYNC#OP#'+opId);
    const [s,o]=await Promise.all([get(db,sk),get(db,ok)]);
    const sv=value(s);need(sv,'INVALID_FIXTURE');
    if(o)return replay(value(o),fp);
    if(sv.lastOperation?.id===opId)return replay(sv.lastOperation,fp);
    need(sv.syncVersion===body.baseSyncVersion,'SYNC_CONFLICT');
    const result={syncVersion:sv.syncVersion+1,lastSyncedAt:new Date(now).toISOString(),pendingRewards:[]};
    const actions=[a,write(sk,s,{syncVersion:result.syncVersion,lastOperation:{id:opId,fingerprint:fp,result}}),
      write(ok,null,{fingerprint:fp,result,expiresAt:Math.floor(now/1000)+30*86400})];
    for(const [name,patch] of [['STATUS',changes.status],['INVENTORY#FREE',changes.freeInventory]]){
      if(patch===undefined)continue;
      const k=key(U,pk,name), prev=await get(db,k);
      actions.push(write(k,prev,{...value(prev),...patch}));
    }
    for(const [name,records] of groups){
      const k=key(U,pk,name), prev=await get(db,k), stages={...value(prev)?.stages};
      for(const p of records)stages[p.stageId]=p;
      actions.push(write(k,prev,{stages}));
    }
    await db.transact(actions);
    return result;
  });
}
const MAX=999999999999;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const compare=(a,b)=>cmp(b.score,a.score)||cmp(a.elapsedMs,b.elapsedMs)||cmp(a.retry,b.retry)||cmp(a.hint,b.hint)||cmp(a.undo,b.undo)||cmp(a.achievedAt,b.achievedAt)||cmp(a.playerId,b.playerId);
function orderKey(r){
  need(integer(r.score)&&integer(r.elapsedMs)&&integer(r.retry)&&integer(r.hint)&&integer(r.undo)&&integer(r.achievedAt,Number.MAX_SAFE_INTEGER)&&/^[A-Za-z0-9_-]{12}$/.test(r.playerId));
  const p=(n,w)=>String(n).padStart(w,'0');
  return [p(MAX-r.score,12),p(r.elapsedMs,12),p(r.retry,12),p(r.hint,12),p(r.undo,12),p(r.achievedAt,16),r.playerId].join('#');
}
function score(stages,elapsedMs){
  need([3,10].includes(stages.length)&&integer(elapsedMs)&&elapsedMs>0);
  for(const s of stages)need(integer(s.edges,1000000)&&s.edges>0&&integer(s.retry)&&integer(s.hint,2)&&integer(s.undo));
  const E=stages.reduce((a,s)=>a+s.edges,0), B=BigInt(E)*2000n;
  const timing=Number((30000n*BigInt(stages.length)*B)/(B+BigInt(elapsedMs)));
  return E*137+timing+stages.reduce((n,s)=>n+(s.retry>=5?0:Math.floor(2987/2**s.retry))+Math.max(0,1000-500*s.hint)+Math.max(0,500-100*Math.min(s.undo,5)),0);
}
const difficulties=['NORMAL','HARD','EXPERT','MASTER'];
const courseKey=(tid,difficulty)=>key(R,tid,'COURSE#'+difficulty);
const entryKey=(tid,pid)=>key(R,tid,'ENTRY#'+pid);
const playKey=(tid,pid,playId)=>key(R,tid,'PLAY#'+pid+'#'+playId);
const infoKey=tid=>key(R,tid,'INFO');
async function open(db,tid,now){
  const k=infoKey(tid), item=await get(db,k), info=value(item);
  need(info?.state==='OPEN'&&now>=info.startsAt&&now<info.endsAt,'TOURNAMENT_CLOSED');
  return check(k,item);
}
async function enter(db,ctx,tid,opId,difficulty,expected,now){
  need(idOK(opId)&&difficulties.includes(difficulty)&&(expected===null||integer(expected)));
  return retry(async()=>{
    const a=await auth(db,ctx), k=entryKey(tid,ctx.playerId);
    const op=key(R,tid,'OP#ENTRY#'+ctx.playerId+'#'+opId), fp=opFingerprint(ctx,{difficulty,expected});
    const [prev,o]=await Promise.all([get(db,k),get(db,op)]);
    if(o)return replay(value(o),fp);
    const i=await open(db,tid,now), old=value(prev);
    need((old?.entryGeneration??null)===expected,'ENTRY_CONFLICT');
    const changed=old?.difficulty!==difficulty;
    const result=changed?{playerId:ctx.playerId,difficulty,entryGeneration:(old?.entryGeneration??0)+1,best:null,
      historyPk:userPk(ctx.playerId),historySk:tid.split('#')[1].padEnd(10,'-01')+'#'+tid}:old;
    // Only the entry carries the sparse ranking index attributes; reset removes both.
    const actions=[a,i,write(op,null,{fingerprint:fp,result})];
    if(changed){
      const target=courseKey(tid,difficulty), t=await get(db,target);need(t,'INVALID_FIXTURE');
      actions.push(write(target,t,{...value(t),count:value(t).count+1}),write(k,prev,result));
      if(old){
        const oldk=courseKey(tid,old.difficulty), p=await get(db,oldk);need(value(p)?.count>0,'INVALID_FIXTURE');
        actions.push(write(oldk,p,{...value(p),count:value(p).count-1}));
      }
    }else actions.push(check(k,prev));
    await db.transact(actions);return result;
  });
}
async function start(db,ctx,tid,playId,pack,now){
  need(idOK(playId));
  return retry(async()=>{
    const a=await auth(db,ctx), i=await open(db,tid,now), ek=entryKey(tid,ctx.playerId), entry=await get(db,ek);
    need(entry,'ENTRY_REQUIRED');
    const pk=playKey(tid,ctx.playerId,playId), old=await get(db,pk);
    need(!old,'PLAY_EXISTS');
    const data={entryGeneration:value(entry).entryGeneration,deviceGeneration:ctx.deviceGeneration,
      difficulty:value(entry).difficulty,packVersion:pack.version,scoreVersion:1,issuedAt:now,state:'STARTED'};
    await db.transact([a,i,check(ek,entry),write(pk,null,data)]);
    return data;
  });
}
async function submit(db,ctx,tid,playId,opId,body,pack,verify,now){
  need(idOK(playId)&&idOK(opId));
  const fp=opFingerprint(ctx,body);
  return retry(async()=>{
    const a=await auth(db,ctx), ek=entryKey(tid,ctx.playerId), pk=playKey(tid,ctx.playerId,playId);
    const [entry,play]=await Promise.all([get(db,ek),get(db,pk)]), e=value(entry), p=value(play);
    need(e&&p,'PLAY_NOT_FOUND');
    need(p.entryGeneration===e.entryGeneration&&p.deviceGeneration===ctx.deviceGeneration,'STALE_GENERATION');
    if(p.state==='ACCEPTED'){need(p.operationId===opId,'PLAY_ALREADY_ACCEPTED');return replay(p,fp);}
    const i=await open(db,tid,now);
    need(p.state==='STARTED'&&p.packVersion===pack.version&&p.scoreVersion===1&&p.difficulty===e.difficulty,'INVALID_PLAY');
    fields(body,['entryGeneration','packVersion','scoreVersion','elapsedMs','transitionElapsedMs','stages']);
    need(body.entryGeneration===e.entryGeneration&&body.packVersion===pack.version&&body.scoreVersion===1,'INVALID_PLAY');
    // Only a necessary upper time bound. Client timing is NOT established as trustworthy.
    need(integer(body.elapsedMs)&&body.elapsedMs>0&&now>=p.issuedAt&&body.elapsedMs<=now-p.issuedAt,'INVALID_TIME');
    const stages=verify(pack,body);
    const record={playerId:ctx.playerId,score:score(stages,body.elapsedMs),elapsedMs:body.elapsedMs,
      retry:stages.reduce((n,s)=>n+s.retry,0),hint:stages.reduce((n,s)=>n+s.hint,0),
      undo:stages.reduce((n,s)=>n+s.undo,0),achievedAt:now};
    const newBest=!e.best||compare(record,e.best)<0;
    const result={score:record.score,bestScore:newBest?record.score:e.best.score,isNewRecord:newBest};
    const next=newBest?{...e,best:record,rankingPk:tid+'#'+e.difficulty,rankingOrderKey:orderKey(record)}:e;
    await db.transact([a,i,write(pk,play,{...p,state:'ACCEPTED',operationId:opId,fingerprint:fp,result,record}),
      newBest?write(ek,entry,next):check(ek,entry)]);
    return result;
  });
}
const amounts={DAILY:{NORMAL:[3,2,1],HARD:[10,5,3],EXPERT:[20,15,10],MASTER:[30,20,10]},
  RANKING:{NORMAL:[30,20,10],HARD:[50,30,20],EXPERT:[80,50,30],MASTER:[150,100,80]}};
function gemReward(tid,difficulty,rank){
  const v=amounts[tid.split('#')[0]]?.[difficulty];need(v&&integer(rank)&&rank>=1);return v[rank-1]??0;
}
// PoC GEM settlement only, receives rank from authoritative frozen ENTRY (not GSI).
async function grantGem(db,tid,pid){
  return retry(async()=>{
    const ik=infoKey(tid), ek=entryKey(tid,pid), ak=key(U,userPk(pid),'AUTH');
    const [info,entry,a]=await Promise.all([get(db,ik),get(db,ek),get(db,ak)]), e=value(entry);
    need(value(info)?.state==='SETTLING','INVALID_SETTLEMENT');
    need(value(a)?.accountState==='ACTIVE','ACCOUNT_INACTIVE');
    need(e?.best&&integer(e.finalizedRank)&&e.finalizedRank>0,'NO_VALID_RECORD');
    const amount=gemReward(tid,e.difficulty,e.finalizedRank);
    if(amount===0)return 0;
    const rk=key(U,userPk(pid),'REWARD#'+tid+'#GEM'), tk=key(U,userPk(pid),'TX#'+tid+'#GEM'), wk=key(U,userPk(pid),'WALLET');
    const [reward,wallet]=await Promise.all([get(db,rk),get(db,wk)]);
    const detail={amount,rank:e.finalizedRank,difficulty:e.difficulty,policyVersion:1};
    if(reward){need(fingerprint(value(reward))===fingerprint(detail),'REWARD_CONFLICT');return amount;}
    need(integer(value(wallet)?.gemBalance)&&integer(value(wallet).gemBalance+amount),'INVALID_FIXTURE');
    await db.transact([check(ik,info),check(ak,a),write(ek,entry,{...e,gemRewardGranted:true}),
      write(wk,wallet,{gemBalance:value(wallet).gemBalance+amount}),write(rk,null,detail),write(tk,null,detail)]);
    return amount;
  });
}
module.exports={U,R,key,write,check,value,auth,sync,score,compare,orderKey,enter,start,submit,grantGem,gemReward,fields,need,integer,Rejected,entryKey,courseKey,playKey,infoKey,userPk};
