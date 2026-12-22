'use strict';
// This module is intentionally outside backend/src (the CDK Lambda asset).
const http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {LocalStore}=require('./sqlite-store.cjs');
const {createLocalAuth}=require('./local-auth.cjs');
const {createHandler}=require('../src/api.cjs');
const {routes}=require('../src/contract.cjs');
const {Failure,need}=require('../src/core.cjs');
const FRONT='http://127.0.0.1:5173';
const enabled=routes.filter(r=>r.enabled||r.id>=18&&r.id<=22||r.id===24);
function match(method,pathname){
 for(const r of enabled){
  if(r.method!==method)continue;
  if(r.path===pathname)return {route:r,pathParameters:{}};
  const names=[...r.path.matchAll(/\{([A-Za-z]+)\}/g)].map(m=>m[1]);
  if(names.length){const m=pathname.match(new RegExp('^'+r.path.replace(/\{[A-Za-z]+\}/g,'([A-Za-z0-9_-]{1,100})')+'$'));if(m)return {route:r,pathParameters:Object.fromEntries(names.map((name,i)=>[name,m[i+1]]))};}
 }
 return null;
}
async function readBody(req,limit){
 let size=0;const chunks=[];
 for await(const c of req){size+=c.length;need(size<=limit,'BODY_TOO_LARGE',413);chunks.push(c);}
 return Buffer.concat(chunks).toString('utf8');
}
function envelope(requestId,status,code,data=null){
 return {statusCode:status,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({result:{status:status<400?'SUCCESS':status<500?'APPLICATION_ERROR':'SYSTEM_ERROR',code,requestId},messages:status<400?[]:[{code,text:null,params:{}}],data})};
}
function localPort(raw){const p=Number(raw??4317);if(!Number.isInteger(p)||p<1024||p>65535||p===5173)throw Error('OSO_LOCAL_API_PORT must be a non-frontend port (1024–65535)');return p;}
async function startLocal({port=4317,file=path.resolve(__dirname,'../../.oso-local/dev.sqlite'),clock=Date.now}={}){
 if(process.env.AWS_LAMBDA_FUNCTION_NAME||process.env.AWS_EXECUTION_ENV?.startsWith('AWS_Lambda'))throw Error('Local adapter forbidden in Lambda');
 need(port===0||localPort(port)===port);
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const db=new LocalStore(file),auth=createLocalAuth(db,clock),handler=createHandler({db,identity:auth.identity,config:auth.config,clock,economy:true,competition:require('./ranking-local.cjs').createLocalCompetition(db)});
 const server=http.createServer(async(req,res)=>{
  const requestId=randomUUID();
  const send=result=>{if(!res.destroyed&&!res.headersSent){res.writeHead(result.statusCode,{...result.headers,'x-content-type-options':'nosniff'});res.end(result.body);}};
  try{
   // Vite proxy changes Host to this loopback endpoint. A foreign site/host must not use it.
   need(req.socket.remoteAddress==='127.0.0.1'&&req.headers.host==='127.0.0.1:'+server.address().port,'LOCAL_ONLY',403);
   need(!req.headers.origin||req.headers.origin===FRONT,'INVALID_ORIGIN',403);
   need(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin'||req.headers['sec-fetch-site']==='none','INVALID_ORIGIN',403);
   const url=new URL(req.url,'http://127.0.0.1');need(url.origin==='http://127.0.0.1','NOT_FOUND',404);
   const source=req.socket.remoteAddress;
   if(req.method==='GET'&&url.pathname==='/__oso_local/health'){send(envelope(requestId,200,'OK',{mode:'local-api',store:'sqlite',aws:false}));return;}
   if(req.method==='POST'&&['/__oso_local/auth/challenge','/__oso_local/auth/respond'].includes(url.pathname)){
    need(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''),'INVALID_CONTENT_TYPE');
    let body;try{body=JSON.parse(await readBody(req,32*1024));}catch(e){if(e instanceof Failure)throw e;throw new Failure('INVALID_JSON');}
    const data=await (url.pathname.endsWith('/challenge')?auth.challenge(body,source):auth.respond(body,source));
    send(envelope(requestId,200,'OK',data));return;
   }
   const m=match(req.method,url.pathname);need(m,'NOT_FOUND',404);need(!url.search||[21,22].includes(m.route.id),'INVALID_QUERY');need(new Set(url.searchParams.keys()).size===[...url.searchParams.keys()].length,'INVALID_QUERY');
   const claims=auth.verify(req.headers.authorization);
   // Only verified local token claims populate the trusted local adapter event.
   // Never copy claims, identity or generation from client headers/body.
   if(m.route.auth!=='A')need(claims,'UNAUTHORIZED',401);
   const body=await readBody(req,m.route.id===20?512*1024:m.route.id===14?256*1024:32*1024),timeEpoch=clock();
   const result=await handler({routeKey:m.route.key,pathParameters:m.pathParameters,queryStringParameters:Object.fromEntries(url.searchParams),headers:req.headers,body:body||undefined,requestContext:{requestId,timeEpoch,http:{sourceIp:source},...(claims?{authorizer:{jwt:{claims}}}:{})}});
   send(result);
  }catch(e){send(envelope(requestId,e instanceof Failure?e.status:503,e instanceof Failure?e.code:'DEPENDENCY_ERROR'));}
 });
 server.requestTimeout=20000;server.headersTimeout=10000;server.maxHeadersCount=50;
 try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});}
 catch(e){db.close();throw e;}
 const close=()=>new Promise((resolve,reject)=>server.close(e=>{db.close();e?reject(e):resolve();}));
 return {server,origin:'http://127.0.0.1:'+server.address().port,close};
}
if(require.main===module){
 startLocal({port:localPort(process.env.OSO_LOCAL_API_PORT)}).then(app=>{
  console.log('[OSO] LOCAL ONLY API:',app.origin);
  const stop=async()=>{await app.close();process.exit(0);};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
 }).catch(e=>{console.error('Local API startup failed:',e.code??e.message);process.exitCode=1;});
}
module.exports={startLocal,localPort};
