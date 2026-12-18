import type { StageEntry } from '../../features/puzzle/puzzleCatalog';
export type HomeProgress = { cleared: number; total: number; available: number; stars: number };
export function summarizeHomeProgress(stages: StageEntry[], records: {puzzleId:string;bestStars:number}[]): HomeProgress {
  const best = new Map<string,number>();
  for (const r of records) best.set(r.puzzleId, Math.max(best.get(r.puzzleId) ?? 0,r.bestStars));
  const available = stages.filter(s=>s.file !== null);
  return {total:stages.length,available:available.length,cleared:available.filter(s=>best.has(s.id)).length,stars:available.reduce((n,s)=>n+(best.get(s.id)??0),0)};
}
