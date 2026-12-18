import type { Puzzle } from '../puzzle/puzzleTypes';
import { storage } from '../storage/repository';
export type Kind = 'DAILY'|'MONTHLY';
export const courses = ['NORMAL','HARD','EXPERT','MASTER'] as const;
export type Course = typeof courses[number];
export type RecordEntry = {course:Course; best:number|null; time:number;};
const key='one_stroke_ranking_v1';
export function eventInfo(kind:Kind, now=Date.now()) {
 const d=new Date(now+9*3600000), y=d.getUTCFullYear(), m=d.getUTCMonth(), day=d.getUTCDate();
 const id=kind+'-'+d.toISOString().slice(0,kind==='DAILY'?10:7);
 const start=Date.UTC(y,m,kind==='DAILY'?day:1,kind==='DAILY'?3:10)-9*3600000;
 const end=Date.UTC(y,kind==='DAILY'?m:m+1,kind==='DAILY'?day+1:1)-9*3600000;
 return {id,start,end,open:now>=start&&now<end,count:kind==='DAILY'?3:10};
}
function read():Record<string,RecordEntry>{const raw=storage.getItem(key);return raw?JSON.parse(raw):{};}
export function entry(id:string){return read()[id] as RecordEntry|undefined;}
export function save(id:string, value:RecordEntry){const all=read();all[id]=value;storage.setItem(key,JSON.stringify(all));}
export function history(kind:Kind){return Object.entries(read()).filter(([id,r])=>id.startsWith(kind+'-')&&r.best!==null).sort(([a],[b])=>b.localeCompare(a));}
export function score(edges:number, ms:number, baseline:number, hints:number, undos:number, retries:number){
 return {path:edges*137,time:Math.floor(30000*baseline/(baseline+ms)),retry:retries>=5?0:Math.floor(3000/2**retries),hint:Math.max(0,1000-hints*500),undo:Math.max(0,500-undos*100)};
}
// Dedicated deterministic trial graphs: union of edge-disjoint cycles, connected and Eulerian.
// Production must replace this with curated, versioned event manifests.
export function trialPuzzle(id:string,course:Course,index:number):Puzzle {
 let seed=2166136261;for(const c of `${id}/${course}/${index}`)seed=Math.imul(seed^c.charCodeAt(0),16777619)>>>0;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const level=courses.indexOf(course), n=7+level*3+index%3;
 const nodes=Array.from({length:n},(_,i)=>{const a=2*Math.PI*i/n;const r=.75+rand()*.25;return {id:i,x:r*Math.cos(a),y:r*Math.sin(a)};});
 const edges:Puzzle['edges']=[], used=new Set<string>();
 const addCycle=(order:number[])=>{const pairs=order.map((from,i)=>({from,to:order[(i+1)%order.length]}));const keys=pairs.map(e=>[e.from,e.to].sort((a,b)=>a-b).join(':'));if(keys.some(k=>used.has(k)))return false;keys.forEach(k=>used.add(k));edges.push(...pairs);return true;};
 addCycle(nodes.map(n=>n.id));
 for(let k=0;k<level+1;k++){for(let attempt=0;attempt<200;attempt++){const order=nodes.map(n=>n.id);for(let i=n-1;i>0;i--){const j=Math.floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]];}if(addCycle(order.slice(0,Math.min(n,4+level))))break;}}
 return {id:`${id}-${course}-${index}`,schemaVersion:1,mode:'RANKING',difficulty:course,nodes,edges,rules:{undoLimit:null}};
}
