'use strict';
// Operator-only. Dry run by default. Never generates or uploads fixture puzzles.
const fs=require('node:fs'),path=require('node:path');
const {need,id,hash,k,put}=require('../../backend/src/core.cjs');
const R=require('../../backend/src/ranking.cjs'),Proof=require('../../backend/src/ranking-proof.cjs');
const {DIFFICULTIES}=require('../../backend/src/contract.cjs');
const {DynamoStore}=require('../../backend/src/store.cjs');
const {createPacks,objectKey,packKey,MAX_BYTES}=require('../../backend/src/ranking-packs.cjs');
const {queueKey}=require('../../backend/src/ranking-worker.cjs');
const sdk=require('@aws-sdk/client-s3'),ddb=require('@aws-sdk/client-dynamodb'),sts=require('@aws-sdk/client-sts');
const {getSignedUrl}=require('@aws-sdk/s3-request-presigner');
async function main(){
 const argv=process.argv.slice(2),opts={};let apply=false;
 while(argv.length){const a=argv.shift();if(a==='--apply'){need(!apply);apply=true;continue;}need(['--account','--tournament','--dir','--version'].includes(a)&&!Object.hasOwn(opts,a));opts[a]=argv.shift();}
 const account=opts['--account'],p=R.parse(opts['--tournament']),version=opts['--version'];need(/^\d{12}$/.test(account)&&id(version)&&opts['--dir']);
 const planned=DIFFICULTIES.map(d=>{const bytes=fs.readFileSync(path.join(opts['--dir'],d.toLowerCase()+'.json'));need(bytes.length>0&&bytes.length<=MAX_BYTES);const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes),contentHash=hash(raw);need(hash(bytes.toString('utf8'))===contentHash);Proof.pack(raw,p,d,version,contentHash);return {d,bytes,contentHash,s3ObjectKey:objectKey(p,d,version)};});
 console.log('PASS: four validated packs for '+p.tournamentId+' '+version);
 if(!apply){console.log('DRY RUN: no AWS access or writes');return;}
 need(Date.now()<p.startsAt,'REGISTRATION_DEADLINE',409);
 const region='ap-northeast-1',caller=await new sts.STSClient({region}).send(new sts.GetCallerIdentityCommand({}));need(caller.Account===account&&!caller.Arn?.endsWith(':root'),'ACCOUNT_MISMATCH',403);
 const bucket='oso-dev-ranking-packs-'+account+'-'+region,s3=new sdk.S3Client({region}),db=new DynamoStore(new ddb.DynamoDBClient({region}),{rankings:'oso-dev-ranking',users:'oso-dev-user'},ddb);
 const packs=createPacks({db,bucket,client:s3,sdk,sign:getSignedUrl}),ik=k('rankings',p.pk,'INFO'),existing=await db.get(ik);
 if(existing){for(const x of planned){const m=await db.get(packKey(p,x.d));need(m?.data.version===version&&m.data.contentHash===x.contentHash,'IMMUTABLE_REGISTRATION',409);await packs.read(m.data,p,x.d);}console.log('Already registered; immutable packs match');return;}
 const actions=[];
 for(const x of planned){
  let v;
  try{const response=await s3.send(new sdk.PutObjectCommand({Bucket:bucket,Key:x.s3ObjectKey,Body:x.bytes,ContentType:'application/json',IfNoneMatch:'*'}));v=response.VersionId;}
  catch(e){if(e.$metadata?.httpStatusCode!==412)throw e;const h=await s3.send(new sdk.HeadObjectCommand({Bucket:bucket,Key:x.s3ObjectKey}));v=h.VersionId;}
  const m={version,contentHash:x.contentHash,s3ObjectKey:x.s3ObjectKey,s3VersionId:v,stageCount:p.type==='DAILY'?3:10,readiness:'READY'};
  await packs.read(m,p,x.d);
  actions.push(put(packKey(p,x.d),null,m),put(k('rankings',p.pk,'COURSE#'+x.d),null,{activeParticipantCount:0,rankedCount:0}));
 }
 need(Date.now()<p.startsAt,'REGISTRATION_DEADLINE',409);
 await db.transact([...actions,put(ik,null,{state:'SCHEDULED',startsAt:p.startsAt,endsAt:p.endsAt,scoringVersion:'score-v1',rewardPolicyVersion:'reward-v1',packReady:false}),put(queueKey(p),null,{tournamentId:p.tournamentId,startsAt:p.startsAt,endsAt:p.endsAt})]);
 console.log('REGISTERED: immutable four-course manifest; scheduled worker verifies before opening');
}
main().catch(e=>{console.error('Registration failed: '+(e.code??e.name));process.exitCode=1;});
