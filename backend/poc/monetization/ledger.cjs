'use strict';
// Disposable LOCAL PoC. The injected verifier is fixture-only; never expose as an API.
// Physical SQLite tables below model logical items within the existing USER_TBL.
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const PRODUCTS=Object.freeze({remove_ads:{kind:'NON_CONSUMABLE',lux:0,targetJPY:1000},
  lux_pack_100:{kind:'CONSUMABLE',lux:100,targetJPY:500},lux_pack_210:{kind:'CONSUMABLE',lux:210,targetJPY:1000},lux_pack_440:{kind:'CONSUMABLE',lux:440,targetJPY:2000}});
const OFFERS=Object.freeze({stamina_1:{asset:'stamina',cost:5},hint_1:{asset:'hint',cost:10},undo_1:{asset:'undo',cost:5}});
class Rejected extends Error{constructor(code){super(code);this.code=code;}}
const need=(x,code='INVALID_INPUT')=>{if(!x)throw new Rejected(code);};
const int=(x,max=1e9)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const fields=(x,keys)=>need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)));
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}
class Ledger{
  constructor(file,adapter){
    this.adapter=adapter;this.db=new DatabaseSync(file);
    this.db.exec(`PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS account(pid TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, generation INTEGER NOT NULL, active INTEGER NOT NULL, earned INTEGER NOT NULL CHECK(earned>=0), walletVersion INTEGER NOT NULL, entitlementVersion INTEGER NOT NULL, hint INTEGER NOT NULL CHECK(hint>=0), undo INTEGER NOT NULL CHECK(undo>=0), hintUsed INTEGER NOT NULL DEFAULT 0, undoUsed INTEGER NOT NULL DEFAULT 0, inventoryVersion INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS purchase(tid TEXT PRIMARY KEY,pid TEXT NOT NULL REFERENCES account(pid),product TEXT NOT NULL,issued INTEGER NOT NULL,revision INTEGER NOT NULL,state TEXT NOT NULL,granted INTEGER NOT NULL DEFAULT 0,remaining INTEGER NOT NULL DEFAULT 0 CHECK(remaining>=0),recovered INTEGER NOT NULL DEFAULT 0 CHECK(recovered>=0));
      CREATE TABLE IF NOT EXISTS op(pid TEXT NOT NULL, operation TEXT NOT NULL, fingerprint TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(pid,operation));
      CREATE TABLE IF NOT EXISTS notice(nid TEXT PRIMARY KEY,fingerprint TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS reward(pid TEXT NOT NULL,rid TEXT NOT NULL,asset TEXT NOT NULL,qty INTEGER NOT NULL,PRIMARY KEY(pid,rid));
      CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, pid TEXT NOT NULL,kind TEXT NOT NULL,ref TEXT NOT NULL,amount INTEGER NOT NULL);
    `);
  }
  close(){this.db.close();}
  get(q,...a){return this.db.prepare(q).get(...a);}
  all(q,...a){return this.db.prepare(q).all(...a);}
  run(q,...a){return this.db.prepare(q).run(...a);}
  seed(pid,token,earned=0){
    need(id(pid)&&int(earned));
    this.run('INSERT INTO account(pid,token,generation,active,earned,walletVersion,entitlementVersion,hint,undo) VALUES(?,?,1,1,?,0,0,0,0)',pid,token,earned);
  }
  fixtureChangeDevice(pid,generation){this.run('UPDATE account SET generation=?,hintUsed=0,undoUsed=0,inventoryVersion=inventoryVersion+1 WHERE pid=?',generation,pid);}
  fixtureDisable(pid){this.run('UPDATE account SET active=0 WHERE pid=?',pid);}
  account(ctx){
    // Trusted server auth context. Not derived from client purchase or redemption body.
    const a=this.get('SELECT * FROM account WHERE pid=?',ctx.pid);
    need(a?.active===1,'ACCOUNT_INACTIVE');need(ctx.generation===a.generation,'STALE_GENERATION');
    return a;
  }
  snapshot(pid){
    const a=this.get('SELECT * FROM account WHERE pid=?',pid);need(a);
    const purchased=this.get('SELECT coalesce(sum(remaining),0) as n FROM purchase WHERE pid=? AND granted=1 AND state=\'ACTIVE\'',pid).n;
    const adRemoval=!!this.get('SELECT 1 FROM purchase WHERE pid=? AND product=\'remove_ads\' AND granted=1 AND state=\'ACTIVE\'',pid);
    return {wallet:{luxBalance:a.earned+purchased,version:a.walletVersion},entitlements:{adRemoval,version:a.entitlementVersion},paid:{hint:a.hint,undo:a.undo}};
  }
  purchaseById(tid){return this.get('SELECT * FROM purchase WHERE tid=?',tid);}
  audit(pid,kind,ref,amount){this.run('INSERT INTO audit(pid,kind,ref,amount) VALUES(?,?,?,?)',pid,kind,ref,amount);}
  bump(pid,kind){this.run(kind==='NON_CONSUMABLE'?'UPDATE account SET entitlementVersion=entitlementVersion+1 WHERE pid=?':'UPDATE account SET walletVersion=walletVersion+1 WHERE pid=?',pid);}
  validateTransaction(p){
    fields(p,['type','environment','bundleId','transactionId','productId','quantity','appAccountToken','issuedAt']);
    need(p.type==='transaction'&&p.environment==='FIXTURE_SANDBOX'&&p.bundleId==='invalid.oso.disposable.fixture','WRONG_ENVIRONMENT');
    need(id(p.transactionId)&&Object.hasOwn(PRODUCTS,p.productId)&&p.quantity===1&&int(p.issuedAt,Number.MAX_SAFE_INTEGER),'INVALID_TRANSACTION');
    need(typeof p.appAccountToken==='string'&&/^[0-9a-f-]{36}$/.test(p.appAccountToken),'INVALID_TRANSACTION');
  }
  latest(p){
    // FIXTURE revision is an artificial monotonic authoritative state. Apple has no such contract.
    const s=this.adapter.verify(this.adapter.latest(p.transactionId));
    fields(s,['type','environment','transactionId','state','revision']);
    need(s.type==='state'&&s.environment==='FIXTURE_SANDBOX'&&s.transactionId===p.transactionId&&['ACTIVE','REFUNDED'].includes(s.state)&&int(s.revision)&&s.revision>=1,'INVALID_STATE');
    return s;
  }
  upsertState(p,s,a){
    let old=this.purchaseById(p.transactionId), prod=PRODUCTS[p.productId];
    if(!old){
      this.run('INSERT INTO purchase(tid,pid,product,issued,revision,state) VALUES(?,?,?,?,?,?)',p.transactionId,a.pid,p.productId,p.issuedAt,s.revision,s.state);
      return this.purchaseById(p.transactionId);
    }
    need(old.pid===a.pid&&old.product===p.productId&&old.issued===p.issuedAt,'PURCHASE_OWNER_CONFLICT');
    if(s.revision<old.revision)return old;
    if(s.revision===old.revision){need(s.state===old.state,'STATE_CONFLICT');return old;}
    let remaining=old.remaining,recovered=old.recovered;
    if(s.state!==old.state&&old.granted){
      if(s.state==='REFUNDED'){
        recovered=remaining;remaining=0;this.audit(a.pid,'REFUND',p.transactionId,-recovered);this.bump(a.pid,prod.kind);
      }else{
        remaining=recovered;recovered=0;this.audit(a.pid,'REFUND_REVERSED',p.transactionId,remaining);this.bump(a.pid,prod.kind);
      }
    }
    this.run('UPDATE purchase SET revision=?,state=?,remaining=?,recovered=? WHERE tid=?',s.revision,s.state,remaining,recovered,p.transactionId);
    return this.purchaseById(p.transactionId);
  }
  purchase(ctx,body){
    fields(body,['transactionId','signedTransaction']);
    const p=this.adapter.verify(body.signedTransaction);this.validateTransaction(p);
    need(body.transactionId===p.transactionId,'INVALID_TRANSACTION');
    return tx(this.db,()=>{
      const a=this.account(ctx);
      need(a.token===p.appAccountToken,'PURCHASE_OWNER_CONFLICT');
      const existing=this.purchaseById(p.transactionId);
      need(!existing||existing.pid===a.pid,'PURCHASE_OWNER_CONFLICT');
      const s=this.latest(p);
      const old=this.upsertState(p,s,a);
      // On a verified refund do not grant; commit the refund state, not a thrown rollback.
      if(old.state!=='ACTIVE')return {status:'REFUNDED',transactionId:p.transactionId,...this.snapshot(a.pid)};
      if(!old.granted){
        const prod=PRODUCTS[p.productId];
        this.run('UPDATE purchase SET granted=1,remaining=? WHERE tid=?',prod.lux,p.transactionId);
        this.bump(a.pid,prod.kind);this.audit(a.pid,'PURCHASE',p.transactionId,prod.lux);
      }
      return {status:'SUCCESS',transactionId:p.transactionId,productId:p.productId,...this.snapshot(a.pid)};
    });
  }
  redeem(ctx,operation,body){
    fields(body,['offerId','quantity','expectedLuxCost']);need(id(operation)&&Object.hasOwn(OFFERS,body.offerId)&&body.quantity===1&&int(body.expectedLuxCost));
    const offer=OFFERS[body.offerId];
    const fp=hash([ctx.generation,body.offerId,body.quantity,body.expectedLuxCost]);
    return tx(this.db,()=>{
      const a=this.account(ctx);
      const old=this.get('SELECT * FROM op WHERE pid=? AND operation=?',a.pid,operation);
      if(old){need(old.fingerprint===fp,'IDEMPOTENCY_CONFLICT');return JSON.parse(old.result);}
      need(body.expectedLuxCost===offer.cost,'OFFER_PRICE_CHANGED');
      need(this.snapshot(a.pid).wallet.luxBalance>=offer.cost,'INSUFFICIENT_LUX');
      // Explicit PoC candidate: earned first, then purchased FIFO.
      const earnedSpent=Math.min(a.earned,offer.cost);let rest=offer.cost-earnedSpent;
      this.run('UPDATE account SET earned=earned-?,walletVersion=walletVersion+1 WHERE pid=?',earnedSpent,a.pid);
      if(earnedSpent)this.audit(a.pid,'SPEND_EARNED',operation,-earnedSpent);
      for(const lot of this.all('SELECT * FROM purchase WHERE pid=? AND state=\'ACTIVE\' AND granted=1 AND remaining>0 ORDER BY issued,tid',a.pid)){
        if(rest===0)break;
        const amount=Math.min(lot.remaining,rest);rest-=amount;
        this.run('UPDATE purchase SET remaining=remaining-? WHERE tid=?',amount,lot.tid);
        this.audit(a.pid,'SPEND_PURCHASED',lot.tid,-amount);
      }
      need(rest===0,'LEDGER_INCONSISTENT');
      if(offer.asset==='stamina')this.run('INSERT INTO reward VALUES(?,?,?,1)',a.pid,'redeem-'+operation,'stamina');
      else this.run('UPDATE account SET '+offer.asset+'='+offer.asset+'+1,inventoryVersion=inventoryVersion+1 WHERE pid=?',a.pid); // selected from constant OFFERS only
      this.audit(a.pid,'REDEEM',operation,-offer.cost);
      const result={status:'SUCCESS',operation,asset:offer.asset,quantity:1,...this.snapshot(a.pid)};
      this.run('INSERT INTO op VALUES(?,?,?,?)',a.pid,operation,fp,JSON.stringify(result));return result;
    });
  }
  paidState(ctx){
    const a=this.account(ctx);
    return {pid:a.pid,generation:a.generation,version:a.inventoryVersion,
      items:{hint:{serverBalance:a.hint,confirmedUsedTotal:a.hintUsed},undo:{serverBalance:a.undo,confirmedUsedTotal:a.undoUsed}}};
  }
  // Represents only the paidConsumption portion of No.14, NOT its full atomic sync boundary.
  consumePaid(ctx,reported){
    fields(reported,['hint','undo']);need(Object.keys(reported).length>0);
    return tx(this.db,()=>{
      const a=this.account(ctx);let changed=false;
      for(const [item,used] of Object.entries(reported)){
        need(int(used)&&used>=a[item+'Used'],'CONSUMPTION_REGRESSION');
        const delta=used-a[item+'Used'];need(delta<=a[item],'CONSUMPTION_EXCEEDS_BALANCE');
        if(delta){
          this.run('UPDATE account SET '+item+'='+item+'-?,'+item+'Used=? WHERE pid=?',delta,used,a.pid);changed=true;
        }
      }
      if(changed)this.run('UPDATE account SET inventoryVersion=inventoryVersion+1 WHERE pid=?',a.pid);
      return this.paidState(ctx);
    });
  }
  notification(signedNotice){
    const n=this.adapter.verify(signedNotice);
    fields(n,['type','environment','notificationUUID','event','signedTransaction']);
    need(n.type==='notification'&&n.environment==='FIXTURE_SANDBOX'&&id(n.notificationUUID),'INVALID_NOTIFICATION');
    need(['REFUND','REFUND_REVERSED','REFUND_DECLINED','TEST'].includes(n.event),'UNSUPPORTED_NOTIFICATION');
    const fp=hash(signedNotice);
    // No asset changes for TEST/REFUND_DECLINED. Production must validate real Apple envelope.
    return tx(this.db,()=>{
      const prior=this.get('SELECT * FROM notice WHERE nid=?',n.notificationUUID);
      if(prior){need(prior.fingerprint===fp,'IDEMPOTENCY_CONFLICT');return 'DUPLICATE';}
      if(n.event==='REFUND'||n.event==='REFUND_REVERSED'){
        const p=this.adapter.verify(n.signedTransaction);this.validateTransaction(p);
        const a=this.get('SELECT * FROM account WHERE token=?',p.appAccountToken);
        need(a?.active===1,'OWNER_REVIEW_REQUIRED'); // deleted-account retention/reconciliation is not implemented.
        this.upsertState(p,this.latest(p),a);
      }
      this.run('INSERT INTO notice VALUES(?,?)',n.notificationUUID,fp);return 'COMMITTED';
    });
  }
}
module.exports={Ledger,PRODUCTS,OFFERS,Rejected,need,int,id,fields,tx};
