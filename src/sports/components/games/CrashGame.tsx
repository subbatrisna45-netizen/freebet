import { useEffect, useRef, useState } from 'react';
import { Rocket } from 'lucide-react';
import type { GameRoundResult } from '../../types';
import { arcadeSfx } from '../../utils/arcadeSound';

interface GameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

export function CrashGame({ bankroll, soundOn, onAdjustCoins }: GameProps) {
  const [stake, setStake] = useState(250);
  const [autoCashout, setAutoCashout] = useState(2.5);
  const [phase, setPhase] = useState<'idle' | 'flying' | 'cashed' | 'crashed'>('idle');
  const [mult, setMult] = useState(1.0);
  const [crashPoint, setCrashPoint] = useState(1.0);
  const [lockedStake, setLockedStake] = useState(0);
  const [history, setHistory] = useState<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const cashedOutRef = useRef(false);

  const stopLoop = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => () => stopLoop(), []);

  function generateCrashPoint(): number {
    const r = Math.random();
    if (r < 0.08) return 1.0 + Math.random() * 0.15;
    const raw = 0.96 / Math.max(0.02, 1 - r);
    return Math.min(25, Math.round(raw * 100) / 100);
  }

  function finishCashOut(atMult: number, bet: number) {
    if (cashedOutRef.current) return;
    cashedOutRef.current = true;
    stopLoop();
    const payout = Math.round(bet * atMult);
    setMult(atMult);
    setPhase('cashed');
    setHistory((prev) => [atMult, ...prev].slice(0, 12));
    onAdjustCoins(payout, {
      game: 'Crash Rocket',
      stake: bet,
      payout,
      multiplier: atMult,
      won: true,
    });
    arcadeSfx.win(soundOn);
  }

  function launch() {
    if (phase === 'flying' || stake < 10 || stake > bankroll) return;
    stopLoop();
    const cp = generateCrashPoint();
    const bet = stake;
    cashedOutRef.current = false;
    onAdjustCoins(-bet);
    setLockedStake(bet);
    setCrashPoint(cp);
    setMult(1.0);
    setPhase('flying');
    startTimeRef.current = performance.now();
    arcadeSfx.hop(soundOn);

    const tick = (now: number) => {
      if (cashedOutRef.current) return;
      const elapsedSec = (now - startTimeRef.current) / 1000;
      const current = Math.round(Math.pow(1.06, elapsedSec * 6.5) * 100) / 100;

      if (autoCashout >= 1.1 && current >= autoCashout && autoCashout < cp) {
        finishCashOut(autoCashout, bet);
        return;
      }

      if (current >= cp) {
        stopLoop();
        setMult(cp);
        setPhase('crashed');
        setHistory((prev) => [cp, ...prev].slice(0, 12));
        onAdjustCoins(0, {
          game: 'Crash Rocket',
          stake: bet,
          payout: 0,
          multiplier: 0,
          won: false,
        });
        arcadeSfx.boom(soundOn);
        return;
      }

      setMult(current);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }

  const progressX = Math.min(92, (Math.log(Math.max(1, mult)) / Math.log(10)) * 88);
  const progressY = Math.max(12, 88 - Math.min(76, (Math.log(Math.max(1, mult)) / Math.log(10)) * 72));

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Crash Rocket</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Ride the live rising multiplier and hit Cash Out before the rocket explodes!
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="crash-stake" className="font-semibold text-[var(--ink)]">Stake (coins)</label>
            <span className="font-mono-num text-[var(--ink-muted)]">Bal: {bankroll.toLocaleString()}</span>
          </div>
          <input
            id="crash-stake"
            type="number"
            min={10}
            max={Math.max(10, bankroll)}
            value={stake}
            disabled={phase === 'flying'}
            onChange={(e) => setStake(Math.max(0, Math.round(Number(e.target.value) || 0)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)]"
          />
          <div className="flex gap-1.5">
            {[50, 100, 250, 500, 1000].map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={phase === 'flying' || amt > bankroll}
                onClick={() => setStake(amt)}
                className="font-mono-num min-h-8 flex-1 rounded-md border border-[var(--line)] bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink-muted)] disabled:opacity-35"
              >
                {amt >= 1000 ? `${amt / 1000}K` : amt}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="crash-auto" className="block text-xs font-semibold text-[var(--ink)]">
            Auto cash-out target (multiplier)
          </label>
          <input
            id="crash-auto"
            type="number"
            step={0.1}
            min={1.1}
            max={20}
            value={autoCashout}
            disabled={phase === 'flying'}
            onChange={(e) => setAutoCashout(Math.max(1.1, Number(e.target.value) || 1.1))}
            className="font-mono-num min-h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3 text-sm font-bold text-[var(--ink)]"
          />
        </div>

        {phase === 'flying' ? (
          <button
            type="button"
            onClick={() => finishCashOut(mult, lockedStake)}
            className="flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--amber)] px-4 text-sm font-bold text-slate-950 hover:opacity-90"
          >
            Cash Out · {Math.round(lockedStake * mult).toLocaleString()} coins
          </button>
        ) : (
          <button
            type="button"
            disabled={stake < 10 || stake > bankroll}
            onClick={launch}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            <Rocket className="h-4 w-4" aria-hidden="true" />
            Launch · {stake.toLocaleString()} coins
          </button>
        )}

        {history.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)] pt-3">
            {history.map((h, i) => (
              <span
                key={i}
                className={`font-mono-num rounded px-2 py-0.5 text-xs font-bold ${
                  h >= 2 ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--loss-soft)] text-[var(--loss)]'
                }`}
              >
                {h.toFixed(2)}x
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Multiplier Flight Stage */}
      <div className="relative overflow-hidden rounded-xl border border-[var(--line)] bg-[#090e17] p-6 lg:col-span-8">
        <svg viewBox="0 0 100 100" className="h-64 w-full sm:h-72" aria-hidden="true">
          <line x1="6" y1="88" x2="96" y2="88" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" />
          <line x1="6" y1="10" x2="6" y2="88" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" />
          <path
            d={`M 6 88 Q ${6 + progressX * 0.6} 88 ${6 + progressX} ${progressY}`}
            fill="none"
            stroke={phase === 'crashed' ? '#f43f5e' : phase === 'cashed' ? '#f59e0b' : '#10b981'}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle
            cx={6 + progressX}
            cy={progressY}
            r="2.4"
            fill={phase === 'crashed' ? '#f43f5e' : '#f59e0b'}
          />
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <p
            className={`font-display font-mono-num text-6xl font-bold leading-none sm:text-7xl ${
              phase === 'crashed'
                ? 'text-[var(--loss)]'
                : phase === 'cashed'
                  ? 'text-[var(--amber)]'
                  : 'text-white'
            }`}
          >
            {mult.toFixed(2)}x
          </p>
          <p className="mt-2 text-xs font-semibold text-slate-300">
            {phase === 'crashed'
              ? `Crashed at ${crashPoint.toFixed(2)}x`
              : phase === 'cashed'
                ? `Cashed out +${Math.round(lockedStake * mult).toLocaleString()} coins!`
                : phase === 'flying'
                  ? 'Climbing…'
                  : 'Ready for liftoff'}
          </p>
        </div>
      </div>
    </div>
  );
}
