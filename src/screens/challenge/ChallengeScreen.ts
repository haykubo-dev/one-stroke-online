import { message as tr } from '../../features/i18n/message';
import { loadProgress, nexusUnlockCount } from "../../features/puzzle/challengeProgress";
import { mountHeader, mountFooter, type MenuNavigation } from '../shared/Navigation';

export type ChallengeDomain = 'VECTOR' | 'SEQUENCE' | 'ACCESS' | 'PORTAL' | 'NEXUS';
type Options = { navigate: MenuNavigation; onBack: () => void; onRecords: () => void; onSelectDomain?: (domain: ChallengeDomain) => void };
const domains = [
  { id: 'VECTOR', color: '#ff80b6', description: '方向を攻略する', art: '<path d="M10 32h44M38 16l16 16-16 16"/>' },
  { id: 'SEQUENCE', color: '#ffd166', description: '順序を攻略する', art: '<path d="M12 48 32 16 52 48"/><circle cx="12" cy="48" r="7"/><circle cx="32" cy="16" r="7"/><circle cx="52" cy="48" r="7"/>' },
  { id: 'ACCESS', color: '#8de0c2', description: '解錠を攻略する', art: '<circle cx="22" cy="22" r="12"/><path d="m31 31 22 22m-8-8 7-7m-14 0 7-7"/>' },
  { id: 'PORTAL', color: '#63e6dc', description: '空間を攻略する', art: '<ellipse cx="16" cy="32" rx="10" ry="22"/><ellipse cx="48" cy="32" rx="10" ry="22"/><path d="M26 32h12" stroke-dasharray="3 4"/>' },
] as const;
export function createChallengeScreen(container: HTMLElement, options: Options): void {
  const records = new Map(loadProgress().map(r => [r.puzzleId,r]));
  const stats = (domain: string, count: number) => {
    const rows = Array.from({length:count}, (_,i) => records.get(`${domain.toLowerCase()}_${String(i+1).padStart(3,'0')}`)).filter(r => r !== undefined);
    return {clear:rows.length, stars:rows.reduce((sum,r)=>sum+(r?.bestStars ?? 0),0)};
  };
  const unlock = nexusUnlockCount();
  const opened = unlock === 12;
  const all = [...domains.map(d=>stats(d.id,15)),stats('NEXUS',50)];
  const total = all.reduce((a,b)=>({clear:a.clear+b.clear,stars:a.stars+b.stars}),{clear:0,stars:0});
  const meter = (n:number,max:number) => `background:linear-gradient(to right,#c4a1ff ${100*n/max}%,#392b50 ${100*n/max}%)`;
  const root = document.createElement('main');
  root.className = 'challenge-screen';
  root.innerHTML = `
    <section class="challenge-heading"><h1>CHALLENGE</h1><div class="challenge-summary"><span>${total.clear} / 110 CLEAR</span><span>★ ${total.stars} / 330</span></div><div class="challenge-meter" style="${meter(total.clear,110)}"></div></section>
    <h2>SELECT DOMAIN</h2>
    <section class="challenge-grid" aria-label="Domains">${domains.map(d => `<button type="button" class="challenge-domain" data-domain="${d.id}" style="--domain-color:${d.color}"><svg viewBox="0 0 64 64" aria-hidden="true">${d.art}</svg><strong>${d.id}</strong><span>${d.description}</span><div class="challenge-meter" style="${meter(stats(d.id,15).clear,15)}"></div><div class="challenge-count"><span>${stats(d.id,15).clear} / 15</span><span>★ ${stats(d.id,15).stars} / 45</span></div></button>`).join('')}
    <section class="challenge-nexus" aria-label="NEXUS ${opened ? 'unlocked' : 'locked'}"><div class="challenge-nexus-main"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 5 95 50 50 95 5 50Z M50 5V95 M5 50H95 M50 5 27 50 50 95 73 50Z M5 50 50 27 95 50 50 73Z"/>${[[50,5],[95,50],[50,95],[5,50],[27,50],[73,50],[50,27],[50,73],[50,50]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.5"/>`).join('')}</svg><div><strong>NEXUS</strong><p>すべての領域が交わる場所</p><span>50 STAGES · ${opened ? 'UNLOCKED' : 'LOCKED'}</span></div></div><div class="challenge-count"><span>BEGINNER CLEAR</span><span>${unlock} / 12</span></div><div class="challenge-meter" style="${meter(unlock,12)}"></div>${opened ? `<div class="challenge-count"><span>${stats('NEXUS',50).clear} / 50</span><span>★ ${stats('NEXUS',50).stars} / 150</span></div><button type="button" data-domain="NEXUS" class="classic-go">ENTER NEXUS →</button>` : `<p class="challenge-unlock">基本4ドメインのBEGINNERクリアで解放</p>`}</section>
    <button type="button" class="ranking-record-link">${tr('過去の結果','PAST RESULTS')} ›</button><p class="challenge-notice" role="status"></p>`;
  container.replaceChildren(root);
  mountHeader(root,options.onBack,()=>options.navigate('shop'));
  mountFooter(root,null,options.navigate);
  root.querySelectorAll<HTMLButtonElement>('[data-domain]').forEach(button => button.addEventListener('click', () => {
    const domain = button.dataset.domain as ChallengeDomain;
    if (options.onSelectDomain) options.onSelectDomain(domain);
    else root.querySelector('.challenge-notice')!.textContent = `${domain} · ステージ選択画面は準備中です`;
  }));
  root.querySelector<HTMLButtonElement>(".ranking-record-link")!.onclick=options.onRecords;
  window.scrollTo(0, 0);
}
