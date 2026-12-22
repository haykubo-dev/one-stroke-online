'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const ts=require('../../infra/node_modules/typescript');
const {startLocal}=require('../local/server.cjs');
// Compile only repository TS files for Node contract tests. Browser globals below are test doubles.
require.extensions['.ts']=(module,file)=>{
 const source=fs.readFileSync(file,'utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:false}}).outputText;
 module._compile(js,file);
};
const {derSignature,encode64,decode64}=require('../../src/services/online/localKey.ts');
const {makeOutbox,differences,due,snapshot}=require('../../src/services/online/syncModel.ts');
const {createPlayer}=require('../../src/features/player/playerStorage.ts');
const {openLocalScope,storage,atomic}=require('../../src/features/storage/repository.ts');
const {playerManager}=require('../../src/features/player/playerManager.ts');
const {saveClearRecord,loadProgress}=require('../../src/features/puzzle/progressStorage.ts');
const {commitClear}=require('../../src/features/puzzle/clearCommit.ts');
const {LocalOnline}=require('../../src/services/online/localSession.ts');

test('Web Crypto P-256 raw signature converts to the backend DER contract; malformed payload rejected',async()=>{
 const crypto=require('node:crypto'),{verify}=require('../src/core.cjs');
 const pair=await globalThis.crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
 const j=await globalThis.crypto.subtle.exportKey('jwk',pair.publicKey);
 const message=crypto.randomBytes(32);
 const raw=await globalThis.crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,message);
 const key={kty:j.kty,crv:j.crv,x:j.x,y:j.y},payload=encode64(message);
 assert.equal(pair.privateKey.extractable,false);
 assert(verify(key,payload,encode64(derSignature(new Uint8Array(raw)))));
 assert(!verify(key,encode64(Buffer.from('different')),encode64(derSignature(new Uint8Array(raw)))));
 assert.throws(()=>derSignature(new Uint8Array(63)));
 assert.throws(()=>decode64('bad!'));
 assert.deepEqual(Buffer.from(decode64(payload)),message);
});

test('sync model excludes official assets/profile, snapshots changed stages, blocks disappearing records',()=>{
 const p=createPlayer(123456789);p.resources.luxCount=100;p.profile.playerName='Test';
 const a=snapshot(p,[],[]);
 assert.equal(makeOutbox(a,a,2,'op',1),null);
 const b=snapshot(p,[{puzzleId:'s01_001',bestTimeMs:500,bestStars:3,clearCount:2}],[]);
 const out=makeOutbox(b,a,2,'op',1);
 assert.deepEqual(Object.keys(out.payload.changes),['classicProgress']);
 assert.deepEqual(out.payload.changes.classicProgress[0],{stageId:'s01_001',cleared:true,stars:3,bestTimeMs:500,clearCount:2});
 assert(!JSON.stringify(out).includes('luxCount'));assert(!JSON.stringify(out).includes('Test'));
 assert.throws(()=>differences(a,b),/LOCAL_PROGRESS_MISSING/);
 assert(!due(1,900000,900000));assert(due(1,900000,900001));assert(due(100,900000,1));
});

test('real local HTTP: client registration replay, bind, atomic journal, sync replay and concurrent edits, reload key, no play traffic',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'oso-ui-api-'));let app;
 const nativeFetch=globalThis.fetch,backing=new Map([['one_stroke_player_v1','old-preview-data']]),keyStore=new Map();
 const fakeStorage={getItem:k=>backing.get(k)??null,setItem:(k,v)=>backing.set(k,v),removeItem:k=>backing.delete(k)};
 const win=new EventTarget();win.location={origin:'http://127.0.0.1:5173'};win.isSecureContext=true;
 globalThis.window=win;globalThis.localStorage=fakeStorage;
 Object.defineProperty(globalThis,'navigator',{value:{language:'ja',onLine:true},configurable:true});
 // Minimal IDB double: persist the actual non-extractable Node Web Crypto key object, never its bytes.
 globalThis.indexedDB={open(){
  const req={};
  queueMicrotask(()=>{
   req.result={close(){},transaction(){
    const tx={objectStore(){return {get(k){const r={};queueMicrotask(()=>{r.result=keyStore.get(k);r.onsuccess();});return r;},add(v,k){queueMicrotask(()=>{keyStore.set(k,v);tx.oncomplete();});}};}};
    return tx;
   }};
   req.onsuccess();
  });return req;
 }};
 let allowed=true,dropRegistration=true,dropSync=false,dropRedeem=false,requests=[];
 globalThis.fetch=async(input,init)=>{
  const url=new URL(input,'http://127.0.0.1:5173');assert.equal(url.origin,'http://127.0.0.1:5173');
  requests.push({path:url.pathname,body:init?.body,op:init?.headers?.['Idempotency-Key']});
  const response=await nativeFetch(app.origin+url.pathname,init);
  if(dropRegistration&&url.pathname==='/v1/auth/guest/register'){assert.equal(response.status,201);dropRegistration=false;throw Error('lost response');}
  if(dropSync&&url.pathname==='/v1/me/sync'){assert.equal(response.status,200);dropSync=false;playerManager.grant('hint');allowed=false;throw Error('lost response during play');}
  if(dropRedeem&&url.pathname==='/v1/me/lux-redemptions'){assert.equal(response.status,200);dropRedeem=false;throw Error('lost exchange response');}
  return response;
 };
 const meta=()=>JSON.parse(storage.getItem('online_state_v1'));
 try{
  app=await startLocal({port:0,file:path.join(tmp,'dev.sqlite')});
  openLocalScope(fakeStorage);
  assert.equal(storage.getItem('one_stroke_player_v1'),null);
  assert.throws(()=>atomic(()=>{storage.setItem('rollback','value');throw Error('rollback');}));assert.equal(storage.getItem('rollback'),null);
  let client=new LocalOnline(()=>allowed);
  await assert.rejects(client.register('Developer','fox'),/NETWORK_ERROR/);
  const pending=meta().registration;assert(pending.proof);assert(!pending.result);assert.equal(keyStore.size,1);
  await client.register('Ignored draft','cat');assert(client.ready);
  const reg=meta().registration;assert.equal(reg.playerId,pending.playerId);assert.equal(reg.operationId,pending.operationId);
  assert.equal(playerManager.get().profile.playerName,'Developer');
  assert.equal(playerManager.get().profile.iconId,'fox');
  assert.equal(playerManager.get().profile.playerId.length,12);
  assert.equal(backing.get('one_stroke_player_v1'),'old-preview-data');
  assert(!keyStore.get(reg.playerId).privateKey.extractable);
  assert.throws(()=>playerManager.grant('lux'));
  await client.sync();assert.equal(meta().syncVersion,1);assert(meta().lastAuto!==null);
  const startCount=requests.length;await client.sync(true);assert.equal(requests.length,startCount);
  // Exercise real clear path; repeated completion carries same ID and never increments twice.
  const clear={clearId:'clear-1',stageId:'s01_001',difficulty:'BEGINNER',challenge:false,result:{puzzleId:'s01_001',clearTimeMs:1500,undoCount:0,hintUsed:false},stars:3,previousStars:null};
  commitClear(clear);commitClear(clear);assert.equal(loadProgress()[0].clearCount,1);
  const beforePlay=requests.length;allowed=false;await client.sync();assert.equal(requests.length,beforePlay);allowed=true;
  // Initial automatic start is still inside the minimum interval if attempted immediately.
  await client.sync();assert.equal(requests.length,beforePlay);
  dropSync=true;
  await assert.rejects(client.sync(true),/NETWORK_DEFERRED/);
  const saved=meta().outbox;assert(saved);assert.equal(saved.payload.baseSyncVersion,1);assert.equal(meta().syncVersion,1);
  assert.equal(saved.captured.classicProgress[0].clearCount,1);
  allowed=true;await client.sync(true);assert.equal(meta().syncVersion,2);assert.equal(meta().outbox,null);
  assert(client.status().dirty);assert.equal(playerManager.get().resources.hintCount,6);
  assert.deepEqual(makeOutbox(snapshot(playerManager.get(),loadProgress(),[]),meta().ack,2,'next',1).payload.changes.freeInventory,{HINT:6});
  await client.sync(true);assert.equal(meta().syncVersion,3);assert.equal(client.status().dirty,false);
  const matches=requests.filter(x=>x.path==='/v1/me/sync'&&x.op===saved.operationId);assert.equal(matches.length,2);assert.equal(matches[0].body,matches[1].body);
  const backup=await client.checkBackup();assert.equal(backup.version,3);assert.equal(backup.classic,1);
  await client.changeIcon('cat');assert.equal(playerManager.get().profile.iconId,'cat');
  await app.close();app=await startLocal({port:0,file:path.join(tmp,'dev.sqlite'),clock:()=>Date.now()+120000});
  client=new LocalOnline(()=>allowed);assert(client.ready);assert.equal((await client.checkBackup()).version,3);
  assert.equal(keyStore.size,1);assert(!JSON.stringify(meta()).includes('accessToken'));
  const {LocalStore}=require('../local/sqlite-store.cjs'),{grantFixture}=require('../local/economy-fixture.cjs');
  const A=require('../../src/features/player/officialAssets.ts'),{u}=require('../src/core.cjs');
  const db=new LocalStore(path.join(tmp,'dev.sqlite'));
  try{
   const before=playerManager.get(),p=reg.playerId;
   assert.equal(await grantFixture(db,p),true);assert.equal(await grantFixture(db,p),false);
   await client.refreshAssets();assert.equal(playerManager.get().resources.luxCount,50);assert.equal(playerManager.get().rank.totalExp,before.rank.totalExp+10);
   await client.refreshAssets();assert.equal(playerManager.get().rank.totalExp,before.rank.totalExp+10);assert.equal(A.pendingReceipts().length,2);
   dropRedeem=true;const stamina=playerManager.get().resources.stamina;
   await assert.rejects(client.redeem('stamina_1'),/NETWORK_ERROR/);
   const journal=client.redemptionPending;assert(journal);assert.equal((await db.get(u(p,'WALLET'))).data.luxBalance,45);
   await assert.rejects(client.redeem('hint_1'),/REDEMPTION_PENDING/);
   await client.refreshAssets();const received=playerManager.get().resources.stamina;assert.equal(received,stamina+1);
   await client.redeem('stamina_1');assert.equal(playerManager.get().resources.stamina,received);assert.equal(client.redemptionPending,null);
   const replays=requests.filter(x=>x.op===journal.operationId);assert.equal(replays.length,2);assert.equal(replays[0].body,replays[1].body);
   await client.redeem('hint_1');assert.equal(playerManager.get().resources.luxCount,35);
   const free=playerManager.get().resources.hintCount;const requestsBefore=requests.length;
   assert(playerManager.spend('hint',free));assert.equal(A.availablePaid('HINT'),1);assert(playerManager.spend('hint'));assert.equal(A.availablePaid('HINT'),0);assert.equal(requests.length,requestsBefore);
   assert.deepEqual(A.outstandingConsumption(),[{itemId:'HINT',usedTotal:1}]);
   await client.sync(true);assert.equal((await db.get(u(p,'INVENTORY#PAID'))).data.items.HINT.serverBalance,0);assert.equal(A.pendingReceipts().length,0);assert.equal(A.outstandingConsumption().length,0);
   const savedBackup=await client.checkBackup();assert.equal(savedBackup.version,4);
   await client.refreshAssets();assert.equal(playerManager.get().resources.stamina,received);assert.equal(A.pendingReceipts().length,0);
  }finally{db.close();}
 }finally{globalThis.fetch=nativeFetch;if(app)await app.close();fs.rmSync(tmp,{recursive:true,force:true});}
});
