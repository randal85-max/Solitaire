import { Card, isRed, rankOf, suitOf } from './cards';

export interface Column { down: Card[]; up: Card[] }
export interface GameState {
  stock: Card[];            // last element = top
  waste: Card[];            // last element = playable card
  fan: number;              // how many waste cards are spread (Draw 3)
  foundations: Card[][];    // index = suit
  tableau: Column[];
  draw: 1 | 3;
  maxPasses: number;        // times the stock may be gone through; 0 = unlimited
  pass: number;             // current pass, starting at 1
}

export type Pile = { kind: 'waste' } | { kind: 'foundation'; i: number } | { kind: 'tableau'; i: number };
export type Move =
  | { type: 'draw' }
  | { type: 'recycle' }
  | { type: 'move'; from: Pile; to: Exclude<Pile, { kind: 'waste' }>; count: number };

export function deal(deck: Card[], draw: 1 | 3, maxPasses = 0): GameState {
  if (deck.length !== 52 || new Set(deck).size !== 52 || deck.some((c) => !Number.isInteger(c) || c < 0 || c > 51))
    throw new Error('Deck must contain 52 unique cards');
  const d = deck.slice();
  const tableau: Column[] = Array.from({ length: 7 }, () => ({ down: [], up: [] }));
  for (let row = 0; row < 7; row++)
    for (let col = row; col < 7; col++) {
      const c = d.pop()!;
      if (col === row) tableau[col].up.push(c);
      else tableau[col].down.push(c);
    }
  return { stock: d, waste: [], fan: 0, foundations: [[], [], [], []], tableau, draw, maxPasses, pass: 1 };
}

export const canStackTableau = (card: Card, col: Column) => {
  if (!col.up.length) return col.down.length === 0 && rankOf(card) === 13;
  const top = col.up[col.up.length - 1];
  return isRed(top) !== isRed(card) && rankOf(top) === rankOf(card) + 1;
};
export const canStackFoundation = (card: Card, i: number, pile: Card[]) =>
  suitOf(card) === i && rankOf(card) === pile.length + 1;

/** The cards that would be picked up, or null if that selection is not movable. */
export function movingCards(s: GameState, from: Pile, count: number): Card[] | null {
  if (count < 1) return null;
  if (from.kind === 'tableau') {
    const up = s.tableau[from.i]?.up;
    return up && count <= up.length ? up.slice(up.length - count) : null;
  }
  if (count !== 1) return null;
  const pile = from.kind === 'waste' ? s.waste : s.foundations[from.i];
  return pile && pile.length ? [pile[pile.length - 1]] : null;
}

export const canRecycle = (s: GameState) =>
  s.stock.length === 0 && s.waste.length > 0 && (s.maxPasses === 0 || s.pass < s.maxPasses);

export function isLegal(s: GameState, m: Move): boolean {
  if (m.type === 'draw') return s.stock.length > 0;
  if (m.type === 'recycle') return canRecycle(s);
  const cards = movingCards(s, m.from, m.count);
  if (!cards) return false;
  if (m.from.kind === m.to.kind && (m.from as { i: number }).i === m.to.i) return false;
  if (m.to.kind === 'foundation')
    return cards.length === 1 && m.from.kind !== 'foundation' && !!s.foundations[m.to.i] && canStackFoundation(cards[0], m.to.i, s.foundations[m.to.i]);
  return !!s.tableau[m.to.i] && canStackTableau(cards[0], s.tableau[m.to.i]);
}

export interface Applied { state: GameState; flipped: Card | null }

/** Returns a new state; the input is never modified. Throws on an illegal move. */
export function applyMove(s: GameState, m: Move): Applied {
  if (!isLegal(s, m)) throw new Error('Illegal move ' + JSON.stringify(m));
  const n: GameState = {
    ...s,
    stock: s.stock.slice(), waste: s.waste.slice(),
    foundations: s.foundations.map((f) => f.slice()),
    tableau: s.tableau.map((c) => ({ down: c.down.slice(), up: c.up.slice() })),
  };
  let flipped: Card | null = null;
  if (m.type === 'draw') {
    const k = Math.min(n.draw, n.stock.length);
    for (let i = 0; i < k; i++) n.waste.push(n.stock.pop()!);
    n.fan = k;
  } else if (m.type === 'recycle') {
    n.stock = n.waste.reverse();
    n.waste = [];
    n.fan = 0;
    n.pass++;
  } else {
    let cards: Card[];
    if (m.from.kind === 'tableau') cards = n.tableau[m.from.i].up.splice(n.tableau[m.from.i].up.length - m.count);
    else if (m.from.kind === 'waste') {
      cards = [n.waste.pop()!];
      n.fan = n.waste.length ? Math.max(1, n.fan - 1) : 0;
    } else cards = [n.foundations[m.from.i].pop()!];
    if (m.to.kind === 'foundation') n.foundations[m.to.i].push(...cards);
    else n.tableau[m.to.i].up.push(...cards);
    if (m.from.kind === 'tableau') {
      const col = n.tableau[m.from.i];
      if (!col.up.length && col.down.length) {
        flipped = col.down.pop()!;
        col.up.push(flipped);
      }
    }
  }
  return { state: n, flipped };
}

/** Every legal move in the position. */
export function legalMoves(s: GameState): Move[] {
  const out: Move[] = [];
  if (s.stock.length) out.push({ type: 'draw' });
  if (canRecycle(s)) out.push({ type: 'recycle' });
  const sources: { from: Pile; count: number }[] = [];
  if (s.waste.length) sources.push({ from: { kind: 'waste' }, count: 1 });
  s.tableau.forEach((c, i) => { for (let k = 1; k <= c.up.length; k++) sources.push({ from: { kind: 'tableau', i }, count: k }); });
  s.foundations.forEach((f, i) => { if (f.length) sources.push({ from: { kind: 'foundation', i }, count: 1 }); });
  for (const src of sources) {
    for (let i = 0; i < 4; i++) {
      const m: Move = { type: 'move', ...src, to: { kind: 'foundation', i } };
      if (isLegal(s, m)) out.push(m);
    }
    for (let i = 0; i < 7; i++) {
      const m: Move = { type: 'move', ...src, to: { kind: 'tableau', i } };
      if (isLegal(s, m)) out.push(m);
    }
  }
  return out;
}

export const foundationCount = (s: GameState) => s.foundations.reduce((a, f) => a + f.length, 0);
export const hiddenCount = (s: GameState) => s.tableau.reduce((a, c) => a + c.down.length, 0);
export const isWon = (s: GameState) => foundationCount(s) === 52;
export const allCards = (s: GameState): Card[] =>
  [...s.stock, ...s.waste, ...s.foundations.flat(), ...s.tableau.flatMap((c) => [...c.down, ...c.up])];
export const isValidState = (s: GameState) => { const a = allCards(s); return a.length === 52 && new Set(a).size === 52; };

/** Compact key for search de-duplication (column order is irrelevant). */
export function stateKey(s: GameState): string {
  const ch = (a: Card[]) => String.fromCharCode(...a.map((c) => c + 48));
  return ch(s.stock) + '|' + ch(s.waste) + '|' + s.foundations.map((f) => f.length).join(',') + '|' +
    s.tableau.map((c) => ch(c.down) + '.' + ch(c.up)).sort().join('/') + (s.maxPasses ? '|' + s.pass : '');
}
