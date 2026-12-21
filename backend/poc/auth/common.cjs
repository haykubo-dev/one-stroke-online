// Technical PoC only. No production user data, registration API or purchases.
const crypto = require('node:crypto');
let ddb;
const sdk = () => require('@aws-sdk/client-dynamodb');
const client = () => ddb ??= new (sdk().DynamoDBClient)({});
const table = () => process.env.TABLE_NAME;
const now = () => Math.floor(Date.now() / 1000);
const av = (o) => Object.fromEntries(Object.entries(o).map(([k,v]) => [k, typeof v === 'number' ? {N:String(v)} : {S:String(v)}]));
const unav = (o) => o && Object.fromEntries(Object.entries(o).map(([k,v]) => [k, 'N' in v ? Number(v.N) : v.S]));
const get = async (pk) => unav((await client().send(new (sdk().GetItemCommand)({TableName:table(), Key:av({pk}), ConsistentRead:true}))).Item);
const userPk = (sub) => 'u#'+sub;
const sessPk = (sub,origin) => 's#'+sub+'#'+origin;
const challengePk = (id) => 'c#'+id;
const isId = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x);
const active = u => u && u.state === 'ACTIVE' && Number.isSafeInteger(u.generation) && u.generation > 0 && typeof u.publicJwk === 'string';
function decode64(s, max=1024) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s) || s.length > max) throw Error('invalid encoding');
  const b = Buffer.from(s,'base64url');
  if (b.toString('base64url') !== s) throw Error('noncanonical encoding');
  return b;
}
function verifySignature(publicJwk, message, signature) {
  try {
    const j = JSON.parse(publicJwk);
    if (j.kty !== 'EC' || j.crv !== 'P-256' || Object.hasOwn(j,'d') || decode64(j.x,43).length !== 32 || decode64(j.y,43).length !== 32) return false;
    const p = crypto.createPublicKey({key:{kty:'EC',crv:'P-256',x:j.x,y:j.y},format:'jwk'});
    const sig = decode64(signature,128);
    return crypto.verify('sha256', decode64(message,512), {key:p,dsaEncoding:'der'},sig);
  } catch { return false; }
}
function makeChallenge(purpose, sub, generation, extra={}) {
  const id = crypto.randomUUID();
  const message = Buffer.from('OSO-AUTH-POC-v1\n'+purpose+'\n'+id+'\n'+crypto.randomBytes(32).toString('base64url'),'utf8').toString('base64url');
  return {pk:challengePk(id), id, purpose, sub, generation, message, expires:now()+300, ttl:now()+300, used:0,...extra};
}
function challengeMatches(c,purpose,sub,u,at=now()) {
  return Boolean(active(u) && c && c.purpose===purpose && c.sub===sub && c.generation===u.generation && c.expires>at && c.used===0);
}
async function storeChallenge(c) {
  await client().send(new (sdk().PutItemCommand)({TableName:table(), Item:av(c), ConditionExpression:'attribute_not_exists(#pk)',ExpressionAttributeNames:{'#pk':'pk'}}));
}
function checkUser(sub,u) {
  return {ConditionCheck:{TableName:table(),Key:av({pk:userPk(sub)}),ConditionExpression:'#s = :active AND #g = :g AND #j = :j',ExpressionAttributeNames:{'#s':'state','#g':'generation','#j':'publicJwk'},ExpressionAttributeValues:av({':active':'ACTIVE',':g':u.generation,':j':u.publicJwk})}};
}
function consume(c, at=now()) {
  return {Update:{TableName:table(),Key:av({pk:c.pk}),UpdateExpression:'SET #used = :one',ConditionExpression:'#used = :zero AND #exp > :now AND #g = :g AND #sub = :sub AND #p = :p AND #m = :m',ExpressionAttributeNames:{'#used':'used','#exp':'expires','#g':'generation','#sub':'sub','#p':'purpose','#m':'message'},ExpressionAttributeValues:av({':one':1,':zero':0,':now':at,':g':c.generation,':sub':c.sub,':p':c.purpose,':m':c.message})}};
}
async function transact(items) {
  try { await client().send(new (sdk().TransactWriteItemsCommand)({TransactItems:items})); return true; }
  catch(e) { if(e.name==='TransactionCanceledException' || e.name==='ConditionalCheckFailedException')return false; throw e; }
}
function defineResult(session,userNotFound) {
  const s=Array.isArray(session)?session:[];
  if(s.length===0) return {challengeName:'CUSTOM_CHALLENGE',issueTokens:false,failAuthentication:false};
  if(!userNotFound && s.length===1 && s[0].challengeName==='CUSTOM_CHALLENGE' && s[0].challengeResult===true)
    return {issueTokens:true,failAuthentication:false};
  return {issueTokens:false,failAuthentication:true};
}
function validClaims(c, client, issuer, at=now()) {
  return Boolean(c && c.token_use==='access' && c.client_id===client && c.iss===issuer && isId(c.sub) && isId(c.origin_jti) && isId(c.jti) && Number.isFinite(Number(c.exp)) && Number(c.exp)>at);
}
function sessionCurrent(s,u,at=now()) { return Boolean(active(u)&&s&&s.generation===u.generation&&s.expires>at); }
module.exports = {verifySignature,makeChallenge,challengeMatches,defineResult,validClaims,sessionCurrent,decode64};
