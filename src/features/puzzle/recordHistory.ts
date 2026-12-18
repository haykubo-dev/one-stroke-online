import { storage } from '../storage/repository';
export type History = { plays:number; firstClear?:string; partial:boolean };
const KEY='one_stroke_stage_history_v1';
export function loadHistory():Record<string,History>{try{return JSON.parse(storage.getItem(KEY)||'{}')||{};}catch{return {};}}
export function recordAttempt(id:string,partial:boolean){const all=loadHistory();const h=all[id]??{plays:0,partial};h.plays++;all[id]=h;storage.setItem(KEY,JSON.stringify(all));}
export function recordFirstClear(id:string,date:string){const all=loadHistory();const h=all[id]??{plays:0,partial:true};if(!h.firstClear)h.firstClear=date;all[id]=h;storage.setItem(KEY,JSON.stringify(all));}
