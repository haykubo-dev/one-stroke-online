'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const ts=require('../../infra/node_modules/typescript');
const source=fs.readFileSync(path.resolve(__dirname,'../../src/services/online/environment.ts'),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const m={exports:{}};new Function('exports','module',js)(m.exports,m);
const {resolveRuntimeConfig}=m.exports;
const {startLocal}=require('../local/server.cjs');
const dummy={VITE_OSO_AWS_API_ORIGIN:'https://example123.execute-api.ap-northeast-1.amazonaws.com',VITE_OSO_COGNITO_POOL_ID:'ap-northeast-1_Test123',VITE_OSO_COGNITO_CLIENT_ID:'testclient00000000000000000'};
test('preview never enables network even with AWS values present',()=>{
 for(const mode of ['development','production','preview'])assert.deepEqual(resolveRuntimeConfig(mode,dummy,true),{mode:'preview',apiEnabled:false});
});
test('local only works on dev server; no production mode is released',()=>{
 const c=resolveRuntimeConfig('local-api',dummy,true);assert.equal(c.apiOrigin,'http://127.0.0.1:5173');assert.equal(c.authMode,'local');
 assert.throws(()=>resolveRuntimeConfig('local-api',{},false));assert.throws(()=>resolveRuntimeConfig('aws-prod',dummy,false));assert.throws(()=>resolveRuntimeConfig('typo',dummy,true));
});
test('AWS mode rejects missing/malformed settings; dev proxy and direct signed app origin differ',()=>{
 assert.throws(()=>resolveRuntimeConfig('aws-dev',{},true));
 for(const target of ['http://example123.execute-api.ap-northeast-1.amazonaws.com','https://example.com','https://example123.execute-api.ap-northeast-1.amazonaws.com/bad','https://example123.execute-api.us-east-1.amazonaws.com','https://example123.execute-api.ap-northeast-1.amazonaws.com?x=1'])assert.throws(()=>resolveRuntimeConfig('aws-dev',{...dummy,VITE_OSO_AWS_API_ORIGIN:target},true));
 assert.throws(()=>resolveRuntimeConfig('aws-dev',{...dummy,VITE_OSO_COGNITO_POOL_ID:'us-east-1_TEST'},true));
 const dev=resolveRuntimeConfig('aws-dev',dummy,true),app=resolveRuntimeConfig('aws-dev',dummy,false);
 assert.equal(dev.transport,'loopback-proxy');assert.equal(dev.apiOrigin,'http://127.0.0.1:5173');assert.equal(app.transport,'direct-https');assert.equal(app.apiOrigin,dummy.VITE_OSO_AWS_API_ORIGIN);
 assert.equal(app.authMode,'cognito');
});
test('local HTTP registration → software proof → bind → sync, persistent DB, no token forgery',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oso-local-test-')),file=path.join(dir,'dev.sqlite');
 let app;
 const keys=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const sign=x=>crypto.sign('sha256',Buffer.from(x,'base64url'),keys.privateKey).toString('base64url');
 const playerId='aB3kL9mN2xYz';
 async function req(path,body,token,op,extra={}){
  const headers={...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{}),...(op?{'Idempotency-Key':op}:{}),...extra};
  const response=await fetch(app.origin+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
  const out=await response.json();return {status:response.status,code:out.result.code,data:out.data};
 }
 async function login(username){
  const ch=await req('/__oso_local/auth/challenge',{username});assert.equal(ch.status,200);
  const t=await req('/__oso_local/auth/respond',{sessionId:ch.data.sessionId,signature:sign(ch.data.signingPayload)});assert.equal(t.status,200);
  const token=t.data.accessToken;
  assert.equal((await req('/v1/me',undefined,token)).status,403);
  const bind=await req('/v1/auth/challenges',{purpose:'SESSION_BIND'},token);assert.equal(bind.status,200);
  assert.equal((await req('/v1/auth/sessions',{challengeId:bind.data.challengeId,signature:sign(bind.data.signingPayload)},token)).status,200);
  return token;
 }
 try{
  app=await startLocal({port:0,file});
  assert.deepEqual((await req('/__oso_local/health')).data,{mode:'local-api',store:'sqlite',aws:false});
  assert.equal((await req('/v1/me')).status,401);
  assert.equal((await req('/__oso_local/health',undefined,undefined,undefined,{Origin:'https://evil.example'})).status,403);
  const c=await req('/v1/auth/guest/challenge',{playerId,playerName:'ローカルテスト',iconId:'fox',installationId:'local-test',publicKey:keys.publicKey.export({format:'jwk'})});
  assert.equal(c.status,200);
  const registered=await req('/v1/auth/guest/register',{registrationId:c.data.registrationId,signature:sign(c.data.signingPayload)},null,'reg-1');assert.equal(registered.status,201);
  const username=registered.data.authUsername;
  const bad=await req('/__oso_local/auth/challenge',{username});assert.equal((await req('/__oso_local/auth/respond',{sessionId:bad.data.sessionId,signature:'bad'})).status,403);
  assert.equal((await req('/__oso_local/auth/respond',{sessionId:bad.data.sessionId,signature:sign(bad.data.signingPayload)})).status,403);
  const token=await login(username);
  const fake=token.slice(0,token.lastIndexOf('.')+1)+'forged';assert.equal((await req('/v1/me',undefined,fake)).status,401);
  assert.equal((await req('/v1/me',undefined,undefined,undefined,{'x-player-id':playerId,'x-device-generation':'1'})).status,401);
  const me=await req('/v1/me',undefined,token);assert.equal(me.data.wallet.luxBalance,0);
  const sync=await req('/v1/me/sync',{baseSyncVersion:0,changes:{status:{exp:1,rank:1,stamina:3,staminaRecoveredAt:'2026-12-22T10:00:00.000Z'}},appliedRewardIds:[]},token,'s1');assert.equal(sync.status,200);assert.equal(sync.data.syncVersion,1);
  assert.equal((await req('/v1/me/purchases',{},token)).status,404);
  await app.close();app=null;
  app=await startLocal({port:0,file});assert.equal((await req('/v1/me',undefined,token)).status,401);
  const next=await login(username),backup=await req('/v1/me/backup',undefined,next);assert.equal(backup.status,200);assert.equal(backup.data.syncVersion,1);assert.equal(backup.data.backup.status.exp,1);
 }finally{if(app)await app.close();fs.rmSync(dir,{recursive:true,force:true});}
});
