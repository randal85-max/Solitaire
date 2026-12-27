import { AnimatePresence, motion } from 'framer-motion';
import { ReactNode } from 'react';
import { Difficulty, ModeId, MODE_NAMES, TIME_LIMITS } from '../engine/modes';
import { formatMoney } from '../engine/scoring';
import type { Settings } from '../state/storage';
import { ACHIEVEMENTS, dailyStreak, Profile, shiftDate, winPercent } from '../state/stats';
import { BACKS, THEMES } from './art';

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const Credit = () => <div className="credit">Developed by CA Randal Rodrigues</div>;

export function Modal({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  return (
    <AnimatePresence>
      <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}>
        <motion.div className="modal" role="dialog" aria-label={title} initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }}>
          <header><h2>{title}</h2>{onClose && <button className="x" aria-label="Close" onClick={onClose}>✕</button>}</header>
          <div className="body">{children}</div>
          <Credit />
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="row">
      <span>{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map(([v, name]) => <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{name}</button>)}
      </div>
    </div>
  );
}
const DIFF: [Difficulty, string][] = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
const DIFF_TEXT: Record<Difficulty, string> = {
  easy: `Every deal is checked to be winnable. Timed limit ${TIME_LIMITS.easy / 60} min.`,
  normal: `Purely random deals. Timed limit ${TIME_LIMITS.normal / 60} min.`,
  hard: `Random deals, only 3 passes through the stock. Timed limit ${TIME_LIMITS.hard / 60} min.`,
};

export function NewGameDialog({ settings, profile, today, onChange, onStart, onResetBank, onClose }: {
  settings: Settings; profile: Profile; today: string; onChange: (s: Partial<Settings>) => void;
  onStart: (m: ModeId) => void; onResetBank: () => void; onClose: () => void;
}) {
  const modes: [ModeId, string][] = [
    ['draw1', 'Beginner friendly. Turn one card at a time.'],
    ['draw3', 'Classic challenge. Turn three cards at a time.'],
    ['vegas', `$52 to play, $5 per foundation card. Bank: ${formatMoney(profile.vegasBank)}`],
    ['timed', `Beat the clock: ${clock(TIME_LIMITS[settings.difficulty])}`],
    ['daily', profile.daily.includes(today) ? 'Completed today ✓ (replay for practice)' : 'Today’s winnable deal. Earn coins.'],
  ];
  const streak = dailyStreak(profile.daily, today);
  return (
    <Modal title="New Game" onClose={onClose}>
      <div className="modes">
        {modes.map(([id, desc]) => (
          <button key={id} data-mode={id} className={'mode' + (settings.mode === id ? ' on' : '')} onClick={() => onStart(id)}>
            <b>{MODE_NAMES[id]}</b><small>{desc}</small>
          </button>
        ))}
      </div>
      <Seg label="Difficulty" value={settings.difficulty} options={DIFF} onChange={(difficulty) => onChange({ difficulty })} />
      <p className="note">{DIFF_TEXT[settings.difficulty]}</p>
      <Seg label="Vegas / Timed draw" value={settings.optionDraw} options={[[1, 'Draw 1'], [3, 'Draw 3']]} onChange={(optionDraw) => onChange({ optionDraw })} />
      <div className="daily">
        <b>Daily rewards</b> · 🪙 {profile.coins} coins · {streak} day streak
        <div className="days">{Array.from({ length: 14 }, (_, i) => shiftDate(today, i - 13)).map((d) => (
          <span key={d} title={d} className={profile.daily.includes(d) ? 'done' : ''}>{Number(d.slice(8))}</span>))}</div>
        <small>50 coins per daily win, plus 10 for each day of your streak (up to 70). Coins unlock card backs.</small>
      </div>
      <button className="link" onClick={onResetBank}>Reset Vegas bank</button>
    </Modal>
  );
}

export function SettingsDialog({ settings, coins, onChange, onClose }: { settings: Settings; coins: number; onChange: (s: Partial<Settings>) => void; onClose: () => void }) {
  return (
    <Modal title="Settings" onClose={onClose}>
      <h3>Card back</h3>
      <div className="swatches">
        {BACKS.map((b) => (
          <button key={b.id} data-back={b.id} disabled={coins < b.unlock} className={'swatch' + (settings.cardBack === b.id ? ' on' : '')} onClick={() => onChange({ cardBack: b.id })}>
            <i style={{ background: b.css }} />
            <small>{b.name}{coins < b.unlock ? ` 🔒${b.unlock}` : ''}</small>
          </button>
        ))}
      </div>
      <h3>Table</h3>
      <div className="swatches">
        {THEMES.map((t) => (
          <button key={t.id} data-theme-pick={t.id} className={'swatch' + (settings.theme === t.id ? ' on' : '')} onClick={() => onChange({ theme: t.id })}>
            <i className={'felt theme-' + t.id} /><small>{t.name}</small>
          </button>
        ))}
      </div>
      <Seg label="Animation speed" value={settings.speed} options={[['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast'], ['off', 'Off']]} onChange={(speed) => onChange({ speed })} />
      <Seg label="Sound" value={settings.sound ? 'on' : 'off'} options={[['on', 'On'], ['off', 'Off']]} onChange={(v) => onChange({ sound: v === 'on' })} />
      <div className="row"><span>Volume</span><input aria-label="Volume" type="range" min="0" max="1" step="0.05" value={settings.volume} onChange={(e) => onChange({ volume: Number(e.target.value) })} /></div>
      <Seg label="Difficulty" value={settings.difficulty} options={DIFF} onChange={(difficulty) => onChange({ difficulty })} />
      <p className="note">{DIFF_TEXT[settings.difficulty]} Applies from the next new game.</p>
    </Modal>
  );
}

export function StatsDialog({ profile, onReset, onClose }: { profile: Profile; onReset: () => void; onClose: () => void }) {
  const items: [string, ReactNode][] = [
    ['Games played', profile.played], ['Games won', profile.won], ['Win percentage', winPercent(profile) + '%'],
    ['Current streak', profile.streak], ['Longest streak', profile.longestStreak],
    ['Best time', profile.bestTime === null ? '—' : clock(profile.bestTime)], ['Best score', profile.bestScore ?? '—'],
    ['Vegas bank', formatMoney(profile.vegasBank)], ['Coins', profile.coins],
  ];
  return (
    <Modal title="Statistics & Badges" onClose={onClose}>
      <div className="stats">{items.map(([k, v]) => <div key={k} data-stat={k}><b>{v}</b><small>{k}</small></div>)}</div>
      <h3>Achievements ({Object.keys(profile.badges).length}/{ACHIEVEMENTS.length})</h3>
      <div className="badges">
        {ACHIEVEMENTS.map((a) => <div key={a.id} className={profile.badges[a.id] ? 'got' : ''}><span>{a.icon}</span><b>{a.name}</b><small>{a.desc}</small></div>)}
      </div>
      <button className="link" onClick={onReset}>Reset statistics</button>
    </Modal>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const keys = [['N', 'New game'], ['R', 'Restart'], ['Z / Ctrl+Z', 'Undo'], ['Y / Ctrl+Y', 'Redo'], ['H', 'Hint'], ['A', 'Auto complete'], ['D / Space', 'Draw'], ['P', 'Pause'], ['M', 'Sound'], ['S', 'Settings'], ['F', 'Full screen'], ['Esc', 'Close / cancel']];
  return (
    <Modal title="How to Play" onClose={onClose}>
      <p>Build four foundations, one per suit, from Ace to King. In the seven columns, stack cards downward in alternating colours. Only a King may fill an empty column. Click the stock to draw.</p>
      <p><b>Move cards:</b> drag them, or click a card and then its destination. Double-click (double-tap) sends a card to its foundation. On touch screens, swipe an empty part of the table left to undo or right to redo.</p>
      <p><b>Scoring:</b> waste to column +5, to foundation +10, turning a card +5, foundation back to column −15, recycling −100 (Draw 1) or −20 after the third pass (Draw 3), −2 every 10 seconds, and a time bonus on winning.</p>
      <p><b>Vegas:</b> each game costs $52 and each foundation card pays $5. Draw 1 allows one pass, Draw 3 three passes. Your bank carries over.</p>
      <h3>Keyboard</h3>
      <div className="keys">{keys.map(([k, d]) => <div key={k}><kbd>{k}</kbd><span>{d}</span></div>)}</div>
    </Modal>
  );
}
