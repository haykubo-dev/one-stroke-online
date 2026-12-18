export type PuzzleState = {
  currentNode: number | null;
  usedEdges: Set<number>;
  acquiredKeys: Set<string>;
  nextOrder: number;
  usedPortals: Set<string>;
};
export function initialState(): PuzzleState {
  return {currentNode:null, usedEdges:new Set(), acquiredKeys:new Set(), nextOrder:1, usedPortals:new Set()};
}
export function copyState(s: PuzzleState): PuzzleState {
  return {...s, usedEdges:new Set(s.usedEdges), acquiredKeys:new Set(s.acquiredKeys), usedPortals:new Set(s.usedPortals)};
}
