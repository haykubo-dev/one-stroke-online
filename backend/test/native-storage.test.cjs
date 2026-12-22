'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ts=require('../../infra/node_modules/typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:false}}).outputText,f);
const {DatabaseSync}=require('node:sqlite');
const {createPlayer}=require('../../src/features/player/playerStorage.ts');
const {tables,emptyRows,hydrate,project,changes}=require('../../src/services/online/nativeStorageModel.ts');
const {storage,atomic,openNativeScope,flushStorage,storageHealthy}=require('../../src/features/storage/repository.ts');
const env='test-api|test-pool|test-client';
const playerKey='one_stroke_player_v1',stageKey='classic_progress_v2',metaKey='online_state_v1';
function fixture(){
 const p=createPlayer(123);p.resources.luxCount=9;p.resources.hintCount=2;p.settings.bgmVolume=0.5;
 return {[playerKey]:JSON.stringify(p),[stageKey]:JSON.stringify([{puzzleId:'s01_001',bestStars:3,clearCount:1,bestTimeMs:2000}]),one_stroke_stage_history_v1:JSON.stringify({s01_001:{clearedAt:'2026-12-01'}}),[metaKey]:JSON.stringify({version:1,ready:true,registration:{playerId:p.profile.playerId},outbox:{operationId:'op-1',payload:{baseSyncVersion:0}}}),one_stroke_pending_clear_v1:JSON.stringify({clearId:'clear-1'}),one_stroke_ranking_v1:JSON.stringify({})};
}
test('native row layout separates settings, LUX, free items, stage and outbox; round trips JSON DTOs',()=>{
 const entries=fixture(),p=project(entries,env);
 assert.equal(p.rows.official_assets.LUX,'9');assert.equal(p.rows.free_inventory.HINT,'2');
 assert(!JSON.parse(p.rows.player_state.current).settings);assert(!JSON.parse(p.rows.player_state.current).resources.luxCount);
 assert(!JSON.parse(p.rows.sync_state.current).outbox);assert(p.rows.sync_outbox['op-1']);
 const restored=hydrate(p.rows,env,p.preferences,{});
 for(const k of Object.keys(entries))assert.deepEqual(JSON.parse(restored[k]),JSON.parse(entries[k]),k);
});
test('native store rejects mismatched environment, unknown future rows and orphan outbox; empty DB safe',()=>{
 assert.deepEqual(hydrate(emptyRows(),env,null,{}),{});
 const p=project(fixture(),env);
 assert.throws(()=>hydrate(p.rows,'other',null,{}),/ENVIRONMENT_MISMATCH/);
 p.rows.reward_receipts.future='{}';assert.throws(()=>hydrate(p.rows,env,null,{}),/INVALID_RECEIPT/);delete p.rows.reward_receipts.future;
 delete p.rows.sync_state.current;assert.throws(()=>hydrate(p.rows,env,null,{}),/ORPHAN_OUTBOX/);
 assert.throws(()=>project({unknown:'{}'},env),/UNKNOWN_STORAGE_KEY/);
 const draft=project({[metaKey]:JSON.stringify({ready:false,registration:{playerId:'draft'}})},env);
 assert.equal(JSON.parse(hydrate(draft.rows,env,null,{})[metaKey]).ready,false);
});
test('native incremental SQL transaction round trips and rolls back as a unit',()=>{
 const db=new DatabaseSync(':memory:'),entries=fixture(),first=project(entries,env),next={...entries};
 for(const t of tables)db.exec('CREATE TABLE '+t+' (record_key TEXT PRIMARY KEY NOT NULL,payload TEXT NOT NULL)');
 const exec=(set)=>{db.exec('BEGIN');try{for(const x of set)db.prepare(x.statement).run(...x.values);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}};
 const read=()=>{const rows=emptyRows();for(const t of tables)for(const r of db.prepare('SELECT * FROM '+t).all())rows[t][r.record_key]=r.payload;return rows;};
 exec(changes(emptyRows(),first.rows));assert.deepEqual(read(),first.rows);
 const p=JSON.parse(next[playerKey]);p.resources.luxCount=8;next[playerKey]=JSON.stringify(p);delete next.one_stroke_pending_clear_v1;
 const second=project(next,env),set=changes(first.rows,second.rows);assert.equal(set.length,2);
 assert.throws(()=>exec([...set,{statement:'INSERT INTO nonexistent VALUES (?)',values:['x']}]));
 assert.deepEqual(read(),first.rows);exec(set);assert.deepEqual(read(),second.rows);db.close();
});
test('native repository serializes immutable atomic snapshots, waits for durability and fails closed',async()=>{
 global.window=new EventTarget();
 const writes=[];let release,fail=false,events=0;
 window.addEventListener('oso-storage-failed',()=>events++);
 openNativeScope({},async next=>{writes.push({...next});if(writes.length===1)await new Promise(r=>{release=r;});if(fail)throw Error('disk failure');});
 assert.throws(()=>atomic(()=>{storage.setItem('rollback','x');throw Error('abort');}));assert.equal(storage.getItem('rollback'),null);
 atomic(()=>{storage.setItem('a','1');storage.setItem('b','2');});storage.setItem('a','3');
 let done=false;const waiting=flushStorage().then(()=>{done=true;});
 await new Promise(setImmediate);assert.equal(writes.length,1);assert.equal(done,false);release();await waiting;
 assert.deepEqual(writes,[{a:'1',b:'2'},{a:'3',b:'2'}]);
 fail=true;storage.setItem('a','4');storage.setItem('a','5');await assert.rejects(flushStorage(),/NATIVE_STORAGE_FAILED/);
 assert.equal(writes.length,3);assert.equal(events,1);assert.equal(storageHealthy(),false);
 assert.throws(()=>storage.setItem('a','6'),/NATIVE_STORAGE_FAILED/);
});

test('native economy asset version, receipt, pending redemption rows round trip atomically',()=>{
 const entries=fixture(),r={rewardId:'rank-test',type:'EXP',amount:20,state:'PENDING_ACK',appliedAt:1};
 entries.official_asset_state_v1=JSON.stringify({version:1,wallet:{luxBalance:9,version:3},paidVersion:1,items:{HINT:{serverBalance:2,confirmedUsedTotal:1,localUsedTotal:2},UNDO:{serverBalance:0,confirmedUsedTotal:0,localUsedTotal:0}},entitlements:{adRemoval:false,version:0}});
 entries.reward_receipts_v1=JSON.stringify({'rank-test':r});
 entries.lux_redemption_v1=JSON.stringify({version:1,operationId:'op-redeem',offerId:'stamina_1',quantity:1,expectedLuxCost:5});
 const p=project(entries,env);assert.deepEqual(JSON.parse(p.rows.reward_receipts['rank-test']),r);assert(p.rows.official_assets.state);assert(p.rows.sync_state.redemption);
 const restored=hydrate(p.rows,env,p.preferences,{});for(const k of Object.keys(entries))assert.deepEqual(JSON.parse(restored[k]),JSON.parse(entries[k]));
 const next={...entries};delete next.lux_redemption_v1;next.reward_receipts_v1=JSON.stringify({'rank-test':{...r,state:'ACKED',ackedSyncVersion:4}});
 const sql=changes(p.rows,project(next,env).rows);assert.equal(sql.length,2);
});

test('native ad settings and cooldown state persist as SQLite metadata',()=>{
 const entries=fixture();
 entries.ad_state_v1=JSON.stringify({version:1,foregroundMs:600000,lastFullscreenAt:123,lastRewardAt:null});
 entries.ad_config_v1=JSON.stringify({version:1,interstitialEnabled:true,rewardedEnabled:true,firstUseGraceSeconds:600,interstitialMinIntervalSeconds:300,rewardedCooldownSeconds:900,rewardedStamina:1,bannerEnabled:false});
 const p=project(entries,env),next=hydrate(p.rows,env,p.preferences,{});
 assert.equal(next.ad_state_v1,entries.ad_state_v1);assert.equal(next.ad_config_v1,entries.ad_config_v1);
});
