'use strict';
// Local reference model only; does not load or show ads, call Apple, or change the game.
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {need,int,tx}=require('../../../backend/poc/monetization/ledger.cjs');
const defaults={version:1,interstitialEnabled:true,rewardedEnabled:true,firstUseGraceSeconds:600,
  interstitialMinIntervalSeconds:300,rewardedCooldownSeconds:900,rewardedStamina:1,bannerEnabled:false};
const safeTransitions=new Set(['NEXT_STAGE','NORMAL_END_HOME','COMPETITION_END_HOME']);
class Device{
  constructor(file){
    this.db=new DatabaseSync(file);
    this.db.exec(`CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT);
      CREATE TABLE IF NOT EXISTS attempt(id TEXT PRIMARY KEY,type TEXT,shown INTEGER NOT NULL DEFAULT 0,earned INTEGER NOT NULL DEFAULT 0,state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS queue(tid TEXT PRIMARY KEY,pid TEXT NOT NULL,body TEXT,status TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cache(pid TEXT PRIMARY KEY,wallet TEXT NOT NULL,entitlements TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY);
    `);
    this.db.prepare('INSERT OR IGNORE INTO state VALUES(1,?)').run(JSON.stringify({clock:0,foreground:0,stamina:4,lastShown:null,lastReward:null,lastAttempt:null,lock:null,dirtyRevision:0,paid:null,activePid:null,adRemoval:false,config:defaults}));
  }
  close(){this.db.close();}
  state(){return JSON.parse(this.db.prepare('SELECT json FROM state WHERE id=1').get().json);}
  save(s){this.db.prepare('UPDATE state SET json=? WHERE id=1').run(JSON.stringify(s));}
  change(fn){return tx(this.db,()=>{const s=this.state(),out=fn(s);this.save(s);return out;});}
  advance(seconds,foreground=true){
    // Trusted monotonic delta fixture, wall clock never consulted. iOS time source/reboot not proven.
    need(int(seconds,86400));
    this.change(s=>{s.clock+=seconds;if(foreground&&!s.lock)s.foreground+=seconds;});
  }
  setStamina(value){need(int(value));this.change(s=>{s.stamina=value;s.dirtyRevision++;});}
  config(next){
    return this.change(s=>{
      if(!next||Object.keys(next).length!==Object.keys(defaults).length||Object.keys(defaults).some(k=>!Object.hasOwn(next,k)))return false;
      if(!int(next.version)||next.version<=s.config.version||typeof next.interstitialEnabled!=='boolean'||typeof next.rewardedEnabled!=='boolean'||
        !int(next.firstUseGraceSeconds,86400)||next.firstUseGraceSeconds<600||
        !int(next.interstitialMinIntervalSeconds,86400)||next.interstitialMinIntervalSeconds<300||
        !int(next.rewardedCooldownSeconds,86400)||next.rewardedCooldownSeconds<900||next.rewardedStamina!==1||next.bannerEnabled!==false)return false;
      s.config=structuredClone(next);return true;
    });
  }
  canPreloadInterstitial(ctx){
    const s=this.state();return s.config.interstitialEnabled&&!s.adRemoval&&ctx.adsRequestAllowed===true&&ctx.foreground===true&&!ctx.competition&&!ctx.purchase&&!ctx.playing&&!s.lock;
  }
  begin(type,ctx){
    need(['interstitial','rewarded'].includes(type));
    return this.change(s=>{
      if(s.lock||ctx.adsRequestAllowed!==true||ctx.foreground!==true||ctx.ready!==true||ctx.competition||ctx.playing||ctx.sending||ctx.purchase||ctx.otherPresentation)return null;
      if(type==='interstitial'){
        if(!s.config.interstitialEnabled||s.adRemoval||!safeTransitions.has(ctx.transition)||ctx.saved!==true||s.foreground<s.config.firstUseGraceSeconds||
          (s.lastShown!==null&&s.clock-s.lastShown<s.config.interstitialMinIntervalSeconds))return null;
      }else if(!s.config.rewardedEnabled||ctx.explicit!==true||s.stamina>=5||(s.lastReward!==null&&s.clock-s.lastReward<s.config.rewardedCooldownSeconds))return null;
      const id=randomUUID();s.lock=id;s.lastAttempt=id;
      this.db.prepare('INSERT INTO attempt(id,type,state) VALUES(?,?,?)').run(id,type,'STARTED');return id;
    });
  }
  shown(id){
    return this.change(s=>{
      const a=this.db.prepare('SELECT * FROM attempt WHERE id=?').get(id);
      if(!a||s.lock!==id||a.state!=='STARTED'||a.shown)return false;
      this.db.prepare('UPDATE attempt SET shown=1 WHERE id=?').run(id);s.lastShown=s.clock;return true;
    });
  }
  reward(id){
    return this.change(s=>{
      const a=this.db.prepare('SELECT * FROM attempt WHERE id=?').get(id);
      if(!a||a.type!=='rewarded'||!a.shown||a.earned||s.lastAttempt!==id||!['STARTED','DISMISSED'].includes(a.state))return false;
      // The legitimate attempt was below the cap when it started. Candidate +1 even if natural recovery reached 5 while watching.
      this.db.prepare('UPDATE attempt SET earned=1 WHERE id=?').run(id);
      s.stamina++;s.dirtyRevision++;s.lastReward=s.clock;return true;
    });
  }
  finishAd(id,kind){
    need(['DISMISSED','FAILED'].includes(kind));
    return this.change(s=>{
      if(s.lock!==id)return false;
      this.db.prepare('UPDATE attempt SET state=? WHERE id=?').run(kind,id);s.lock=null;return true;
    });
  }
  recoverAfterProcessDeath(){
    this.change(s=>{if(s.lock){this.db.prepare('UPDATE attempt SET state=? WHERE id=?').run('INTERRUPTED',s.lock);s.lock=null;}});
  }
  // Persist official cache and mark committed atomically before StoreKit fixture finish.
  storeOfficial(pid,result,tid=null){
    return this.change(s=>{
      need(s.activePid===null||s.activePid===pid,'ACCOUNT_MISMATCH');s.activePid=pid;
      if(tid!==null){const q=this.pending(tid);need(q&&q.pid===pid&&result.status==='SUCCESS'&&result.transactionId===tid,'PURCHASE_COMMIT_MISMATCH');}
      need(result.wallet&&int(result.wallet.luxBalance)&&int(result.wallet.version)&&result.entitlements&&typeof result.entitlements.adRemoval==='boolean'&&int(result.entitlements.version));
      const prior=this.db.prepare('SELECT * FROM cache WHERE pid=?').get(pid);
      const choose=(old,next)=>{
        if(old&&old.version===next.version)need(JSON.stringify(old)===JSON.stringify(next),'CACHE_CONFLICT');
        return old&&old.version>next.version?old:next;
      };
      const wallet=choose(prior&&JSON.parse(prior.wallet),result.wallet), entitlement=choose(prior&&JSON.parse(prior.entitlements),result.entitlements);
      this.db.prepare('INSERT INTO cache VALUES(?,?,?) ON CONFLICT(pid) DO UPDATE SET wallet=excluded.wallet,entitlements=excluded.entitlements').run(pid,JSON.stringify(wallet),JSON.stringify(entitlement));
      s.adRemoval=entitlement.adRemoval;
      if(tid!==null){const r=this.db.prepare('UPDATE queue SET status=? WHERE tid=? AND status!=?').run('COMMITTED',tid,'FINISHED');need(r.changes===1,'UNKNOWN_PURCHASE');}
      return {wallet,entitlements:entitlement};
    });
  }
  recordNativeOutcome(pid,event){
    if(['cancelled','pending','failed','unverified'].includes(event.outcome)){need(event.body===undefined,'UNEXPECTED_TRANSACTION');return false;}
    need(event.outcome==='verified'&&event.body&&typeof event.body.signedTransaction==='string','INVALID_NATIVE_OUTCOME');
    this.enqueue(pid,event.body);return true;
  }
  initializePaid(snapshot,free){
    need(int(free.hint)&&int(free.undo));
    this.change(s=>{need(s.activePid===snapshot.pid,'ACCOUNT_MISMATCH');s.paid={official:structuredClone(snapshot),local:{hint:snapshot.items.hint.confirmedUsedTotal,undo:snapshot.items.undo.confirmedUsedTotal},free:structuredClone(free)};});
  }
  consumeItem(item){
    need(['hint','undo'].includes(item));
    return this.change(s=>{
      const p=s.paid;need(p,'NOT_INITIALIZED');
      if(p.free[item]>0){p.free[item]--;s.dirtyRevision++;return 'FREE';}
      const n=p.official.items[item];need(n.serverBalance>p.local[item]-n.confirmedUsedTotal,'INSUFFICIENT_ITEM');
      p.local[item]++;s.dirtyRevision++;return 'PAID';
    });
  }
  paidAck(next){
    return this.change(s=>{
      const p=s.paid;need(p&&next.pid===p.official.pid&&next.generation===p.official.generation,'STALE_GENERATION');
      if(next.version<p.official.version)return false;
      if(next.version===p.official.version){need(JSON.stringify(next)===JSON.stringify(p.official),'CACHE_CONFLICT');return false;}
      for(const item of ['hint','undo'])need(next.items[item].confirmedUsedTotal>=p.official.items[item].confirmedUsedTotal&&next.items[item].confirmedUsedTotal<=p.local[item],'CONSUMPTION_ACK_MISMATCH');
      p.official=structuredClone(next);return true;
    });
  }
  paidDisplay(item){
    const p=this.state().paid,n=p.official.items[item];
    return p.free[item]+Math.max(0,n.serverBalance-(p.local[item]-n.confirmedUsedTotal));
  }
  enqueue(pid,body){
    // This PoC stores ONLY synthetic signed JWS temporarily. Real StoreKit unfinished queue is to be integrated on iOS.
    const t=body.transactionId;
    tx(this.db,()=>{
      const old=this.db.prepare('SELECT * FROM queue WHERE tid=?').get(t);
      if(old){need(old.pid===pid,'ACCOUNT_MISMATCH');if(old.status!=='FINISHED')need(old.body===JSON.stringify(body),'PURCHASE_CONFLICT');return;}
      this.db.prepare('INSERT INTO queue VALUES(?,?,?,?)').run(t,pid,JSON.stringify(body),'RECEIVED');
    });
  }
  pending(tid){return this.db.prepare('SELECT * FROM queue WHERE tid=?').get(tid);}
  finishPurchase(pid,tid,finish){
    const row=this.pending(tid);need(row,'UNKNOWN_PURCHASE');need(row.pid===pid,'ACCOUNT_MISMATCH');
    if(row.status==='FINISHED')return false;
    need(row.status==='COMMITTED','NOT_COMMITTED');need(this.state().activePid===pid,'ACCOUNT_MISMATCH');
    finish(tid); // if StoreKit fixture finish fails, retain COMMITTED for retry.
    this.db.prepare('UPDATE queue SET status=?,body=NULL WHERE tid=?').run('FINISHED',tid);
    return true;
  }
  applyStaminaReceipt(id,amount){
    need(amount===1);
    return this.change(s=>{
      const r=this.db.prepare('INSERT OR IGNORE INTO receipts VALUES(?)').run(id);
      if(r.changes!==1)return false;
      s.stamina+=amount;s.dirtyRevision++;return true;
    });
  }
}
module.exports={Device,defaults};
