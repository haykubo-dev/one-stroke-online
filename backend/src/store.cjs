'use strict';
const {Failure,need}=require('./core.cjs');
function av(v){if(v===null)return {NULL:true};if(typeof v==='string')return {S:v};if(typeof v==='boolean')return {BOOL:v};if(Number.isSafeInteger(v))return {N:String(v)};if(Array.isArray(v))return {L:v.map(av)};if(v&&typeof v==='object')return {M:map(v)};throw Error('Unsupported DB value');}
const map=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,av(v)]));
function un(v){if('S'in v)return v.S;if('N'in v)return Number(v.N);if('BOOL'in v)return v.BOOL;if('NULL'in v)return null;if('L'in v)return v.L.map(un);if('M'in v)return unmap(v.M);throw Error('Unsupported DB attribute');}
const unmap=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,un(v)]));
function encode(item){const out={...item};for(const key of ['expiresAt','rankingPk','rankingOrderKey','historyPk','historySk'])if(item.data[key]!==undefined)out[key]=item.data[key];return map(out);}
function validate(actions){
 need(actions.length>0&&actions.length<=90,'TRANSACTION_LIMIT',409);
 const seen=new Set();let bytes=0;
 for(const a of actions){need(['users','rankings'].includes(a.table)&&['put','check','delete'].includes(a.kind));const key=JSON.stringify([a.table,a.pk,a.sk]);need(!seen.has(key),'DUPLICATE_TRANSACTION_TARGET',500);seen.add(key);if(a.item){const n=Buffer.byteLength(JSON.stringify(encode(a.item)));need(n<=300*1024,'ITEM_LIMIT',409);bytes+=n;}}
 need(bytes<=3*1024*1024,'TRANSACTION_LIMIT',409);
}
class DynamoStore{
 constructor(client,tables,sdk=require('@aws-sdk/client-dynamodb')){this.client=client;this.tables=tables;this.sdk=sdk;}
 table(key){const t=this.tables[key.table];if(!t)throw Error('Unknown table');return t;}
 async get(k){const r=await this.client.send(new this.sdk.GetItemCommand({TableName:this.table(k),Key:map({pk:k.pk,sk:k.sk}),ConsistentRead:true}));return r.Item?unmap(r.Item):null;}
 async transact(actions){
  validate(actions);
  const TransactItems=actions.map(a=>{
   const common={TableName:this.table(a),ConditionExpression:a.expected===null?'attribute_not_exists(#p)':'#v = :v',ExpressionAttributeNames:a.expected===null?{'#p':'pk'}:{'#v':'version'},...(a.expected===null?{}:{ExpressionAttributeValues:{':v':{N:String(a.expected)}}})};
   const Key=map({pk:a.pk,sk:a.sk});
   return a.kind==='put'?{Put:{...common,Item:encode(a.item)}}:a.kind==='delete'?{Delete:{...common,Key}}:{ConditionCheck:{...common,Key}};
  });
  try{await this.client.send(new this.sdk.TransactWriteItemsCommand({TransactItems}));}catch(e){
    if(e.name==='TransactionCanceledException'&&e.CancellationReasons?.some(x=>['ConditionalCheckFailed','TransactionConflict'].includes(x.Code)))throw new Failure('CAS_CONFLICT',409);
    throw e;
  }
 }
 async page(table,pk,prefix,{cursor=null,limit=50}={}){
  need(Number.isInteger(limit)&&limit>0&&limit<=100&&(!cursor||cursor.pk===pk&&cursor.sk.startsWith(prefix)),'INVALID_CURSOR');
  const r=await this.client.send(new this.sdk.QueryCommand({TableName:this.table({table}),ConsistentRead:true,KeyConditionExpression:'#p=:p'+(prefix?' AND begins_with(#s,:s)':''),ExpressionAttributeNames:{'#p':'pk',...(prefix?{'#s':'sk'}:{})},ExpressionAttributeValues:map({':p':pk,...(prefix?{':s':prefix}:{})}),Limit:limit,...(cursor?{ExclusiveStartKey:map(cursor)}:{})}));
  return {items:(r.Items||[]).map(unmap),cursor:r.LastEvaluatedKey?unmap(r.LastEvaluatedKey):null};
 }
 async indexPage(index,scope,after,limit=20){
  need(['RankingIndex','PlayerHistoryIndex'].includes(index)&&typeof scope==='string'&&Number.isInteger(limit)&&limit>=1&&limit<=50);
  const ranking=index==='RankingIndex',pk=ranking?'rankingPk':'historyPk',sk=ranking?'rankingOrderKey':'historySk';
  const r=await this.client.send(new this.sdk.QueryCommand({TableName:this.table({table:'rankings'}),IndexName:index,KeyConditionExpression:'#p=:p'+(after?' AND #s '+(ranking?'>':'<')+' :s':''),ExpressionAttributeNames:{'#p':pk,...(after?{'#s':sk}:{})},ExpressionAttributeValues:map({':p':scope,...(after?{':s':after}:{})}),ScanIndexForward:ranking,Limit:limit}));
  return {items:(r.Items||[]).map(unmap),hasMore:!!r.LastEvaluatedKey};
 }
 async rankBefore(scope,key){
  let last,count=0;
  for(let page=0;page<8;page++){
   const r=await this.client.send(new this.sdk.QueryCommand({TableName:this.table({table:'rankings'}),IndexName:'RankingIndex',KeyConditionExpression:'#p=:p AND #s < :s',ExpressionAttributeNames:{'#p':'rankingPk','#s':'rankingOrderKey'},ExpressionAttributeValues:map({':p':scope,':s':key}),Select:'COUNT',Limit:500,...(last?{ExclusiveStartKey:last}:{})}));
   count+=r.Count??0;last=r.LastEvaluatedKey;if(!last)return count+1;
  }
  return null; // display approximation unavailable, do not fail a valid score
 }
 async list(table,pk,prefix,{max=1000}={}){
  const items=[];let cursor,pages=0;
  do{const r=await this.client.send(new this.sdk.QueryCommand({TableName:this.table({table}),ConsistentRead:true,KeyConditionExpression:'#p=:p AND begins_with(#s,:s)',ExpressionAttributeNames:{'#p':'pk','#s':'sk'},ExpressionAttributeValues:map({':p':pk,':s':prefix}),Limit:100,...(cursor?{ExclusiveStartKey:cursor}:{})}));
   items.push(...(r.Items||[]).map(unmap));cursor=r.LastEvaluatedKey;need(items.length<=max&&++pages<=Math.ceil(max/100)+4,'READ_LIMIT',503);
  }while(cursor);return items;
 }
}
function awsStore(){const {DynamoDBClient}=require('@aws-sdk/client-dynamodb');return new DynamoStore(new DynamoDBClient({maxAttempts:3}),{users:process.env.USER_TABLE,rankings:process.env.RANKING_TABLE});}
module.exports={DynamoStore,awsStore,validate,encode,unmap};
