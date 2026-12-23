'use strict';
// Offline/operator inventory review. Never use this full-table inventory in Lambda.
const {need,k,u,pid,id,hash,put,check,data}=require('./core.cjs');
const {refKey,purchaseTokenKey}=require('./account-refs.cjs');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const key=(pk,sk)=>JSON.stringify([pk,sk]);
const tour=x=>/^(DAILY#\d{4}-\d{2}-\d{2}|RANKING#\d{4}-\d{2})$/.test(x);
function inventory(users,rankings,{usernameBySub=new Map(),requireUsername=true}={}){
 const issues=Object.create(null),problem=c=>{issues[c]=(issues[c]??0)+1;};
 const index=rows=>{const m=new Map();for(const r of rows){if(!r||typeof r.pk!=='string'||typeof r.sk!=='string'||!Number.isSafeInteger(r.version)||r.version<1||!r.data||typeof r.data!=='object'||m.has(key(r.pk,r.sk))){problem('INVALID_OR_DUPLICATE_ROW');continue;}m.set(key(r.pk,r.sk),r);}return m;};
 const userRows=index(users),rankRows=index(rankings),accounts=new Map(),subs=new Map(),tokens=new Map(),allPlayers=new Set(),expected=new Map(),refOwners=new Map(),exchangeIds=new Set(),plans=new Map();
 const player=p=>{if(!pid(p)){problem('INVALID_PLAYER_REFERENCE');return false;}allPlayers.add(p);return true;};
 const known=p=>player(p)&&accounts.has(p);
 for(const r of userRows.values())if(r.pk.startsWith('USER#')&&r.sk==='AUTH'){
  const p=r.pk.slice(5),a=r.data;
  if(!player(p)||a.playerId!==p||!id(a.cognitoSub)||!id(a.registrationId)||!uuid(a.appAccountToken)||a.accountState!=='ACTIVE'){problem('AUTH_REVIEW_REQUIRED');continue;}
  if(subs.has(a.cognitoSub)||tokens.has(a.appAccountToken.toLowerCase())){problem('DUPLICATE_ACCOUNT_IDENTITY');continue;}
  accounts.set(p,r);subs.set(a.cognitoSub,p);tokens.set(a.appAccountToken.toLowerCase(),p);
  plans.set(p,{playerId:p,auth:r,username:usernameBySub.get(a.cognitoSub)??a.authUsername??userRows.get(key('REGISTER#'+a.registrationId,'STATE'))?.data?.result?.authUsername,actions:[]});
  const lookup=userRows.get(key('AUTH#'+a.cognitoSub,'LINK'));if(lookup?.data?.playerId!==p)problem('COGNITO_LOOKUP_REVIEW');
 }
 const add=(p,kind,target)=>{
  if(!known(p)){problem('OWNER_NOT_FOUND');return;}
  const ref=refKey(p,kind,target),keyId=key(ref.pk,ref.sk),old=userRows.get(keyId),ownerKey=hash(target),prior=refOwners.get(ownerKey);
  if(prior&&prior!==p)problem('CONFLICTING_REFERENCE_OWNER');
  refOwners.set(ownerKey,p);expected.set(keyId,p);
  if(old){if(old.data.kind!==kind||hash(old.data.target)!==hash(target))problem('REFERENCE_CORRUPT');}
  else plans.get(p).actions.push(put(ref,null,{kind,target}));
 };
 // Validate existing refs, including targets whose independent TTL already removed them.
 for(const r of userRows.values())if(r.pk.startsWith('USER#')&&r.sk.startsWith('ERASE#')){
  const p=r.pk.slice(5),{kind,target}=r.data;
  if(!known(p)||!target||!['PLAY','RANK','CHALLENGE','TRANSFER','PURCHASE'].includes(kind)||r.sk!==refKey(p,kind,target).sk){problem('REFERENCE_CORRUPT');continue;}
  const valid=kind==='PLAY'?target.table==='rankings'&&tour(target.pk)&&/^PLAY#[A-Za-z0-9_-]{1,100}$/.test(target.sk):
    kind==='RANK'?target.table==='rankings'&&tour(target.pk)&&target.sk==='ENTRY#'+p:
    kind==='CHALLENGE'?target.table==='users'&&/^CHALLENGE#[A-Za-z0-9_-]{1,100}$/.test(target.pk)&&target.sk==='STATE':
    kind==='TRANSFER'?target.table==='users'&&/^TRANSFER#[A-Za-z0-9_-]{1,100}$/.test(target.pk)&&target.sk==='STATE':
    target.table==='users'&&/^PURCHASE#APPLE#\d{1,32}$/.test(target.pk)&&target.sk==='OWNER';
  if(!valid){problem('REFERENCE_CORRUPT');continue;}
  const row=(target.table==='users'?userRows:rankRows).get(key(target.pk,target.sk));
  const owner=row?.data.playerId??row?.data.context?.playerId??row?.data.confirmation?.context?.playerId??subs.get(row?.data.context?.sub)??tokens.get(row?.data.appAccountToken?.toLowerCase?.());
  if(owner&&owner!==p){problem('REFERENCE_OWNER_MISMATCH');continue;}
  const t=hash(target),old=refOwners.get(t);if(old&&old!==p)problem('CONFLICTING_REFERENCE_OWNER');refOwners.set(t,p);
  if(kind==='CHALLENGE'||kind==='TRANSFER')exchangeIds.add(hash(target.pk.slice(target.pk.indexOf('#')+1)));
 }
 for(const [p,r] of accounts){
  const a=r.data,plan=plans.get(p);
  if(requireUsername&&!id(plan.username))problem('COGNITO_USERNAME_REVIEW');
  if(a.authUsername&&plan.username!==a.authUsername)problem('COGNITO_USERNAME_CONFLICT');
  if(a.appleLookup){const lookup=userRows.get(key(a.appleLookup,'LINK'));if(lookup?.data?.playerId!==p||lookup.data.linkId!==a.appleLinkId)problem('APPLE_LOOKUP_REVIEW');}
  const token=purchaseTokenKey(a.appAccountToken),old=userRows.get(key(token.pk,token.sk));
  if(old){if(old.data.playerId!==p)problem('PURCHASE_TOKEN_CONFLICT');}
  else plan.actions.push(put(token,null,{playerId:p}));
 }
 for(const r of userRows.values()){
  const d=r.data,t=k('users',r.pk,r.sk);
  if(r.pk.startsWith('USER#')){if(!known(r.pk.slice(5)))problem('ORPHAN_USER_PARTITION');continue;}
  if(r.pk.startsWith('AUTH#')){if(!known(d.playerId)||subs.get(r.pk.slice(5))!==d.playerId||r.sk!=='LINK')problem('ORPHAN_COGNITO_LOOKUP');continue;}
  if(r.pk.startsWith('PURCHASE_TOKEN#')){if(!known(d.playerId)||purchaseTokenKey(accounts.get(d.playerId).data.appAccountToken).pk!==r.pk||r.sk!=='LINK')problem('ORPHAN_PURCHASE_TOKEN');continue;}
  if(r.pk.startsWith('REGISTER#')){
   const p=d.context?.playerId;if(!player(p))continue;
   if(d.state==='COMPLETE'&&(!known(p)||accounts.get(p).data.registrationId!==r.pk.slice(9)))problem('REGISTER_REVIEW_REQUIRED');
   if(d.state==='RESERVED')problem('REGISTRATION_IN_PROGRESS');
   if(!['COMPLETE','ISSUED','RESERVED'].includes(d.state))problem('REGISTRATION_REVIEW_REQUIRED');continue;
  }
  if(r.pk.startsWith('CHALLENGE#')){
   const p=d.context?.playerId??subs.get(d.context?.sub)??refOwners.get(hash(t));if(p){add(p,'CHALLENGE',t);exchangeIds.add(hash(r.pk.slice(10)));}else problem('CHALLENGE_OWNER_REVIEW');continue;
  }
  if(r.pk.startsWith('TRANSFER#')){
   if(d.state==='PROCESSING')problem('TRANSFER_IN_PROGRESS');
   const p=d.confirmation?.context?.playerId??refOwners.get(hash(t));
   if(p){add(p,'TRANSFER',t);exchangeIds.add(hash(r.pk.slice(9)));}else if(d.state!=='ISSUED')problem('TRANSFER_OWNER_REVIEW');else exchangeIds.add(hash(r.pk.slice(9)));
   continue;
  }
  if(r.pk.startsWith('APPLE_EXCHANGE#'))continue;
  if(r.pk.startsWith('PURCHASE#APPLE#')){
   if(r.sk!=='OWNER'||!/^\d{1,32}$/.test(r.pk.slice(15))||d.transactionId!==r.pk.slice(15)||typeof d.granted!=='boolean'){problem('PURCHASE_REVIEW_REQUIRED');continue;}
   if(d.retired){if(d.playerId||d.appAccountToken)problem('RETIRED_PURCHASE_HAS_IDENTITY');continue;}
   const tokenOwner=typeof d.appAccountToken==='string'?tokens.get(d.appAccountToken.toLowerCase()):null,p=d.playerId??tokenOwner;
   if(!p||tokenOwner!==p||!known(p)){problem('PURCHASE_OWNER_REVIEW');continue;}
   add(p,'PURCHASE',t);
   if(!d.playerId)plans.get(p).actions.push(put(t,r,{...d,playerId:p}));
   continue;
  }
  if(r.pk.startsWith('APPLE#')){if(!known(d.playerId)||accounts.get(d.playerId).data.appleLookup!==r.pk||r.sk!=='LINK')problem('ORPHAN_APPLE_LOOKUP');continue;}
  if(r.pk.startsWith('ACCOUNT_WORK#')){problem('ACCOUNT_WORK_IN_PROGRESS');if(d.playerId)player(d.playerId);continue;}
  if(r.pk.startsWith('DELETE#')){if(d.playerId)player(d.playerId);if(d.state!=='COMPLETED'||d.playerId)problem('DELETION_IN_PROGRESS');continue;}
  if(r.pk.startsWith('RATE#')&&Number.isSafeInteger(d.expiresAt)&&(/^(SALT|COUNT#[a-f0-9]{64})$/).test(r.sk))continue;
  if(r.pk.startsWith('APPLE_NOTIFICATION#')||r.pk.startsWith('APPLE_AUTH_EVENT#'))continue;
  problem('UNKNOWN_USER_PARTITION');
 }
 for(const r of userRows.values())if(r.pk.startsWith('APPLE_EXCHANGE#')&&!exchangeIds.has(r.pk.slice(15)))problem('EXCHANGE_OWNER_REVIEW');
 const playOwners=new Map();
 for(const r of rankRows.values())if(tour(r.pk)&&r.sk.startsWith('PLAY#')){const t=k('rankings',r.pk,r.sk),p=r.data.playerId;if(known(p)){playOwners.set(key(r.pk,r.sk),p);add(p,'PLAY',t);}else problem('PLAY_OWNER_REVIEW');}
 for(const r of rankRows.values()){
  if(r.pk.startsWith('CURSOR#')){if(!known(r.pk.slice(7)))problem('CURSOR_OWNER_REVIEW');continue;}
  if(r.pk==='OPS#RANKING')continue;
  if(!tour(r.pk)){problem('UNKNOWN_RANKING_PARTITION');continue;}
  if(r.sk==='INFO'||/^(COURSE|PUZZLES|SETTLEMENT)#/.test(r.sk)||r.sk.startsWith('PLAY#'))continue;
  if(r.sk.startsWith('ENTRY#')){const p=r.sk.slice(6);if(r.data.playerId!==p)problem('RANK_OWNER_REVIEW');add(p,'RANK',k('rankings',r.pk,r.sk));continue;}
  const operation=/^OP#(?:ENTRY|PLAY|RESULT)#([A-Za-z0-9_-]{12})#/.exec(r.sk);
  if(operation){const p=operation[1];add(p,'RANK',k('rankings',r.pk,'ENTRY#'+p));continue;}
  const proof=/^PROOF#([A-Za-z0-9_-]{1,100})#/.exec(r.sk);
  if(proof){const t=k('rankings',r.pk,'PLAY#'+proof[1]),p=playOwners.get(key(t.pk,t.sk))??refOwners.get(hash(t));if(!p)problem('PROOF_OWNER_REVIEW');else add(p,'PLAY',t);continue;}
  problem('UNKNOWN_RANKING_ROW');
 }
 // De-duplicate reference writes for repeated operation rows.
 for(const p of plans.values())p.actions=[...new Map(p.actions.map(a=>[JSON.stringify([a.table,a.pk,a.sk]),a])).values()];
 return {issues,plans:[...plans.values()],playerIds:[...allPlayers],accounts:accounts.size,missing: [...plans.values()].reduce((n,p)=>n+p.actions.length,0)};
}
async function applyIndex(db,report){
 need(Object.keys(report.issues).length===0,'INDEX_REVIEW_REQUIRED',503);
 for(const p of report.plans){
  // Compare AUTH version in every batch. Operator must freeze all writers, including old Lambda versions.
  for(let i=0;i<p.actions.length;i+=30)await db.transact([check(u(p.playerId,'AUTH'),p.auth),...p.actions.slice(i,i+30)]);
 }
}
async function certifyIndex(db,report){
 need(!Object.keys(report.issues).length&&report.missing===0,'INDEX_REVIEW_REQUIRED',503);
 for(const p of report.plans){
  if(p.auth.data.erasureIndexVersion===2&&p.auth.data.authUsername===p.username)continue;
  need(id(p.username),'COGNITO_USERNAME_REQUIRED',503);
  await db.transact([put(u(p.playerId,'AUTH'),p.auth,{...p.auth.data,authUsername:p.username,erasureIndexVersion:2})]);
 }
}
async function auditRestore(report,tombstones,now,{backupAt,maxAge=35*86400}={}){
 need(Number.isSafeInteger(now)&&Number.isSafeInteger(backupAt)&&backupAt<=now&&now-backupAt<=maxAge,'RESTORE_WINDOW_INVALID',503);
 need(!Object.keys(report.issues).length&&report.missing===0&&report.plans.every(p=>p.auth.data.erasureIndexVersion===2),'RESTORE_INVENTORY_REVIEW',503);
 let excluded=0;for(const p of report.playerIds)if(await tombstones.contains(p,now))excluded++;
 return {checked:report.playerIds.length,excluded,allowed:excluded===0};
}
module.exports={inventory,applyIndex,certifyIndex,auditRestore};
