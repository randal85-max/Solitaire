import { ModeId, Difficulty } from '../engine/modes';
import { isValidState } from '../engine/rules';
import { Session } from './session';
import { emptyProfile, Profile } from './stats';

export interface Settings {
  mode: ModeId; difficulty: Difficulty; optionDraw: 1 | 3;
  cardBack: string; theme: string; speed: 'slow' | 'normal' | 'fast' | 'off';
  sound: boolean; volume: number;
}
export const defaultSettings: Settings = {
  mode: 'draw1', difficulty: 'normal', optionDraw: 1, cardBack: 'royal', theme: 'emerald', speed: 'normal', sound: true, volume: 0.7,
};
const KEY = 'randal-solitaire.v1.';

function read<T>(name: string): T | null {
  try { const v = localStorage.getItem(KEY + name); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
export function write(name: 'settings' | 'profile' | 'game', value: unknown) {
  try { localStorage.setItem(KEY + name, JSON.stringify(value)); } catch { /* storage full or blocked: play on without saving */ }
}

/** Keeps only fields whose stored type matches the default, so damaged data cannot crash the game. */
function merge<T extends object>(base: T, saved: unknown): T {
  const out = { ...base } as Record<string, unknown>;
  if (saved && typeof saved === 'object')
    for (const [k, v] of Object.entries(base)) {
      const s = (saved as Record<string, unknown>)[k];
      if (v === null ? s === null || typeof s === 'number' : Array.isArray(v) ? Array.isArray(s) : typeof s === typeof v && s !== null) out[k] = s;
    }
  return out as T;
}
export const loadSettings = (): Settings => merge(defaultSettings, read('settings'));
export const loadProfile = (): Profile => merge(emptyProfile(), read('profile'));
export function loadGame(): Session | null {
  const g = read<Session>('game');
  try {
    if (!g || !g.config || !isValidState(g.state) || g.state.tableau.length !== 7 || g.state.foundations.length !== 4) return null;
    if (g.deck.length !== 52 || !Array.isArray(g.undo) || !Array.isArray(g.redo)) return null;
    return g;
  } catch { return null; }
}
/** The saved copy keeps a shorter history so that each save stays small. */
export const saveGame = (s: Session) => write('game', { ...s, undo: s.undo.slice(-200), redo: s.redo.slice(-100) });
