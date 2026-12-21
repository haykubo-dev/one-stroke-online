const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {verifySignature,makeChallenge,challengeMatches,defineResult,validClaims,sessionCurrent}=require('../../backend/poc/auth/common.cjs');
const pair=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const other=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const user={state:'ACTIVE',generation:1,publicJwk:JSON.stringify(pair.publicKey.export({format:'jwk'}))};
const sign=(key,msg)=>crypto.sign('sha256',Buffer.from(msg,'base64url'),{key,dsaEncoding:'der'}).toString('base64url');
test('P-256 DER/base64url exact bytes, tamper, wrong key, noncanonical base64',()=>{
  const a=makeChallenge('COGNITO','sub',1), b=makeChallenge('COGNITO','sub',1);
  const sig=sign(pair.privateKey,a.message);
  assert.ok(verifySignature(user.publicJwk,a.message,sig));
  assert.equal(verifySignature(user.publicJwk,b.message,sig),false);
  assert.equal(verifySignature(user.publicJwk,a.message,sign(other.privateKey,a.message)),false);
  assert.equal(verifySignature(user.publicJwk,a.message,sig+'='),false);
  assert.equal(verifySignature(JSON.stringify(pair.privateKey.export({format:'jwk'})),a.message,sig),false);
});
test('challenge expires and generation/purpose/subject/used are checked',()=>{
 const c=makeChallenge('COGNITO','sub',1);
 assert.ok(challengeMatches(c,'COGNITO','sub',user,c.expires-1));
 assert.equal(challengeMatches(c,'COGNITO','sub',user,c.expires),false);
 assert.equal(challengeMatches({...c,used:1},'COGNITO','sub',user),false);
 assert.equal(challengeMatches(c,'BIND','sub',user),false);
 assert.equal(challengeMatches(c,'COGNITO','other',user),false);
 assert.equal(challengeMatches(c,'COGNITO','sub',{...user,generation:2}),false);
});
test('Define only issues on one successful custom challenge of existing user',()=>{
 assert.equal(defineResult([],false).challengeName,'CUSTOM_CHALLENGE');
 for(const [s,notFound] of [[[{challengeName:'SRP_A',challengeResult:true}],false],[[{challengeName:'CUSTOM_CHALLENGE',challengeResult:false}],false],[[{challengeName:'CUSTOM_CHALLENGE',challengeResult:true}],true]])assert.equal(defineResult(s,notFound).issueTokens,false);
 assert.equal(defineResult([{challengeName:'CUSTOM_CHALLENGE',challengeResult:true}],false).issueTokens,true);
});
test('verified access claims only, current generation session only',()=>{
 const c={sub:'sub',jti:'jti',origin_jti:'origin',exp:200,client_id:'client',iss:'issuer',token_use:'access'};
 assert.ok(validClaims(c,'client','issuer',100));
 for(const o of [{token_use:'id'},{client_id:'bad'},{origin_jti:undefined},{exp:100},{iss:'bad'}])assert.equal(validClaims({...c,...o},'client','issuer',100),false);
 assert.ok(sessionCurrent({generation:1,expires:200},user,100));
 assert.equal(sessionCurrent({generation:1,expires:200},{...user,generation:2},100),false);
 assert.equal(sessionCurrent({generation:1,expires:100},user,100),false);
});
