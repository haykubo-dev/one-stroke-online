'use strict';
// Transaction planner for LUX redemption. No purchase/notification fixtures in runtime.
// DEV opt-in only; paid purchase, refund and deletion are still gated separately.
const {OFFERS}=require('./contract.cjs');
const {need,fields,id,int,u,data,put,check,retry,hash,iso,operation}=require('./core.cjs');
const {guards}=require('./auth.cjs');
const {paid}=require('./users.cjs');
async function redeem(db,ctx,op,b,now){
 fields(b,['offerId','quantity','expectedLuxCost'],['offerId','quantity','expectedLuxCost']);
 need(id(op)&&typeof b.offerId==='string'&&Object.hasOwn(OFFERS,b.offerId)&&b.quantity===1&&int(b.expectedLuxCost));
 const offer=OFFERS[b.offerId];
 return retry(async()=>{
  const p=ctx.playerId,wk=u(p,'WALLET'),ik=u(p,'INVENTORY#PAID'),rk=u(p,'REWARD_STATE'),tk=u(p,'TX#REDEEM#'+op);
  const [w,i,r,t]=await Promise.all([wk,ik,rk,tk].map(k=>db.get(k)));
  const fp=hash([ctx.deviceGeneration,b]);if(t)return operation(t,fp);
  need(b.expectedLuxCost===offer.cost,'OFFER_PRICE_CHANGED',409);
  const wallet=structuredClone(data(w)),inv=structuredClone(data(i));need(wallet&&int(wallet.luxBalance)&&int(wallet.earnedLux)&&wallet.earnedLux<=wallet.luxBalance&&int(wallet.version)&&inv&&int(inv.version)&&int(data(r)?.version),'CORRUPT_STATE',500);
  need(wallet.luxBalance>=offer.cost,'INSUFFICIENT_LUX',409);
  // Earned-first + purchase lots FIFO (candidate, not publicly enabled).
  const earnedSpent=Math.min(wallet.earnedLux,offer.cost);let rest=offer.cost-earnedSpent;
  const actions=guards(ctx),allocation=[];
  if(rest){
   const lots=(await db.list('users','USER#'+p,'LUX_LOT#',{max:1000})).filter(x=>x.data.state==='ACTIVE'&&x.data.remaining>0).sort((a,b)=>a.data.issuedAt-b.data.issuedAt||(a.sk<b.sk?-1:1));
   for(const lot of lots){if(!rest)break;need(int(lot.data.remaining)&&int(lot.data.issuedAt),'CORRUPT_STATE',500);const amount=Math.min(rest,lot.data.remaining);rest-=amount;allocation.push({lot:lot.sk,amount});actions.push(put(u(p,lot.sk),lot,{...lot.data,remaining:lot.data.remaining-amount}));}
  }
  need(rest===0,'LEDGER_INCONSISTENT',500);
  wallet.luxBalance-=offer.cost;wallet.earnedLux-=earnedSpent;wallet.version++;
  let reward=null;
  if(offer.asset==='STAMINA'){
   const rewardId='redeem-'+hash([p,op]).slice(0,48);
   reward={rewardId,type:'STAMINA',amount:1};actions.push(put(u(p,'REWARD#'+rewardId),null,{...reward,status:'PENDING',grantAt:iso(now)}),put(rk,r,{version:data(r).version+1}),check(ik,i));
  }else{need(int(inv.items?.[offer.asset]?.serverBalance,999999999),'INVENTORY_LIMIT',409);inv.items[offer.asset].serverBalance++;inv.version++;actions.push(put(ik,i,inv),check(rk,r));}
  const result={operationId:op,consumedLux:offer.cost,wallet:{luxBalance:wallet.luxBalance,version:wallet.version},paidInventory:paid({data:inv}),reward};
  actions.push(put(wk,w,wallet),put(tk,null,{fingerprint:fp,result,earnedSpent,allocation,createdAt:iso(now)}));
  await db.transact(actions);return result;
 });
}
module.exports={redeem};
