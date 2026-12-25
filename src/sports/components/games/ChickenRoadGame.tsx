import { useState } from 'react';
import { Bird, Car } from 'lucide-react';
import type { GameRoundResult } from '../../types';
import { arcadeSfx } from '../../utils/arcadeSound';

interface GameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

type DiffId = 'easy' | 'medium' | 'hard' | 'extreme';

const MODES: Record<DiffId, { label: string; crashChance: number; mults: number[] }> = {
  easy: {
    label: 'Easy',
    crashChance: 0.14,
    mults: [1.14, 1.32, 1.54, 1.8, 2.12, 2.5, 2.98, 3.6],
  },
  medium: {
    label: 'Medium',
    crashChance: 0.24,
    mults: [1.28, 1.66, 2.18, 2.9, 3.9, 5.3, 7.2, 10.0],
  },
  hard: {
    label: 'Hard',
    crashChance: 0.35,
    mults: [1.5, 2.28, 3.5, 5.4, 8.5, 13.5, 21.5, 35.0],
  },
  extreme: {
    label: 'Extreme',
    crashChance: 0.48,
    mults: [1.85, 3.5, 6.7, 13.0, 25.0, 48.0, 92.0, 180.0],
  },
};

export function ChickenRoadGame({ bankroll, soundOn, onAdjustCoins }: GameProps) {
  const [stake, setStake] = useState(250);
  const [diff, setDiff] = useState<DiffId>('medium');
  const [phase, setPhase] = useState<'idle' | 'playing' | 'won' | 'crashed'>('idle');
  const [lane, setLane] = useState(0); // 0 = sidewalk, 1..8 = traffic lanes
  const [crashLane, setCrashLane] = useState<number | null>(null);
  const [lockedStake, setLockedStake] = useState(0);

  const mode = MODES[diff];
  const currentMult = lane > 0 ? mode.mults[lane - 1] : 1;
  const nextMult = lane < mode.mults.length ? mode.mults[lane] : currentMult;
  const cashoutVal = Math.round(lockedStake * currentMult);

  function startRun() {
    if (stake < 10 || stake > bankroll) return;
    onAdjustCoins(-stake);
    setLockedStake(stake);
    setLane(0);
    setCrashLane(null);
    setPhase('playing');
    arcadeSfx.tick(soundOn);
  }

  function hopForward() {
    if (phase !== 'playing') return;
    const nextLane = lane + 1;
    const crashed = Math.random() < mode.crashChance;
    if (crashed) {
      setCrashLane(nextLane);
      setLane(nextLane);
      setPhase('crashed');
      arcadeSfx.boom(soundOn);
      onAdjustCoins(0, {
        game: 'Chicken Road',
        stake: lockedStake,
        payout: 0,
        multiplier: 0,
        won: false,
      });
      return;
    }
    setLane(nextLane);
    arcadeSfx.hop(soundOn);
    if (nextLane >= mode.mults.length) {
      const m = mode.mults[mode.mults.length - 1];
      const payout = Math.round(lockedStake * m);
      setPhase('won');
      onAdjustCoins(payout, {
        game: 'Chicken Road',
        stake: lockedStake,
        payout,
        multiplier: m,
        won: true,
      });
      arcadeSfx.win(soundOn);
    }
  }

  function cashOut() {
    if (phase !== 'playing' || lane === 0) return;
    const payout = Math.round(lockedStake * currentMult);
    setPhase('won');
    onAdjustCoins(payout, {
      game: 'Chicken Road',
      stake: lockedStake,
      payout,
      multiplier: currentMult,
      won: true,
    });
    arcadeSfx.win(soundOn);
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Chicken Road</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Cross 8 busy lanes dodging cars. Every safe hop multiplies your coins — cash out anytime!
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="chicken-stake" className="font-semibold text-[var(--ink)]">Stake (coins)</label>
            <span className="font-mono-num text-[var(--ink-muted)]">Bal: {bankroll.toLocaleString()}</span>
          </div>
          <input
            id="chicken-stake"
            type="number"
            min={10}
            max={Math.max(10, bankroll)}
            value={stake}
            disabled={phase === 'playing'}
            onChange={(e) => setStake(Math.max(0, Math.round(Number(e.target.value) || 0)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)]"
          />
          <div className="flex gap-1.5">
            {[50, 100, 250, 500, 1000].map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={phase === 'playing' || amt > bankroll}
                onClick={() => setStake(amt)}
                className="font-mono-num min-h-8 flex-1 rounded-md border border-[var(--line)] bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink-muted)] disabled:opacity-35"
              >
                {amt >= 1000 ? `${amt / 1000}K` : amt}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
          {(Object.keys(MODES) as DiffId[]).map((id) => (
            <button
              key={id}
              type="button"
              disabled={phase === 'playing'}
              onClick={() => setDiff(id)}
              className={`min-h-8 rounded-md text-[11px] font-semibold transition-colors ${
                diff === id ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
              }`}
            >
              {MODES[id].label}
            </button>
          ))}
        </div>

        {phase === 'playing' ? (
          <div className="space-y-2">
            <button
              type="button"
              onClick={hopForward}
              className="flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              Hop Next Lane ({nextMult.toFixed(2)}x)
            </button>
            <button
              type="button"
              disabled={lane === 0}
              onClick={cashOut}
              className="flex min-h-11 w-full items-center justify-center rounded-lg bg-[var(--amber)] px-4 text-sm font-bold text-slate-950 hover:opacity-90 disabled:opacity-40"
            >
              {lane === 0 ? 'Hop at least once to cash out' : `Cash Out · ${cashoutVal.toLocaleString()} coins`}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={stake < 10 || stake > bankroll}
            onClick={startRun}
            className="flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            Start Crossing · {stake.toLocaleString()} coins
          </button>
        )}

        {phase === 'won' && (
          <p className="text-center text-sm font-bold text-[var(--accent)]">
            Safe escape! Won {cashoutVal.toLocaleString()} coins ({currentMult.toFixed(2)}x)
          </p>
        )}
        {phase === 'crashed' && (
          <p className="text-center text-sm font-bold text-[var(--loss)]">
            Traffic got you on lane {crashLane}! Try again.
          </p>
        )}
      </div>

      {/* Animated Highway Lanes */}
      <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-8">
        <div className="grid min-w-[560px] grid-cols-9 gap-2">
          {/* Sidewalk start */}
          <div
            className={`flex h-64 flex-col items-center justify-between rounded-lg border p-2 ${
              lane === 0 && phase === 'playing'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                : 'border-[var(--line)] bg-[var(--surface-alt)]'
            }`}
          >
            <span className="text-[10px] font-bold text-[var(--ink-muted)]">START</span>
            {lane === 0 ? (
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--amber)] text-slate-950 shadow">
                <Bird className="h-6 w-6" aria-hidden="true" />
              </div>
            ) : (
              <span className="text-xs text-[var(--ink-muted)]">—</span>
            )}
            <span className="font-mono-num text-[11px] font-bold text-[var(--ink-muted)]">1.00x</span>
          </div>

          {mode.mults.map((m, idx) => {
            const laneNum = idx + 1;
            const isHere = lane === laneNum;
            const cleared = lane > laneNum || (isHere && phase === 'won');
            const hit = isHere && phase === 'crashed';
            return (
              <button
                key={laneNum}
                type="button"
                disabled={phase !== 'playing' || laneNum !== lane + 1}
                onClick={hopForward}
                className={`relative flex h-64 flex-col items-center justify-between rounded-lg border border-dashed p-2 transition-all ${
                  hit
                    ? 'border-[var(--loss)] bg-[var(--loss-soft)]'
                    : cleared
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : isHere
                        ? 'border-[var(--amber)] bg-[var(--amber-soft)]'
                        : laneNum === lane + 1 && phase === 'playing'
                          ? 'border-[var(--accent)] bg-[#111827] hover:bg-[#1a2538]'
                          : 'border-[var(--line)] bg-[#0f172a]/70'
                }`}
              >
                <span className="text-[10px] font-semibold text-[var(--ink-muted)]">L{laneNum}</span>

                {hit ? (
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--loss)] text-white shadow">
                    <Car className="h-6 w-6" aria-hidden="true" />
                  </div>
                ) : isHere ? (
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--amber)] text-slate-950 shadow">
                    <Bird className="h-6 w-6" aria-hidden="true" />
                  </div>
                ) : (
                  <Car
                    className={`h-5 w-5 ${
                      cleared ? 'text-[var(--accent)]/40' : 'text-[var(--ink-muted)]/35'
                    }`}
                    aria-hidden="true"
                  />
                )}

                <span
                  className={`font-mono-num text-[11px] font-bold ${
                    cleared || isHere ? 'text-[var(--accent)]' : 'text-slate-300'
                  }`}
                >
                  {m.toFixed(m >= 10 ? 0 : 2)}x
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
