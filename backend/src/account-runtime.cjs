'use strict';
// Explicit DEV-only AWS composition. Never loads credentials from client payloads.
const crypto=require('node:crypto');
const {need,sec}=require('./core.cjs');
const {createAccounts}=require('./accounts.cjs');
const {createAccountErasure}=require('./account-erasure.cjs');
const {createKmsVault}=require('./account-vault.cjs');
const {createExchangeJournal}=require('./account-exchange-journal.cjs');
const {createDeletionExclusion}=require('./deletion-exclusion.cjs');
const {createAppleAccountVerifier}=require('./apple-account-verifier.cjs');
const APP='com.onestrokeonline.game';
function createDynamoExclusionStore(client,sdk,table){
 need(typeof table==='string'&&table==='oso-dev-deletion-exclusion','DELETION_EXCLUSION_CONFIG_REQUIRED',503);
 const validate=d=>need(typeof d==='string'&&/^[a-f0-9]{64}$/.test(d),'DELETION_EXCLUSION_CONFIG_REQUIRED',503);
 return {
  async put(d,v){
   validate(d);need(Number.isSafeInteger(v?.expiresAt)&&v.expiresAt>0);
   try{await client.send(new sdk.UpdateItemCommand({TableName:table,Key:{digest:{S:d}},UpdateExpression:'SET #e=:e, #b=:b',ConditionExpression:'attribute_not_exists(#e) OR #e <= :e',ExpressionAttributeNames:{'#e':'expiresAt','#b':'expiryBucket'},ExpressionAttributeValues:{':e':{N:String(v.expiresAt)},':b':{S:'EXPIRY'}}}));}
   catch(e){if(e.name!=='ConditionalCheckFailedException')throw e;}
  },
  // TTL is eventual. Query an expiry-only GSI and conditionally physically delete
  // expired digests. A concurrently extended exclusion must never be removed.
  async purgeExpired(now,{limit=100,maxPages=3,shouldStop=()=>false}={}){
   need(Number.isSafeInteger(now)&&now>=0&&Number.isInteger(limit)&&limit>=1&&limit<=100&&Number.isInteger(maxPages)&&maxPages>=1&&maxPages<=10);
   let cursor,examined=0,deleted=0,pending=false;
   for(let page=0;page<maxPages;page++){
    if(shouldStop()){pending=true;break;}
    const r=await client.send(new sdk.QueryCommand({TableName:table,IndexName:'ExpiresAtIndex',KeyConditionExpression:'#b=:b AND #e<=:n',ExpressionAttributeNames:{'#b':'expiryBucket','#e':'expiresAt'},ExpressionAttributeValues:{':b':{S:'EXPIRY'},':n':{N:String(now)}},ProjectionExpression:'digest, expiresAt',Limit:limit,...(cursor?{ExclusiveStartKey:cursor}:{})}));
    for(const item of r.Items??[]){
     if(shouldStop())return {examined,deleted,pending:true};
     const d=item.digest?.S,e=Number(item.expiresAt?.N);validate(d);need(Number.isSafeInteger(e)&&e<=now,'DELETION_EXCLUSION_CORRUPT',503);examined++;
     try{await client.send(new sdk.DeleteItemCommand({TableName:table,Key:{digest:{S:d}},ConditionExpression:'#e=:e AND #e<=:n',ExpressionAttributeNames:{'#e':'expiresAt'},ExpressionAttributeValues:{':e':{N:String(e)},':n':{N:String(now)}}}));deleted++;}
     catch(error){if(error.name!=='ConditionalCheckFailedException')throw error;}
    }
    cursor=r.LastEvaluatedKey;if(!cursor)return {examined,deleted,pending:false};pending=true;
   }
   return {examined,deleted,pending};
  },
  async get(d){validate(d);const r=await client.send(new sdk.GetItemCommand({TableName:table,Key:{digest:{S:d}},ConsistentRead:true}));if(!r.Item)return null;const expiresAt=Number(r.Item.expiresAt?.N);need(Number.isSafeInteger(expiresAt)&&expiresAt>0,'DELETION_EXCLUSION_CORRUPT',503);return {expiresAt};}
 };
}
function createClientSecret(config,clock=Date.now){
 need(config&&config.clientId===APP&&/^[A-Z0-9]{10}$/.test(config.teamId)&&/^[A-Z0-9]{10}$/.test(config.keyId)&&typeof config.privateKey==='string','APPLE_CONFIG_REQUIRED',503);
 const key=crypto.createPrivateKey(config.privateKey);need(key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails?.namedCurve==='prime256v1','APPLE_CONFIG_REQUIRED',503);
 const iat=sec(clock()),b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const msg=b64({alg:'ES256',kid:config.keyId})+'.'+b64({iss:config.teamId,iat,exp:iat+300,aud:'https://appleid.apple.com',sub:config.clientId});
 return msg+'.'+crypto.sign('sha256',Buffer.from(msg),{key,dsaEncoding:'ieee-p1363'}).toString('base64url');
}
function secretReader(){
 const SDK=require('@aws-sdk/client-secrets-manager'),client=new SDK.SecretsManagerClient({maxAttempts:3});
 return async(arn,prefix)=>{
  need(typeof arn==='string'&&new RegExp('^arn:aws:secretsmanager:ap-northeast-1:\\d{12}:secret:'+prefix+'-[A-Za-z0-9]{6}$').test(arn),'ACCOUNT_SECRET_CONFIG_REQUIRED',503);
  const r=await client.send(new SDK.GetSecretValueCommand({SecretId:arn}));need(typeof r.SecretString==='string','ACCOUNT_SECRET_CONFIG_REQUIRED',503);
  return JSON.parse(r.SecretString);
 };
}
function assertDev(){need(process.env.ENVIRONMENT==='dev'&&process.env.ACCOUNT_DEV_ENABLED==='true','FEATURE_NOT_ENABLED',503);}
function awsTombstones(){
 assertDev();
 const D=require('@aws-sdk/client-dynamodb'),store=createDynamoExclusionStore(new D.DynamoDBClient({maxAttempts:3}),D,process.env.DELETION_EXCLUSION_TABLE),read=secretReader();
 let cached;
 async function load(){
  if(!cached){const s=await read(process.env.DELETION_HMAC_SECRET_ARN,'oso-dev-deletion-hmac');need(typeof s?.key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s.key),'DELETION_EXCLUSION_CONFIG_REQUIRED',503);
   cached=createDeletionExclusion({environment:'dev',key:Buffer.from(s.key,'base64url'),store});}
  return cached;
 }
 return {record:async(...a)=>(await load()).record(...a),contains:async(...a)=>(await load()).contains(...a),purgeExpired:(...a)=>store.purgeExpired(...a)};
}
function awsAccounts(db,identity,{shouldStop=()=>false}={}){
 assertDev();
 const K=require('@aws-sdk/client-kms'),vault=createKmsVault(new K.KMSClient({maxAttempts:3}),K,{keyArn:process.env.APPLE_AUTH_KEY_ARN,environment:'dev'}),read=secretReader();
 const apple=createAppleAccountVerifier({clientId:APP,clientSecret:async()=>createClientSecret(await read(process.env.APPLE_AUTH_SECRET_ARN,'oso-dev-apple-auth')),journal:createExchangeJournal(db,vault)});
 return createAccounts(db,{apple,vault,identity,erasure:createAccountErasure(db,{shouldStop}),tombstones:awsTombstones()});
}
module.exports={awsAccounts,awsTombstones,createDynamoExclusionStore,createClientSecret};
