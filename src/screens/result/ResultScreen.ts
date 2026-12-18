import { message } from "../../features/i18n/message";
import type { playerManager } from '../../features/player/playerManager';
import type { PlayResult, StarCriteria } from "../../features/puzzle/puzzleTypes";
import type { StageEntry } from "../../features/puzzle/puzzleCatalog";
import { describeStarConditions } from "../../features/puzzle/starEvaluator";
type Options = { stage: StageEntry; result: PlayResult; criteria?: StarCriteria; stars: number; personalBest: boolean; bestTimeMs?: number; saved: boolean; growth?: ReturnType<typeof playerManager.recordClassicClear>; onNext?: () => void; onRetry: () => void; onStages: () => void };
function formatTime(ms: number): string {
  const cs = Math.floor(ms / 10);
  return [Math.floor(cs / 6000), Math.floor(cs / 100) % 60].map(v => String(v).padStart(2,"0")).join(":") + "." + String(cs % 100).padStart(2,"0");
}
export function createResultScreen(container: HTMLElement, options: Options, scrollToTop = true): void {
  const { stage, result, criteria, stars } = options;
  const root = document.createElement("main");
  root.className = "result-screen";
  root.innerHTML = `<div class="result-sky" aria-hidden="true"></div><header class="result-hero"><p class="result-stage">STAGE ${String(stage.stage).padStart(3,"0")}</p><h1>CLEARED</h1><div class="result-stars" aria-label="${criteria ? `${stars} / 3` : "評価基準未設定"}"></div><p class="result-label">CLEAR TIME</p><p class="result-time">${formatTime(result.clearTimeMs)}</p><p class="result-best"></p></header><section class="result-conditions"><h2>STAR CONDITIONS</h2><div class="result-rows"></div></section><footer class="result-actions"><button class="result-next" type="button"><span>NEXT STAGE</span><svg class="result-next-chevron" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></button><p class="result-note"></p><div class="result-links"><button type="button" class="result-retry"><span aria-hidden="true">↻</span> ${message("もう一度挑戦","RETRY")}</button><button type="button" class="result-stages"><span aria-hidden="true">▦</span> ${message("ステージ一覧","STAGES")}</button></div></footer>`;
  const q = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  for(let i=0;i<3;i++) {
    const star=document.createElement("span"); star.textContent=i<stars?"★":"☆"; star.className=i<stars?"earned":""; star.style.animationDelay=`${250+i*180}ms`; star.setAttribute("aria-hidden","true"); q(".result-stars").append(star);
  }
  q(".result-best").classList.toggle("is-personal-best",options.personalBest);
  q(".result-best").textContent=options.personalBest?"✧ PERSONAL BEST":options.bestTimeMs!==undefined?`BEST  ${formatTime(options.bestTimeMs)}`:"";
  for(const condition of describeStarConditions(result,criteria)) {
    const row=document.createElement("div"); row.className="result-condition";
    row.innerHTML='<span class="result-condition-star"></span><div><p class="result-condition-label"></p><p class="result-condition-detail"></p></div><span class="result-status"></span>';
    row.classList.toggle("achieved",condition.ok);
    row.querySelector(".result-condition-star")!.textContent=condition.ok?"★":"☆";
    row.querySelector(".result-condition-label")!.textContent=condition.label;
    row.querySelector(".result-condition-detail")!.textContent=condition.detail;
    row.querySelector(".result-status")!.textContent=condition.ok?"✓":"○";
    row.querySelector(".result-status")!.setAttribute("aria-label",condition.ok?"達成":"未達成");
    q(".result-rows").append(row);
  }
  if(!criteria){ const note=document.createElement("p"); note.className="result-note"; note.textContent="星評価基準未設定"; q(".result-rows").append(note); }
  let rankDialog: HTMLDialogElement | undefined;
  if(options.growth){
    const g=options.growth;
    const section=document.createElement('section');section.className='result-growth';
    section.innerHTML=`<div class="result-growth-line"><span>PLAYER EXP</span><strong>+${g.exp} EXP</strong></div><div class="result-growth-line"><span>RANK ${g.after.rank}</span><span>${g.after.isMax?`MAX · ${g.after.stockExp} EXP`:`${g.after.currentExp} / ${g.after.nextExp} EXP`}</span></div><div class="result-growth-meter"><i></i></div>`;
    section.querySelector<HTMLElement>('i')!.style.width=`${g.after.isMax?100:100*g.after.currentExp/(g.after.nextExp??1)}%`;
    if(g.rewardedRanks.length){
      const dialog=document.createElement('dialog');
      rankDialog=dialog;
      dialog.className='result-rank-dialog';
      dialog.setAttribute('aria-label','Rank up');
      dialog.innerHTML=`<div class="rank-celebration"><p class="rank-kicker">RANK UP</p><div class="rank-orbit"><span>RANK</span><strong>${g.after.rank}</strong></div><p class="rank-transition">${g.before.rank} → ${g.after.rank}</p><p class="rank-kicker">REWARDS</p><div class="rank-rewards"><span>♥ +${g.rewards.stamina}</span>${g.rewards.hint?`<span>HINT +${g.rewards.hint}</span>`:''}${g.rewards.undo?`<span>UNDO +${g.rewards.undo}</span>`:''}</div><button type="button" class="rank-continue">CONTINUE</button></div>`;
      dialog.querySelector('button')!.addEventListener('click',()=>dialog.close());
      dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
      root.append(dialog);
    }
    q('.result-hero').after(section);
  }
  const next=q<HTMLButtonElement>(".result-next"); next.disabled=!options.onNext;
  if(options.onNext) next.addEventListener("click",options.onNext);
  q(".result-note").textContent=!options.saved?"記録を保存できませんでした":!options.onNext?"次の問題はありません。ステージ一覧へ戻れます。":"";
  q(".result-retry").addEventListener("click",options.onRetry); q(".result-stages").addEventListener("click",options.onStages);
  const sky=q(".result-sky");
  for(let i=0;i<28;i++){const dot=document.createElement("i");dot.className="result-dust";dot.style.left=`${(i*73+17)%100}%`;dot.style.top=`${(i*47+11)%100}%`;dot.style.animationDelay=`${i%7*.3}s`;sky.append(dot);}
  for(let i=0;i<5;i++){const trail=document.createElement("i");trail.className="result-meteor";trail.style.left=`${8+i*19}%`;trail.style.top=`${5+(i*23)%65}%`;trail.style.animationDelay=`${i*.32}s`;sky.append(trail);}
  container.replaceChildren(root); if (scrollToTop) window.scrollTo(0,0);
  // Wait until the incoming RESULT layer is interactive, then show the reward once.
  if(rankDialog){
    const dialog=rankDialog;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const reveal=()=>{
      if(!root.isConnected)return;
      if(container.inert){requestAnimationFrame(reveal);return;}
      window.setTimeout(()=>{if(root.isConnected && !container.inert && !dialog.open)dialog.showModal();},reduced?0:500);
    };
    requestAnimationFrame(reveal);
  }
}
