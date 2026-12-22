import { AdMob,InterstitialAdPluginEvents,RewardAdPluginEvents,AdmobConsentStatus,MaxAdContentRating } from '@capacitor-community/admob';
import { atomic,storage,flushStorage,storageHealthy,hasNativeScope } from '../../features/storage/repository';
import { readAssets } from '../../features/player/officialAssets';
import { playerManager } from '../../features/player/playerManager';
import { savePlayer } from '../../features/player/playerStorage';
import { grantResource } from '../../features/player/resourceManager';
import { AD_KEY,AD_CONFIG_KEY,safeAdConfig,isAdConfig,emptyAdState,validateAdState,interstitialAllowed,rewardAllowed } from './adPolicy';
import type { OnlineSession } from './session';
const INTERSTITIAL='ca-app-pub-3940256099942544/4411468910',REWARDED='ca-app-pub-3940256099942544/1712485313';
const config=()=>{const raw=storage.getItem(AD_CONFIG_KEY);if(!raw)return safeAdConfig;try{const v:unknown=JSON.parse(raw);return isAdConfig(v)?v:safeAdConfig;}catch{return safeAdConfig;}};
const read=()=>validateAdState(JSON.parse(storage.getItem(AD_KEY)??JSON.stringify(emptyAdState())));
const edit=(fn:(s:ReturnType<typeof read>)=>void)=>{const s=read();fn(s);storage.setItem(AD_KEY,JSON.stringify(validateAdState(s)));};
export class AdClient {
 busy=false;
 private initialized=false;private consent=false;private initializing=false;
 private interstitialReady=false;private rewardReady=false;private loading=false;
 private nextLoad=0;private lastTick=performance.now();private foreground=0;
 private online:OnlineSession;private safe:()=>boolean;private home:()=>boolean;
 constructor(online:OnlineSession,safe:()=>boolean,home:()=>boolean){
  if(!hasNativeScope()||online.mode!=='native')throw Error('ADS_NATIVE_ONLY');
  this.online=online;this.safe=safe;this.home=home;
  window.setInterval(()=>{try{this.tick();}catch{this.consent=false;}},1000);
  document.addEventListener('visibilitychange',()=>{this.lastTick=performance.now();if(document.hidden)this.persistForeground();});
 }
 private notify(){window.dispatchEvent(new Event('oso-ad-status'));}
 private lock(v:boolean){this.busy=v;this.notify();}
 private permitted(){return this.online.ready&&!this.online.blocked&&!this.online.status().conflict&&storageHealthy()&&!document.hidden&&navigator.onLine&&this.safe();}
 private persistForeground(){
  if(this.foreground>0&&storageHealthy()&&this.online.ready){const add=this.foreground;edit(s=>{s.foregroundMs=Math.min(86400000,s.foregroundMs+add);});this.foreground=0;}
 }
 private tick(){
  const now=performance.now(),delta=Math.floor(Math.min(2000,Math.max(0,now-this.lastTick)));this.lastTick=now;
  if(this.online.ready&&!document.hidden&&!this.busy&&storageHealthy()&&read().foregroundMs<Math.max(600000,config().firstUseGraceSeconds*1000)){
   this.foreground+=delta;if(this.foreground>=10000||(read().foregroundMs<config().firstUseGraceSeconds*1000&&read().foregroundMs+this.foreground>=config().firstUseGraceSeconds*1000))this.persistForeground();
  }
  if(this.home()&&this.permitted()&&!this.busy&&(config().interstitialEnabled||config().rewardedEnabled)){if(!this.initialized&&!this.initializing&&Date.now()>=this.nextLoad)void this.initialize();else void this.preload();}
  if(!this.busy&&!this.home())this.notify();
 }
 private async initialize(){
  if(this.initializing||!this.permitted()||!this.home())return;
  this.initializing=true;this.lock(true);
  try{
   let info=await AdMob.requestConsentInfo();
   if(info.status===AdmobConsentStatus.REQUIRED&&info.isConsentFormAvailable)info=await AdMob.showConsentForm();
   this.consent=info.canRequestAds===true;
   if(this.consent){await AdMob.initialize({initializeForTesting:true,maxAdContentRating:MaxAdContentRating.General});this.initialized=true;}
  }catch{this.consent=false;}
  finally{this.initializing=false;this.nextLoad=Date.now()+60000;this.lock(false);}
  void this.preload();
 }
 async preload(){
  if(!this.initialized||!this.consent||!this.permitted()||!this.home()||this.busy||this.loading||Date.now()<this.nextLoad)return;
  this.loading=true;this.nextLoad=Date.now()+30000;
  try{
   const ent=readAssets().entitlements;
   if(ent?.adRemoval!==false||!config().interstitialEnabled)this.interstitialReady=false;
   if(!this.interstitialReady&&interstitialAllowed(read(),Date.now(),ent?.adRemoval??null,config())){
    await AdMob.prepareInterstitial({adId:INTERSTITIAL,isTesting:true,npa:true});this.interstitialReady=true;
   }
   if(this.home()&&this.permitted()&&!this.busy&&!this.rewardReady&&config().rewardedEnabled){
    await AdMob.prepareRewardVideoAd({adId:REWARDED,isTesting:true,npa:true});this.rewardReady=true;
   }
  }catch{/* No fill/load error never blocks navigation or grants anything. */}
  finally{this.loading=false;this.notify();}
 }
 get canReward(){try{return this.initialized&&this.consent&&this.rewardReady&&!this.busy&&!this.loading&&this.permitted()&&rewardAllowed(read(),Date.now(),playerManager.get().resources.stamina,config());}catch{return false;}}
 private markFullscreen(){edit(s=>{s.lastFullscreenAt=Date.now();});}
 async afterClear(){
  if(!this.initialized||!this.consent||!this.interstitialReady||this.busy||this.loading||this.online.status().busy||!this.permitted()||!interstitialAllowed(read(),Date.now(),readAssets().entitlements?.adRemoval??null,config()))return;
  this.lock(true);this.interstitialReady=false;
  const handles:Awaited<ReturnType<typeof AdMob.addListener>>[]=[];
  try{
   await flushStorage();
   const done=new Promise<void>(resolve=>{
    // Bound the native event wait; no future interstitial is loaded after a timeout.
    this.endPresentation=resolve;
   });
   handles.push(await AdMob.addListener(InterstitialAdPluginEvents.Showed,()=>{try{this.markFullscreen();}catch{this.consent=false;}}));
   handles.push(await AdMob.addListener(InterstitialAdPluginEvents.Dismissed,()=>this.endPresentation?.()));
   handles.push(await AdMob.addListener(InterstitialAdPluginEvents.FailedToShow,()=>this.endPresentation?.()));
   if(!this.permitted()||!interstitialAllowed(read(),Date.now(),readAssets().entitlements?.adRemoval??null,config()))return;
   const timeout=window.setTimeout(()=>{this.consent=false;this.endPresentation?.();},180000);
   try{await Promise.race([AdMob.showInterstitial({adId:INTERSTITIAL}).then(()=>done),done]);}finally{clearTimeout(timeout);}
   await flushStorage();
  }catch{/* Skip ad, preserve clear result and normal transition. */}
  finally{this.endPresentation=undefined;for(const h of handles)await h.remove().catch(()=>{});this.lock(false);}
 }
 private endPresentation?:()=>void;
 async reward(){
  if(!this.canReward||this.online.status().busy)throw Error('AD_NOT_AVAILABLE');
  this.lock(true);this.rewardReady=false;
  const handles:Awaited<ReturnType<typeof AdMob.addListener>>[]=[];
  let timeout=0;
  try{
   const done=new Promise<void>(resolve=>{this.endPresentation=resolve;});
   handles.push(await AdMob.addListener(RewardAdPluginEvents.Showed,()=>{try{this.markFullscreen();}catch{this.consent=false;}}));
   handles.push(await AdMob.addListener(RewardAdPluginEvents.Dismissed,()=>this.endPresentation?.()));
   handles.push(await AdMob.addListener(RewardAdPluginEvents.FailedToShow,()=>this.endPresentation?.()));
   timeout=window.setTimeout(()=>{this.consent=false;this.endPresentation?.();},180000);
   // The native Promise resolves at earned reward, before dismissal. Keep the UI locked until dismissal.
   const result=await Promise.race([AdMob.showRewardVideoAd({adId:REWARDED}),done.then(()=>null)]);
   let granted=false;
   if(result&&Number.isFinite(result.amount)&&result.amount>0){
    atomic(()=>{const p=playerManager.get();grantResource(p.resources,'stamina',1);savePlayer(p);edit(s=>{s.lastRewardAt=Date.now();s.lastFullscreenAt=Date.now();});});
    await flushStorage();window.dispatchEvent(new Event('player-resources-changed'));granted=true;
   }
   await done;return granted;
  }finally{clearTimeout(timeout);this.endPresentation=undefined;for(const h of handles)await h.remove().catch(()=>{});this.lock(false);}
 }

 async privacy(){
  if(this.busy||this.loading||!this.permitted())throw Error('AD_NOT_AVAILABLE');this.lock(true);this.consent=false;this.interstitialReady=false;this.rewardReady=false;
  try{
   let info=await AdMob.requestConsentInfo();
   if(info.privacyOptionsRequirementStatus==='REQUIRED')await AdMob.showPrivacyOptionsForm();
   info=await AdMob.requestConsentInfo();
   if(info.status===AdmobConsentStatus.REQUIRED&&info.isConsentFormAvailable)info=await AdMob.showConsentForm();
   this.consent=info.canRequestAds===true;
  }finally{this.lock(false);}
 }
}
