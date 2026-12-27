import { Card, RANK_LABEL, rankOf, suitOf } from '../engine/cards';

export const SUIT_PATHS = [
  'M50 5C35 28 8 45 8 64c0 19 24 25 37 11-1 9-5 16-11 20h32c-6-4-10-11-11-20 13 14 37 8 37-11C92 45 65 28 50 5z',
  'M50 92C20 68 4 52 4 32 4 17 15 8 28 8c10 0 18 6 22 15C54 14 62 8 72 8c13 0 24 9 24 24 0 20-16 36-46 60z',
  'M50 4a21 21 0 0 1 17 33 21 21 0 1 1-12 36c1 10 5 18 11 22H34c6-4 10-12 11-22a21 21 0 1 1-12-36A21 21 0 0 1 50 4z',
  'M50 3C62 22 74 37 88 50 74 63 62 78 50 97 38 78 26 63 12 50 26 37 38 22 50 3z',
];
export const Pip = ({ suit, x, y, s, flip }: { suit: number; x: number; y: number; s: number; flip?: boolean }) => (
  <path d={SUIT_PATHS[suit]} transform={`translate(${x} ${y}) ${flip ? 'rotate(180)' : ''} scale(${s / 100}) translate(-50 -50)`} />
);

// Pip positions on a 100 x 142 card.
const L = 31, C = 50, R = 69;
const LAYOUT: [number, number][][] = [
  [], [],
  [[C, 34], [C, 108]],
  [[C, 34], [C, 71], [C, 108]],
  [[L, 34], [R, 34], [L, 108], [R, 108]],
  [[L, 34], [R, 34], [C, 71], [L, 108], [R, 108]],
  [[L, 34], [R, 34], [L, 71], [R, 71], [L, 108], [R, 108]],
  [[L, 34], [R, 34], [C, 52], [L, 71], [R, 71], [L, 108], [R, 108]],
  [[L, 34], [R, 34], [C, 52], [L, 71], [R, 71], [C, 90], [L, 108], [R, 108]],
  [[L, 32], [R, 32], [L, 58], [R, 58], [C, 71], [L, 84], [R, 84], [L, 110], [R, 110]],
  [[L, 32], [R, 32], [C, 45], [L, 58], [R, 58], [L, 84], [R, 84], [C, 97], [L, 110], [R, 110]],
];

function Court({ rank, suit }: { rank: number; suit: number }) {
  const main = suit % 2 ? '#c8102e' : '#1d2b53';
  return (
    <g>
      <rect x="20" y="26" width="60" height="90" rx="5" fill="#fbf0cf" stroke="#c89b2c" strokeWidth="2" />
      <rect x="24" y="30" width="52" height="82" rx="3" fill="none" stroke={main} strokeWidth="1" strokeDasharray="3 2" />
      {rank === 13 && <path d="M30 62l2-22 10 11 8-17 8 17 10-11 2 22z" fill="#e6b325" stroke="#8a6410" strokeWidth="1.5" />}
      {rank === 12 && <g fill="#e6b325" stroke="#8a6410" strokeWidth="1.5"><path d="M31 62c0-12 8-8 9-16 4 8 6 6 10-8 4 14 6 16 10 8 1 8 9 4 9 16z" /><circle cx="50" cy="36" r="3.5" /></g>}
      {rank === 11 && <g stroke="#8a6410" strokeWidth="1.5"><path d="M33 62c0-24 34-24 34 0z" fill="#e6b325" /><path d="M55 47c4-14 14-15 18-11-8 1-9 7-13 14z" fill={main} /></g>}
      <rect x="30" y="62" width="40" height="5" fill={main} />
      <g fill={main}><Pip suit={suit} x={50} y={88} s={30} /></g>
    </g>
  );
}

export function CardFace({ card, compact }: { card: Card; compact: boolean }) {
  const r = rankOf(card), s = suitOf(card), label = RANK_LABEL[r];
  const corner = (
    <g>
      <text x="4" y={compact ? 30 : 22} fontSize={compact ? 33 : 22} fontWeight="700" letterSpacing={label === '10' ? -3 : 0}
        fontFamily="Georgia, 'Times New Roman', serif">{label}</text>
      {compact ? <Pip suit={s} x={83} y={19} s={27} /> : <Pip suit={s} x={11} y={32} s={15} />}
    </g>
  );
  return (
    <svg viewBox="0 0 100 142" className={s % 2 ? 'face red' : 'face black'} preserveAspectRatio="none">
      {corner}
      {compact ? (
        <g><Pip suit={s} x={50} y={92} s={62} />{r > 10 && <text x="50" y="104" textAnchor="middle" fontSize="34" fontWeight="700" fill="#ffe9a3" fontFamily="Georgia, serif">{label}</text>}</g>
      ) : (
        <>
          <g transform="rotate(180 50 71)">{corner}</g>
          {r === 1 && <Pip suit={s} x={50} y={71} s={s === 0 ? 58 : 46} />}
          {r >= 2 && r <= 10 && LAYOUT[r].map(([x, y], i) => <Pip key={i} suit={s} x={x} y={y} s={r > 8 ? 17 : 19} flip={y > 75} />)}
          {r > 10 && <Court rank={r} suit={s} />}
        </>
      )}
    </svg>
  );
}

const tile = (w: number, h: number, body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`)}")`;

export interface Back { id: string; name: string; css: string; unlock: number }
export const BACKS: Back[] = [
  { id: 'royal', name: 'Royal Blue', unlock: 0, css: `${tile(12, 12, "<path d='M6 0l6 6-6 6-6-6z' fill='none' stroke='#9ec5ff' stroke-width='1'/>")}, linear-gradient(135deg,#123c8c,#1d5fd1)` },
  { id: 'crimson', name: 'Crimson Damask', unlock: 0, css: `${tile(16, 16, "<circle cx='8' cy='8' r='3' fill='#f3c969'/><circle cx='0' cy='0' r='5' fill='none' stroke='#f3c96988'/><circle cx='16' cy='16' r='5' fill='none' stroke='#f3c96988'/>")}, linear-gradient(160deg,#7a0f1f,#b5182f)` },
  { id: 'emerald', name: 'Emerald Rings', unlock: 0, css: `repeating-radial-gradient(circle at 50% 50%, #0e6b47 0 4px, #19a56d 4px 6px)` },
  { id: 'midnight', name: 'Midnight Stars', unlock: 0, css: `${tile(22, 22, "<path d='M6 2l1.2 3.2L10 6 7.2 7 6 10 5 7 2 6l3-.8z' fill='#fff'/><circle cx='16' cy='15' r='1.3' fill='#ffe58a'/>")}, linear-gradient(180deg,#0b1030,#2a2f6b)` },
  { id: 'sunset', name: 'Sunset Waves', unlock: 0, css: `${tile(20, 10, "<path d='M0 5q5-6 10 0t10 0' fill='none' stroke='#fff8' stroke-width='1.5'/>")}, linear-gradient(180deg,#ff9a3c,#e2466b 55%,#6a2c91)` },
  { id: 'peacock', name: 'Peacock', unlock: 0, css: `${tile(18, 18, "<ellipse cx='9' cy='9' rx='6' ry='8' fill='#0aa3a3'/><ellipse cx='9' cy='10' rx='3.5' ry='5' fill='#e2b93b'/><circle cx='9' cy='11' r='2' fill='#14215e'/>")}, #06424f` },
  { id: 'gold', name: 'Royal Gold', unlock: 100, css: `${tile(14, 14, "<path d='M7 1l2 5 5 1-5 2-2 4-2-4-4-2 4-1z' fill='#fff3b0'/>")}, linear-gradient(135deg,#8a6410,#e6b325 50%,#8a6410)` },
  { id: 'obsidian', name: 'Obsidian', unlock: 300, css: `repeating-linear-gradient(45deg,#111 0 5px,#2b2b33 5px 7px,#c9a646 7px 8px)` },
];
export const THEMES = [
  { id: 'emerald', name: 'Casino Green' }, { id: 'ocean', name: 'Ocean Blue' }, { id: 'burgundy', name: 'Burgundy' },
  { id: 'midnight', name: 'Midnight (dark)' }, { id: 'ivory', name: 'Ivory (light)' },
];
