module.exports.handler = async (event) => {
  const request=event.request || {};
  const source=event.triggerSource;
  if(source==='DefineAuthChallenge_Authentication') {
    event.response=defineResult(request.session,request.userNotFound);
    return event;
  }
  const sub=request.userAttributes?.sub;
  if(source==='CreateAuthChallenge_Authentication') {
    const u=!request.userNotFound && isId(sub) ? await get(userPk(sub)) : null;
    const c=makeChallenge('COGNITO',isId(sub)?sub:'decoy',active(u)?u.generation:0);
    if(active(u)) await storeChallenge(c);
    event.response={publicChallengeParameters:{id:c.id,message:c.message},privateChallengeParameters:{id:c.id},challengeMetadata:'OSO_AUTH_POC_V1'};
    return event;
  }
  if(source==='VerifyAuthChallengeResponse_Authentication') {
    event.response={answerCorrect:false};
    const id=request.privateChallengeParameters?.id;
    if(request.userNotFound || !isId(sub)||!isId(id)) return event;
    const [u,c]=await Promise.all([get(userPk(sub)),get(challengePk(id))]);
    if(!challengeMatches(c,'COGNITO',sub,u)||!verifySignature(u.publicJwk,c.message,request.challengeAnswer))return event;
    event.response.answerCorrect=await transact([checkUser(sub,u),consume(c)]);
    return event;
  }
  throw Error('unexpected trigger');
};
