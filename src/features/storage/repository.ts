export const keys = ['one_stroke_player_v1','classic_progress_v2','challenge_progress_v2','one_stroke_stage_history_v1','one_stroke_pending_clear_v1','one_stroke_ranking_v1'] as const;
const LOCAL_KEY='oso-local-api-v1';
type Entries=Record<string,string>;
let scoped:Entries|null=null;
let draft:Entries|null=null;
let scopeBacking:Storage|null=null;
let nativeCommit:((next:Entries)=>Promise<void>)|null=null;
let writeTail:Promise<void>=Promise.resolve();
let writeFailure=false;
export function openNativeScope(entries:Entries,commit:(next:Entries)=>Promise<void>):void{
 if(scoped)throw Error('Scope already open');
 if(!entries||Object.values(entries).some(x=>typeof x!=='string'))throw Error('Invalid native storage scope');
 scoped=Object.assign(Object.create(null),entries);nativeCommit=commit;
}
export function storageHealthy(){return !writeFailure;}
export function hasNativeScope(){return nativeCommit!==null;}
export async function flushStorage():Promise<void>{
 await writeTail;
 if(writeFailure)throw Error('NATIVE_STORAGE_FAILED');
}

// This adapter is developer-browser only, never a native storage substitute.
export function openLocalScope(backing:Storage=localStorage):void{
 if(scoped)throw Error('Local scope already open');
 const raw=backing.getItem(LOCAL_KEY);
 const parsed:unknown=raw===null?{}:JSON.parse(raw);
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.values(parsed).some(x=>typeof x!=='string'))throw Error('Invalid local storage scope');
 scoped=Object.assign(Object.create(null),parsed);scopeBacking=backing;
}
export function isLocalScope(){return scoped!==null;}
function commit(next:Entries){
 if(writeFailure)throw Error('NATIVE_STORAGE_FAILED');
 if(nativeCommit){
  const writer=nativeCommit;
  writeTail=writeTail.then(async()=>{if(!writeFailure)await writer(next);}).catch(()=>{
   writeFailure=true;
   window.dispatchEvent(new Event('oso-storage-failed'));
  });
  scoped=next;
 }else{
  if(!scopeBacking)throw Error('Local scope not open');
  scopeBacking.setItem(LOCAL_KEY,JSON.stringify(next));scoped=next;
 }
}
export function atomic<T>(fn:()=>T):T{
 if(writeFailure)throw Error('NATIVE_STORAGE_FAILED');
 if(!scoped||draft)return fn();
 draft=Object.assign(Object.create(null),scoped);
 try{const result=fn();const next=draft!;if(Object.keys(next).length!==Object.keys(scoped).length||Object.keys(next).some(k=>scoped![k]!==next[k]))commit(next);return result;}finally{draft=null;}
}
export const storage={
 getItem(key:string):string|null{return scoped?(draft??scoped)[key]??null:localStorage.getItem(key);},
 setItem(key:string,value:string):void{
  if(!scoped){localStorage.setItem(key,value);return;}
  if(draft){draft[key]=value;return;}
  if(scoped[key]===value)return;
  atomic(()=>{draft![key]=value;});
 },
 removeItem(key:string):void{
  if(!scoped){localStorage.removeItem(key);return;}
  if(draft){delete draft[key];return;}
  if(!Object.hasOwn(scoped,key))return;
  atomic(()=>{delete draft![key];});
 }
};
export function newId():string { if(typeof crypto.randomUUID==='function') return crypto.randomUUID(); const b=crypto.getRandomValues(new Uint8Array(16)); b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`; }
export function exportData(){return {version:1,entries:Object.fromEntries(keys.map(k=>[k,storage.getItem(k)]))};}
export function replaceData(entries:Record<string,string|null>){if(scoped)throw Error('Online data cannot be replaced by preview import');const old=exportData().entries;try{for(const k of keys){const v=entries[k];if(v==null)storage.removeItem(k);else storage.setItem(k,v);}}catch(e){for(const k of keys){const v=old[k];if(v==null)storage.removeItem(k);else storage.setItem(k,v);}throw e;}}

// Account transition only, under the native journal; atomically remove all scoped rows.
export function clearNativeScope():void{
 if(!nativeCommit||!scoped)throw Error('NATIVE_STORAGE_REQUIRED');
 atomic(()=>{for(const key of Object.keys(draft!))delete draft![key];});
}
