'use strict';
// Local manual settlement, never targets AWS and never advances the wall clock.
const path=require('node:path'),fs=require('node:fs');
const {LocalStore}=require('./sqlite-store.cjs');
const {settle}=require('./ranking-local.cjs');
const {parse}=require('../src/ranking.cjs');
(async()=>{
 if(process.argv.length!==5||process.argv[2]!=='settle'||process.argv[4]!=='--local-only'||process.env.AWS_LAMBDA_FUNCTION_NAME)throw Error('Usage: node backend/local/ranking-maintenance.cjs settle daily-YYYY-MM-DD --local-only');
 const id=process.argv[3];parse(id);
 const file=path.resolve(__dirname,'../../.oso-local/dev.sqlite');if(!fs.existsSync(file))throw Error('No local database');
 const db=new LocalStore(file);try{await settle(db,id,Date.now());console.log('LOCAL SETTLEMENT COMPLETE',id);}finally{db.close();}
})().catch(e=>{console.error(e.code??e.message);process.exitCode=1;});
