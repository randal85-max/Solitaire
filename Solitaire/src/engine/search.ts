import { rankOf, isRed } from './cards';
import { applyMove, foundationCount, GameState, hiddenCount, isWon, legalMoves, Move, stateKey } from './rules';

/** A card is "safe" on the foundation when no tableau card could ever need it back. */
export function isSafeToFound(s: GameState, card: number): boolean {
  const r = rankOf(card);
  if (r <= 2) return true;
  const opp = isRed(card) ? [0, 2] : [1, 3];
  return opp.every((i) => s.foundations[i].length >= r - 1);
}

/** Cards not yet committed to the tableau or foundations. Can never increase. */
export const locked = (s: GameState) => hiddenCount(s) + s.stock.length + s.waste.length;

export interface Path { moves: Move[]; exhausted: boolean }

/**
 * Breadth-first search for the shortest move sequence that reaches `goal`.
 * `exhausted` is true when every reachable position was examined and none reached it.
 */
export function findPath(start: GameState, goal: (s: GameState) => boolean, limit = 4000): Path {
  const seen = new Set([stateKey(start)]);
  let frontier: { s: GameState; moves: Move[] }[] = [{ s: start, moves: [] }];
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const node of frontier) {
      for (const m of legalMoves(node.s)) {
        if (m.type === 'move' && m.from.kind === 'foundation') {
          const f = node.s.foundations[m.from.i];
          if (isSafeToFound(node.s, f[f.length - 1])) continue;
        }
        const s = applyMove(node.s, m).state;
        const k = stateKey(s);
        if (seen.has(k)) continue;
        seen.add(k);
        const moves = [...node.moves, m];
        if (goal(s)) return { moves, exhausted: false };
        if (seen.size >= limit) return { moves: [], exhausted: false };
        next.push({ s, moves });
      }
    }
    frontier = next;
  }
  return { moves: [], exhausted: true };
}

/** True only when it is proven that no further progress is possible. */
export function isStuck(s: GameState, limit = 6000): boolean {
  if (isWon(s)) return false;
  const l = locked(s), f = foundationCount(s);
  return findPath(s, (n) => locked(n) < l || foundationCount(n) > f, limit).exhausted;
}

/** Move list that finishes the game, once no face-down tableau cards remain; else null. */
export function autoCompletePlan(start: GameState): Move[] | null {
  if (isWon(start) || hiddenCount(start) > 0) return null;
  let s = start;
  const plan: Move[] = [];
  let idle = 0;
  while (!isWon(s)) {
    const toFoundation = legalMoves(s).filter(
      (m) => m.type === 'move' && m.to.kind === 'foundation');
    let m: Move | undefined = toFoundation[0];
    if (!m) {
      // A waste card can be parked on the tableau to uncover what lies beneath.
      if (s.stock.length) m = { type: 'draw' };
      else {
        const park = s.draw === 3 ? legalMoves(s).find((x) => x.type === 'move' && x.from.kind === 'waste') : undefined;
        if (park) m = park;
        else if (legalMoves(s).some((x) => x.type === 'recycle')) m = { type: 'recycle' };
        else return null;
      }
      if (++idle > 120) return null;
    } else idle = 0;
    s = applyMove(s, m).state;
    plan.push(m);
  }
  return plan;
}
