// Pure configuration resolver: no network, credentials, storage or Vite-specific globals.
export type OnlineMode = 'preview'|'local-api'|'aws-dev';
export type PublicEnvironment = Readonly<Record<string,string|undefined>>;
export type RuntimeConfig =
 | {mode:'preview';apiEnabled:false}
 | {mode:'local-api';apiEnabled:true;transport:'loopback-proxy';apiOrigin:'http://127.0.0.1:5173';authMode:'local'}
 | {mode:'aws-dev';apiEnabled:true;transport:'loopback-proxy'|'direct-https';apiOrigin:string;targetOrigin:string;authMode:'cognito';region:'ap-northeast-1';poolId:string;clientId:string;rankingBucket?:string;economyEnabled?:true;purchaseEnabled?:true;adsEnabled?:true;accountEnabled?:true};
export function resolveRuntimeConfig(mode:string,env:PublicEnvironment,devServer:boolean):RuntimeConfig {
 if(mode==='development'||mode==='production'||mode==='preview')return {mode:'preview',apiEnabled:false};
 if(mode==='local-api'){
  if(!devServer)throw Error('local-api is development-server only');
  return {mode,apiEnabled:true,transport:'loopback-proxy',apiOrigin:'http://127.0.0.1:5173',authMode:'local'};
 }
 if(mode!=='aws-dev')throw Error('Unsupported or unreleased environment: '+mode);
 const target=env.VITE_OSO_AWS_API_ORIGIN??'',poolId=env.VITE_OSO_COGNITO_POOL_ID??'',clientId=env.VITE_OSO_COGNITO_CLIENT_ID??'';
 // Current HTTP API uses its AWS API Gateway origin; no stages, paths, credentials or custom hosts.
 if(!/^https:\/\/[a-z0-9]+\.execute-api\.ap-northeast-1\.amazonaws\.com\/?$/.test(target))throw Error('VITE_OSO_AWS_API_ORIGIN must be the Tokyo DEV API Gateway HTTPS origin');
 if(!/^ap-northeast-1_[A-Za-z0-9]+$/.test(poolId))throw Error('VITE_OSO_COGNITO_POOL_ID is missing or invalid');
 if(!/^[a-z0-9]{20,128}$/.test(clientId))throw Error('VITE_OSO_COGNITO_CLIENT_ID is missing or invalid');
 const targetOrigin=new URL(target).origin;
 const rankingBucket=env.VITE_OSO_AWS_RANKING_BUCKET;
 const economy=env.VITE_OSO_AWS_ECONOMY_ENABLED,purchase=env.VITE_OSO_AWS_PURCHASE_ENABLED,ads=env.VITE_OSO_AWS_ADS_ENABLED,account=env.VITE_OSO_AWS_ACCOUNT_ENABLED;
 for(const flag of [purchase,ads,account])if(flag&&flag!=='true'&&flag!=='false')throw Error('Invalid DEV monetization flag');
 if(economy&&economy!=='true'&&economy!=='false')throw Error('Invalid DEV economy flag');
 if(rankingBucket&&!/^oso-dev-ranking-packs-\d{12}-ap-northeast-1$/.test(rankingBucket))throw Error('Invalid DEV ranking bucket');
 return {mode,apiEnabled:true,authMode:'cognito',region:'ap-northeast-1',poolId,clientId,targetOrigin,...(economy==='true'?{economyEnabled:true as const}:{}),...(purchase==='true'?{purchaseEnabled:true as const}:{}),...(ads==='true'?{adsEnabled:true as const}:{}),...(account==='true'?{accountEnabled:true as const}:{}),...(rankingBucket?{rankingBucket}:{}),apiOrigin:devServer?'http://127.0.0.1:5173':targetOrigin,transport:devServer?'loopback-proxy':'direct-https'};
}
