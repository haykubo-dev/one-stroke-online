'use strict';
// Authoritative deletion index: references are created atomically with the owned row.
// No TTL on references before deletion; a target may disappear via its own TTL first.
const {need,k,u,hash,put,check,data}=require('./core.cjs');
const refKey=(p,kind,target)=>u(p,'ERASE#'+kind+'#'+hash(target));
function reference(p,kind,target){return put(refKey(p,kind,target),null,{kind,target});}
async function ensureReference(db,p,kind,target){
 const key=refKey(p,kind,target),row=await db.get(key);
 if(row){need(data(row).kind===kind&&hash(data(row).target)===hash(target),'ERASURE_REFERENCE_CORRUPT',503);return check(key,row);}
 return reference(p,kind,target);
}
const challengeRef=(p,id)=>reference(p,'CHALLENGE',k('users','CHALLENGE#'+id,'STATE'));
const transferRef=(p,id)=>reference(p,'TRANSFER',k('users','TRANSFER#'+id,'STATE'));
const purchaseTokenKey=token=>k("users","PURCHASE_TOKEN#"+hash(token.toLowerCase()),"LINK");
module.exports={purchaseTokenKey,refKey,reference,ensureReference,challengeRef,transferRef};
