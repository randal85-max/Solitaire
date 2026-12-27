import { useCallback, useEffect, useRef, useState } from 'react';
import { makeConfig, makeDeck, MODE_NAMES, ModeId } from './engine/modes';
import { getHint, Hint } from './engine/hints';
import { Move } from './engine/rules';
import { formatMoney, vegasScore } from './engine/scoring';
import { autoCompletePlan, isStuck } from './engine/search';
import { configureSound, playSound, unlockAudio } from './fx/sound';
import Celebration from './fx/Celebration';
import * as S from './state/session';
import { ACHIEVEMENTS, dateKey, emptyProfile, Profile, recordLoss, recordStart, recordWin, WinReport } from './state/stats';
import { loadGame, loadProfile, loadSettings, saveGame, Settings, write } from './state/storage';
import { BACKS } from './ui/art';
import Board, { Selection, SPEEDS } from './ui/Board';
import { clock, Credit, HelpDialog, Modal, NewGameDialog, SettingsDialog, StatsDialog } from './ui/Dialogs';

type Dialog = null | 'new' | 'settings' | 'stats' | 'help' | 'win' | 'lost' | { confirm: string; yes: () => void };

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [profile, setProfileState] = useState<Profile>(loadProfile);
  const [session, setSessionState] = useState<S.Session | null>(loadGame);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [paused, setPaused] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const [auto, setAuto] = useState<Move[] | null>(null);
  const [stuck, setStuck] = useState(false);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [report, setReport] = useState<WinReport | null>(null);

  // Refs hold the authoritative values so that rapid input never acts on a stale render.
  const sRef = useRef(session), pRef = useRef(profile), setRef = useRef(settings), busyRef = useRef(false);
  setRef.current = settings;
  const setSession = useCallback((s: S.Session) => { sRef.current = s; setSessionState(s); }, []);
  const setProfile = useCallback((p: Profile) => { pRef.current = p; setProfileState(p); write('profile', p); }, []);
  const change = useCallback((c: Partial<Settings>) => setSettings((s) => ({ ...s, ...c })), []);
  const today = dateKey(new Date());

  useEffect(() => { write('settings', settings); configureSound(settings.sound, settings.volume); }, [settings]);
  const second = session ? Math.floor(session.elapsed) : 0;
  useEffect(() => { if (sRef.current) saveGame(sRef.current); }, [session?.id, session?.state, session?.status, second, session?.usedHint]);
  useEffect(() => {
    const flush = () => { if (sRef.current) saveGame(sRef.current); };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  const clearAids = () => { setSelection(null); setHint(null); };
  const stopAuto = () => setAuto(null);

  const startGame = useCallback(async (mode: ModeId, overrides: Partial<Settings> = {}) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setDialog(null);
    const cfgS = { ...setRef.current, ...overrides, mode };
    change({ mode });
    const config = makeConfig(mode, cfgS.difficulty, cfgS.optionDraw, dateKey(new Date()));
    await new Promise((r) => setTimeout(r, 30)); // let the "shuffling" notice paint
    const { deck, verified } = await makeDeck(config);
    const old = sRef.current;
    if (old && old.status === 'playing') setProfile(recordLoss(pRef.current, old));
    const next = S.newSession(config, deck, verified);
    if (config.mode === 'daily' && pRef.current.daily.includes(config.date!)) next.practice = true;
    setSession(next);
    clearAids(); stopAuto(); setStuck(false); setPaused(false); setCelebrate(false); setReport(null); setToast('');
    busyRef.current = false; setBusy(false);
    playSound('deal');
  }, [change, setProfile, setSession]);

  useEffect(() => { if (!sRef.current) void startGame(setRef.current.mode); }, [startGame]);

  /** Applies bookkeeping (statistics, sound, win) after any change to the session. */
  const commit = useCallback((next: S.Session) => {
    const prev = sRef.current!;
    if (!next.counted && next.moves > 0) {
      next = { ...next, counted: true };
      if (!next.practice) setProfile(recordStart(pRef.current));
    }
    setSession(next);
    if (next.status === 'won' && prev.status !== 'won') {
      const r = recordWin(pRef.current, next, dateKey(new Date()));
      setProfile(r.profile); setReport(r); stopAuto(); setStuck(false); clearAids();
      setCelebrate(true); playSound('win');
    } else if (next.status === 'lost' && prev.status === 'playing') {
      if (!next.practice) setProfile(recordLoss(pRef.current, next));
      stopAuto(); clearAids(); setDialog('lost');
    }
  }, [setProfile, setSession]);

  const doMove = useCallback((m: Move) => {
    const cur = sRef.current;
    if (!cur || cur.status !== 'playing') return;
    let r;
    try { r = S.play(cur, m); } catch { return; }
    commit(r.session);
    setHint(null); setSelection(null); setStuck(false);
    playSound(m.type === 'move' ? 'move' : 'stock');
    if (r.flipped) setTimeout(() => playSound('flip'), 140);
  }, [commit]);

  const locked = !!dialog || paused || busy || !!auto || session?.status !== 'playing';

  const stockClick = useCallback(() => {
    const s = sRef.current!.state;
    if (s.stock.length) doMove({ type: 'draw' });
    else if (s.waste.length && (s.maxPasses === 0 || s.pass < s.maxPasses)) doMove({ type: 'recycle' });
    else { setToast(s.waste.length ? 'No more passes through the stock.' : 'The stock and waste are empty.'); playSound('error'); }
  }, [doMove]);

  const undo = () => { const c = sRef.current!; const n = S.undo(c); if (n !== c) { commit(n); clearAids(); setStuck(false); playSound('move'); } };
  const redo = () => { const c = sRef.current!; const n = S.redo(c); if (n !== c) { commit(n); clearAids(); setStuck(false); playSound('move'); } };
  const showHint = () => {
    const c = sRef.current!;
    const h = getHint(c.state);
    setSelection(null); setHint(h);
    if (!c.usedHint) setSession({ ...c, usedHint: true });
  };
  const autoPlan = session && session.status === 'playing' && !auto ? autoCompletePlan(session.state) : null;
  const startAuto = () => { const p = autoCompletePlan(sRef.current!.state); if (p) { clearAids(); setAuto(p); } };
  useEffect(() => {
    if (!auto || paused || dialog) return;
    if (!auto.length) { setAuto(null); return; }
    const t = setTimeout(() => { doMove(auto[0]); setAuto((a) => (a ? a.slice(1) : null)); }, Math.max(30, SPEEDS[settings.speed] * 420));
    return () => clearTimeout(t);
  }, [auto, paused, dialog, settings.speed, doMove]);

  const inProgress = () => !!sRef.current && sRef.current.status === 'playing' && sRef.current.moves > 0;
  const askRestart = () => {
    const go = () => {
      const c = sRef.current!;
      if (c.status === 'playing' && c.config.scoring === 'vegas' && c.counted) setProfile(recordLoss(pRef.current, c));
      const n = S.restart(c);
      if (c.config.scoring === 'vegas') n.counted = false;
      setSession(n); setDialog(null); clearAids(); stopAuto(); setStuck(false); setPaused(false); setCelebrate(false); setToast('');
      playSound('deal');
    };
    const c = sRef.current!;
    const warn = c.config.scoring === 'vegas' ? ' Vegas: the current result is settled and a new $52 stake is charged.' : '';
    if (inProgress() || warn && c.counted) setDialog({ confirm: 'Restart this deal from the beginning?' + warn, yes: go });
    else go();
  };
  const askNew = () => setDialog('new');
  const chooseMode = (mode: ModeId) => {
    if (inProgress()) setDialog({ confirm: 'Abandon the current game? It will count as a loss and end your winning streak.', yes: () => void startGame(mode) });
    else void startGame(mode);
  };

  // Clock: runs only while the game is actually being played.
  const running = !paused && !dialog && !busy;
  useEffect(() => {
    if (!running) return;
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now(), c = sRef.current, dt = Math.min(2, (now - last) / 1000);
      last = now;
      if (!c || document.hidden) return;
      const n = S.tick(c, dt);
      if (n !== c) commit(n);
    }, 250);
    return () => clearInterval(t);
  }, [running, commit]);
  useEffect(() => {
    const hide = () => { const c = sRef.current; if (document.hidden && c?.status === 'playing' && c.moves > 0) setPaused(true); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);

  // No-moves detection, run shortly after the board settles.
  useEffect(() => {
    if (!session || session.status !== 'playing' || auto) return;
    const t = setTimeout(() => setStuck(isStuck(session.state)), 450);
    return () => clearTimeout(t);
  }, [session?.state, session?.status, auto]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(null), 7000); return () => clearTimeout(t); }, [hint]);
  useEffect(() => { // a finished game restored after a refresh
    if (sRef.current?.status === 'lost') setDialog('lost');
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => setToast('Full screen is not available here.'));
    else setToast('Full screen is not available on this device.');
  };
  const togglePause = () => { if (sRef.current?.status === 'playing') { setPaused((p) => !p); clearAids(); } };
  const toggleSound = () => change({ sound: !setRef.current.sound });

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const k = e.key.toLowerCase();
    unlockAudio();
    if (k === 'escape') { if (dialog && dialog !== 'lost') setDialog(null); else if (paused) setPaused(false); else { clearAids(); stopAuto(); } return; }
    if (dialog || busy || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && k !== 'z' && k !== 'y') return;
    if (k === 'p') return togglePause();
    if (k === 'm') return toggleSound();
    if (k === 'f') return toggleFullscreen();
    if (k === 'n') return askNew();
    if (k === 's') return setDialog('settings');
    if (k === 'r') return askRestart();
    if (paused || auto) return;
    if (k === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (k === 'y') { e.preventDefault(); return redo(); }
    if (session?.status !== 'playing') return;
    if (k === 'h') showHint();
    else if (k === 'a') startAuto();
    else if (k === 'd' || k === ' ') { e.preventDefault(); stockClick(); }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const back = BACKS.find((b) => b.id === settings.cardBack && profile.coins >= b.unlock)?.css ?? BACKS[0].css;
  const c = session?.config;
  const vegas = c?.scoring === 'vegas';
  const bankNow = session && vegas
    ? profile.vegasBank + (session.status === 'playing' && !session.practice ? vegasScore(session.state) : 0) : 0;
  const scoreText = !session ? '0' : vegas ? formatMoney(S.score(session)) : String(S.score(session));
  const timeText = !session ? '0:00' : c!.timeLimit ? clock(Math.ceil(c!.timeLimit - session.elapsed)) : clock(session.elapsed);

  const btn = (label: string, icon: string, onClick: () => void, disabled = false, extra = '') => (
    <button className={'tool ' + extra} aria-label={label} title={label} disabled={disabled} onClick={(e) => { e.currentTarget.blur(); onClick(); }}>
      <i>{icon}</i><span>{label}</span>
    </button>
  );
  const over = session?.status !== 'playing';

  return (
    <div className={'app theme-' + settings.theme} onPointerDownCapture={unlockAudio}>
      <header className="hud">
        <div className="title"><b>Classic Solitaire</b><small data-testid="mode">{session ? MODE_NAMES[c!.mode] + (c!.mode === 'vegas' || c!.mode === 'timed' ? ` · Draw ${c!.draw}` : '') + (c!.mode !== 'daily' ? ` · ${c!.difficulty}` : ` · ${c!.date}`) : ''}{session?.practice ? ' · practice' : ''}</small></div>
        <div className="meters">
          <div><small>Score</small><b data-testid="score">{scoreText}</b></div>
          {vegas && <div><small>Bank</small><b data-testid="bank">{formatMoney(bankNow)}</b></div>}
          <div><small>Moves</small><b data-testid="moves">{session?.moves ?? 0}</b></div>
          <div className={c?.timeLimit && c.timeLimit - session!.elapsed <= 30 ? 'urgent' : ''}><small>{c?.timeLimit ? 'Time left' : 'Time'}</small><b data-testid="time">{timeText}</b></div>
        </div>
        <div className="top-tools">
          {btn('Statistics', '📊', () => setDialog('stats'))}
          {btn('Help', '❔', () => setDialog('help'))}
          {btn(settings.sound ? 'Sound on' : 'Sound off', settings.sound ? '🔊' : '🔇', toggleSound)}
          {btn('Full screen', '⛶', toggleFullscreen)}
          {btn('Settings', '⚙', () => setDialog('settings'))}
        </div>
      </header>

      <main>
        {session && (
          <Board state={session.state} gameKey={session.id} back={back} speed={settings.speed} disabled={locked}
            selection={selection} hint={hint?.move ?? null} hidden={paused}
            onSelect={(s) => { setSelection(s); setHint(null); }} onMove={doMove} onStock={stockClick}
            onSwipe={(d) => (d < 0 ? undo() : redo())} onBadDrop={() => playSound('error')} />
        )}
        {paused && (
          <div className="paused"><h2>Game Paused</h2><button className="primary" onClick={togglePause}>Resume</button><Credit /></div>
        )}
        {busy && <div className="notice">Shuffling…</div>}
        {toast && <div className="notice" role="status">{toast}</div>}
        {hint && <div className="notice hint" data-testid="hint" role="status">💡 {hint.text}</div>}
        {stuck && !over && !hint && !paused && (
          <div className="notice stuck" data-testid="stuck" role="alert">
            <b>Game over: no useful moves remain.</b>
            <div><button onClick={undo} disabled={!session?.undo.length}>Undo</button><button onClick={askRestart}>Restart</button><button onClick={askNew}>New Game</button></div>
          </div>
        )}
      </main>

      <footer>
        <nav className="toolbar">
          {btn('New Game', '✚', askNew, busy)}
          {btn('Restart', '↺', askRestart, busy || !session)}
          {btn('Undo', '↶', undo, over || paused || !!auto || !session?.undo.length)}
          {btn('Redo', '↷', redo, over || paused || !!auto || !session?.redo.length)}
          {btn('Hint', '💡', showHint, over || paused || !!auto || busy)}
          {btn('Auto Complete', '✨', startAuto, !autoPlan || paused, autoPlan ? 'glow' : '')}
          {btn(paused ? 'Resume' : 'Pause', paused ? '▶' : '⏸', togglePause, over)}
        </nav>
        <Credit />
      </footer>

      {celebrate && <Celebration onDone={() => { setCelebrate(false); setDialog('win'); }} />}
      {dialog === 'new' && <NewGameDialog settings={settings} profile={profile} today={today} onChange={change} onStart={chooseMode}
        onResetBank={() => setDialog({ confirm: 'Reset the Vegas bank to $0?', yes: () => { setProfile({ ...pRef.current, vegasBank: 0 }); setDialog('new'); } })}
        onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog settings={settings} coins={profile.coins} onChange={change} onClose={() => setDialog(null)} />}
      {dialog === 'stats' && <StatsDialog profile={profile} onClose={() => setDialog(null)}
        onReset={() => setDialog({ confirm: 'Erase all statistics, badges, coins and daily history?', yes: () => { setProfile(emptyProfile()); setDialog('stats'); } })} />}
      {dialog === 'help' && <HelpDialog onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === 'object' && (
        <Modal title="Please confirm" onClose={() => setDialog(null)}>
          <p>{dialog.confirm}</p>
          <div className="actions"><button onClick={() => setDialog(null)}>Cancel</button><button className="primary" data-testid="confirm-yes" onClick={dialog.yes}>Yes</button></div>
        </Modal>
      )}
      {dialog === 'win' && session && (
        <Modal title="🎉 You Win!" onClose={() => setDialog(null)}>
          <div className="stats">
            <div><b>{scoreText}</b><small>Score</small></div><div><b>{clock(session.elapsed)}</b><small>Time</small></div><div><b>{session.moves}</b><small>Moves</small></div>
          </div>
          {report?.bestTime && <p>⏱️ New best time!</p>}
          {report?.bestScore && <p>⭐ New best score!</p>}
          {!!report?.coins && <p>🪙 Daily reward: +{report.coins} coins</p>}
          {report?.badges.map((id) => { const a = ACHIEVEMENTS.find((x) => x.id === id)!; return <p key={id}>{a.icon} Badge unlocked: <b>{a.name}</b></p>; })}
          <div className="actions"><button onClick={() => setDialog('new')}>Choose mode</button><button className="primary" onClick={() => void startGame(session.config.mode === 'daily' ? 'draw1' : session.config.mode)}>Play again</button></div>
        </Modal>
      )}
      {dialog === 'lost' && session && (
        <Modal title="⌛ Time’s Up">
          <p>The time limit for this challenge has run out. You placed {session.state.foundations.flat().length} of 52 cards on the foundations.</p>
          <div className="actions"><button onClick={askRestart}>Retry deal</button><button className="primary" onClick={() => setDialog('new')}>New game</button></div>
        </Modal>
      )}
    </div>
  );
}
