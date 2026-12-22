import { Capacitor,registerPlugin,type PluginListenerHandle } from '@capacitor/core';
import type { PublicKey } from './signingKey';
export type NativeConfig={apiOrigin:string;poolId:string;clientId:string;rankingBucket?:string;economyEnabled?:boolean;purchaseEnabled?:boolean};
export type StoreTransaction={transactionId:string;productId:string;signedTransaction:string};
export type StoreProduct={productId:string;displayPrice:string};
interface OsoNativePlugin{
 addListener(eventName:'storeTransactionPending',listener:()=>void):Promise<PluginListenerHandle>;
 storeProducts():Promise<{products:StoreProduct[]}>;
 storePurchase(options:{productId:string;appAccountToken:string}):Promise<{status:'verified'|'pending'|'cancelled';transaction?:StoreTransaction}>;
 storeUnfinished():Promise<{transactions:StoreTransaction[]}>;
 storeRestore():Promise<{transactions:StoreTransaction[]}>;
 storeFinish(options:{transactionId:string}):Promise<{ok:boolean}>;
 configure(config:NativeConfig):Promise<{ok:boolean}>;
 prepareStorage():Promise<void>;
 verifyStorage():Promise<void>;
 readPreferences():Promise<{value:string|null}>;
 writePreferences(options:{value:string}):Promise<void>;
 key(options:{playerId:string;allowCreate:boolean}):Promise<{publicKey:PublicKey}>;
 sign(options:{playerId:string;payload:string}):Promise<{signature:string}>;
 refresh(options:{playerId:string}):Promise<{expiresIn?:number;reauth?:boolean}>;
 beginAuth(options:{playerId:string;username:string}):Promise<void>;
 completeAuth(options:{playerId:string}):Promise<{expiresIn:number}>;
 invalidateAccess():Promise<void>;
 fetchRankingPack(options:{url:string;contentHash:string;objectPath:string}):Promise<{raw:string}>;
 competitionClock():Promise<{ms:number}>;
 request(options:{method:string;path:string;body?:string;operationId?:string}):Promise<{httpStatus:number;body:string}>;
}
export const native=registerPlugin<OsoNativePlugin>('OsoNative');
export function requireNative(){
 if(Capacitor.getPlatform()!=='ios'||!Capacitor.isNativePlatform()||!Capacitor.isPluginAvailable('OsoNative'))throw Error('IOS_NATIVE_BRIDGE_REQUIRED');
}
