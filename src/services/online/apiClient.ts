// Shared transport for the future native auth/SQLite integration.
// No token persistence, default endpoint or automatic network call.
export type ApiStatus = 'SUCCESS' | 'APPLICATION_ERROR' | 'SYSTEM_ERROR';
export type ApiEnvelope<T> = {
 result: { status:ApiStatus; code:string; requestId:string|null };
 messages: { code:string; text:string|null; params:Record<string,unknown> }[];
 data:T|null;
};
export type ApiReply<T> = { httpStatus:number|null; envelope:ApiEnvelope<T> };
export type {Wallet,PaidInventory,Entitlements,Reward} from '../../features/player/officialAssets';
import type {Wallet,PaidInventory,Entitlements,Reward} from '../../features/player/officialAssets';
export type GuestChallenge = {registrationId:string;signingPayload:string;expiresAt:string};
export type GuestRegistration = {playerId:string;authUsername:string;deviceGeneration:number;appAccountToken:string};
export type Session = {sessionId:string;deviceGeneration:number;expiresAt:string};
export type Profile = {playerId:string;playerName:string;iconId:string;appleLinkStatus:string;appAccountToken:string;wallet:Wallet;paidInventory:PaidInventory;entitlements:Entitlements;pendingRewards:Reward[];adConfig?:unknown};
export type SyncResult = {syncVersion:number;lastSyncedAt:string;pendingRewards:Reward[];paidInventory:PaidInventory};
export type RedemptionResult={operationId:string;consumedLux:number;wallet:Wallet;paidInventory:PaidInventory;reward:Reward|null};
const fail=<T>(httpStatus:number|null,code:string):ApiReply<T>=>({httpStatus,envelope:{result:{status:httpStatus!==null&&httpStatus>=400&&httpStatus<500?'APPLICATION_ERROR':'SYSTEM_ERROR',code,requestId:null},messages:[{code,text:null,params:{}}],data:null}});
function isEnvelope(v:unknown):v is ApiEnvelope<unknown>{
 if(!v||typeof v!=='object')return false;
 const x=v as Partial<ApiEnvelope<unknown>>;
 return !!x.result&&['SUCCESS','APPLICATION_ERROR','SYSTEM_ERROR'].includes(x.result.status)&&typeof x.result.code==='string'&&(typeof x.result.requestId==='string'||x.result.requestId===null)&&Array.isArray(x.messages)&&Object.hasOwn(x,'data');
}
export function parseApiReply<T>(status:number,body:string):ApiReply<T>{
 let json:unknown;try{json=JSON.parse(body);}catch{return fail(status,'NON_JSON_RESPONSE');}
 if(!isEnvelope(json))return fail(status,'INVALID_RESPONSE');
 if((status>=200&&status<300)!==(json.result.status==='SUCCESS'))return fail(status,'INVALID_RESPONSE_STATUS');
 return {httpStatus:status,envelope:json as ApiEnvelope<T>};
}
export type ApiRequestOptions={body?:unknown;operationId?:string;publicRoute?:boolean;accountProof?:{challengeId:string;signature:string};deletionReceipt?:string};
export class ApiClient {
 private readonly base:string;
 private readonly getAccessToken:()=>string|null;
 private readonly transport:'https'|'loopback-dev';
 constructor(baseUrl:string,getAccessToken:()=>string|null,transport:'https'|'loopback-dev'='https'){
  const url=new URL(baseUrl);
  if(transport!=='https'&&transport!=='loopback-dev')throw Error('Invalid API transport');
  if(transport==='loopback-dev'&&url.origin!=='http://127.0.0.1:5173')throw Error('Invalid loopback API origin');
  if((transport==='https'&&url.protocol!=='https:')||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Invalid API origin');
  this.base=url.origin;this.getAccessToken=getAccessToken;this.transport=transport;
 }
 async request<T>(method:'GET'|'POST'|'PATCH'|'PUT'|'DELETE',path:string,options:ApiRequestOptions={}):Promise<ApiReply<T>>{
  if(this.transport==='loopback-dev'&&(typeof window==='undefined'||window.location.origin!==this.base))throw Error('Local API requires the Vite browser origin');
  const route=path.split('?')[0]!;
  if(!/^\/v1\/[a-zA-Z0-9/_-]+$/.test(route))throw Error('Invalid API path');
  if(path.includes('?')&&!(this.transport==='loopback-dev'&&method==='GET'&&(/^\/v1\/rankings\/[A-Za-z0-9_-]+\/leaderboard$/.test(route)||route==='/v1/me/ranking-history')&&/^[-a-zA-Z0-9_=&?]+$/.test(path.slice(route.length))))throw Error('Invalid API query');
  const headers:Record<string,string>={Accept:'application/json'};
  if(!options.publicRoute){const token=this.getAccessToken();if(!token)return fail(401,'UNAUTHORIZED');headers.Authorization='Bearer '+token;}
  if(options.body!==undefined)headers['Content-Type']='application/json';
  if(options.operationId)headers['Idempotency-Key']=options.operationId;
  if(options.accountProof){
   if(!['PUT /v1/me/apple-link','DELETE /v1/me/apple-link','POST /v1/me/deletion'].includes(method+' '+route)||!(/^[A-Za-z0-9_-]{1,100}$/).test(options.accountProof.challengeId)||!(/^[A-Za-z0-9_-]{1,128}$/).test(options.accountProof.signature))throw Error('Invalid account proof');
   headers['X-OSO-Challenge']=options.accountProof.challengeId;headers['X-OSO-Signature']=options.accountProof.signature;
  }
  if(options.deletionReceipt){
   if(method!=='GET'||!(/^\/v1\/deletions\/[A-Za-z0-9_-]{32,100}$/).test(route)||!options.publicRoute||!(/^[A-Za-z0-9_-]{43}$/).test(options.deletionReceipt))throw Error('Invalid deletion receipt');
   headers['X-OSO-Deletion-Receipt']=options.deletionReceipt;
  }
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),5000);
  try{
   const response=await fetch(this.base+path,{method,headers,body:options.body===undefined?undefined:JSON.stringify(options.body),signal:controller.signal,cache:'no-store',redirect:'error',credentials:'omit'});
   return parseApiReply<T>(response.status,await response.text());
  }catch{return fail(null,controller.signal.aborted?'TIMEOUT':'NETWORK_ERROR');}
  finally{clearTimeout(timeout);}
 }
}
