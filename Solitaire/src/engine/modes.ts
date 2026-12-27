import { seededRand, secureRand, shuffledDeck } from './rng';
import { deal } from './rules';
import { solve } from './solver';
import type { Card } from './cards';
import type { Scoring } from './scoring';

export type ModeId = 'draw1' | 'draw3' | 'vegas' | 'timed' | 'daily';
export type Difficulty = 'easy' | 'normal' | 'hard';
export interface GameConfig {
  mode: ModeId; difficulty: Difficulty; draw: 1 | 3; maxPasses: number;
  scoring: Scoring; timeLimit: number; date?: string;
}
export const MODE_NAMES: Record<ModeId, string> = {
  draw1: 'Klondike · Draw 1', draw3: 'Klondike · Draw 3', vegas: 'Vegas', timed: 'Timed Challenge', daily: 'Daily Challenge',
};
export const TIME_LIMITS: Record<Difficulty, number> = { easy: 600, normal: 420, hard: 300 };

export function makeConfig(mode: ModeId, difficulty: Difficulty, optionDraw: 1 | 3, date?: string): GameConfig {
  const draw: 1 | 3 = mode === 'draw1' || mode === 'daily' ? 1 : mode === 'draw3' ? 3 : optionDraw;
  // Vegas: one pass in Draw 1, three passes in Draw 3. Hard: three passes.
  const maxPasses = mode === 'vegas' ? (draw === 1 ? 1 : 3) : mode !== 'daily' && difficulty === 'hard' ? 3 : 0;
  return {
    mode, draw, maxPasses,
    difficulty: mode === 'daily' ? 'normal' : difficulty,
    scoring: mode === 'vegas' ? 'vegas' : 'standard',
    timeLimit: mode === 'timed' ? TIME_LIMITS[difficulty] : 0,
    date: mode === 'daily' ? date : undefined,
  };
}

const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** Produces the deck for a configuration. Easy and Daily deals are proven winnable. */
export async function makeDeck(cfg: GameConfig): Promise<{ deck: Card[]; verified: boolean }> {
  const daily = cfg.mode === 'daily';
  const mustWin = daily || cfg.difficulty === 'easy';
  const rand = daily ? seededRand('solitaire-daily-' + cfg.date) : secureRand;
  if (!mustWin) return { deck: shuffledDeck(rand), verified: false };
  for (let attempt = 0; attempt < 60; attempt++) {
    const deck = shuffledDeck(rand);
    if (solve(deal(deck, cfg.draw, cfg.maxPasses), 6000)) return { deck, verified: true };
    await pause();
  }
  return { deck: shuffledDeck(rand), verified: false };
}
