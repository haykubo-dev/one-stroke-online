'use strict';
// Local identity adapter. Software-key proof is still required. Never deployed in Lambda assets.
const crypto=require('node:crypto');
const {createTrigger}=require('../src/cognito.cjs');
const {need,fields,id,sec,uuid,Failure}=require('../src/core.cjs');
const {limit}=require('../src/rate.cjs');
const config=Object.freeze({issuer:'urn:oso:local-development-only',clientId:'oso-local-dev'});
function createLocalAuth(db,clock=Date.now){
 // Per-process signing key: restart invalidates prior local tokens; never access AWS or persist a key.
 const key=crypto.randomBytes(32),pending=new Map(),trigger=createTrigger(db,clock);
 const sign=x=>crypto.createHmac('sha256',key).update(x).digest('base64url');
 const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const decode=x=>JSON.parse(Buffer.from(x,'base64url').toString('utf8'));
 function token(sub){
  const t=sec(clock()),claims={iss:config.issuer,client_id:config.clientId,token_use:'access',sub,origin_jti:uuid(),jti:uuid(),iat:t,exp:t+3600};
  const payload=b64({alg:'HS256',typ:'JWT'})+'.'+b64(claims);
  return {accessToken:payload+'.'+sign(payload),expiresIn:3600};
 }
 function verify(header){
  if(typeof header!=='string'||!/^Bearer [A-Za-z0-9_.-]+$/.test(header)||header.length>4096)return null;
  try{
   const pieces=header.slice(7).split('.');if(pieces.length!==3)return null;
   const [a,b,c]=pieces,expected=sign(a+'.'+b),actual=Buffer.from(c),want=Buffer.from(expected);
   if(actual.length!==want.length||!crypto.timingSafeEqual(actual,want))return null;
   const h=decode(a),claims=decode(b);
   if(h.alg!=='HS256'||h.typ!=='JWT'||claims.iss!==config.issuer||claims.client_id!==config.clientId||claims.token_use!=='access'||!Number.isSafeInteger(claims.exp)||claims.exp<=sec(clock()))return null;
   return claims;
  }catch{return null;}
 }
 async function challenge(body,source){
  fields(body,['username'],['username']);need(id(body.username));
  await limit(db,'LOCAL_AUTH_CHALLENGE',source,clock(),300,30);
  const now=clock();
  for(const [s,v] of pending)if(v.expiresAt<=now)pending.delete(s);
  need(pending.size<256,'LOCAL_AUTH_LIMIT',429);
  const sub=db.findSubject(body.username),request={userNotFound:!sub,userAttributes:sub?{sub}:{}};
  const response=await trigger({triggerSource:'CreateAuthChallenge_Authentication',request});
  const sessionId=uuid(),challengeId=response.response.privateChallengeParameters.id;
  pending.set(sessionId,{request,challengeId,expiresAt:now+300000});
  return {sessionId,challengeId,signingPayload:response.response.publicChallengeParameters.message};
 }
 async function respond(body,source){
  fields(body,['sessionId','signature'],['sessionId','signature']);need(id(body.sessionId)&&typeof body.signature==='string'&&body.signature.length<=128);
  await limit(db,'LOCAL_AUTH_RESPONSE',source,clock(),300,30);
  const s=pending.get(body.sessionId);pending.delete(body.sessionId);
  need(s&&s.expiresAt>clock(),'INVALID_PROOF',403);
  const result=await trigger({triggerSource:'VerifyAuthChallengeResponse_Authentication',request:{...s.request,privateChallengeParameters:{id:s.challengeId},challengeAnswer:body.signature}});
  if(!result.response.answerCorrect)throw new Failure('INVALID_PROOF',403);
  return token(s.request.userAttributes.sub);
 }
 return {config,identity:{ensureGuest:async username=>db.ensureGuest(username)},challenge,respond,verify};
}
module.exports={createLocalAuth};
