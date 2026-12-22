// Formal server assets and local consumption high-water marks. Never imported into preview data.
import { isLocalScope,storage } from '../storage/repository';
export const ASSETS_KEY='official_asset_state_v1',RECEIPTS_KEY='reward_receipts_v1',REDEMPTION_KEY='lux_redemption_v1';
export type ItemId='HINT'|'UNDO';
export type Wallet={luxBalance:number;version:number};
export type PaidInventory={version:number;items:{itemId:ItemId;serverBalance:number;confirmedUsedTotal:number}[]};
export type Entitlements={adRemoval:boolean;version:number};
export type Reward={rewardId:string;type:'STAMINA'|'EXP'|'HINT'|'UNDO';amount:number};
type PaidItem={serverBalance:number;confirmedUsedTotal:number;localUsedTotal:number};
type AssetState={version:1;wallet:Wallet|null;paidVersion:number|null;items:Record<ItemId,PaidItem>;entitlements:Entitlements|null};
export type Receipt=Reward&{state:'PENDING_ACK'|'ACKED';appliedAt:number;ackedSyncVersion?:number};
const ids=['HINT','UNDO'] as const;
const integer=(n:unknown,max=Number.MAX_SAFE_INTEGER):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const zero=():PaidItem=>({serverBalance:0,confirmedUsedTotal:0,localUsedTotal:0});
const initial=():AssetState=>({version:1,wallet:null,paidVersion:null,items:{HINT:zero(),UNDO:zero()},entitlements:null});
function fail(code='INVALID_OFFICIAL_ASSETS'):never{throw Error(code);}
export function validateWallet(w:Wallet){if(!w||!integer(w.version)||!integer(w.luxBalance))fail();return w;}
export function validatePaid(p:PaidInventory){
 if(!p||!integer(p.version)||!Array.isArray(p.items)||p.items.length!==2||new Set(p.items.map(x=>x?.itemId)).size!==2||!p.items.every(x=>x&&ids.includes(x.itemId)&&integer(x.serverBalance,1e9)&&integer(x.confirmedUsedTotal,1e9)))fail();return p;
}
export function validateRewards(rs:Reward[]){
 if(!Array.isArray(rs)||rs.length>1000||new Set(rs.map(x=>x?.rewardId)).size!==rs.length||!rs.every(r=>r&&validId(r.rewardId)&&['STAMINA','EXP','HINT','UNDO'].includes(r.type)&&integer(r.amount,1e9)&&r.amount>0))fail('INVALID_REWARDS');return rs;
}
function validateEntitlements(e:Entitlements){if(!e||typeof e.adRemoval!=='boolean'||!integer(e.version))fail();return e;}
export function readAssets():AssetState{
 if(!isLocalScope())return initial();
 const raw=storage.getItem(ASSETS_KEY);if(!raw)return initial();
 const a=JSON.parse(raw) as AssetState;
 if(a?.version!==1||(a.paidVersion!==null&&!integer(a.paidVersion))||!a.items||!ids.every(id=>{const x=a.items[id];return x&&integer(x.serverBalance,1e9)&&integer(x.confirmedUsedTotal,1e9)&&integer(x.localUsedTotal,1e9)&&x.localUsedTotal>=x.confirmedUsedTotal;}))fail();
 if(a.wallet!==null)validateWallet(a.wallet);if(a.entitlements!==null)validateEntitlements(a.entitlements);
 return a;
}
function writeAssets(a:AssetState){if(!isLocalScope())fail();storage.setItem(ASSETS_KEY,JSON.stringify(a));}
export function mergeOfficial(wallet?:Wallet,paid?:PaidInventory,entitlements?:Entitlements){
 const a=readAssets();
 if(wallet){validateWallet(wallet);if(a.wallet===null||wallet.version>a.wallet.version)a.wallet={...wallet};else if(wallet.version===a.wallet.version&&wallet.luxBalance!==a.wallet.luxBalance)fail('WALLET_VERSION_CONFLICT');}
 if(paid){
  validatePaid(paid);
  if(a.paidVersion===null||paid.version>=a.paidVersion){
   for(const v of paid.items){
    const old=a.items[v.itemId];
    if(a.paidVersion===paid.version&&(v.serverBalance!==old.serverBalance||v.confirmedUsedTotal!==old.confirmedUsedTotal))fail('PAID_VERSION_CONFLICT');
    if(a.paidVersion!==null&&(v.confirmedUsedTotal<old.confirmedUsedTotal||v.confirmedUsedTotal>old.localUsedTotal))fail('PAID_HIGH_WATER_CONFLICT');
    a.items[v.itemId]={serverBalance:v.serverBalance,confirmedUsedTotal:v.confirmedUsedTotal,localUsedTotal:a.paidVersion===null?v.confirmedUsedTotal:old.localUsedTotal};
   }
   a.paidVersion=paid.version;
  }
 }
 if(entitlements){validateEntitlements(entitlements);if(a.entitlements===null||entitlements.version>a.entitlements.version)a.entitlements={...entitlements};else if(entitlements.version===a.entitlements.version&&entitlements.adRemoval!==a.entitlements.adRemoval)fail('ENTITLEMENT_VERSION_CONFLICT');}
 writeAssets(a);return a;
}
export function availablePaid(item:ItemId):number{
 const a=readAssets();if(a.paidVersion===null)return 0;
 const v=a.items[item];return Math.max(0,v.serverBalance-(v.localUsedTotal-v.confirmedUsedTotal));
}
export function consumePaid(item:ItemId,n:number):boolean{
 if(!isLocalScope()||!integer(n,1e9)||!n||availablePaid(item)<n)return false;
 const a=readAssets();if(!integer(a.items[item].localUsedTotal+n,1e9))fail('PAID_CONSUMPTION_LIMIT');a.items[item].localUsedTotal+=n;writeAssets(a);return true;
}
export function outstandingConsumption(){const a=readAssets();return ids.filter(i=>a.items[i].localUsedTotal>a.items[i].confirmedUsedTotal).map(itemId=>({itemId,usedTotal:a.items[itemId].localUsedTotal}));}
export function receipts():Record<string,Receipt>{
 const raw=storage.getItem(RECEIPTS_KEY);const v:unknown=raw?JSON.parse(raw):{};
 if(!v||typeof v!=='object'||Array.isArray(v))fail('INVALID_RECEIPTS');
 const map=Object.assign(Object.create(null),v) as Record<string,Receipt>;
 // Receipts are retained across retries, even when ACKed.
 for(const [key,r] of Object.entries(map)){if(!r||key!==r.rewardId||!validId(key)||!['STAMINA','EXP','HINT','UNDO'].includes(r.type)||!integer(r.amount,1e9)||!r.amount||!integer(r.appliedAt)||!['PENDING_ACK','ACKED'].includes(r.state)||(r.state==='ACKED'&&!integer(r.ackedSyncVersion)))fail('INVALID_RECEIPTS');}
 return map;
}
export function applyReceipts(rewards:Reward[],apply:(r:Reward)=>void,now=Date.now()){
 validateRewards(rewards);const map=receipts();let changed=false;
 for(const r of rewards){const old=map[r.rewardId];if(old){if(old.type!==r.type||old.amount!==r.amount)fail('REWARD_ID_CONFLICT');continue;}apply(r);map[r.rewardId]={rewardId:r.rewardId,type:r.type,amount:r.amount,state:'PENDING_ACK',appliedAt:now};changed=true;}
 if(changed)storage.setItem(RECEIPTS_KEY,JSON.stringify(map));
}
export function pendingReceipts(){return Object.values(receipts()).filter(r=>r.state==='PENDING_ACK').sort((a,b)=>a.appliedAt-b.appliedAt||a.rewardId.localeCompare(b.rewardId));}
export function acknowledgeReceipts(ids:string[],version:number){
 if(!ids.length)return;
 const map=receipts();for(const id of ids){const r=map[id];if(!r)fail('RECEIPT_MISSING');if(r.state==='PENDING_ACK')map[id]={...r,state:'ACKED',ackedSyncVersion:version};}
 storage.setItem(RECEIPTS_KEY,JSON.stringify(map));
}
