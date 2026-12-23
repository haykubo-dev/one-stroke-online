import type { PurchaseClient } from '../../services/online/purchaseClient';
import type { AdClient } from '../../services/online/adClient';
import type {AccountJournal} from '../../services/online/accountJournal';
import type { OnlineSession } from '../../services/online/session';
import { flushStorage } from '../../features/storage/repository';
import { sound } from "../../features/audio/sound";
import { playerManager } from '../../features/player/playerManager';
import type { PlayerSettings } from '../../features/player/playerTypes';
import './settings.css';
export function createSettingsScreen(root:HTMLElement,online?:OnlineSession,store?:PurchaseClient,ads?:AdClient,onAccountTransition?:(journal:AccountJournal)=>void):void {
 const panel=document.createElement('section');panel.className='settings-panel';root.append(panel);
 function render(){
 const s=playerManager.get().settings,ja=s.language==='ja';const tr=(j:string,e:string)=>ja?j:e;
 panel.innerHTML='<h1>SETTINGS</h1>';const status=document.createElement('p');status.className='settings-status';status.setAttribute('role','status');
 function save(patch:Partial<PlayerSettings>){try{playerManager.updateSettings(patch);void flushStorage().catch(()=>{status.textContent=tr('保存に失敗しました。','Save failed.');});sound.sync();status.textContent='';return true;}catch{status.textContent=tr('保存に失敗しました。','Save failed.');return false;}}
 function section(name:string){const el=document.createElement('section');el.className='settings-section';const h=document.createElement('h2');h.textContent=name;el.append(h);panel.append(el);return el;}
 function row(parent:HTMLElement,title:string,sub='',icon=''){const el=document.createElement('div');el.className='settings-row';const label=document.createElement('div');label.className='settings-label';const name=document.createElement('span');name.textContent=title;label.append(name);if(sub){const small=document.createElement('small');small.textContent=sub;label.append(small);}if(icon)el.append(settingsIcon(icon));el.append(label);parent.append(el);return el;}
 function toggle(parent:HTMLElement,key:'bgmEnabled'|'seEnabled'|'vibrationEnabled'|'reducedEffects',title:string,sub:string,changed?:(on:boolean)=>void){const el=row(parent,title,sub,({bgmEnabled:'music',seEnabled:'sound',vibrationEnabled:'vibrate',reducedEffects:'sparkles'})[key]);const b=document.createElement('button');b.type='button';b.className='settings-switch';b.setAttribute('role','switch');b.setAttribute('aria-label',title);b.setAttribute('aria-checked',String(s[key]));b.onclick=()=>{const on=b.getAttribute('aria-checked')!=='true';if(save({[key]:on})){b.setAttribute('aria-checked',String(on));changed?.(on);}};el.append(b);}
 const general=section('GENERAL');const language=row(general,tr('言語','Language'),'','globe');const choices=document.createElement('div');choices.className='settings-language';for(const [v,t] of [['ja','日本語'],['en','ENGLISH']] as const){const b=document.createElement('button');b.type='button';b.textContent=t;b.setAttribute('aria-pressed',String(s.language===v));b.onclick=()=>{if(save({language:v}))render();};choices.append(b);}language.append(choices);
 toggle(general,'reducedEffects',tr('演出軽減','Reduced effects'),tr('演出連携は準備中','Effects integration pending'));
 const audio=section('SOUND & HAPTICS');
 for(const [enabled,volume,title,sub] of [['bgmEnabled','bgmVolume','BGM',tr('背景音楽','Background music')],['seEnabled','seVolume','SE',tr('効果音','Sound effects')]] as const){const group=document.createElement('div');group.className='settings-audio';audio.append(group);const input=document.createElement('input');input.type='range';input.min='0';input.max='100';input.step='1';input.value=String(Math.round(s[volume]*100));input.disabled=!s[enabled];input.setAttribute('aria-label',title+' '+tr('音量','volume'));toggle(group,enabled,title,sub,on=>{input.disabled=!on;});const line=document.createElement('div');line.className='settings-volume';const output=document.createElement('output');function sync(){output.textContent=input.value+'%';input.style.setProperty('--level',input.value+'%');}input.oninput=sync;input.onchange=()=>{if(!save({[volume]:Number(input.value)/100})){input.value=String(Math.round(playerManager.get().settings[volume]*100));sync();}};sync();line.append(settingsIcon('volume'),input,output);group.append(line);}
 toggle(audio,'vibrationEnabled',tr('振動','Haptics'),tr('操作時の振動','Touch feedback'));
 function pending(parent:HTMLElement,title:string,sub='',icon=''){const el=row(parent,title,sub,icon);const tag=document.createElement('span');tag.className='settings-pending';tag.textContent=tr('準備中','COMING SOON');el.append(tag);}
 const account=section('ACCOUNT');if(online?.accountEnabled){
 const line=row(account,tr('Appleアカウント連携','Apple Account Link'),tr('連携状況を確認','Check link status'),'user');
 const description=line.querySelector('small')!,action=document.createElement('button');action.type='button';action.className='settings-account-button';line.append(action);
 let state:'LINKED'|'UNLINKED'|'UNLINKING'|null=null;
 function update(){description.textContent=state==='LINKED'?tr('連携済み','Linked'):state==='UNLINKED'?tr('未連携','Not linked'):state==='UNLINKING'?tr('解除処理中','Unlinking'):tr('連携状況不明','Status unknown');action.textContent=state==='LINKED'?tr('解除','Unlink'):state==='UNLINKED'?tr('連携','Link'):tr('確認','Check');}
 update();
 async function perform(work:()=>Promise<'LINKED'|'UNLINKED'|'UNLINKING'>){action.disabled=true;try{state=await work();status.textContent='';}catch(e){state=null;status.textContent=e instanceof Error&&e.message==='APPLE_AUTH_CANCELLED'?tr('認証をキャンセルしました。','Authorization cancelled.'):tr('連携状況を確認できませんでした。再度確認してください。','Link status could not be confirmed. Please check again.');}finally{update();action.disabled=false;}}
 action.onclick=()=>{
  if(state==='LINKED'){
   const dialog=document.createElement('dialog');dialog.className='settings-account-dialog';
   const message=document.createElement('p');message.textContent=tr('連携を解除すると、このAppleアカウントでのデータ引継ぎができなくなります。解除しますか？','Unlinking disables data transfer using this Apple account. Continue?');
   const cancel=document.createElement('button');cancel.textContent=tr('キャンセル','Cancel');cancel.onclick=()=>dialog.close();
   const confirm=document.createElement('button');confirm.textContent=tr('解除する','Unlink');confirm.onclick=()=>{dialog.close();void perform(()=>online.unlinkApple());};
   dialog.append(message,cancel,confirm);dialog.addEventListener('close',()=>dialog.remove(),{once:true});panel.append(dialog);dialog.showModal();
  }else if(state==='UNLINKED')void perform(()=>online.linkApple());
  else void perform(()=>online.readAppleLink());
 };
 }else pending(account,tr('アカウント連携','Account Link'),s.language==='ja'?'ゲスト':'GUEST','user');
 if(store){const b=document.createElement('button');b.className='settings-pending';b.textContent=tr('購入の復元','Restore Purchases');b.onclick=async()=>{b.disabled=true;try{const n=await store.restore();status.textContent=n?tr('購入復元済み','Purchases restored'):tr('復元対象なし','No restorable purchases');}catch{status.textContent=tr('復元を確認できませんでした。','Restore not confirmed.');}finally{b.disabled=false;}};account.append(b);}else pending(account,tr('購入の復元','Restore Purchases'),'','restore');
 if(online?.accountEnabled&&onAccountTransition){
  const deletion=row(account,tr('アカウント削除','Delete account'),tr('ゲームデータの削除・復元不可','Permanently delete game data'),'shield');
  const button=document.createElement('button');button.type='button';button.className='settings-account-button settings-account-danger';button.textContent=tr('削除','Delete');deletion.append(button);
  button.onclick=()=>{
   const dialog=document.createElement('dialog');dialog.className='settings-account-dialog';
   const message=document.createElement('p');message.textContent=tr('アカウント削除を開始します。削除申請後はゲームデータ・保有資産を復元できません。続行しますか？','Start account deletion? Once submitted, game data and assets cannot be restored.');
   const cancel=document.createElement('button');cancel.type='button';cancel.textContent=tr('キャンセル','Cancel');cancel.onclick=()=>dialog.close();
   const confirm=document.createElement('button');confirm.type='button';confirm.textContent=tr('削除へ進む','Continue');confirm.onclick=async()=>{confirm.disabled=true;cancel.disabled=true;try{const j=await online.beginDeletion();dialog.close();onAccountTransition(j);}catch(e){const pending=await online.readAccountJournal().catch(()=>null);dialog.close();if(pending)onAccountTransition(pending);else status.textContent=tr('削除処理を開始できませんでした。','Unable to start deletion.')+' ('+(e instanceof Error?e.message:'ERROR')+')';}};
   dialog.append(message,cancel,confirm);dialog.addEventListener('close',()=>dialog.remove(),{once:true});panel.append(dialog);dialog.showModal();
  };
 }
 if(ads){const b=document.createElement('button');b.className='settings-pending';b.textContent=tr('広告プライバシー設定','Ad privacy options');b.onclick=async()=>{b.disabled=true;try{await ads.privacy();status.textContent=tr('広告設定を更新しました。','Ad preferences updated.');}catch{status.textContent=tr('広告設定を確認できませんでした。','Ad preferences unavailable.');}finally{b.disabled=false;}};account.append(b);}
 if(online){
 const sync=section(online.mode==='native'?'AWS DEV / SYNC':'LOCAL DEV / SYNC');const line=document.createElement('p');line.setAttribute('role','status');line.className='settings-status';
 const note=document.createElement('p');note.className='settings-status';
 const syncButton=document.createElement('button');syncButton.type='button';syncButton.textContent=tr('今すぐ同期','Sync now');
 const backupButton=document.createElement('button');backupButton.type='button';backupButton.textContent=tr('クラウド保存内容を確認','Check server backup');
 for(const b of [syncButton,backupButton]){b.className='settings-pending';b.style.cursor='pointer';b.style.padding='10px';}
 let result='';
 function refreshOnline(){
  if(!line.isConnected)return;
  try{const x=online!.status();line.textContent=(x.blocked?'ACCOUNT BLOCKED':x.conflict?'SYNC CONFLICT':x.busy?'SYNC IN PROGRESS':x.dirty?'UNSYNCED':'UP TO DATE')+' · v'+x.version+' · '+(x.lastSyncedAt?new Date(x.lastSyncedAt).toLocaleString():'—')+(x.message?' · '+x.message:'');syncButton.disabled=x.busy||x.blocked||x.conflict;backupButton.disabled=x.busy||x.blocked;note.textContent=result+(x.pendingRewards?' / REWARD ACK: '+x.pendingRewards:'')+(x.paidPending?' / PURCHASED ITEMS SYNC PENDING':'');}catch{line.textContent='LOCAL SYNC STATE ERROR';syncButton.disabled=true;backupButton.disabled=true;}
 }
 sync.append(line,syncButton,backupButton,note);
 syncButton.onclick=async()=>{result='';try{await online.sync(true);}catch(e){result=e instanceof Error?e.message:'SYNC FAILED';}refreshOnline();};
 backupButton.onclick=async()=>{try{const x=await online.checkBackup();result='SERVER BACKUP · v'+x.version+' · CLASSIC '+x.classic+' / CHALLENGE '+x.challenge;}catch(e){result=e instanceof Error?e.message:'CHECK FAILED';}refreshOnline();};
 const listener=()=>{if(!line.isConnected){window.removeEventListener('oso-online-status',listener);return;}refreshOnline();};
 window.addEventListener('oso-online-status',listener);queueMicrotask(refreshOnline);
 }
 const support=section('SUPPORT & INFO');for(const [j,e,i] of [['遊び方','How to Play','book'],['お問い合わせ','Contact Support','message'],['プライバシーポリシー','Privacy Policy','shield'],['利用規約','Terms of Service','file'],['ライセンス','Licenses','file']])pending(support,tr(j,e),'',i);
 const version=document.createElement('div');version.className='settings-version';version.textContent='ONE STROKE ONLINE';const small=document.createElement('small');small.textContent='Version '+__APP_VERSION__;version.append(small);panel.append(version,status);
 }render();
}
// Current package version; replace during release versioning.
const __APP_VERSION__='0.0.0';

function settingsIcon(name:string):SVGSVGElement {
 const paths:Record<string,string>={globe:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M2 12h20 M12 2c-6 6-6 14 0 20 M12 2c6 6 6 14 0 20',music:'M9 18V5l11-2v13 M9 18a3 2 0 1 1-6 0 3 2 0 0 1 6 0 M20 16a3 2 0 1 1-6 0 3 2 0 0 1 6 0',sound:'M3 10v4 M7 6v12 M12 3v18 M17 7v10 M21 10v4',vibrate:'M8 3h8v18H8z M4 7v10 M20 7v10 M1 10v4 M23 10v4',sparkles:'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',volume:'M3 9h4l5-4v14l-5-4H3z M16 9q4 3 0 6',user:'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-2a8 8 0 0 1 16 0v2',restore:'M20 8a9 9 0 1 0 1 8 M20 3v5h-5',book:'M3 4h5q4 0 4 3v14q0-3-4-3H3z M21 4h-5q-4 0-4 3v14q0-3 4-3h5z',message:'M3 4h18v13H9l-6 4z',shield:'M12 2l9 4v6q0 6-9 10-9-4-9-10V6z',file:'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h8'};
 const ns='http://www.w3.org/2000/svg';const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','settings-icon');svg.setAttribute('aria-hidden','true');const path=document.createElementNS(ns,'path');path.setAttribute('d',paths[name]||'');svg.append(path);return svg;
}
