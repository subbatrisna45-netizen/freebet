import { useState } from 'react';
import type { GameRoundResult } from '../../types';
import { playArcadeSound } from '../../utils/arcadeSound';

interface LimboGameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

const PRESETS = [10, 50, 100, 250, 500];

export function LimboGame({ bankroll, soundOn, onAdjustCoins }: LimboGameProps) {
  const [stake, setStake] = useState(50);
  const [target, setTarget] = useState(2.5);
  const [rolling, setRolling] = useState(false);
  const [rolledValue, setRolledValue] = useState<number | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [history, setHistory] = useState<Array<{ val: number; won: boolean }>>([]);

  const winChance = Math.min(90, Math.max(0.9, Math.round((96 / target) * 100) / 100));

  const play = () => {
    if (rolling || stake < 10 || stake > bankroll || target < 1.1) return;
    setRolling(true);
    setLastWon(null);
    onAdjustCoins(-stake);
    playArcadeSound('tick', soundOn);

    // Fair heavy-tail multiplier roll (~4% house edge)
    const u = Math.max(0.0001, Math.random());
    const result = Math.min(100, Math.max(1.0, Math.floor((0.96 / u) * 100) / 100));

    window.setTimeout(() => {
      setRolledValue(result);
      const won = result >= target;
      setLastWon(won);
      setHistory((prev) => [{ val: result, won }, ...prev].slice(0, 10));
      if (won) {
        const payout = Math.round(stake * target);
        playArcadeSound('win', soundOn);
        onAdjustCoins(payout, { game: 'Limbo', stake, payout, multiplier: target, won: true });
      } else {
        playArcadeSound('lose', soundOn);
        onAdjustCoins(0, { game: 'Limbo', stake, payout: 0, multiplier: 0, won: false });
      }
      setRolling(false);
    }, 320);
  };

  return (
    <div className="grid grid-cols-1 gap-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Limbo Target</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Set any target multiplier from 1.10x to 100x · Min bet 10 coins.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="limbo-stake" className="font-semibold text-[var(--ink)]">
              Stake (min 10)
            </label>
            <span className="font-mono-num text-[var(--ink-muted)]">
              Balance: {bankroll.toLocaleString()}
            </span>
          </div>
          <input
            id="limbo-stake"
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

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="limbo-target" className="font-semibold text-[var(--ink)]">
              Target multiplier
            </label>
            <span className="font-mono-num text-[var(--amber)]">{winChance.toFixed(1)}% win chance</span>
          </div>
          <input
            id="limbo-target"
            type="number"
            min={1.1}
            max={100}
            step={0.1}
            value={target}
            onChange={(e) => setTarget(Math.min(100, Math.max(1.1, Number(e.target.value) || 1.1)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="grid grid-cols-4 gap-1.5">
            {[1.5, 2, 5, 10].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTarget(t)}
                className="font-mono-num min-h-8 rounded-md border border-[var(--line)] bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {t}x
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={rolling || stake < 10 || stake > bankroll}
          onClick={play}
          className="min-h-12 w-full rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          {rolling ? 'Rolling…' : stake < 10 ? 'Min bet is 10 coins' : `Play for ${Math.round(stake * target).toLocaleString()}`}
        </button>
      </div>

      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] p-8 lg:col-span-7">
        <p className="text-xs font-semibold text-[var(--ink-muted)]">Result multiplier</p>
        <p
          className={`font-display font-mono-num text-6xl font-bold leading-none ${
            lastWon === true
              ? 'text-[var(--accent)]'
              : lastWon === false
                ? 'text-[var(--loss)]'
                : 'text-[var(--ink)]'
          }`}
        >
          {rolling ? '…' : rolledValue !== null ? `${rolledValue.toFixed(2)}x` : `${target.toFixed(2)}x`}
        </p>
        <p className="text-xs text-[var(--ink-muted)]">
          {lastWon === true
            ? `Target ${target.toFixed(2)}x cleared! Won +${Math.round(stake * target).toLocaleString()} coins.`
            : lastWon === false
              ? `Missed target ${target.toFixed(2)}x.`
              : `Roll ${target.toFixed(2)}x or higher to win ${Math.round(stake * target).toLocaleString()} coins.`}
        </p>
        {history.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5 pt-2">
            {history.map((h, i) => (
              <span
                key={i}
                className={`font-mono-num rounded-md px-2 py-1 text-xs font-bold ${
                  h.won
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'bg-[var(--loss-soft)] text-[var(--loss)]'
                }`}
              >
                {h.val.toFixed(2)}x
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
