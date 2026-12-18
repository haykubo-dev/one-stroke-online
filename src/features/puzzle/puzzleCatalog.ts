export type Difficulty = 'BEGINNER'|'NORMAL'|'HARD'|'EXPERT'|'MASTER';
export type StageEntry = {id:string;seasonId:string;stage:number;difficulty:Difficulty;file:string|null};
const levels:Difficulty[]=['BEGINNER','NORMAL','HARD','EXPERT','MASTER'];
type Entry={id:string;mode:string;domain?:string;season?:number;stage:number;stageId:string;difficulty:Difficulty};
let entries:Entry[]=[];
export let seasons=[1];
export let currentSeason=1;
export let CLASSIC_STAGES:StageEntry[]=[];
const pad=(n:number)=>String(n).padStart(3,'0');
function stages(counts:number[],domain?:string,season=currentSeason):StageEntry[]{let stage=0;return levels.flatMap((difficulty,i)=>Array.from({length:counts[i]},()=>{stage++;const id=domain?`${domain.toLowerCase()}_${pad(stage)}`:`s${String(season).padStart(2,'0')}_${pad(stage)}`;const file=domain?`challenge_${domain.toLowerCase()}_${pad(stage)}`:`classic_${difficulty.toLowerCase()}_${pad(stage)}`;return {id,seasonId:domain?'':`s${String(season).padStart(2,'0')}`,stage,difficulty,file:entries.some(e=>e.stageId===id&&e.id===file&&e.difficulty===difficulty&&e.mode===(domain?'CHALLENGE':'CLASSIC')&&(domain?e.domain===domain:e.season===season))?file:null};}));}
export function selectSeason(n:number){if(!seasons.includes(n))return;currentSeason=n;CLASSIC_STAGES=stages([10,25,25,25,15]);}
export function challengeStages(domain:string){return stages(domain==='NEXUS'?[0,5,15,20,10]:[3,3,3,3,3],domain);}
export async function refreshCatalog(){const r=await fetch(`${import.meta.env.BASE_URL}puzzles/catalog.json`,{cache:'no-store'});if(!r.ok)throw Error('問題カタログを読み込めません');const data:unknown=await r.json();if(!Array.isArray(data))throw Error('Invalid catalog');entries=data;seasons=[...new Set([1,...entries.filter(e=>e.mode==='CLASSIC'&&Number.isInteger(e.season)&&e.season!>=1&&e.season!<=999).map(e=>e.season!)])].sort((a,b)=>a-b);selectSeason(seasons.includes(currentSeason)?currentSeason:1);}
selectSeason(1);

export function classicStagesForSeason(season:number){return stages([10,25,25,25,15],undefined,season);}
