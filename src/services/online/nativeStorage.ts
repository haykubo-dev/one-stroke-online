import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import { createPlayer,parsePlayer } from '../../features/player/playerStorage';
import { openNativeScope } from '../../features/storage/repository';
import { native } from './nativeBridge';
import { tables,emptyRows,hydrate,project,changes } from './nativeStorageModel';
const DATABASE='oso_dev_v1';
let compactAccountStorage:(()=>Promise<void>)|null=null;
export async function purgeAccountStorage(){if(!compactAccountStorage)throw Error('NATIVE_STORAGE_FAILED');await compactAccountStorage();}
export async function prepareNativeStorage(environment:string):Promise<void>{
 await native.prepareStorage();
 const sqlite=new SQLiteConnection(CapacitorSQLite);
 const db=await sqlite.createConnection(DATABASE,false,'no-encryption',1,false);
 try{
  await db.open();
  const version=await db.getVersion();
  if(version.version===0){
   const existing=await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';");
   if(existing.values?.length)throw Error('UNVERSIONED_DATABASE');
   await db.execute(tables.map(t=>'CREATE TABLE '+t+' (record_key TEXT PRIMARY KEY NOT NULL,payload TEXT NOT NULL);').join('\n')+'\nPRAGMA user_version=1;');
  }else if(version.version!==1)throw Error('UNSUPPORTED_SQLITE_VERSION');
  if((await db.getVersion()).version!==1)throw Error('UNSUPPORTED_SQLITE_VERSION');
  // WAL with FULL synchronous durability, before any account data is written.
  const wal=await db.query('PRAGMA journal_mode=WAL;');
  if(String(wal.values?.[0]?.journal_mode).toLowerCase()!=='wal')throw Error('SQLITE_WAL_REQUIRED');
  await db.execute('PRAGMA synchronous=FULL;',false);
  await db.execute('PRAGMA secure_delete=ON;',false);
  const secure=await db.query('PRAGMA secure_delete;');if(Number(secure.values?.[0]?.secure_delete)!==1)throw Error('SQLITE_SECURE_DELETE_REQUIRED');
  const sync=await db.query('PRAGMA synchronous;');if(Number(sync.values?.[0]?.synchronous)!==2)throw Error('SQLITE_FULL_SYNC_REQUIRED');
  await native.verifyStorage();
  const rows=emptyRows();
  for(const table of tables){
   const r=await db.query('SELECT record_key,payload FROM '+table);
   for(const row of r.values??[]){
    if(typeof row.record_key!=='string'||typeof row.payload!=='string'||Object.hasOwn(rows[table],row.record_key))throw Error('DATABASE_ROW_INVALID');
    rows[table][row.record_key]=row.payload;
   }
  }
  const pref=(await native.readPreferences()).value;
  const entries=hydrate(rows,environment,pref,createPlayer().settings);
  if(entries.one_stroke_player_v1)parsePlayer(entries.one_stroke_player_v1);
  // Commit environment binding immediately, including fresh installation with no account.
  let prior=rows,priorPreferences=pref;
  if(rows.sync_state.environment===undefined){
   const initial=project(entries,environment);await db.executeSet(changes(rows,initial.rows),true);prior=initial.rows;
  }
  await native.verifyStorage();
  compactAccountStorage=async()=>{
   for(const table of tables){const q=await db.query('SELECT COUNT(*) AS n FROM '+table+(table==='sync_state'?" WHERE record_key != 'environment'":''));if(Number(q.values?.[0]?.n)!==0)throw Error('ACCOUNT_STORAGE_NOT_EMPTY');}
   await db.execute('VACUUM;',false);
   const checkpoint=await db.query('PRAGMA wal_checkpoint(TRUNCATE);');if(Number(checkpoint.values?.[0]?.busy)!==0)throw Error('ACCOUNT_WAL_BUSY');
   await native.verifyStorage();
  };
  openNativeScope(entries,async next=>{
   const projected=project(next,environment),set=changes(prior,projected.rows);
   if(set.length){await db.executeSet(set,true);await native.verifyStorage();prior=projected.rows;}
   if(projected.preferences!==null&&projected.preferences!==priorPreferences){await native.writePreferences({value:projected.preferences});priorPreferences=projected.preferences;}
  });
 }catch(e){await sqlite.closeConnection(DATABASE,false).catch(()=>{});throw e;}
 // Lifetime connection: all changes through the serial repository queue.
}
