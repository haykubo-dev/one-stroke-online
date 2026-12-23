'use strict';
const {routes}=require('./contract.cjs');
const {Failure,need,id}=require('./core.cjs');
const {awsStore}=require('./store.cjs');
const A=require('./auth.cjs'),U=require('./users.cjs'),R=require('./ranking.cjs');
const {limit}=require('./rate.cjs');
const manifest=new Map(Object.entries(require('./stage-manifest.json')));
function createHandler({db,identity,config,clock=Date.now,stageManifest=manifest,rate=limit,competition=null,economy=false,purchases=null,ads=false,adConfig=null,accounts=null,accountChallenges=null,tombstones=null}){
 return async event=>{
  const requestId=typeof event.requestContext?.requestId==='string'?event.requestContext.requestId:'unknown';
  const now=clock();
  const reply=(status,code,data=null)=>({statusCode:status,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({result:{status:status<400?'SUCCESS':status<500?'APPLICATION_ERROR':'SYSTEM_ERROR',code,requestId},messages:status<400?[]:[{code,text:null,params:{}}],data})});
  try{
   const r=routes.find(x=>x.key===event.routeKey);need(r,'NOT_FOUND',404);need(r.enabled||(competition&&r.id>=18&&r.id<=22)||(economy&&r.id===24)||(purchases&&r.id===23)||(accounts&&r.id>=5&&r.id<=11),'FEATURE_NOT_ENABLED',503);
   let body;
   const headers=Object.fromEntries(Object.entries(event.headers??{}).map(([k,v])=>[k.toLowerCase(),v]));
   if(['POST','PUT','PATCH'].includes(r.method)){
    need(!event.isBase64Encoded&&typeof event.body==='string'&&Buffer.byteLength(event.body)<=(r.id===20?512:r.id===14?256:32)*1024,'INVALID_BODY');
    need(/^application\/json(?:\s*;|$)/i.test(headers['content-type']??''),'INVALID_CONTENT_TYPE');
    try{body=JSON.parse(event.body);}catch{throw new Failure('INVALID_JSON');}
   }else need(!event.body,'INVALID_BODY');
   const op=headers['idempotency-key'];
   if([2,5,6,9,10,13,14,18,19,20,23,24].includes(r.id))need(id(op),'IDEMPOTENCY_KEY_REQUIRED');
   if(r.auth==='A'){
    await rate(db,r.id===1?'GUEST_CHALLENGE':'GUEST_REGISTER',event.requestContext?.http?.sourceIp,now,600,20);
    if(r.id===1)return reply(200,'OK',await A.issueRegistration(db,body,now));
    const registered=await A.register(db,identity,body,op,now,tombstones);return reply(registered.replayed?200:201,'OK',registered.result);
   }
   if(r.auth==='D'||r.auth==='E'){
    await rate(db,'ACCOUNT_PUBLIC',event.requestContext?.http?.sourceIp,now,300,30);
    if(r.id===7)return reply(200,'OK',await accounts.start(body,now));
    if(r.id===8)return reply(200,'OK',await accounts.verifyTransfer(body,now));
    if(r.id===9){const x=await accounts.complete(body,op,now);return reply(x.transferStatus==='PROCESSING'?202:200,x.transferStatus==='PROCESSING'?'ACCEPTED':'OK',x);}
    return reply(200,'OK',await accounts.status(event.pathParameters?.id,headers,now));
   }
   const ctx=await A.authorize(db,event.requestContext?.authorizer?.jwt?.claims,config,now,r.auth==='C');
   if([5,6,10].includes(r.id))await rate(db,'ACCOUNT_WRITE',ctx.playerId,now,300,15);
   if([3,4].includes(r.id))await rate(db,'BIND',ctx.playerId,now,300,20);
   if(r.id===13)await rate(db,'PROFILE',ctx.playerId,now,60,6);
   if(r.id===23)await rate(db,'PURCHASE',ctx.playerId,now,60,10);
   if(r.id===24)await rate(db,'REDEMPTION',ctx.playerId,now,60,10);
   if(r.id===14)await rate(db,'SYNC',ctx.playerId,now,60,6);
   if(competition&&r.id>=16&&r.id<=22){
    if(r.id>=18&&r.id<=20)await rate(db,'RANKING_WRITE',ctx.playerId,now,60,30);
    else if(r.id===21||r.id===22)await rate(db,'RANKING_READ',ctx.playerId,now,60,60);
    const acceptedAt=event.requestContext?.timeEpoch;
    need(Number.isSafeInteger(acceptedAt)&&acceptedAt<=now&&now-acceptedAt<=20000,'INVALID_ACCEPTANCE_TIME');
    return reply(200,'OK',await competition.handle(r.id,ctx,event.pathParameters,event.queryStringParameters,body,op,now,acceptedAt));
   }
   let result;
   switch(r.id){
    case 3:if((accounts||accountChallenges)&&body?.purpose!=='SESSION_BIND'){result=await (accounts?accounts.issue:accountChallenges)(ctx,body,now);break;}result=await A.issueBind(db,ctx,body,now);break;
    case 5:result=await accounts.link(ctx,body,op,headers,now);break;
    case 6:{const x=await accounts.unlink(ctx,op,headers,now);return reply(x.appleLinkStatus==='UNLINKING'?202:200,x.appleLinkStatus==='UNLINKING'?'ACCEPTED':'OK',x);}
    case 10:return reply(202,'ACCEPTED',await accounts.requestDeletion(ctx,body,op,headers,now));
    case 4:result=await A.bind(db,ctx,body,now);break;
    case 12:result=await U.snapshot(db,ctx);result.adConfig=adConfig??{version:1,interstitialEnabled:ads,rewardedEnabled:ads,firstUseGraceSeconds:600,interstitialMinIntervalSeconds:300,rewardedCooldownSeconds:900,rewardedStamina:1,bannerEnabled:false};break;
    case 13:result=await U.profile(db,ctx,body,op,now);break;
    case 14:result=await U.sync(db,ctx,body,op,stageManifest,now);break;
    case 15:result=await U.snapshot(db,ctx,true);break;
    case 16:result=await R.current(db,ctx,now);break;
    case 17:result=await R.details(db,ctx,event.pathParameters?.id,now);break;
    case 23:result=await require('./purchases.cjs').purchase(db,ctx,op,body,now,purchases);break;
    case 24:result=await require('./ledger.cjs').redeem(db,ctx,op,body,now);break;
    default:throw new Failure('FEATURE_NOT_ENABLED',503);
   }
   return reply(200,'OK',result);
  }catch(e){
   if(e instanceof Failure)return reply(e.status,e.code);
   // Do not log bodies, token values, signatures, signed URLs, AWS exception text or stack.
   console.error(JSON.stringify({event:'api_error',requestId,code:'DEPENDENCY_ERROR'}));
   return reply(503,'DEPENDENCY_ERROR');
  }
 };
}
let handler;
exports.handler=event=>{
 if(!handler){
  if(process.env.ENVIRONMENT!=='dev')throw Error('DEV ONLY');
  const db=awsStore(),{CognitoIdentityProviderClient}=require('@aws-sdk/client-cognito-identity-provider');
  const competition=process.env.RANKING_DEV_ENABLED==='true'?require('./ranking-cloud.cjs').createCloudCompetition(db,require('./ranking-packs.cjs').awsPacks(db)):null;
  const purchases=process.env.PURCHASE_DEV_ENABLED==='true'?require('./apple-verifier.cjs').createAppleVerifier():null;
  const accountChallenges=process.env.ACCOUNT_CHALLENGES_ENABLED==='true'?(ctx,b,now)=>require('./accounts.cjs').issueAccountChallenge(db,ctx,b,now):null;
  const tombstones=process.env.ACCOUNT_DEV_ENABLED==='true'&&process.env.DELETION_EXCLUSION_TABLE?require('./account-runtime.cjs').awsTombstones():null;
  handler=createHandler({db,competition,purchases,accountChallenges,tombstones,ads:process.env.ADS_DEV_ENABLED==='true',economy:process.env.ECONOMY_DEV_ENABLED==='true',identity:A.makeIdentity(new CognitoIdentityProviderClient({maxAttempts:3}),process.env.POOL_ID),config:{issuer:process.env.ISSUER,clientId:process.env.CLIENT_ID}});
 }
 return handler(event);
};
exports.createHandler=createHandler;
