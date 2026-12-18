import { playerManager } from '../../features/player/playerManager';
import { itemOffers,gemOffers,adOffers,type ItemOffer,type ItemType } from '../../features/shop/shopCatalog';
import { exchangeOffer } from '../../features/shop/shopService';
import { icon } from '../shared/icons';
import '../../styles/shop.css';
const types:ItemType[]=['stamina','hint','undo'];
const itemIcon=(t:ItemType)=>icon(t==='stamina'?'heart':t);
const fmt=(n:number)=>n.toLocaleString();
const gem=(n:number)=>`<span class="shop-gem-price">${icon('gem')} ${fmt(n)}</span>`;
function gems(count:number):string {
 return `<svg viewBox="0 0 140 80" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4">${Array.from({length:count},(_,i)=>`<g transform="translate(${70+(i-(count-1)/2)*15} ${i%2?44:36}) rotate(${(i-(count-1)/2)*12}) scale(${count===1?1.35:.9})"><path d="M-23 -8 -13 -22H13L23 -8 0 25Z" fill="#285267"/><path d="M-23 -8H23 M-13 -22 -8 -8 0 25 8 -8 13 -22 M-13 -22 0 -8 13 -22"/></g>`).join('')}</svg>`;
}
export function createShopScreen(root:HTMLElement):void {
 const ja=playerManager.get().settings.language==='ja';
 const tr=(j:string,e:string)=>ja?j:e;
 const panel=document.createElement('section');panel.className='shop-screen';
 const pack=itemOffers.find(o=>o.id==='boost')!;
 const original=types.reduce((sum,t)=>{const o=itemOffers.find(x=>x.id===t)!;return sum+o.cost*(pack.items[t]??0)/(o.items[t]??1);},0);
 const saving=Math.round((1-pack.cost/original)*100);
 const best=gemOffers.reduce((a,b)=>(b.base+b.bonus)/b.previewYen>(a.base+a.bonus)/a.previewYen?b:a);
 panel.innerHTML=`<h1>SHOP</h1><div class="shop-wallet"><span>YOUR GEM BALANCE</span><div class="shop-wallet-art">${gems(1)}</div><strong class="shop-balance">0</strong><small>GEM</small></div>
 <section class="shop-section"><h2>ITEM EXCHANGE</h2><div class="shop-items">${itemOffers.filter(o=>o.id!=='boost').map(o=>{const t=o.id as ItemType;return `<article class="shop-card shop-item ${t}"><div class="shop-item-art">${itemIcon(t)}</div><h3>${t.toUpperCase()}</h3><strong>× ${o.items[t]}</strong><button data-offer="${o.id}">${gem(o.cost)}</button></article>`;}).join('')}</div>
 <article class="shop-pack"><div class="shop-pack-heading"><div><h3>BOOST PACK</h3><small>3 ITEMS · ONE PACK</small></div>${saving>0?`<span>${saving}% OFF</span>`:''}</div><div class="shop-pack-items">${types.map(t=>`<div class="${t}">${itemIcon(t)}<small>${t.toUpperCase()}</small><strong>× ${pack.items[t]}</strong></div>`).join('')}</div><button data-offer="${pack.id}">${saving>0?`<s>${fmt(original)}</s>`:''}${gem(pack.cost)}</button></article><p class="shop-status" role="status"></p></section>
 <section class="shop-section"><h2>GEM STORE</h2><p class="shop-note">${tr('仮価格・購入準備中','Preview prices · purchases coming soon')}</p><div class="shop-gem-grid">${gemOffers.map((o,i)=>`<article class="shop-card shop-gem-card ${o.id===best.id?'shop-best':''}"><div class="shop-bonus">${o.id===best.id?'BEST VALUE':o.bonus?`+${Math.round(o.bonus/o.base*100)}% BONUS`:'STANDARD'}</div><div class="shop-gem-art">${gems(i+1)}</div><strong>${fmt(o.base+o.bonus)}</strong><small>GEM</small><div class="shop-breakdown">${o.bonus?`${fmt(o.base)} + ${fmt(o.bonus)} BONUS`:'NO BONUS'}</div><button disabled>¥${fmt(o.previewYen)}</button></article>`).join('')}</div></section>
 <section class="shop-section"><h2>AD FREE</h2><div class="shop-ad-intro"><strong>JUST PLAY.</strong><small>No interruptions. Pure puzzles.</small></div><p class="shop-note">${tr('仮価格・購入準備中。任意視聴の報酬広告は対象外。','Preview prices · coming soon. Optional rewarded ads excluded.')}</p>${adOffers.map(o=>`<article class="shop-ad ${o.days===null?'shop-lifetime':''}"><div class="shop-ad-symbol">${o.days===null?'∞':`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10H21 M8 2V8 M16 2V8"/></svg>`}</div><div><h3>${o.days===null?'LIFETIME':`${o.days} DAYS`}</h3><small>${o.days===null?tr('永久広告解除','Permanent ad removal'):tr('期間限定広告解除','Temporary ad removal')}</small></div><button disabled>¥${fmt(o.previewYen)}</button></article>`).join('')}<button class="shop-restore" disabled>RESTORE PURCHASES · COMING SOON</button></section>`;
 root.append(panel);
 const status=panel.querySelector<HTMLElement>('.shop-status')!;
 function render(){const n=playerManager.get().resources.gemCount;panel.querySelector('.shop-balance')!.textContent=fmt(n);for(const b of Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-offer]'))){const o=itemOffers.find(x=>x.id===b.dataset.offer)!;b.disabled=n<o.cost;b.title=b.disabled?tr('ジェムが不足しています','Not enough gems'):'';}}
 function confirmOffer(o:ItemOffer){
  const n=playerManager.get().resources.gemCount;if(n<o.cost){render();return;}
  const d=document.createElement('dialog');d.className='shop-dialog';d.innerHTML=`<h2>CONFIRM</h2><div class="shop-confirm-items">${types.filter(t=>o.items[t]).map(t=>`<div class="${t}">${itemIcon(t)}<strong>${t.toUpperCase()} × ${o.items[t]}</strong></div>`).join('')}</div><div class="shop-confirm-row"><span>PRICE</span>${gem(o.cost)}</div><div class="shop-confirm-row"><span>CURRENT BALANCE</span><strong>${fmt(n)}</strong></div><div class="shop-confirm-row"><span>AFTER EXCHANGE</span><strong>${fmt(n-o.cost)}</strong></div><button class="shop-confirm-action">EXCHANGE</button><button class="shop-cancel">CANCEL</button>`;
  panel.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.querySelector<HTMLButtonElement>('.shop-cancel')!.onclick=()=>d.close();
  const action=d.querySelector<HTMLButtonElement>('.shop-confirm-action')!;action.onclick=()=>{action.disabled=true;try{const ok=exchangeOffer(o.id);status.textContent=ok?tr('交換しました。','Exchange complete.'):tr('ジェムが不足しています。','Not enough gems.');render();if(ok){panel.classList.remove('shop-success');void panel.offsetWidth;panel.classList.add('shop-success');}}catch{status.textContent=tr('交換または表示更新に失敗しました。残高をご確認ください。','Exchange or refresh failed. Check your balance.');}finally{d.close();}};d.showModal();
 }
 for(const b of Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-offer]')))b.onclick=()=>confirmOffer(itemOffers.find(o=>o.id===b.dataset.offer)!);
 render();
}
