'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),{routes}=require('../../backend/src/contract.cjs');
assert.deepEqual(require('../../backend/src/routes.json'),routes);
const t=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../cdk.out/OsoDevCore.template.json'),'utf8'));
const rs=Object.values(t.Resources),of=x=>rs.filter(r=>r.Type===x);
const tables=of('AWS::DynamoDB::Table');assert.equal(tables.length,2);
for(const {Properties:p} of tables){assert.equal(p.BillingMode,'PAY_PER_REQUEST');assert.deepEqual(p.KeySchema.map(x=>x.AttributeName),['pk','sk']);assert.equal(p.TimeToLiveSpecification.AttributeName,'expiresAt');assert.ok(p.TableName.startsWith('oso-dev-'));}
const rank=tables.find(x=>x.Properties.TableName==='oso-dev-ranking').Properties;
assert.deepEqual(rank.GlobalSecondaryIndexes.map(x=>x.IndexName).sort(),['PlayerHistoryIndex','RankingIndex']);
assert.equal(rank.GlobalSecondaryIndexes.find(x=>x.IndexName==='RankingIndex').KeySchema[1].AttributeName,'rankingOrderKey');
assert.equal(rank.AttributeDefinitions.find(x=>x.AttributeName==='rankingOrderKey').AttributeType,'S');
const gatewayRoutes=of('AWS::ApiGatewayV2::Route').map(r=>r.Properties);
const enabled=of('AWS::Lambda::Function').some(f=>f.Properties.Environment.Variables.RANKING_DEV_ENABLED==='true');
const economy=of('AWS::Lambda::Function').some(f=>f.Properties.Environment.Variables.ECONOMY_DEV_ENABLED==='true');
const purchase=of('AWS::Lambda::Function').some(f=>f.Properties.Environment.Variables.PURCHASE_DEV_ENABLED==='true');
const notification=gatewayRoutes.find(x=>x.RouteKey==='POST /integrations/apple/store-notifications');assert.equal(!!notification,purchase);if(notification)assert.equal(notification.AuthorizationType,'NONE');
const active=r=>r.enabled||(enabled&&r.id>=18&&r.id<=22)||(economy&&r.id===24)||(purchase&&r.id===23);
assert.equal(gatewayRoutes.length,routes.filter(active).length+Number(purchase));
for(const r of routes){const match=gatewayRoutes.find(x=>x.RouteKey===r.key);assert.equal(!!match,active(r));if(match)assert.equal(match.AuthorizationType,r.auth==='A'?'NONE':'JWT');}
const pool=of('AWS::Cognito::UserPool')[0].Properties,client=of('AWS::Cognito::UserPoolClient')[0].Properties;
assert.equal(pool.UserPoolTier,'ESSENTIALS');assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly,true);
assert.deepEqual(client.ExplicitAuthFlows,['ALLOW_CUSTOM_AUTH']);assert.equal(client.RefreshTokenRotation.Feature,'ENABLED');
const functions=of('AWS::Lambda::Function');assert.equal(functions.length,(enabled?4:3)+Number(purchase));
for(const f of functions){assert.equal(f.Properties.Environment.Variables.ENVIRONMENT,'dev');assert.ok(f.Properties.ReservedConcurrentExecutions>0);assert.ok(f.Properties.FunctionName.startsWith('oso-dev-'));}
for(const policy of of('AWS::IAM::Policy'))for(const s of policy.Properties.PolicyDocument.Statement){const a=[s.Action].flat();assert.ok(a.every(x=>!x.includes('*')));assert.notEqual(s.Resource,'*');assert.ok(!a.some(x=>x==='dynamodb:Scan'||x==='iam:PassRole'||x==='kms:Decrypt'));}
const secretStatements=of('AWS::IAM::Policy').flatMap(x=>x.Properties.PolicyDocument.Statement).filter(x=>[x.Action].flat().includes('secretsmanager:GetSecretValue'));
assert.equal(secretStatements.length,purchase?2:0);
for(const s of secretStatements){assert.equal(s.Action,'secretsmanager:GetSecretValue');assert.match(s.Resource,/^arn:aws:secretsmanager:ap-northeast-1:\d{12}:secret:oso-dev-apple-iap-[A-Za-z0-9]{6}$/);}
assert.equal(of('AWS::KMS::Key').length,0);assert.equal(of('AWS::Events::Rule').length,0);assert.equal(of('AWS::Scheduler::Schedule').length,enabled?5:0);
const buckets=of('AWS::S3::Bucket');assert.equal(buckets.length,enabled?1:0);
if(enabled){const b=buckets[0];assert.equal(b.DeletionPolicy,'Retain');assert.equal(b.Properties.VersioningConfiguration.Status,'Enabled');assert.ok(Object.values(b.Properties.PublicAccessBlockConfiguration).every(Boolean));for(const s of of('AWS::Scheduler::Schedule')){assert.equal(s.Properties.ScheduleExpressionTimezone,'Asia/Tokyo');assert.equal(s.Properties.FlexibleTimeWindow.Mode,'OFF');assert.ok(s.Properties.Target.Input.includes('<aws.scheduler.scheduled-time>'));}}
const c=JSON.parse(fs.readFileSync(path.join(root,'public/puzzles/catalog.json'))),m=require('../../backend/src/stage-manifest.json');
assert.equal(Object.keys(m).length,c.filter(x=>['CLASSIC','CHALLENGE'].includes(x.mode)).length);
for(const e of c.filter(x=>['CLASSIC','CHALLENGE'].includes(x.mode)))assert.ok(m[e.mode+':'+e.stageId]);
console.log('PASS: DEV stack/routes/2 tables/2 GSIs/JWT/IAM/feature gates/catalog ('+Object.keys(m).length+' stages)');
