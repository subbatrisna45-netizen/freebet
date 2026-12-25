import { useState } from 'react';
import type { GameRoundResult } from '../../types';
import { playArcadeSound } from '../../utils/arcadeSound';

interface CoinFlipGameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

const PRESETS = [10, 50, 100, 250, 500];

export function CoinFlipGame({ bankroll, soundOn, onAdjustCoins }: CoinFlipGameProps) {
  const [stake, setStake] = useState(50);
  const [side, setSide] = useState<'heads' | 'tails'>('heads');
  const [flipping, setFlipping] = useState(false);
  const [resultSide, setResultSide] = useState<'heads' | 'tails'>('heads');
  const [status, setStatus] = useState('');
  const [streak, setStreak] = useState(0);
  const [history, setHistory] = useState<Array<'H' | 'T'>>([]);

  const flip = () => {
    if (flipping || stake < 10 || stake > bankroll) return;
    setFlipping(true);
    setStatus('');
    onAdjustCoins(-stake);
    playArcadeSound('tick', soundOn);

    const outcome: 'heads' | 'tails' = Math.random() < 0.5 ? 'heads' : 'tails';
    window.setTimeout(() => {
      setResultSide(outcome);
      const code: 'H' | 'T' = outcome === 'heads' ? 'H' : 'T';
      setHistory((prev) => [code, ...prev].slice(0, 12));
      const won = outcome === side;
      if (won) {
        const mult = 1.96;
        const payout = Math.round(stake * mult);
        setStreak((s) => s + 1);
        setStatus(`It landed ${outcome.toUpperCase()}! Won +${payout.toLocaleString()} coins (1.96x)`);
        playArcadeSound('win', soundOn);
        onAdjustCoins(payout, { game: 'Coin Flip', stake, payout, multiplier: mult, won: true });
      } else {
        setStreak(0);
        setStatus(`It landed ${outcome.toUpperCase()}. Lost ${stake.toLocaleString()} coins.`);
        playArcadeSound('lose', soundOn);
        onAdjustCoins(0, { game: 'Coin Flip', stake, payout: 0, multiplier: 0, won: false });
      }
      setFlipping(false);
    }, 650);
  };

  return (
    <div className="grid grid-cols-1 gap-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Coin Flip</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Pick Heads or Tails for a clean 1.96x payout · Min bet 10 coins.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="flip-stake" className="font-semibold text-[var(--ink)]">
              Stake (min 10)
            </label>
            <span className="font-mono-num text-[var(--ink-muted)]">
              Balance: {bankroll.toLocaleString()}
            </span>
          </div>
          <input
            id="flip-stake"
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

        <div className="grid grid-cols-2 gap-2">
          {(['heads', 'tails'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              disabled={flipping}
              onClick={() => setSide(opt)}
              className={`min-h-12 rounded-lg border text-sm font-bold capitalize transition-colors ${
                side === opt
                  ? 'border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--amber)]'
                  : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink)]'
              }`}
            >
              {opt} (1.96x)
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={flipping || stake < 10 || stake > bankroll}
          onClick={flip}
          className="min-h-12 w-full rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          {flipping ? 'Flipping…' : stake < 10 ? 'Min bet is 10 coins' : `Flip coin (${stake})`}
        </button>

        {streak > 0 && (
          <p className="text-center text-xs font-semibold text-[var(--accent)]">
            Win streak: {streak} in a row
          </p>
        )}
      </div>

      <div className="flex flex-col items-center justify-center gap-5 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] p-8 lg:col-span-7">
        <div
          className={`flex h-36 w-36 items-center justify-center rounded-full border-4 border-[var(--amber)] bg-gradient-to-br from-[#fbbf24] to-[#b45309] text-3xl font-black text-[#1c1305] shadow-lg transition-transform duration-500 ${
            flipping ? 'animate-spin' : ''
          }`}
        >
          {resultSide === 'heads' ? 'H' : 'T'}
        </div>
        <p className="text-center text-sm font-semibold text-[var(--ink)]">
          {status || 'Choose Heads or Tails and flip'}
        </p>
        {history.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5">
            {history.map((h, i) => (
              <span
                key={i}
                className={`font-mono-num inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                  h === 'H' ? 'bg-[var(--amber-soft)] text-[var(--amber)]' : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                }`}
              >
                {h}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
