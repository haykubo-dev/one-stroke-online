import type { Difficulty, StageEntry } from './puzzleCatalog';
export function stageAccess(stages: StageEntry[], cleared: ReadonlySet<string>, classic: boolean) {
  const levels: Difficulty[] = ['BEGINNER','NORMAL','HARD','EXPERT','MASTER'];
  const count = (d: Difficulty) => stages.filter(s=>s.difficulty===d && cleared.has(s.id)).length;
  const total = (d: Difficulty) => stages.filter(s=>s.difficulty===d).length;
  const difficultyUnlocked = (d: Difficulty) => {
    const prior = levels.slice(0,levels.indexOf(d));
    if (!classic || d==='MASTER') return prior.every(p=>count(p)===total(p));
    return prior.length===0 || count(prior[prior.length-1])>=5;
  };
  const unlocked = (s: StageEntry) => {
    if (!difficultyUnlocked(s.difficulty)) return false;
    const prev=stages.find(p=>p.stage===s.stage-1 && (!classic || p.difficulty===s.difficulty));
    return !prev || cleared.has(prev.id);
  };
  const playable = (s: StageEntry) => !!s.file && unlocked(s);
  return {count,difficultyUnlocked,unlocked,playable};
}
