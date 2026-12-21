'use strict';
// Compile and reuse the actual puzzle engine from src/features/puzzle.
// Wire shape is a bounded PoC format, NOT a final format.
const {PuzzleEngine}=require('../../build/sync-ranking-rules/puzzleEngine.js');
const {need,integer,fields}=require('../../../backend/poc/sync-ranking/domain.cjs');
function verify(pack,body){
  need([3,10].includes(pack.puzzles.length)&&Array.isArray(body.stages)&&body.stages.length===pack.puzzles.length);
  need(integer(body.transitionElapsedMs)&&Buffer.byteLength(JSON.stringify(body))<=512*1024,'EVIDENCE_LIMIT');
  let elapsed=body.transitionElapsedMs, events=0;
  const stages=pack.puzzles.map((p,index)=>{
    const s=body.stages[index];fields(s,['puzzleId','elapsedMs','events']);
    need(s.puzzleId===p.id&&integer(s.elapsedMs)&&s.elapsedMs>0&&Array.isArray(s.events));
    elapsed+=s.elapsedMs;
    const engine=new PuzzleEngine(p);let retry=0,hint=0,undo=0,last=-1;const unique=new Set();
    for(const ev of s.events){
      fields(ev,['type','at','node']);
      need(++events<=12000&&integer(ev.at)&&ev.at>=last&&ev.at<=s.elapsedMs,'INVALID_EVIDENCE');
      last=ev.at;need(engine.state!=='CLEARED','INVALID_EVIDENCE');
      if(ev.type==='START'){need(integer(ev.node)&&engine.start(ev.node),'INVALID_MOVE');}
      else if(ev.type==='MOVE'){
        need(integer(ev.node),'INVALID_MOVE');
        if(engine.state==='WAITING')need(engine.resume(engine.currentNode),'INVALID_MOVE');
        need(engine.moveTo(ev.node),'INVALID_MOVE');
        for(const e of engine.snapshot.usedEdges)unique.add(e);
      }else{
        need(ev.node===undefined);
        if(ev.type==='UNDO'){need(engine.undo(),'INVALID_MOVE');undo++;}
        else if(ev.type==='RETRY'){need(engine.state!=='READY','INVALID_MOVE');engine.retry();retry++;}
        else if(ev.type==='HINT'){need(engine.state!=='READY'&&++hint<=2,'HINT_LIMIT');}
        else need(false,'INVALID_EVIDENCE');
      }
    }
    need(engine.state==='CLEARED'&&unique.size===p.edges.length,'INCOMPLETE');
    return {edges:unique.size,retry,hint,undo};
  });
  need(elapsed===body.elapsedMs,'INVALID_TIME');
  return stages;
}
module.exports={verify};
