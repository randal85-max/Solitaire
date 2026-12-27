import { describe, expect, it } from 'vitest';
import { makeConfig } from '../src/engine/modes';
import { seededRand, shuffledDeck } from '../src/engine/rng';
import { applyMove, deal, legalMoves } from '../src/engine/rules';
import { solve } from '../src/engine/solver';
import * as S from '../src/state/session';
import * as P from '../src/state/stats';

const cfg = (m: any = 'draw1') => makeConfig(m, 'normal', 1, '2026-12-27');
const winnable = (draw: 1 | 3, seed: string, passes = 0) => {
  const r = seededRand(seed);
  for (;;) { const deck = shuffledDeck(r); const sol = solve(deal(deck, draw, passes), 20000); if (sol) return { deck, sol }; }
};

describe('session undo / redo', () => {
  it('restores the exact previous state at every step of random play', () => {
    const r = seededRand('undo');
    for (let g = 0; g < 100; g++) {
      let s = S.newSession(cfg(g % 2 ? 'draw3' : 'draw1'), shuffledDeck(r));
      const trail = [JSON.stringify([s.state, s.base, s.moves])];
      for (let k = 0; k < 120 && s.status === 'playing'; k++) {
        const ms = legalMoves(s.state); if (!ms.length) break;
        s = S.play(s, ms[r(ms.length)]).session;
        trail.push(JSON.stringify([s.state, s.base, s.moves]));
      }
      let u = s;
      for (let i = trail.length - 2; i >= 0 && s.status === 'playing'; i--) {
        u = S.undo(u); expect(JSON.stringify([u.state, u.base, u.moves])).toBe(trail[i]);
      }
      if (s.status === 'playing') {
        for (let i = 1; i < trail.length; i++) { u = S.redo(u); expect(JSON.stringify([u.state, u.base, u.moves])).toBe(trail[i]); }
        expect(S.redo(u)).toBe(u);
      }
    }
  });
  it('a new move clears redo; nothing happens after a win', () => {
    const { deck, sol } = winnable(1, 'a');
    let s = S.newSession(cfg(), deck);
    s = S.play(s, sol[0]).session; s = S.undo(s); expect(s.redo.length).toBe(1);
    s = S.play(s, sol[0]).session; expect(s.redo.length).toBe(0);
    for (const m of sol.slice(1)) s = S.play(s, m).session;
    expect(s.status).toBe('won');
    expect(S.undo(s)).toBe(s);
    expect(S.restart(s).practice).toBe(true);
  });
  it('clock starts on the first move and the time limit ends the game', () => {
    let s = S.newSession(cfg('timed'), shuffledDeck(seededRand('t')));
    expect(S.tick(s, 10).elapsed).toBe(0);
    s = S.play(s, { type: 'draw' }).session;
    s = S.tick(s, 100); expect(s.elapsed).toBe(100);
    s = S.tick(s, 1000); expect(s.status).toBe('lost'); expect(s.elapsed).toBe(420);
    expect(S.play(s, { type: 'draw' }).session).toBe(s);
    expect(S.undo(s)).toBe(s);
  });
  it('restart gives back the identical deal', () => {
    const s = S.newSession(cfg(), shuffledDeck());
    const t = S.restart(S.play(s, { type: 'draw' }).session);
    expect(t.state).toEqual(s.state); expect(t.moves).toBe(0);
  });
});

describe('statistics, Vegas bank, daily rewards, badges', () => {
  const win = (mode: any, p: P.Profile, extra: Partial<S.Session> = {}) => {
    const { deck, sol } = winnable(1, 'w' + mode, cfg(mode).maxPasses);
    let s: S.Session = { ...S.newSession(cfg(mode), deck), ...extra };
    for (const m of sol) if (s.status === 'playing') s = { ...S.play(s, m).session, counted: true };
    s.elapsed = 120;
    return P.recordWin(P.recordStart(p), s, '2026-12-27');
  };
  it('counts games, streaks and bests; a loss resets the streak', () => {
    let p = win('draw1', P.emptyProfile()).profile;
    p = win('draw1', p).profile;
    expect([p.played, p.won, p.streak, p.longestStreak, p.bestTime]).toEqual([2, 2, 2, 2, 120]);
    expect(p.bestScore).toBeGreaterThan(5000);
    expect(P.winPercent(p)).toBe(100);
    const s = { ...S.newSession(cfg(), shuffledDeck()), counted: true };
    p = P.recordLoss(P.recordStart(p), s);
    expect([p.played, p.streak, p.longestStreak, P.winPercent(p)]).toEqual([3, 0, 2, 67]);
    expect(P.recordLoss(p, { ...s, practice: true })).toBe(p);
    expect(P.recordLoss(p, { ...s, counted: false })).toBe(p);
    expect(Object.keys(p.badges)).toEqual(expect.arrayContaining(['first', 'fast', 'pure', 'solo']));
  });
  it('Vegas bank accumulates over games', () => {
    let p = win('vegas', P.emptyProfile()).profile;
    expect(p.vegasBank).toBe(208);
    const lost = { ...S.newSession(cfg('vegas'), shuffledDeck()), counted: true };
    expect(P.recordLoss(p, lost).vegasBank).toBe(156);
  }, 120000);
  it('daily reward once per day with a streak bonus', () => {
    const base = { ...P.emptyProfile(), daily: ['2026-12-25', '2026-12-26'] };
    const r = win('daily', base);
    expect(r.coins).toBe(80);
    expect(r.profile.daily).toContain('2026-12-27');
    expect(win('daily', r.profile).coins).toBe(0);
    expect(P.dailyStreak(['2026-12-31', '2027-01-01'], '2027-01-01')).toBe(2);
    expect(P.dailyStreak(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-02')).toBe(3);
  });
});

// Fixtures for the browser tests.
import { writeFileSync } from 'node:fs';
it('writes browser-test fixtures', () => {
  const out: Record<string, unknown> = {};
  for (const [name, mode] of [['draw1', 'draw1'], ['draw3', 'draw3'], ['vegas', 'vegas'], ['daily', 'daily'], ['timed', 'timed']] as const) {
    const c = cfg(mode); const { deck, sol } = winnable(c.draw, 'fx' + name);
    let st = deal(deck, c.draw, c.maxPasses);
    let ok = true; for (const m of sol) { try { st = applyMove(st, m).state; } catch { ok = false; break; } }
    let d = { deck, sol };
    if (!ok) { // respect pass limits (Vegas)
      const r = seededRand('lim' + name);
      for (;;) { const dk = shuffledDeck(r); const sl = solve(deal(dk, c.draw, c.maxPasses), 20000); if (sl) { d = { deck: dk, sol: sl }; break; } }
    }
    out[name] = { session: S.newSession(c, d.deck), sol: d.sol };
  }
  writeFileSync('tests/fixtures.json', JSON.stringify(out));
}, 120000);
