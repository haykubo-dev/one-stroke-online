import type {Puzzle} from '../features/puzzle/puzzleTypes';
import type {StageEntry} from '../features/puzzle/puzzleCatalog';
export async function loadPuzzle(stage:StageEntry,domain?:string):Promise<Puzzle>{
 const n=String(stage.stage).padStart(3,'0');const file=domain?`challenge_${domain.toLowerCase()}_${n}`:`classic_${stage.difficulty.toLowerCase()}_${n}`;
 if(stage.file!==file|| (domain?!['VECTOR','SEQUENCE','ACCESS','PORTAL','NEXUS'].includes(domain):!/^s\d{2,3}$/.test(stage.seasonId)))throw Error('Invalid stage');
 const path=domain?`challenge/${domain.toLowerCase()}`:`classic/season${stage.seasonId.slice(1)}`;
 const r=await fetch(`${import.meta.env.BASE_URL}puzzles/${path}/${file}.json`,{cache:'no-store'});if(!r.ok)throw Error('Puzzle load failed');const p=await r.json() as Puzzle;
 if(p.id!==file||p.stageId!==stage.id||p.stage!==stage.stage||p.difficulty!==stage.difficulty||p.mode!==(domain?'CHALLENGE':'CLASSIC')||p.schemaVersion!==(domain?2:1)||(domain?p.domain!==domain||p.season!==undefined:p.season!==Number(stage.seasonId.slice(1)))||!Array.isArray(p.nodes)||!Array.isArray(p.edges)||!p.rules?.starCriteria)throw Error('Invalid puzzle');return p;
}
