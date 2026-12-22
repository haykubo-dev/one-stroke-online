'use strict';
// Explicit, idempotent LOCAL fixture only. No API, AWS credentials, or remote database.
const fs=require('node:fs'),path=require('node:path');
const {LocalStore}=require('./sqlite-store.cjs');
const {need,pid,u,put,check,retry,iso}=require('../src/core.cjs');
async function grantFixture(db,player,now=Date.now()){
 need(pid(player));
 const a=u(player,'AUTH'),w=u(player,'WALLET'),r=u(player,'REWARD_STATE'),op=u(player,'TX#LOCAL_ECONOMY_FIXTURE_V1');
 return retry(async()=>{
  const [auth,wallet,state,old]=await Promise.all([a,w,r,op].map(k=>db.get(k)));
  need(auth?.data.accountState==='ACTIVE'&&wallet&&state,'LOCAL_PLAYER_NOT_FOUND',404);
  if(old)return false;
  await db.transact([check(a,auth),put(w,wallet,{...wallet.data,luxBalance:wallet.data.luxBalance+50,earnedLux:wallet.data.earnedLux+50,version:wallet.data.version+1}),put(r,state,{version:state.data.version+1}),put(op,null,{fixture:true,lux:50,createdAt:iso(now)}),put(u(player,'REWARD#LOCAL_FIXTURE_EXP'),null,{rewardId:'local-fixture-exp-v1',type:'EXP',amount:10,status:'PENDING',grantAt:iso(now)}),put(u(player,'REWARD#LOCAL_FIXTURE_HINT'),null,{rewardId:'local-fixture-hint-v1',type:'HINT',amount:1,status:'PENDING',grantAt:iso(now)})]);
  return true;
 });
}
if(require.main===module)(async()=>{
 if(process.argv.length!==5||process.argv[2]!=='grant-test-assets'||process.argv[4]!=='--local-only'||process.env.AWS_LAMBDA_FUNCTION_NAME||process.env.AWS_EXECUTION_ENV?.startsWith('AWS_Lambda'))throw Error('Usage: node backend/local/economy-fixture.cjs grant-test-assets PLAYER_ID --local-only');
 const player=process.argv[3];need(pid(player));
 const file=path.resolve(__dirname,'../../.oso-local/dev.sqlite');if(!fs.existsSync(file))throw Error('No local database');
 const db=new LocalStore(file);try{console.log(await grantFixture(db,player)?'LOCAL FIXTURE GRANTED: 50 LUX, 10 EXP, 1 HINT':'LOCAL FIXTURE ALREADY GRANTED');}finally{db.close();}
})().catch(e=>{console.error(e.code??e.message);process.exitCode=1;});
module.exports={grantFixture};
