import { cardName, rankOf } from './cards';
import { applyMove, foundationCount, GameState, hiddenCount, isWon, legalMoves, Move, movingCards } from './rules';
import { findPath, isSafeToFound, locked } from './search';

export interface Hint { move: Move | null; text: string }

const where = (s: GameState, m: Move): string => {
  if (m.type !== 'move') return '';
  if (m.to.kind === 'foundation') return 'the foundation';
  const col = s.tableau[m.to.i];
  return col.up.length ? `the ${cardName(col.up[col.up.length - 1])} in column ${m.to.i + 1}` : `empty column ${m.to.i + 1}`;
};
const what = (s: GameState, m: Move) => (m.type === 'move' ? cardName(movingCards(s, m.from, m.count)![0]) : '');
export const describe = (s: GameState, m: Move) =>
  m.type === 'draw' ? 'Draw from the stock' : m.type === 'recycle' ? 'Turn the waste pile back into the stock' : `Move ${what(s, m)} to ${where(s, m)}`;

function rate(s: GameState, m: Move): { score: number; why: string } | null {
  if (m.type !== 'move') return null;
  const card = movingCards(s, m.from, m.count)![0];
  const src = m.from.kind === 'tableau' ? s.tableau[m.from.i] : null;
  const reveals = !!src && src.up.length === m.count && src.down.length > 0;
  if (reveals) return { score: 1000 + src!.down.length * 10 + (m.to.kind === 'foundation' ? 1 : 0), why: 'it turns over a hidden card' };
  if (m.to.kind === 'foundation') {
    if (!isSafeToFound(s, card)) return null;
    return { score: 700 - rankOf(card), why: 'it safely builds the foundation' };
  }
  const empties = !!src && src.up.length === m.count && src.down.length === 0 && rankOf(card) !== 13;
  if (empties) {
    const kingWaiting = s.tableau.some((c) => c.up.length && rankOf(c.up[0]) === 13 && c.down.length) ||
      (s.waste.length > 0 && rankOf(s.waste[s.waste.length - 1]) === 13);
    return kingWaiting ? { score: 800, why: 'it opens an empty column for a waiting King' } : null;
  }
  if (m.from.kind === 'waste') return { score: 500 + (rankOf(card) === 13 ? 0 : rankOf(card)), why: 'it brings a new card into play from the waste' };
  return null;
}

/**
 * Recommends one move. Every suggestion either makes permanent progress now or is the
 * first step of the shortest route that does, so following hints can never loop.
 */
export function getHint(s: GameState): Hint {
  if (isWon(s)) return { move: null, text: 'You have already won!' };
  let best: { m: Move; score: number; why: string } | null = null;
  for (const m of legalMoves(s)) {
    const r = rate(s, m);
    if (r && (!best || r.score > best.score)) best = { m, ...r };
  }
  if (best) return { move: best.m, text: `${describe(s, best.m)} — ${best.why}.` };

  const l = locked(s);
  const path = findPath(s, (n) => locked(n) < l);
  if (path.moves.length) {
    const first = path.moves[0];
    let t = s;
    for (const m of path.moves.slice(0, -1)) t = applyMove(t, m).state;
    const last = path.moves[path.moves.length - 1];
    const end = applyMove(t, last).state;
    const payoff = hiddenCount(end) < hiddenCount(s) ? 'turn over a hidden card' : `play the ${what(t, last)}`;
    const why = path.moves.length === 1 ? `it lets you ${payoff}` : `it is the first of ${path.moves.length} steps that let you ${payoff}`;
    return { move: first, text: `${describe(s, first)} — ${why}.` };
  }
  const f = foundationCount(s);
  const up = findPath(s, (n) => foundationCount(n) > f);
  if (up.moves.length) return { move: up.moves[0], text: `${describe(s, up.moves[0])} — it advances the foundations.` };
  return { move: null, text: up.exhausted && path.exhausted ? 'No useful moves remain. Try Undo, Restart or a New Game.' : 'No clear move found. Try drawing from the stock or use Undo.' };
}
