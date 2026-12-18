import { message as tr } from '../../features/i18n/message';
import { entry, eventInfo } from '../../features/ranking/ranking';
import { mountHeader, mountFooter, type MenuNavigation } from '../shared/Navigation';

import type { HomeProgress } from "./homeProgress";

type HomeScreenOptions = {
  navigate: MenuNavigation;
  onClassic: () => void;
  onChallenge: () => void;
  onRanking: () => void;
  classic: HomeProgress;
  challenge: HomeProgress;
  season: number;
};

const shapes = [

  { path: 'M45 9 80 45 45 81 10 45Z M45 9 45 81 M10 45 80 45', nodes: [[45,9],[80,45],[45,81],[10,45],[45,45]] },
  { path: 'M45 7 78 26 78 64 45 83 12 64 12 26Z M45 7 12 64 78 64Z M12 26 78 26 45 83Z', nodes: [[45,7],[78,26],[78,64],[45,83],[12,64],[12,26]] },
  { path: 'M8 22 28 42 45 8 62 42 82 22 72 72 18 72Z M18 72 45 42 72 72 M28 42H62', nodes:[[8,22],[28,42],[45,8],[62,42],[82,22],[72,72],[18,72],[45,42]] },
  { path: 'M8 22 28 42 45 8 62 42 82 22 72 68 18 68Z M18 68 45 42 72 68 M28 42H62 M18 68 45 84 72 68 M45 8V42', nodes:[[8,22],[28,42],[45,8],[62,42],[82,22],[72,68],[18,68],[45,42],[45,84]] },
];
const percent = (n:number,d:number) => d > 0 ? Math.max(0,Math.min(100,n/d*100)) : 0;
function modeArt(i:number):string {
  const shape=shapes[i]!;
  return `<svg class="dash-art" viewBox="0 0 90 90" aria-hidden="true"><path d="${shape.path}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>${shape.nodes.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.6" fill="#fff0ff"/>`).join('')}</svg>`;
}
export function createHomeScreen(container: HTMLElement, options: HomeScreenOptions): void {
  const root = document.createElement('main');
  root.className = 'dashboard-screen main-home';
  const progress = (p: HomeProgress) => `<div class="mode-stats">${[[tr("クリア数","STAGES"),p.cleared,p.total],[tr("★ 獲得スター","★ STARS"),p.stars,p.total*3]].map(([label,n,d],i)=>`<div class="mode-stat ${i?'star-stat':''}"><small>${label}</small><div class="mode-number"><b>${n}</b><span> / ${d}</span></div><div class="dash-meter" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${d}" aria-valuenow="${n}"><i style="width:${percent(Number(n),Number(d))}%"></i></div></div>`).join('')}</div>`;
  root.innerHTML = `
    <section class="dash-modes" aria-label="${tr("ゲームモード","Game modes")}">
      ${['CLASSIC','CHALLENGE'].map((name,i)=>`<button type="button" class="dash-mode mode-${i}" id="dash-${name.toLowerCase()}"><div class="mode-top"><div class="dash-mode-copy"><strong>${name}</strong><span>${i===0?tr("すべての線を一筆でつなごう。","Trace every line in one stroke."):tr("特殊なルールのパズルを攻略しよう。","Master puzzles with unique rules.")}</span></div>${modeArt(i)}<span class="mode-arrow" aria-hidden="true">›</span></div>${progress(i===0?options.classic:options.challenge)}</button>`).join('')}
      <button type="button" class="dash-mode mode-3" id="dash-ranking"><div class="mode-top"><div class="dash-mode-copy"><strong>RANKING</strong><span>${tr('世界のプレイヤーと頂点を競おう。','Compete for the world title.')}</span></div>${modeArt(3)}<span class="mode-arrow">›</span></div><div class="mode-stats">${(['MONTHLY','DAILY'] as const).map(k=>{const r=entry(eventInfo(k).id);return `<div class="mode-stat"><small>${k==='MONTHLY'?'RANKING':'DAILY'}</small><span class="ranking-home-status">${r?r.course:tr('未エントリー','NOT ENTERED')}</span></div>`}).join('')}</div></button>
    </section>`;
  container.replaceChildren(root);
  mountHeader(root,()=>options.navigate('home'),()=>options.navigate('shop'),true);
  mountFooter(root,'home',options.navigate);
  root.querySelector('#dash-classic')!.addEventListener('click', options.onClassic);
  root.querySelector('#dash-challenge')!.addEventListener('click', options.onChallenge);
  root.querySelector('#dash-ranking')!.addEventListener('click',options.onRanking);
  window.scrollTo(0,0);
}
