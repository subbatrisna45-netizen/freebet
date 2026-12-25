import { useState } from 'react';
import { Bomb, Gem, Shuffle } from 'lucide-react';
import type { GameRoundResult } from '../../types';
import { arcadeSfx } from '../../utils/arcadeSound';

interface GameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

const GRID = 25;

function calcMinesMultiplier(mines: number, revealedCount: number): number {
  if (revealedCount <= 0) return 1;
  let prob = 1;
  for (let i = 0; i < revealedCount; i++) {
    prob *= (GRID - mines - i) / (GRID - i);
  }
  const mult = (0.97 / Math.max(prob, 0.0001));
  return Math.max(1.02, Math.round(mult * 100) / 100);
}

export function MinesGame({ bankroll, soundOn, onAdjustCoins }: GameProps) {
  const [stake, setStake] = useState(250);
  const [mineCount, setMineCount] = useState(5);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'won' | 'busted'>('idle');
  const [minePositions, setMinePositions] = useState<Set<number>>(new Set());
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [hitMine, setHitMine] = useState<number | null>(null);
  const [lockedStake, setLockedStake] = useState(0);

  const currentMult = calcMinesMultiplier(mineCount, revealed.size);
  const nextMult = calcMinesMultiplier(mineCount, revealed.size + 1);
  const cashoutValue = Math.round(lockedStake * currentMult);

  function startRound() {
    if (stake < 10 || stake > bankroll) return;
    const mines = new Set<number>();
    while (mines.size < mineCount) {
      mines.add(Math.floor(Math.random() * GRID));
    }
    onAdjustCoins(-stake);
    setLockedStake(stake);
    setMinePositions(mines);
    setRevealed(new Set());
    setHitMine(null);
    setPhase('playing');
    arcadeSfx.tick(soundOn);
  }

  function pickTile(idx: number) {
    if (phase !== 'playing' || revealed.has(idx)) return;
    if (minePositions.has(idx)) {
      setHitMine(idx);
      setRevealed((prev) => new Set([...prev, idx]));
      setPhase('busted');
      arcadeSfx.boom(soundOn);
      onAdjustCoins(0, {
        game: 'Mines',
        stake: lockedStake,
        payout: 0,
        multiplier: 0,
        won: false,
      });
      return;
    }
    const nextRevealed = new Set([...revealed, idx]);
    setRevealed(nextRevealed);
    arcadeSfx.gem(soundOn, nextRevealed.size);
    if (nextRevealed.size >= GRID - mineCount) {
      const m = calcMinesMultiplier(mineCount, nextRevealed.size);
      const payout = Math.round(lockedStake * m);
      setPhase('won');
      onAdjustCoins(payout, {
        game: 'Mines',
        stake: lockedStake,
        payout,
        multiplier: m,
        won: true,
      });
      arcadeSfx.win(soundOn);
    }
  }

  function pickRandom() {
    if (phase !== 'playing') return;
    const hidden = Array.from({ length: GRID }, (_, i) => i).filter((i) => !revealed.has(i));
    if (hidden.length === 0) return;
    pickTile(hidden[Math.floor(Math.random() * hidden.length)]);
  }

  function cashOut() {
    if (phase !== 'playing' || revealed.size === 0) return;
    const payout = Math.round(lockedStake * currentMult);
    setPhase('won');
    onAdjustCoins(payout, {
      game: 'Mines',
      stake: lockedStake,
      payout,
      multiplier: currentMult,
      won: true,
    });
    arcadeSfx.win(soundOn);
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Controls */}
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Mines</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Reveal emerald gems to multiply your virtual coins. Avoid the bombs and cash out anytime!
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="mines-stake" className="font-semibold text-[var(--ink)]">Stake (coins)</label>
            <span className="font-mono-num text-[var(--ink-muted)]">Bal: {bankroll.toLocaleString()}</span>
          </div>
          <input
            id="mines-stake"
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
                className="font-mono-num min-h-8 flex-1 rounded-md border border-[var(--line)] bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-35"
              >
                {amt >= 1000 ? `${amt / 1000}K` : amt}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="mines-count" className="font-semibold text-[var(--ink)]">Bombs on board</label>
            <span className="font-mono-num font-bold text-[var(--amber)]">{mineCount} mines</span>
          </div>
          <input
            id="mines-count"
            type="range"
            min={1}
            max={15}
            value={mineCount}
            disabled={phase === 'playing'}
            onChange={(e) => setMineCount(Number(e.target.value))}
            className="stake-slider h-1.5 w-full cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)]">
            <span>Safer (1)</span>
            <span>Balanced (5)</span>
            <span>Extreme (15)</span>
          </div>
        </div>

        {phase === 'playing' ? (
          <div className="space-y-2">
            <div className="flex justify-between rounded-lg bg-[var(--surface-alt)] p-3 text-xs">
              <div>
                <p className="text-[var(--ink-muted)]">Current</p>
                <p className="font-mono-num text-base font-bold text-[var(--accent)]">
                  {currentMult.toFixed(2)}x
                </p>
              </div>
              <div className="text-right">
                <p className="text-[var(--ink-muted)]">Next gem</p>
                <p className="font-mono-num text-base font-bold text-[var(--ink)]">
                  {nextMult.toFixed(2)}x
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={revealed.size === 0}
              onClick={cashOut}
              className="flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--amber)] px-4 text-sm font-bold text-slate-950 hover:opacity-90 disabled:opacity-45"
            >
              {revealed.size === 0
                ? 'Pick a tile first'
                : `Cash Out · ${cashoutValue.toLocaleString()} coins`}
            </button>

            <button
              type="button"
              onClick={pickRandom}
              className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              Auto-pick random tile
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={stake < 10 || stake > bankroll}
            onClick={startRound}
            className="flex min-h-12 w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            Start Game · {stake.toLocaleString()} coins
          </button>
        )}

        {phase === 'won' && (
          <p className="text-center text-sm font-bold text-[var(--accent)]">
            Cashed out +{cashoutValue.toLocaleString()} coins ({currentMult.toFixed(2)}x)!
          </p>
        )}
        {phase === 'busted' && (
          <p className="text-center text-sm font-bold text-[var(--loss)]">
            Hit a bomb! Try a new board.
          </p>
        )}
      </div>

      {/* 5x5 Board */}
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-6 lg:col-span-8">
        <div className="mx-auto grid max-w-[440px] grid-cols-5 gap-2 sm:gap-2.5">
          {Array.from({ length: GRID }, (_, i) => {
            const isRevealed = revealed.has(i);
            const isMine = minePositions.has(i);
            const showEnd = phase === 'won' || phase === 'busted';
            const showMine = isMine && (showEnd || hitMine === i);
            const showGem = (isRevealed && !isMine) || (showEnd && !isMine && !isRevealed);

            return (
              <button
                key={i}
                type="button"
                disabled={phase !== 'playing' || isRevealed}
                onClick={() => pickTile(i)}
                aria-label={`Tile ${i + 1}`}
                className={`flex aspect-square items-center justify-center rounded-lg border transition-all active:scale-95 ${
                  showMine
                    ? hitMine === i
                      ? 'border-[var(--loss)] bg-[var(--loss-soft)] text-[var(--loss)]'
                      : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--loss)] opacity-75'
                    : showGem
                      ? isRevealed
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--accent)] opacity-55'
                      : 'border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/50'
                }`}
              >
                {showMine ? (
                  <Bomb className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
                ) : showGem ? (
                  <Gem className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
