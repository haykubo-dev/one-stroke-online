'use strict';
// v1 competition graphs: simple undirected edges. Gimmicks fail closed until an
// equivalent server replay implementation is available. Only operator packs accepted.
const {need,fields,id,int,hash}=require('./core.cjs');
const {DIFFICULTIES}=require('./contract.cjs');
const MAX_ACTIONS=12000,MAX_STAGE_MS=31*86400000;
function pack(raw,p,d,version,expectedHash){
 need(typeof raw==='string'&&Buffer.byteLength(raw)<=192*1024&&hash(raw)===expectedHash,'PACK_INVALID',409);
 let x;try{x=JSON.parse(raw);}catch{need(false,'PACK_INVALID',409);}
 fields(x,['schemaVersion','tournamentId','difficulty','version','puzzles'],['schemaVersion','tournamentId','difficulty','version','puzzles']);
 need(x.schemaVersion===1&&x.tournamentId===p.tournamentId&&x.difficulty===d&&DIFFICULTIES.includes(d)&&x.version===version&&id(version)&&Array.isArray(x.puzzles)&&x.puzzles.length===(p.type==='DAILY'?3:10),'PACK_INVALID',409);
 const ids=new Set();
 for(const s of x.puzzles){
  fields(s,['id','schemaVersion','mode','difficulty','nodes','edges','rules'],['id','schemaVersion','mode','difficulty','nodes','edges','rules']);
  need(id(s.id)&&!ids.has(s.id)&&s.schemaVersion===1&&s.mode==='RANKING'&&s.difficulty===d&&s.rules?.undoLimit===null&&Object.keys(s.rules).length===1,'PACK_INVALID',409);ids.add(s.id);
  need(Array.isArray(s.nodes)&&s.nodes.length>=3&&s.nodes.length<=128&&Array.isArray(s.edges)&&s.edges.length>=3&&s.edges.length<=512,'PACK_INVALID',409);
  const nodes=new Set(),graph=new Map(),pairs=new Set(),coordinates=new Set();
  for(const n of s.nodes){fields(n,['id','x','y'],['id','x','y']);need(int(n.id,9999)&&!nodes.has(n.id)&&[n.x,n.y].every(z=>typeof z==='number'&&Number.isFinite(z)&&Math.abs(z)<=100)&&!coordinates.has(n.x+':'+n.y),'PACK_INVALID',409);coordinates.add(n.x+':'+n.y);nodes.add(n.id);graph.set(n.id,[]);}
  for(const e of s.edges){fields(e,['from','to'],['from','to']);const pair=[e.from,e.to].sort((a,b)=>a-b).join(':');need(nodes.has(e.from)&&nodes.has(e.to)&&e.from!==e.to&&!pairs.has(pair),'PACK_INVALID',409);pairs.add(pair);graph.get(e.from).push(e.to);graph.get(e.to).push(e.from);}
  const seen=new Set(),todo=[s.nodes[0].id];while(todo.length){const n=todo.pop();if(seen.has(n))continue;seen.add(n);todo.push(...graph.get(n));}
  need(seen.size===nodes.size&&[0,2].includes([...graph.values()].filter(a=>a.length%2).length),'PACK_INVALID',409);
 }
 return x;
}
function stage(s,p){
 fields(s,['puzzleId','elapsedMs','retryCount','hintCount','undoCount','actions'],['puzzleId','elapsedMs','retryCount','hintCount','undoCount','actions']);
 need(s.puzzleId===p.id&&int(s.elapsedMs,MAX_STAGE_MS)&&s.elapsedMs>0&&Array.isArray(s.actions)&&s.actions.length>0&&s.actions.length<=MAX_ACTIONS,'INVALID_RESULT',409);
 const graph=new Map(p.edges.map((e,i)=>[[e.from,e.to].sort((a,b)=>a-b).join(':'),i])),nodes=new Set(p.nodes.map(n=>n.id));
 let at=null,stack=[],used=new Set(),retry=0,hint=0,undo=0,lastTime=0;
 for(const a of s.actions){
  need(Array.isArray(a)&&[2,3].includes(a.length)&&int(a[1],s.elapsedMs)&&a[1]>=lastTime&&used.size!==p.edges.length,'INVALID_PROOF',409);
  lastTime=a[1];const [op,,n]=a;
  if(op==='s'){need(a.length===3&&at===null&&nodes.has(n),'INVALID_PROOF',409);at=n;}
  else if(op==='m'){
   need(a.length===3&&at!==null&&nodes.has(n),'INVALID_PROOF',409);const e=graph.get([at,n].sort((a,b)=>a-b).join(':'));
   need(e!==undefined&&!used.has(e),'INVALID_PROOF',409);stack.push([at,e]);used.add(e);at=n;
  }else if(op==='u'){need(a.length===2&&stack.length,'INVALID_PROOF',409);const [previous,e]=stack.pop();at=previous;used.delete(e);undo++;}
  else if(op==='r'){need(a.length===2,'INVALID_PROOF',409);at=null;stack=[];used=new Set();retry++;}
  else if(op==='h'){need(a.length===2&&++hint<=2,'INVALID_PROOF',409);}
  else need(false,'INVALID_PROOF',409);
 }
 need(used.size===p.edges.length&&s.elapsedMs-lastTime<=1000&&retry===s.retryCount&&hint===s.hintCount&&undo===s.undoCount,'INVALID_RESULT',409);
 return {edges:p.edges.length,retry,hint,undo};
}
function result(b,pack,issuedAt,acceptedAt){
 fields(b,['outcome','entryGeneration','elapsedMs','stages','transitionElapsedMs'],['outcome','entryGeneration']);
 need(int(b.entryGeneration)&&b.entryGeneration>0,'INVALID_RESULT',409);
 if(b.outcome==='ABANDONED'){need(Object.keys(b).length===2,'INVALID_RESULT',409);return null;}
 need(b.outcome==='COMPLETED'&&int(b.elapsedMs,MAX_STAGE_MS)&&b.elapsedMs>0&&int(b.transitionElapsedMs,MAX_STAGE_MS)&&Array.isArray(b.stages)&&b.stages.length===pack.puzzles.length,'INVALID_RESULT',409);
 const stages=b.stages.map((s,i)=>stage(s,pack.puzzles[i]));
 need(b.stages.reduce((a,s)=>a+s.elapsedMs,0)+b.transitionElapsedMs===b.elapsedMs&&b.elapsedMs<=acceptedAt-issuedAt+250,'INVALID_TIME',409);
 return stages;
}
module.exports={pack,stage,result,MAX_ACTIONS};
