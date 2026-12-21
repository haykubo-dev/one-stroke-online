const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const path=require('node:path');
const file=path.resolve(__dirname,'../cdk.out/OsoAuthPoc.template.json');
const text=fs.readFileSync(file,'utf8');
const t=JSON.parse(text);
const resources=Object.values(t.Resources);
const type=(name)=>resources.filter(x=>x.Type===name);
assert.ok(Buffer.byteLength(text)<51200,'direct CloudFormation template size limit');
const pool=type('AWS::Cognito::UserPool')[0].Properties;
assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly,true);
assert.equal(pool.UserPoolTier,'ESSENTIALS');
assert.equal(Object.keys(pool.LambdaConfig).length,3);
const client=type('AWS::Cognito::UserPoolClient')[0].Properties;
assert.deepEqual(client.ExplicitAuthFlows,['ALLOW_CUSTOM_AUTH']);
assert.equal(client.RefreshTokenRotation.Feature,'ENABLED');
assert.equal(client.GenerateSecret,false);
assert.equal(client.PreventUserExistenceErrors,'ENABLED');
assert.equal(client.AuthSessionValidity,5);
assert.equal(client.AccessTokenValidity,60);
assert.equal(client.IdTokenValidity,60);
assert.equal(client.RefreshTokenValidity,30);
assert.equal(type('AWS::DynamoDB::Table')[0].Properties.TimeToLiveSpecification.AttributeName,'ttl');
const routes=type('AWS::ApiGatewayV2::Route');
assert.equal(routes.length,3);
for(const route of routes)assert.equal(route.Properties.AuthorizationType,'JWT');
for(const fn of type('AWS::Lambda::Function')){
 assert.equal(fn.Properties.ReservedConcurrentExecutions,2);
 assert.equal(fn.Properties.Handler,'index.handler');
 const m={exports:{}};
 vm.runInNewContext(fn.Properties.Code.ZipFile,{require:createRequire(__filename),module:m,exports:m.exports,Buffer,process});
 assert.equal(typeof m.exports.handler,'function');
}
for(const p of type('AWS::IAM::Policy'))for(const s of p.Properties.PolicyDocument.Statement){
 assert.notEqual(s.Resource,'*');
 const actions=Array.isArray(s.Action)?s.Action:[s.Action];
 assert.ok(actions.every(a=>!a.includes('*')));
}
assert.equal(type('AWS::S3::Bucket').length,0);
assert.ok(!t.Parameters?.BootstrapVersion);
console.log('PASS: synthesized template guardrails, inline handler exports and size ('+Buffer.byteLength(text)+' bytes)');
assert.equal(type('AWS::IAM::Role').length,0,'IAM roles are administrator-provisioned');
assert.equal(type('AWS::IAM::Policy').length,0,'No IAM mutation by deployer');
assert.equal(type('AWS::CDK::Metadata').length,0);
for(const fn of type('AWS::Lambda::Function')){
 assert.ok(JSON.stringify(fn.Properties.Role).includes('/'+fn.Properties.FunctionName+'-role'));
}
const admin=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../admin/oso-auth-poc-access.json'),'utf8'));
const adminResources=Object.values(admin.Resources);
assert.equal(adminResources.filter(r=>r.Type==='AWS::IAM::Role').length,3);
assert.equal(adminResources.filter(r=>r.Type==='AWS::IAM::ManagedPolicy').length,2);
for(const r of adminResources){
 const props=r.Properties;
 const pol=props.PolicyDocument||props.Policies[0].PolicyDocument;
 for(const s of pol.Statement){
  assert.ok(s.Action.every(a=>a!=='*'&&!a.endsWith(':*')));
  assert.ok(!s.Action.some(a=>['iam:CreateRole','iam:PutRolePolicy','iam:AttachRolePolicy','lambda:InvokeFunction','kms:Decrypt'].includes(a)));
 }
 if(r.Type==='AWS::IAM::ManagedPolicy'){
  assert.deepEqual(props.Users,['one-stroke-dev']);
  assert.ok(JSON.stringify(pol).length<6144);
 }
}
const create=admin.Resources.DeveloperDeploy.Properties.PolicyDocument.Statement.find(s=>s.Sid==='CreatePocStack');
assert.deepEqual(new Set(create.Condition['ForAllValues:StringEquals']['cloudformation:ResourceTypes']),new Set(resources.map(r=>r.Type)));
console.log('PASS: admin role scope, stack resource-type allowlist, no IAM creation in main stack');
