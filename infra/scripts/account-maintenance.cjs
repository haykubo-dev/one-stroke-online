'use strict';
// DEV operator only. No AWS call unless the operator runs this script explicitly.
// audit = read-only; apply = repair refs + certify while all writers are paused;
// restore-audit = read-only gate for restoring isolated candidate tables. Never promotes.
const {parseArgs}=require('node:util');
const {DynamoDBClient,DescribeTableCommand,ScanCommand}=require('@aws-sdk/client-dynamodb');
const {STSClient,GetCallerIdentityCommand}=require('@aws-sdk/client-sts');
const {CognitoIdentityProviderClient,AdminGetUserCommand,ListUsersCommand}=require('@aws-sdk/client-cognito-identity-provider');
const {SecretsManagerClient,GetSecretValueCommand}=require('@aws-sdk/client-secrets-manager');
const sdk=require('@aws-sdk/client-dynamodb');
const {DynamoStore,unmap}=require('../../backend/src/store.cjs');
const {inventory,applyIndex,certifyIndex,auditRestore}=require('../../backend/src/account-index-audit.cjs');
const {createDynamoExclusionStore}=require('../../backend/src/account-runtime.cjs');
const {createDeletionExclusion}=require('../../backend/src/deletion-exclusion.cjs');
const {need,hash,sec}=require('../../backend/src/core.cjs');
const opts={region:'ap-northeast-1',maxAttempts:3};
async function main(){
 const {values:v}=parseArgs({options:{mode:{type:'string'},account:{type:'string'},pool:{type:'string'},maintenance:{type:'string'},users:{type:'string'},rankings:{type:'string'},'backup-at':{type:'string'},'hmac-secret-arn':{type:'string'}},strict:true});
 need(['audit','apply','restore-audit'].includes(v.mode)&&/^\d{12}$/.test(v.account??''),'USAGE');
 const arnPrefix='arn:aws:dynamodb:ap-northeast-1:'+v.account+':table/';
 const caller=await new STSClient(opts).send(new GetCallerIdentityCommand({}));need(caller.Account===v.account,'WRONG_AWS_ACCOUNT');
 const client=new DynamoDBClient(opts);
 async function assertTable(name){const r=await client.send(new DescribeTableCommand({TableName:name}));need(r.Table?.TableArn===arnPrefix+name&&r.Table.TableStatus==='ACTIVE','TABLE_REVIEW_REQUIRED');}
 async function scan(name){
  await assertTable(name);const rows=[];let cursor,pages=0;
  do{const r=await client.send(new ScanCommand({TableName:name,ConsistentRead:true,Limit:100,...(cursor?{ExclusiveStartKey:cursor}:{})}));for(const item of r.Items??[])rows.push(unmap(item));cursor=r.LastEvaluatedKey;need(rows.length<=100000&&++pages<=2000,'DEV_INVENTORY_LIMIT');}while(cursor);
  return rows;
 }
 const snapshot=async(users,rankings)=>{const [u,r]=await Promise.all([scan(users),scan(rankings)]);return {u,r};};
 const digest=rows=>hash(rows.slice().sort((a,b)=>(a.pk+'\0'+a.sk).localeCompare(b.pk+'\0'+b.sk)));
 const report=r=>console.log(JSON.stringify({accounts:r.accounts,missing:r.missing,issues:r.issues}));
 if(v.mode==='restore-audit'){
  need(v.maintenance==='WRITERS_STOPPED'&&/^oso-dev-restore-user-[A-Za-z0-9-]{1,40}$/.test(v.users??'')&&/^oso-dev-restore-ranking-[A-Za-z0-9-]{1,40}$/.test(v.rankings??''),'RESTORE_ISOLATION_REQUIRED');
  const backupAt=Date.parse(v['backup-at']);need(Number.isFinite(backupAt),'RESTORE_WINDOW_INVALID');
  const secretArn=v['hmac-secret-arn'];need(new RegExp('^arn:aws:secretsmanager:ap-northeast-1:'+v.account+':secret:oso-dev-deletion-hmac-[A-Za-z0-9]{6}$').test(secretArn??''),'SECRET_REVIEW_REQUIRED');
  // If live deletion work cannot be inspected, promotion is forbidden. No automatic fallback.
  const live=await scan('oso-dev-user');need(!live.some(r=>r.pk==='ACCOUNT_WORK#DELETE'||(r.sk==='AUTH'&&r.data?.accountState==='DELETING')),'LIVE_DELETION_WORK_PENDING');
  await assertTable('oso-dev-deletion-exclusion');
  const s=await new SecretsManagerClient(opts).send(new GetSecretValueCommand({SecretId:secretArn}));const secret=JSON.parse(s.SecretString);
  need(typeof secret.key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(secret.key),'SECRET_REVIEW_REQUIRED');
  const exclusion=createDeletionExclusion({environment:'dev',key:Buffer.from(secret.key,'base64url'),store:createDynamoExclusionStore(client,sdk,'oso-dev-deletion-exclusion')});
  const first=await snapshot(v.users,v.rankings),r=inventory(first.u,first.r,{requireUsername:false});report(r);
  const result=await auditRestore(r,exclusion,sec(Date.now()),{backupAt:sec(backupAt)});
  const second=await snapshot(v.users,v.rankings);need(digest(first.u)===digest(second.u)&&digest(first.r)===digest(second.r),'CANDIDATE_DRIFT');
  console.log(JSON.stringify(result));need(result.allowed,'RESTORE_EXCLUDED_ACCOUNTS');return;
 }
 need(!v.users&&!v.rankings&&/^ap-northeast-1_[A-Za-z0-9]+$/.test(v.pool??''),'DEV_POOL_REQUIRED');
 const users='oso-dev-user',rankings='oso-dev-ranking',cognito=new CognitoIdentityProviderClient(opts);
 async function usernameMap(rows){
  const map=new Map();
  for(const r of rows.filter(x=>x.pk.startsWith('USER#')&&x.sk==='AUTH'&&x.data?.accountState==='ACTIVE')){
   const a=r.data;need(/^[A-Za-z0-9_-]{1,100}$/.test(a.cognitoSub??''),'COGNITO_IDENTITY_REVIEW');let username=a.authUsername;
   if(!username){
    const result=await cognito.send(new ListUsersCommand({UserPoolId:v.pool,Filter:'sub = "'+a.cognitoSub+'"',Limit:10}));
    need(result.Users?.length===1&&!result.PaginationToken,'COGNITO_USERNAME_REVIEW');username=result.Users[0].Username;
   }
   const user=await cognito.send(new AdminGetUserCommand({UserPoolId:v.pool,Username:username}));
   need(user.Username===username&&user.UserAttributes?.find(x=>x.Name==='sub')?.Value===a.cognitoSub,'COGNITO_IDENTITY_MISMATCH');map.set(a.cognitoSub,username);
  }
  return map;
 }
 const first=await snapshot(users,rankings),names=await usernameMap(first.u),r=inventory(first.u,first.r,{usernameBySub:names});report(r);
 need(!Object.keys(r.issues).length,'INDEX_REVIEW_REQUIRED');
 if(v.mode==='audit')return;
 need(v.maintenance==='WRITERS_STOPPED','MAINTENANCE_CONFIRMATION_REQUIRED');
 const second=await snapshot(users,rankings);need(digest(first.u)===digest(second.u)&&digest(first.r)===digest(second.r),'INVENTORY_DRIFT');
 const db=new DynamoStore(client,{users,rankings},sdk);
 await applyIndex(db,r);
 const indexed=await snapshot(users,rankings);need(digest(first.r)===digest(indexed.r),'RANKING_DRIFT');
 const verified=inventory(indexed.u,indexed.r,{usernameBySub:names});report(verified);await certifyIndex(db,verified);
 const end=await snapshot(users,rankings),final=inventory(end.u,end.r,{usernameBySub:names});report(final);
 need(!Object.keys(final.issues).length&&!final.missing&&final.plans.every(p=>p.auth.data.erasureIndexVersion===2&&p.auth.data.authUsername===p.username),'INDEX_VERIFY_FAILED');
 console.log('PASS: audited references and certified erasure index v2. No deployment performed.');
}
main().catch(e=>{console.error(JSON.stringify({status:'FAILED',code:e.code??e.name??'UNKNOWN'}));process.exitCode=1;});
