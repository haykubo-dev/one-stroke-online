import { resolveRuntimeConfig } from './environment';
import { ApiClient } from './apiClient';
// Vite validates these values at startup/build; no secrets belong to this object.
export const runtimeConfig=resolveRuntimeConfig(import.meta.env.MODE,{
 VITE_OSO_AWS_API_ORIGIN:import.meta.env.VITE_OSO_AWS_API_ORIGIN,
 VITE_OSO_COGNITO_POOL_ID:import.meta.env.VITE_OSO_COGNITO_POOL_ID,
 VITE_OSO_AWS_PURCHASE_ENABLED:import.meta.env.VITE_OSO_AWS_PURCHASE_ENABLED,
 VITE_OSO_AWS_ADS_ENABLED:import.meta.env.VITE_OSO_AWS_ADS_ENABLED,
 VITE_OSO_AWS_ECONOMY_ENABLED:import.meta.env.VITE_OSO_AWS_ECONOMY_ENABLED,
 VITE_OSO_AWS_RANKING_BUCKET:import.meta.env.VITE_OSO_AWS_RANKING_BUCKET,
 VITE_OSO_COGNITO_CLIENT_ID:import.meta.env.VITE_OSO_COGNITO_CLIENT_ID,
},import.meta.env.DEV);
export function createConfiguredApiClient(getAccessToken:()=>string|null):ApiClient|null {
 if(!runtimeConfig.apiEnabled)return null;
 if(runtimeConfig.transport==='loopback-proxy'){
  if(!import.meta.env.DEV||window.location.origin!==runtimeConfig.apiOrigin)throw Error('Loopback API proxy requires the configured local Vite origin');
  return new ApiClient(runtimeConfig.apiOrigin,getAccessToken,'loopback-dev');
 }
 return new ApiClient(runtimeConfig.apiOrigin,getAccessToken);
}
