import { native,type StoreTransaction,type StoreProduct } from './nativeBridge';
import type { OnlineSession } from './session';
export class PurchaseClient {
 busy=false;
 private online:OnlineSession;
 private bridge:Pick<typeof native,'storeFinish'|'storeProducts'|'storeUnfinished'|'storePurchase'|'storeRestore'|'addListener'>;
 constructor(online:OnlineSession,bridge:PurchaseClient['bridge']=native){this.online=online;this.bridge=bridge;}
 private async run<T>(action:()=>Promise<T>):Promise<T>{
  if(this.busy||!this.online.purchaseEnabled||!this.online.ready||this.online.blocked||this.online.status().busy)throw Error('STORE_UNAVAILABLE');
  this.busy=true;window.dispatchEvent(new Event('oso-store-status'));
  try{return await action();}finally{this.busy=false;window.dispatchEvent(new Event('oso-store-status'));}
 }
 private async confirm(t:StoreTransaction){
  await this.online.confirmPurchase(t); // includes durable local asset flush
  if(!(await this.bridge.storeFinish({transactionId:t.transactionId})).ok)throw Error('STORE_FINISH_PENDING');
 }
 listen(onPending:()=>void){return this.bridge.addListener('storeTransactionPending',onPending);}
 async products():Promise<StoreProduct[]>{return this.run(async()=>{const {products}=await this.bridge.storeProducts();return products;});}
 private async unfinished(){const {transactions}=await this.bridge.storeUnfinished();for(const t of transactions)await this.confirm(t);if(transactions.length>=25)throw Error('MORE_UNFINISHED_PURCHASES');}
 recover(){return this.run(async()=>{await this.unfinished();});}
 buy(productId:string){return this.run(async()=>{
  await this.unfinished();const appAccountToken=await this.online.preparePurchase();
  const r=await this.bridge.storePurchase({productId,appAccountToken});
  if(r.status==='verified'&&r.transaction){await this.confirm(r.transaction);return 'confirmed';}
  if(r.status==='pending'||r.status==='cancelled')return r.status;
  throw Error('STORE_RESPONSE_INVALID');
 });}
 restore(){return this.run(async()=>{
  await this.unfinished();await this.online.preparePurchase();
  const {transactions}=await this.bridge.storeRestore();
  for(const t of transactions)await this.confirm(t);
  return transactions.length;
 });}
}
