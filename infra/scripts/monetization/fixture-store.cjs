'use strict';
// Ephemeral self-generated ES256 key. NOT Apple JWS, certificates, API or credentials.
const crypto=require('node:crypto');
const {need}=require('../../../backend/poc/monetization/ledger.cjs');
class FixtureStore{
  constructor(){
    const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
    this.privateKey=privateKey;this.publicKey=publicKey;this.states=new Map;this.transactions=new Map;this.counter=0;
  }
  sign(body){
    const h=Buffer.from(JSON.stringify({alg:'ES256',typ:'OSO-FIXTURE'})).toString('base64url');
    const p=Buffer.from(JSON.stringify(body)).toString('base64url'), data=h+'.'+p;
    return data+'.'+crypto.sign('sha256',Buffer.from(data),{key:this.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
  }
  verify(token){
    need(typeof token==='string'&&token.length<=32768,'INVALID_SIGNATURE');
    const parts=token.split('.');need(parts.length===3&&parts.every(x=>/^[A-Za-z0-9_-]+$/.test(x)),'INVALID_SIGNATURE');
    const [h,p,s]=parts;
    try{
      const header=JSON.parse(Buffer.from(h,'base64url').toString('utf8'));
      need(header.alg==='ES256'&&header.typ==='OSO-FIXTURE','INVALID_SIGNATURE');
      const sig=Buffer.from(s,'base64url');
      need(sig.length===64&&crypto.verify('sha256',Buffer.from(h+'.'+p),{key:this.publicKey,dsaEncoding:'ieee-p1363'},sig),'INVALID_SIGNATURE');
      return JSON.parse(Buffer.from(p,'base64url').toString('utf8'));
    }catch(e){need(false,'INVALID_SIGNATURE');}
  }
  issue(token,productId,extra={}){
    const p={type:'transaction',environment:'FIXTURE_SANDBOX',bundleId:'invalid.oso.disposable.fixture',
      transactionId:'tx-'+crypto.randomUUID(),productId,quantity:1,appAccountToken:token,issuedAt:++this.counter,...extra};
    const signed=this.sign(p);this.transactions.set(p.transactionId,signed);
    this.states.set(p.transactionId,{type:'state',environment:'FIXTURE_SANDBOX',transactionId:p.transactionId,state:'ACTIVE',revision:1});
    return {transactionId:p.transactionId,signedTransaction:signed};
  }
  change(tid,state){const old=this.states.get(tid);need(old);this.states.set(tid,{...old,state,revision:old.revision+1});}
  latest(tid){const s=this.states.get(tid);need(s,'FIXTURE_NO_STATE');return this.sign(s);}
  notice(event,tid,extra={}){
    return this.sign({type:'notification',environment:'FIXTURE_SANDBOX',notificationUUID:crypto.randomUUID(),event,
      ...(tid?{signedTransaction:this.transactions.get(tid)}:{}),...extra});
  }
}
module.exports={FixtureStore};
