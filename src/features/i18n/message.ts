import { playerManager } from '../player/playerManager';
export function message(ja:string,en:string):string { return playerManager.get().settings.language==='ja'?ja:en; }
