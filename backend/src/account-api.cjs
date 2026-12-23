'use strict';
const {createHandler}=require('./api.cjs');
const {routes}=require('./contract.cjs');
const {awsStore}=require('./store.cjs');
const {makeIdentity}=require('./auth.cjs');
const {awsAccounts}=require('./account-runtime.cjs');
let handler;
exports.handler=async event=>{
 if(!routes.some(r=>r.id>=5&&r.id<=11&&r.key===event.routeKey))return {statusCode:404,body:'{}'};
 if(!handler){const db=awsStore(),{CognitoIdentityProviderClient}=require('@aws-sdk/client-cognito-identity-provider'),identity=makeIdentity(new CognitoIdentityProviderClient({maxAttempts:3}),process.env.POOL_ID);
  handler=createHandler({db,identity,config:{issuer:process.env.ISSUER,clientId:process.env.CLIENT_ID},accounts:awsAccounts(db,identity)});}
 return handler(event);
};
