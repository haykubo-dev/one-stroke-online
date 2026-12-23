import type { Receipt,ItemId } from '../../features/player/officialAssets';
import { getRankInfo } from '../../features/player/rankManager';
import { PLAYER_CONFIG } from '../../features/player/playerConfig';
import type { PlayerData } from '../../features/player/playerTypes';
import type { StageRecord } from '../../features/puzzle/progressStorage';
export type Stage={stageId:string;cleared:true;stars:number;bestTimeMs:number;clearCount:number};
export type Snapshot={
 status:{exp:number;rank:number;stamina:number;staminaRecoveredAt:string};
 freeInventory:{HINT:number;UNDO:number};
 playStatistics:{totalClears:number;firstClears:number;noHintClears:number;noUndoClears:number;perfectClears:number};
 classicProgress:Stage[];challengeProgress:Stage[];
};
export type SyncChanges=Omit<Partial<Snapshot>,'freeInventory'|'playStatistics'>&{freeInventory?:Partial<Snapshot['freeInventory']>;playStatistics?:Partial<Snapshot['playStatistics']>};
export type SyncPayload={baseSyncVersion:number;changes:SyncChanges;appliedRewardIds:string[];paidConsumption?:{itemId:ItemId;usedTotal:number}[]};
export type Outbox={operationId:string;payload:SyncPayload;captured:Snapshot;createdAt:number};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function stages(records:StageRecord[]):Stage[]{
 return records.map(r=>({stageId:r.puzzleId,cleared:true as const,stars:r.bestStars,bestTimeMs:Math.max(1,Math.round(r.bestTimeMs)),clearCount:r.clearCount??1})).sort((a,b)=>a.stageId.localeCompare(b.stageId));
}
export function snapshot(p:PlayerData,classic:StageRecord[],challenge:StageRecord[]):Snapshot{
 const modes=[p.achievements.modes.CLASSIC,p.achievements.modes.CHALLENGE];
 const sum=(key:'totalClears'|'firstClears'|'noHintClears'|'noUndoClears'|'perfectClears')=>modes.reduce((n,x)=>n+x[key],p.achievements.restoredStatistics?.[key]??0);
 return {status:{exp:p.rank.totalExp,rank:getRankInfo(p.rank.totalExp).rank,stamina:p.resources.stamina,staminaRecoveredAt:new Date(p.resources.nextRecoveryAt===null?p.profile.createdAt:p.resources.nextRecoveryAt-PLAYER_CONFIG.recoveryMs).toISOString()},freeInventory:{HINT:p.resources.hintCount,UNDO:p.resources.undoCount},playStatistics:{totalClears:sum('totalClears'),firstClears:sum('firstClears'),noHintClears:sum('noHintClears'),noUndoClears:sum('noUndoClears'),perfectClears:sum('perfectClears')},classicProgress:stages(classic),challengeProgress:stages(challenge)};
}
export function differences(current:Snapshot,base:Snapshot|null):SyncChanges{
 const changes:SyncChanges={};
 if(!base||!same(current.status,base.status))changes.status=current.status;
 for(const key of ['freeInventory','playStatistics'] as const){
  const dirty=Object.fromEntries(Object.entries(current[key]).filter(([k,v])=>!base||v!==(base[key] as Record<string,number>)[k]));
  if(Object.keys(dirty).length)Object.assign(changes,{[key]:dirty});
 }
 for(const key of ['classicProgress','challengeProgress'] as const){
  const prior=new Map(base?.[key].map(r=>[r.stageId,r])??[]);
  for(const old of prior.keys())if(!current[key].some(r=>r.stageId===old))throw Error('LOCAL_PROGRESS_MISSING');
  const dirty=current[key].filter(r=>!same(r,prior.get(r.stageId)));if(dirty.length)changes[key]=dirty;
 }
 return changes;
}
export function makeOutbox(current:Snapshot,base:Snapshot|null,version:number,operationId:string,now:number,rewards:Receipt[]=[],paid:NonNullable<SyncPayload['paidConsumption']>=[]):Outbox|null{
 const changes=differences(current,base),selected=rewards.slice(0,50);
 for(const r of selected){
  if(r.type==='STAMINA'||r.type==='EXP')changes.status=current.status;
  else changes.freeInventory={...changes.freeInventory,[r.type]:current.freeInventory[r.type]};
 }
 if(!Object.keys(changes).length&&!selected.length&&!paid.length)return null;
 return {operationId,payload:{baseSyncVersion:version,changes,appliedRewardIds:selected.map(r=>r.rewardId),...(paid.length?{paidConsumption:paid}:{})},captured:current,createdAt:now};
}
export function due(last:number|null,interval:number,now:number):boolean{return last===null||now<last||now-last>=interval;}
