'use strict';
// Local development only: emulate the production repository contract (not DynamoDB itself).
const {DatabaseSync}=require('node:sqlite');
const {Failure,need,id,uuid}=require('../src/core.cjs');
const {validate}=require('../src/store.cjs');
const tables=new Set(['users','rankings']);
class LocalStore {
 constructor(file){
  this.db=new DatabaseSync(file);
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
   CREATE TABLE IF NOT EXISTS items(t TEXT NOT NULL, pk TEXT NOT NULL, sk TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY(t,pk,sk));
   CREATE TABLE IF NOT EXISTS local_identity(username TEXT PRIMARY KEY, sub TEXT UNIQUE NOT NULL);`);
  this.read=this.db.prepare('SELECT json FROM items WHERE t=? AND pk=? AND sk=?');
  this.write=this.db.prepare('INSERT INTO items(t,pk,sk,json) VALUES(?,?,?,?) ON CONFLICT(t,pk,sk) DO UPDATE SET json=excluded.json');
  this.remove=this.db.prepare('DELETE FROM items WHERE t=? AND pk=? AND sk=?');
 }
 async get(key){need(tables.has(key.table));const row=this.read.get(key.table,key.pk,key.sk);return row?JSON.parse(row.json):null;}
 async list(table,pk,prefix,{max=1000}={}){
  need(tables.has(table)&&Number.isSafeInteger(max)&&max>=1&&max<=1000);
  const rows=this.db.prepare('SELECT json FROM items WHERE t=? AND pk=? AND substr(sk,1,length(?))=? ORDER BY sk LIMIT ?').all(table,pk,prefix,prefix,max+1);
  need(rows.length<=max,'READ_LIMIT',503);return rows.map(r=>JSON.parse(r.json));
 }
 async rankingHistory(playerId){
  need(/^[A-Za-z0-9_-]{12}$/.test(playerId));
  const rows=this.db.prepare("SELECT json FROM items WHERE t='rankings' AND sk=? ORDER BY substr(pk,instr(pk,'#')+1) DESC,pk LIMIT 1001").all('ENTRY#'+playerId);
  need(rows.length<=1000,'READ_LIMIT',503);return rows.map(r=>JSON.parse(r.json));
 }
 async transact(actions){
  validate(actions);
  // No await inside this transaction. All writes or none.
  this.db.exec('BEGIN IMMEDIATE');
  try{
   for(const a of actions){
    const r=this.read.get(a.table,a.pk,a.sk);
    if((r?JSON.parse(r.json).version:null)!==a.expected)throw new Failure('CAS_CONFLICT',409);
   }
   for(const a of actions){
    if(a.kind==='put')this.write.run(a.table,a.pk,a.sk,JSON.stringify(a.item));
    if(a.kind==='delete')this.remove.run(a.table,a.pk,a.sk);
   }
   this.db.exec('COMMIT');
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 ensureGuest(username){
  need(id(username));
  const candidate='local-'+uuid();
  this.db.prepare('INSERT INTO local_identity(username,sub) VALUES(?,?) ON CONFLICT(username) DO NOTHING').run(username,candidate);
  return this.findSubject(username);
 }
 findSubject(username){return this.db.prepare('SELECT sub FROM local_identity WHERE username=?').get(username)?.sub??null;}
 close(){this.db.close();}
}
module.exports={LocalStore};
