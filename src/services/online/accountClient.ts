// Contract-level client. Screens/native secure journal are deliberately not enabled until end-to-end review.
import type {ApiClient,ApiReply,Reward} from './apiClient';
import type {SigningKey} from './signingKey';
type Proof={challengeId:string;signingPayload:string;appleNonce?:string;expiresAt:string};
type AppleCredential={identityToken:string;authorizationCode:string};
export type TransferStart={transferId:string;appleNonce:string;signingPayload:string;expiresAt:string};
export type TransferVerify={transferId:string;playerName:string;iconId:string;lastSyncedAt:string|null;confirmationPayload:string;expiresAt:string};
export type TransferComplete={transferStatus:'PROCESSING'|'COMPLETED';playerId?:string;authUsername?:string;deviceGeneration?:number};
export type DeletionStatus={deletionId:string;deletionStatus:'PROCESSING'|'RETRYING'|'COMPLETED';completedAt?:string|null};
type DeletionJournal={operationId:string;receipt:string};
function canonical(x:unknown):string{
 if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
 if(x!==null&&typeof x==='object'){const obj=x as Record<string,unknown>;return '{'+Object.keys(obj).sort().map(k=>JSON.stringify(k)+':'+canonical(obj[k])).join(',')+'}';}
 return JSON.stringify(x);
}
async function digest(x:unknown){
 const bytes=new TextEncoder().encode(typeof x==='string'?x:canonical(x));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
}
function base64url(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
function unwrap<T>(r:ApiReply<T>):T{if(r.envelope.result.status!=='SUCCESS'||r.envelope.data===null)throw Error(r.envelope.result.code);return r.envelope.data;}
export class AccountClient{
 private readonly api:Pick<ApiClient,'request'>;
 constructor(api:Pick<ApiClient,'request'>){this.api=api;}
 private async proof(purpose:'APPLE_LINK'|'APPLE_UNLINK'|'ACCOUNT_DELETE',operationId:string,body:unknown){
  return unwrap(await this.api.request<Proof>('POST','/v1/auth/challenges',{body:{purpose,operationId,fingerprint:await digest(body)}}));
 }
 async link(signer:SigningKey,operationId:string,authorize:(nonce:string)=>Promise<AppleCredential>){
  const ch=await this.proof('APPLE_LINK',operationId,{});
  if(!ch.appleNonce)throw Error('INVALID_APPLE_NONCE');
  const body={challengeId:ch.challengeId,...await authorize(ch.appleNonce)};
  const payload=base64url(new TextEncoder().encode(JSON.stringify({purpose:'APPLE_LINK_REQUEST',challengePayload:ch.signingPayload,fingerprint:await digest(body)})));
  return unwrap(await this.api.request<{appleLinked:boolean;reward:Reward|null}>('PUT','/v1/me/apple-link',{body,operationId,accountProof:{challengeId:ch.challengeId,signature:await signer.sign(payload)}}));
 }
 async unlink(signer:SigningKey,operationId:string){
  const ch=await this.proof('APPLE_UNLINK',operationId,{});
  return unwrap(await this.api.request<{appleLinked:false;appleLinkStatus?:'UNLINKING'}>('DELETE','/v1/me/apple-link',{operationId,accountProof:{challengeId:ch.challengeId,signature:await signer.sign(ch.signingPayload)}}));
 }
 async startTransfer(installationId:string,signer:SigningKey){
  return unwrap(await this.api.request<TransferStart>('POST','/v1/transfers/start',{publicRoute:true,body:{installationId,publicKey:signer.publicKey}}));
 }
 async verifyTransfer(start:TransferStart,signer:SigningKey,credentials:AppleCredential){
  return unwrap(await this.api.request<TransferVerify>('POST','/v1/transfers/verify',{publicRoute:true,body:{transferId:start.transferId,...credentials,signature:await signer.sign(start.signingPayload)}}));
 }
 async completeTransfer(verified:TransferVerify,signer:SigningKey,operationId:string){
  return unwrap(await this.api.request<TransferComplete>('POST','/v1/transfers/complete',{publicRoute:true,operationId,body:{transferId:verified.transferId,signature:await signer.sign(verified.confirmationPayload)}}));
 }
 // Caller MUST persist in protected storage before submitting; do not store in localStorage.
 newDeletionJournal():DeletionJournal{return {operationId:crypto.randomUUID(),receipt:base64url(crypto.getRandomValues(new Uint8Array(32)))};}
 async deleteAccount(signer:SigningKey,journal:DeletionJournal){
  return this.deleteWithBinding(signer,journal.operationId,await digest(journal.receipt));
 }
 async deleteWithBinding(signer:SigningKey,operationId:string,receiptBinding:string){
  const body={confirmed:true,receiptBinding},ch=await this.proof('ACCOUNT_DELETE',operationId,body);
  return unwrap(await this.api.request<DeletionStatus>('POST','/v1/me/deletion',{body,operationId,accountProof:{challengeId:ch.challengeId,signature:await signer.sign(ch.signingPayload)}}));
 }
 async managedDeletionStatus(operationId:string){
  return unwrap(await this.api.request<DeletionStatus>('GET','/v1/deletions/'+operationId,{publicRoute:true}));
 }
 async deletionStatus(journal:DeletionJournal){
  return unwrap(await this.api.request<DeletionStatus>('GET','/v1/deletions/'+journal.operationId,{publicRoute:true,deletionReceipt:journal.receipt}));
 }
}
