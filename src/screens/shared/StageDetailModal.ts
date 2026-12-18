import type { StageEntry } from '../../features/puzzle/puzzleCatalog';
import { describeStarConditions } from '../../features/puzzle/starEvaluator';
import { loadPuzzle } from '../../services/puzzleLoader';

type RecordInfo = { bestStars: number; bestTimeMs: number };
type Detail = { stage: StageEntry; record?: RecordInfo; playable: boolean; domain?: string; help?: string; onPlay: () => void };
export function mountStageDetail(root: HTMLElement) {
  const dialog = document.createElement('dialog');
  dialog.className = 'stage-detail-modal';
  dialog.setAttribute('aria-labelledby', 'stage-detail-title');
  dialog.innerHTML = `<div class="stage-detail-head"><span class="stage-detail-difficulty"></span><button type="button" class="stage-detail-close" aria-label="閉じる">×</button></div><h2 id="stage-detail-title"></h2><div class="stage-detail-stars"></div><section class="stage-detail-requirements"><h3>STAR REQUIREMENTS</h3><div class="stage-detail-rules" aria-live="polite"></div></section><p class="stage-detail-help" hidden></p><div class="stage-detail-meta"><span>BEST TIME</span><strong class="stage-detail-time"></strong><span>STAMINA COST</span><strong class="stage-detail-cost"></strong></div><button type="button" class="stage-detail-play">PLAY</button>`;
  root.append(dialog);
  const el = (selector: string) => dialog.querySelector<HTMLElement>(selector)!;
  const play = dialog.querySelector<HTMLButtonElement>('.stage-detail-play')!;
  let version = 0;
  let action: (() => void) | undefined;
  const close = () => { version++; action = undefined; if (dialog.open) dialog.close(); };
  el('.stage-detail-close').addEventListener('click', close);
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  let backdropDown = false;
  dialog.addEventListener('pointerdown', e => { backdropDown = e.target === dialog; });
  dialog.addEventListener('click', e => { if (backdropDown && e.target === dialog) { const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } backdropDown = false; });
  play.addEventListener('click', () => { if (!play.disabled && action) { const start = action; close(); start(); } });
  return async (detail: Detail) => {
    const token = ++version;
    const {stage, record} = detail;
    action = detail.onPlay;
    el('.stage-detail-difficulty').textContent = stage.difficulty;
    el('#stage-detail-title').textContent = `STAGE ${String(stage.stage).padStart(3,'0')}`;
    const stars = el('.stage-detail-stars');
    stars.replaceChildren(...Array.from({length:3}, (_,i) => { const s = document.createElement('span'); s.className = i < (record?.bestStars ?? 0) ? 'earned' : ''; s.textContent = i < (record?.bestStars ?? 0) ? '★' : '☆'; return s; }));
    const cs = Math.floor((record?.bestTimeMs ?? 0)/10);
    const pad = (n:number) => String(n).padStart(2,'0');
    el('.stage-detail-time').textContent = record ? `${pad(Math.floor(cs/6000))}:${pad(Math.floor(cs/100)%60)}.${pad(cs%100)}` : '--:--.--';
    el('.stage-detail-cost').textContent = !stage.file ? '—' : record ? 'FREE' : '♡ 1';
    const help = el('.stage-detail-help'); help.hidden = !detail.help; help.textContent = detail.help ?? '';
    const rules = el('.stage-detail-rules');
    rules.textContent = stage.file ? '条件を読み込み中…' : '問題準備中 · SOON';
    play.disabled = true; play.textContent = stage.file ? 'PLAY' : 'SOON';
    if (!dialog.open) dialog.showModal();
    if (!stage.file) return;
    try {
      const puzzle = await loadPuzzle(stage, detail.domain);
      if (token !== version || !dialog.open || !dialog.isConnected) return;
      const rows = describeStarConditions({puzzleId:stage.id,clearTimeMs:0,undoCount:0,hintUsed:false}, puzzle.rules?.starCriteria);
      rules.replaceChildren(...rows.map(row => { const line = document.createElement('div'); line.className = 'stage-detail-rule'; const star = document.createElement('b'); star.textContent = '★'.repeat(row.level); const label = document.createElement('span'); label.textContent = row.label; line.append(star,label); return line; }));
      play.disabled = !detail.playable;
    } catch { if (token === version && dialog.open) { rules.textContent = '条件を読み込めませんでした。閉じて再度お試しください。'; } }
  };
}
