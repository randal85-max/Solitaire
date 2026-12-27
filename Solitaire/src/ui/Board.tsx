import { motion } from 'framer-motion';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, cardName, SUITS } from '../engine/cards';
import { GameState, isLegal, Move, movingCards, Pile } from '../engine/rules';
import { SUIT_PATHS, CardFace } from './art';

export const SPEEDS = { slow: 0.45, normal: 0.24, fast: 0.12, off: 0 } as const;
type To = Exclude<Pile, { kind: 'waste' }>;
type Where = Pile | { kind: 'stock' };
interface Spot { x: number; y: number; z: number; up: boolean; pile: Where; count: number; top: boolean }

export interface Layout { cw: number; ch: number; colX: number[]; topY: number; tabY: number; W: number; H: number }
export function computeLayout(W: number, H: number): Layout {
  const byW = (W - 8) / (7 + 6 * 0.14), byH = H / (1.42 * 4.15);
  const cw = Math.max(26, Math.floor(Math.min(byW, byH, 128))), ch = Math.round(cw * 1.42);
  const gap = Math.min(cw * 0.3, Math.max(2, (W - 8 - cw * 7) / 6));
  const left = (W - (cw * 7 + gap * 6)) / 2;
  return { cw, ch, W, H, topY: 4, tabY: 4 + ch + Math.max(8, ch * 0.14), colX: Array.from({ length: 7 }, (_, i) => Math.round(left + i * (cw + gap))) };
}
export function positions(s: GameState, L: Layout): Spot[] {
  const out: Spot[] = new Array(52);
  s.stock.forEach((c, i) => { const lift = Math.floor(i / 6); out[c] = { x: L.colX[0] + lift, y: L.topY - lift * 0.6, z: i + 1, up: false, pile: { kind: 'stock' }, count: 0, top: i === s.stock.length - 1 }; });
  const fanFrom = s.waste.length - Math.max(s.draw === 3 ? s.fan : 1, 1);
  s.waste.forEach((c, i) => { out[c] = { x: L.colX[1] + Math.max(0, i - fanFrom) * L.cw * 0.28, y: L.topY, z: i + 1, up: true, pile: { kind: 'waste' }, count: i === s.waste.length - 1 ? 1 : 0, top: i === s.waste.length - 1 }; });
  s.foundations.forEach((f, k) => f.forEach((c, i) => { out[c] = { x: L.colX[3 + k], y: L.topY, z: i + 1, up: true, pile: { kind: 'foundation', i: k }, count: i === f.length - 1 ? 1 : 0, top: i === f.length - 1 }; }));
  s.tableau.forEach((col, k) => {
    let down = L.ch * 0.13, up = L.ch * (L.cw < 60 ? 0.34 : 0.28);
    const nd = col.down.length, nu = Math.max(0, col.up.length - 1);
    const avail = L.H - L.tabY - L.ch - 4, need = nd * down + nu * up;
    if (need > avail && need > 0) {
      const f = Math.max(0, avail) / need;
      up = Math.max(up * f, L.ch * 0.12); down = Math.max(2, nu * up < avail && nd ? (avail - nu * up) / nd : down * f);
      down = Math.min(down, L.ch * 0.13);
    }
    let y = L.tabY;
    col.down.forEach((c, i) => { out[c] = { x: L.colX[k], y, z: i + 1, up: false, pile: { kind: 'tableau', i: k }, count: 0, top: false }; y += down; });
    col.up.forEach((c, i) => { out[c] = { x: L.colX[k], y, z: nd + i + 1, up: true, pile: { kind: 'tableau', i: k }, count: col.up.length - i, top: i === col.up.length - 1 }; y += up; });
  });
  return out;
}

interface CardProps { card: Card; x: number; y: number; z: number; up: boolean; cw: number; ch: number; back: string; dur: number; delay: number; cls: string }
const CardView = memo(function CardView(p: CardProps) {
  return (
    <motion.div className={'card ' + p.cls} data-card={p.card} data-up={p.up ? 1 : 0} aria-label={p.up ? cardName(p.card) : 'face-down card'}
      style={{ width: p.cw, height: p.ch, zIndex: p.z, borderRadius: p.cw * 0.09 }}
      initial={false} animate={{ x: p.x, y: p.y }}
      transition={p.dur === 0 ? { duration: 0 } : { duration: p.dur, delay: p.delay, ease: [0.25, 0.8, 0.3, 1] }}>
      <div className={'flip' + (p.up ? '' : ' down')} style={{ transitionDuration: `${p.dur}s`, transitionDelay: `${p.delay}s` }}>
        <div className="side front"><CardFace card={p.card} compact={p.cw < 58} /></div>
        <div className="side back" style={{ background: p.back }} />
      </div>
    </motion.div>
  );
});

export interface Selection { pile: Pile; count: number }
export interface BoardProps {
  state: GameState; gameKey: number; back: string; speed: keyof typeof SPEEDS; disabled: boolean;
  selection: Selection | null; hint: Move | null; hidden: boolean;
  onSelect: (s: Selection | null) => void; onMove: (m: Move) => void; onStock: () => void; onSwipe: (dir: -1 | 1) => void; onBadDrop: () => void;
}

const samePile = (a: Where, b: Where) => a.kind === b.kind && (a as { i?: number }).i === (b as { i?: number }).i;

export default function Board(p: BoardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [dealing, setDealing] = useState<'pre' | 'run' | 'no'>('no');
  const [drag, setDrag] = useState<{ cards: Card[]; dx: number; dy: number } | null>(null);
  const [, setSettled] = useState(0);
  const press = useRef<{ id: number; x: number; y: number; card: Card | null; slot: string | null; sel: Selection | null; dragging: boolean } | null>(null);
  const lastTap = useRef<{ card: Card; t: number }>({ card: -1, t: 0 });
  const prev = useRef<string[]>([]);
  const flying = useRef(new Map<Card, number>());
  const dealtKey = useRef<number | null>(null);
  const dur = SPEEDS[p.speed];

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Dealing animation for a new game (not for a game restored from storage with moves made).
  const untouched = p.state.stock.length === 24 && p.state.tableau.every((c, i) => c.down.length === i && c.up.length === 1);
  useLayoutEffect(() => {
    if (dealtKey.current === p.gameKey) return;
    dealtKey.current = p.gameKey;
    flying.current.clear(); prev.current = [];
    setDealing(untouched && dur > 0 ? 'pre' : 'no');
  }, [p.gameKey, untouched, dur]);
  useEffect(() => {
    if (dealing === 'pre') { const t = setTimeout(() => setDealing('run'), 40); return () => clearTimeout(t); }
    if (dealing === 'run') { const t = setTimeout(() => setDealing('no'), 28 * dur * 180 + dur * 1000 + 60); return () => clearTimeout(t); }
  }, [dealing, dur]);

  const L = computeLayout(size.w || 700, size.h || 500);
  const spots = positions(p.state, L);

  const dealOrder = new Map<Card, number>();
  if (dealing !== 'no') {
    let n = 0;
    for (let row = 0; row < 7; row++) for (let col = row; col < 7; col++) {
      const c = p.state.tableau[col];
      const card = [...c.down, ...c.up][row];
      if (card !== undefined) dealOrder.set(card, n++);
    }
  }

  const dest: To[] = [...[0, 1, 2, 3].map((i) => ({ kind: 'foundation' as const, i })), ...[0, 1, 2, 3, 4, 5, 6].map((i) => ({ kind: 'tableau' as const, i }))];
  const moveTo = (sel: Selection, to: To): Move | null => {
    const m: Move = { type: 'move', from: sel.pile, to, count: sel.count };
    return isLegal(p.state, m) ? m : null;
  };
  const selected = p.selection ? movingCards(p.state, p.selection.pile, p.selection.count) : null;
  const targets = p.selection ? dest.filter((d) => moveTo(p.selection!, d)) : [];
  const hintMove = p.hint;
  const hintCards = hintMove?.type === 'move' ? movingCards(p.state, hintMove.from, hintMove.count) : null;
  const hintTo = hintMove?.type === 'move' ? hintMove.to : null;
  const pileArray = (pile: To) => (pile.kind === 'foundation' ? p.state.foundations[pile.i] : p.state.tableau[pile.i].up);
  const isTopOf = (card: Card, pile: To) => { const a = pileArray(pile); return a[a.length - 1] === card; };
  const slotRect = (d: To) => {
    const x = d.kind === 'foundation' ? L.colX[3 + d.i] : L.colX[d.i];
    if (d.kind === 'foundation') return { x, y: L.topY, h: L.ch };
    const col = p.state.tableau[d.i], last = col.up[col.up.length - 1];
    return { x, y: last === undefined ? L.tabY : spots[last].y, h: L.ch };
  };

  function tap(card: Card | null, slot: string | null) {
    const spot = card === null ? null : spots[card];
    if (slot === 'stock' || spot?.pile.kind === 'stock') { p.onStock(); return; }
    let pile: Where | null = spot?.pile ?? null;
    if (!pile && slot) {
      const [kind, i] = slot.split(':');
      pile = kind === 'waste' ? { kind: 'waste' } : { kind: kind as 'tableau' | 'foundation', i: Number(i) };
    }
    const now = performance.now();
    if (spot?.top && card !== null && lastTap.current.card === card && now - lastTap.current.t < 450) {
      lastTap.current = { card: -1, t: 0 };
      for (let i = 0; i < 4; i++) {
        const m = moveTo({ pile: spot.pile as Pile, count: 1 }, { kind: 'foundation', i });
        if (m) { p.onSelect(null); p.onMove(m); return; }
      }
    }
    lastTap.current = { card: card ?? -1, t: now };
    if (p.selection && pile && pile.kind !== 'waste' && pile.kind !== 'stock' && !samePile(pile, p.selection.pile)) {
      const m = moveTo(p.selection, pile);
      if (m) { lastTap.current = { card: -1, t: 0 }; p.onSelect(null); p.onMove(m); return; }
    }
    if (spot && spot.up && spot.count > 0) {
      const same = p.selection && samePile(spot.pile, p.selection.pile) && p.selection.count === spot.count;
      p.onSelect(same ? null : { pile: spot.pile as Pile, count: spot.count });
    } else p.onSelect(null);
  }

  function down(e: React.PointerEvent) {
    if (p.disabled || dealing !== 'no' || press.current || e.button > 0) return;
    const el = e.target as HTMLElement;
    const cardEl = el.closest<HTMLElement>('[data-card]');
    let card = cardEl ? Number(cardEl.dataset.card) : null;
    let slot = el.closest<HTMLElement>('[data-slot]')?.dataset.slot ?? null;
    // The stock is decided by position: a card still flying away from it must not swallow the next click.
    const box = ref.current!.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
    if (px >= L.colX[0] && px <= L.colX[0] + L.cw + 5 && py >= L.topY - 5 && py <= L.topY + L.ch) { card = null; slot = 'stock'; }
    const spot = card === null ? null : spots[card];
    const sel = spot && spot.up && spot.count > 0 && spot.pile.kind !== 'stock' ? { pile: spot.pile as Pile, count: spot.count } : null;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, card, slot, sel, dragging: false };
    try { ref.current!.setPointerCapture(e.pointerId); } catch { /* pointer already released */ }
  }
  function move(e: React.PointerEvent) {
    const pr = press.current;
    if (!pr || pr.id !== e.pointerId || !pr.sel) return;
    const dx = e.clientX - pr.x, dy = e.clientY - pr.y;
    if (!pr.dragging && Math.hypot(dx, dy) < 7) return;
    pr.dragging = true;
    const cards = movingCards(p.state, pr.sel.pile, pr.sel.count);
    if (cards) { if (p.selection) p.onSelect(null); setDrag({ cards, dx, dy }); }
  }
  function upHandler(e: React.PointerEvent) {
    const pr = press.current;
    if (!pr || pr.id !== e.pointerId) return;
    press.current = null;
    setDrag(null);
    if (p.disabled) return;
    const dx = e.clientX - pr.x, dy = e.clientY - pr.y;
    if (pr.dragging && pr.sel) {
      lastTap.current = { card: -1, t: 0 };
      const first = movingCards(p.state, pr.sel.pile, pr.sel.count)?.[0];
      if (first === undefined) return;
      const x = spots[first].x + dx, y = spots[first].y + dy;
      let best: Move | null = null, area = 0;
      for (const d of dest) {
        const r = slotRect(d), m = moveTo(pr.sel, d);
        const a = Math.max(0, L.cw - Math.abs(x - r.x)) * Math.max(0, Math.min(y + L.ch, r.y + r.h) - Math.max(y, r.y));
        if (m && a > area) { best = m; area = a; }
      }
      // The dropped cards fly on from where the finger left them.
      if (best) p.onMove(best); else p.onBadDrop();
    } else if (pr.card === null && pr.slot === null && Math.abs(dx) > 70 && Math.abs(dy) < 50) p.onSwipe(dx < 0 ? -1 : 1);
    else if (Math.hypot(dx, dy) < 12) tap(pr.card, pr.slot);
  }
  const cancel = () => { press.current = null; setDrag(null); };

  // Keep travelling cards above everything else until they land.
  const now = performance.now();
  let soonest = 0;
  spots.forEach((s, c) => {
    const key = `${Math.round(s.x)},${Math.round(s.y)},${s.pile.kind},${(s.pile as { i?: number }).i}`;
    if (prev.current[c] !== undefined && prev.current[c] !== key) flying.current.set(c, now + dur * 1000 + 30);
    prev.current[c] = key;
    const until = flying.current.get(c);
    if (until !== undefined) { if (until <= now) flying.current.delete(c); else soonest = Math.max(soonest, until); }
  });
  useEffect(() => {
    if (!soonest) return;
    const t = setTimeout(() => setSettled((n) => n + 1), Math.max(10, soonest - performance.now() + 10));
    return () => clearTimeout(t);
  }, [soonest]);

  const slot = (key: string, x: number, y: number, extra: string, child?: React.ReactNode) => (
    <div key={key} data-slot={key} className={'slot ' + extra} style={{ left: x, top: y, width: L.cw, height: L.ch, borderRadius: L.cw * 0.09 }}>{child}</div>
  );
  const emptyMark = (kind: 'foundation' | 'tableau', i: number) => {
    const d: To = { kind, i };
    const isTarget = pileArray(d).length === 0 && targets.some((t) => samePile(t, d));
    const isHint = hintTo && pileArray(d).length === 0 && samePile(hintTo, d);
    return (isTarget ? 'target ' : '') + (isHint ? 'hint-to' : '');
  };

  return (
    <div ref={ref} className="board" data-testid="board" onPointerDown={down} onPointerMove={move} onPointerUp={upHandler} onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}>
      {size.w > 0 && !p.hidden && (
        <>
          {slot('stock', L.colX[0], L.topY, 'stock' + (hintMove && hintMove.type !== 'move' ? ' hint-to' : ''), <span style={{ fontSize: L.cw * 0.5 }}>{p.state.stock.length === 0 ? (p.state.maxPasses && p.state.pass >= p.state.maxPasses ? '✕' : '↻') : ''}</span>)}
          {slot('waste', L.colX[1], L.topY, '')}
          {[0, 1, 2, 3].map((i) => slot('foundation:' + i, L.colX[3 + i], L.topY, emptyMark('foundation', i),
            <svg viewBox="0 0 100 100" width="55%" aria-label={SUITS[i]}><path d={SUIT_PATHS[i]} /></svg>))}
          {[0, 1, 2, 3, 4, 5, 6].map((i) => slot('tableau:' + i, L.colX[i], L.tabY, emptyMark('tableau', i), <span style={{ fontSize: L.cw * 0.45 }}>K</span>))}
          {spots.map((s, card) => {
            const dragged = drag?.cards.includes(card);
            const pre = dealing === 'pre' && dealOrder.has(card);
            const order = dealOrder.get(card);
            const cls = [
              dragged ? 'dragging' : '',
              selected?.includes(card) ? 'selected' : '',
              hintCards?.includes(card) ? 'hint-from' : '',
              hintTo && isTopOf(card, hintTo) ? 'hint-to' : '',
              hintMove && hintMove.type !== 'move' && s.pile.kind === 'stock' && s.top ? 'hint-from' : '',
              targets.some((t) => isTopOf(card, t)) ? 'target' : '',
              s.up && s.count > 0 ? 'movable' : '',
            ].filter(Boolean).join(' ');
            return (
              <CardView key={p.gameKey + ':' + card} card={card} back={p.back} cw={L.cw} ch={L.ch} cls={cls}
                x={pre ? L.colX[0] : s.x + (dragged ? drag!.dx : 0)} y={pre ? L.topY : s.y + (dragged ? drag!.dy : 0)}
                z={dragged ? 3000 + s.z : flying.current.has(card) ? 1000 + s.z : s.z}
                up={pre ? false : s.up}
                dur={dragged || pre ? 0 : dur} delay={dealing === 'run' && order !== undefined ? order * dur * 0.18 : 0} />
            );
          })}
        </>
      )}
    </div>
  );
}
