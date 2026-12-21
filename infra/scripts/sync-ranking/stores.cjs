'use strict';
const {DatabaseSync}=require('node:sqlite');
const {U,R,Rejected}=require('../../../backend/poc/sync-ranking/domain.cjs');
const D=require('@aws-sdk/client-dynamodb');
const names={users:'oso-sync-ranking-poc-users',rankings:'oso-sync-ranking-poc-rankings'};
function checkActions(actions){
  if(actions.length<1||actions.length>90)throw new Rejected('POC_TRANSACTION_LIMIT');
  const keys=new Set();
  let bytes=0;
  for(const a of actions){
    if(![U,R].includes(a.table))throw new Error('Unknown table');
    const k=JSON.stringify([a.table,a.pk,a.sk]);
    if(keys.has(k))throw new Error('Duplicate transaction target');keys.add(k);
    if(a.item){
      const size=Buffer.byteLength(JSON.stringify(toItem(a.item)));
      if(size>300*1024)throw new Rejected('POC_ITEM_LIMIT');
      bytes+=size;
    }
  }
  if(bytes>3*1024*1024)throw new Rejected('POC_TRANSACTION_LIMIT');
}
const indexAttrs=['rankingPk','rankingOrderKey','historyPk','historySk','expiresAt'];
function toAV(v){
  if(v===null)return {NULL:true};
  if(typeof v==='string')return {S:v};
  if(typeof v==='boolean')return {BOOL:v};
  if(typeof v==='number'&&Number.isSafeInteger(v))return {N:String(v)};
  if(Array.isArray(v))return {L:v.map(toAV)};
  if(typeof v==='object'&&v!==null)return {M:toMap(v)};
  throw new Error('Invalid DynamoDB value');
}
const toMap=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,toAV(v)]));
function fromAV(v){
  if('S'in v)return v.S;if('N'in v)return Number(v.N);if('BOOL'in v)return v.BOOL;
  if('NULL'in v)return null;if('L'in v)return v.L.map(fromAV);if('M'in v)return fromMap(v.M);
  throw new Error('Unknown DynamoDB value');
}
const fromMap=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,fromAV(v)]));
function toItem(item){
  const plain={pk:item.pk,sk:item.sk,version:item.version,data:item.data};
  for(const k of indexAttrs)if(item.data[k]!==undefined)plain[k]=item.data[k];
  return toMap(plain);
}
const parseItem=i=>i?fromMap(i):null;
class SQLiteStore{
  constructor(){
    this.db=new DatabaseSync(':memory:');
    this.db.exec('CREATE TABLE items(t TEXT,pk TEXT,sk TEXT,json TEXT,PRIMARY KEY(t,pk,sk));');
  }
  async get(k){
    const r=this.db.prepare('SELECT json FROM items WHERE t=? AND pk=? AND sk=?').get(k.table,k.pk,k.sk);
    return r?JSON.parse(r.json):null;
  }
  async transact(actions){
    checkActions(actions);
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const read=this.db.prepare('SELECT json FROM items WHERE t=? AND pk=? AND sk=?');
      const put=this.db.prepare('INSERT INTO items VALUES(?,?,?,?) ON CONFLICT(t,pk,sk) DO UPDATE SET json=excluded.json');
      for(const a of actions){
        const r=read.get(a.table,a.pk,a.sk), version=r?JSON.parse(r.json).version:null;
        if(version!==a.expected)throw new Rejected('CAS_CONFLICT');
        if(a.kind==='put')put.run(a.table,a.pk,a.sk,JSON.stringify(a.item));
      }
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  async remove(k){this.db.prepare('DELETE FROM items WHERE t=? AND pk=? AND sk=?').run(k.table,k.pk,k.sk);}
  async query(k,limit=2){
    let all=this.db.prepare('SELECT json FROM items WHERE t=?').all(k.table).map(r=>JSON.parse(r.json));
    if(k.index==='RankingIndex')all=all.filter(r=>r.data.rankingPk===k.pk).sort((a,b)=>a.data.rankingOrderKey<b.data.rankingOrderKey?-1:1);
    else if(k.index==='PlayerHistoryIndex')all=all.filter(r=>r.data.historyPk===k.pk).sort((a,b)=>a.data.historySk>b.data.historySk?-1:1);
    else all=all.filter(r=>r.pk===k.pk&&r.sk.startsWith(k.prefix||'')).sort((a,b)=>a.sk<b.sk?-1:1);
    return {items:all,pages:Math.max(1,Math.ceil(all.length/limit))};
  }
  close(){this.db.close();}
}
class DynamoStore{
  constructor(){this.db=new D.DynamoDBClient({region:'ap-northeast-1',maxAttempts:4});this.units={read:0,write:0,combinedUnclassified:0};}
  record(capacity){for(const c of Array.isArray(capacity)?capacity:capacity?[capacity]:[]){if(c.ReadCapacityUnits!==undefined||c.WriteCapacityUnits!==undefined){this.units.read+=c.ReadCapacityUnits??0;this.units.write+=c.WriteCapacityUnits??0;}else this.units.combinedUnclassified+=c.CapacityUnits??0;}}
  async preflight(){
    for(const [table,TableName] of Object.entries(names)){
      const d=(await this.db.send(new D.DescribeTableCommand({TableName}))).Table;
      if(d?.TableStatus!=='ACTIVE'||d.BillingModeSummary?.BillingMode!=='PAY_PER_REQUEST'||d.KeySchema?.length!==2||d.KeySchema[0].AttributeName!=='pk'||d.KeySchema[1].AttributeName!=='sk')throw new Error('Unexpected PoC table schema');
      const tags=(await this.db.send(new D.ListTagsOfResourceCommand({ResourceArn:d.TableArn}))).Tags;
      if(!tags.some(t=>t.Key==='Environment'&&t.Value==='sync-ranking-poc'))throw new Error('PoC tag missing');
      const wanted=table===R?['PlayerHistoryIndex','RankingIndex']:[];
      if(JSON.stringify((d.GlobalSecondaryIndexes??[]).map(i=>i.IndexName).sort())!==JSON.stringify(wanted))throw new Error('Unexpected indexes');
      if((d.GlobalSecondaryIndexes??[]).some(i=>i.IndexStatus!=='ACTIVE'))throw new Error('Index is not ready yet');
    }
  }
  async get(k){
    const r=await this.db.send(new D.GetItemCommand({TableName:names[k.table],Key:toMap({pk:k.pk,sk:k.sk}),ConsistentRead:true,ReturnConsumedCapacity:'TOTAL'}));
    this.record(r.ConsumedCapacity);return parseItem(r.Item);
  }
  async transact(actions){
    checkActions(actions);
    const TransactItems=actions.map(a=>{
      const common={TableName:names[a.table],ConditionExpression:a.expected===null?'attribute_not_exists(#p)':'#v = :v',
        ExpressionAttributeNames:a.expected===null?{'#p':'pk'}:{'#v':'version'},
        ...(a.expected===null?{}:{ExpressionAttributeValues:{':v':{N:String(a.expected)}}})};
      return a.kind==='check'?{ConditionCheck:{...common,Key:toMap({pk:a.pk,sk:a.sk})}}:{Put:{...common,Item:toItem(a.item)}};
    });
    try{const r=await this.db.send(new D.TransactWriteItemsCommand({TransactItems,ReturnConsumedCapacity:'TOTAL'}));this.record(r.ConsumedCapacity);}
    catch(e){
      if(e.name==='TransactionCanceledException'&&e.CancellationReasons?.some(x=>['ConditionalCheckFailed','TransactionConflict'].includes(x.Code)))throw new Rejected('CAS_CONFLICT');
      throw e;
    }
  }
  async remove(k){
    const r=await this.db.send(new D.DeleteItemCommand({TableName:names[k.table],Key:toMap({pk:k.pk,sk:k.sk}),ReturnConsumedCapacity:'TOTAL'}));this.record(r.ConsumedCapacity);
  }
  async query(k,limit=2){
    const items=[];let pages=0,cursor;
    const gsi=k.index, pkName=gsi==='RankingIndex'?'rankingPk':gsi==='PlayerHistoryIndex'?'historyPk':'pk';
    do{
      const r=await this.db.send(new D.QueryCommand({
        TableName:names[k.table],...(gsi?{IndexName:gsi}:{ConsistentRead:true}),
        KeyConditionExpression:'#p = :p'+(k.prefix?' AND begins_with(#s,:s)':''),
        ExpressionAttributeNames:{'#p':pkName,...(k.prefix?{'#s':'sk'}:{})},
        ExpressionAttributeValues:{':p':{S:k.pk},...(k.prefix?{':s':{S:k.prefix}}:{})},
        ScanIndexForward:gsi!=='PlayerHistoryIndex',Limit:limit,ReturnConsumedCapacity:'TOTAL',...(cursor?{ExclusiveStartKey:cursor}:{})
      }));
      this.record(r.ConsumedCapacity);pages++;items.push(...(r.Items??[]).map(parseItem));cursor=r.LastEvaluatedKey;
      if(pages>2500)throw Error('PoC page limit');
    }while(cursor);
    return {items,pages};
  }
  close(){this.db.destroy();}
}
module.exports={SQLiteStore,DynamoStore,names,checkActions};
