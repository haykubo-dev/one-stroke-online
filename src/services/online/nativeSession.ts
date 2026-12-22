import { parseApiReply,type ApiReply } from './apiClient';
import { native,requireNative,type NativeConfig } from './nativeBridge';
import { prepareNativeStorage } from './nativeStorage';
import { flushStorage } from '../../features/storage/repository';
import { OnlineSession,OnlineError,type Transport } from './session';
import type { RuntimeConfig } from './environment';
const codes=new Set(['NATIVE_KEY_MISSING','NATIVE_KEY_UNAVAILABLE','KEYCHAIN_ERROR','NATIVE_CONFIG_INVALID','INVALID_PROOF','NETWORK_ERROR','TIMEOUT','AUTH_FAILED','AUTH_THROTTLED','ACCOUNT_BLOCKED','NATIVE_PROTOCOL_ERROR','NATIVE_STORAGE_FAILED']);
async function safe<T>(operation:()=>Promise<T>):Promise<T>{
 try{return await operation();}catch(e){
  const x=e as {message?:string;code?:string};
  const code=codes.has(x.code??'')?x.code!:codes.has(x.message??'')?x.message!:'NATIVE_PROTOCOL_ERROR';
  throw new OnlineError(code);
 }
}
function adapter(rankingEnabled:boolean,economyEnabled:boolean,purchaseEnabled:boolean):Transport{
 return {mode:'native',rankingEnabled,economyEnabled,purchaseEnabled,
  downloadRankingPack:async(url,contentHash,objectPath)=>(await safe(()=>native.fetchRankingPack({url,contentHash,objectPath}))).raw,
  competitionClock:async()=>{const {ms}=await safe(()=>native.competitionClock());if(!Number.isSafeInteger(ms)||ms<0)throw new OnlineError('NATIVE_PROTOCOL_ERROR');return ms;},
  async getKey(playerId,allowCreate){
   const {publicKey}=await safe(()=>native.key({playerId,allowCreate}));
   if(!publicKey||publicKey.kty!=='EC'||publicKey.crv!=='P-256'||!(/^[A-Za-z0-9_-]{43}$/).test(publicKey.x)||!(/^[A-Za-z0-9_-]{43}$/).test(publicKey.y))throw new OnlineError('NATIVE_PROTOCOL_ERROR');
   return {publicKey,sign:async payload=>{const {signature}=await safe(()=>native.sign({playerId,payload}));if(!/^[A-Za-z0-9_-]{1,128}$/.test(signature))throw new OnlineError('INVALID_PROOF');return signature;}};
  },
  async login(playerId,username,_signer,guard){
   await guard();const refreshed=await safe(()=>native.refresh({playerId}));
   if(refreshed.expiresIn!==undefined)return refreshed.expiresIn;
   if(refreshed.reauth!==true)throw new OnlineError('NATIVE_PROTOCOL_ERROR');
   await guard();await safe(()=>native.beginAuth({playerId,username}));
   await guard();return (await safe(()=>native.completeAuth({playerId}))).expiresIn;
  },
  async request<T>(method:'GET'|'POST'|'PATCH'|'PUT',path:string,options?:{body?:unknown;operationId?:string;publicRoute?:boolean}):Promise<ApiReply<T>>{
   const response=await safe(()=>native.request({method,path,...(options?.body===undefined?{}:{body:JSON.stringify(options.body)}),...(options?.operationId?{operationId:options.operationId}:{})}));
   if(!Number.isInteger(response.httpStatus)||response.httpStatus<100||response.httpStatus>599||typeof response.body!=='string')throw new OnlineError('NATIVE_PROTOCOL_ERROR');
   return parseApiReply<T>(response.httpStatus,response.body);
  },
  invalidate:()=>safe(()=>native.invalidateAccess())
 };
}
export async function prepareNativeOnline(config:RuntimeConfig,canNetwork:()=>boolean):Promise<OnlineSession>{
 requireNative();
 if(config.mode!=='aws-dev'||config.transport!=='direct-https')throw Error('NATIVE_ENVIRONMENT_REQUIRED');
 const options:NativeConfig={apiOrigin:config.targetOrigin,poolId:config.poolId,clientId:config.clientId,economyEnabled:config.economyEnabled===true,purchaseEnabled:config.purchaseEnabled===true,...(config.rankingBucket?{rankingBucket:config.rankingBucket}:{})};
 const result=await safe(()=>native.configure(options));if(result.ok!==true)throw Error('NATIVE_CONFIG_INVALID');
 await prepareNativeStorage([options.apiOrigin,options.poolId,options.clientId].join('|'));
 const online=new OnlineSession(canNetwork,adapter(!!config.rankingBucket,config.economyEnabled===true,config.purchaseEnabled===true));online.verifyLocalIdentity();await flushStorage();return online;
}
