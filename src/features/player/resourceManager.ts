import { PLAYER_CONFIG as C } from './playerConfig';
import type { PlayerResources, ResourceType } from './playerTypes';
const keys={stamina:'stamina',hint:'hintCount',undo:'undoCount',lux:'luxCount'} as const;
function amount(n:number){if(!Number.isSafeInteger(n)||n<=0)throw Error('Invalid amount');}
export function recoverStamina(r:PlayerResources,now=Date.now()):void {
 if(r.stamina>=C.staminaCap){r.nextRecoveryAt=null;return;}
 if(r.nextRecoveryAt===null){r.nextRecoveryAt=now+C.recoveryMs;return;}
 if(now<r.nextRecoveryAt)return;
 const count=Math.min(C.staminaCap-r.stamina,1+Math.floor((now-r.nextRecoveryAt)/C.recoveryMs));
 r.stamina+=count;r.nextRecoveryAt=r.stamina>=C.staminaCap?null:r.nextRecoveryAt+count*C.recoveryMs;
}
export function spendResource(r:PlayerResources,type:ResourceType,n=1,now=Date.now()):boolean {
 amount(n);recoverStamina(r,now);const k=keys[type];if(r[k]<n)return false;r[k]-=n;recoverStamina(r,now);return true;
}
export function grantResource(r:PlayerResources,type:ResourceType,n=1,now=Date.now()):void {
 amount(n);recoverStamina(r,now);const k=keys[type];if(!Number.isSafeInteger(r[k]+n))throw Error('Resource overflow');r[k]+=n;recoverStamina(r,now);
}
