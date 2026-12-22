import { atomic,flushStorage,newId,storage } from '../../features/storage/repository';
import type { Puzzle } from '../../features/puzzle/puzzleTypes';
import type { CompetitionAction } from '../../screens/play/PlayScreen';
import { OnlineError,type OnlineSession } from './session';
import type { Course } from '../../features/ranking/ranking';
export type Entry={difficulty:Course;entryGeneration:number;bestScore:number|null;rank:number|null;participantCount:number;rankedCount:number;inRewardRange:boolean};
export type CourseInfo={difficulty:Course;participantCount:number;rankedCount:number;luxByRank:number[];completionExp:number;completionHints:number};
export type Tournament={tournamentId:string;type:'DAILY'|'RANKING';status:'OPEN'|'SCHEDULED'|'SETTLING'|'CLOSED';startsAt:string;endsAt:string;serverNow:string;competitionEnabled:boolean;entry:Entry|null;stageCount:number;courses:CourseInfo[];localFixture:boolean};
export type Started={playId:string;entryGeneration:number;stageCount:number;serverIssuedAt:string;endsAt:string;scoringVersion:string;puzzlePack:{version:string;contentHash:string;inlineJson?:string;downloadUrl?:string|null;urlExpiresAt?:string|null}};
export type StageResult={puzzleId:string;elapsedMs:number;retryCount:number;hintCount:number;undoCount:number;actions:CompetitionAction[]};
export type Outcome={outcome:'COMPLETED';entryGeneration:number;elapsedMs:number;stages:StageResult[];transitionElapsedMs:number}|{outcome:'ABANDONED';entryGeneration:number};
export type Result={score:number|null;bestScore:number|null;isNewRecord:boolean;rank:number|null;rankStatus:string;participantCount:number;rankedCount:number;acceptedAt:string};
export type Board={leaderboard:{rank:number|null;playerName:string;iconId:string;score:number}[];nextCursor:string|null;rankStatus:string;myEntry:Entry|null;participantCount:number;rankedCount:number};
export type History={records:{tournamentId:string;type:string;difficulty:Course;rank:number;score:number;rewards:{exp:number;hints:number;lux:number};rewardGranted:boolean}[];nextCursor:string|null};
type Pending={version:1;kind:'entry'|'start'|'result';tournamentId:string;method:'PUT'|'POST';path:string;operationId:string;body:unknown};
const KEY='one_stroke_ranking_v1';
const route=(id:string)=>{if(!/^(daily-\d{4}-\d{2}-\d{2}|ranking-\d{4}-\d{2})$/.test(id))throw Error('INVALID_TOURNAMENT');return '/v1/rankings/'+id;};
export class RankingClient{
 private readonly online:OnlineSession;
 constructor(online:OnlineSession){this.online=online;}
 get pending():Pending|null{
  const raw=storage.getItem(KEY);if(!raw)return null;
  const x=JSON.parse(raw) as Pending;if(!x||x.version!==1||!['entry','start','result'].includes(x.kind)||!x.path.startsWith(route(x.tournamentId)+'/')||!x.operationId)throw Error('INVALID_RANKING_JOURNAL');
  return x;
 }
 current(){return this.online.ranking<{tournaments:Tournament[]}>('GET','/v1/rankings/current');}
 detail(id:string){return this.online.ranking<Tournament>('GET',route(id));}
 leaderboard(id:string,d:Course,cursor?:string){return this.online.ranking<Board>('GET',route(id)+'/leaderboard?difficulty='+d+(cursor?'&cursor='+encodeURIComponent(cursor):''));}
 history(type:'DAILY'|'RANKING',cursor?:string){return this.online.ranking<History>('GET','/v1/me/ranking-history?type='+type+(cursor?'&cursor='+encodeURIComponent(cursor):''));}
 private async send<T>(x:Pending):Promise<T>{
  await flushStorage();
  try{
   const response=await this.online.ranking<T>(x.method,x.path,{body:x.body,operationId:x.operationId});
   if(x.kind==='start'){
    const p=response as Started;
    const pack=p.puzzlePack;
    if(typeof pack?.inlineJson!=='string'){
     if(!pack||typeof pack.downloadUrl!=='string'||!/^([a-f0-9]{64})$/.test(pack.contentHash)||!/^([A-Za-z0-9_-]{1,100})$/.test(pack.version))throw Error('PACK_INVALID');
     const url=new URL(pack.downloadUrl);
     const prefix=x.tournamentId.startsWith('daily-')?'daily/':'monthly/';
     const date=x.tournamentId.substring(x.tournamentId.startsWith('daily-')?6:8);
     const expected='/ranking-puzzles/'+prefix+date+'/'+pack.version+'/';
     if(!url.pathname.startsWith(expected)||!['normal.json','hard.json','expert.json','master.json'].includes(url.pathname.slice(expected.length)))throw Error('PACK_INVALID');
     pack.inlineJson=await this.online.downloadRankingPack(pack.downloadUrl,pack.contentHash,url.pathname);
    }
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pack.inlineJson))),b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==pack.contentHash)throw Error('PACK_HASH_MISMATCH');
    delete pack.downloadUrl;delete pack.urlExpiresAt;
   }
   if(this.pending?.operationId!==x.operationId)throw Error('RANKING_JOURNAL_CHANGED');
   storage.removeItem(KEY);await flushStorage();return response;
  }catch(e){
   // Only definite business rejections end this operation. Ambiguous network,
   // throttling and server errors keep the exact immutable body for retry.
   if(e instanceof OnlineError&&['TOURNAMENT_CLOSED','ENTRY_CONFLICT','PLAY_INVALIDATED','PLAY_NOT_FOUND','INVALID_RESULT','INVALID_PROOF','INVALID_TIME'].includes(e.code)){
    if(this.pending?.operationId===x.operationId){storage.removeItem(KEY);await flushStorage();}
   }
   throw e;
  }
 }
 private write<T>(kind:Pending['kind'],id:string,method:Pending['method'],path:string,body:unknown){
  if(this.pending)throw new OnlineError('RANKING_PENDING');
  const x:Pending={version:1,kind,tournamentId:id,method,path,body,operationId:newId()};
  const raw=JSON.stringify(x);
  if(new TextEncoder().encode(JSON.stringify(body)).byteLength>512*1024)throw new OnlineError('RANKING_PROOF_LIMIT');
  atomic(()=>storage.setItem(KEY,raw));return this.send<T>(x);
 }
 enter(t:Tournament,d:Course){return this.write<Entry>('entry',t.tournamentId,'PUT',route(t.tournamentId)+'/entry',{difficulty:d,expectedEntryGeneration:t.entry?.entryGeneration??null});}
 start(t:Tournament){if(!t.entry)throw Error('ENTRY_REQUIRED');return this.write<Started>('start',t.tournamentId,'POST',route(t.tournamentId)+'/plays',{entryGeneration:t.entry.entryGeneration,cachedPuzzleVersion:null});}
 submit(t:Tournament,p:Started,body:Outcome){if(!/^[A-Za-z0-9_-]{1,100}$/.test(p.playId))throw Error('INVALID_PLAY');return this.write<Result>('result',t.tournamentId,'PUT',route(t.tournamentId)+'/plays/'+p.playId+'/result',body);}
 async resume():Promise<{pending:Pending;response:unknown}>{const p=this.pending;if(!p)throw Error('NO_PENDING');return {pending:p,response:await this.send(p)};}
}
export async function verifyPack(t:Tournament,p:Started):Promise<Puzzle[]>{
 if(p.entryGeneration!==t.entry?.entryGeneration||p.stageCount!==t.stageCount||p.scoringVersion!=='score-v1'||p.endsAt!==t.endsAt||typeof p.puzzlePack?.inlineJson!=='string')throw Error('INVALID_PLAY');
 const bytes=new TextEncoder().encode(p.puzzlePack.inlineJson);
 if(bytes.length>192*1024)throw Error('PACK_INVALID');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(digest!==p.puzzlePack.contentHash)throw Error('PACK_HASH_MISMATCH');
 const pack=JSON.parse(p.puzzlePack.inlineJson);
 if(pack.schemaVersion!==1||pack.tournamentId!==t.tournamentId||pack.difficulty!==t.entry?.difficulty||pack.version!==p.puzzlePack.version||!Array.isArray(pack.puzzles)||pack.puzzles.length!==p.stageCount)throw Error('PACK_INVALID');
 for(const s of pack.puzzles){if(s.mode!=='RANKING'||s.difficulty!==pack.difficulty||!Array.isArray(s.nodes)||!Array.isArray(s.edges)||!s.nodes.length||!s.edges.length||s.nodes.some((n:unknown)=>!n||typeof n!=='object'||Object.keys(n).some(k=>!['id','x','y'].includes(k)))||s.edges.some((e:unknown)=>!e||typeof e!=='object'||Object.keys(e).some(k=>!['from','to'].includes(k))))throw Error('PACK_INVALID');}
 return pack.puzzles;
}
