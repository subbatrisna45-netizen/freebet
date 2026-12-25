import { useState } from 'react';
import type { GameRoundResult } from '../../types';
import { playArcadeSound } from '../../utils/arcadeSound';

interface HiLoGameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
const PRESETS = [10, 50, 100, 250, 500];

function drawCard() {
  const value = Math.floor(Math.random() * 13) + 1; // 1..13
  const suit = SUITS[Math.floor(Math.random() * 4)];
  return { value, rank: RANKS[value - 1], suit, isRed: suit === '♥' || suit === '♦' };
}

export function HiLoGame({ bankroll, soundOn, onAdjustCoins }: HiLoGameProps) {
  const [stake, setStake] = useState(50);
  const [playing, setPlaying] = useState(false);
  const [activeStake, setActiveStake] = useState(50);
  const [card, setCard] = useState(() => drawCard());
  const [multiplier, setMultiplier] = useState(1);
  const [hits, setHits] = useState(0);
  const [status, setStatus] = useState('');

  const higherProb = Math.max(1, 13 - card.value) / 13;
  const lowerProb = Math.max(1, card.value - 1) / 13;
  const higherFactor = Math.min(8, Math.max(1.08, Math.round((0.96 / higherProb) * 100) / 100));
  const lowerFactor = Math.min(8, Math.max(1.08, Math.round((0.96 / lowerProb) * 100) / 100));

  const startRound = () => {
    if (playing || stake < 10 || stake > bankroll) return;
    onAdjustCoins(-stake);
    setActiveStake(stake);
    setPlaying(true);
    setMultiplier(1);
    setHits(0);
    setCard(drawCard());
    setStatus('Predict whether the next card is Higher or Lower.');
    playArcadeSound('tick', soundOn);
  };

  const guess = (dir: 'higher' | 'lower') => {
    if (!playing) return;
    const next = drawCard();
    const correct =
      dir === 'higher' ? next.value >= card.value : next.value <= card.value;
    const factor = dir === 'higher' ? higherFactor : lowerFactor;
    setCard(next);

    if (correct) {
      const nextMult = Math.round(multiplier * factor * 100) / 100;
      setMultiplier(nextMult);
      setHits((h) => h + 1);
      setStatus(`Correct! ${next.rank}${next.suit} — Current payout: ${Math.round(activeStake * nextMult).toLocaleString()} coins (${nextMult.toFixed(2)}x)`);
      playArcadeSound('gem', soundOn);
    } else {
      setPlaying(false);
      setStatus(`Drew ${next.rank}${next.suit}. Round ended — lost ${activeStake.toLocaleString()} coins.`);
      playArcadeSound('lose', soundOn);
      onAdjustCoins(0, { game: 'Hi-Lo Cards', stake: activeStake, payout: 0, multiplier: 0, won: false });
    }
  };

  const cashOut = () => {
    if (!playing || hits === 0) return;
    const payout = Math.round(activeStake * multiplier);
    setPlaying(false);
    setStatus(`Cashed out +${payout.toLocaleString()} coins (${multiplier.toFixed(2)}x)!`);
    playArcadeSound('win', soundOn);
    onAdjustCoins(payout, { game: 'Hi-Lo Cards', stake: activeStake, payout, multiplier, won: true });
  };

  return (
    <div className="grid grid-cols-1 gap-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Hi-Lo Cards</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Predict Higher or Lower to stack multipliers · Cash out anytime · Min bet 10 coins.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="hilo-stake" className="font-semibold text-[var(--ink)]">
              Stake (min 10)
            </label>
            <span className="font-mono-num text-[var(--ink-muted)]">
              Balance: {bankroll.toLocaleString()}
            </span>
          </div>
          <input
            id="hilo-stake"
            type="number"
            disabled={playing}
            min={10}
            max={Math.max(10, bankroll)}
            step={10}
            value={stake}
            onChange={(e) => setStake(Math.max(0, Math.round(Number(e.target.value) || 0)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
          />
          <div className="grid grid-cols-5 gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                disabled={playing}
                onClick={() => setStake(p)}
                className={`font-mono-num min-h-8 rounded-md border text-xs font-semibold disabled:opacity-40 ${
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

        {!playing ? (
          <button
            type="button"
            disabled={stake < 10 || stake > bankroll}
            onClick={startRound}
            className="min-h-12 w-full rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            {stake < 10 ? 'Min bet is 10 coins' : `Deal card (${stake})`}
          </button>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => guess('higher')}
                className="min-h-12 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 text-xs font-bold text-[var(--accent)]"
              >
                Higher or Same ({higherFactor.toFixed(2)}x)
              </button>
              <button
                type="button"
                onClick={() => guess('lower')}
                className="min-h-12 rounded-lg border border-[var(--amber)] bg-[var(--amber-soft)] px-3 text-xs font-bold text-[var(--amber)]"
              >
                Lower or Same ({lowerFactor.toFixed(2)}x)
              </button>
            </div>
            <button
              type="button"
              disabled={hits === 0}
              onClick={cashOut}
              className="min-h-11 w-full rounded-lg bg-[var(--amber)] px-4 text-sm font-bold text-[#1a1305] disabled:opacity-40"
            >
              {hits === 0
                ? 'Make a pick to unlock Cash Out'
                : `Cash out ${Math.round(activeStake * multiplier).toLocaleString()} coins (${multiplier.toFixed(2)}x)`}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] p-8 lg:col-span-7">
        <div className="flex h-44 w-32 flex-col items-center justify-center rounded-xl border-2 border-[var(--line)] bg-white shadow-lg">
          <span className={`font-display text-5xl font-bold leading-none ${card.isRed ? 'text-red-600' : 'text-slate-900'}`}>
            {card.rank}
          </span>
          <span className={`mt-1 text-3xl ${card.isRed ? 'text-red-600' : 'text-slate-900'}`}>
            {card.suit}
          </span>
        </div>
        <p className="text-center text-xs font-medium text-[var(--ink)]">
          {status || 'Deal a card to start your streak'}
        </p>
      </div>
    </div>
  );
}
