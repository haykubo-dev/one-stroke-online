import { message } from '../../features/i18n/message';
export function createBackButton(onBack:()=>void): HTMLButtonElement {
 const button=document.createElement('button');button.type='button';button.className='neon-back-button';button.setAttribute('aria-label',message('戻る','Back'));button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';button.onclick=onBack;return button;
}
