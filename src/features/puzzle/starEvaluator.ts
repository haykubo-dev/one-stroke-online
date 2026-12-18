import type { PlayResult, StarCriteria } from "./puzzleTypes";
export function describeStarConditions(result: PlayResult, criteria?: StarCriteria) {
  const rows = [{ level: 1, label: "ステージクリア", ok: true, detail: "全ての線を通過" }];
  if (!criteria) return rows;
  for (const level of [2, 3] as const) {
    const rule = level === 2 ? criteria.two : criteria.three;
    const maxUndos = level === 3 ? criteria.three.maxUndos : undefined;
    const reasons: string[] = [];
    if (result.clearTimeMs > rule.maxTimeMs) reasons.push(`あと${(Math.ceil((result.clearTimeMs - rule.maxTimeMs) / 10) / 100).toFixed(2)}秒短縮`);
    if (maxUndos !== undefined && result.undoCount > maxUndos) reasons.push(`UNDOを${result.undoCount - maxUndos}回減らす`);
    if (result.hintUsed && !rule.allowHints) reasons.push("ヒントなしでクリア");
    const label = [`${rule.maxTimeMs / 1000}秒以内`, ...(maxUndos === undefined ? [] : [`UNDO ${maxUndos}回以下`]), ...(rule.allowHints ? [] : ["ヒントなし"])].join("・");
    rows.push({ level, label, ok: reasons.length === 0, detail: reasons.join(" / ") || "条件達成" });
  }
  return rows;
}
export function evaluateStars(result: PlayResult, criteria: StarCriteria): number {
  const rows = describeStarConditions(result, criteria);
  return rows[2].ok ? 3 : rows[1].ok ? 2 : 1;
}
