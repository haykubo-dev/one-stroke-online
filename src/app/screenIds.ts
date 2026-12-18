export const SCREEN_IDS = {
  HOME: "SCR-001",
  CLASSIC: "SCR-100",
  CHALLENGE: "SCR-200",
  RANKING: "SCR-300",
  DAILY_RANKING: "SCR-310",
  ENDLESS_RANKING: "SCR-320",
  PLAY: "SCR-400",
  RESULT: "SCR-410",
  SETTINGS: "SCR-500",
} as const;

export type ScreenId = (typeof SCREEN_IDS)[keyof typeof SCREEN_IDS];
