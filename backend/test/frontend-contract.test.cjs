'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('../../infra/node_modules/typescript');
function load(file,mocks={}){
 const source=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const m={exports:{}};new Function('require','exports','module',js)(id=>{if(Object.hasOwn(mocks,id))return mocks[id];throw Error('unexpected '+id);},m.exports,m);return m.exports;
}
test('legacy local preview balance migrates 1:1, not duplicated; conflicting values rejected',()=>{
 const cfg=load('src/features/player/playerConfig.ts');
 const storage=load('src/features/player/playerStorage.ts',{'../storage/repository':{storage:{},newId:()=> 'local-id'},'./playerConfig':cfg});
 const v2=storage.createPlayer();v2.resources.luxCount=123;const v1=structuredClone(v2);v1.schemaVersion=1;delete v1.resources.luxCount;v1.resources.gemCount=123;const m=storage.parsePlayer(JSON.stringify(v1));
 assert.deepEqual(m,v2);assert.deepEqual(storage.parsePlayer(JSON.stringify(m)),m);v1.resources.luxCount=999;assert.throws(()=>storage.parsePlayer(JSON.stringify(v1)),/Conflicting/);
});
test('API client validates origin and prevents token-free protected call',async()=>{
 const {ApiClient}=load('src/services/online/apiClient.ts');assert.throws(()=>new ApiClient('http://example.invalid/',()=>null));
 assert.throws(()=>new ApiClient('https://user:pw@example.invalid/',()=>null));const a=new ApiClient('https://example.invalid/',()=>null);const r=await a.request('GET','/v1/me');assert.equal(r.httpStatus,401);assert.equal(r.envelope.result.code,'UNAUTHORIZED');
});
