import { ApiClient } from './apiClient';
import { openLocalScope,isLocalScope } from '../../features/storage/repository';
import { getLocalKey } from './localKey';
import { OnlineSession,OnlineError,type Transport } from './session';
export { OnlineError } from './session';
export type { OnlineStatus } from './session';
async function localAuth<T>(suffix:'challenge'|'respond',body:unknown):Promise<T>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 try{
  const response=await fetch('/__oso_local/auth/'+suffix,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal,redirect:'error',credentials:'omit',cache:'no-store'});
  const json=await response.json();
  if(!response.ok||json?.result?.status!=='SUCCESS'||!json.data)throw new OnlineError(json?.result?.code??'LOCAL_AUTH_FAILED',response.status);
  return json.data as T;
 }catch(e){if(e instanceof OnlineError)throw e;throw new OnlineError(controller.signal.aborted?'TIMEOUT':'NETWORK_ERROR');}finally{clearTimeout(timer);}
}

function localTransport():Transport{
 let token:string|null=null;
 const api=new ApiClient(window.location.origin,()=>token,'loopback-dev');
 return {mode:'local',getKey:getLocalKey,request:(...args)=>api.request(...args),invalidate:async()=>{token=null;},
  async login(_id,username,signer,guard){
   token=null;await guard();
   const ch=await localAuth<{sessionId:string;signingPayload:string}>('challenge',{username});
   if(!ch||typeof ch.sessionId!=='string'||typeof ch.signingPayload!=='string')throw new OnlineError('INVALID_SERVER_RESPONSE');
   const signature=await signer.sign(ch.signingPayload);await guard();
   const t=await localAuth<{accessToken:string;expiresIn:number}>('respond',{sessionId:ch.sessionId,signature});
   if(!t||typeof t.accessToken!=='string'||!(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/).test(t.accessToken)||t.accessToken.length>=4096||!Number.isSafeInteger(t.expiresIn)||t.expiresIn<=0||t.expiresIn>3600)throw new OnlineError('INVALID_SERVER_RESPONSE');
   token=t.accessToken;return t.expiresIn;
  }};
}
export class LocalOnline extends OnlineSession{
 constructor(canNetwork:()=>boolean){
  if(!isLocalScope()||window.location.origin!=='http://127.0.0.1:5173')throw new OnlineError('LOCAL_ONLY');
  super(canNetwork,localTransport());
 }
}
// Web Locks prevents a second tab from racing the single-device scoped journal.
export async function prepareLocalOnline(canNetwork:()=>boolean):Promise<LocalOnline>{
 if(window.location.origin!=='http://127.0.0.1:5173'||!navigator.locks)throw new OnlineError('LOCAL_ORIGIN_OR_LOCK_UNAVAILABLE');
 const acquired=await new Promise<boolean>((resolve,reject)=>{
  void navigator.locks.request('oso-local-api-v1',{ifAvailable:true},async lock=>{resolve(!!lock);if(lock)await new Promise<void>(()=>{});}).catch(reject);
 });
 if(!acquired)throw new OnlineError('LOCAL_ALREADY_OPEN');
 openLocalScope();const online=new LocalOnline(canNetwork);online.verifyLocalIdentity();return online;
}
