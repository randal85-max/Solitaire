import { foundationCount, GameState, Move } from './rules';
export type Scoring = 'standard' | 'vegas';
export const VEGAS_BUY_IN = 52;
export const VEGAS_PER_CARD = 5;

/** Points earned by one move (Windows standard rules). Vegas score is derived from the board. */
export function movePoints(before: GameState, m: Move, flipped: boolean): number {
  let p = flipped ? 5 : 0;
  if (m.type === 'recycle') {
    if (before.draw === 1) p -= 100;
    else if (before.pass >= 3) p -= 20;
  } else if (m.type === 'move') {
    if (m.from.kind === 'waste') p += m.to.kind === 'foundation' ? 10 : 5;
    else if (m.from.kind === 'tableau' && m.to.kind === 'foundation') p += 10;
    else if (m.from.kind === 'foundation') p -= 15;
  }
  return p;
}
export const addPoints = (score: number, delta: number) => Math.max(0, score + delta);
export const timePenalty = (seconds: number) => Math.floor(seconds / 10) * 2;
export const winBonus = (seconds: number) => (seconds > 30 ? Math.floor(700000 / seconds) : 0);
export const vegasScore = (s: GameState) => -VEGAS_BUY_IN + foundationCount(s) * VEGAS_PER_CARD;

export function displayScore(scoring: Scoring, s: GameState, base: number, seconds: number, won: boolean): number {
  if (scoring === 'vegas') return vegasScore(s);
  const v = Math.max(0, base - timePenalty(seconds));
  return won ? v + winBonus(seconds) : v;
}
export const formatMoney = (v: number) => (v < 0 ? '-$' : '$') + Math.abs(v);
