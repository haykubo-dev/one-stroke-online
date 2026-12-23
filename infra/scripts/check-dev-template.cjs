'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),{routes}=require('../../backend/src/contract.cjs');
assert.deepEqual(require('../../backend/src/routes.json'),routes);
const t=JSON.parse(fs.readFileSync(process.argv[2]||path.resolve(__dirname,'../cdk.out/OsoDevCore.template.json'),'utf8'));
const rs=Object.values(t.Resources),of=x=>rs.filter(r=>r.Type===x);
const account=of('AWS::Lambda::Function').some(f=>f.Properties.FunctionName==='oso-dev-account-api');
const allTables=of('AWS::DynamoDB::Table');assert.equal(allTables.length,2+Number(account));
const tables=allTables.filter(x=>x.Properties.TableName!=='oso-dev-deletion-exclusion');assert.equal(tables.length,2);
if(account){const table=allTables.find(x=>x.Properties.TableName==='oso-dev-deletion-exclusion');assert.equal(table.DeletionPolicy,'Retain');assert.equal(table.Properties.DeletionProtectionEnabled,true);assert.deepEqual(table.Properties.KeySchema.map(x=>x.AttributeName),['digest']);assert.equal(table.Properties.TimeToLiveSpecification.AttributeName,'expiresAt');assert.equal(table.Properties.BillingMode,'PAY_PER_REQUEST');assert.deepEqual(table.Properties.GlobalSecondaryIndexes.map(x=>x.IndexName),['ExpiresAtIndex']);assert.deepEqual(table.Properties.GlobalSecondaryIndexes[0].KeySchema.map(x=>x.AttributeName),['expiryBucket','expiresAt']);}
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
const authNotice=gatewayRoutes.find(x=>x.RouteKey==='POST /integrations/apple/auth-notifications');assert.equal(!!authNotice,account);if(authNotice)assert.equal(authNotice.AuthorizationType,'NONE');
const active=r=>r.enabled||(enabled&&r.id>=18&&r.id<=22)||(economy&&r.id===24)||(purchase&&r.id===23)||(account&&r.id>=5&&r.id<=11);
assert.equal(gatewayRoutes.length,routes.filter(active).length+Number(purchase)+Number(account));
for(const r of routes){const match=gatewayRoutes.find(x=>x.RouteKey===r.key);assert.equal(!!match,active(r));if(match)assert.equal(match.AuthorizationType,['A','D','E'].includes(r.auth)?'NONE':'JWT');}
const pool=of('AWS::Cognito::UserPool')[0].Properties,client=of('AWS::Cognito::UserPoolClient')[0].Properties;
assert.equal(pool.UserPoolTier,'ESSENTIALS');assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly,true);
assert.deepEqual(client.ExplicitAuthFlows,['ALLOW_CUSTOM_AUTH']);assert.equal(client.RefreshTokenRotation.Feature,'ENABLED');
const functions=of('AWS::Lambda::Function');assert.equal(functions.length,(enabled?4:3)+Number(purchase)+3*Number(account));
for(const f of functions){assert.equal(f.Properties.Environment.Variables.ENVIRONMENT,'dev');assert.ok(f.Properties.ReservedConcurrentExecutions>0);assert.ok(f.Properties.FunctionName.startsWith('oso-dev-'));}
for(const policy of of('AWS::IAM::Policy'))for(const s of policy.Properties.PolicyDocument.Statement){const a=[s.Action].flat();assert.ok(a.every(x=>!x.includes('*')));assert.notEqual(s.Resource,'*');assert.ok(!a.some(x=>x==='dynamodb:Scan'||x==='iam:PassRole'||(!account&&x==='kms:Decrypt')));}
const secretStatements=of('AWS::IAM::Policy').flatMap(x=>x.Properties.PolicyDocument.Statement).filter(x=>[x.Action].flat().includes('secretsmanager:GetSecretValue'));
assert.equal(secretStatements.length,(purchase?2:0)+(account?4:0));
for(const s of secretStatements){assert.equal(s.Action,'secretsmanager:GetSecretValue');assert.match(s.Resource,/^arn:aws:secretsmanager:ap-northeast-1:\d{12}:secret:oso-dev-(?:apple-iap|apple-auth|deletion-hmac)-[A-Za-z0-9]{6}$/);}
assert.equal(of('AWS::KMS::Key').length,Number(account));if(account){const key=of('AWS::KMS::Key')[0];assert.equal(key.DeletionPolicy,'Retain');assert.equal(key.Properties.EnableKeyRotation,true);const kmsStatements=of('AWS::IAM::Policy').flatMap(x=>x.Properties.PolicyDocument.Statement).filter(s=>[s.Action].flat().some(a=>a.startsWith('kms:')));assert.equal(kmsStatements.length,2);for(const s of kmsStatements){assert.deepEqual([s.Action].flat().sort(),['kms:Decrypt','kms:Encrypt']);assert.equal(s.Condition.StringEquals['kms:EncryptionContext:environment'],'dev');assert.equal(s.Condition.StringEquals['kms:EncryptionContext:purpose'],'apple-revocation');assert.deepEqual(s.Resource,{'Fn::GetAtt':[Object.keys(t.Resources).find(k=>t.Resources[k].Type==='AWS::KMS::Key'),'Arn']});}}assert.equal(of('AWS::Events::Rule').length,0);assert.equal(of('AWS::Scheduler::Schedule').length,(enabled?5:0)+Number(account));
const buckets=of('AWS::S3::Bucket');assert.equal(buckets.length,enabled?1:0);
if(enabled){const b=buckets[0];assert.equal(b.DeletionPolicy,'Retain');assert.equal(b.Properties.VersioningConfiguration.Status,'Enabled');assert.ok(Object.values(b.Properties.PublicAccessBlockConfiguration).every(Boolean));for(const s of of('AWS::Scheduler::Schedule').filter(s=>s.Properties.Name!=='oso-dev-account-work')){assert.equal(s.Properties.ScheduleExpressionTimezone,'Asia/Tokyo');assert.equal(s.Properties.FlexibleTimeWindow.Mode,'OFF');assert.ok(s.Properties.Target.Input.includes('<aws.scheduler.scheduled-time>'));}}
if(account){const worker=of('AWS::Scheduler::Schedule').find(x=>x.Properties.Name==='oso-dev-account-work');assert.equal(worker.Properties.ScheduleExpression,'rate(5 minutes)');assert.equal(worker.Properties.FlexibleTimeWindow.Mode,'OFF');assert.equal(of('AWS::CloudWatch::Alarm').length>=1,true);}
const c=JSON.parse(fs.readFileSync(path.join(root,'public/puzzles/catalog.json'))),m=require('../../backend/src/stage-manifest.json');
assert.equal(Object.keys(m).length,c.filter(x=>['CLASSIC','CHALLENGE'].includes(x.mode)).length);
for(const e of c.filter(x=>['CLASSIC','CHALLENGE'].includes(x.mode)))assert.ok(m[e.mode+':'+e.stageId]);
console.log('PASS: DEV stack/routes/2 tables/2 GSIs/JWT/IAM/feature gates/catalog ('+Object.keys(m).length+' stages)');
