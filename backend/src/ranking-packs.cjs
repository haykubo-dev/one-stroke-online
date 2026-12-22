'use strict';
const {need,id,hash,k,data}=require('./core.cjs');
const {DIFFICULTIES}=require('./contract.cjs');
const Proof=require('./ranking-proof.cjs');
const REGION='ap-northeast-1',MAX_BYTES=192*1024;
const bucketPattern=/^oso-dev-ranking-packs-\d{12}-ap-northeast-1$/;
const packKey=(p,d)=>k('rankings',p.pk,'PUZZLES#'+d);
function objectKey(p,d,version){
 need(DIFFICULTIES.includes(d)&&id(version));
 return 'ranking-puzzles/'+(p.type==='DAILY'?'daily/':'monthly/')+p.tournamentId.substring(p.type==='DAILY'?6:8)+'/'+version+'/'+d.toLowerCase()+'.json';
}
function validateMeta(m,p,d){
 need(m&&id(m.version)&&m.s3ObjectKey===objectKey(p,d,m.version)&&typeof m.s3VersionId==='string'&&m.s3VersionId!=='null'&&m.s3VersionId.length>0&&m.s3VersionId.length<=1024&&/^[a-f0-9]{64}$/.test(m.contentHash)&&m.stageCount===(p.type==='DAILY'?3:10)&&m.readiness==='READY','PACK_NOT_READY',409);return m;
}
function createPacks({db,bucket,client,sdk,sign,clock=Date.now}){
 need(bucketPattern.test(bucket),'INVALID_BUCKET',500);
 async function read(meta,p,d){
  validateMeta(meta,p,d);
  const r=await client.send(new sdk.GetObjectCommand({Bucket:bucket,Key:meta.s3ObjectKey,VersionId:meta.s3VersionId}));
  need(r.Body&&r.VersionId===meta.s3VersionId&&Number.isInteger(r.ContentLength)&&r.ContentLength>0&&r.ContentLength<=MAX_BYTES,'PACK_INVALID',409);
  const chunks=[];let size=0;
  try{for await(const part of r.Body){size+=part.length;need(size<=MAX_BYTES,'PACK_INVALID',409);chunks.push(Buffer.from(part));}}
  finally{r.Body.destroy?.();}
  need(size===r.ContentLength,'PACK_INVALID',409);
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));need(hash(raw)===meta.contentHash,'PACK_INVALID',409);
  Proof.pack(raw,p,d,meta.version,meta.contentHash);
  return {...meta,raw};
 }
 async function load(p,d){return read(data(await db.get(packKey(p,d))),p,d);}
 async function deliver(pack,p){
  const now=clock(),expiresIn=Math.min(300,Math.floor((p.endsAt-now)/1000));need(expiresIn>=1,'TOURNAMENT_CLOSED',409);
  const url=await sign(client,new sdk.GetObjectCommand({Bucket:bucket,Key:pack.s3ObjectKey,VersionId:pack.s3VersionId}),{expiresIn,signingDate:new Date(now)});
  const parsed=new URL(url);need(parsed.protocol==='https:'&&parsed.hostname===bucket+'.s3.'+REGION+'.amazonaws.com'&&!parsed.username&&!parsed.password,'PACK_URL_INVALID',500);
  return {version:pack.version,contentHash:pack.contentHash,downloadUrl:url,urlExpiresAt:new Date(now+expiresIn*1000).toISOString()};
 }
 return {load,read,deliver};
}
function awsPacks(db){
 const sdk=require('@aws-sdk/client-s3'),{getSignedUrl}=require('@aws-sdk/s3-request-presigner');
 return createPacks({db,bucket:process.env.RANKING_BUCKET,client:new sdk.S3Client({region:REGION,maxAttempts:2}),sdk,sign:getSignedUrl});
}
module.exports={awsPacks,createPacks,objectKey,packKey,validateMeta,bucketPattern,MAX_BYTES};
