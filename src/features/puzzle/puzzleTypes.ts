export type PuzzleNode = {
  id: number;
  x: number;
  y: number;
  order?: number;
  keyId?: string;
  warpId?: string;
};

export type PuzzleEdge = {
  from: number;
  to: number;
  direction?: "forward" | "backward";
  lockId?: string;
};

// CLASSICの星評価基準
export type StarCriteria = {
  three: {
    maxTimeMs: number;
    maxUndos: number;
    allowHints: boolean;
  };
  two: {
    maxTimeMs: number;
    allowHints: boolean;
  };
};

// 問題ごとのプレイ設定
export type PuzzleRules = {
  undoLimit: number | null;
  starCriteria?: StarCriteria;
};

export type Puzzle = {
  schemaVersion: number;
  season?: number;
  stage?: number;
  stageId?: string;
  id: string;
  mode: string;
  domain?: "VECTOR" | "SEQUENCE" | "ACCESS" | "PORTAL" | "NEXUS";
  difficulty: string;
  nodes: PuzzleNode[];
  edges: PuzzleEdge[];

  // 既存の問題JSONとの互換性を維持
  rules?: PuzzleRules;
};

export type PlayState = "READY" | "DRAWING" | "WAITING" | "CLEARED";

// 1回のプレイ結果
export type PlayResult = {
  puzzleId: string;
  clearTimeMs: number;
  undoCount: number;
  hintUsed: boolean;
};

// モード別評価で使用する結果
export type EvaluatedResult = PlayResult & {
  stars: number;
};
