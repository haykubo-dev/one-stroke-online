'use strict';
const {need}=require('./core.cjs');
// One dedicated symmetric CMK per environment. No player IDs or secrets in CloudTrail context.
function createKmsVault(client,sdk,{keyArn,environment}){
 need(typeof keyArn==='string'&&/^arn:aws:kms:[a-z0-9-]+:\d{12}:key\/[a-f0-9-]+$/.test(keyArn)&&['dev','prod'].includes(environment),'KMS_CONFIG_REQUIRED',503);
 const context=x=>({application:'one-stroke-online',purpose:'apple-revocation',environment,linkId:x.linkId});
 return {
  async encrypt(token,x){const plaintext=Buffer.from(token);need(plaintext.length>0&&plaintext.length<=4096,'APPLE_TOKEN_LENGTH',503);
   const r=await client.send(new sdk.EncryptCommand({KeyId:keyArn,Plaintext:plaintext,EncryptionContext:context(x)}));
   need(r.CiphertextBlob&&r.KeyId===keyArn,'KMS_ENCRYPT_FAILED',503);return {version:1,ciphertext:Buffer.from(r.CiphertextBlob).toString('base64url')};},
  async decrypt(value,x){need(value?.version===1&&typeof value.ciphertext==='string','KMS_CIPHERTEXT_REQUIRED',503);
   const r=await client.send(new sdk.DecryptCommand({KeyId:keyArn,CiphertextBlob:Buffer.from(value.ciphertext,'base64url'),EncryptionContext:context(x)}));
   need(r.Plaintext&&r.KeyId===keyArn,'KMS_DECRYPT_FAILED',503);return Buffer.from(r.Plaintext).toString();}
 };
}
module.exports={createKmsVault};
