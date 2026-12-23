'use strict';
const crypto=require('node:crypto');
const {need,pid,int}=require('./core.cjs');
// Protected independent destination, not a partition of the recoverable USER table.
// store.put must be durable, monotonic and enforce retention/physical cleanup independently.
function createDeletionExclusion({environment,key,store}){
 need(['dev','prod'].includes(environment)&&Buffer.isBuffer(key)&&key.length>=32&&typeof store?.put==='function'&&typeof store?.get==='function','DELETION_EXCLUSION_CONFIG_REQUIRED',503);
 const digest=playerId=>{need(pid(playerId));return crypto.createHmac('sha256',key).update('oso:deletion:v1:'+environment+':'+playerId).digest('hex');};
 return {
  async record(playerId,expiresAt){need(int(expiresAt)&&expiresAt>0);await store.put(digest(playerId),{expiresAt});},
  async contains(playerId,nowSeconds){need(int(nowSeconds));const record=await store.get(digest(playerId));return !!record&&record.expiresAt>nowSeconds;}
 };
}
module.exports={createDeletionExclusion};
