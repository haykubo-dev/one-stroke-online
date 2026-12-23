// Validate the entire authenticated backup before modifying SQLite.
import type { Profile, PaidInventory, Entitlements, Reward } from './apiClient';
import type { Snapshot,Stage } from './syncModel';
import {createPlayer} from '../../features/player/playerStorage';
import {PLAYER_CONFIG as C} from '../../features/player/playerConfig';
import {getRankInfo} from '../../features/player/rankManager';
import {validateWallet,validatePaid,validateRewards} from '../../features/player/officialAssets';
import type {PlayerSettings,ModeAchievements} from '../../features/player/playerTypes';
import type {StageRecord} from '../../features/puzzle/progressStorage';

export type BackupReply={syncVersion:number;lastSyncedAt:string|null;backup:{status:Snapshot['status']|Record<string,never>;freeInventory:Snapshot['freeInventory']|Record<string,never>;playStatistics:ModeAchievements|Record<string,never>;classicProgress:Stage[];challengeProgress:Stage[];appliedRewardIds:string[]};serverAssets:{luxBalance:number;walletVersion:number;paidInventory:PaidInventory;entitlements:Entitlements};pendingRewards:Reward[]};
const fail=():never=>{throw Error('INVALID_ACCOUNT_BACKUP');};
const num=(v:unknown,max=1e9):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)>=0;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const statKeys=['totalClears','firstClears','noHintClears','noUndoClears','perfectClears'] as const;
export function restoreBackup(p:Profile,b:BackupReply,playerId:string,settings:PlayerSettings,allowedStages:{classic:ReadonlySet<string>;challenge:ReadonlySet<string>},now=Date.now()){
 if(!p||p.playerId!==playerId||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).test(p.appAccountToken)||typeof p.playerName!=='string'||!p.playerName.trim()||/[\p{Cc}\p{Cf}<>]/u.test(p.playerName)||Array.from(p.playerName).length>20||!id(p.iconId))fail();
 if(!b||!num(b.syncVersion,Number.MAX_SAFE_INTEGER)||(b.lastSyncedAt!==null&&!date(b.lastSyncedAt))||!object(b.backup)||!object(b.serverAssets))fail();
 const {backup:x,serverAssets:a}=b;
 const wallet=validateWallet({luxBalance:a.luxBalance,version:a.walletVersion});validatePaid(a.paidInventory);validateRewards(b.pendingRewards);
 if(!a.entitlements||!num(a.entitlements.version,Number.MAX_SAFE_INTEGER)||typeof a.entitlements.adRemoval!=='boolean')fail();
 if(!Array.isArray(x.appliedRewardIds)||x.appliedRewardIds.length>1000||!x.appliedRewardIds.every(id)||new Set(x.appliedRewardIds).size!==x.appliedRewardIds.length||b.pendingRewards.some(r=>x.appliedRewardIds.includes(r.rewardId)))fail();
 function stages(list:Stage[],allowed:ReadonlySet<string>):Stage[]{
  if(!Array.isArray(list)||list.length>10000)fail();
  const seen=new Set<string>(),records:Stage[]=[];
  for(const r of list){
   if(!r||!id(r.stageId)||!allowed.has(r.stageId)||seen.has(r.stageId)||r.cleared!==true||!num(r.stars,3)||!r.stars||!num(r.bestTimeMs,1e12)||!r.bestTimeMs||!num(r.clearCount)||!r.clearCount)fail();
   seen.add(r.stageId);records.push({stageId:r.stageId,cleared:true,stars:r.stars,bestTimeMs:r.bestTimeMs,clearCount:r.clearCount});
  }
  return records.sort((a,b)=>a.stageId.localeCompare(b.stageId));
 }
 const classic=stages(x.classicProgress,allowedStages.classic),challenge=stages(x.challengeProgress,allowedStages.challenge);
 const local=createPlayer(now);local.settings={...settings};
 local.profile={...local.profile,playerId:p.playerId,playerName:p.playerName,iconId:p.iconId};
 let ack:Snapshot|null=null;
 if(b.syncVersion===0){
  if(b.lastSyncedAt!==null||classic.length||challenge.length||x.appliedRewardIds.length||![x.status,x.freeInventory,x.playStatistics].every(y=>object(y)&&Object.keys(y).length===0))fail();
 }else{
  const s=x.status,f=x.freeInventory,t=x.playStatistics;
  if(!date(b.lastSyncedAt)||!object(s)||!num(s.exp,1e12)||!num(s.rank,100)||s.rank!==getRankInfo(s.exp).rank||!num(s.stamina)||!date(s.staminaRecoveredAt)||!object(f)||!num(f.HINT)||!num(f.UNDO)||!object(t)||!statKeys.every(k=>num(t[k])))fail();
  const status=s as Snapshot['status'],free=f as Snapshot['freeInventory'],stats=t as ModeAchievements;
  if(statKeys.slice(1).some(k=>stats[k]>stats.totalClears))fail();
  local.rank={totalExp:status.exp,lastRewardedRank:status.rank};
  local.resources.stamina=status.stamina;local.resources.hintCount=free.HINT;local.resources.undoCount=free.UNDO;
  local.resources.nextRecoveryAt=status.stamina>=C.staminaCap?null:Date.parse(status.staminaRecoveredAt)+C.recoveryMs;
  // Server v1 backs up aggregate statistics, not the historical per-mode split.
  // Keep exactly the aggregate and never fabricate a per-mode allocation.
  local.achievements.totalClears=stats.totalClears;local.achievements.restoredStatistics={...stats};
  for(const [mode,records] of [['classic',classic],['challenge',challenge]] as const)for(const r of records){
   const prefix=mode+'-milestone:'+r.stageId+':';local.achievements.recordedClearIds.push(prefix+'clear');
   for(let star=1;star<=r.stars;star++)local.achievements.recordedClearIds.push(prefix+star);
  }
  ack={status:{...status},freeInventory:{HINT:free.HINT,UNDO:free.UNDO},playStatistics:{...stats},classicProgress:classic,challengeProgress:challenge};
 }
 local.resources.luxCount=wallet.luxBalance;
 const records=(rows:Stage[]):StageRecord[]=>rows.map(r=>({puzzleId:r.stageId,bestTimeMs:r.bestTimeMs,bestStars:r.stars,clearCount:r.clearCount}));
 return {local,ack,classic:records(classic),challenge:records(challenge),wallet,paid:a.paidInventory,entitlements:a.entitlements,rewards:b.pendingRewards,syncVersion:b.syncVersion,lastSyncedAt:b.lastSyncedAt};
}
