import { useEffect, useRef } from 'react';
import { RANK_LABEL, SUIT_GLYPH } from '../engine/cards';

/** Winning animation: bouncing cards (with trails) plus confetti on a full-screen canvas. */
export default function Celebration({ onDone }: { onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const cv = ref.current!, g = cv.getContext('2d')!;
    const W = (cv.width = window.innerWidth), H = (cv.height = window.innerHeight);
    const cw = Math.max(40, Math.min(90, W / 12)), ch = cw * 1.42;
    const trail = document.createElement('canvas'); trail.width = W; trail.height = H;
    const tg = trail.getContext('2d')!;
    const colors = ['#f9d423', '#ff4e50', '#4ecdc4', '#ffffff', '#a78bfa', '#7ee081'];
    const confetti = Array.from({ length: Math.min(260, W / 4) }, () => ({
      x: Math.random() * W, y: -Math.random() * H, vx: Math.random() * 2 - 1, vy: 2 + Math.random() * 3,
      r: Math.random() * 6.28, s: 5 + Math.random() * 7, c: colors[(Math.random() * colors.length) | 0],
    }));
    const flyers: { x: number; y: number; vx: number; vy: number; n: number }[] = [];
    let frame = 0, raf = 0, n = 51;
    const step = () => {
      frame++;
      if (frame % 9 === 0 && n >= 0 && frame < 480) {
        flyers.push({ x: W * (0.45 + (n % 4) * 0.12), y: H * 0.14, vx: (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 4), vy: -Math.random() * 6, n });
        n--;
      }
      for (const f of flyers) {
        if (f.x < -cw || f.x > W) continue;
        f.vy += 0.55; f.x += f.vx; f.y += f.vy;
        if (f.y > H - ch) { f.y = H - ch; f.vy *= -0.82; }
        const suit = Math.floor(f.n / 13);
        tg.fillStyle = '#fff'; tg.strokeStyle = '#444';
        tg.beginPath(); tg.roundRect(f.x, f.y, cw, ch, cw * 0.09); tg.fill(); tg.stroke();
        tg.fillStyle = suit % 2 ? '#c8102e' : '#111';
        tg.textAlign = 'left'; tg.font = `bold ${cw * 0.28}px Georgia, serif`;
        tg.fillText(RANK_LABEL[(f.n % 13) + 1], f.x + cw * 0.08, f.y + cw * 0.3);
        tg.textAlign = 'center'; tg.font = `${cw * 0.6}px serif`;
        tg.fillText(SUIT_GLYPH[suit], f.x + cw / 2, f.y + ch * 0.68);
      }
      g.clearRect(0, 0, W, H);
      g.drawImage(trail, 0, 0);
      for (const c of confetti) {
        c.x += c.vx + Math.sin((frame + c.s * 9) / 30); c.y += c.vy; c.r += 0.1;
        if (c.y > H && frame < 420) c.y = -10;
        g.save(); g.translate(c.x, c.y); g.rotate(c.r); g.fillStyle = c.c;
        g.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2); g.restore();
      }
      if (frame < 620) raf = requestAnimationFrame(step); else done.current();
    };
    raf = requestAnimationFrame(step);
    const timer = window.setTimeout(() => done.current(), 4500);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, []);
  return <canvas ref={ref} className="celebration" data-testid="celebration" />;
}
