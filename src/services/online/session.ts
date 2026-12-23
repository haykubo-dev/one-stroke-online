import { type ApiRequestOptions,type ApiReply,type GuestRegistration,type GuestChallenge,type Profile,type Session,type SyncResult,type RedemptionResult,type Reward } from './apiClient';
import { atomic,isLocalScope,newId,storage,flushStorage,storageHealthy,clearNativeScope } from '../../features/storage/repository';
import { playerManager } from '../../features/player/playerManager';
import { savePlayer,createPlayer,parsePlayer } from '../../features/player/playerStorage';
import { loadProgress } from '../../features/puzzle/progressStorage';
import { loadProgress as loadChallenge } from '../../features/puzzle/challengeProgress';
import { mergeOfficial,validateWallet,validatePaid,validateRewards,applyReceipts,pendingReceipts,acknowledgeReceipts,outstandingConsumption,readAssets,REDEMPTION_KEY } from '../../features/player/officialAssets';
import { addExp } from '../../features/player/rankManager';
import { grantResource } from '../../features/player/resourceManager';
import { itemOffers } from '../../features/shop/shopCatalog';
import { AD_CONFIG_KEY,isAdConfig } from './adPolicy';
import type { SigningKey } from './signingKey';
import { AccountClient } from './accountClient';
import {validateAccountJournal,type AccountJournal,type DeletionJournal,type TransferJournal} from './accountJournal';
import {restoreBackup,type BackupReply} from './accountRestore';
import {PLAYER_CONFIG} from '../../features/player/playerConfig';
export type Transport={
 mode:'local'|'native';
 rankingEnabled?:boolean;
 economyEnabled?:boolean;
 purchaseEnabled?:boolean;
 accountEnabled?:boolean;
 readAccountJournal?:()=>Promise<AccountJournal|null>;
 beginAccountJournal?:(options:{kind:'transfer'|'deletion';keyId:string;playerId?:string})=>Promise<AccountJournal>;
 cancelAccountJournal?:(operationId:string)=>Promise<void>;
 finishAccountJournal?:(operationId:string)=>Promise<void>;
 purgeAccountStorage?:()=>Promise<void>;

 authorizeApple?:(nonce:string)=>Promise<{identityToken:string;authorizationCode:string}>;
 downloadRankingPack?:(url:string,contentHash:string,objectPath:string)=>Promise<string>;
 competitionClock?:()=>Promise<number>;
 getKey:(id:string,allowCreate:boolean)=>Promise<SigningKey>;
 login:(id:string,username:string,signer:SigningKey,guard:()=>Promise<void>)=>Promise<number>;
 request:<T>(method:'GET'|'POST'|'PATCH'|'PUT'|'DELETE',path:string,options?:ApiRequestOptions)=>Promise<ApiReply<T>>;
 invalidate:()=>Promise<void>;
};
function randomPlayerId():string{
 const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
 return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>chars[n&63]).join('');
}
import { due,makeOutbox,snapshot,type Outbox,type Snapshot } from './syncModel';

const STATE='online_state_v1';
const AUTO_INTERVAL=15*60*1000,OFFICIAL_INTERVAL=30*60*1000;
type Registration={playerId:string;keyId?:string;installationId:string;name:string;icon:string;operationId:string;keyReady:boolean;proof?:{registrationId:string;signature:string};result?:GuestRegistration};
type Meta={version:1;registration:Registration|null;ready:boolean;syncVersion:number;lastSyncedAt:string|null;lastAuto:number|null;lastOfficial:number|null;ack:Snapshot|null;outbox:Outbox|null;conflict:boolean;blocked:boolean;pendingRewards:number;paidPending:boolean};
const initial=():Meta=>({version:1,registration:null,ready:false,syncVersion:0,lastSyncedAt:null,lastAuto:null,lastOfficial:null,ack:null,outbox:null,conflict:false,blocked:false,pendingRewards:0,paidPending:false});
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const playerId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{12}$/.test(v);
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const iso=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128;
export class OnlineError extends Error {readonly code:string;readonly status:number|null;constructor(code:string,status:number|null=null){super(code);this.code=code;this.status=status;}}
function requireValue<T>(value:T|null|undefined,ok:boolean,code='INVALID_SERVER_RESPONSE'):T{if(!value||!ok)throw new OnlineError(code);return value;}
function unwrap<T>(r:ApiReply<T>):T{
 if(r.envelope.result.status!=='SUCCESS'||!r.envelope.data)throw new OnlineError(r.envelope.result.code,r.httpStatus);
 return r.envelope.data;
}
function read():Meta{
 const raw=storage.getItem(STATE);if(raw===null)return initial();
 const m=JSON.parse(raw) as Meta;
 if(m.version!==1||!count(m.syncVersion)||typeof m.ready!=='boolean'||typeof m.blocked!=='boolean'||typeof m.conflict!=='boolean'||(m.ready&&(!m.registration?.result||!playerId(m.registration.playerId)||m.registration.result.playerId!==m.registration.playerId))||(m.registration?.keyId!==undefined&&!playerId(m.registration.keyId))||(m.outbox&&m.outbox.payload.baseSyncVersion!==m.syncVersion))throw new OnlineError('LOCAL_STATE_INVALID');
 return m;
}
function write(m:Meta):void{storage.setItem(STATE,JSON.stringify(m));}
function patch(fn:(m:Meta)=>void):void{atomic(()=>{const m=read();fn(m);write(m);});}
function validateProfile(p:Profile,expected:string):Profile{
 requireValue(p,p?.playerId===expected&&text(p.playerName)&&validId(p.iconId)&&validId(p.appAccountToken));
 validateWallet(p.wallet);validatePaid(p.paidInventory);validateRewards(p.pendingRewards);
 requireValue(p.entitlements,typeof p.entitlements?.adRemoval==='boolean'&&count(p.entitlements.version));
 return p;
}
function applyRewardValues(rewards:Reward[],local:ReturnType<typeof playerManager.get>){
 applyReceipts(rewards,r=>{
  if(r.type==='EXP')addExp(local,r.amount);
  else grantResource(local.resources,r.type==='STAMINA'?'stamina':r.type==='HINT'?'hint':'undo',r.amount);
 });
}
function updateAssetFlags(m:Meta){m.pendingRewards=pendingReceipts().length;m.paidPending=outstandingConsumption().length>0;}
function applyProfile(p:Profile,complete=false){
 atomic(()=>{
  const m=read();const r=m.registration;
  if(!r?.result||r.playerId!==p.playerId||r.result.appAccountToken!==p.appAccountToken)throw new OnlineError('IDENTITY_MISMATCH');
  const local=playerManager.get();
  if(m.ready&&local.profile.playerId!==p.playerId)throw new OnlineError('LOCAL_IDENTITY_MISMATCH');
  local.profile.playerId=p.playerId;local.profile.playerName=p.playerName;local.profile.iconId=p.iconId;
  const official=mergeOfficial(p.wallet,p.paidInventory,p.entitlements);
  if(isAdConfig(p.adConfig))storage.setItem(AD_CONFIG_KEY,JSON.stringify(p.adConfig));
  local.resources.luxCount=official.wallet!.luxBalance;
  applyRewardValues(p.pendingRewards,local);savePlayer(local);
  m.lastOfficial=Date.now();updateAssetFlags(m);if(complete)m.ready=true;
  write(m);
 });
 window.dispatchEvent(new Event('player-resources-changed'));
}
type Redemption={version:1;operationId:string;offerId:string;quantity:1;expectedLuxCost:number};
function pendingRedemption():Redemption|null{
 const raw=storage.getItem(REDEMPTION_KEY);if(!raw)return null;
 const x=JSON.parse(raw) as Redemption;
 if(x?.version!==1||!validId(x.operationId)||!itemOffers.some(o=>o.id===x.offerId)||x.quantity!==1||!count(x.expectedLuxCost)||x.expectedLuxCost<1)throw new OnlineError('INVALID_REDEMPTION_JOURNAL');
 return x;
}
export type OnlineStatus={ready:boolean;blocked:boolean;busy:boolean;dirty:boolean;conflict:boolean;version:number;lastSyncedAt:string|null;message:string;pendingRewards:number;paidPending:boolean};

export class OnlineSession {
 private tokenUntil=0;
 private key:SigningKey|null=null;
 private transport:Transport;
 get mode(){return this.transport.mode;}
 get economyEnabled(){return this.mode==='local'||this.transport.economyEnabled===true;}
 get accountEnabled(){return this.mode==='native'&&this.transport.accountEnabled===true&&!!this.transport.authorizeApple&&!!this.transport.beginAccountJournal&&!!this.transport.finishAccountJournal;}
 private journal:AccountJournal|null=null;
 private accountWork=false;
 get hasPendingAccount(){return this.journal!==null;}
 get canTransfer(){return this.accountEnabled&&!this.ready&&!this.pending&&!this.hasPendingAccount;}
 async readAccountJournal(){this.journal=validateAccountJournal(this.transport.readAccountJournal?await this.transport.readAccountJournal():null);return this.journal;}
 get purchaseEnabled(){return this.mode==='native'&&this.transport.purchaseEnabled===true;}
 get redemptionPending(){return pendingRedemption();}
 get rankingEnabled(){return this.mode==='local'||this.transport.rankingEnabled===true;}
 async downloadRankingPack(url:string,contentHash:string,objectPath:string){this.ensureAllowed();if(!this.transport.downloadRankingPack)throw new OnlineError('COMPETITION_NOT_ENABLED');return this.transport.downloadRankingPack(url,contentHash,objectPath);}
 async competitionClock(){return this.transport.competitionClock?this.transport.competitionClock():performance.now();}
 private busy=false;
 private message='';
 private readonly canNetwork:()=>boolean;
 constructor(canNetwork:()=>boolean,transport:Transport){
  this.canNetwork=canNetwork;this.transport=transport;
  if(!isLocalScope())throw new OnlineError('SCOPE_REQUIRED');
 }
 verifyLocalIdentity(){const m=read();if(m.ready&&playerManager.get().profile.playerId!==m.registration?.playerId)throw new OnlineError('LOCAL_IDENTITY_MISMATCH');}
 get pending(){const m=read();return !m.ready?m.registration:null;}
 get ready(){return read().ready;}
 get blocked(){return read().blocked;}
 status():OnlineStatus{
  const m=read();
  const dirty=m.ready&&(!!m.outbox||!!makeOutbox(this.capture(),m.ack,m.syncVersion,'status',Date.now(),pendingReceipts(),outstandingConsumption()));
  return {ready:m.ready,blocked:m.blocked,busy:this.busy,dirty,conflict:m.conflict,version:m.syncVersion,lastSyncedAt:m.lastSyncedAt,message:this.message,pendingRewards:pendingReceipts().length,paidPending:outstandingConsumption().length>0};
 }
 private capture(){return snapshot(playerManager.get(),loadProgress(),loadChallenge());}
 private ensureAllowed(){if(!storageHealthy())throw new OnlineError('NATIVE_STORAGE_FAILED');if(!this.canNetwork()||!navigator.onLine)throw new OnlineError('NETWORK_DEFERRED');if(read().blocked&&!this.accountWork)throw new OnlineError('ACCOUNT_BLOCKED');if(this.hasPendingAccount&&!this.accountWork)throw new OnlineError('ACCOUNT_TRANSITION_PENDING');}
 private async call<T>(method:'GET'|'POST'|'PATCH'|'PUT'|'DELETE',path:string,options?:ApiRequestOptions):Promise<T>{
  await flushStorage();this.ensureAllowed();return unwrap(await this.transport.request<T>(method,path,options));
 }
 private async run<T>(fn:()=>Promise<T>):Promise<T>{
  if(this.hasPendingAccount)throw new OnlineError('ACCOUNT_TRANSITION_PENDING');
  if(this.busy)throw new OnlineError('BUSY');this.busy=true;this.message='CONNECTING';this.notify();
  try{const value=await fn();await flushStorage();return value;}
  catch(e){
   const err=e instanceof OnlineError?e:new OnlineError(e instanceof Error?e.message:'LOCAL_ERROR');
   this.message=err.code;
   if(err.code==='SYNC_CONFLICT'||err.code==='IDEMPOTENCY_CONFLICT')patch(m=>{m.conflict=true;});
   if(read().ready&&['FORBIDDEN','STALE_SESSION','STALE_GENERATION','INVALID_PROOF','LOCAL_KEY_MISSING','NATIVE_KEY_MISSING','IDENTITY_MISMATCH','LOCAL_IDENTITY_MISMATCH'].includes(err.code))patch(m=>{m.blocked=true;});
   if(err.status===401){this.tokenUntil=0;await this.transport.invalidate();}
   await flushStorage();
   throw err;
  }finally{this.busy=false;this.notify();}
 }
 private notify(){window.dispatchEvent(new Event('oso-online-status'));}
 async register(name:string,icon:string):Promise<void>{
  return this.run(async()=>{
   this.ensureAllowed();let state=read();if(state.ready)throw new OnlineError('ALREADY_REGISTERED');
   if(!state.registration){
    const value=name.trim();if(!value||Array.from(value).length>16||/[\p{Cc}\p{Cf}<>]/u.test(value)||!validId(icon))throw new OnlineError('INVALID_REGISTRATION');
    state.registration={playerId:randomPlayerId(),installationId:newId(),name:value,icon,operationId:newId(),keyReady:false};write(state);
   }
   let r=state.registration;
   // The saved draft cannot be replaced after a network error. Retry the same identity and operation.
   await flushStorage();this.key=await this.transport.getKey(r.playerId,!r.keyReady);
   if(!r.keyReady){patch(m=>{m.registration!.keyReady=true;});r=read().registration!;}
   if(!r.result){
    if(!r.proof){
     const challenge=await this.call<GuestChallenge>('POST','/v1/auth/guest/challenge',{publicRoute:true,body:{playerId:r.playerId,playerName:r.name,iconId:r.icon,installationId:r.installationId,publicKey:this.key.publicKey}});
     requireValue(challenge,validId(challenge.registrationId)&&typeof challenge.signingPayload==='string'&&iso(challenge.expiresAt));
     const signature=await this.key.sign(challenge.signingPayload);
     patch(m=>{m.registration!.proof={registrationId:challenge.registrationId,signature};});r=read().registration!;
    }
    const result=await this.call<GuestRegistration>('POST','/v1/auth/guest/register',{publicRoute:true,body:r.proof,operationId:r.operationId});
    requireValue(result,result.playerId===r.playerId&&validId(result.authUsername)&&validId(result.appAccountToken)&&result.deviceGeneration===1);
    patch(m=>{m.registration!.result=result;});r=read().registration!;
   }
   await this.authenticate();
   const p=validateProfile(await this.call<Profile>('GET','/v1/me'),r.playerId);
   applyProfile(p,true);this.message='REGISTERED';
  });
 }
 private async authenticate():Promise<void>{
  const r=read().registration;if(!r?.result)throw new OnlineError('REGISTRATION_REQUIRED');
  return this.authenticateIdentity(r.keyId??r.playerId,r.result.authUsername,r.result.deviceGeneration);
 }
 private async authenticateIdentity(keyId:string,username:string,generation:number):Promise<void>{
  if(Date.now()<this.tokenUntil-30000&&this.key)return;
  this.tokenUntil=0;await flushStorage();
  this.key=await this.transport.getKey(keyId,false);
  const guard=async()=>{await flushStorage();this.ensureAllowed();};
  await guard();
  const expiresIn=await this.transport.login(keyId,username,this.key,guard);
  requireValue(expiresIn,count(expiresIn)&&expiresIn>0&&expiresIn<=3600);
  try{
   const bind=await this.call<{challengeId:string;signingPayload:string;purpose:string}>('POST','/v1/auth/challenges',{body:{purpose:'SESSION_BIND'}});
   requireValue(bind,validId(bind.challengeId)&&typeof bind.signingPayload==='string'&&bind.purpose==='SESSION_BIND');
   const session=await this.call<Session>('POST','/v1/auth/sessions',{body:{challengeId:bind.challengeId,signature:await this.key.sign(bind.signingPayload)}});
   requireValue(session,validId(session.sessionId)&&session.deviceGeneration===generation&&iso(session.expiresAt));
   this.tokenUntil=Date.now()+expiresIn*1000;
  }catch(e){this.tokenUntil=0;await this.transport.invalidate();throw e;}
 }
 private async refresh(force=false){
  const m=read();if(!force&&!due(m.lastOfficial,OFFICIAL_INTERVAL,Date.now()))return;
  const p=validateProfile(await this.call<Profile>('GET','/v1/me'),m.registration!.playerId);applyProfile(p);
 }
 async sync(manual=false):Promise<void>{
  if(this.hasPendingAccount){if(manual)throw new OnlineError("ACCOUNT_TRANSITION_PENDING");return;}
  if(this.busy){if(manual)throw new OnlineError('BUSY');return;}
  if(!this.ready||this.blocked||!this.canNetwork()||!navigator.onLine){if(manual)throw new OnlineError('NETWORK_DEFERRED');return;}
  const m=read(),now=Date.now();
  if(m.conflict){this.message='SYNC_CONFLICT';this.notify();return;}
  const pending=m.outbox??makeOutbox(this.capture(),m.ack,m.syncVersion,newId(),now,pendingReceipts(),outstandingConsumption());
  const send=!!pending&&(manual||due(m.lastAuto,AUTO_INTERVAL,now));
  const refresh=due(m.lastOfficial,OFFICIAL_INTERVAL,now);
  if(!send&&!refresh){if(manual){this.message=pending?'DEFERRED':'NO_CHANGES';this.notify();}return;}
  return this.run(async()=>{
   if(send&&!manual)patch(x=>{x.lastAuto=now;});
   await this.authenticate();
   // No request begins in a game screen, even if authentication began before navigating.
   if(send&&pending){
    this.ensureAllowed();
    patch(x=>{x.outbox=pending;}); // Durable, immutable payload before first network attempt.
    let result:SyncResult|undefined;
    for(let attempt=0;attempt<4;attempt++){
     try{
      result=await this.call<SyncResult>('POST','/v1/me/sync',{body:pending.payload,operationId:pending.operationId});break;
     }catch(e){
      const err=e as OnlineError;
      if(attempt===3||!(err.status===null||err.status===503)||!['NETWORK_ERROR','TIMEOUT','DEPENDENCY_ERROR','HTTP_ERROR'].includes(err.code))throw e;
      await new Promise(r=>setTimeout(r,1000*2**attempt+Math.floor(Math.random()*250)));
      this.ensureAllowed();
     }
    }
    requireValue(result,!!result&&result.syncVersion===pending.payload.baseSyncVersion+1&&iso(result.lastSyncedAt)&&Array.isArray(result.pendingRewards));
    validatePaid(result!.paidInventory);validateRewards(result!.pendingRewards);
    atomic(()=>{
     const x=read();if(x.outbox?.operationId!==pending.operationId||x.syncVersion!==pending.payload.baseSyncVersion)throw new OnlineError('OUTBOX_MISMATCH');
     mergeOfficial(undefined,result!.paidInventory);
     acknowledgeReceipts(pending.payload.appliedRewardIds,result!.syncVersion);
     const local=playerManager.get();applyRewardValues(result!.pendingRewards,local);savePlayer(local);
     x.syncVersion=result!.syncVersion;x.lastSyncedAt=result!.lastSyncedAt;x.ack=pending.captured;x.outbox=null;updateAssetFlags(x);write(x);
    });
    window.dispatchEvent(new Event('player-resources-changed'));
    this.message='SYNCED';
   }
   if(refresh&&this.canNetwork())await this.refresh();
   if(!send)this.message='NO_CHANGES';
  });
 }
 private accountApi(){return new AccountClient({request:async <T>(method:'GET'|'POST'|'PATCH'|'PUT'|'DELETE',path:string,options?:ApiRequestOptions)=>{
  await flushStorage();this.ensureAllowed();const result=await this.transport.request<T>(method,path,options);unwrap(result);return result;
 }});}
 private requireAccount(){if(!this.accountEnabled||!this.ready||this.blocked)throw new OnlineError('ACCOUNT_NOT_ENABLED');}
 private async accountState(){
  const p=validateProfile(await this.call<Profile>('GET','/v1/me'),read().registration!.playerId);
  if(!['LINKED','UNLINKED','UNLINKING'].includes(p.appleLinkStatus))throw new OnlineError('INVALID_SERVER_RESPONSE');
  applyProfile(p);return p.appleLinkStatus as 'LINKED'|'UNLINKED'|'UNLINKING';
 }
 async readAppleLink(){this.requireAccount();return this.run(async()=>{await this.authenticate();return this.accountState();});}
 async linkApple(){this.requireAccount();return this.run(async()=>{
  await this.authenticate();await this.accountApi().link(this.key!,newId(),this.transport.authorizeApple!);return this.accountState();
 });}
 async unlinkApple(){this.requireAccount();return this.run(async()=>{
  await this.authenticate();await this.accountApi().unlink(this.key!,newId());return this.accountState();
 });}
 // Account transition owns the native journal and blocks every ordinary game operation.
 private async runAccount<T>(fn:()=>Promise<T>):Promise<T>{
  if(this.busy)throw new OnlineError('BUSY');this.busy=true;this.accountWork=true;this.notify();
  try{await flushStorage();return await fn();}
  catch(e){this.tokenUntil=0;this.key=null;await this.transport.invalidate().catch(()=>{});throw e;}
  finally{try{await this.readAccountJournal();}finally{this.accountWork=false;this.busy=false;this.notify();}}
 }
 async beginTransfer():Promise<AccountJournal>{
  if(!this.canTransfer||read().registration||loadProgress().length||loadChallenge().length||pendingReceipts().length||readAssets().wallet)throw new OnlineError('TRANSFER_REQUIRES_FRESH_INSTALLATION');
  return this.runAccount(async()=>{this.ensureAllowed();this.journal=validateAccountJournal(await this.transport.beginAccountJournal!({kind:'transfer',keyId:randomPlayerId()}));return this.journal!;});
 }
 async verifyTransfer():Promise<AccountJournal>{
  return this.runAccount(async()=>{
   const j=await this.readAccountJournal();if(j?.kind!=='transfer'||j.phase!=='DRAFT')throw new OnlineError('ACCOUNT_JOURNAL_INVALID');
   const signer=await this.transport.getKey(j.keyId,true),api=this.accountApi();
   const start=await api.startTransfer(j.installationId,signer);
   if(!validId(start.transferId)||!(/^[A-Za-z0-9_-]{43}$/).test(start.appleNonce)||!iso(start.expiresAt)||typeof start.signingPayload!=='string'||!(/^[A-Za-z0-9_-]{1,2048}$/).test(start.signingPayload))throw new OnlineError('INVALID_SERVER_RESPONSE');
   const credentials=await this.transport.authorizeApple!(start.appleNonce);
   await api.verifyTransfer(start,signer,credentials);
   const verified=await this.readAccountJournal();if(verified?.kind!=='transfer'||verified.phase!=='VERIFIED')throw new OnlineError('ACCOUNT_JOURNAL_INVALID');return verified;
  });
 }
 async completeTransfer(allowedStages:{classic:ReadonlySet<string>;challenge:ReadonlySet<string>}):Promise<'PROCESSING'|'COMPLETED'>{
  return this.runAccount(async()=>{
   let j=await this.readAccountJournal();if(j?.kind!=='transfer'||!['VERIFIED','SUBMITTED','COMPLETED'].includes(j.phase))throw new OnlineError('ACCOUNT_JOURNAL_INVALID');
   if(j.phase!=='COMPLETED'){
    const signer=await this.transport.getKey(j.keyId,false),res=await this.accountApi().completeTransfer(j.verified!,signer,j.operationId);
    if(res.transferStatus==='PROCESSING')return 'PROCESSING';
    const next=await this.readAccountJournal();if(next?.kind!=='transfer'||next.phase!=='COMPLETED')throw new OnlineError('ACCOUNT_COMPLETION_REQUIRED');j=next;
   }
   const completed=j as TransferJournal,result=completed.result!;
   const prior=read();
   if(prior.ready){
    const r=prior.registration!;
    if(r.playerId!==result.playerId||r.keyId!==completed.keyId||r.result?.deviceGeneration!==result.deviceGeneration||r.result?.authUsername!==result.authUsername)throw new OnlineError('LOCAL_IDENTITY_MISMATCH');
    // Crash after SQLite commit and before journal removal: do not grant rewards again.
    await flushStorage();await this.transport.finishAccountJournal!(completed.operationId);return 'COMPLETED';
   }
   if(prior.registration)throw new OnlineError('TRANSFER_REQUIRES_FRESH_INSTALLATION');
   this.tokenUntil=0;this.key=null;await this.authenticateIdentity(completed.keyId,result.authUsername!,result.deviceGeneration!);
   const profile=validateProfile(await this.call<Profile>('GET','/v1/me'),result.playerId!);
   const backup=await this.call<BackupReply>('GET','/v1/me/backup');
   const raw=storage.getItem(PLAYER_CONFIG.storageKey),settings=raw?parsePlayer(raw).settings:createPlayer().settings;
   const restored=restoreBackup(profile,backup,result.playerId!,settings,allowedStages);
   atomic(()=>{
    clearNativeScope();
    const p=restored.local;
    mergeOfficial(restored.wallet,restored.paid,restored.entitlements);
    if(isAdConfig(profile.adConfig))storage.setItem(AD_CONFIG_KEY,JSON.stringify(profile.adConfig));
    storage.setItem('classic_progress_v2',JSON.stringify(restored.classic));storage.setItem('challenge_progress_v2',JSON.stringify(restored.challenge));
    applyRewardValues(restored.rewards,p);savePlayer(p);
    const m=initial();
    m.registration={playerId:result.playerId!,keyId:completed.keyId,installationId:completed.installationId,name:p.profile.playerName!,icon:p.profile.iconId,operationId:completed.operationId,keyReady:true,result:{playerId:result.playerId!,authUsername:result.authUsername!,deviceGeneration:result.deviceGeneration!,appAccountToken:profile.appAccountToken}};
    m.ready=true;m.syncVersion=restored.syncVersion;m.lastSyncedAt=restored.lastSyncedAt;m.ack=restored.ack;m.lastOfficial=Date.now();updateAssetFlags(m);write(m);
   });
   await flushStorage();
   await this.transport.finishAccountJournal!(completed.operationId);return 'COMPLETED';
  });
 }
 async beginDeletion():Promise<AccountJournal>{
  this.requireAccount();
  return this.runAccount(async()=>{
   const r=read().registration!;this.ensureAllowed();
   this.journal=validateAccountJournal(await this.transport.beginAccountJournal!({kind:'deletion',keyId:r.keyId??r.playerId,playerId:r.playerId}));return this.journal!;
  });
 }
 async continueDeletion():Promise<'PROCESSING'|'COMPLETED'>{
  return this.runAccount(async()=>{
   let j=await this.readAccountJournal();if(j?.kind!=='deletion')throw new OnlineError('ACCOUNT_JOURNAL_INVALID');
   if(j.phase!=='COMPLETED'){
    const api=this.accountApi();
    let status;
    if(j.phase==='SUBMITTED')try{status=await api.managedDeletionStatus(j.operationId);}catch(e){
     // An absent status is not completion. Retry only the SAME operation/receipt.
     if(!(e instanceof OnlineError&&e.status===403&&e.code==='INVALID_PROOF'))throw e;
    }
    if(!status){
     const r=read().registration;
     if(!r?.result||r.playerId!==j.playerId||(r.keyId??r.playerId)!==j.keyId)throw new OnlineError('LOCAL_IDENTITY_MISMATCH');
     await this.authenticate();await api.deleteWithBinding(this.key!,j.operationId,j.receiptBinding);
     status=await api.managedDeletionStatus(j.operationId);
    }
    if(status.deletionId!==j.operationId||!['PROCESSING','RETRYING','COMPLETED'].includes(status.deletionStatus))throw new OnlineError('INVALID_SERVER_RESPONSE');
    if(status.deletionStatus!=='COMPLETED')return 'PROCESSING';
    const next=await this.readAccountJournal();if(next?.kind!=='deletion'||next.phase!=='COMPLETED')throw new OnlineError('ACCOUNT_COMPLETION_REQUIRED');j=next;
   }
   const deletion=j as DeletionJournal,prior=read().registration;
   if(prior&&(prior.playerId!==deletion.playerId||(prior.keyId??prior.playerId)!==deletion.keyId))throw new OnlineError('LOCAL_IDENTITY_MISMATCH');
   clearNativeScope();await flushStorage();await this.transport.purgeAccountStorage!();
   await this.transport.finishAccountJournal!(deletion.operationId);this.tokenUntil=0;this.key=null;return 'COMPLETED';
  });
 }
 async cancelAccount():Promise<void>{
  return this.runAccount(async()=>{
   const j=await this.readAccountJournal();if(!j||!['DRAFT','VERIFIED','PREPARED'].includes(j.phase))throw new OnlineError('ACCOUNT_CANNOT_CANCEL');
   await this.transport.cancelAccountJournal!(j.operationId);
  });
 }
 async refreshAssets():Promise<void>{
  if(!this.ready||this.blocked)throw new OnlineError('REGISTRATION_REQUIRED');
  return this.run(async()=>{await this.authenticate();await this.refresh(true);this.message='ASSETS_REFRESHED';});
 }
 async preparePurchase():Promise<string>{
  if(!this.purchaseEnabled||!this.ready||this.blocked||read().conflict||pendingRedemption())throw new OnlineError('PURCHASE_NOT_ENABLED');
  return this.run(async()=>{this.ensureAllowed();await this.authenticate();return read().registration!.result!.appAccountToken;});
 }
 async confirmPurchase(transaction:{transactionId:string;productId:string;signedTransaction:string}):Promise<void>{
  if(!this.purchaseEnabled||!this.ready||this.blocked||read().conflict)throw new OnlineError('PURCHASE_NOT_ENABLED');
  if(!/^\d{1,32}$/.test(transaction.transactionId)||!['remove_ads','lux_pack_100','lux_pack_210','lux_pack_440'].includes(transaction.productId)||typeof transaction.signedTransaction!=='string'||transaction.signedTransaction.length>30000)throw new OnlineError('INVALID_STORE_TRANSACTION');
  return this.run(async()=>{
   await this.authenticate();
   const generation=read().registration!.result!.deviceGeneration;
   const r=await this.call<{transactionId:string;productId:string;wallet:import('../../features/player/officialAssets').Wallet;entitlements:import('../../features/player/officialAssets').Entitlements}>('POST','/v1/me/purchases',{body:{transactionId:transaction.transactionId,signedTransaction:transaction.signedTransaction},operationId:'apple-'+transaction.transactionId+'-'+generation});
   if(r.transactionId!==transaction.transactionId||r.productId!==transaction.productId)throw new OnlineError('INVALID_PURCHASE_RESPONSE');
   validateWallet(r.wallet);if(typeof r.entitlements?.adRemoval!=='boolean'||!count(r.entitlements.version))throw new OnlineError('INVALID_PURCHASE_RESPONSE');
   atomic(()=>{const a=mergeOfficial(r.wallet,undefined,r.entitlements),local=playerManager.get();local.resources.luxCount=a.wallet!.luxBalance;savePlayer(local);});
   await flushStorage();window.dispatchEvent(new Event('player-resources-changed'));this.message='PURCHASE_CONFIRMED';
  });
 }
 async redeem(offerId:string):Promise<void>{
  if(!this.economyEnabled||!this.ready||this.blocked||read().conflict)throw new OnlineError('ECONOMY_NOT_ENABLED');
  const offer=itemOffers.find(o=>o.id===offerId);if(!offer)throw new OnlineError('INVALID_OFFER');
  return this.run(async()=>{
   this.ensureAllowed();
   let journal=pendingRedemption();
   if(journal&&journal.offerId!==offerId)throw new OnlineError('REDEMPTION_PENDING');
   if(!journal){
    const wallet=readAssets().wallet;
    if(!wallet||wallet.luxBalance<offer.cost)throw new OnlineError('INSUFFICIENT_LUX');
    journal={version:1,operationId:newId(),offerId,quantity:1,expectedLuxCost:offer.cost};
    storage.setItem(REDEMPTION_KEY,JSON.stringify(journal));
   }
   const j=journal;
   await flushStorage();await this.authenticate();
   let result:RedemptionResult;
   try{result=await this.call<RedemptionResult>('POST','/v1/me/lux-redemptions',{body:{offerId:j.offerId,quantity:j.quantity,expectedLuxCost:j.expectedLuxCost},operationId:j.operationId});}
   catch(e){
    // Only an authoritative, definite business rejection ends the operation.
    if(e instanceof OnlineError&&e.status===409&&['INSUFFICIENT_LUX','OFFER_PRICE_CHANGED'].includes(e.code)){storage.removeItem(REDEMPTION_KEY);patch(m=>{m.lastOfficial=null;});}
    throw e;
   }
   if(result.operationId!==j.operationId||result.consumedLux!==j.expectedLuxCost)throw new OnlineError('INVALID_REDEMPTION_RESPONSE');
   validateWallet(result.wallet);validatePaid(result.paidInventory);
   if(j.offerId==='stamina_1'){validateRewards([result.reward!]);if(result.reward?.type!=='STAMINA'||result.reward.amount!==1)throw new OnlineError('INVALID_REDEMPTION_RESPONSE');}
   else if(result.reward!==null)throw new OnlineError('INVALID_REDEMPTION_RESPONSE');
   atomic(()=>{
    if(pendingRedemption()?.operationId!==j.operationId)throw new OnlineError('REDEMPTION_JOURNAL_CHANGED');
    const m=read(),local=playerManager.get(),a=mergeOfficial(result.wallet,result.paidInventory);
    local.resources.luxCount=a.wallet!.luxBalance;
    if(result.reward)applyRewardValues([result.reward],local);
    savePlayer(local);updateAssetFlags(m);write(m);storage.removeItem(REDEMPTION_KEY);
   });
   await flushStorage();window.dispatchEvent(new Event('player-resources-changed'));this.message='REDEEMED';
  });
 }
 async changeIcon(iconId:string):Promise<void>{
  if(!validId(iconId))throw new OnlineError('INVALID_ICON');
  return this.run(async()=>{
   await this.authenticate();
   const p=await this.call<{iconId:string;playerName:string}>('PATCH','/v1/me/profile',{body:{iconId},operationId:newId()});
   requireValue(p,p.iconId===iconId&&text(p.playerName));
   // The server confirmed the mutation; fetch full authoritative state on this or next HOME.
   patch(m=>{m.lastOfficial=null;});
   await this.refresh(true);this.message='PROFILE_SAVED';
  });
 }
 async ranking<T>(method:'GET'|'POST'|'PUT',path:string,options?:{body?:unknown;operationId?:string}):Promise<T>{
  if(!this.rankingEnabled||!this.ready||!(/^\/v1\/(rankings(?:\/|$)|me\/ranking-history(?:\?|$))/.test(path)))throw new OnlineError('COMPETITION_NOT_ENABLED');
  return this.run(async()=>{await this.authenticate();return this.call<T>(method,path,options);});
 }
 async checkBackup():Promise<{version:number;lastSyncedAt:string|null;classic:number;challenge:number}>{
  return this.run(async()=>{
   await this.authenticate();
   const b=await this.call<{syncVersion:number;lastSyncedAt:string|null;backup:{classicProgress:unknown[];challengeProgress:unknown[]}}>('GET','/v1/me/backup');
   requireValue(b,count(b.syncVersion)&&(b.lastSyncedAt===null||iso(b.lastSyncedAt))&&Array.isArray(b.backup?.classicProgress)&&Array.isArray(b.backup?.challengeProgress));
   return {version:b.syncVersion,lastSyncedAt:b.lastSyncedAt,classic:b.backup.classicProgress.length,challenge:b.backup.challengeProgress.length};
  });
 }
}
