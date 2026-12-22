// Pure rules shared with automated boundary tests; time is supplied by caller.
export type AdState={version:1;foregroundMs:number;lastFullscreenAt:number|null;lastRewardAt:number|null};
export const AD_KEY='ad_state_v1',AD_CONFIG_KEY='ad_config_v1';
export type AdConfig={version:1;interstitialEnabled:boolean;rewardedEnabled:boolean;firstUseGraceSeconds:number;interstitialMinIntervalSeconds:number;rewardedCooldownSeconds:number;rewardedStamina:1;bannerEnabled:false};
export const AD_DEFAULTS=Object.freeze({initialGraceMs:600000,fullscreenIntervalMs:300000,rewardIntervalMs:900000,staminaCap:5});
export const emptyAdState=():AdState=>({version:1,foregroundMs:0,lastFullscreenAt:null,lastRewardAt:null});
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function validateAdState(v:AdState):AdState{
 if(v?.version!==1||!integer(v.foregroundMs)||v.foregroundMs>86400000||!(v.lastFullscreenAt===null||integer(v.lastFullscreenAt))||!(v.lastRewardAt===null||integer(v.lastRewardAt)))throw Error('INVALID_AD_STATE');
 return v;
}
const elapsed=(now:number,last:number|null,interval:number)=>last===null||(now>=last&&now-last>=interval);
export const safeAdConfig:AdConfig={version:1,interstitialEnabled:false,rewardedEnabled:false,firstUseGraceSeconds:600,interstitialMinIntervalSeconds:300,rewardedCooldownSeconds:900,rewardedStamina:1,bannerEnabled:false};
export function isAdConfig(v:unknown):v is AdConfig{
 const x=v as AdConfig;
 return x?.version===1&&typeof x.interstitialEnabled==='boolean'&&typeof x.rewardedEnabled==='boolean'&&integer(x.firstUseGraceSeconds)&&x.firstUseGraceSeconds>=600&&x.firstUseGraceSeconds<=86400&&integer(x.interstitialMinIntervalSeconds)&&x.interstitialMinIntervalSeconds>=300&&x.interstitialMinIntervalSeconds<=86400&&integer(x.rewardedCooldownSeconds)&&x.rewardedCooldownSeconds>=900&&x.rewardedCooldownSeconds<=86400&&x.rewardedStamina===1&&x.bannerEnabled===false;
}
export function interstitialAllowed(state:AdState,now:number,adRemoval:boolean|null,cfg:AdConfig=safeAdConfig){return cfg.interstitialEnabled&&adRemoval===false&&state.foregroundMs>=cfg.firstUseGraceSeconds*1000&&elapsed(now,state.lastFullscreenAt,cfg.interstitialMinIntervalSeconds*1000);}
export function rewardAllowed(state:AdState,now:number,stamina:number,cfg:AdConfig=safeAdConfig){return cfg.rewardedEnabled&&stamina<AD_DEFAULTS.staminaCap&&elapsed(now,state.lastFullscreenAt,cfg.interstitialMinIntervalSeconds*1000)&&elapsed(now,state.lastRewardAt,cfg.rewardedCooldownSeconds*1000);}
