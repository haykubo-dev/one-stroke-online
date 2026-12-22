import type { AdClient } from '../../services/online/adClient';
import type { PurchaseClient } from '../../services/online/purchaseClient';
import type { OnlineSession } from '../../services/online/session';
import { playerManager } from '../../features/player/playerManager';
import { itemOffers,luxOffers,adOffers,type ItemType } from '../../features/shop/shopCatalog';
import { icon } from '../shared/icons';
import '../../styles/shop.css';
const itemIcon=(t:ItemType)=>icon(t==='stamina'?'heart':t);
const fmt=(n:number)=>n.toLocaleString();
const lux=(n:number)=>`<span class="shop-lux-price">${icon('lux')} ${fmt(n)}</span>`;
function luxPieces(count:number):string {
 return `<svg viewBox="0 0 140 80" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4">${Array.from({length:count},(_,i)=>`<g transform="translate(${70+(i-(count-1)/2)*15} ${i%2?44:36}) rotate(${(i-(count-1)/2)*12}) scale(${count===1?1.35:.9})"><path d="M-23 -8 -13 -22H13L23 -8 0 25Z" fill="#285267"/><path d="M-23 -8H23 M-13 -22 -8 -8 0 25 8 -8 13 -22 M-13 -22 0 -8 13 -22"/></g>`).join('')}</svg>`;
}
export function createShopScreen(root:HTMLElement,online:OnlineSession|null=null,store?:PurchaseClient,ads?:AdClient):void {
 const ja=playerManager.get().settings.language==='ja';
 const tr=(j:string,e:string)=>ja?j:e;
 const panel=document.createElement('section');panel.className='shop-screen';
 const best=luxOffers.reduce((a,b)=>(b.base+b.bonus)/b.previewYen>(a.base+a.bonus)/a.previewYen?b:a);
 panel.innerHTML=`<h1>SHOP</h1><div class="shop-wallet"><span>YOUR LUX BALANCE</span><div class="shop-wallet-art">${luxPieces(1)}</div><strong class="shop-balance">0</strong><small>LUX</small></div>
 <section class="shop-section"><h2>ITEM EXCHANGE</h2><div class="shop-items">${itemOffers.map(o=>{const t=Object.keys(o.items)[0] as ItemType;return `<article class="shop-card shop-item ${t}"><div class="shop-item-art">${itemIcon(t)}</div><h3>${t.toUpperCase()}</h3><strong>× ${o.items[t]}</strong><button data-offer="${o.id}" disabled>${lux(o.cost)}</button></article>`;}).join('')}</div>
 <button class="shop-restore rewarded-stamina" ${ads?'':'hidden'} disabled>${tr('広告を見てスタミナ +1','WATCH AD · +1 STAMINA')}</button><p class="shop-note rewarded-status" role="status"></p><p class="shop-note exchange-status" role="status"></p><button class="shop-restore exchange-refresh">${tr('残高と報酬を更新','Refresh balance and rewards')}</button><button class="shop-restore exchange-retry" hidden>${tr('未確定の交換を再確認','Retry pending exchange')}</button></section>
 <section class="shop-section"><h2>LUX STORE</h2><p class="shop-note">${store?tr('Sandboxテスト購入のみ','Sandbox purchases only'):tr('仮価格・購入準備中','Preview prices · purchases coming soon')}</p><div class="shop-lux-grid">${luxOffers.map((o,i)=>`<article class="shop-card shop-lux-card ${o.id===best.id?'shop-best':''}"><div class="shop-bonus">${o.id===best.id?'BEST VALUE':o.bonus?`+${Math.round(o.bonus/o.base*100)}% BONUS`:'STANDARD'}</div><div class="shop-lux-art">${luxPieces(i+1)}</div><strong>${fmt(o.base+o.bonus)}</strong><small>LUX</small><div class="shop-breakdown">${o.bonus?`${fmt(o.base)} + ${fmt(o.bonus)} BONUS`:'NO BONUS'}</div><button data-product="${o.id}" disabled>${store?'—':'¥'+fmt(o.previewYen)}</button></article>`).join('')}</div></section>
 <section class="shop-section"><h2>AD FREE</h2><div class="shop-ad-intro"><strong>JUST PLAY.</strong><small>No interruptions. Pure puzzles.</small></div><p class="shop-note">${store?tr('Sandboxテスト購入のみ。任意視聴の報酬広告は対象外。','Sandbox purchases only. Optional rewarded ads excluded.'):tr('仮価格・購入準備中。任意視聴の報酬広告は対象外。','Preview prices · coming soon. Optional rewarded ads excluded.')}</p>${adOffers.map(o=>`<article class="shop-ad ${o.days===null?'shop-lifetime':''}"><div class="shop-ad-symbol">${o.days===null?'∞':`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10H21 M8 2V8 M16 2V8"/></svg>`}</div><div><h3>${o.days===null?'LIFETIME':`${o.days} DAYS`}</h3><small>${o.days===null?tr('永久広告解除','Permanent ad removal'):tr('期間限定広告解除','Temporary ad removal')}</small></div><button data-product="${o.id}" disabled>${store?'—':'¥'+fmt(o.previewYen)}</button></article>`).join('')}<button class="shop-restore store-restore" disabled>${store?'RESTORE PURCHASES':'RESTORE PURCHASES · COMING SOON'}</button><button class="shop-restore store-recover" ${store?'':'hidden'} disabled>${tr('未完了の購入を確認','Check unfinished purchases')}</button><p class="shop-note store-status" role="status"></p></section>`;
 root.append(panel);
 const note=panel.querySelector<HTMLElement>('.exchange-status')!,retry=panel.querySelector<HTMLButtonElement>('.exchange-retry')!;
 const refreshButton=panel.querySelector<HTMLButtonElement>('.exchange-refresh')!;
 const buttons=Array.from(panel.querySelectorAll<HTMLButtonElement>('button[data-offer]'));
 let message='',busy=false,storeMessage='';
 const storeButtons=Array.from(panel.querySelectorAll<HTMLButtonElement>('button[data-product]'));
 const restore=panel.querySelector<HTMLButtonElement>('.store-restore')!,recover=panel.querySelector<HTMLButtonElement>('.store-recover')!,storeNote=panel.querySelector<HTMLElement>('.store-status')!;
 const adButton=panel.querySelector<HTMLButtonElement>('.rewarded-stamina')!,adNote=panel.querySelector<HTMLElement>('.rewarded-status')!;
 adButton.onclick=async()=>{if(!ads||!ads.canReward||busy||store?.busy)return;busy=true;refresh();try{adNote.textContent=await ads.reward()?tr('スタミナ +1','STAMINA +1'):tr('報酬なし','No reward');}catch{adNote.textContent=tr('広告を完了できませんでした。','Ad not completed.');}finally{busy=false;refresh();}};
 const prices=new Map<string,string>();
 async function storeAction(action:()=>Promise<string>){
  if(!store||busy||store.busy)return;
  busy=true;storeMessage=tr('確認中…','Checking…');refresh();
  try{storeMessage=await action();}catch{storeMessage=tr('購入状態を確認できません。未完了の購入を確認してください。','Purchase not confirmed. Check unfinished purchases.');}
  finally{busy=false;refresh();}
 }
 storeButtons.forEach(b=>b.onclick=()=>void storeAction(async()=>{
  const status=await store!.buy(b.dataset.product!);
  return status==='confirmed'?tr('購入を反映しました。','Purchase confirmed.'):status==='pending'?tr('Appleの承認待ちです。','Awaiting Apple approval.'):tr('キャンセルしました。','Cancelled.');
 }));
 restore.onclick=()=>void storeAction(async()=>{const count=await store!.restore();return count?tr('購入を復元しました。','Purchase restored.'):tr('復元対象はありません。','No restorable purchase.');});
 recover.onclick=()=>void storeAction(async()=>{await store!.recover();return tr('未完了購入の確認が完了しました。','Unfinished purchases checked.');});

 function refresh(){
  if(!panel.isConnected&&root.isConnected)return;
  adButton.disabled=!ads?.canReward||busy||!!store?.busy;
  const balance=playerManager.get().resources.luxCount;panel.querySelector('.shop-balance')!.textContent=fmt(balance);
  const pending=online?.redemptionPending,enabled=!!online?.economyEnabled&&online.ready&&!online.blocked&&!online.status().conflict&&navigator.onLine;
  const storeAllowed=!!store&&!!online?.ready&&!online.blocked&&!online.status().conflict&&!online.status().busy&&!store.busy&&!busy&&navigator.onLine;
  storeButtons.forEach(b=>{if(store)b.textContent=prices.get(b.dataset.product!)??'—';b.disabled=!storeAllowed||!prices.has(b.dataset.product!)||!!pending;});
  restore.disabled=!storeAllowed;recover.disabled=!storeAllowed;storeNote.textContent=storeMessage;
  buttons.forEach(b=>{const offer=itemOffers.find(o=>o.id===b.dataset.offer)!;b.disabled=!enabled||busy||!!store?.busy||!!pending||balance<offer.cost||!!online?.status().busy;});
  refreshButton.hidden=!online;refreshButton.disabled=!online?.ready||online.blocked||busy||!!online.status().busy||!navigator.onLine;
  retry.hidden=!pending;retry.disabled=!enabled||busy||!!online?.status().busy;
  note.textContent=message||(pending?tr('交換結果が未確定です。同じ操作を再確認してください。','An exchange is pending. Retry the same operation.'):enabled?tr('オンライン交換・確認後に確定','Online exchange · confirm before spending'):tr('オンライン交換は現在利用できません。','Online exchange is unavailable.'));
 }
 async function exchange(offerId:string,resume=false){
  if(!online||busy)return;
  if(!resume){const o=itemOffers.find(x=>x.id===offerId)!;const type=Object.keys(o.items)[0]!.toUpperCase();
   if(!window.confirm(tr(type+' ×1 を '+o.cost+' LUXで交換しますか？'+(type==='STAMINA'?' 自然回復上限を超えても+1されます。':''),'Exchange '+type+' ×1 for '+o.cost+' LUX?'+(type==='STAMINA'?' +1 even above the recovery cap.':''))))return;}
  busy=true;message=tr('交換確認中…','Confirming exchange…');refresh();
  try{await online.redeem(offerId);message=tr('交換が完了しました。','Exchange complete.');}
  catch(e){message=tr('交換を確認できませんでした：','Exchange not confirmed: ')+(e instanceof Error?e.message:'ERROR');}
  finally{busy=false;refresh();}
 }
 buttons.forEach(b=>b.onclick=()=>void exchange(b.dataset.offer!));
 refreshButton.onclick=async()=>{if(!online||busy)return;busy=true;message=tr('更新中…','Refreshing…');refresh();try{await online.refreshAssets();message=tr('最新の残高・報酬を反映しました。','Assets refreshed.');}catch(e){message=String(e);}finally{busy=false;refresh();}};
 retry.onclick=()=>{const pending=online?.redemptionPending;if(pending)void exchange(pending.offerId,true);};
 refresh();
 if(store)void storeAction(async()=>{for(const p of await store.products()){if(storeButtons.some(b=>b.dataset.product===p.productId)&&typeof p.displayPrice==='string'&&p.displayPrice.length<=100)prices.set(p.productId,p.displayPrice);}return prices.size?'':tr('商品を取得できませんでした。','Products unavailable.');});
 const update=()=>{if(!panel.isConnected){window.removeEventListener('player-resources-changed',update);window.removeEventListener('oso-online-status',update);window.removeEventListener('online',update);window.removeEventListener('offline',update);window.removeEventListener('oso-store-status',update);window.removeEventListener('oso-ad-status',update);return;}refresh();};
 for(const e of ['player-resources-changed','oso-online-status','online','offline','oso-store-status','oso-ad-status'])window.addEventListener(e,update);
}
