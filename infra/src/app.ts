import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const app = new cdk.App({analyticsReporting:false});
const stack = new cdk.Stack(app,'OsoAuthPoc',{
  stackName:'oso-auth-poc',env:{region:'ap-northeast-1'},
  synthesizer:new cdk.BootstraplessSynthesizer(),
  description:'DISPOSABLE ONE STROKE ONLINE auth technology PoC; no production data'
});
cdk.Tags.of(stack).add('Project','ONE-STROKE-ONLINE');
cdk.Tags.of(stack).add('Environment','auth-poc');
const prefix='oso-auth-poc';
const table = new dynamodb.Table(stack,'Table',{
  tableName:prefix,partitionKey:{name:'pk',type:dynamodb.AttributeType.STRING},
  billingMode:dynamodb.BillingMode.PAY_PER_REQUEST,timeToLiveAttribute:'ttl',
  removalPolicy:cdk.RemovalPolicy.DESTROY
});
const folder=resolve(__dirname,'../../backend/poc/auth');
const code=(name:string)=>lambda.Code.fromInline(readFileSync(resolve(folder,'common.cjs'),'utf8')+'\n'+readFileSync(resolve(folder,name+'.cjs'),'utf8'));
function fn(name:string,env:Record<string,string>) {
  const functionName=prefix+'-'+name;
  const lg=new logs.LogGroup(stack,name+'Logs',{logGroupName:'/aws/lambda/'+functionName,retention:logs.RetentionDays.ONE_WEEK,removalPolicy:cdk.RemovalPolicy.DESTROY});
  // Roles are created by the separate, administrator-reviewed IAM setup stack.
  const role=iam.Role.fromRoleArn(stack,name+'Role',stack.formatArn({service:'iam',region:'',resource:'role',resourceName:functionName+'-role'}),{mutable:false});
  return new lambda.Function(stack,name,{
    functionName,runtime:lambda.Runtime.NODEJS_22_X,handler:'index.handler',code:code(name),
    role,logGroup:lg,timeout:cdk.Duration.seconds(5),memorySize:128,reservedConcurrentExecutions:2,
    environment:{TABLE_NAME:table.tableName,...env}
  });
}
const trigger=fn('cognito',{});
const pool=new cognito.UserPool(stack,'Pool',{
  userPoolName:prefix,selfSignUpEnabled:false,signInAliases:{username:true},
  featurePlan:cognito.FeaturePlan.ESSENTIALS,
  removalPolicy:cdk.RemovalPolicy.DESTROY,deletionProtection:false,
  lambdaTriggers:{defineAuthChallenge:trigger,createAuthChallenge:trigger,verifyAuthChallengeResponse:trigger}
});
const client=new cognito.CfnUserPoolClient(stack,'Client',{
  userPoolId:pool.userPoolId,clientName:prefix,generateSecret:false,
  explicitAuthFlows:['ALLOW_CUSTOM_AUTH'],preventUserExistenceErrors:'ENABLED',
  accessTokenValidity:60,idTokenValidity:60,refreshTokenValidity:30,
  tokenValidityUnits:{accessToken:'minutes',idToken:'minutes',refreshToken:'days'},
  authSessionValidity:5,enableTokenRevocation:true,
  refreshTokenRotation:{feature:'ENABLED',retryGracePeriodSeconds:0}
});
const issuer= `https://cognito-idp.${stack.region}.amazonaws.com/${pool.userPoolId}`;
const gate=fn('gate',{CLIENT_ID:client.ref,ISSUER:issuer});
const api=new apigw.HttpApi(stack,'Api',{apiName:prefix,createDefaultStage:true});
const stage=api.defaultStage!.node.defaultChild as apigw.CfnStage;
stage.defaultRouteSettings={throttlingBurstLimit:5,throttlingRateLimit:2};
const auth=new HttpJwtAuthorizer('PocJwt',issuer,{jwtAudience:[client.ref]});
const integration=new HttpLambdaIntegration('PocIntegration',gate);
api.addRoutes({path:'/poc/session/challenge',methods:[apigw.HttpMethod.POST],integration,authorizer:auth});
api.addRoutes({path:'/poc/session/bind',methods:[apigw.HttpMethod.POST],integration,authorizer:auth});
api.addRoutes({path:'/poc/protected',methods:[apigw.HttpMethod.GET],integration,authorizer:auth});
new cdk.CfnOutput(stack,'PoolId',{value:pool.userPoolId});
new cdk.CfnOutput(stack,'ClientId',{value:client.ref});
new cdk.CfnOutput(stack,'TableName',{value:table.tableName});
new cdk.CfnOutput(stack,'ApiUrl',{value:api.apiEndpoint});
