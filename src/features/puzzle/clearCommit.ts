import { storage, atomic, hasNativeScope, flushStorage } from '../storage/repository';
import { recordFirstClear } from './recordHistory';
import { playerManager } from '../player/playerManager';
import * as classic from './progressStorage';
import * as challenge from './challengeProgress';
import type { Difficulty } from './puzzleCatalog';
import type { PlayResult } from './puzzleTypes';
const KEY = 'one_stroke_pending_clear_v1';
type Pending = {clearId:string; stageId:string; difficulty:Difficulty; challenge:boolean; result:PlayResult; stars:number; previousStars:number|null; clearedAt?:string};
function apply(p:Pending) {
 const growth=atomic(()=>{
  const store = p.challenge ? challenge : classic;
  const growth = playerManager.recordClassicClear({clearId:p.clearId,mode:p.challenge?'CHALLENGE':'CLASSIC',firstClear:p.previousStars===null,hintUsed:p.result.hintUsed,undoCount:p.result.undoCount,perfect:p.stars===3},p.stageId,p.difficulty,p.stars,p.previousStars);
  if(p.previousStars===null && p.clearedAt) recordFirstClear(p.stageId,p.clearedAt);
  store.saveClearRecord(p.stageId,Math.max(1,p.result.clearTimeMs),p.stars,p.clearId);
  storage.removeItem(KEY);
  return growth;
 });
 const notify=()=>window.dispatchEvent(new Event('player-resources-changed'));
 if(hasNativeScope())void flushStorage().then(notify).catch(()=>{});else notify();
 return growth;
}
export function recoverPendingClear():void {
  const raw=storage.getItem(KEY);
  if(raw!==null) apply(JSON.parse(raw) as Pending);
}
export function commitClear(p:Pending) {
  recoverPendingClear();
  storage.setItem(KEY,JSON.stringify({...p,clearedAt:p.clearedAt??new Date().toISOString()}));
  return apply({...p,clearedAt:p.clearedAt??new Date().toISOString()});
}
