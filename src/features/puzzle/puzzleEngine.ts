import type { Puzzle, PlayState } from './puzzleTypes';
import { initialState, copyState, type PuzzleState } from './puzzleState';
import { assertSupported, startState, transition, legalEdges, isComplete } from './puzzleRules';
export class PuzzleEngine {
  readonly puzzle: Puzzle;
  state: PlayState = 'READY';
  private data = initialState();
  private history: PuzzleState[] = [];
  constructor(puzzle: Puzzle) { assertSupported(puzzle); this.puzzle=puzzle; }
  get currentNode(): number | null {return this.data.currentNode;}
  get snapshot(): PuzzleState {return copyState(this.data);}
  start(nodeId:number):boolean {
    if(this.state!=='READY') return false;
    const next=startState(this.puzzle,nodeId); if(!next) return false;
    this.data=next; this.state='DRAWING'; return true;
  }
  resume(nodeId:number):boolean {
    if(this.state!=='WAITING'||this.currentNode!==nodeId) return false;
    this.state='DRAWING'; return true;
  }
  moveTo(nodeId:number):boolean {
    if(this.state!=='DRAWING') return false;
    const next=transition(this.puzzle,this.data,nodeId); if(!next) return false;
    this.history.push(copyState(this.data)); this.data=next;
    if(isComplete(this.puzzle,this.data)) this.state='CLEARED'; return true;
  }
  release():void {if(this.state==='DRAWING') this.state='WAITING';}
  get canUndo():boolean {return this.state!=='CLEARED'&&this.history.length>0;}
  undo():boolean {
    if(this.state==='CLEARED') return false;
    const previous=this.history.pop(); if(!previous) return false;
    this.data=previous; this.state='WAITING'; return true;
  }
  retry():void {this.data=initialState(); this.history=[]; this.state='READY';}
  isEdgeUsed(index:number):boolean {return this.data.usedEdges.has(index);}
  get progress():number {return this.data.usedEdges.size;}
  get total():number {return this.puzzle.edges.length;}
  get isDeadEnd():boolean {return this.currentNode!==null && this.state!=='CLEARED' && legalEdges(this.puzzle,this.data).length===0;}
}
