import { PLAYER_CONFIG as C } from './playerConfig';
import type { Difficulty } from '../puzzle/puzzleCatalog';
import { loadPlayer,savePlayer } from './playerStorage';
import { recoverStamina,spendResource,grantResource } from './resourceManager';
import { addExp,getRankInfo,reconcileRank } from './rankManager';
import { recordAchievement,type ClearAchievement } from './achievementManager';
import { updateSettings } from './settingsManager';
import type { PlayerData,PlayerSettings,ResourceType } from './playerTypes';
function transact<T>(fn:(p:PlayerData,now:number)=>T,notify=true):T {const p=loadPlayer(),now=Date.now();recoverStamina(p.resources,now);reconcileRank(p,now);const result=fn(p,now);p.updatedAt=now;savePlayer(p);if(notify)window.dispatchEvent(new Event('player-resources-changed'));return result;}
export const playerManager={
 exchange:(type:Exclude<ResourceType,"gem">,quantity:number,cost:number)=>transact((p,now)=>{if(!Number.isSafeInteger(quantity)||quantity<=0||!Number.isSafeInteger(cost)||cost<=0||!["stamina","hint","undo"].includes(type))throw Error("Invalid exchange");if(!spendResource(p.resources,"gem",cost,now))return false;grantResource(p.resources,type,quantity,now);return true;}),
 exchangePack:(items:Partial<Record<Exclude<ResourceType,"gem">,number>>,cost:number)=>transact((p,now)=>{
  const entries=Object.entries(items) as [Exclude<ResourceType,"gem">,number][];
  if(!Number.isSafeInteger(cost)||cost<=0||!entries.length||entries.some(([type,n])=>!['stamina','hint','undo'].includes(type)||!Number.isSafeInteger(n)||n<=0))throw Error('Invalid pack');
  if(!spendResource(p.resources,'gem',cost,now))return false;
  for(const [type,n] of entries)grantResource(p.resources,type,n,now);
  return true;
 }),
 register:(name:string,iconId:string)=>transact((p,now)=>{const value=name.trim();if(p.profile.playerName!==null||!value||Array.from(value).length>16||/[\x00-\x1f\x7f]/.test(value)||!/^[a-zA-Z0-9_-]{1,40}$/.test(iconId))throw Error("Invalid registration");p.profile.playerName=value;p.profile.iconId=iconId;p.profile.lastLoginAt=now;}),
 markLogin:()=>transact((p,now)=>{p.profile.lastLoginAt=now;},false),
 get:()=>transact(p=>p,false),
 getRank:()=>transact(p=>getRankInfo(p.rank.totalExp),false),
 spend:(type:ResourceType,n=1)=>transact((p,now)=>spendResource(p.resources,type,n,now)),
 grant:(type:ResourceType,n=1)=>transact((p,now)=>grantResource(p.resources,type,n,now)),
 addExp:(exp:number)=>transact((p,now)=>addExp(p,exp,now)),
 recordClear:(clear:ClearAchievement,exp:number)=>transact((p,now)=>{if(!recordAchievement(p.achievements,clear))return {recorded:false,rewardedRanks:[] as number[]};return {recorded:true,rewardedRanks:addExp(p,exp,now)};}),
 recordClassicClear:(clear:ClearAchievement,stageId:string,difficulty:Difficulty,stars:number,previousStars:number|null)=>transact((p,now)=>{
  if(!(clear.mode==="CHALLENGE" ? /^(vector|sequence|access|portal|nexus)_\d{3}$/ : /^s\d+_\d+$/).test(stageId)||!Number.isInteger(stars)||stars<0||stars>3)throw Error('Invalid stage result');
  const ids=p.achievements.recordedClearIds;
  const before=getRankInfo(p.rank.totalExp);
  const empty={exp:0,before,after:before,rewardedRanks:[] as number[],rewards:{stamina:0,hint:0,undo:0}};
  if(ids.includes(clear.clearId))return empty;
  const prefix=(clear.mode==='CHALLENGE'?'challenge':'classic')+'-milestone:'+stageId+':';
  const first=previousStars===null&&!ids.includes(prefix+'clear');
  let exp=first?C.firstClearExp[difficulty]:0;
  if(!ids.includes(prefix+'clear'))ids.push(prefix+'clear');
  for(let star=1;star<=Math.max(stars,previousStars??0);star++){
   const key=prefix+star;
   if(!ids.includes(key)){if(star>(previousStars??0))exp+=C.newStarExp;ids.push(key);}
  }
  recordAchievement(p.achievements,{...clear,firstClear:first});
  const rewardedRanks=addExp(p,exp,now);
  return {exp,before,after:getRankInfo(p.rank.totalExp),rewardedRanks,rewards:{stamina:rewardedRanks.length*C.rankReward.stamina,hint:rewardedRanks.reduce((n,r)=>n+(r%5===0?C.rankReward.hintEvery5:0)+(r%10===0?C.rankReward.hintEvery10:0),0),undo:rewardedRanks.reduce((n,r)=>n+(r%5===0?C.rankReward.undoEvery5:0)+(r%10===0?C.rankReward.undoEvery10:0),0)}};
 }),
 updateSettings:(patch:Partial<PlayerSettings>)=>transact(p=>updateSettings(p.settings,patch)),
 setName:(name:string)=>transact(p=>{const value=name.trim();if(p.profile.playerName!==null||!value||Array.from(value).length>20)throw Error('Invalid or already set name');p.profile.playerName=value;}),
 rename:(name:string)=>transact((p,now)=>{const value=name.trim();if(p.profile.playerName===null||!value||Array.from(value).length>20||value===p.profile.playerName)throw Error('Invalid name');if(!spendResource(p.resources,'gem',C.nameChangeGemCost,now))return false;p.profile.playerName=value;return true;}),
 setIcon:(iconId:string)=>transact(p=>{if(!/^[a-zA-Z0-9_-]{1,40}$/.test(iconId))throw Error('Invalid icon');p.profile.iconId=iconId;}),
};
