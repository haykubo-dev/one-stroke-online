import type { PlayerSettings } from './playerTypes';
export function updateSettings(s:PlayerSettings,patch:Partial<PlayerSettings>):void {
 const next={...s,...patch};if(!['ja','en'].includes(next.language))throw Error('Invalid language');
 for(const v of [next.bgmVolume,next.seVolume])if(!Number.isFinite(v)||v<0||v>1)throw Error('Invalid volume');
 for(const v of [next.reducedEffects,next.bgmEnabled,next.seEnabled,next.vibrationEnabled])if(typeof v!=='boolean')throw Error('Invalid setting');Object.assign(s,next);
}
