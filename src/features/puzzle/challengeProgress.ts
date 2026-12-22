import { storage } from '../storage/repository';
export type StageRecord = {
  puzzleId: string;
  bestTimeMs: number;
  bestStars: number;
  clearCount?: number;
  lastClearId?: string;
};

const STORAGE_KEY = "challenge_progress_v2";

export function loadProgress(): StageRecord[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];

    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];

    return data.filter(
      (item): item is StageRecord =>
        item !== null &&
        typeof item === "object" &&
        typeof item.puzzleId === "string" &&
        typeof item.bestTimeMs === "number" &&
        Number.isFinite(item.bestTimeMs) &&
        item.bestTimeMs >= 0 &&
        Number.isInteger(item.bestStars) &&
        item.bestStars >= 0 &&
        item.bestStars <= 3,
    );
  } catch {
    return [];
  }
}

export function saveClearRecord(
  stageId: string,
  timeMs: number,
  stars: number,
  clearId?: string,
): void {
  if (!/^(vector|sequence|access|portal|nexus)_\d{3}$/.test(stageId)) {
    throw new Error("ステージIDが不正です");
  }

  if (!Number.isFinite(timeMs) || timeMs < 0) {
    throw new Error("クリアタイムが不正です");
  }

  if (!Number.isInteger(stars) || stars < 0 || stars > 3) {
    throw new Error("星評価が不正です");
  }

  const records = loadProgress();
  const existing = records.find((record) => record.puzzleId === stageId);

  if (existing) {
    if (clearId && existing.lastClearId === clearId) return;
    existing.clearCount = (existing.clearCount ?? 1) + 1;
    if (clearId) existing.lastClearId = clearId;
    existing.bestTimeMs = Math.min(existing.bestTimeMs, Math.round(timeMs));
    existing.bestStars = Math.max(existing.bestStars, stars);
  } else {
    records.push({
      puzzleId: stageId,
      bestTimeMs: Math.round(timeMs),
      bestStars: stars,
      clearCount: 1,
      ...(clearId ? { lastClearId: clearId } : {}),
    });
  }

  storage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export function nexusUnlockCount(records = loadProgress()): number {
  const ids = new Set(records.map(r => r.puzzleId));
  return ['vector','sequence','access','portal'].flatMap(d => [1,2,3].map(n => `${d}_${String(n).padStart(3,'0')}`)).filter(id => ids.has(id)).length;
}
