import { playerManager } from '../../features/player/playerManager';
import { avatarIds, avatarSvg } from '../shared/avatars';
import './register.css';
export function createRegisterScreen(root:HTMLElement,onDone:()=>void){
 const screen=document.createElement('main');screen.className='register-screen';screen.innerHTML=`<form class="register-form"><header><small class="register-tag">✦ FIND YOUR FLOW ✦</small><h1>WELCOME</h1><p>Your journey begins here.</p></header><button type="button" class="register-avatar" aria-haspopup="dialog"><span class="register-preview"></span><span class="register-edit" aria-hidden="true">✎</span><span class="register-change">Change icon</span></button><div class="register-name-wrap"><label for="register-name">Player name</label><input id="register-name" required autocomplete="nickname" placeholder="プレイヤー名" aria-describedby="register-guide"><small id="register-guide">1〜16文字で入力してください</small></div><p role="alert" class="register-error"></p><button class="register-submit" type="submit" disabled>Let's play <span aria-hidden="true">→</span></button><small class="register-note">Guest account</small></form><dialog class="register-dialog" aria-labelledby="register-dialog-title"><div class="register-sheet"><div class="register-sheet-head"><h2 id="register-dialog-title">Choose your avatar</h2><button type="button" class="register-close" aria-label="閉じる">×</button></div><div class="register-grid"></div><button type="button" class="register-confirm">Done</button></div></dialog>`;
 const form=screen.querySelector('form')!,input=screen.querySelector('input')!,submit=screen.querySelector<HTMLButtonElement>('.register-submit')!,error=screen.querySelector('.register-error')!;
 const ids=Array.from(avatarIds) as string[];let index=0,draft=0;
 const dialog=screen.querySelector('dialog')!,avatar=screen.querySelector<HTMLButtonElement>('.register-avatar')!,grid=screen.querySelector('.register-grid')!;
 function render(){screen.querySelector('.register-preview')!.innerHTML=avatarSvg(ids[index]);avatar.setAttribute('aria-label',`Change icon: ${ids[index]}`);}
 function select(i:number){draft=i;grid.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(j===draft)));}
 ids.forEach((id,i)=>{const b=document.createElement('button');b.type='button';b.setAttribute('aria-label',id);b.innerHTML=avatarSvg(id);b.onclick=()=>select(i);grid.append(b);});
 avatar.onclick=()=>{select(index);dialog.showModal();grid.querySelectorAll('button')[index]?.focus();};
 screen.querySelector<HTMLButtonElement>('.register-close')!.onclick=()=>dialog.close();
 screen.querySelector<HTMLButtonElement>('.register-confirm')!.onclick=()=>{index=draft;render();dialog.close();};
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});dialog.addEventListener('close',()=>avatar.focus());render();
 function validate(){const n=Array.from(input.value.trim()).length;submit.disabled=n<1||n>16;input.setAttribute('aria-invalid',String(n>16));return !submit.disabled;}
 input.oninput=()=>{validate();error.textContent='';};form.onsubmit=e=>{e.preventDefault();if(!validate())return;try{playerManager.register(input.value,ids[index]);}catch{error.textContent='登録できませんでした。名前と保存設定をご確認ください。';return;}onDone();};root.replaceChildren(screen);window.scrollTo(0,0);
}
