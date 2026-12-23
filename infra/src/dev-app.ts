import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import { buildSync } from 'esbuild';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { resolve } from 'node:path';
import { readFileSync,rmSync } from 'node:fs';
const app=new cdk.App({analyticsReporting:false});
const account=app.node.tryGetContext('devAccount');
if(typeof account!=='string'||!/^\d{12}$/.test(account))throw Error('Set -c devAccount=<explicit DEV account ID>; never use implicit/default account');
const stack=new cdk.Stack(app,'OsoDevCore',{stackName:'oso-dev-core',env:{account,region:'ap-northeast-1'},description:'DEV ONLY. No PROD or real purchases. Review permissions before deployment.'});
cdk.Tags.of(stack).add('Project','ONE-STROKE-ONLINE');cdk.Tags.of(stack).add('Environment','dev');
const attr=(name:string)=>({name,type:dynamodb.AttributeType.STRING});
function table(id:string,name:string){return new dynamodb.Table(stack,id,{tableName:name,partitionKey:attr('pk'),sortKey:attr('sk'),billingMode:dynamodb.BillingMode.PAY_PER_REQUEST,timeToLiveAttribute:'expiresAt',removalPolicy:cdk.RemovalPolicy.DESTROY});}
const users=table('Users','oso-dev-user'),rankings=table('Rankings','oso-dev-ranking');
rankings.addGlobalSecondaryIndex({indexName:'RankingIndex',partitionKey:attr('rankingPk'),sortKey:attr('rankingOrderKey'),projectionType:dynamodb.ProjectionType.KEYS_ONLY});
rankings.addGlobalSecondaryIndex({indexName:'PlayerHistoryIndex',partitionKey:attr('historyPk'),sortKey:attr('historySk'),projectionType:dynamodb.ProjectionType.KEYS_ONLY});
const source=resolve(__dirname,'../../backend/src');
const rankingDev=app.node.tryGetContext('rankingDev')==='true';
const economyDev=app.node.tryGetContext('economyDev')==='true';
const adsDev=app.node.tryGetContext('adsDev')==='true';
const purchaseDev=app.node.tryGetContext('purchaseDev')==='true';
const accountDev=app.node.tryGetContext('accountDev')==='true';
const appleAuthSecret=app.node.tryGetContext('appleAuthSecretArn');
const deletionSecret=app.node.tryGetContext('deletionHmacSecretArn');
function secretArn(value:unknown,name:string):value is string{return typeof value==='string'&&new RegExp('^arn:aws:secretsmanager:ap-northeast-1:'+account+':secret:'+name+'-[A-Za-z0-9]{6}$').test(value);}
if(accountDev&&(app.node.tryGetContext('accountIndexReady')!=='true'||!secretArn(appleAuthSecret,'oso-dev-apple-auth')||!secretArn(deletionSecret,'oso-dev-deletion-hmac')))throw Error('accountDev requires offline erasure index review and dedicated DEV secret ARNs');
const deletionTable=accountDev?new dynamodb.Table(stack,'DeletionExclusion',{tableName:'oso-dev-deletion-exclusion',partitionKey:attr('digest'),billingMode:dynamodb.BillingMode.PAY_PER_REQUEST,timeToLiveAttribute:'expiresAt',deletionProtection:true,removalPolicy:cdk.RemovalPolicy.RETAIN}):undefined;
if(deletionTable)deletionTable.addGlobalSecondaryIndex({indexName:'ExpiresAtIndex',partitionKey:attr('expiryBucket'),sortKey:{name:'expiresAt',type:dynamodb.AttributeType.NUMBER},projectionType:dynamodb.ProjectionType.KEYS_ONLY});
const appleKey=accountDev?new kms.Key(stack,'AppleAuthKey',{alias:'alias/oso-dev-apple-auth',enableKeyRotation:true,removalPolicy:cdk.RemovalPolicy.RETAIN,description:'DEV only: Sign in with Apple revocation tokens'}):undefined;
const accountEnv:Record<string,string>=deletionTable&&appleKey?{ACCOUNT_DEV_ENABLED:'true',DELETION_EXCLUSION_TABLE:deletionTable.tableName,DELETION_HMAC_SECRET_ARN:deletionSecret,APPLE_AUTH_SECRET_ARN:appleAuthSecret,APPLE_AUTH_KEY_ARN:appleKey.keyArn}:{};
const purchaseSecret=app.node.tryGetContext('purchaseSecretArn');
if(purchaseDev&&(typeof purchaseSecret!=='string'||!new RegExp('^arn:aws:secretsmanager:ap-northeast-1:'+account+':secret:oso-dev-apple-iap-[A-Za-z0-9]{6}$').test(purchaseSecret)))throw Error('purchaseDev requires the full DEV oso-dev-apple-iap secret ARN');
const purchaseEnv:Record<string,string>=purchaseDev?{PURCHASE_DEV_ENABLED:'true',APPLE_IAP_SECRET_ARN:purchaseSecret}:{};
const bundleDir=resolve(__dirname,'../.lambda-build');
if(rankingDev||purchaseDev||accountDev){rmSync(bundleDir,{recursive:true,force:true});buildSync({entryPoints:['api','cognito',...(rankingDev?['ranking-worker']:[]),...(purchaseDev?['apple-notifications']:[]),...(accountDev?['account-api','account-worker','apple-auth-notifications']:[])].map(n=>resolve(source,n+'.cjs')),outdir:bundleDir,outExtension:{'.js':'.cjs'},bundle:true,platform:'node',format:'cjs',target:'node22',nodePaths:[resolve(__dirname,'../node_modules')],logLevel:'warning'});}
const code=lambda.Code.fromAsset(rankingDev||purchaseDev||accountDev?bundleDir:source);
const bucket=rankingDev?new s3.Bucket(stack,'RankingPacks',{bucketName:'oso-dev-ranking-packs-'+account+'-ap-northeast-1',blockPublicAccess:s3.BlockPublicAccess.BLOCK_ALL,enforceSSL:true,encryption:s3.BucketEncryption.S3_MANAGED,versioned:true,removalPolicy:cdk.RemovalPolicy.RETAIN}):undefined;
function fn(id:string,name:string,handler:string,env:Record<string,string>,concurrency:number){
 const logGroup=new logs.LogGroup(stack,id+'Logs',{logGroupName:'/aws/lambda/'+name,retention:logs.RetentionDays.TWO_WEEKS,removalPolicy:cdk.RemovalPolicy.DESTROY});
 const role=new iam.Role(stack,id+'Role',{assumedBy:new iam.ServicePrincipal('lambda.amazonaws.com')});
 role.addToPolicy(new iam.PolicyStatement({actions:['logs:CreateLogStream','logs:PutLogEvents'],resources:[logGroup.logGroupArn,logGroup.logGroupArn+':*']}));
 const f=new lambda.Function(stack,id,{functionName:name,handler,code,runtime:lambda.Runtime.NODEJS_22_X,role,logGroup,memorySize:['RankingWorker','AccountWorker'].includes(id)?512:256,timeout:cdk.Duration.seconds(['RankingWorker','AccountWorker'].includes(id)?120:id==='Trigger'?5:accountDev&&id==='AccountApi'?29:20),reservedConcurrentExecutions:concurrency,environment:{ENVIRONMENT:'dev',USER_TABLE:users.tableName,RANKING_TABLE:rankings.tableName,...env}});
 return f;
}
const trigger=fn('Trigger','oso-dev-auth-trigger','cognito.handler',{},2);
trigger.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:ConditionCheckItem'],resources:[users.tableArn]}));
const pool=new cognito.UserPool(stack,'Pool',{userPoolName:'oso-dev-guest',selfSignUpEnabled:false,signInAliases:{username:true},featurePlan:cognito.FeaturePlan.ESSENTIALS,removalPolicy:cdk.RemovalPolicy.DESTROY,deletionProtection:false,lambdaTriggers:{defineAuthChallenge:trigger,createAuthChallenge:trigger,verifyAuthChallengeResponse:trigger}});
const client=new cognito.CfnUserPoolClient(stack,'Client',{userPoolId:pool.userPoolId,clientName:'oso-dev-client',generateSecret:false,explicitAuthFlows:['ALLOW_CUSTOM_AUTH'],preventUserExistenceErrors:'ENABLED',accessTokenValidity:60,idTokenValidity:60,refreshTokenValidity:30,tokenValidityUnits:{accessToken:'minutes',idToken:'minutes',refreshToken:'days'},authSessionValidity:5,enableTokenRevocation:true,refreshTokenRotation:{feature:'ENABLED',retryGracePeriodSeconds:0}});
const issuer='https://cognito-idp.'+stack.region+'.amazonaws.com/'+pool.userPoolId;
const registration=fn('Registration','oso-dev-registration','api.handler',{POOL_ID:pool.userPoolId,ISSUER:issuer,CLIENT_ID:client.ref,...(deletionTable?{ACCOUNT_DEV_ENABLED:'true',DELETION_EXCLUSION_TABLE:deletionTable.tableName,DELETION_HMAC_SECRET_ARN:deletionSecret}:{})},2);
const apiFn=fn('ApiHandler','oso-dev-api','api.handler',{POOL_ID:pool.userPoolId,ISSUER:issuer,CLIENT_ID:client.ref,...(bucket?{RANKING_DEV_ENABLED:'true',RANKING_BUCKET:bucket.bucketName}:{}),...(economyDev?{ECONOMY_DEV_ENABLED:'true'}:{}),...purchaseEnv,...(accountDev?{ACCOUNT_CHALLENGES_ENABLED:'true'}:{}),...(adsDev?{ADS_DEV_ENABLED:'true'}:{})},5);
// Transaction permissions are the item actions authorized by DynamoDB for TransactWriteItems.
for(const f of [registration,apiFn])f.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:Query','dynamodb:PutItem','dynamodb:ConditionCheckItem'],resources:[users.tableArn]}));
apiFn.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem'],resources:[rankings.tableArn]}));
registration.addToRolePolicy(new iam.PolicyStatement({actions:['cognito-idp:AdminCreateUser','cognito-idp:AdminGetUser','cognito-idp:AdminSetUserPassword'],resources:[pool.userPoolArn]}));
const http=new apigw.HttpApi(stack,'Http',{apiName:'oso-dev-core',createDefaultStage:true});
const stage=http.defaultStage!.node.defaultChild as apigw.CfnStage;
stage.defaultRouteSettings={throttlingRateLimit:10,throttlingBurstLimit:20};
const auth=new HttpJwtAuthorizer('Jwt',issuer,{jwtAudience:[client.ref]});
const regIntegration=new HttpLambdaIntegration('RegistrationIntegration',registration);
const integration=new HttpLambdaIntegration('ApiIntegration',apiFn);
const accountApi=accountDev?fn('AccountApi','oso-dev-account-api','account-api.handler',{...accountEnv,POOL_ID:pool.userPoolId,ISSUER:issuer,CLIENT_ID:client.ref},3):undefined;
const accountIntegration=accountApi?new HttpLambdaIntegration('AccountIntegration',accountApi):undefined;
type Route={id:number;method:string;path:string;auth:string;enabled:boolean;key:string};
const routes=JSON.parse(readFileSync(resolve(source,'routes.json'),'utf8')) as Route[];
const routeSettings:Record<string,apigw.CfnStage.RouteSettingsProperty>={};
for(const r of routes.filter(x=>x.enabled||(rankingDev&&x.id>=18&&x.id<=22)||(economyDev&&x.id===24)||(purchaseDev&&x.id===23)||(accountDev&&x.id>=5&&x.id<=11))){
 http.addRoutes({path:r.path,methods:[r.method as apigw.HttpMethod],integration:r.auth==='A'?regIntegration:r.id>=5&&r.id<=11?accountIntegration!:integration,...(['A','D','E'].includes(r.auth)?{}:{authorizer:auth})});
 if([1,2,3,5,6,7,8,9,10,11,14,23,24].includes(r.id))routeSettings[r.key]={throttlingRateLimit:r.id===2?2:5,throttlingBurstLimit:r.id===2?5:r.id===14?15:10};
}
if(purchaseDev){
 const notifications=fn('AppleNotifications','oso-dev-apple-notifications','apple-notifications.handler',{...purchaseEnv,...(accountDev?{ACCOUNT_PURCHASE_INDEX_ENABLED:'true'}:{})},2);
 notifications.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:ConditionCheckItem'],resources:[users.tableArn]}));
 for(const f of [apiFn,notifications])f.addToRolePolicy(new iam.PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:[purchaseSecret]}));
 http.addRoutes({path:'/integrations/apple/store-notifications',methods:[apigw.HttpMethod.POST],integration:new HttpLambdaIntegration('AppleNotificationsIntegration',notifications)});
 routeSettings['POST /integrations/apple/store-notifications']={throttlingRateLimit:2,throttlingBurstLimit:5};
}
if(accountApi&&deletionTable&&appleKey){
 const worker=fn('AccountWorker','oso-dev-account-worker','account-worker.handler',{...accountEnv,POOL_ID:pool.userPoolId,ISSUER:issuer,CLIENT_ID:client.ref},1);
 const notice=fn('AppleAuthNotifications','oso-dev-apple-auth-notifications','apple-auth-notifications.handler',accountEnv,2);
 const itemActions=['dynamodb:GetItem','dynamodb:Query','dynamodb:PutItem','dynamodb:ConditionCheckItem','dynamodb:DeleteItem'];
 for(const f of [accountApi,worker]) {
  f.addToRolePolicy(new iam.PolicyStatement({actions:itemActions,resources:[users.tableArn]}));
  f.addToRolePolicy(new iam.PolicyStatement({actions:['cognito-idp:AdminCreateUser','cognito-idp:AdminGetUser','cognito-idp:AdminSetUserPassword','cognito-idp:AdminDeleteUser'],resources:[pool.userPoolArn]}));
  f.addToRolePolicy(new iam.PolicyStatement({actions:['kms:Encrypt','kms:Decrypt'],resources:[appleKey.keyArn],conditions:{StringEquals:{'kms:EncryptionContext:application':'one-stroke-online','kms:EncryptionContext:purpose':'apple-revocation','kms:EncryptionContext:environment':'dev'}}}));
  f.addToRolePolicy(new iam.PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:[appleAuthSecret]}));
 }
 worker.addToRolePolicy(new iam.PolicyStatement({actions:itemActions,resources:[rankings.tableArn]}));
 worker.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:UpdateItem','dynamodb:DeleteItem'],resources:[deletionTable.tableArn]}));
 worker.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:Query'],resources:[deletionTable.tableArn+'/index/ExpiresAtIndex']}));
 for(const f of [worker,registration])f.addToRolePolicy(new iam.PolicyStatement({actions:['secretsmanager:GetSecretValue'],resources:[deletionSecret]}));
 registration.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem'],resources:[deletionTable.tableArn]}));
 notice.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:DeleteItem','dynamodb:ConditionCheckItem'],resources:[users.tableArn]}));
 http.addRoutes({path:'/integrations/apple/auth-notifications',methods:[apigw.HttpMethod.POST],integration:new HttpLambdaIntegration('AppleAuthNotificationIntegration',notice)});
 routeSettings['POST /integrations/apple/auth-notifications']={throttlingRateLimit:2,throttlingBurstLimit:5};
 const group=new scheduler.CfnScheduleGroup(stack,'AccountScheduleGroup',{name:'oso-dev-account'});
 const role=new iam.Role(stack,'AccountSchedulerRole',{assumedBy:new iam.ServicePrincipal('scheduler.amazonaws.com',{conditions:{StringEquals:{'aws:SourceAccount':account},ArnLike:{'aws:SourceArn':group.attrArn}}})});
 role.addToPolicy(new iam.PolicyStatement({actions:['lambda:InvokeFunction'],resources:[worker.functionArn]}));
 const schedule=new scheduler.CfnSchedule(stack,'AccountWorkSchedule',{name:'oso-dev-account-work',groupName:group.ref,scheduleExpression:'rate(5 minutes)',state:'ENABLED',flexibleTimeWindow:{mode:'OFF'},target:{arn:worker.functionArn,roleArn:role.roleArn,input:'{}',retryPolicy:{maximumEventAgeInSeconds:3600,maximumRetryAttempts:2}}});
 schedule.node.addDependency(role);
 new cloudwatch.Alarm(stack,'AccountWorkerErrorAlarm',{metric:worker.metricErrors({period:cdk.Duration.minutes(5)}),threshold:1,evaluationPeriods:1,treatMissingData:cloudwatch.TreatMissingData.NOT_BREACHING});
 new cdk.CfnOutput(stack,'AppleAuthNotificationUrl',{value:http.apiEndpoint+'/integrations/apple/auth-notifications'});
}
stage.routeSettings=routeSettings;
new cdk.CfnOutput(stack,'ApiUrl',{value:http.apiEndpoint});
new cdk.CfnOutput(stack,'PoolId',{value:pool.userPoolId});
new cdk.CfnOutput(stack,'ClientId',{value:client.ref});

if(bucket){
 const worker=fn('RankingWorker','oso-dev-ranking-worker','ranking-worker.handler',{RANKING_BUCKET:bucket.bucketName},2);
 for(const f of [apiFn,worker])f.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:Query','dynamodb:PutItem','dynamodb:ConditionCheckItem'],resources:[rankings.tableArn]}));
 apiFn.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:Query'],resources:[rankings.tableArn+'/index/RankingIndex',rankings.tableArn+'/index/PlayerHistoryIndex']}));
 worker.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:DeleteItem'],resources:[rankings.tableArn]}));
 worker.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:PutItem','dynamodb:ConditionCheckItem'],resources:[users.tableArn]}));
 for(const f of [apiFn,worker])f.addToRolePolicy(new iam.PolicyStatement({actions:['s3:GetObjectVersion'],resources:[bucket.arnForObjects('ranking-puzzles/*')]}));
 const group=new scheduler.CfnScheduleGroup(stack,'RankingScheduleGroup',{name:'oso-dev-ranking'});
 const role=new iam.Role(stack,'RankingSchedulerRole',{assumedBy:new iam.ServicePrincipal('scheduler.amazonaws.com',{conditions:{StringEquals:{'aws:SourceAccount':account},ArnLike:{'aws:SourceArn':group.attrArn}}})});
 role.addToPolicy(new iam.PolicyStatement({actions:['lambda:InvokeFunction'],resources:[worker.functionArn]}));
 const jobs=[['DAILY_CLOSE','cron(0 0 * * ? *)'],['DAILY_OPEN','cron(0 3 * * ? *)'],['RANKING_CLOSE','cron(0 0 1 * ? *)'],['RANKING_OPEN','cron(0 10 1 * ? *)'],['RECOVERY','cron(30 0 * * ? *)']];
 for(const [job,expr] of jobs){
  const schedule=new scheduler.CfnSchedule(stack,'Schedule'+job,{name:'oso-dev-'+job.toLowerCase().replace('_','-'),groupName:group.ref,scheduleExpression:expr,scheduleExpressionTimezone:'Asia/Tokyo',state:'ENABLED',flexibleTimeWindow:{mode:'OFF'},target:{arn:worker.functionArn,roleArn:role.roleArn,input:JSON.stringify({job,scheduledTime:'<aws.scheduler.scheduled-time>'}),retryPolicy:{maximumEventAgeInSeconds:3600,maximumRetryAttempts:2}}});
  schedule.node.addDependency(role);
 }
 new cdk.CfnOutput(stack,'RankingBucket',{value:bucket.bucketName});
}
