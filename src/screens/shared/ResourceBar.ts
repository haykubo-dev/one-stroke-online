import { playerManager } from '../../features/player/playerManager';
import { PLAYER_CONFIG } from '../../features/player/playerConfig';
import { icon } from './icons';

export function mountResourceBar(host: HTMLElement, onShop?: () => void): void {
  host.innerHTML = `<section class="dash-resources" aria-label="Resources">
    ${(['heart','hint','undo','lux'] as const).map((key,i)=>`<button type="button" ${onShop?'':'disabled'} class="dash-resource ${key}" aria-label="${['Stamina','Hints','Undo','LUX'][i]}${onShop?' — shop':''}">${icon(key)}<span class="resource-count">—</span>${i===0?'<span class="resource-clock" hidden></span>':''}<small>+</small></button>`).join('')}
    </section><div class="dash-caption" role="status" hidden></div>`;
  const values = host.querySelectorAll<HTMLElement>('.resource-count');
  const clock = host.querySelector<HTMLElement>('.resource-clock')!;
  const caption = host.querySelector<HTMLElement>('.dash-caption')!;
  let resources: ReturnType<typeof playerManager.get>['resources'] | null = null;
  function update(): void {
    const r = resources;
    clock.hidden = !r || r.stamina >= PLAYER_CONFIG.staminaCap;
    if (clock.hidden || !r) { clock.textContent = ''; return; }
    const seconds = Math.max(0, Math.ceil(((r.nextRecoveryAt ?? Date.now()) - Date.now()) / 1000));
    clock.textContent = `${String(Math.floor(seconds / 60)).padStart(2,'0')}:${String(seconds % 60).padStart(2,'0')}`;
  }
  function refresh(): void {
    if (!host.isConnected) return;
    try {
      resources = playerManager.get().resources;
      const r = resources;
      const counts = [`${r.stamina}/${PLAYER_CONFIG.staminaCap}`, String(playerManager.count("hint")), String(playerManager.count("undo")), String(r.luxCount)];
      values.forEach((el,i)=>el.textContent=counts[i]);
      caption.hidden = true; caption.textContent = '';
    } catch (error) {
      resources = null; values.forEach(el=>el.textContent='—');
      caption.hidden = false; caption.textContent='PLAYER DATA LOAD ERROR'; console.error(error);
    }
    update();
  }
  if (onShop) host.querySelectorAll('button').forEach(b=>b.addEventListener('click',onShop));
  refresh();
  const visible = () => { if (!document.hidden) refresh(); };
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('player-resources-changed',refresh);
  const timer = window.setInterval(()=>{
    if (!host.isConnected) {
      window.clearInterval(timer); document.removeEventListener('visibilitychange',visible);
      window.removeEventListener('player-resources-changed',refresh); return;
    }
    if (resources?.nextRecoveryAt != null && Date.now() >= resources.nextRecoveryAt) refresh(); else update();
  },250);
}
