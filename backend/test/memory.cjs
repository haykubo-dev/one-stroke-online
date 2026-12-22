'use strict';
const {Failure}=require('../src/core.cjs');
const {validate}=require('../src/store.cjs');
const key=x=>JSON.stringify([x.table,x.pk,x.sk]);
class MemoryStore{
 constructor(){this.items=new Map();}
 async get(k){return structuredClone(this.items.get(key(k))??null);}
 async list(table,pk,prefix,{max=1000}={}){const result=[...this.items].filter(([key])=>{const [t,p,s]=JSON.parse(key);return t===table&&p===pk&&s.startsWith(prefix);}).map(([,v])=>structuredClone(v));if(result.length>max)throw new Failure('READ_LIMIT',503);return result;}
 async transact(actions){validate(actions);for(const a of actions)if((this.items.get(key(a))?.version??null)!==a.expected)throw new Failure('CAS_CONFLICT',409);
  for(const a of actions){if(a.kind==='put')this.items.set(key(a),structuredClone(a.item));if(a.kind==='delete')this.items.delete(key(a));}
 }
}
module.exports={MemoryStore};
