import { message as tr } from '../../features/i18n/message';
import { courses,type Course } from '../../features/ranking/ranking';
import { sound } from '../../features/audio/sound';
import { createPlayScreen,type CompetitionAction } from '../play/PlayScreen';
import { mountHeader,mountFooter,type MenuNavigation } from '../shared/Navigation';
import { RankingClient,verifyPack,type Tournament,type Started,type Outcome,type StageResult,type Result } from '../../services/online/rankingClient';
import type { OnlineSession } from '../../services/online/session';
import '../../styles/ranking.css';

const fmt=(n:number|null)=>n===null?'—':n.toLocaleString();
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,value='',cls='')=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n;};
const action=(label:string,fn:()=>void,cls='ranking-start')=>{const b=el('button',label,cls);b.type='button';b.onclick=fn;return b;};
const errorText=(e:unknown)=>e instanceof Error?e.message:'UNKNOWN_ERROR';

// LOCAL QA only. Server-authoritative results; no preview records or asset rewards written here.
export function createOnlineRankingScreen(app:HTMLElement,online:OnlineSession,navigate:MenuNavigation,onHome:()=>void,setPlaying:(playing:boolean)=>void,historyOnly=false){
 const client=new RankingClient(online);
 let root:HTMLElement,body:HTMLElement,notice:HTMLElement;
 function page(title:string,back:()=>void=onHome,nav=true){
  setPlaying(false);sound.setTrack('lounge');root=el('main','','dashboard-screen ranking-screen online-ranking');
  body=el('section','','ranking-body online-ranking-body');notice=el('p','','online-ranking-notice');notice.setAttribute('role','status');
  body.append(el('h1',title),el('small',online.mode==='local'?tr('LOCAL DEV · 検証用大会','LOCAL DEV · TEST TOURNAMENT'):tr('AWS DEV · 検証用大会','AWS DEV · TEST TOURNAMENT'),'online-ranking-tag'),notice);root.append(body);app.replaceChildren(root);
  mountHeader(root,back);if(nav){body.prepend(action(tr('戻る','BACK'),back,'ranking-record-link'));mountFooter(root,null,navigate);}
  return body;
 }
 function task(panel:HTMLElement,fn:()=>Promise<void>){
  if(!panel.isConnected||panel.inert)return;panel.inert=true;notice.textContent=tr('通信中…','CONNECTING…');
  void fn().catch(e=>{if(panel.isConnected){notice.textContent=tr('処理できませんでした：','REQUEST FAILED: ')+errorText(e);if(client.pending)panel.append(action(tr('保留操作を再送','RETRY PENDING'),hub));}}).finally(()=>{if(panel.isConnected){panel.inert=false;if(notice.textContent===tr('通信中…','CONNECTING…'))notice.textContent='';}});
 }
 function hub(){
  const panel=page('RANKING');const refresh=action(tr('更新','REFRESH'),hub,'ranking-record-link');panel.append(refresh);
  if(client.pending){
   panel.append(el('p',tr('送信状態を確認するまで新しい競技は開始できません。','Resolve the pending operation before starting another attempt.')));
   panel.append(action(tr('同じ操作を再送','RETRY PENDING'),()=>task(panel,async()=>{
    const x=await client.resume();if(!panel.isConnected)return;
    if(x.pending.kind==='result'){showResult(x.pending.tournamentId,x.response as Result);return;}
    if(x.pending.kind==='start'){
     const t=await client.detail(x.pending.tournamentId);if(panel.isConnected)await play(t,x.response as Started,panel);return;
    }
    lobby(x.pending.tournamentId);
   })));return;
  }
  task(panel,async()=>{
   const {tournaments}=await client.current();if(!panel.isConnected)return;
   for(const t of [...tournaments].reverse()){
    const card=el('article','','hub-card online-ranking-card');card.style.setProperty('--hub-tone',t.type==='DAILY'?'#8dfff0':'#ffdb79');
    card.append(el('h2',t.type),el('p',t.tournamentId+' · '+t.status),el('p',tr('大会終了：','ENDS: ')+new Date(t.endsAt).toLocaleString()),el('p',t.entry?tr('コース / 順位 / 参加者：','COURSE / RANK / ENTRIES: ')+[t.entry.difficulty,fmt(t.entry.rank),fmt(t.entry.participantCount)].join(' / '):tr('未参加','NOT ENTERED')));
    const b=action(tr('大会を見る','TOURNAMENT'),()=>lobby(t.tournamentId),'hub-enter');card.append(b);panel.append(card);
   }
   panel.append(action(tr('過去の大会結果','PAST RESULTS'),()=>history('RANKING'),'ranking-record-link'));
  });
 }
 function lobby(id:string){
  const panel=page(id.startsWith('daily-')?'DAILY':'RANKING',hub);
  panel.append(action(tr('更新','REFRESH'),()=>lobby(id),'ranking-record-link'));
  task(panel,async()=>{
   const t=await client.detail(id);if(!panel.isConnected)return;
   panel.append(el('p',t.tournamentId+' · '+t.status),el('p',t.entry?tr('参加：','ENTRY: ')+t.entry.difficulty+' / '+tr('ベスト：','BEST: ')+fmt(t.entry.bestScore)+' PTS / '+tr('順位：','RANK: ')+fmt(t.entry.rank):tr('難易度を選んで参加','SELECT A COURSE')));
   const list=el('div','','ranking-courses online-ranking-courses');
   for(const d of courses){const c=t.courses.find(x=>x.difficulty===d)!;const box=el('article','','online-course');box.append(el('strong',d),el('small',tr('参加：','ENTRIES: ')+fmt(c.participantCount)+' / '+tr('有効：','RANKED: ')+fmt(c.rankedCount)),el('small','TOP 3: '+c.luxByRank.join(' / ')+' LUX'),el('small','EXP '+c.completionExp+(c.completionHints?' · HINT '+c.completionHints:'')));
    const b=action(t.entry?.difficulty===d?'PLAY':tr('エントリー','ENTER'),()=>{
     if(t.entry?.difficulty===d){task(panel,async()=>{const started=await client.start(t);if(panel.isConnected)await play(t,started,panel);});return;}
     if(t.entry&&!confirm(tr('変更すると旧コースの有効スコアと順位が失われ、復元できません。変更しますか？','Changing course permanently discards the old score and rank. Continue?')))return;
     task(panel,async()=>{await client.enter(t,d);if(panel.isConnected)lobby(id);});
    });b.disabled=!t.competitionEnabled;box.append(b,action(tr('順位表','LEADERBOARD'),()=>board(id,d),'ranking-record-link'));list.append(box);
   }
   panel.append(list);
  });
 }
 async function play(t:Tournament,p:Started,previous:HTMLElement){
  const puzzles=await verifyPack(t,p);if(!previous.isConnected)return;
  // Browser monotonic clock only. Native clock validation is a later release gate.
  const remaining=Date.parse(p.endsAt)-Date.parse(p.serverIssuedAt);if(remaining<=0)throw Error('TOURNAMENT_CLOSED');
  const deadline=performance.now()+remaining;
  const countRoot=page(t.type,()=>lobby(t.tournamentId),false);countRoot.append(el('h2','3','online-countdown'));
  setPlaying(true);sound.setTrack('ranking');
  const countdown=countRoot.querySelector('h2')!;
  for(const n of ['3','2','1']){if(!countRoot.isConnected)return;countdown.textContent=n;await new Promise(r=>setTimeout(r,1000));}
  if(!countRoot.isConnected)return;
  if(performance.now()>=deadline){setPlaying(false);lobby(t.tournamentId);return;}
  let nativeStart:number;try{nativeStart=await online.competitionClock();}catch(e){setPlaying(false);lobby(t.tournamentId);throw e;}
  if(!countRoot.isConnected){setPlaying(false);return;}
  const start=performance.now(),stages:StageResult[]=[];let stopped=false,proofOverflow=false,proofBytes=0;
  const stop=async(bodyValue:Outcome)=>{
   if(stopped)return;stopped=true;setPlaying(false);
   const panel=page(tr('結果送信','SUBMIT RESULT'),hub,false);
   panel.append(el('p',tr('結果をサーバーに送信します。','Submitting the result to the server.')));
   task(panel,async()=>{const result=await client.submit(t,p,bodyValue);if(panel.isConnected)showResult(t.tournamentId,result);});
  };
  const abandon=()=>{if(!stopped&&confirm(tr('今回の挑戦を終了しますか？ 過去のベストは維持します。','End this attempt? Your previous best is retained.')))void stop({outcome:'ABANDONED',entryGeneration:p.entryGeneration});};
  function next(){
   if(stopped)return;if(performance.now()>=deadline){stopped=true;setPlaying(false);lobby(t.tournamentId);return;}
   const index=stages.length,puzzle=puzzles[index]!,events:CompetitionAction[]=[];
   createPlayScreen(app,puzzle,undefined,index+1,{
    totalElapsed:()=>performance.now()-start,
    onAction:a=>{proofBytes+=JSON.stringify(a).length+1;if(events.length>=12000||proofBytes>480*1024)proofOverflow=true;else events.push(a);},
    onScore:points=>{const n=app.querySelector('.ranking-live');if(n)n.textContent=fmt(stages.reduce((sum,_,i)=>sum+puzzles[i]!.edges.length*137,0)+points)+' PTS';},
    onClear:(r,hints,retries)=>{
     if(stopped)return;
     if(proofOverflow){alert(tr('操作証跡が検証用の保存上限を超えました。この試行は無効です。','The test proof limit was exceeded. This attempt is invalid.'));void stop({outcome:'ABANDONED',entryGeneration:p.entryGeneration});return;}
     stages.push({puzzleId:puzzle.id,elapsedMs:Math.max(1,Math.floor(r.clearTimeMs)),retryCount:retries,hintCount:hints,undoCount:r.undoCount,actions:events});
     if(stages.length===puzzles.length){
      const completedAt=performance.now();
      void (async()=>{
       try{
        const nativeEnd=await online.competitionClock();
        if(stopped)return;
        if(nativeEnd<nativeStart)throw Error('INVALID_TIME');
        const sum=stages.reduce((n,s)=>n+s.elapsedMs,0),elapsedMs=Math.max(sum,Math.floor(completedAt-start),Math.floor(nativeEnd-nativeStart));
        sound.effect('rankingFinish');await stop({outcome:'COMPLETED',entryGeneration:p.entryGeneration,elapsedMs,transitionElapsedMs:elapsedMs-sum,stages});
       }catch{void stop({outcome:'ABANDONED',entryGeneration:p.entryGeneration});}
      })();return;
     }
     sound.effect('clear');const transition=el('main',tr('次の問題へ','NEXT STAGE'),'dashboard-screen online-transition');app.replaceChildren(transition);
     setTimeout(()=>{if(transition.isConnected)next();},350);
    }
   });
   const game=app.querySelector<HTMLElement>('.play-screen')!;mountHeader(game,abandon);
   const bar=el('div','','ranking-playbar');bar.append(el('span',t.type+' · '+(index+1)+'/'+p.stageCount),el('b','0 PTS','ranking-live'),action(tr('終了','END'),abandon,'ranking-end'));game.querySelector('.common-header')!.after(bar);
   const timer=setInterval(()=>{if(!game.isConnected){clearInterval(timer);return;}if(performance.now()>=deadline){clearInterval(timer);stopped=true;setPlaying(false);lobby(t.tournamentId);}},250);
  }
  next();
 }
 function showResult(id:string,r:Result){
  const panel=page(tr('競技結果','RESULT'),()=>lobby(id),false);
  panel.append(el('h2',r.score===null?tr('途中終了','ATTEMPT ENDED'):fmt(r.score)+' PTS'),el('p',tr('正式ベスト：','BEST: ')+fmt(r.bestScore)+' PTS'),el('p',r.isNewRecord?tr('自己ベスト更新','NEW PERSONAL BEST'):tr('受付済み','ACCEPTED')),el('p',tr('受理時の暫定順位：','PROVISIONAL RANK AT ACCEPTANCE: ')+fmt(r.rank)),el('p',tr('有効記録者：','RANKED PLAYERS: ')+r.rankedCount),action(tr('大会へ戻る','BACK TO TOURNAMENT'),()=>lobby(id)));
 }
 function board(id:string,d:Course,cursor?:string){
  const panel=page(d+' LEADERBOARD',()=>lobby(id));
  task(panel,async()=>{const b=await client.leaderboard(id,d,cursor);if(!panel.isConnected)return;
   panel.append(el('p',b.rankStatus+' · '+b.rankedCount+'/'+b.participantCount));
   if(b.myEntry)panel.append(el('p',tr('あなたの順位：','YOUR RANK: ')+fmt(b.myEntry.rank)));
   for(const r of b.leaderboard)panel.append(el('p',fmt(r.rank)+' · '+r.playerName+' · '+fmt(r.score)+' PTS','online-ranking-row'));
   if(!b.leaderboard.length)panel.append(el('p',tr('記録なし','NO RECORDS')));
   if(b.nextCursor)panel.append(action(tr('次のページ','NEXT PAGE'),()=>board(id,d,b.nextCursor!), 'ranking-record-link'));
  });
 }
 function history(type:'DAILY'|'RANKING',cursor?:string){
  const panel=page(tr('過去の大会結果','PAST RESULTS'),hub);
  panel.append(action(type==='DAILY'?'RANKING':'DAILY',()=>history(type==='DAILY'?'RANKING':'DAILY'),'ranking-record-link'));
  task(panel,async()=>{const h=await client.history(type,cursor);if(!panel.isConnected)return;
   for(const r of h.records)panel.append(el('p',r.tournamentId+' · '+r.difficulty+' · #'+r.rank+' · '+fmt(r.score)+' PTS · '+r.rewards.lux+' LUX','online-ranking-row'));
   if(!h.records.length)panel.append(el('p',tr('確定済み記録なし','NO FINAL RECORDS')));
   if(h.nextCursor)panel.append(action(tr('次のページ','NEXT PAGE'),()=>history(type,h.nextCursor!), 'ranking-record-link'));
  });
 }
 if(historyOnly)history('RANKING');else hub();
}
