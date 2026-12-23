'use strict';
// Separate from App Store purchase notifications. Only verified signed Apple auth events reach domain code.
const {Failure,need,fields}=require('./core.cjs');
function createAppleAuthNotificationHandler(accounts,clock=Date.now){
 return async event=>{
  const result=(status,code)=>({statusCode:status,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({code})});
  try{
   need(!event.isBase64Encoded&&typeof event.body==='string'&&Buffer.byteLength(event.body)<=32768,'INVALID_BODY');
   const headers=Object.fromEntries(Object.entries(event.headers??{}).map(([key,value])=>[key.toLowerCase(),value]));
   need(/^application\/json(?:\s*;|$)/i.test(headers['content-type']??''),'INVALID_CONTENT_TYPE');
   let body;try{body=JSON.parse(event.body);}catch{throw new Failure('INVALID_JSON');}
   fields(body,['payload'],['payload']);need(typeof body.payload==='string'&&body.payload.length<=20000);
   await accounts.notify(body.payload,clock());return result(200,'OK');
  }catch(e){if(e instanceof Failure)return result(e.status,e.code);return result(503,'DEPENDENCY_ERROR');}
 };
}
module.exports={createAppleAuthNotificationHandler};
let handler;
exports.handler=async event=>{
 if(!handler){
  const db=require('./store.cjs').awsStore();
  // Notification operation never invokes identity, token decryption or exclusion secrets.
  handler=createAppleAuthNotificationHandler(require('./account-runtime.cjs').awsAccounts(db,{}));
 }
 return handler(event);
};
