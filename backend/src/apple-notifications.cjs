'use strict';
const {Failure,fields,need}=require('./core.cjs');
const {notification,jws}=require('./purchases.cjs');
function createNotificationHandler(db,verifier,clock=Date.now,options={}){
 return async event=>{
  try{
   need(event.routeKey==='POST /integrations/apple/store-notifications'&&!event.isBase64Encoded&&typeof event.body==='string'&&Buffer.byteLength(event.body)<=128*1024,'INVALID_BODY');
   const headers=Object.fromEntries(Object.entries(event.headers??{}).map(([k,v])=>[k.toLowerCase(),v]));
   need(/^application\/json(?:\s*;|$)/i.test(headers['content-type']??''),'INVALID_CONTENT_TYPE');
   let body;try{body=JSON.parse(event.body);}catch{throw new Failure('INVALID_JSON');}
   fields(body,['signedPayload'],['signedPayload']);need(typeof body.signedPayload==='string'&&body.signedPayload.length<=120000&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.signedPayload));
   const decoded=await verifier.notification(body.signedPayload);
   if(['REFUND','REFUND_REVERSED','REVOKE'].includes(decoded.notificationType))need(jws(decoded.signedTransaction),'APPLE_TRANSACTION_REQUIRED',503);
   await notification(db,decoded,verifier,clock(),options);return {statusCode:200,body:''};
  }catch(e){const status=e instanceof Failure?e.status:503;console.error(JSON.stringify({event:'apple_notification_error',code:e instanceof Failure?e.code:'DEPENDENCY_ERROR'}));return {statusCode:status,body:''};}
 };
}
let handler;
exports.handler=event=>{if(!handler)handler=createNotificationHandler(require('./store.cjs').awsStore(),require('./apple-verifier.cjs').createAppleVerifier(),Date.now,{indexedAccounts:process.env.ACCOUNT_PURCHASE_INDEX_ENABLED==='true'});return handler(event);};
exports.createNotificationHandler=createNotificationHandler;
