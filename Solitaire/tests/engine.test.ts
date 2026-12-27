import { describe, expect, it } from 'vitest';
import { freshDeck, makeCard as C, rankOf, suitOf, isRed } from '../src/engine/cards';
import { seededRand, shuffledDeck, secureRand } from '../src/engine/rng';
import * as R from '../src/engine/rules';
import { movePoints, addPoints, vegasScore, winBonus, timePenalty, displayScore } from '../src/engine/scoring';
import { autoCompletePlan, isStuck } from '../src/engine/search';
import { getHint } from '../src/engine/hints';
import { solve } from '../src/engine/solver';
import { makeConfig, makeDeck } from '../src/engine/modes';

const empty = (over: Partial<R.GameState> = {}): R.GameState => ({
  stock: [], waste: [], fan: 0, foundations: [[], [], [], []],
  tableau: Array.from({ length: 7 }, () => ({ down: [], up: [] })), draw: 1, maxPasses: 0, pass: 1, ...over,
});
const cols = (...c: [number[], number[]][]) => Array.from({ length: 7 }, (_, i) => ({ down: c[i]?.[0] ?? [], up: c[i]?.[1] ?? [] }));
const mv = (from: R.Pile, to: any, count = 1): R.Move => ({ type: 'move', from, to, count });
const T = (i: number) => ({ kind: 'tableau' as const, i });
const F = (i: number) => ({ kind: 'foundation' as const, i });
const W = { kind: 'waste' as const };
const [S, H, Cl, D] = [0, 1, 2, 3] as const;

describe('deck and deal', () => {
  it('has 52 unique cards, 13 per suit, 26 red', () => {
    const d = freshDeck();
    expect(new Set(d).size).toBe(52);
    for (let s = 0; s < 4; s++) expect(d.filter((c) => suitOf(c) === s).map(rankOf)).toEqual([1,2,3,4,5,6,7,8,9,10,11,12,13]);
    expect(d.filter(isRed).length).toBe(26);
  });
  it('shuffle keeps all cards and is roughly uniform', () => {
    const counts = new Array(52).fill(0), N = 26000;
    for (let i = 0; i < N; i++) { const d = shuffledDeck(); expect(new Set(d).size).toBe(52); counts[d[0]]++; }
    const chi = counts.reduce((a, o) => a + (o - N / 52) ** 2 / (N / 52), 0);
    expect(chi).toBeLessThan(100); // 51 d.o.f.
    expect(shuffledDeck().join()).not.toBe(shuffledDeck().join());
  });
  it('secureRand stays in range; seeded is repeatable', () => {
    for (let i = 0; i < 5000; i++) { const v = secureRand(7); expect(v >= 0 && v < 7).toBe(true); }
    expect(shuffledDeck(seededRand('a'))).toEqual(shuffledDeck(seededRand('a')));
    expect(shuffledDeck(seededRand('a'))).not.toEqual(shuffledDeck(seededRand('b')));
  });
  it('deals 1..7 columns, only the top face up, 24 in stock', () => {
    const s = R.deal(shuffledDeck(), 1);
    s.tableau.forEach((c, i) => { expect(c.down.length).toBe(i); expect(c.up.length).toBe(1); });
    expect(s.stock.length).toBe(24);
    expect(R.isValidState(s)).toBe(true);
  });
  it('rejects bad decks', () => {
    expect(() => R.deal(freshDeck().slice(1), 1)).toThrow();
    expect(() => R.deal([...freshDeck().slice(1), 5], 1)).toThrow();
  });
});

describe('rules', () => {
  it('tableau: alternate colour, one rank lower, only Kings on empty', () => {
    const s = empty({ tableau: cols([[], [C(S, 8)]], [[], [C(H, 7)]], [[], [C(Cl, 7)]], [[], [C(D, 6)]], [[], []], [[], [C(H, 13)]]) });
    expect(R.isLegal(s, mv(T(1), T(0)))).toBe(true);
    expect(R.isLegal(s, mv(T(2), T(0)))).toBe(false);
    expect(R.isLegal(s, mv(T(3), T(0)))).toBe(false);
    expect(R.isLegal(s, mv(T(1), T(4)))).toBe(false);
    expect(R.isLegal(s, mv(T(5), T(4)))).toBe(true);
    expect(R.isLegal(s, mv(T(0), T(0)))).toBe(false);
  });
  it('moves whole runs and flips the uncovered card', () => {
    const s = empty({ tableau: cols([[C(D, 2)], [C(H, 7), C(S, 6)]], [[], [C(Cl, 8)]]) });
    const a = R.applyMove(s, mv(T(0), T(1), 2));
    expect(a.flipped).toBe(C(D, 2));
    expect(a.state.tableau[1].up).toEqual([C(Cl, 8), C(H, 7), C(S, 6)]);
    expect(a.state.tableau[0]).toEqual({ down: [], up: [C(D, 2)] });
    expect(s.tableau[0].up.length).toBe(2); // input untouched
    expect(R.isLegal(s, mv(T(0), T(1), 3))).toBe(false); // face-down cards cannot move
  });
  it('foundation: own suit, Ace upward, single cards only', () => {
    const s = empty({ waste: [C(H, 1)], tableau: cols([[], [C(S, 2)]], [[], [C(S, 1)]], [[], [C(H, 3), C(S, 2)]]) });
    expect(R.isLegal(s, mv(W, F(H)))).toBe(true);
    expect(R.isLegal(s, mv(W, F(S)))).toBe(false);
    expect(R.isLegal(s, mv(T(0), F(S)))).toBe(false);
    const t = R.applyMove(s, mv(T(1), F(S))).state;
    expect(R.isLegal(t, mv(T(0), F(S)))).toBe(true);
    expect(R.isLegal(t, mv(T(2), F(S), 2))).toBe(false);
  });
  it('foundation back to tableau', () => {
    const s = empty({ foundations: [[C(S,1),C(S,2)], [], [], []], tableau: cols([[], [C(H, 3)]]) });
    expect(R.isLegal(s, mv(F(S), T(0)))).toBe(true);
    expect(R.isLegal(s, mv(F(S), F(H)))).toBe(false);
  });
  it('draw 1 / draw 3 / recycle keeps order', () => {
    let s = R.deal(freshDeck(), 3);
    const stock = s.stock.slice();
    s = R.applyMove(s, { type: 'draw' }).state;
    expect(s.waste).toEqual(stock.slice(-3).reverse()); expect(s.fan).toBe(3);
    while (s.stock.length) s = R.applyMove(s, { type: 'draw' }).state;
    expect(R.isLegal(s, { type: 'draw' })).toBe(false);
    s = R.applyMove(s, { type: 'recycle' }).state;
    expect(s.stock).toEqual(stock); expect(s.pass).toBe(2);
    let one = R.deal(freshDeck(), 1);
    one = R.applyMove(one, { type: 'draw' }).state;
    expect(one.waste.length).toBe(1);
  });
  it('draw 3 with fewer than 3 left', () => {
    const s = empty({ draw: 3, stock: [C(S,1), C(S,2)] });
    const t = R.applyMove(s, { type: 'draw' }).state;
    expect(t.waste).toEqual([C(S,2), C(S,1)]); expect(t.fan).toBe(2);
  });
  it('pass limits', () => {
    const s = empty({ waste: [C(S,5)], maxPasses: 1 });
    expect(R.isLegal(s, { type: 'recycle' })).toBe(false);
    expect(R.isLegal({ ...s, maxPasses: 3, pass: 2 }, { type: 'recycle' })).toBe(true);
    expect(R.isLegal({ ...s, maxPasses: 3, pass: 3 }, { type: 'recycle' })).toBe(false);
  });
  it('illegal move throws', () => expect(() => R.applyMove(empty(), { type: 'draw' })).toThrow());
});

describe('scoring', () => {
  const s = empty({ waste: [C(S,1)] });
  it('standard points', () => {
    expect(movePoints(s, mv(W, T(0)), false)).toBe(5);
    expect(movePoints(s, mv(W, F(0)), false)).toBe(10);
    expect(movePoints(s, mv(T(0), F(0)), true)).toBe(15);
    expect(movePoints(s, mv(F(0), T(0)), false)).toBe(-15);
    expect(movePoints(s, mv(T(0), T(1)), true)).toBe(5);
    expect(movePoints(s, { type: 'recycle' }, false)).toBe(-100);
    expect(movePoints({ ...s, draw: 3, pass: 2 }, { type: 'recycle' }, false)).toBe(0);
    expect(movePoints({ ...s, draw: 3, pass: 3 }, { type: 'recycle' }, false)).toBe(-20);
    expect(addPoints(10, -100)).toBe(0);
  });
  it('time and vegas', () => {
    expect(timePenalty(59)).toBe(10); expect(winBonus(30)).toBe(0); expect(winBonus(100)).toBe(7000);
    expect(vegasScore(s)).toBe(-52);
    expect(vegasScore(empty({ foundations: [0,1,2,3].map((i) => freshDeck().slice(i*13, i*13+13)) }))).toBe(208);
    expect(displayScore('standard', s, 100, 100, false)).toBe(80);
    expect(displayScore('standard', s, 100, 100, true)).toBe(7080);
  });
  it('mode configs', () => {
    expect(makeConfig('vegas', 'normal', 1).maxPasses).toBe(1);
    expect(makeConfig('vegas', 'easy', 3).maxPasses).toBe(3);
    expect(makeConfig('draw3', 'normal', 1).draw).toBe(3);
    expect(makeConfig('draw1', 'hard', 3).maxPasses).toBe(3);
    expect(makeConfig('timed', 'hard', 1).timeLimit).toBe(300);
    expect(makeConfig('daily', 'hard', 3, '2026-12-27')).toMatchObject({ draw: 1, maxPasses: 0 });
  });
});

describe('hints, stuck, auto-complete', () => {
  it('prefers revealing a hidden card', () => {
    const s = empty({ waste: [C(Cl,5)], tableau: cols([[C(D,9)], [C(H,5)]], [[], [C(S,6)]], [[], [C(H,6)]]) });
    const h = getHint(s);
    expect(h.move).toEqual(mv(T(0), T(1)));
    expect(h.text).toContain('hidden');
  });
  it('does not suggest shuffling a lone King between empty columns', () => {
    const s = empty({ tableau: cols([[], [C(S,13)]]) });
    expect(getHint(s).move).toBeNull();
    expect(isStuck(s)).toBe(true);
  });
  it('suggests drawing when the stock holds the answer', () => {
    const s = empty({ stock: [C(H,1), C(S,9)], tableau: cols([[C(D,9)], [C(Cl,5)]]) });
    expect(getHint(s).move).toEqual({ type: 'draw' });
    expect(isStuck(s)).toBe(false);
  });
  it('detects a dead Vegas position', () => {
    const s = empty({ maxPasses: 1, waste: [C(S,9)], tableau: cols([[C(D,9)], [C(Cl,5)]]) });
    expect(isStuck(s)).toBe(true);
  });
  it('auto-complete finishes a face-up layout and refuses hidden cards', () => {
    const suitRun = (su: any) => Array.from({ length: 13 }, (_, i) => C(su, 13 - i));
    const s = empty({ tableau: cols([[], suitRun(S)], [[], suitRun(H)], [[], suitRun(Cl)], [[], suitRun(D)]) });
    let t = s; const plan = autoCompletePlan(s)!;
    expect(plan.length).toBe(52);
    for (const m of plan) t = R.applyMove(t, m).state;
    expect(R.isWon(t)).toBe(true);
    expect(autoCompletePlan(R.deal(freshDeck(), 1))).toBeNull();
  });
});

describe('fuzz: thousands of random moves', () => {
  it('never loses or duplicates a card; illegal moves rejected', () => {
    const rnd = seededRand('fuzz');
    let total = 0;
    for (let g = 0; g < 600; g++) {
      let s = R.deal(shuffledDeck(rnd), g % 2 ? 3 : 1, g % 3 ? 0 : 3);
      for (let k = 0; k < 250; k++) {
        const ms = R.legalMoves(s); if (!ms.length) break;
        const before = JSON.stringify(s);
        const n = R.applyMove(s, ms[rnd(ms.length)]).state;
        expect(JSON.stringify(s)).toBe(before);
        s = n; total++;
        if (!R.isValidState(s)) throw new Error('card lost');
        for (const c of s.tableau) {
          if (c.down.length && !c.up.length) throw new Error('unflipped');
          for (let i = 1; i < c.up.length; i++)
            if (isRed(c.up[i]) === isRed(c.up[i-1]) || rankOf(c.up[i]) !== rankOf(c.up[i-1]) - 1) throw new Error('bad run');
        }
        s.foundations.forEach((f, i) => f.forEach((c, j) => { if (suitOf(c) !== i || rankOf(c) !== j + 1) throw new Error('bad foundation'); }));
      }
    }
    expect(total).toBeGreaterThan(50000);
  }, 120000);

  it('following hints is always legal and never loops', () => {
    const rnd = seededRand('hint-follow');
    let wins = 0;
    for (let g = 0; g < 150; g++) {
      let s = R.deal(shuffledDeck(rnd), g % 2 ? 3 : 1, g % 5 === 0 ? 3 : 0);
      const seen = new Set<string>();
      for (let k = 0; k < 600 && !R.isWon(s); k++) {
        const h = getHint(s);
        if (!h.move) break;
        expect(R.isLegal(s, h.move)).toBe(true);
        s = R.applyMove(s, h.move).state;
        const key = R.stateKey(s) + s.stock.length + ':' + s.fan;
        if (seen.has(key)) throw new Error(`hint loop in game ${g} at step ${k}: ${h.text}`);
        seen.add(key);
      }
      if (R.isWon(s)) wins++;
    }
    console.log('hint-follower wins', wins, '/150');
  }, 400000);

  it('stuck detection is never wrong on solvable positions', () => {
    const rnd = seededRand('stuck');
    let checked = 0;
    for (let g = 0; g < 80; g++) {
      let s = R.deal(shuffledDeck(rnd), g % 2 ? 3 : 1);
      const sol = solve(s, 8000); if (!sol) continue;
      sol.forEach((m, i) => { if (i % 7 === 0) { expect(isStuck(s)).toBe(false); checked++; } s = R.applyMove(s, m).state; });
      expect(R.isWon(s)).toBe(true);
    }
    expect(checked).toBeGreaterThan(300);
  }, 400000);

  it('easy and daily deals are winnable and daily is repeatable', async () => {
    for (const d of [1, 3] as const) {
      const cfg = makeConfig('timed', 'easy', d);
      for (let i = 0; i < 5; i++) {
        const { deck, verified } = await makeDeck(cfg);
        expect(verified).toBe(true);
        let s = R.deal(deck, d);
        for (const m of solve(s, 6000)!) s = R.applyMove(s, m).state;
        expect(R.isWon(s)).toBe(true);
      }
    }
    for (let day = 1; day <= 20; day++) {
      const cfg = makeConfig('daily', 'normal', 1, `2027-01-${day}`);
      const a = await makeDeck(cfg), b = await makeDeck(cfg);
      expect(a.verified).toBe(true); expect(a.deck).toEqual(b.deck);
    }
  }, 400000);
});
