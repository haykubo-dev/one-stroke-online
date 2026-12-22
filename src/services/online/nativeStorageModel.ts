// Version 1 physical layout: per-account (single active installation) logical rows.
// JSON columns preserve the existing DTOs, and the row keys allow incremental writes.
export const tables=['player_state','stage_progress','free_inventory','official_assets','sync_state','sync_outbox','reward_receipts','ranking_sessions'] as const;
export type Table=typeof tables[number];
export type Rows=Record<Table,Record<string,string>>;
export type Entries=Record<string,string>;
export type SqlChange={statement:string;values:string[]};
export const emptyRows=():Rows=>Object.fromEntries(tables.map(t=>[t,Object.create(null)])) as Rows;
const player='one_stroke_player_v1',classic='classic_progress_v2',challenge='challenge_progress_v2',history='one_stroke_stage_history_v1',pending='one_stroke_pending_clear_v1',ranking='one_stroke_ranking_v1',meta='online_state_v1';
const assets='official_asset_state_v1',receipts='reward_receipts_v1',redemption='lux_redemption_v1',ads='ad_state_v1',adConfig='ad_config_v1';
const recognized=new Set([player,classic,challenge,history,pending,ranking,meta,assets,receipts,redemption,ads,adConfig]);
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
function object(raw:string){const v:unknown=JSON.parse(raw);if(!record(v))throw Error('INVALID_STORAGE_RECORD');return v;}
export function project(entries:Entries,environment:string):{rows:Rows;preferences:string|null}{
 if(Object.keys(entries).some(k=>!recognized.has(k)))throw Error('UNKNOWN_STORAGE_KEY');
 const rows=emptyRows();rows.sync_state.environment=JSON.stringify(environment);
 let preferences:string|null=null;
 if(entries[player]){
  const p=object(entries[player]),r=p.resources;if(!record(r)||!record(p.settings))throw Error('INVALID_PLAYER_STORAGE');
  const {settings,resources:unused,...rest}=p;void unused;
  preferences=JSON.stringify(settings);
  rows.player_state.current=JSON.stringify({...rest,resources:{stamina:r.stamina,nextRecoveryAt:r.nextRecoveryAt}});
  rows.free_inventory.HINT=JSON.stringify(r.hintCount);
  rows.free_inventory.UNDO=JSON.stringify(r.undoCount);
  rows.official_assets.LUX=JSON.stringify(r.luxCount);
 }
 for(const [mode,key] of [['CLASSIC',classic],['CHALLENGE',challenge]] as const){
  if(!entries[key])continue;
  const stages:unknown=JSON.parse(entries[key]);if(!Array.isArray(stages))throw Error('INVALID_STAGE_STORAGE');
  for(const stage of stages){
   if(!record(stage)||!id(stage.puzzleId))throw Error('INVALID_STAGE_STORAGE');
   const k=mode+':'+stage.puzzleId;
   if(Object.hasOwn(rows.stage_progress,k))throw Error('DUPLICATE_STAGE');
   rows.stage_progress[k]=JSON.stringify(stage);
  }
 }
 if(entries[history])for(const [key,value] of Object.entries(object(entries[history]))){if(!id(key)||!record(value))throw Error('INVALID_HISTORY');rows.stage_progress['HISTORY:'+key]=JSON.stringify(value);}
 if(entries[pending])rows.sync_state.pending_clear=entries[pending];
 if(entries[meta]){
  const {outbox,...rest}=object(entries[meta]);rows.sync_state.current=JSON.stringify(rest);
  if(outbox!==null&&outbox!==undefined){if(!record(outbox)||!id(outbox.operationId))throw Error('INVALID_OUTBOX');rows.sync_outbox[outbox.operationId]=JSON.stringify(outbox);}
 }
 if(entries[assets]){object(entries[assets]);rows.official_assets.state=entries[assets];}
 if(entries[receipts])for(const [key,value] of Object.entries(object(entries[receipts]))){if(!id(key)||!record(value)||value.rewardId!==key)throw Error('INVALID_RECEIPT');rows.reward_receipts[key]=JSON.stringify(value);}
 if(entries[adConfig]){object(entries[adConfig]);rows.sync_state.ad_config=entries[adConfig];}
 if(entries[ads]){object(entries[ads]);rows.sync_state.ads=entries[ads];}
 if(entries[redemption]){object(entries[redemption]);rows.sync_state.redemption=entries[redemption];}
 if(entries[ranking]){const v=object(entries[ranking]);rows.ranking_sessions[v.version===1&&typeof v.kind==='string'?'pending_operation':'preview_records']=entries[ranking];}
 return {rows,preferences};
}
export function hydrate(rows:Rows,environment:string,preferences:string|null,defaults:unknown):Entries{
 const stored=rows.sync_state.environment;
 if(stored===undefined){if(tables.some(t=>Object.keys(rows[t]).length))throw Error('UNBOUND_DATABASE');return {};}
 if(JSON.parse(stored)!==environment)throw Error('NATIVE_ENVIRONMENT_MISMATCH');
 const exact:Partial<Record<Table,string[]>>={
  player_state:['current'],free_inventory:['HINT','UNDO'],official_assets:['LUX','state'],
  sync_state:['environment','current','pending_clear','redemption','ads','ad_config'],ranking_sessions:['preview_records','pending_operation']
 };
 for(const table of tables)for(const key of Object.keys(rows[table])){
  const allowed=exact[table];
  if(allowed?!allowed.includes(key):table==='stage_progress'?!/^(CLASSIC|CHALLENGE|HISTORY):[A-Za-z0-9_-]{1,100}$/.test(key):!id(key))throw Error('UNKNOWN_DATABASE_ROW');
 }
 const entries:Entries={};
 if(rows.player_state.current!==undefined){
  const p=object(rows.player_state.current),r=p.resources;
  if(!record(r)||rows.free_inventory.HINT===undefined||rows.free_inventory.UNDO===undefined||rows.official_assets.LUX===undefined)throw Error('INCOMPLETE_PLAYER_STORAGE');
  entries[player]=JSON.stringify({...p,resources:{...r,hintCount:JSON.parse(rows.free_inventory.HINT),undoCount:JSON.parse(rows.free_inventory.UNDO),luxCount:JSON.parse(rows.official_assets.LUX)},settings:preferences===null?defaults:object(preferences)});
 }else if(Object.keys(rows.free_inventory).length||Object.keys(rows.official_assets).length||Object.keys(rows.stage_progress).length||rows.sync_state.pending_clear!==undefined)throw Error('INCOMPLETE_PLAYER_STORAGE');
 for(const [mode,key] of [['CLASSIC',classic],['CHALLENGE',challenge]] as const){
  const stages=Object.entries(rows.stage_progress).filter(([k])=>k.startsWith(mode+':')).map(([k,v])=>{const s=object(v);if(k!==mode+':'+s.puzzleId)throw Error('INVALID_STAGE_STORAGE');return s;});
  if(stages.length)entries[key]=JSON.stringify(stages);
 }
 const attempts=Object.fromEntries(Object.entries(rows.stage_progress).filter(([k])=>k.startsWith('HISTORY:')).map(([k,v])=>[k.slice(8),object(v)]));
 if(Object.keys(attempts).length)entries[history]=JSON.stringify(attempts);
 if(rows.sync_state.pending_clear!==undefined)entries[pending]=rows.sync_state.pending_clear;
 if(rows.sync_state.current!==undefined){
  const state=object(rows.sync_state.current),outboxes=Object.entries(rows.sync_outbox);
  if(state.ready===true&&!entries[player])throw Error('INCOMPLETE_PLAYER_STORAGE');
  if(outboxes.length>1)throw Error('MULTIPLE_OUTBOXES');
  const outbox=outboxes.length?object(outboxes[0][1]):null;
  if(outbox&&outbox.operationId!==outboxes[0][0])throw Error('OUTBOX_ID_MISMATCH');
  entries[meta]=JSON.stringify({...state,outbox});
 }else if(Object.keys(rows.sync_outbox).length)throw Error('ORPHAN_OUTBOX');
 if(rows.ranking_sessions.pending_operation!==undefined&&rows.ranking_sessions.preview_records!==undefined)throw Error('RANKING_JOURNAL_CONFLICT');
 if(rows.official_assets.state!==undefined){object(rows.official_assets.state);entries[assets]=rows.official_assets.state;}
 if(Object.keys(rows.reward_receipts).length){if(!entries[player])throw Error('ORPHAN_RECEIPTS');entries[receipts]=JSON.stringify(Object.fromEntries(Object.entries(rows.reward_receipts).map(([key,value])=>{const r=object(value);if(r.rewardId!==key)throw Error('INVALID_RECEIPT');return [key,r];})));}
 if(rows.sync_state.ad_config!==undefined){if(!entries[meta]||!entries[player])throw Error('ORPHAN_AD_CONFIG');object(rows.sync_state.ad_config);entries[adConfig]=rows.sync_state.ad_config;}
 if(rows.sync_state.ads!==undefined){if(!entries[meta]||!entries[player])throw Error('ORPHAN_AD_STATE');object(rows.sync_state.ads);entries[ads]=rows.sync_state.ads;}
 if(rows.sync_state.redemption!==undefined){if(!entries[meta]||!entries[player])throw Error('ORPHAN_REDEMPTION');object(rows.sync_state.redemption);entries[redemption]=rows.sync_state.redemption;}
 const journal=rows.ranking_sessions.pending_operation??rows.ranking_sessions.preview_records;if(journal!==undefined)entries[ranking]=journal;
 return entries;
}
export function changes(before:Rows,after:Rows):SqlChange[]{
 const result:SqlChange[]=[];
 for(const table of tables){
  for(const key of Object.keys(before[table]))if(!Object.hasOwn(after[table],key))result.push({statement:'DELETE FROM '+table+' WHERE record_key = ?',values:[key]});
  for(const [key,value] of Object.entries(after[table]))if(before[table][key]!==value)result.push({statement:'INSERT INTO '+table+' (record_key,payload) VALUES (?,?) ON CONFLICT(record_key) DO UPDATE SET payload=excluded.payload',values:[key,value]});
 }
 return result;
}
