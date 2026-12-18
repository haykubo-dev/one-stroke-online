import type { GameMode, PlayerAchievements } from './playerTypes';
export type ClearAchievement = {clearId:string;mode:GameMode;firstClear:boolean;hintUsed:boolean;undoCount:number;perfect:boolean};
export function recordAchievement(a:PlayerAchievements,c:ClearAchievement):boolean {
 if(!c.clearId||!Number.isSafeInteger(c.undoCount)||c.undoCount<0)throw Error('Invalid clear');
 if(a.recordedClearIds.includes(c.clearId))return false;
 const m=a.modes[c.mode];if(!m)throw Error('Invalid mode');
 a.totalClears++;m.totalClears++;if(c.firstClear)m.firstClears++;if(!c.hintUsed)m.noHintClears++;if(c.undoCount===0)m.noUndoClears++;if(c.perfect)m.perfectClears++;a.recordedClearIds.push(c.clearId);return true;
}
