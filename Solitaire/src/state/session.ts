/** Game-session state management: pure functions, no UI. */
import { Card } from '../engine/cards';
import { GameConfig } from '../engine/modes';
import { applyMove, deal, GameState, isWon, Move } from '../engine/rules';
import { addPoints, displayScore, movePoints } from '../engine/scoring';

export interface Snapshot { state: GameState; base: number; moves: number }
export interface Session {
  id: number; config: GameConfig; deck: Card[]; verified: boolean;
  state: GameState; base: number; moves: number; elapsed: number;
  status: 'playing' | 'won' | 'lost';
  undo: Snapshot[]; redo: Snapshot[];
  usedUndo: boolean; usedHint: boolean;
  counted: boolean;   // already counted in "games played"
  practice: boolean;  // replay of a deal that was already won
}
export const HISTORY_LIMIT = 600;

export function newSession(config: GameConfig, deck: Card[], verified = false): Session {
  return {
    id: Date.now() + Math.random(), config, deck: deck.slice(), verified,
    state: deal(deck, config.draw, config.maxPasses), base: 0, moves: 0, elapsed: 0, status: 'playing',
    undo: [], redo: [], usedUndo: false, usedHint: false, counted: false, practice: false,
  };
}
const snap = (s: Session): Snapshot => ({ state: s.state, base: s.base, moves: s.moves });

export function play(s: Session, m: Move): { session: Session; flipped: boolean } {
  if (s.status !== 'playing') return { session: s, flipped: false };
  const { state, flipped } = applyMove(s.state, m);
  return {
    flipped: flipped !== null,
    session: {
      ...s, state,
      base: addPoints(s.base, movePoints(s.state, m, flipped !== null)),
      moves: s.moves + 1,
      status: isWon(state) ? 'won' : 'playing',
      undo: [...s.undo.slice(-(HISTORY_LIMIT - 1)), snap(s)], redo: [],
    },
  };
}
export function undo(s: Session): Session {
  const prev = s.undo[s.undo.length - 1];
  if (!prev || s.status !== 'playing') return s;
  return { ...s, ...prev, undo: s.undo.slice(0, -1), redo: [...s.redo, snap(s)], usedUndo: true };
}
export function redo(s: Session): Session {
  const next = s.redo[s.redo.length - 1];
  if (!next || s.status !== 'playing') return s;
  return { ...s, ...next, undo: [...s.undo, snap(s)], redo: s.redo.slice(0, -1), status: isWon(next.state) ? 'won' : 'playing' };
}
/** Same deal from the beginning. A started game stays counted. */
export function restart(s: Session): Session {
  return { ...newSession(s.config, s.deck, s.verified), counted: s.counted && s.status === 'playing', practice: s.practice || s.status === 'won' };
}
export function tick(s: Session, seconds: number): Session {
  if (s.status !== 'playing' || (s.moves === 0 && !s.counted)) return s;
  let elapsed = s.elapsed + seconds;
  const limit = s.config.timeLimit;
  if (limit && elapsed >= limit) return { ...s, elapsed: limit, status: 'lost' };
  return { ...s, elapsed };
}
export const score = (s: Session) =>
  displayScore(s.config.scoring, s.state, s.base, Math.floor(s.elapsed), s.status === 'won');
