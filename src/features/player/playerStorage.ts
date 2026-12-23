import { storage, newId } from '../storage/repository';
import { PLAYER_CONFIG as C } from './playerConfig';
import type { PlayerData, ModeAchievements } from './playerTypes';
const emptyMode = ():ModeAchievements => ({totalClears:0,firstClears:0,noHintClears:0,noUndoClears:0,perfectClears:0});
export function createPlayer(now=Date.now()):PlayerData {
  return {schemaVersion:C.schemaVersion,profile:{playerId:newId(),playerName:null,iconId:C.defaultIcon,titleId:null,isGuest:true,createdAt:now},resources:{...C.initial,nextRecoveryAt:null},rank:{totalExp:0,lastRewardedRank:1},achievements:{totalClears:0,modes:{CLASSIC:emptyMode(),CHALLENGE:emptyMode(),DAILY:emptyMode(),ENDLESS:emptyMode()},unlockedTitleIds:[],recordedClearIds:[]},settings:{language:navigator.language.toLowerCase().startsWith('ja')?'ja':'en',reducedEffects:false,bgmEnabled:true,seEnabled:true,vibrationEnabled:true,bgmVolume:0.7,seVolume:0.7},updatedAt:now};
}
function validate(data:unknown, template:unknown, path='player'):void {
  if(template===null){ if(data!==null && !(path.endsWith('nextRecoveryAt') ? typeof data==='number'&&Number.isSafeInteger(data)&&data>=0 : typeof data==='string')) throw Error('Invalid '+path); return; }
  if(Array.isArray(template)){if(!Array.isArray(data)||!data.every(x=>typeof x==='string'))throw Error('Invalid '+path);return;}
  if(typeof template==='object'){if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid '+path);for(const [k,v] of Object.entries(template))validate((data as Record<string,unknown>)[k],v,path+'.'+k);return;}
  if(typeof data!==typeof template)throw Error('Invalid '+path);
  if(typeof data==='number'&&(!Number.isFinite(data)||data<0|| (path.endsWith('Volume')?data>1:!Number.isSafeInteger(data))))throw Error('Invalid '+path);
}
export function parsePlayer(raw:string):PlayerData {
  const p:unknown=JSON.parse(raw);
  if(p && typeof p==='object' && 'schemaVersion' in p && p.schemaVersion===1 && 'resources' in p && p.resources && typeof p.resources==='object' && !Array.isArray(p.resources)){
    const r=p.resources as Record<string,unknown>;
    const old=r.gemCount;
    if(Object.hasOwn(r,'luxCount') && Object.hasOwn(r,'gemCount') && r.luxCount!==old) throw Error('Conflicting legacy currency');
    if(!Object.hasOwn(r,'luxCount')) r.luxCount=old;
    delete r.gemCount;
    p.schemaVersion=2;
  }if(p && typeof p==='object' && 'settings' in p && p.settings && typeof p.settings==='object' && !('reducedEffects' in p.settings)) Object.assign(p.settings,{reducedEffects:false});validate(p,createPlayer());const result=p as PlayerData;
  if(result.schemaVersion!==C.schemaVersion||!['ja','en'].includes(result.settings.language)||result.rank.lastRewardedRank<1||!result.profile.playerId)throw Error('Unsupported or invalid player data');
  if(result.achievements.restoredStatistics!==undefined)validate(result.achievements.restoredStatistics,emptyMode(),"player.achievements.restoredStatistics");
  if(result.profile.lastLoginAt!==undefined && (!Number.isSafeInteger(result.profile.lastLoginAt)||result.profile.lastLoginAt<0))throw Error("Invalid login date");
  return result;
}
export function savePlayer(p:PlayerData):void {storage.setItem(C.storageKey,JSON.stringify(p));}

export function loadPlayer():PlayerData { const raw=storage.getItem(C.storageKey);if(raw===null){const p=createPlayer();savePlayer(p);return p;}const p=parsePlayer(raw);if(JSON.parse(raw).schemaVersion!==p.schemaVersion)savePlayer(p);return p; }
