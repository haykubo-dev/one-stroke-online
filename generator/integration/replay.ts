import { PuzzleEngine } from '../../src/features/puzzle/puzzleEngine';
import type { Puzzle } from '../../src/features/puzzle/puzzleTypes';
export function verify(p: Puzzle, route: number[]) {
  let step=0;
  try {
    if (![1,2].includes(p.schemaVersion) || !p.nodes.length || !p.edges.length) throw Error('invalid puzzle');
    const ids=new Set(p.nodes.map(n=>n.id));
    if(ids.size!==p.nodes.length || p.nodes.some(n=>!Number.isInteger(n.id)||!Number.isFinite(n.x)||!Number.isFinite(n.y))) throw Error('invalid nodes');
    const pairs=new Set<string>();
    for(const e of p.edges){const k=[e.from,e.to].sort((a,b)=>a-b).join(':'); if(!ids.has(e.from)||!ids.has(e.to)||e.from===e.to||pairs.has(k)) throw Error('invalid edge'); pairs.add(k);}
    if(!Array.isArray(route)||route.length!==p.edges.length+1||route.some(n=>!Number.isInteger(n))) throw Error('invalid witness length or node');
    const engine=new PuzzleEngine(p);
    if(!engine.start(route[0])) throw Error('start rejected');
    for(step=1;step<route.length;step++){
      if(!engine.moveTo(route[step])) throw Error('move rejected');
      if(engine.currentNode!==route[step] && engine.state!=='CLEARED') {engine.release(); if(engine.currentNode===null||!engine.resume(engine.currentNode)) throw Error('portal resume rejected');}
    }
    if(engine.state!=='CLEARED'||engine.progress!==engine.total) throw Error('not cleared');
    return {ok:true,edges:engine.progress,portals:engine.snapshot.usedPortals.size};
  } catch(e){return {ok:false,step,error:String(e)};}
}
