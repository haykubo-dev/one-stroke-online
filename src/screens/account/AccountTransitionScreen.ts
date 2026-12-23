import type { OnlineSession } from '../../services/online/session';
import type {AccountJournal} from '../../services/online/accountJournal';
import { avatarSvg,avatarIds } from '../shared/avatars';
import './account-transition.css';

export function createAccountTransitionScreen(root:HTMLElement,online:OnlineSession,initial:AccountJournal,stages:()=>Promise<{classic:ReadonlySet<string>;challenge:ReadonlySet<string>}>,onExit:()=>void){
 let journal=initial,busy=false,error='',processing=false;
 const ja=(navigator.language??'ja').toLowerCase().startsWith('ja'),tr=(j:string,e:string)=>ja?j:e;
 const screen=document.createElement('main');screen.className='account-transition-screen';
 const panel=document.createElement('section');panel.className='account-transition-panel';screen.append(panel);root.replaceChildren(screen);window.scrollTo(0,0);
 const errorText=(e:unknown)=>{
  const code=e instanceof Error?e.message:'ERROR';
  if(code==='APPLE_AUTH_CANCELLED')return tr('Apple認証をキャンセルしました。','Apple authorization was cancelled.');
  if(code==='ERASURE_INDEX_REVIEW_REQUIRED')return tr('このアカウントの削除準備が完了していません。データは削除されていません。運営へお問い合わせください。','This account needs deletion preparation. No deletion was accepted. Contact support.');
  if(code==='INVALID_TRANSFER_STATE'||code==='INVALID_PROOF')return tr('認証情報の確認が必要です。確定前ならキャンセルして再認証できます。確定後は操作を保持して再試行してください。','Authorization needs review. Cancel and reauthorize before confirmation; after submission keep the operation and retry.');
  return tr('処理を確認できません。通信環境を確認して再試行してください。','Unable to confirm the operation. Check your connection and try again.')+' ('+code+')';
 };
 function text(tag:'p'|'h1'|'h2'|'small',value:string,cls?:string){const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;panel.append(el);return el;}
 function button(label:string,action:()=>void,kind='primary'){const b=document.createElement('button');b.type='button';b.className='account-transition-'+kind;b.textContent=label;b.disabled=busy;b.onclick=action;panel.append(b);return b;}
 async function work(fn:()=>Promise<void>){
  if(busy)return;busy=true;error='';processing=false;render();
  try{await fn();}
  catch(e){error=errorText(e);}
  finally{
   try{const current=await online.readAccountJournal();if(current)journal=current;else{onExit();return;}}
   catch{error=tr('端末保存を確認できません。アプリを終了して再起動してください。','Unable to verify device storage. Restart the app.');}
   busy=false;if(screen.isConnected)render();
  }
 }
 async function resume(){
  await work(async()=>{
   const result=journal.kind==='transfer'?await online.completeTransfer(await stages()):await online.continueDeletion();
   if(result==='COMPLETED'){onExit();return;}
   processing=true;
  });
 }
 function render(){
  panel.replaceChildren();const transferring=journal.kind==='transfer';
  text('h1',transferring?tr('データ引継ぎ','Data transfer'):tr('アカウント削除','Delete account'));
  if(transferring&&journal.phase==='DRAFT'){
   text('p',tr('旧端末でApple連携済みのアカウントを復元します。旧端末で同期していない進捗は引き継げません。','Restore an account linked with Apple. Unsynced progress cannot be recovered.'));
   button(tr('Appleで本人確認','Verify with Apple'),()=>void work(async()=>{journal=await online.verifyTransfer();}));
  }else if(transferring&&journal.phase==='VERIFIED'){
   const v=journal.verified!;
   const preview=document.createElement('div');preview.className='account-transition-preview';
   if((avatarIds as readonly string[]).includes(v.iconId)){const avatar=document.createElement('span');avatar.innerHTML=avatarSvg(v.iconId);preview.append(avatar);}
   const identity=document.createElement('div'),name=document.createElement('strong');name.textContent=v.playerName;
   const synced=document.createElement('small');synced.textContent=tr('最終同期：','Last synced: ')+(v.lastSyncedAt?new Date(v.lastSyncedAt).toLocaleString():tr('未同期','Never'));
   identity.append(name,synced);preview.append(identity);panel.append(preview);
   text('p',tr('確定すると、このアカウントは旧端末で使用できなくなります。未同期の記録は復元されません。','Confirming disables this account on the old device. Unsynced records will not be restored.'));
   button(tr('このアカウントを引き継ぐ','Confirm transfer'),()=>void resume());
  }else if(!transferring&&journal.phase==='PREPARED'){
   text('p',tr('すべてのゲーム進捗・保有資産・アカウントが削除され、復元できなくなります。必要な購入取引記録は別途保持されます。','Your game progress, assets and account will be permanently deleted. Required purchase transaction records are retained separately.'));
   text('p',tr('削除を申請した後は通常のプレイに戻れません。','You cannot resume normal play after submitting deletion.'));
   button(tr('削除申請を送信する','Submit deletion request'),()=>void resume(),'danger');
  }else{
   text('p',journal.phase==='COMPLETED'?tr('サーバー処理を確認しました。端末データの処理を完了します。','Server operation confirmed. Completing device storage.'):(transferring?tr('引継ぎを確認中です。同じ処理を再開します。','Transfer is being confirmed. Resume the same operation.'):tr('削除完了を確認中です。サーバーの完了確認が取れるまで端末データを保持します。','Checking deletion. Device data remains until the server confirms completion.')));
   button(tr('処理状況を確認・再開','Check and resume'),()=>void resume());
  }
  if(['DRAFT','VERIFIED','PREPARED'].includes(journal.phase))button(tr('キャンセル','Cancel'),()=>void work(()=>online.cancelAccount()),'secondary');
  if(busy){const status=text('p',tr('処理中…','Working…'),'account-transition-status');status.setAttribute('role','status');}
  else if(processing){const status=text('p',tr('サーバーで処理中です。時間をおいて再確認してください。','The server is still processing. Check again shortly.'),'account-transition-status');status.setAttribute('role','status');}
  if(error){const message=text('p',error,'account-transition-error');message.setAttribute('role','alert');}
 }
 render();
 // An already-submitted operation resumes on launch. Never submit a fresh destructive request automatically.
 if(['SUBMITTED','COMPLETED'].includes(initial.phase))void resume();
}
