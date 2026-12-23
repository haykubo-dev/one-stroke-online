'use strict';
const {awsStore}=require('./store.cjs');
const {makeIdentity}=require('./auth.cjs');
const {awsAccounts,awsTombstones}=require('./account-runtime.cjs');
exports.handler=async(event,context)=>{
 const db=awsStore(),{CognitoIdentityProviderClient}=require('@aws-sdk/client-cognito-identity-provider'),identity=makeIdentity(new CognitoIdentityProviderClient({maxAttempts:3}),process.env.POOL_ID);
 const shouldStop=()=>context.getRemainingTimeInMillis()<20000;
 const expiry=await awsTombstones().purgeExpired(Math.floor(Date.now()/1000),{shouldStop});
 const result=await awsAccounts(db,identity,{shouldStop}).runWork(Date.now(),{shouldStop});
 console.info(JSON.stringify({event:'account_worker',...result,expiry}));
 if(result.failures||expiry.pending)throw Error('ACCOUNT_WORK_RETRY_REQUIRED');
 return result;
};
