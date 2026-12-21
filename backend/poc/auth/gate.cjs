// API Gateway JWT authorizer is required. Never trust a client-supplied claims object.
const reply=(statusCode,body={})=>({statusCode,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify(body)});
const denied=()=>reply(403,{error:'forbidden'});
module.exports.handler=async (event) => {
  const c=event.requestContext?.authorizer?.jwt?.claims;
  if(!validClaims(c,process.env.CLIENT_ID,process.env.ISSUER))return denied();
  const u=await get(userPk(c.sub));
  if(!active(u))return denied();
  const key=sessPk(c.sub,c.origin_jti);
  const s=await get(key);
  const route=event.routeKey;
  if(route==='GET /poc/protected') return sessionCurrent(s,u)?reply(200,{ok:true}):denied();
  if(s && !sessionCurrent(s,u))return denied(); // never rebind an existing old lineage
  if(route==='POST /poc/session/challenge') {
    const ch=makeChallenge('BIND',c.sub,u.generation,{origin:c.origin_jti,jti:c.jti});
    await storeChallenge(ch);
    return reply(200,{id:ch.id,message:ch.message});
  }
  if(route!=='POST /poc/session/bind')return reply(404);
  if(event.isBase64Encoded || typeof event.body!=='string' || event.body.length>1024)return reply(400);
  let body;try{body=JSON.parse(event.body);}catch{return reply(400);}
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!=='id,signature'||!isId(body.id))return reply(400);
  const ch=await get(challengePk(body.id));
  if(!challengeMatches(ch,'BIND',c.sub,u)||ch.origin!==c.origin_jti||ch.jti!==c.jti||!verifySignature(u.publicJwk,ch.message,body.signature))return denied();
  // Session lifetime is bounded; a lineage is immutable across device generations.
  // No TTL on session records in this short-lived PoC: do not permit rebind after expiry.
  const session={pk:key,generation:u.generation,expires:now()+30*86400};
  const write=s
    ? {ConditionCheck:{TableName:table(),Key:av({pk:key}),ConditionExpression:'#g = :g AND #exp > :now',ExpressionAttributeNames:{'#g':'generation','#exp':'expires'},ExpressionAttributeValues:av({':g':u.generation,':now':now()})}}
    : {Put:{TableName:table(),Item:av(session),ConditionExpression:'attribute_not_exists(#pk)',ExpressionAttributeNames:{'#pk':'pk'}}};
  return await transact([checkUser(c.sub,u),consume(ch),write])?reply(200,{ok:true}):denied();
};
