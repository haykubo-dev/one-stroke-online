import { defineConfig, loadEnv } from 'vite';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { resolveRuntimeConfig } from './src/services/online/environment.ts';
const require=createRequire(import.meta.url);
const origin='http://127.0.0.1:5173';
const proxyGuard={
 name:'oso-loopback-proxy-guard',
 configureServer(server:import('vite').ViteDevServer){
  server.middlewares.use((req,res,next)=>{
   if(!/^\/(v1(?:\/|$)|__oso_local(?:\/|$))/.test(req.url??'')){next();return;}
   const site=req.headers['sec-fetch-site'];
   if(req.headers.host!=='127.0.0.1:5173'||(req.headers.origin&&req.headers.origin!==origin)||(site&&site!=='same-origin'&&site!=='none')){
    res.statusCode=403;res.end('Invalid developer proxy origin');return;
   }
   next();
  });
 }
};
export default defineConfig(({command,mode,isPreview})=>{
 const dev=command==='serve'&&!isPreview;
 // VITE_* values are public build properties; OSO_LOCAL_* values stay server-side.
 const env=loadEnv(mode,process.cwd(),['VITE_OSO_','OSO_LOCAL_']);
 const config=resolveRuntimeConfig(mode,env,dev);
 if(config.mode==='preview')return {};
 if(config.mode==='aws-dev'&&!dev)return {};
 if(config.mode==='aws-dev'){
  // Only same-origin browser development proxy; signed app builds use the direct HTTPS URL.
  return {plugins:[proxyGuard],server:{host:'127.0.0.1',port:5173,strictPort:true,proxy:{
   '/v1/':{target:config.targetOrigin,changeOrigin:true,secure:true,configure(proxy){
    // Reject requests arriving via a remote Host/origin. Never act as a general open proxy.
    proxy.on('proxyReq',(outgoing,incoming)=>{
     if(incoming.headers.host!=='127.0.0.1:5173'||(incoming.headers.origin&&incoming.headers.origin!==origin))outgoing.destroy(new Error('Invalid developer proxy origin'));
     // AWS authorizes Bearer tokens; browser-origin headers are not the security boundary.
     outgoing.removeHeader('origin');
     outgoing.removeHeader('cookie');
    });
   }},
  }}};
 }
 // Never import the SQLite adapter into the browser or Lambda bundle.
 const {startLocal,localPort}=require(resolve(process.cwd(),'backend/local/server.cjs')) as {
  startLocal:(options:{port:number})=>Promise<{origin:string;close:()=>Promise<void>}>;
  localPort:(value:string|undefined)=>number;
 };
 const port=localPort(env.OSO_LOCAL_API_PORT);
 const target='http://127.0.0.1:'+port;
 return {
  plugins:[proxyGuard,{name:'oso-local-api',async configureServer(server){
   const app=await startLocal({port});
   console.log('[OSO] Local backend:',app.origin,'— SQLite; no AWS calls');
   server.httpServer?.once('close',()=>void app.close().catch(()=>{}));
  }}],
  server:{host:'127.0.0.1',port:5173,strictPort:true,proxy:{'/v1/':{target,changeOrigin:true},'/__oso_local/':{target,changeOrigin:true}}},
 };
});
