'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {MemoryStore}=require('./memory.cjs');
const {createAccounts,linkSigningPayload}=require('../src/accounts.cjs');
const {createHandler}=require('../src/api.cjs');
const {createKmsVault}=require('../src/account-vault.cjs');
const C=require('../src/core.cjs'),A=require('../src/auth.cjs');
const pair=()=>crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const sign=(p,x)=>crypto.sign('sha256',Buffer.from(x,'base64url'),p.privateKey).toString('base64url');
const pub=p=>p.publicKey.export({format:'jwk'});
const p='aB3kL9mN2xYz',config={issuer:'fixture',clientId:'fixture'},now=Date.parse('2026-12-23T01:00:00Z');
async function setup(){
 const db=new MemoryStore(),key=pair(),claims={iss:'fixture',client_id:'fixture',token_use:'access',sub:'old-sub',origin_jti:'old-origin',jti:'jwt',exp:C.sec(now)+3600,iat:C.sec(now)};
 const identity={ensureGuest:async username=>username==='initial'?'old-sub':'new-sub',removeSubject:async()=>{}};
 const c=await A.issueRegistration(db,{playerId:p,playerName:'Tester',iconId:'fox',installationId:'old',publicKey:pub(key)},now);
 await A.register(db,{ensureGuest:async()=>claims.sub},{registrationId:c.registrationId,signature:sign(key,c.signingPayload)},'reg',now);
 const ctx=await A.authorize(db,claims,config,now,false),s=await A.issueBind(db,ctx,{purpose:'SESSION_BIND'},now);await A.bind(db,ctx,{challengeId:s.challengeId,signature:sign(key,s.signingPayload)},now);
 const fixture=new Map(),keyMaterial=crypto.randomBytes(32),revoked=[],records=new Map();
 const apple={exchange:async b=>{const x=fixture.get(b.identityToken);C.need(x&&x.nonce===b.nonce&&b.authorizationCode===x.code,'INVALID_APPLE_IDENTITY',403);return {subject:x.subject,revocationToken:'token-'+x.subject};},revoke:async token=>revoked.push(token),notification:async payload=>{C.need(payload==='verified-notification','INVALID_APPLE_NOTIFICATION',403);return {subject:'apple-a',type:'consent-revoked',eventId:'fixture-event',eventTime:C.sec(now)+1};}};
 const vault={encrypt:async(token,x)=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',keyMaterial,iv);cipher.setAAD(Buffer.from(x.linkId));return {iv:iv.toString('hex'),tag:((body)=>body)(Buffer.concat([cipher.update(token),cipher.final()]).toString('hex')),auth:cipher.getAuthTag().toString('hex')};},decrypt:async(v,x)=>{const d=crypto.createDecipheriv('aes-256-gcm',keyMaterial,Buffer.from(v.iv,'hex'));d.setAAD(Buffer.from(x.linkId));d.setAuthTag(Buffer.from(v.auth,'hex'));return Buffer.concat([d.update(Buffer.from(v.tag,'hex')),d.final()]).toString();}};
 const erasure={purge:async player=>{const rows=await db.list('users','USER#'+player,'');const deleteRows=rows.filter(r=>r.sk!=='AUTH');if(deleteRows.length)await db.transact(deleteRows.map(r=>C.del(C.u(player,r.sk),r)));},verify:async player=>(await db.list('users','USER#'+player,'')).every(r=>r.sk==='AUTH')};
 const tombstones={record:async(player,expiresAt)=>records.set(crypto.createHmac('sha256',keyMaterial).update(player).digest('hex'),expiresAt)};
 const accounts=createAccounts(db,{apple,vault,identity,erasure,tombstones}),handler=createHandler({db,identity,config,clock:()=>now,rate:async()=>{},accounts});
 async function call(route,body,op,headers={},auth=claims,params){const r=await handler({routeKey:route,headers:{'content-type':'application/json',...(op?{'idempotency-key':op}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{}),pathParameters:params,requestContext:{requestId:'fixture',http:{sourceIp:'127.0.0.1'},authorizer:{jwt:{claims:auth}}}});return {status:r.statusCode,...JSON.parse(r.body)};}
 async function proof(purpose,op,body={},signer=key){const r=await call('POST /v1/auth/challenges',{purpose,operationId:op,fingerprint:C.hash(body)});assert.equal(r.status,200);const ch=r.data;return {ch,headers:{'x-oso-challenge':ch.challengeId,'x-oso-signature':sign(signer,ch.signingPayload)}};}
 async function link(op='link-one',subject='apple-a'){const {ch,headers}=await proof('APPLE_LINK',op);const token=crypto.randomUUID(),code=crypto.randomUUID();fixture.set(token,{nonce:ch.appleNonce,code,subject});const body={challengeId:ch.challengeId,identityToken:token,authorizationCode:code};headers['x-oso-signature']=sign(key,linkSigningPayload(ch.signingPayload,body));return {r:await call('PUT /v1/me/apple-link',body,op,headers),body,headers};}
 return {db,key,claims,accounts,call,proof,link,fixture,apple,records,revoked,erasure};
}
test('05 first reward, encrypted token, identical replay; 06 wrong proof rejected, revoke and re-link no reward',async()=>{
 const e=await setup(),{r,body,headers}=await e.link();assert.equal(r.status,200);assert.equal(r.data.reward.amount,5);assert.deepEqual((await e.call('PUT /v1/me/apple-link',body,'link-one',headers)).data,r.data);
 assert.equal(JSON.stringify([...e.db.items]).includes('token-apple-a'),false);
 const bad=await e.proof('APPLE_UNLINK','unlink',{},pair());assert.equal((await e.call('DELETE /v1/me/apple-link',undefined,'unlink',bad.headers)).status,403);
 const good=await e.proof('APPLE_UNLINK','unlink');assert.equal((await e.call('DELETE /v1/me/apple-link',undefined,'unlink',good.headers)).status,200);assert.deepEqual(e.revoked,['token-apple-a']);
 assert.equal((await e.link('again')).r.data.reward,null);
});
test('07-09 verify fresh key, transfer keeps player, old JWT rejected, replay safe',async()=>{
 const e=await setup();assert.equal((await e.link()).r.status,200);const key=pair();
 const a=await e.call('POST /v1/transfers/start',{installationId:'new',publicKey:pub(key)});assert.equal(a.status,200);const t=a.data;
 e.fixture.set('token',{nonce:t.appleNonce,code:'code',subject:'apple-a'});
 const b={transferId:t.transferId,identityToken:'token',authorizationCode:'code',signature:sign(pair(),t.signingPayload)};
 assert.equal((await e.call('POST /v1/transfers/verify',b)).status,403);b.signature=sign(key,t.signingPayload);
 const v=await e.call('POST /v1/transfers/verify',b);assert.equal(v.status,200);assert.equal((await e.call('GET /v1/me')).status,200);
 const complete={transferId:t.transferId,signature:sign(key,v.data.confirmationPayload)};
 const done=await e.call('POST /v1/transfers/complete',complete,'complete');assert.equal(done.status,200);assert.equal(done.data.playerId,p);assert.equal(done.data.deviceGeneration,2);assert.deepEqual((await e.call('POST /v1/transfers/complete',complete,'complete')).data,done.data);assert.equal((await e.call('GET /v1/me')).status,403);
});
test('10-11 receipt binding, async deletion, fail-closed proof and 42 day record',async()=>{
 const e=await setup();await e.link();const receipt=crypto.randomBytes(32).toString('base64url'),op=crypto.randomUUID(),b={confirmed:true,receiptBinding:C.hash(receipt)};
 const {headers}=await e.proof('ACCOUNT_DELETE',op,b);
 assert.equal((await e.call('POST /v1/me/deletion',{...b,receiptBinding:C.hash('wrong')},op,headers)).status,403);
 assert.equal((await e.call('POST /v1/me/deletion',b,op,headers)).status,202);
 assert.equal((await e.call('GET /v1/me')).status,403);
 const status=async secret=>e.call('GET /v1/deletions/{id}',undefined,undefined,{'x-oso-deletion-receipt':secret},null,{id:op});
 assert.equal((await status('wrong')).status,403);assert.equal((await status(receipt)).data.deletionStatus,'PROCESSING');
 await e.accounts.runWork(now);assert.equal((await status(receipt)).data.deletionStatus,'COMPLETED');assert.equal(await e.db.get(C.u(p,'AUTH')),null);assert.equal([...e.records.values()][0],C.sec(now)+42*86400);
});
test('Apple external notice invalid signature rejected, valid event disables recovery',async()=>{
 const e=await setup();await e.link();await assert.rejects(e.accounts.notify('fake',now),{code:'INVALID_APPLE_NOTIFICATION'});
 await e.accounts.notify('verified-notification',now+2000);assert.equal((await e.call('GET /v1/me')).data.appleLinkStatus,'UNLINKED');
});
test('KMS adapter binds a context and dedicated ARN without plaintext output',async()=>{
 const arn='arn:aws:kms:ap-northeast-1:123456789012:key/12345678-1234-1234-1234-123456789012',calls=[];
 const sdk={EncryptCommand:class{constructor(input){this.input=input;}},DecryptCommand:class{constructor(input){this.input=input;}}};
 const vault=createKmsVault({send:async cmd=>{calls.push(cmd.input);return cmd.input.Plaintext?{KeyId:arn,CiphertextBlob:Buffer.from('cipher')}:{KeyId:arn,Plaintext:Buffer.from('token')};}},sdk,{keyArn:arn,environment:'dev'});
 const x={playerId:p,linkId:'random-link'},v=await vault.encrypt('token',x);assert.equal(JSON.stringify(v).includes('token'),false);assert.equal(await vault.decrypt(v,x),'token');assert.deepEqual(calls[0].EncryptionContext,calls[1].EncryptionContext);assert.equal(JSON.stringify(calls[0].EncryptionContext).includes(p),false);
});
test('Apple adapter rejects tampered or wrong-audience token, checks nonce and parses notification without exp',async()=>{
 const {createAppleAccountVerifier}=require('../src/apple-account-verifier.cjs');
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),jwk={...rsa.publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'};
 const jwt=payload=>{const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),message=b64({alg:'RS256',kid:'test'})+'.'+b64(payload);return message+'.'+crypto.sign('RSA-SHA256',Buffer.from(message),rsa.privateKey).toString('base64url');};
 const claims={iss:'https://appleid.apple.com',aud:'fixture-app',iat:C.sec(now),exp:C.sec(now)+60,sub:'abc',nonce:'nonce'};
 const verifier=createAppleAccountVerifier({clientId:'fixture-app',clientSecret:async()=>'fixture',clock:()=>now,journal:{run:async(_id,_ctx,fn)=>fn()},fetcher:async url=>({ok:true,json:async()=>url.endsWith('/keys')?{keys:[jwk]}:{id_token:jwt(claims),refresh_token:'fixture-refresh'}})});
 const request={identityToken:jwt(claims),authorizationCode:'code',nonce:'nonce',operationId:'op'};
 assert.equal((await verifier.exchange(request)).subject,'abc');
 await assert.rejects(verifier.exchange({...request,nonce:'evil'}),{code:'INVALID_APPLE_IDENTITY'});
 await assert.rejects(verifier.exchange({...request,identityToken:jwt({...claims,aud:'other'})}),{code:'INVALID_APPLE_IDENTITY'});
 const notice=jwt({iss:claims.iss,aud:claims.aud,iat:claims.iat,jti:'event-id',events:{sub:'abc',type:'account-deleted',event_time:claims.iat}});
 assert.equal((await verifier.notification(notice)).type,'account-deleted');
 await assert.rejects(verifier.notification(notice.slice(0,-8)+'aaaaaaaa'),{code:'INVALID_APPLE_IDENTITY'});
});
test('unlink failure remains pending, recovery worker completes later; same proof cannot authorize another operation',async()=>{
 const e=await setup();await e.link();
 const revoke=e.apple.revoke;e.apple.revoke=async()=>{throw Error('fixture unavailable');};
 const {headers}=await e.proof('APPLE_UNLINK','one');
 assert.equal((await e.call('DELETE /v1/me/apple-link',undefined,'other',headers)).status,403);
 assert.equal((await e.call('DELETE /v1/me/apple-link',undefined,'one',headers)).status,202);
 assert.equal((await e.call('GET /v1/me')).data.appleLinkStatus,'UNLINKING');
 await e.accounts.runWork(now);assert.equal((await e.call('GET /v1/me')).data.appleLinkStatus,'UNLINKING');
 e.apple.revoke=revoke;await e.accounts.runWork(now);assert.equal((await e.call('GET /v1/me')).data.appleLinkStatus,'UNLINKED');
});
test('erasure failure cannot produce completed receipt and purchase owner fixture remains retained',async()=>{
 const e=await setup();const owner=C.k('users','PURCHASE#APPLE#123','OWNER');
 await e.db.transact([C.put(owner,null,{granted:true,transactionId:'123'})]);
 const op=crypto.randomUUID(),receipt=crypto.randomBytes(32).toString('base64url'),b={confirmed:true,receiptBinding:C.hash(receipt)},pr=await e.proof('ACCOUNT_DELETE',op,b);
 assert.equal((await e.call('POST /v1/me/deletion',b,op,pr.headers)).status,202);
 const original=e.erasure.purge;e.erasure.purge=async()=>{throw Error('fixture failed');};
 const status=()=>e.call('GET /v1/deletions/{id}',undefined,undefined,{'x-oso-deletion-receipt':receipt},null,{id:op});
 await e.accounts.runWork(now);assert.equal((await status()).data.deletionStatus,'PROCESSING');
 e.erasure.purge=original;await e.accounts.runWork(now);assert.equal((await status()).data.deletionStatus,'COMPLETED');assert.equal(C.data(await e.db.get(owner)).granted,true);
});
test('independent deletion exclusion writes only HMAC and checks logical expiry',async()=>{
 const {createDeletionExclusion}=require('../src/deletion-exclusion.cjs'),rows=new Map(),store={put:async(k,v)=>rows.set(k,v),get:async k=>rows.get(k)};
 const a=createDeletionExclusion({environment:'dev',key:Buffer.alloc(32,1),store});
 await a.record(p,100);assert.equal(JSON.stringify([...rows]).includes(p),false);
 assert.equal(await a.contains(p,99),true);assert.equal(await a.contains(p,100),false);
 const b=createDeletionExclusion({environment:'prod',key:Buffer.alloc(32,1),store});assert.equal(await b.contains(p,99),false);
});
test('exchange journal replays encrypted result, refuses ambiguous exchange and conflicting fingerprint',async()=>{
 const {createExchangeJournal}=require('../src/account-exchange-journal.cjs'),db=new MemoryStore(),vault={encrypt:async v=>({ciphertext:Buffer.from(v).toString('hex')}),decrypt:async v=>Buffer.from(v.ciphertext,'hex').toString()};
 const j=createExchangeJournal(db,vault,()=>now),ctx={subject:'abc',nonce:'nonce',authorizationCodeHash:C.hash('code')};let count=0;
 const exchange=async()=>{count++;return {subject:'abc',revocationToken:'secret'};};
 assert.equal((await j.run('op',ctx,exchange)).revocationToken,'secret');assert.equal((await j.run('op',ctx,exchange)).revocationToken,'secret');assert.equal(count,1);
 await assert.rejects(j.run('op',{...ctx,nonce:'wrong'},exchange),{code:'IDEMPOTENCY_CONFLICT'});
 await assert.rejects(j.run('lost',ctx,async()=>{throw Error('lost');}));
 await assert.rejects(j.run('lost',ctx,exchange),{code:'APPLE_EXCHANGE_REAUTH_REQUIRED'});
});
test('typed browser client produces exact request-bound signature and deletion receipt',async()=>{
 const {AccountClient}=await import('../../src/services/online/accountClient.ts');
 const e=await setup(),client=new AccountClient({request:async(method,path,o={})=>{
  const params=path.startsWith('/v1/deletions/')?{id:path.split('/').at(-1)}:undefined;
  const r=await e.call(method+' '+(params?'/v1/deletions/{id}':path),o.body,o.operationId,{...(o.accountProof?{'x-oso-challenge':o.accountProof.challengeId,'x-oso-signature':o.accountProof.signature}:{}),...(o.deletionReceipt?{'x-oso-deletion-receipt':o.deletionReceipt}:{})},o.publicRoute?null:e.claims,params);
  return {httpStatus:r.status,envelope:r};
 }});
 const signer={publicKey:pub(e.key),sign:async payload=>sign(e.key,payload)};
 const result=await client.link(signer,'client-op',async nonce=>{e.fixture.set('idtoken',{nonce,code:'code',subject:'apple-a'});return {identityToken:'idtoken',authorizationCode:'code'};});
 assert.equal(result.reward.amount,5);
 const journal=client.newDeletionJournal();assert.equal((await client.deleteAccount(signer,journal)).deletionStatus,'PROCESSING');
 await e.accounts.runWork(now);assert.equal((await client.deletionStatus(journal)).deletionStatus,'COMPLETED');
});
test('auth notification HTTP adapter requires valid signed payload and never accepts malformed JSON',async()=>{
 const {createAppleAuthNotificationHandler}=require('../src/apple-auth-notifications.cjs'),e=await setup();
 await e.link();const h=createAppleAuthNotificationHandler(e.accounts,()=>now+2000);
 const event=body=>({headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await h(event({payload:'fake'}))).statusCode,403);
 assert.equal((await h(event({payload:'verified-notification',extra:1}))).statusCode,400);
 assert.equal((await h(event({payload:'verified-notification'}))).statusCode,200);
 assert.equal((await e.call('GET /v1/me')).data.appleLinkStatus,'UNLINKED');
});
