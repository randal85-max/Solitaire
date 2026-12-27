import { rankOf } from './cards';
import { applyMove, GameState, isWon, legalMoves, Move, stateKey } from './rules';
import { autoCompletePlan, isSafeToFound } from './search';

/**
 * Depth-first solver used to guarantee winnable deals (Easy mode and Daily Challenge).
 * Deterministic: the same deal and node limit always give the same answer.
 */
export function solve(start: GameState, nodeLimit = 20000): Move[] | null {
  const seen = new Set<string>();
  let nodes = 0;
  const path: Move[] = [];

  function talonPlays(s: GameState): { prefix: Move[]; state: GameState; move: Move }[] {
    // Walk through the stock and collect every waste card that can be played.
    const out: { prefix: Move[]; state: GameState; move: Move }[] = [];
    const tried = new Set<number>();
    const seenTalon = new Set<string>();
    let t = s;
    const prefix: Move[] = [];
    for (let step = 0; step < 60; step++) {
      if (t.waste.length) {
        const top = t.waste[t.waste.length - 1];
        if (!tried.has(top)) {
          let found = false;
          for (const m of legalMoves(t))
            if (m.type === 'move' && m.from.kind === 'waste') { out.push({ prefix: prefix.slice(), state: t, move: m }); found = true; if (m.to.kind === 'foundation' || rankOf(top) === 13) break; }
          if (found) tried.add(top);
        }
      }
      const k = t.stock.length + ':' + t.waste.length;
      if (seenTalon.has(k)) break;
      seenTalon.add(k);
      const next: Move | null = t.stock.length ? { type: 'draw' } : legalMoves(t).some((m) => m.type === 'recycle') ? { type: 'recycle' } : null;
      if (!next) break;
      prefix.push(next);
      t = applyMove(t, next).state;
    }
    return out;
  }

  function candidates(s: GameState) {
    const list: { moves: Move[]; pri: number }[] = [];
    for (const m of legalMoves(s)) {
      if (m.type !== 'move' || m.from.kind === 'waste') continue;
      if (m.from.kind === 'foundation') {
        const f = s.foundations[m.from.i];
        if (!isSafeToFound(s, f[f.length - 1])) list.push({ moves: [m], pri: 1 });
        continue;
      }
      const col = s.tableau[m.from.i];
      const whole = col.up.length === m.count;
      if (m.to.kind === 'foundation') {
        const card = col.up[col.up.length - 1];
        if (isSafeToFound(s, card)) return [{ moves: [m], pri: 999 }];
        list.push({ moves: [m], pri: whole && col.down.length ? 95 : 60 });
      } else {
        if (whole && col.down.length === 0 && rankOf(col.up[0]) === 13) continue;
        if (!whole) {
          const under = col.up[col.up.length - m.count - 1];
          const canFound = s.foundations.some((f, i) => Math.floor(under / 13) === i && f.length === rankOf(under) - 1);
          list.push({ moves: [m], pri: canFound ? 55 : 5 });
        } else list.push({ moves: [m], pri: col.down.length ? 100 + col.down.length : 70 });
      }
    }
    for (const t of talonPlays(s))
      list.push({ moves: [...t.prefix, t.move], pri: (t.move.type === 'move' && t.move.to.kind === 'foundation' ? 80 : 40) - t.prefix.length * 0.1 });
    return list.sort((a, b) => b.pri - a.pri);
  }

  function dfs(s: GameState): boolean {
    if (isWon(s)) return true;
    const finish = autoCompletePlan(s);
    if (finish) { path.push(...finish); return true; }
    if (++nodes > nodeLimit || path.length > 400) return false;
    const key = stateKey(s);
    if (seen.has(key)) return false;
    seen.add(key);
    for (const c of candidates(s)) {
      let t = s;
      for (const m of c.moves) t = applyMove(t, m).state;
      path.push(...c.moves);
      if (dfs(t)) return true;
      path.length -= c.moves.length;
      if (nodes > nodeLimit) return false;
    }
    return false;
  }
  return dfs(start) ? path : null;
}
