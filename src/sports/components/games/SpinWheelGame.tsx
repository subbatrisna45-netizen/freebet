import { useEffect, useRef, useState } from 'react';
import { Gift } from 'lucide-react';
import type { GameRoundResult } from '../../types';
import { arcadeSfx } from '../../utils/arcadeSound';

interface GameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

const SEGMENTS: Array<{ mult: number; label: string; color: string }> = [
  { mult: 0, label: '0x', color: '#1e293b' },
  { mult: 1.5, label: '1.5x', color: '#065f46' },
  { mult: 0.5, label: '0.5x', color: '#334155' },
  { mult: 2, label: '2x', color: '#059669' },
  { mult: 0, label: '0x', color: '#1e293b' },
  { mult: 3, label: '3x', color: '#b45309' },
  { mult: 1, label: '1x', color: '#1f2937' },
  { mult: 0.5, label: '0.5x', color: '#334155' },
  { mult: 5, label: '5x', color: '#d97706' },
  { mult: 0, label: '0x', color: '#1e293b' },
  { mult: 1.5, label: '1.5x', color: '#065f46' },
  { mult: 10, label: '10x', color: '#10b981' },
];

const FREE_SPIN_KEY = 'arenapicks-free-spin-day';
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function SpinWheelGame({ bankroll, soundOn, onAdjustCoins }: GameProps) {
  const [stake, setStake] = useState(250);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<{ mult: number; payout: number; free: boolean } | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [autoSpin, setAutoSpin] = useState(false);
  const [freeSpinAvailable, setFreeSpinAvailable] = useState(() => {
    try {
      return window.localStorage.getItem(FREE_SPIN_KEY) !== todayKey();
    } catch {
      return true;
    }
  });
  const spinTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
    };
  }, []);

  const spin = (isFree = false) => {
    if (spinning) return;
    const bet = isFree ? 500 : stake;
    if (!isFree && (bet < 10 || bet > bankroll)) return;

    if (isFree) {
      setFreeSpinAvailable(false);
      try {
        window.localStorage.setItem(FREE_SPIN_KEY, todayKey());
      } catch {
        // ignore
      }
    } else {
      onAdjustCoins(-bet);
    }

    setSpinning(true);
    setLastOutcome(null);
    arcadeSfx.tick(soundOn);

    const winIndex = Math.floor(Math.random() * SEGMENTS.length);
    const segAngle = 360 / SEGMENTS.length;
    // Align winIndex center under the top pointer (0 deg)
    const targetMod = (360 - (winIndex * segAngle + segAngle / 2)) % 360;
    const currentMod = ((rotation % 360) + 360) % 360;
    const deltaAngle = 360 * 6 + ((targetMod - currentMod + 360) % 360);
    setRotation((prev) => prev + deltaAngle);

    spinTimerRef.current = window.setTimeout(() => {
      const seg = SEGMENTS[winIndex];
      const payout = Math.round(bet * seg.mult);
      if (payout > 0) {
        onAdjustCoins(payout, {
          game: 'Spin Wheel',
          stake: isFree ? 0 : bet,
          payout,
          multiplier: seg.mult,
          won: payout >= (isFree ? 1 : bet),
        });
        arcadeSfx.win(soundOn);
      } else {
        onAdjustCoins(0, {
          game: 'Spin Wheel',
          stake: isFree ? 0 : bet,
          payout: 0,
          multiplier: 0,
          won: false,
        });
        arcadeSfx.lose(soundOn);
      }
      setLastOutcome({ mult: seg.mult, payout, free: isFree });
      setHistory((prev) => [seg.mult, ...prev].slice(0, 12));
      setSpinning(false);
    }, 3400);
  };

  useEffect(() => {
    if (!spinning && autoSpin && stake <= bankroll && stake >= 10) {
      const t = window.setTimeout(() => spin(false), 650);
      return () => window.clearTimeout(t);
    }
    if (autoSpin && stake > bankroll) setAutoSpin(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinning, autoSpin]);

  // Build SVG wheel slices
  const segAngle = 360 / SEGMENTS.length;
  const cx = 150;
  const cy = 150;
  const r = 138;

  return (
    <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
      {/* Left: Controls */}
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Lucky Spin Wheel</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Hit multipliers up to 10x with free virtual coins. Claim your daily free spin!
          </p>
        </div>

        {freeSpinAvailable && (
          <button
            type="button"
            disabled={spinning}
            onClick={() => spin(true)}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--amber)] bg-[var(--amber-soft)] px-4 py-2 text-xs font-bold text-[var(--amber)] hover:opacity-90 disabled:opacity-50"
          >
            <Gift className="h-4 w-4" aria-hidden="true" />
            Claim Daily Free Spin (worth 500 coins)
          </button>
        )}

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="spin-stake" className="font-semibold text-[var(--ink)]">Stake (coins)</label>
            <span className="font-mono-num text-[var(--ink-muted)]">Bal: {bankroll.toLocaleString()}</span>
          </div>
          <input
            id="spin-stake"
            type="number"
            min={10}
            max={Math.max(10, bankroll)}
            value={stake}
            disabled={spinning}
            onChange={(e) => setStake(Math.max(0, Math.round(Number(e.target.value) || 0)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)]"
          />
          <div className="flex gap-1.5">
            {[50, 100, 250, 500, 1000].map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={spinning || amt > bankroll}
                onClick={() => setStake(amt)}
                className={`font-mono-num min-h-8 flex-1 rounded-md border text-xs font-semibold disabled:opacity-35 ${
                  stake === amt
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink-muted)]'
                }`}
              >
                {amt >= 1000 ? `${amt / 1000}K` : amt}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={spinning || stake < 10 || stake > bankroll}
          onClick={() => spin(false)}
          className="flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          {spinning ? 'Spinning…' : `Spin Wheel · ${stake.toLocaleString()} coins`}
        </button>

        <label className="flex cursor-pointer items-center justify-between rounded-lg bg-[var(--surface-alt)] px-3.5 py-2.5 text-xs font-medium text-[var(--ink)]">
          <span>Auto-spin continuously</span>
          <input
            type="checkbox"
            checked={autoSpin}
            onChange={(e) => setAutoSpin(e.target.checked)}
            className="h-4 w-4 accent-[var(--accent)]"
          />
        </label>

        {history.length > 0 && (
          <div className="space-y-1.5 border-t border-[var(--line)] pt-3">
            <p className="text-[11px] font-semibold text-[var(--ink-muted)]">Recent spins</p>
            <div className="flex flex-wrap gap-1.5">
              {history.map((h, i) => (
                <span
                  key={i}
                  className={`font-mono-num rounded-md px-2 py-0.5 text-xs font-bold ${
                    h >= 2
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : h === 0
                        ? 'bg-[var(--loss-soft)] text-[var(--loss)]'
                        : 'bg-[var(--surface-alt)] text-[var(--ink-muted)]'
                  }`}
                >
                  {h}x
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right: Animated SVG Wheel */}
      <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6 lg:col-span-7">
        <div className="relative">
          {/* Top Pointer */}
          <div
            className="absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-1.5"
            aria-hidden="true"
          >
            <div className="h-0 w-0 border-x-[12px] border-t-[20px] border-x-transparent border-t-[var(--amber)] drop-shadow" />
          </div>

          <div
            className="h-[280px] w-[280px] sm:h-[330px] sm:w-[330px]"
            style={{
              transform: `rotate(${rotation}deg)`,
              transition: spinning ? 'transform 3.3s cubic-bezier(0.12, 0.85, 0.14, 1)' : 'none',
            }}
          >
            <svg viewBox="0 0 300 300" className="h-full w-full">
              {SEGMENTS.map((seg, i) => {
                const startRad = ((i * segAngle - 90) * Math.PI) / 180;
                const endRad = (((i + 1) * segAngle - 90) * Math.PI) / 180;
                const x1 = cx + r * Math.cos(startRad);
                const y1 = cy + r * Math.sin(startRad);
                const x2 = cx + r * Math.cos(endRad);
                const y2 = cy + r * Math.sin(endRad);
                const midRad = (((i + 0.5) * segAngle - 90) * Math.PI) / 180;
                const tx = cx + r * 0.7 * Math.cos(midRad);
                const ty = cy + r * 0.7 * Math.sin(midRad);
                return (
                  <g key={i}>
                    <path
                      d={`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z`}
                      fill={seg.color}
                      stroke="rgba(255,255,255,0.22)"
                      strokeWidth="1.5"
                    />
                    <text
                      x={tx}
                      y={ty}
                      fill="#ffffff"
                      fontSize="14"
                      fontWeight="700"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(${i * segAngle + segAngle / 2}, ${tx}, ${ty})`}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {seg.label}
                    </text>
                  </g>
                );
              })}
              <circle cx={cx} cy={cy} r="28" fill="#0f172a" stroke="#f59e0b" strokeWidth="3" />
              <text
                x={cx}
                y={cy}
                fill="#ffffff"
                fontSize="11"
                fontWeight="700"
                textAnchor="middle"
                dominantBaseline="middle"
              >
                SPIN
              </text>
            </svg>
          </div>
        </div>

        <div className="mt-5 min-h-[3rem] text-center">
          {lastOutcome ? (
            <>
              <p
                className={`font-display text-3xl font-bold ${
                  lastOutcome.payout > 0 ? 'text-[var(--accent)]' : 'text-[var(--loss)]'
                }`}
              >
                {lastOutcome.mult}x · {lastOutcome.payout > 0 ? `+${lastOutcome.payout.toLocaleString()} coins` : 'No win'}
              </p>
              <p className="text-xs text-[var(--ink-muted)]">
                {lastOutcome.free ? 'Daily free spin result!' : 'Ready for another spin'}
              </p>
            </>
          ) : (
            <p className="text-sm text-[var(--ink-muted)]">
              {spinning ? 'Good luck! Slowing down…' : 'Press Spin Wheel to play'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
