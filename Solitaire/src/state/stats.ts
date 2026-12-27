/** Statistics, Vegas bank, daily rewards and achievements (pure). */
import { GameState } from '../engine/rules';
import { vegasScore } from '../engine/scoring';
import { score, Session } from './session';

export interface Profile {
  played: number; won: number; streak: number; longestStreak: number;
  bestTime: number | null; bestScore: number | null;
  vegasBank: number; coins: number; daily: string[]; badges: Record<string, string>;
}
export const emptyProfile = (): Profile => ({
  played: 0, won: 0, streak: 0, longestStreak: 0, bestTime: null, bestScore: null, vegasBank: 0, coins: 0, daily: [], badges: {},
});
export const winPercent = (p: Profile) => (p.played ? Math.round((p.won / p.played) * 100) : 0);

export const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const shiftDate = (key: string, days: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + days));
};
export function dailyStreak(done: string[], today: string): number {
  const set = new Set(done);
  let day = set.has(today) ? today : shiftDate(today, -1), n = 0;
  while (set.has(day)) { n++; day = shiftDate(day, -1); }
  return n;
}

export const ACHIEVEMENTS: { id: string; icon: string; name: string; desc: string }[] = [
  { id: 'first', icon: '🏆', name: 'First Victory', desc: 'Win your first game' },
  { id: 'ten', icon: '🎖️', name: 'Seasoned Player', desc: 'Win 10 games' },
  { id: 'fifty', icon: '👑', name: 'Card Master', desc: 'Win 50 games' },
  { id: 'streak3', icon: '🔥', name: 'On Fire', desc: 'Win 3 games in a row' },
  { id: 'streak10', icon: '⚡', name: 'Unstoppable', desc: 'Win 10 games in a row' },
  { id: 'fast', icon: '⏱️', name: 'Speed Dealer', desc: 'Win in under 3 minutes' },
  { id: 'pure', icon: '💎', name: 'No Regrets', desc: 'Win without using Undo' },
  { id: 'solo', icon: '🧠', name: 'Own Wits', desc: 'Win without using Hint' },
  { id: 'draw3', icon: '🎴', name: 'Triple Draw', desc: 'Win a Draw 3 game' },
  { id: 'vegas', icon: '💰', name: 'Beat the House', desc: 'Finish a Vegas game in profit' },
  { id: 'timed', icon: '⌛', name: 'Beat the Clock', desc: 'Win a Timed Challenge' },
  { id: 'daily', icon: '📅', name: 'Daily Player', desc: 'Complete a Daily Challenge' },
  { id: 'week', icon: '🌟', name: 'Full Week', desc: 'Complete 7 daily challenges in a row' },
];

const award = (p: Profile, id: string, when: string, got: string[]) => {
  if (!p.badges[id]) { p.badges[id] = when; got.push(id); }
};

/** Call on the first move of a game. */
export const recordStart = (p: Profile): Profile => ({ ...p, played: p.played + 1 });

export interface WinReport { profile: Profile; badges: string[]; coins: number; bestTime: boolean; bestScore: boolean }

export function recordWin(p: Profile, s: Session, today: string): WinReport {
  const n: Profile = { ...p, badges: { ...p.badges }, daily: p.daily.slice() };
  const got: string[] = [];
  const secs = Math.max(1, Math.floor(s.elapsed));
  const report: WinReport = { profile: n, badges: got, coins: 0, bestTime: false, bestScore: false };
  if (s.config.scoring === 'vegas' && !s.practice) n.vegasBank += vegasScore(s.state);
  if (s.practice) return report;
  n.won++; n.streak++; n.longestStreak = Math.max(n.longestStreak, n.streak);
  if (n.bestTime === null || secs < n.bestTime) { n.bestTime = secs; report.bestTime = true; }
  if (s.config.scoring === 'standard') {
    const sc = score(s);
    if (n.bestScore === null || sc > n.bestScore) { n.bestScore = sc; report.bestScore = true; }
  }
  if (s.config.mode === 'daily' && s.config.date && !n.daily.includes(s.config.date)) {
    n.daily.push(s.config.date);
    report.coins = 50 + 10 * Math.min(dailyStreak(n.daily, s.config.date), 7);
    n.coins += report.coins;
    award(n, 'daily', today, got);
    if (dailyStreak(n.daily, s.config.date) >= 7) award(n, 'week', today, got);
  }
  award(n, 'first', today, got);
  if (n.won >= 10) award(n, 'ten', today, got);
  if (n.won >= 50) award(n, 'fifty', today, got);
  if (n.streak >= 3) award(n, 'streak3', today, got);
  if (n.streak >= 10) award(n, 'streak10', today, got);
  if (secs < 180) award(n, 'fast', today, got);
  if (!s.usedUndo) award(n, 'pure', today, got);
  if (!s.usedHint) award(n, 'solo', today, got);
  if (s.config.draw === 3) award(n, 'draw3', today, got);
  if (s.config.scoring === 'vegas' && vegasScore(s.state) > 0) award(n, 'vegas', today, got);
  if (s.config.mode === 'timed') award(n, 'timed', today, got);
  return report;
}

/** A started game that ends without a win (abandoned or out of time). */
export function recordLoss(p: Profile, s: Session, state: GameState = s.state): Profile {
  if (!s.counted || s.practice) return p;
  const n = { ...p, streak: 0, badges: { ...p.badges } };
  if (s.config.scoring === 'vegas') {
    n.vegasBank += vegasScore(state);
    if (vegasScore(state) > 0 && !n.badges.vegas) n.badges.vegas = dateKey(new Date());
  }
  return n;
}
