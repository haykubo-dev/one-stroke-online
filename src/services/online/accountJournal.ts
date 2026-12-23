import type {TransferVerify,TransferComplete} from './accountClient';
export type TransferJournal={kind:'transfer';phase:'DRAFT'|'VERIFIED'|'SUBMITTED'|'COMPLETED';keyId:string;installationId:string;operationId:string;verified?:TransferVerify;result?:TransferComplete};
export type DeletionJournal={kind:'deletion';phase:'PREPARED'|'SUBMITTED'|'COMPLETED';keyId:string;playerId:string;operationId:string;receiptBinding:string};
export type AccountJournal=TransferJournal|DeletionJournal;
const id=(x:unknown,n=100):x is string=>typeof x==='string'&&x.length<=n&&/^[A-Za-z0-9_-]+$/.test(x);
const pid=(x:unknown):x is string=>id(x,12)&&x.length===12;
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
export function validateAccountJournal(x:unknown):AccountJournal|null{
 if(x===null)return null;
 if(!x||typeof x!=='object'||Array.isArray(x))throw Error('ACCOUNT_JOURNAL_INVALID');
 const j=x as AccountJournal;
 if(!pid(j.keyId)||!id(j.operationId)||j.operationId.length<32)throw Error('ACCOUNT_JOURNAL_INVALID');
 if(j.kind==='deletion'){
  if(!['PREPARED','SUBMITTED','COMPLETED'].includes(j.phase)||!pid(j.playerId)||!(/^[a-f0-9]{64}$/).test(j.receiptBinding)||Object.hasOwn(j,'receipt'))throw Error('ACCOUNT_JOURNAL_INVALID');
 }else if(j.kind==='transfer'){
  if(!['DRAFT','VERIFIED','SUBMITTED','COMPLETED'].includes(j.phase)||!id(j.installationId))throw Error('ACCOUNT_JOURNAL_INVALID');
  if(j.phase!=='DRAFT'){
   const v=j.verified;
   if(!v||!id(v.transferId)||typeof v.playerName!=='string'||!v.playerName.trim()||Array.from(v.playerName).length>20||!id(v.iconId)||!(v.lastSyncedAt===null||iso(v.lastSyncedAt))||!id(v.confirmationPayload,2048)||!iso(v.expiresAt))throw Error('ACCOUNT_JOURNAL_INVALID');
  }
  if(j.phase==='COMPLETED'){
   const r=j.result;if(!r||r.transferStatus!=='COMPLETED'||!pid(r.playerId)||!id(r.authUsername)||!Number.isSafeInteger(r.deviceGeneration)||r.deviceGeneration!<2)throw Error('ACCOUNT_JOURNAL_INVALID');
  }
 }else throw Error('ACCOUNT_JOURNAL_INVALID');
 return j;
}
