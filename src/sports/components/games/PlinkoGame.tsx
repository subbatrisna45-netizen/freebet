import { useEffect, useRef, useState } from 'react';
import type { GameRoundResult } from '../../types';
import { playArcadeSound } from '../../utils/arcadeSound';

interface PlinkoGameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

type RiskLevel = 'low' | 'medium' | 'high';

const MULTIPLIERS_8: Record<RiskLevel, number[]> = {
  low: [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
  medium: [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13],
  high: [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29],
};

const MULTIPLIERS_12: Record<RiskLevel, number[]> = {
  low: [10, 3, 1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3, 10],
  medium: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
  high: [100, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 100],
};

interface ActiveBall {
  id: number;
  path: number[]; // 0 = left, 1 = right per row
  step: number;
  progress: number;
  stake: number;
  mults: number[];
  rows: number;
}

const PRESETS = [10, 50, 100, 250, 500];

export function PlinkoGame({ bankroll, soundOn, onAdjustCoins }: PlinkoGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ballsRef = useRef<ActiveBall[]>([]);
  const idRef = useRef(1);
  const [stake, setStake] = useState(50);
  const [risk, setRisk] = useState<RiskLevel>('medium');
  const [rows, setRows] = useState<8 | 12>(8);
  const [lastHit, setLastHit] = useState<{ mult: number; payout: number } | null>(null);
  const [activeCount, setActiveCount] = useState(0);

  const mults = rows === 8 ? MULTIPLIERS_8[risk] : MULTIPLIERS_12[risk];

  const dropBall = () => {
    if (stake < 10 || stake > bankroll) return;
    onAdjustCoins(-stake);
    playArcadeSound('tick', soundOn);
    const path = Array.from({ length: rows }, () => (Math.random() < 0.5 ? 0 : 1));
    ballsRef.current.push({
      id: idRef.current++,
      path,
      step: 0,
      progress: 0,
      stake,
      mults: [...mults],
      rows,
    });
    setActiveCount(ballsRef.current.length);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      // Subtle dark board background
      ctx.fillStyle = '#0c141d';
      ctx.fillRect(0, 0, W, H);

      const topY = 40;
      const bottomY = H - 56;
      const rowStepY = (bottomY - topY) / rows;
      const colStepX = (W - 70) / (rows + 1);

      const pinPos = (r: number, i: number) => {
        const pinsInRow = r + 3;
        const rowWidth = (pinsInRow - 1) * colStepX;
        return {
          x: (W - rowWidth) / 2 + i * colStepX,
          y: topY + r * rowStepY,
        };
      };

      // Draw pins
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      for (let r = 0; r < rows; r++) {
        const pinsInRow = r + 3;
        for (let i = 0; i < pinsInRow; i++) {
          const p = pinPos(r, i);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rows === 8 ? 4 : 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Draw bottom multiplier buckets
      const buckets = mults.length;
      const bucketRowW = (buckets - 1) * colStepX;
      const startX = (W - bucketRowW) / 2;
      const bw = Math.max(24, colStepX - 4);
      for (let b = 0; b < buckets; b++) {
        const bx = startX + b * colStepX - bw / 2;
        const by = bottomY + 12;
        const val = mults[b];
        ctx.fillStyle =
          val >= 10
            ? '#ef4444'
            : val >= 2
              ? '#f59e0b'
              : val >= 1
                ? '#10b981'
                : '#1e293b';
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, 30, 6);
        ctx.fill();

        ctx.fillStyle = val >= 1 ? '#04120c' : '#cbd5e1';
        ctx.font = 'bold 11px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${val}x`, bx + bw / 2, by + 15);
      }

      // Animate balls
      const remaining: ActiveBall[] = [];
      let changedCount = false;

      for (const ball of ballsRef.current) {
        ball.progress += dt * 4.4;
        if (ball.progress >= 1) {
          ball.progress = 0;
          ball.step += 1;
          if (ball.step < ball.rows) {
            playArcadeSound('hop', soundOn);
          }
        }

        if (ball.step >= ball.rows) {
          const idx = ball.path.reduce((a, b) => a + b, 0);
          const mult = ball.mults[idx] ?? 0;
          const payout = Math.round(ball.stake * mult);
          onAdjustCoins(payout, {
            game: 'Plinko',
            stake: ball.stake,
            payout,
            multiplier: mult,
            won: payout >= ball.stake,
          });
          setLastHit({ mult, payout });
          playArcadeSound(payout >= ball.stake ? 'win' : 'lose', soundOn);
          changedCount = true;
          continue;
        }

        // Compute current interpolated x/y between row step and step+1
        const rightsSoFar = ball.path.slice(0, ball.step).reduce((a, b) => a + b, 0);
        const dir = ball.path[ball.step];
        const currX = pinPos(ball.step, rightsSoFar + 1).x;
        const currY = pinPos(ball.step, rightsSoFar + 1).y - 8;
        const nextRowRights = rightsSoFar + dir;
        const nextX =
          ball.step + 1 < ball.rows
            ? pinPos(ball.step + 1, nextRowRights + 1).x
            : startX + nextRowRights * colStepX;
        const nextY =
          ball.step + 1 < ball.rows
            ? pinPos(ball.step + 1, nextRowRights + 1).y - 8
            : bottomY + 10;

        const t = ball.progress;
        const x = currX + (nextX - currX) * t;
        const y = currY + (nextY - currY) * t - Math.sin(t * Math.PI) * 10;

        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        remaining.push(ball);
      }

      ballsRef.current = remaining;
      if (changedCount) setActiveCount(remaining.length);

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [rows, risk, mults, soundOn, onAdjustCoins]);

  return (
    <div className="grid grid-cols-1 gap-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:grid-cols-12">
      {/* Controls */}
      <div className="space-y-4 lg:col-span-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Plinko Drop</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Drop coins down the pegboard into multiplier buckets up to 100x · Min bet 10 coins.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="plinko-stake" className="font-semibold text-[var(--ink)]">
              Stake (min 10)
            </label>
            <span className="font-mono-num text-[var(--ink-muted)]">
              Balance: {bankroll.toLocaleString()}
            </span>
          </div>
          <input
            id="plinko-stake"
            type="number"
            min={10}
            max={Math.max(10, bankroll)}
            step={10}
            value={stake}
            onChange={(e) => setStake(Math.max(0, Math.round(Number(e.target.value) || 0)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="grid grid-cols-5 gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setStake(p)}
                className={`font-mono-num min-h-8 rounded-md border text-xs font-semibold ${
                  stake === p
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink-muted)]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[var(--ink)]">Risk</p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
              {(['low', 'medium', 'high'] as RiskLevel[]).map((lv) => (
                <button
                  key={lv}
                  type="button"
                  disabled={activeCount > 0}
                  onClick={() => setRisk(lv)}
                  className={`min-h-8 rounded-md text-[11px] font-semibold capitalize disabled:opacity-45 ${
                    risk === lv ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {lv}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[var(--ink)]">Rows</p>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
              {([8, 12] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={activeCount > 0}
                  onClick={() => setRows(r)}
                  className={`min-h-8 rounded-md text-xs font-semibold disabled:opacity-45 ${
                    rows === r ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {r} rows
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={stake < 10 || stake > bankroll}
          onClick={dropBall}
          className="min-h-12 w-full rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          {stake < 10 ? 'Min bet is 10 coins' : stake > bankroll ? 'Not enough coins' : `Drop ball (${stake})`}
        </button>

        {lastHit && (
          <div className="rounded-lg bg-[var(--surface-alt)] px-3.5 py-2.5 text-center text-xs">
            Last drop:{' '}
            <span className="font-mono-num font-bold text-[var(--amber)]">{lastHit.mult}x</span> ·{' '}
            <span className="font-mono-num font-bold text-[var(--accent)]">
              +{lastHit.payout.toLocaleString()} coins
            </span>
          </div>
        )}
      </div>

      {/* Canvas board */}
      <div className="lg:col-span-8">
        <canvas
          ref={canvasRef}
          width={640}
          height={420}
          className="h-auto w-full rounded-xl border border-[var(--line)]"
        />
      </div>
    </div>
  );
}
