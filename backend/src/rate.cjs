'use strict';
const crypto=require('node:crypto');
const {need,k,data,put,retry,sec}=require('./core.cjs');
// Short-lived counters, never store source IP. Secret rotates per window.
async function limit(db,scope,subject,now,seconds,max){
 need(typeof subject==='string'&&subject.length>0&&subject.length<=256,'INVALID_SOURCE',400);
 const bucket=Math.floor(sec(now)/seconds), exp=(bucket+2)*seconds;
 const saltKey=k('users','RATE#'+scope+'#'+bucket,'SALT');
 const salt=await retry(async()=>{let r=await db.get(saltKey);if(!r){await db.transact([put(saltKey,null,{secret:crypto.randomBytes(32).toString('hex'),expiresAt:exp})]);r=await db.get(saltKey);}return data(r).secret;});
 const digest=crypto.createHmac('sha256',salt).update(subject).digest('hex');
 const key=k('users','RATE#'+scope+'#'+bucket,'COUNT#'+digest);
 await retry(async()=>{const old=await db.get(key),count=data(old)?.count??0;need(count<max,'RATE_LIMITED',429);await db.transact([put(key,old,{count:count+1,expiresAt:exp})]);});
}
module.exports={limit};
