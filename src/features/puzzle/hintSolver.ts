import { startState, transition, legalEdges, isComplete } from "./puzzleRules";
import type { PuzzleState } from "./puzzleState";
import type { Puzzle } from './puzzleTypes';
export type PuzzleHint = {kind:'start'; nodeId:number} | {kind:'edge'; edgeIndex:number};
// Euler trail criterion: connected non-isolated vertices, and either
// zero odd vertices or two odd vertices with the start among them.
export function findHint(puzzle: Puzzle, current: number | null, isUsed: (i:number)=>boolean, snapshot?: PuzzleState): PuzzleHint | null {
 if(puzzle.nodes.some(n=>n.order!==undefined || n.keyId!==undefined || n.warpId!==undefined) || puzzle.edges.some(e=>e.direction || e.lockId!==undefined)) {
  if(current!==null && !snapshot) {
   if(puzzle.nodes.some(n=>n.order!==undefined || n.keyId!==undefined || n.warpId!==undefined)) throw new Error("HINT_STATE_REQUIRED");
   return directedHint(puzzle,current,isUsed);
  }
  return constrainedHint(puzzle,current===null?undefined:snapshot);
 }

 const adjacency = new Map<number, {to:number; index:number}[]>();
 for (const n of puzzle.nodes) adjacency.set(n.id, []);
 for (const [i,e] of puzzle.edges.entries()) {
  if(isUsed(i)) continue;
  const a=adjacency.get(e.from), b=adjacency.get(e.to);
  if(!a || !b || e.from===e.to) return null;
  a.push({to:e.to,index:i}); b.push({to:e.from,index:i});
 }
 const live=[...adjacency.keys()].filter(n=>adjacency.get(n)!.length>0);
 if(!live.length) return null;
 const odd=live.filter(n=>adjacency.get(n)!.length%2===1);
 if(odd.length!==0 && odd.length!==2) return null;
 const start=current ?? odd[0] ?? live[0];
 if(!adjacency.get(start)?.length || (odd.length===2 && !odd.includes(start))) return null;
 // Hierholzer: consume each edge once, then reverse the backtracked route.
 const stack=[{node:start,via:-1}], route:number[]=[], used=new Set<number>();
 while(stack.length){
  const top=stack[stack.length-1], edges=adjacency.get(top.node)!;
  while(edges.length && used.has(edges[edges.length-1].index)) edges.pop();
  const edge=edges.pop();
  if(edge){used.add(edge.index);stack.push({node:edge.to,via:edge.index});}
  else {const item=stack.pop()!;if(item.via!==-1)route.push(item.via);}
 }
 if(used.size!==puzzle.edges.filter((_,i)=>!isUsed(i)).length) return null;
 return current===null ? {kind:'start',nodeId:start} : {kind:'edge',edgeIndex:route[route.length-1]};
}

// Exact search for the small VECTOR prototype. Budget exhaustion is not a dead end.
function directedHint(p: Puzzle, current: number|null, isUsed:(i:number)=>boolean): PuzzleHint|null {
 const used=new Set(p.edges.flatMap((_,i)=>isUsed(i)?[i]:[]));
 const failed=new Set<string>(); let budget=50000;
 function search(node:number): boolean {
  if(used.size===p.edges.length)return true;
  if(--budget<0)throw new Error('HINT_SEARCH_LIMIT');
  const key=node+':'+[...used].sort((a,b)=>a-b).join(',');
  if(failed.has(key))return false;
  for(const [i,e] of p.edges.entries()){
   if(used.has(i))continue;
   const next=e.from===node&&e.direction!=='backward'?e.to:e.to===node&&e.direction!=='forward'?e.from:null;
   if(next===null)continue;
   used.add(i); const ok=search(next); used.delete(i); if(ok)return true;
  }
  failed.add(key);return false;
 }
 if(current===null){for(const n of p.nodes)if(search(n.id))return {kind:'start',nodeId:n.id};return null;}
 for(const [i,e] of p.edges.entries()){
  if(used.has(i))continue;
  const next=e.from===current&&e.direction!=='backward'?e.to:e.to===current&&e.direction!=='forward'?e.from:null;
  if(next===null)continue;
  used.add(i);const ok=search(next);used.delete(i);if(ok)return {kind:'edge',edgeIndex:i};
 }
 return null;
}

function constrainedHint(p:Puzzle, state?:PuzzleState):PuzzleHint|null {
 const failed=new Set<string>(); let budget=50000;
 function moves(s:PuzzleState) {return legalEdges(p,s).flatMap(i=>{const e=p.edges[i];const next=transition(p,s,e.from===s.currentNode?e.to:e.from);return next?[{i,next}]:[];});}
 function search(s:PuzzleState):boolean {
  if(isComplete(p,s))return true;
  if(--budget<0)throw new Error('HINT_SEARCH_LIMIT');
  const key=JSON.stringify([s.currentNode,[...s.usedEdges].sort((a,b)=>a-b),s.nextOrder,[...s.acquiredKeys].sort(),[...s.usedPortals].sort()]);
  if(failed.has(key))return false;
  for(const {next} of moves(s))if(search(next))return true;
  failed.add(key);return false;
 }
 if(!state){for(const n of p.nodes){const s=startState(p,n.id);if(s&&search(s))return {kind:'start',nodeId:n.id};}return null;}
 for(const {i,next} of moves(state))if(search(next))return {kind:'edge',edgeIndex:i};
 return null;
}
