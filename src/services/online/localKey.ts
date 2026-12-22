// Only imported for the loopback developer browser. No private key material is exported.
import type { SigningKey } from './signingKey';
export type { SigningKey } from './signingKey';
export const encode64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export function decode64(value:string):Uint8Array<ArrayBuffer>{
 if(!/^[A-Za-z0-9_-]{1,2048}$/.test(value))throw Error('INVALID_SIGNING_PAYLOAD');
 const bytes=Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
 if(encode64(bytes)!==value)throw Error('INVALID_SIGNING_PAYLOAD');return bytes;
}
export function derSignature(raw:Uint8Array):Uint8Array{
 if(raw.length!==64)throw Error('INVALID_SIGNATURE_FORMAT');
 const part=(v:Uint8Array)=>{let i=0;while(i<v.length-1&&v[i]===0)i++;const n=v.slice(i);return n[0]&128?[2,n.length+1,0,...n]:[2,n.length,...n];};
 const parts=[...part(raw.slice(0,32)),...part(raw.slice(32))];return Uint8Array.from([48,parts.length,...parts]);
}
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{const r=indexedDB.open('oso-local-keys-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('keys');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('KEY_STORE_UNAVAILABLE'));r.onblocked=()=>reject(Error('KEY_STORE_BLOCKED'));});
}
function read(db:IDBDatabase,id:string):Promise<CryptoKeyPair|undefined>{
 return new Promise((resolve,reject)=>{const r=db.transaction('keys','readonly').objectStore('keys').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('KEY_READ_FAILED'));});
}
function write(db:IDBDatabase,id:string,key:CryptoKeyPair):Promise<void>{
 return new Promise((resolve,reject)=>{const tx=db.transaction('keys','readwrite');tx.objectStore('keys').add(key,id);tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(Error('KEY_SAVE_FAILED'));});
}
export async function getLocalKey(id:string,allowCreate:boolean):Promise<SigningKey>{
 if(window.location.origin!=='http://127.0.0.1:5173'||!window.isSecureContext)throw Error('LOCAL_KEY_FORBIDDEN');
 const db=await openDb();
 try{
  let pair=await read(db,id);
  if(!pair){if(!allowCreate)throw Error('LOCAL_KEY_MISSING');pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);await write(db,id,pair);}
  if(pair.privateKey.extractable||pair.privateKey.algorithm.name!=='ECDSA')throw Error('INVALID_LOCAL_KEY');
  const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);
  if(jwk.kty!=='EC'||jwk.crv!=='P-256'||!jwk.x||!jwk.y)throw Error('INVALID_LOCAL_KEY');
  const privateKey=pair.privateKey;
  return {publicKey:{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y},async sign(payload){const raw=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,decode64(payload));return encode64(derSignature(new Uint8Array(raw)));}};
 }finally{db.close();}
}
export function localPlayerId():string{
 const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
 return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>chars[n&63]).join('');
}
