import type { Puzzle } from './puzzleTypes';
import { copyState, initialState, type PuzzleState } from './puzzleState';
// Reject unsupported gimmicks rather than silently ignore them.
export function assertSupported(p: Puzzle): void {
  const orders=p.nodes.flatMap(n=>n.order===undefined?[]:[n.order]).sort((a,b)=>a-b);
  if(orders.some((n,i)=>n!==i+1)) throw new Error("Invalid sequence");
  const keys=p.nodes.flatMap(n=>n.keyId===undefined?[]:[n.keyId]);
  if(keys.some(k=>typeof k!=="string" || !k.trim()) || new Set(keys).size!==keys.length || p.edges.some(e=>e.lockId!==undefined && !keys.includes(e.lockId)) || p.nodes.some(n=>n.keyId!==undefined && n.order!==undefined) || p.edges.some(e=>e.lockId!==undefined && e.direction!==undefined)) throw new Error("Invalid access");
  const portals=p.nodes.filter(n=>n.warpId!==undefined);
  if(portals.some(n=>typeof n.warpId!=="string" || !n.warpId.trim() || n.order!==undefined || n.keyId!==undefined || portals.filter(m=>m.warpId===n.warpId).length!==2)) throw new Error("Invalid portal");
  if (p.edges.some(e=>(e.direction!==undefined && e.direction!=="forward" && e.direction!=="backward"))) {
    throw new Error('Unsupported gimmick');
  }
}
export function startState(p: Puzzle, nodeId: number): PuzzleState | null {
  const node=p.nodes.find(n=>n.id===nodeId);
  if (!node || node.warpId!==undefined || (node.order!==undefined && node.order!==1)) return null;
  return {...initialState(), currentNode:nodeId, nextOrder:node.order===1?2:1, acquiredKeys:new Set(node.keyId===undefined?[]:[node.keyId])};
}
export function legalEdges(p: Puzzle, s: PuzzleState): number[] {
  if(s.currentNode===null) return [];
  return p.edges.flatMap((e,i)=>!s.usedEdges.has(i) && (e.lockId===undefined || s.acquiredKeys.has(e.lockId)) && e.from!==e.to && ((e.from===s.currentNode && e.direction!=="backward") || (e.to===s.currentNode && e.direction!=="forward")) && canEnter(p,s,e.from===s.currentNode?e.to:e.from) ? [i] : []);
}
function canEnter(p:Puzzle,s:PuzzleState,id:number):boolean {
  const n=p.nodes.find(n=>n.id===id);
  return !!n && (n.order===undefined || n.order<=s.nextOrder);
}
export function transition(p: Puzzle, s: PuzzleState, nodeId: number): PuzzleState | null {
  const i=legalEdges(p,s).find(i=>{const e=p.edges[i]; return (e.from===s.currentNode?e.to:e.from)===nodeId;});
  if(i===undefined) return null;
  const next=copyState(s); next.usedEdges.add(i); next.currentNode=nodeId;
  if(p.nodes.find(n=>n.id===nodeId)?.order===next.nextOrder) next.nextOrder++;
  const key=p.nodes.find(n=>n.id===nodeId)?.keyId;
  if(key!==undefined) next.acquiredKeys.add(key);
  const portal=p.nodes.find(n=>n.id===nodeId)?.warpId;
  if(portal!==undefined && !next.usedPortals.has(portal)){
    const partner=p.nodes.find(n=>n.warpId===portal && n.id!==nodeId)!;
    next.usedPortals.add(portal); next.currentNode=partner.id;
  }
  return next;
}
export function isComplete(p: Puzzle,s: PuzzleState): boolean {return s.usedEdges.size===p.edges.length && p.nodes.every(n=>n.order===undefined || n.order<s.nextOrder);}
