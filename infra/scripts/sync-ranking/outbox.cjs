'use strict';
// Node SQLite reference implementation for one operation in flight. Not Capacitor runtime.
const {DatabaseSync}=require('node:sqlite');
class Outbox{
  constructor(file){
    this.db=new DatabaseSync(file);
    this.db.exec('CREATE TABLE IF NOT EXISTS dirty(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL, isDirty INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL); INSERT OR IGNORE INTO meta VALUES(1,0); CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY CHECK(id=1), op TEXT NOT NULL, payload TEXT NOT NULL);');
  }
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  change(id,payload){
    this.tx(()=>this.db.prepare('INSERT INTO dirty VALUES(?,1,?,1) ON CONFLICT(id) DO UPDATE SET revision=revision+1,payload=excluded.payload,isDirty=1').run(id,JSON.stringify(payload)));
  }
  read(){const r=this.db.prepare('SELECT op,payload FROM outbox').get();return r?{op:r.op,...JSON.parse(r.payload)}:null;}
  freeze(op){
    return this.tx(()=>{
      const existing=this.read();if(existing)return existing;
      const rows=this.db.prepare('SELECT * FROM dirty WHERE isDirty=1 ORDER BY id').all();
      if(!rows.length)return null;
      const base=this.db.prepare('SELECT version FROM meta WHERE id=1').get().version;
      const payload={body:{baseSyncVersion:base,changes:{classicProgress:rows.map(r=>JSON.parse(r.payload))},appliedRewardIds:[]},
        revisions:rows.map(r=>({id:r.id,revision:r.revision}))};
      this.db.prepare('INSERT INTO outbox VALUES(1,?,?)').run(op,JSON.stringify(payload));
      return {op,...payload};
    });
  }
  ack(op,result){
    return this.tx(()=>{
      const old=this.read();
      if(!old||old.op!==op||result.syncVersion!==old.body.baseSyncVersion+1)throw Error('Unexpected ACK');
      for(const r of old.revisions)this.db.prepare('UPDATE dirty SET isDirty=0 WHERE id=? AND revision=?').run(r.id,r.revision);
      this.db.prepare('UPDATE meta SET version=? WHERE id=1').run(result.syncVersion);
      this.db.exec('DELETE FROM outbox WHERE id=1');
    });
  }
  get(id){return this.db.prepare('SELECT * FROM dirty WHERE id=?').get(id);}
  close(){this.db.close();}
}
module.exports={Outbox};
