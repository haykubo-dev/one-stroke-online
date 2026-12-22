'use strict';
const {need,fields,id,int,k,u,data,put,retry,hash,iso,sec,operation,sameVersion,name,icon,plain}=require('./core.cjs');
const {guards,sessionKey}=require('./auth.cjs');
const freezeKeys=['AUTH','PROFILE','SYNC','WALLET','INVENTORY#PAID','ENTITLEMENTS','REWARD_STATE'];
const readSet=async(db,p)=>Promise.all(freezeKeys.map(sk=>db.get(u(p,sk))));
function wallet(item){const w=data(item);need(w&&int(w.luxBalance)&&int(w.version),'CORRUPT_STATE',500);return {luxBalance:w.luxBalance,version:w.version};}
function paid(item){const d=data(item);need(d&&int(d.version),'CORRUPT_STATE',500);return {version:d.version,items:Object.entries(d.items).map(([itemId,v])=>({itemId,...v}))};}
function publicReward(r){return {rewardId:r.data.rewardId,type:r.data.type,amount:r.data.amount};}
async function pending(db,p){return (await db.list('users','USER#'+p,'REWARD#',{max:1000})).filter(x=>x.data.status==='PENDING').map(publicReward);}
async function snapshot(db,ctx,backup=false){
 const p=ctx.playerId;
 for(let attempt=0;attempt<3;attempt++){
  const a=await readSet(db,p);
  need(sameVersion(a[0],ctx.auth),'STALE_GENERATION',403);
  const [auth,profile,sync,w,inv,ent]=a.map(data);need(profile&&sync&&auth&&ent,'CORRUPT_STATE',500);
  const rewards=await pending(db,p);let local;
  if(backup){
   const [status,free,stats,progress,receipts]=await Promise.all([db.get(u(p,'STATUS')),db.get(u(p,'INVENTORY#FREE')),db.get(u(p,'PLAY_STATISTICS')),db.list('users','USER#'+p,'PROGRESS#',{max:1000}),db.list('users','USER#'+p,'REWARD#',{max:1000})]);
   const records=mode=>progress.filter(x=>x.sk.startsWith('PROGRESS#'+mode+'#')).flatMap(x=>Object.values(x.data.stages));
   local={status:data(status)??{},freeInventory:data(free)??{},playStatistics:data(stats)??{},classicProgress:records('CLASSIC'),challengeProgress:records('CHALLENGE'),appliedRewardIds:receipts.filter(x=>x.data.status==='ACKED').map(x=>x.data.rewardId)};
  }
  const b=await readSet(db,p);
  const session=await db.get(sessionKey(p,ctx.claims.origin_jti));
  need(sameVersion(b[0],ctx.auth)&&sameVersion(session,ctx.session),'STALE_GENERATION',403);
  if(!a.every((x,i)=>sameVersion(x,b[i])))continue;
  const official={wallet:wallet(a[3]),paidInventory:paid(a[4]),entitlements:{adRemoval:ent.adRemoval,version:ent.version},pendingRewards:rewards};
  if(backup)return {syncVersion:sync.syncVersion,lastSyncedAt:sync.lastSyncedAt,backup:local,serverAssets:{luxBalance:w.luxBalance,walletVersion:w.version,paidInventory:official.paidInventory,entitlements:official.entitlements},pendingRewards:rewards};
  return {playerId:p,playerName:profile.playerName,iconId:profile.iconId,appleLinkStatus:auth.appleLinkStatus,appAccountToken:auth.appAccountToken,...official};
 }
 need(false,'SNAPSHOT_CHANGED',409);
}
async function profile(db,ctx,b,op,now){
 fields(b,['playerName','iconId']);need(Object.keys(b).length>0&&id(op));
 return retry(async()=>{
  const p=ctx.playerId,key=u(p,'PROFILE'),ok=u(p,'PROFILE#OP#'+op),[row,old]=await Promise.all([db.get(key),db.get(ok)]);
  const fp=hash([ctx.deviceGeneration,b]);if(old)return operation(old,fp);
  const d=data(row);need(d,'CORRUPT_STATE',500);
  // Prototype charges LUX for a name change; contract/price for this formal operation is unresolved.
  if(Object.hasOwn(b,'playerName'))need(name(b.playerName)===d.playerName,'NAME_CHANGE_NOT_ENABLED',503);
  const next={...d,iconId:Object.hasOwn(b,'iconId')?icon(b.iconId):d.iconId,updatedAt:iso(now)};
  const result={playerName:next.playerName,iconId:next.iconId,updatedAt:next.updatedAt};
  await db.transact([...guards(ctx),put(key,row,next),put(ok,null,{fingerprint:fp,result,expiresAt:sec(now)+30*86400})]);return result;
 });
}
function validateSync(b,manifest){
 fields(b,['baseSyncVersion','changes','appliedRewardIds','paidConsumption'],['baseSyncVersion','changes','appliedRewardIds']);
 need(int(b.baseSyncVersion)&&Array.isArray(b.appliedRewardIds)&&b.appliedRewardIds.length<=50&&b.appliedRewardIds.every(id)&&new Set(b.appliedRewardIds).size===b.appliedRewardIds.length);
 const changes=b.changes;
 fields(changes,['status','freeInventory','classicProgress','challengeProgress','playStatistics']);
 const groups=new Map();
 if(Object.hasOwn(changes,'status')){const s=changes.status;fields(s,['exp','rank','stamina','staminaRecoveredAt'],['exp','rank','stamina','staminaRecoveredAt']);need(int(s.exp,1e12)&&int(s.rank,100)&&s.rank>=1&&int(s.stamina,1e9)&&typeof s.staminaRecoveredAt==='string'&&Number.isFinite(Date.parse(s.staminaRecoveredAt)));}
 if(Object.hasOwn(changes,'freeInventory')){const s=changes.freeInventory;fields(s,['HINT','UNDO','RETRY']);need(Object.keys(s).length>0&&Object.values(s).every(v=>int(v,1e9)));}
 if(Object.hasOwn(changes,'playStatistics')){const s=changes.playStatistics;fields(s,['totalClears','firstClears','noHintClears','noUndoClears','perfectClears']);need(Object.keys(s).length>0&&Object.values(s).every(v=>int(v,1e9)));}
 for(const [prop,mode] of [['classicProgress','CLASSIC'],['challengeProgress','CHALLENGE']]){
  if(!Object.hasOwn(changes,prop))continue;const records=changes[prop];need(Array.isArray(records)&&records.length<=10000);
  const seen=new Set();for(const r of records){
   fields(r,['stageId','cleared','stars','bestTimeMs','clearCount'],['stageId','cleared','stars','bestTimeMs','clearCount']);
   need(id(r.stageId)&&!seen.has(r.stageId)&&manifest.has(mode+':'+r.stageId)&&typeof r.cleared==='boolean'&&int(r.stars,3)&&int(r.clearCount,1e9)&&(r.bestTimeMs===null||int(r.bestTimeMs,1e12)));
   need(r.cleared?(r.stars>=1&&r.clearCount>=1&&r.bestTimeMs>0):(r.stars===0&&r.clearCount===0&&r.bestTimeMs===null));seen.add(r.stageId);
   const sk='PROGRESS#'+mode+'#'+manifest.get(mode+':'+r.stageId);if(!groups.has(sk))groups.set(sk,[]);groups.get(sk).push(r);
  }
 }
 const consumption=b.paidConsumption??[];need(Array.isArray(consumption)&&consumption.length<=2);
 const seen=new Set();for(const c of consumption){fields(c,['itemId','usedTotal'],['itemId','usedTotal']);need(['HINT','UNDO'].includes(c.itemId)&&!seen.has(c.itemId)&&int(c.usedTotal,1e9));seen.add(c.itemId);}
 need(groups.size>0||changes.status||changes.freeInventory||changes.playStatistics||b.appliedRewardIds.length||consumption.length);
 return {groups,consumption};
}
async function sync(db,ctx,b,op,manifest,now){
 need(id(op));const {groups,consumption}=validateSync(b,manifest);const p=ctx.playerId,fp=hash([ctx.deviceGeneration,b]);
 return retry(async()=>{
  const sk=u(p,'SYNC'),ok=u(p,'SYNC#OP#'+op),ik=u(p,'INVENTORY#PAID'),rk=u(p,'REWARD_STATE');
  const [s,old,i,r]=await Promise.all([db.get(sk),db.get(ok),db.get(ik),db.get(rk)]);
  if(old)return operation(old,fp);
  if(data(s)?.latestOperationId===op&&data(s).latestGeneration===ctx.deviceGeneration){need(data(s).latestFingerprint===fp,'IDEMPOTENCY_CONFLICT',409);return data(s).latestResult;}
  need(data(s)?.syncVersion===b.baseSyncVersion,'SYNC_CONFLICT',409);
  const actions=guards(ctx), d=structuredClone(data(i));need(d?.items&&data(r),'CORRUPT_STATE',500);
  let changed=false;
  for(const c of consumption){const item=d.items[c.itemId];need(item,'CORRUPT_STATE',500);const delta=c.usedTotal-item.confirmedUsedTotal;need(delta>=0,'CONSUMPTION_REGRESSION',409);need(delta<=item.serverBalance,'CONSUMPTION_EXCEEDS_BALANCE',409);if(delta){item.serverBalance-=delta;item.confirmedUsedTotal=c.usedTotal;changed=true;}}
  if(changed){d.version++;actions.push(put(ik,i,d));}else actions.push({kind:'check',...ik,expected:i.version});
  const acknowledged=new Set(b.appliedRewardIds);const rewards=await db.list('users','USER#'+p,'REWARD#',{max:1000});
  let ackCount=0;
  for(const rid of acknowledged){const reward=rewards.find(x=>x.data.rewardId===rid);need(reward&&['PENDING','ACKED'].includes(reward.data.status),'UNKNOWN_REWARD',409);if(reward.data.status==='ACKED')continue;
   // A receipt is accepted only alongside its backed-up asset state. Assets are local-authority.
   need(['STAMINA','EXP','HINT','UNDO','RETRY'].includes(reward.data.type),'UNKNOWN_REWARD',409);
   if(['STAMINA','EXP'].includes(reward.data.type))need(b.changes.status,'REWARD_STATE_REQUIRED',409);
   else need(Object.hasOwn(b.changes.freeInventory??{},reward.data.type),'REWARD_STATE_REQUIRED',409);
   actions.push(put(u(p,reward.sk),reward,{...reward.data,status:'ACKED',ackAt:iso(now)}));ackCount++;
  }
  actions.push(ackCount?put(rk,r,{version:data(r).version+1}):{kind:'check',...rk,expected:r.version});
  const result={syncVersion:b.baseSyncVersion+1,lastSyncedAt:iso(now),pendingRewards:rewards.filter(x=>x.data.status==='PENDING'&&!acknowledged.has(x.data.rewardId)).map(publicReward),paidInventory:paid({data:d})};
  actions.push(put(sk,s,{syncVersion:result.syncVersion,lastSyncedAt:result.lastSyncedAt,latestOperationId:op,latestGeneration:ctx.deviceGeneration,latestFingerprint:fp,latestResult:result}),put(ok,null,{fingerprint:fp,result,expiresAt:sec(now)+30*86400}));
  for(const [field,key] of [['status','STATUS'],['freeInventory','INVENTORY#FREE'],['playStatistics','PLAY_STATISTICS']])if(Object.hasOwn(b.changes,field)){const target=u(p,key),prior=await db.get(target);actions.push(put(target,prior,{...data(prior),...b.changes[field]}));}
  for(const [key,records] of groups){const target=u(p,key),prior=await db.get(target),stages={...data(prior)?.stages};for(const record of records)Object.defineProperty(stages,record.stageId,{value:record,enumerable:true,configurable:true,writable:true});actions.push(put(target,prior,{stages}));}
  await db.transact(actions);return result;
 });
}
module.exports={snapshot,profile,sync,validateSync,paid};
