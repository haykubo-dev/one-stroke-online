export const PLAYER_CONFIG = {
  schemaVersion: 2, storageKey: 'one_stroke_player_v1',
  initial: { stamina:5, hintCount:5, undoCount:5, luxCount:0 },
  staminaCap:5, recoveryMs:15*60*1000,
  maxRank:100, baseExp:150, expIncrement:25,
  rankReward: { stamina:3, hintEvery5:1, undoEvery5:1, hintEvery10:2, undoEvery10:2 },
  firstClearExp: { BEGINNER:10, NORMAL:20, HARD:30, EXPERT:50, MASTER:100, CHALLENGE:50, DAILY:30, ENDLESS:100 },
  nameChangeLuxCost:100, newStarExp:10, defaultIcon:'default',
} as const;
