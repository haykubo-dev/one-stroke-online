// Explicitly run only AFTER the disposable stack and narrowly scoped tester grants exist.
// The SDK uses the named AWS CLI login profile; secrets and tokens remain in memory.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const C=require('@aws-sdk/client-cognito-identity-provider');
const D=require('@aws-sdk/client-dynamodb');
const F=require('@aws-sdk/client-cloudformation');
const S=require('@aws-sdk/client-sts');
const config={region:'ap-northeast-1',maxAttempts:2};
const stackName='oso-auth-poc';
const ci=new C.CognitoIdentityProviderClient(config);
const db=new D.DynamoDBClient(config);
const cf=new F.CloudFormationClient(config);
const sts=new S.STSClient(config);
const av=(o)=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,typeof v==='number'?{N:String(v)}:{S:String(v)}]));
const keypair=()=>crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const sign=(key,msg)=>crypto.sign('sha256',Buffer.from(msg,'base64url'),{key,dsaEncoding:'der'}).toString('base64url');
const claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url').toString('utf8')); // observation only; the API verifies JWT
const step=(label)=>{current=label;console.log('TEST: '+label);};
let current='preflight', user, pool, table, sub, created=false;
function ok(label){console.log('PASS: '+label);}
async function expectDenied(fn, allowed=['NotAuthorizedException']){
  try{const r=await fn();assert.fail('Unexpected success');}
  catch(e){if(!allowed.includes(e.name))throw e;}
}
async function main(){
 if(process.env.AWS_PROFILE!=='oso-dev'||process.env.AWS_ACCESS_KEY_ID||process.env.AWS_SECRET_ACCESS_KEY||process.env.AWS_SESSION_TOKEN)throw Error('Use AWS_PROFILE=oso-dev without environment access keys');
 if(process.argv[2]!=='--run-disposable-poc')throw Error('Explicit --run-disposable-poc required');
 const identity=await sts.send(new S.GetCallerIdentityCommand({}));
 assert.ok(identity.Arn?.endsWith(':user/one-stroke-dev'));
 const {Stacks}=await cf.send(new F.DescribeStacksCommand({StackName:stackName}));
 const stack=Stacks[0];assert.ok(['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(stack.StackStatus));
 assert.ok(stack.Tags.some(x=>x.Key==='Environment'&&x.Value==='auth-poc'));
 const o=Object.fromEntries(stack.Outputs.map(x=>[x.OutputKey,x.OutputValue]));
 pool=o.PoolId;table=o.TableName;const client=o.ClientId,api=o.ApiUrl;
 assert.equal(table,stackName);assert.ok(pool?.startsWith('ap-northeast-1_'));
 assert.ok(/^[a-z0-9]+$/.test(client));assert.ok(/^https:\/\/[a-z0-9]+\.execute-api\.ap-northeast-1\.amazonaws\.com$/.test(api));
 const a=keypair(),b=keypair();
 user='poc-'+crypto.randomUUID();
 const password='Aa9!'+crypto.randomBytes(24).toString('hex');
 step('Create disposable Cognito user; no real user info');
 const createdUser=await ci.send(new C.AdminCreateUserCommand({UserPoolId:pool,Username:user,TemporaryPassword:password,MessageAction:'SUPPRESS'}));
 created=true;
 sub=createdUser.User?.Attributes?.find(x=>x.Name==='sub')?.Value;
 assert.ok(sub);
 await ci.send(new C.AdminSetUserPasswordCommand({UserPoolId:pool,Username:user,Password:password,Permanent:true}));
 async function setDevice(pair,generation){
   await db.send(new D.PutItemCommand({TableName:table,Item:av({pk:'u#'+sub,state:'ACTIVE',generation,publicJwk:JSON.stringify(pair.publicKey.export({format:'jwk'}))}),ConditionExpression:generation===1?'attribute_not_exists(#pk)':'#g = :prev',ExpressionAttributeNames:generation===1?{'#pk':'pk'}:{'#g':'generation'},...(generation===1?{}:{ExpressionAttributeValues:av({':prev':generation-1})})}));
 }
 await setDevice(a,1);
 ok(current);
 async function start(username=user){
   const r=await ci.send(new C.InitiateAuthCommand({ClientId:client,AuthFlow:'CUSTOM_AUTH',AuthParameters:{USERNAME:username}}));
   assert.equal(r.ChallengeName,'CUSTOM_CHALLENGE');assert.ok(r.Session&&r.ChallengeParameters?.message&&r.ChallengeParameters?.id);
   return r;
 }
 async function answer(r,signature,username=user){
   return await ci.send(new C.RespondToAuthChallengeCommand({ClientId:client,ChallengeName:'CUSTOM_CHALLENGE',Session:r.Session,ChallengeResponses:{USERNAME:username,ANSWER:signature}}));
 }
 async function authenticate(pair){
   const r=await start();const resp=await answer(r,sign(pair.privateKey,r.ChallengeParameters.message));
   const token=resp.AuthenticationResult;assert.ok(token?.AccessToken&&token.IdToken&&token.RefreshToken);
   return token;
 }
 async function apiCall(path,token,body){
   const r=await fetch(api+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
   const result=await r.json().catch(()=>({}));return {status:r.status,body:result};
 }
 const denyStatus=({status})=>assert.ok(status===401||status===403);
 const protectedPath='/poc/protected';
 async function issueBind(token){
   const r=await apiCall('/poc/session/challenge',token,{});assert.equal(r.status,200);return r.body;
 }
 async function bind(token,ch,signature){return await apiCall('/poc/session/bind',token,{id:ch.id,signature});}
 step('Nonexistent user cannot authenticate');
 const nonexistent='poc-'+crypto.randomUUID();const decoy=await start(nonexistent);await expectDenied(()=>answer(decoy,sign(a.privateKey,decoy.ChallengeParameters.message),nonexistent));ok(current);
 step('Wrong private key');
 let ch=await start();await expectDenied(()=>answer(ch,sign(b.privateKey,ch.ChallengeParameters.message)));ok(current);
 step('Signature for a different challenge');
 ch=await start();let other=await start();await expectDenied(()=>answer(ch,sign(a.privateKey,other.ChallengeParameters.message)));ok(current);
 step('Server challenge expired (fixture simulates elapsed TTL)');
 ch=await start();
 await db.send(new D.UpdateItemCommand({TableName:table,Key:av({pk:'c#'+ch.ChallengeParameters.id}),UpdateExpression:'SET #exp = :past',ConditionExpression:'#sub = :sub',ExpressionAttributeNames:{'#exp':'expires','#sub':'sub'},ExpressionAttributeValues:av({':past':Math.floor(Date.now()/1000)-1,':sub':sub})}));
 await expectDenied(()=>answer(ch,sign(a.privateKey,ch.ChallengeParameters.message)));ok(current);
 step('Valid custom auth + replay rejection');
 ch=await start();const sig=sign(a.privateKey,ch.ChallengeParameters.message);
 const result=await answer(ch,sig);const t=result.AuthenticationResult;
 assert.ok(t?.AccessToken&&t.IdToken&&t.RefreshToken);await expectDenied(()=>answer(ch,sig));ok(current);
 step('Unbound access and ID token rejected');
 denyStatus(await apiCall(protectedPath,t.AccessToken));denyStatus(await apiCall(protectedPath,t.IdToken));ok(current);
 step('Bind proof with current key, reject replay, protected API accepts');
 let bc=await issueBind(t.AccessToken);
 denyStatus(await bind(t.AccessToken,bc,sign(b.privateKey,bc.message)));
 const bs=sign(a.privateKey,bc.message);
 assert.equal((await bind(t.AccessToken,bc,bs)).status,200);
 denyStatus(await bind(t.AccessToken,bc,bs));
 assert.equal((await apiCall(protectedPath,t.AccessToken)).status,200);
 denyStatus(await apiCall(protectedPath,t.IdToken));ok(current);
 step('Refresh rotation and origin_jti stability; old refresh rejected');
 const fresh=(await ci.send(new C.GetTokensFromRefreshTokenCommand({ClientId:client,RefreshToken:t.RefreshToken}))).AuthenticationResult;
 assert.ok(fresh?.AccessToken&&fresh.RefreshToken);assert.notEqual(fresh.RefreshToken,t.RefreshToken);
 const before=claims(t.AccessToken),after=claims(fresh.AccessToken);
 assert.ok(before.origin_jti&&after.origin_jti);assert.equal(before.origin_jti,after.origin_jti);assert.notEqual(before.jti,after.jti);
 assert.equal((await apiCall(protectedPath,fresh.AccessToken)).status,200);
 await expectDenied(()=>ci.send(new C.GetTokensFromRefreshTokenCommand({ClientId:client,RefreshToken:t.RefreshToken})),['NotAuthorizedException','RefreshTokenReuseException']);ok(current);
 step('Generation switch fixture; old token and old key are denied');
 await setDevice(b,2);
 denyStatus(await apiCall(protectedPath,t.AccessToken));denyStatus(await apiCall(protectedPath,fresh.AccessToken));
 denyStatus(await apiCall('/poc/session/challenge',fresh.AccessToken,{}));
 ch=await start();await expectDenied(()=>answer(ch,sign(a.privateKey,ch.ChallengeParameters.message)));
 // Cognito may still refresh a token; application gate must deny its lineage.
 try{
   const old=(await ci.send(new C.GetTokensFromRefreshTokenCommand({ClientId:client,RefreshToken:fresh.RefreshToken}))).AuthenticationResult;
   assert.ok(old?.AccessToken);denyStatus(await apiCall(protectedPath,old.AccessToken));
 }catch(e){if(!['NotAuthorizedException','RefreshTokenReuseException'].includes(e.name))throw e;}
 const nt=await authenticate(b);assert.notEqual(claims(nt.AccessToken).origin_jti,before.origin_jti);
 bc=await issueBind(nt.AccessToken);
 assert.equal((await bind(nt.AccessToken,bc,sign(b.privateKey,bc.message))).status,200);
 assert.equal((await apiCall(protectedPath,nt.AccessToken)).status,200);
 denyStatus(await apiCall(protectedPath,fresh.AccessToken));ok(current);
 console.log('CLOUD POC PASS (software-generated keys only)');
}
(async()=>{
 try{await main();}
 catch(e){console.error('FAIL: '+current+' ('+(e.name||'Error')+')');process.exitCode=1;}
 finally{
   // Each cleanup is independent; the whole disposable stack still needs deletion.
   if(sub&&table)try{await db.send(new D.DeleteItemCommand({TableName:table,Key:av({pk:'u#'+sub})}));}catch(e){console.error('CLEANUP FAILED: device record ('+e.name+')');process.exitCode=1;}
   if(created&&pool&&user)try{await ci.send(new C.AdminDeleteUserCommand({UserPoolId:pool,Username:user}));}catch(e){console.error('CLEANUP FAILED: test user ('+e.name+')');process.exitCode=1;}
   for(const c of [ci,db,cf,sts]) c.destroy();
 }
})();
