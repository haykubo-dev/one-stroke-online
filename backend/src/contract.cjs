'use strict';
// PHASE 14-01 DEV API contract. Only enabled routes are wired by CDK.
const routes = [
 [1,'POST','/v1/auth/guest/challenge','A',true],
 [2,'POST','/v1/auth/guest/register','A',true],
 [3,'POST','/v1/auth/challenges','B',true],
 [4,'POST','/v1/auth/sessions','B',true],
 [5,'PUT','/v1/me/apple-link','C',false],
 [6,'DELETE','/v1/me/apple-link','C',false],
 [7,'POST','/v1/transfers/start','D',false],
 [8,'POST','/v1/transfers/verify','D',false],
 [9,'POST','/v1/transfers/complete','D',false],
 [10,'POST','/v1/me/deletion','C',false],
 [11,'GET','/v1/deletions/{id}','E',false],
 [12,'GET','/v1/me','C',true],
 [13,'PATCH','/v1/me/profile','C',true],
 [14,'POST','/v1/me/sync','C',true],
 [15,'GET','/v1/me/backup','C',true],
 [16,'GET','/v1/rankings/current','C',true],
 [17,'GET','/v1/rankings/{id}','C',true],
 [18,'PUT','/v1/rankings/{id}/entry','C',false],
 [19,'POST','/v1/rankings/{id}/plays','C',false],
 [20,'PUT','/v1/rankings/{id}/plays/{playId}/result','C',false],
 [21,'GET','/v1/rankings/{id}/leaderboard','C',false],
 [22,'GET','/v1/me/ranking-history','C',false],
 [23,'POST','/v1/me/purchases','C',false],
 [24,'POST','/v1/me/lux-redemptions','C',false],
].map(([id,method,path,auth,enabled])=>Object.freeze({id,method,path,auth,enabled,key:method+' '+path}));
const PRODUCTS=Object.freeze({remove_ads:{kind:'NON_CONSUMABLE',lux:0,targetJPY:1000},
 lux_pack_100:{kind:'CONSUMABLE',lux:100,targetJPY:500},lux_pack_210:{kind:'CONSUMABLE',lux:210,targetJPY:1000},lux_pack_440:{kind:'CONSUMABLE',lux:440,targetJPY:2000}});
const OFFERS=Object.freeze({stamina_1:{asset:'STAMINA',cost:5},hint_1:{asset:'HINT',cost:10},undo_1:{asset:'UNDO',cost:5}});
const DIFFICULTIES=Object.freeze(['NORMAL','HARD','EXPERT','MASTER']);
const REWARDS=Object.freeze({DAILY:{NORMAL:[3,2,1],HARD:[10,5,3],EXPERT:[20,15,10],MASTER:[30,20,10]},RANKING:{NORMAL:[30,20,10],HARD:[50,30,20],EXPERT:[80,50,30],MASTER:[150,100,80]}});
module.exports={routes,PRODUCTS,OFFERS,DIFFICULTIES,REWARDS};
