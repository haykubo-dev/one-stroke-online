'use strict';
const crypto=require('node:crypto');
class Failure extends Error {constructor(code,status=400){super(code);this.code=code;this.status=status;}}
function need(x,code='INVALID_INPUT',status=400){if(!x)throw new Failure(code,status);}
const int=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
function fields(x,allowed,required=[]){need(plain(x)&&Object.keys(x).every(k=>allowed.includes(k))&&required.every(k=>Object.hasOwn(x,k)));}
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const pid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{12}$/.test(x);
function canonical(x){if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';if(plain(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';return JSON.stringify(x);}
const hash=x=>crypto.createHash('sha256').update(typeof x==='string'?x:canonical(x)).digest('hex');
const uuid=()=>crypto.randomUUID();
const iso=x=>new Date(x).toISOString();
const sec=x=>Math.floor(x/1000);
const k=(table,pk,sk)=>({table,pk,sk});
const u=(p,sk)=>k('users','USER#'+p,sk);
const data=x=>x?.data;
const put=(key,old,d)=>({kind:'put',...key,expected:old?.version??null,item:{pk:key.pk,sk:key.sk,version:(old?.version??0)+1,data:d}});
const check=(key,old)=>({kind:'check',...key,expected:old?.version??null});
const del=(key,old)=>({kind:'delete',...key,expected:old?.version??null});
async function retry(fn){for(let i=0;;i++){try{return await fn();}catch(e){if(e.code!=='CAS_CONFLICT'||i>=3)throw e;await new Promise(r=>setTimeout(r,10*(i+1)));}}}
function operation(old,fp){need(old.data.fingerprint===fp,'IDEMPOTENCY_CONFLICT',409);return old.data.result;}
function decode64(x,max){need(typeof x==='string'&&x.length<=max&&/^[A-Za-z0-9_-]+$/.test(x));const b=Buffer.from(x,'base64url');need(b.toString('base64url')===x);return b;}
function publicKey(j){fields(j,['kty','crv','x','y'],['kty','crv','x','y']);need(j.kty==='EC'&&j.crv==='P-256'&&decode64(j.x,43).length===32&&decode64(j.y,43).length===32);try{crypto.createPublicKey({key:j,format:'jwk'});}catch{throw new Failure('INVALID_KEY');}return {kty:j.kty,crv:j.crv,x:j.x,y:j.y};}
function verify(j,message,sig){try{return crypto.verify('sha256',decode64(message,2048),{key:crypto.createPublicKey({key:publicKey(j),format:'jwk'}),dsaEncoding:'der'},decode64(sig,128));}catch{return false;}}
function challenge(purpose,context,now){const challengeId=uuid();return {challengeId,purpose,context,signingPayload:Buffer.from(canonical({v:'OSO-V1',purpose,challengeId,contextHash:hash(context),nonce:crypto.randomBytes(32).toString('base64url')})).toString('base64url'),expiresAt:sec(now)+300,used:false};}
const icons=new Set('default triangle orbit star hexagon dog cat rabbit fox bear panda koala tiger lion wolf penguin owl frog hamster monkey raccoon cow pig elephant otter'.split(' '));
function name(x){need(typeof x==='string');const n=x.trim();need(Array.from(n).length>=1&&Array.from(n).length<=20&&!/[\p{Cc}\p{Cf}<>]/u.test(n));return n;}
function icon(x){need(icons.has(x));return x;}
const sameVersion=(a,b)=>a?.version===b?.version;
module.exports={Failure,need,int,plain,fields,id,pid,hash,uuid,iso,sec,k,u,data,put,check,del,retry,operation,publicKey,verify,challenge,name,icon,sameVersion};
