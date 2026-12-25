import { useState } from 'react';
import { Dices } from 'lucide-react';
import type { GameRoundResult } from '../../types';
import { arcadeSfx } from '../../utils/arcadeSound';

interface GameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

export function DiceGame({ bankroll, soundOn, onAdjustCoins }: GameProps) {
  const [stake, setStake] = useState(250);
  const [target, setTarget] = useState(50);
  const [mode, setMode] = useState<'under' | 'over'>('under');
  const [lastRoll, setLastRoll] = useState<number | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [history, setHistory] = useState<Array<{ roll: number; won: boolean }>>([]);
  const [streak, setStreak] = useState(0);

  const winChance = mode === 'under' ? target : 100 - target;
  const multiplier = Math.round((98 / Math.max(winChance, 1)) * 100) / 100;
  const potentialWin = Math.round(stake * multiplier);

  function rollDice() {
    if (stake < 10 || stake > bankroll) return;
    const roll = Math.round(Math.random() * 10000) / 100; // 0.00 - 100.00
    const won = mode === 'under' ? roll < target : roll > target;
    setLastRoll(roll);
    setLastWon(won);
    setHistory((prev) => [{ roll, won }, ...prev].slice(0, 12));

    if (won) {
      const payout = Math.round(stake * multiplier);
      onAdjustCoins(payout - stake, {
        game: 'Dice',
        stake,
        payout,
        multiplier,
        won: true,
      });
      setStreak((s) => s + 1);
      arcadeSfx.win(soundOn);
    } else {
      onAdjustCoins(-stake, {
        game: 'Dice',
        stake,
        payout: 0,
        multiplier: 0,
        won: false,
      });
      setStreak(0);
      arcadeSfx.lose(soundOn);
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">High / Low Dice</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Slide the target bar to balance your win chance and multiplier, then roll!
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="dice-stake" className="font-semibold text-[var(--ink)]">Stake (coins)</label>
            <span className="font-mono-num text-[var(--ink-muted)]">Bal: {bankroll.toLocaleString()}</span>
          </div>
          <input
            id="dice-stake"
            type="number"
            min={10}
            max={Math.max(10, bankroll)}
            value={stake}
            onChange={(e) => setStake(Math.max(0, Math.round(Number(e.target.value) || 0)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)]"
          />
          <div className="flex gap-1.5">
            {[50, 100, 250, 500, 1000].map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={amt > bankroll}
                onClick={() => setStake(amt)}
                className="font-mono-num min-h-8 flex-1 rounded-md border border-[var(--line)] bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink-muted)] disabled:opacity-35"
              >
                {amt >= 1000 ? `${amt / 1000}K` : amt}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
          <button
            type="button"
            onClick={() => setMode('under')}
            className={`min-h-9 rounded-md text-xs font-semibold ${
              mode === 'under' ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            Roll Under {target}
          </button>
          <button
            type="button"
            onClick={() => setMode('over')}
            className={`min-h-9 rounded-md text-xs font-semibold ${
              mode === 'over' ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            Roll Over {target}
          </button>
        </div>

        <button
          type="button"
          disabled={stake < 10 || stake > bankroll}
          onClick={rollDice}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          <Dices className="h-4 w-4" aria-hidden="true" />
          Roll Dice · Win {potentialWin.toLocaleString()}
        </button>
      </div>

      <div className="space-y-6 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6 lg:col-span-8">
        {/* Big result display */}
        <div className="text-center">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">
            {streak > 1 ? `Win streak: ${streak}` : 'Last roll'}
          </p>
          <p
            className={`font-display font-mono-num mt-1 text-6xl font-bold leading-none ${
              lastWon === null
                ? 'text-[var(--ink)]'
                : lastWon
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--loss)]'
            }`}
          >
            {lastRoll !== null ? lastRoll.toFixed(2) : '50.00'}
          </p>
          <p className="mt-2 text-xs text-[var(--ink-muted)]">
            {lastWon === null
              ? 'Set your target slider and press Roll Dice'
              : lastWon
                ? `Winner! +${Math.round(stake * (multiplier - 1)).toLocaleString()} net coins`
                : 'Missed the target zone — roll again'}
          </p>
        </div>

        {/* Visual track bar */}
        <div className="space-y-2 pt-2">
          <div className="relative h-8 w-full overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--loss-soft)]">
            <div
              className="h-full bg-[var(--accent-soft)] transition-all duration-150"
              style={
                mode === 'under'
                  ? { width: `${target}%` }
                  : { marginLeft: `${target}%`, width: `${100 - target}%` }
              }
            />
            <div
              className="absolute inset-y-0 w-0.5 bg-[var(--ink)]"
              style={{ left: `${target}%` }}
            />
            {lastRoll !== null && (
              <div
                className={`font-mono-num absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10px] font-bold text-white shadow ${
                  lastWon ? 'bg-[var(--accent)]' : 'bg-[var(--loss)]'
                }`}
                style={{ left: `${Math.max(4, Math.min(96, lastRoll))}%` }}
              >
                {lastRoll.toFixed(0)}
              </div>
            )}
          </div>
          <input
            type="range"
            aria-label="Dice target threshold"
            min={5}
            max={95}
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
            className="stake-slider h-2 w-full cursor-pointer"
          />
        </div>

        {/* Live math bar */}
        <div className="grid grid-cols-3 gap-3 rounded-lg bg-[var(--surface-alt)] p-4 text-center">
          <div>
            <p className="text-[11px] text-[var(--ink-muted)]">Multiplier</p>
            <p className="font-mono-num mt-0.5 text-lg font-bold text-[var(--amber)]">
              {multiplier.toFixed(2)}x
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--ink-muted)]">Win chance</p>
            <p className="font-mono-num mt-0.5 text-lg font-bold text-[var(--ink)]">
              {winChance}%
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--ink-muted)]">Payout</p>
            <p className="font-mono-num mt-0.5 text-lg font-bold text-[var(--accent)]">
              {potentialWin.toLocaleString()}
            </p>
          </div>
        </div>

        {history.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {history.map((h, i) => (
              <span
                key={i}
                className={`font-mono-num rounded-md px-2 py-0.5 text-xs font-bold ${
                  h.won ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--loss-soft)] text-[var(--loss)]'
                }`}
              >
                {h.roll.toFixed(1)}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
