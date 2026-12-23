'use strict';
const {awsStore}=require('./store.cjs');
const {Failure,need,id,data,put,check,u,challenge,verify,sec}=require('./core.cjs');
const {subject,chKey}=require('./auth.cjs');
const {challengeRef}=require('./account-refs.cjs');
function createTrigger(db,clock=Date.now){
 return async event=>{
  const request=event.request||{}, source=event.triggerSource, sessions=request.session||[], now=clock();
  if(source==='DefineAuthChallenge_Authentication'){
   event.response=sessions.length===0?{challengeName:'CUSTOM_CHALLENGE',issueTokens:false,failAuthentication:false}:!request.userNotFound&&sessions.length===1&&sessions[0].challengeName==='CUSTOM_CHALLENGE'&&sessions[0].challengeResult===true?{issueTokens:true,failAuthentication:false}:{issueTokens:false,failAuthentication:true};
   return event;
  }
  const sub=request.userAttributes?.sub;
  let ctx;
  if(!request.userNotFound&&id(sub)){try{ctx=await subject(db,sub);}catch(e){if(!(e instanceof Failure)||e.status!==403)throw e;}}
  if(source==='CreateAuthChallenge_Authentication'){
   const c=challenge('COGNITO',{sub:ctx?sub:'decoy',generation:ctx?.deviceGeneration??0},now);
   if(ctx)await db.transact([check(u(ctx.playerId,'AUTH'),ctx.auth),put(chKey(c.challengeId),null,c),challengeRef(ctx.playerId,c.challengeId)]);
   event.response={publicChallengeParameters:{id:c.challengeId,message:c.signingPayload},privateChallengeParameters:{id:c.challengeId},challengeMetadata:'OSO_AUTH_V1'};return event;
  }
  if(source==='VerifyAuthChallengeResponse_Authentication'){
   event.response={answerCorrect:false};const cid=request.privateChallengeParameters?.id;if(!ctx||!id(cid))return event;
   const key=chKey(cid),row=await db.get(key),c=data(row);
   if(!c||c.purpose!=='COGNITO'||c.used||c.expiresAt<=sec(now)||c.context.sub!==sub||c.context.generation!==ctx.deviceGeneration)return event;
   // Consume even on wrong signature: one verification per server-issued challenge.
   const result=verify(data(ctx.auth).publicKey,c.signingPayload,request.challengeAnswer);
   try{await db.transact([check(u(ctx.playerId,'AUTH'),ctx.auth),put(key,row,{...c,used:true})]);event.response.answerCorrect=result;}catch(e){if(e.code!=='CAS_CONFLICT')throw e;}
   return event;
  }
  need(false,'UNEXPECTED_TRIGGER',500);
 };
}
let handler;
exports.handler=event=>(handler??=createTrigger(awsStore()))(event);
exports.createTrigger=createTrigger;
