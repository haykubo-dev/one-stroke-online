import { PLAYER_CONFIG as C } from './playerConfig';
import type { PlayerData } from './playerTypes';
import { grantResource } from './resourceManager';
export function requiredTotal(rank:number):number {const n=rank-1;return n*C.baseExp+C.expIncrement*n*(n-1)/2;}
export function getRankInfo(totalExp:number){let rank=1;while(rank<C.maxRank&&totalExp>=requiredTotal(rank+1))rank++;const currentExp=totalExp-requiredTotal(rank);const isMax=rank===C.maxRank;return {rank,isMax,currentExp,nextExp:isMax?null:requiredTotal(rank+1)-requiredTotal(rank),stockExp:isMax?currentExp:0};}
export function reconcileRank(p:PlayerData,now=Date.now()):number[]{const {rank}=getRankInfo(p.rank.totalExp);const rewarded:number[]=[];for(let r=p.rank.lastRewardedRank+1;r<=rank;r++){grantResource(p.resources,'stamina',C.rankReward.stamina,now);if(r%5===0){grantResource(p.resources,'hint',C.rankReward.hintEvery5,now);grantResource(p.resources,'undo',C.rankReward.undoEvery5,now);}if(r%10===0){grantResource(p.resources,'hint',C.rankReward.hintEvery10,now);grantResource(p.resources,'undo',C.rankReward.undoEvery10,now);}p.rank.lastRewardedRank=r;rewarded.push(r);}return rewarded;}
export function addExp(p:PlayerData,exp:number,now=Date.now()):number[]{if(!Number.isSafeInteger(exp)||exp<0||!Number.isSafeInteger(p.rank.totalExp+exp))throw Error('Invalid EXP');p.rank.totalExp+=exp;return reconcileRank(p,now);}
