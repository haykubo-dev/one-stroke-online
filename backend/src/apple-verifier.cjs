'use strict';
// Runtime adapter. Official library validates Apple's JWS chain and online revocation checks.
// Secrets are supplied externally; no test signing key or root certificate is embedded.
const {Failure,need}=require('./core.cjs');
const BUNDLE='com.onestrokeonline.game';
function createAppleVerifier(){
 need(process.env.ENVIRONMENT==='dev'&&process.env.PURCHASE_DEV_ENABLED==='true'&&process.env.APPLE_IAP_SECRET_ARN,'FEATURE_NOT_ENABLED',503);
 const {SecretsManagerClient,GetSecretValueCommand}=require('@aws-sdk/client-secrets-manager');
 const {SignedDataVerifier,AppStoreServerAPIClient,Environment,VerificationStatus}=require('@apple/app-store-server-library');
 const secrets=new SecretsManagerClient({maxAttempts:2});let cached,expires=0;
 async function clients(){
  if(cached&&Date.now()<expires)return cached;
  const value=await secrets.send(new GetSecretValueCommand({SecretId:process.env.APPLE_IAP_SECRET_ARN}));
  const cfg=JSON.parse(value.SecretString??'null');
  need(cfg&&typeof cfg.issuerId==='string'&&typeof cfg.keyId==='string'&&typeof cfg.privateKey==='string'&&Array.isArray(cfg.rootCertificates)&&cfg.rootCertificates.length>=1&&cfg.rootCertificates.length<=5&&cfg.rootCertificates.every(x=>typeof x==='string'&&x.length<10000),'APPLE_CONFIG_INVALID',503);
  const roots=cfg.rootCertificates.map(x=>Buffer.from(x,'base64'));
  cached={verifier:new SignedDataVerifier(roots,true,Environment.SANDBOX,BUNDLE),api:new AppStoreServerAPIClient(cfg.privateKey,cfg.keyId,cfg.issuerId,BUNDLE,Environment.SANDBOX)};expires=Date.now()+300000;return cached;
 }
 async function verify(fn){
  try{return await fn();}catch(e){
   if(e instanceof Failure)throw e;
   // Retryable verification (e.g. OCSP/network) is not treated as a declined purchase.
   if(e.status!==undefined&&e.status!==VerificationStatus.RETRYABLE_VERIFICATION_FAILURE)throw new Failure('APPLE_VERIFICATION_FAILED',403);
   throw new Failure('APPLE_VERIFICATION_UNAVAILABLE',503);
  }
 }
 return {
  transaction:async jws=>{const {verifier}=await clients();return verify(()=>verifier.verifyAndDecodeTransaction(jws));},
  latest:async tx=>{const {verifier,api}=await clients();const r=await api.getTransactionInfo(tx);need(typeof r.signedTransactionInfo==='string','APPLE_VERIFICATION_UNAVAILABLE',503);return verify(()=>verifier.verifyAndDecodeTransaction(r.signedTransactionInfo));},
  notification:async jws=>{const {verifier}=await clients();const n=await verify(()=>verifier.verifyAndDecodeNotification(jws));return {notificationUUID:n.notificationUUID,notificationType:n.notificationType,signedTransaction:n.data?.signedTransactionInfo};}
 };
}
module.exports={createAppleVerifier};
