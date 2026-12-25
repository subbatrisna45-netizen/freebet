import { useState } from 'react';
import {
  Bird,
  Bomb,
  CircleDollarSign,
  Disc3,
  Dices,
  Fish,
  Layers,
  PlaySquare,
  Rocket,
  Spade,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GameRoundResult } from '../types';
import { ChickenRoadGame } from './games/ChickenRoadGame';
import { CoinFlipGame } from './games/CoinFlipGame';
import { CrashGame } from './games/CrashGame';
import { DiceGame } from './games/DiceGame';
import { FishingGame } from './games/FishingGame';
import { HiLoGame } from './games/HiLoGame';
import { LimboGame } from './games/LimboGame';
import { MinesGame } from './games/MinesGame';
import { PlinkoGame } from './games/PlinkoGame';
import { SpinWheelGame } from './games/SpinWheelGame';

type ArcadeGameId =
  | 'spin'
  | 'chicken'
  | 'mines'
  | 'fishing'
  | 'dice'
  | 'crash'
  | 'plinko'
  | 'coinflip'
  | 'limbo'
  | 'hilo';

interface ArcadeGamesViewProps {
  bankroll: number;
  adFree?: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
  onOpenAds?: () => void;
}

const GAME_TABS: Array<{ id: ArcadeGameId; label: string; icon: typeof Disc3; note: string }> = [
  { id: 'spin', label: 'Spin Wheel', icon: Disc3, note: 'Up to 10x · Daily free' },
  { id: 'chicken', label: 'Chicken Road', icon: Bird, note: '8 lanes · Min 10' },
  { id: 'mines', label: 'Mines', icon: Bomb, note: '5×5 gems · Min 10' },
  { id: 'fishing', label: 'Fishing', icon: Fish, note: 'Cast & reel · Up to 10x' },
  { id: 'dice', label: 'Dice', icon: Dices, note: 'Win chance slider · Min 10' },
  { id: 'crash', label: 'Crash Rocket', icon: Rocket, note: 'Live curve · Auto cash-out' },
  { id: 'plinko', label: 'Plinko Drop', icon: Layers, note: 'Pegboard · Up to 100x' },
  { id: 'coinflip', label: 'Coin Flip', icon: CircleDollarSign, note: 'Heads/Tails · 1.96x' },
  { id: 'limbo', label: 'Limbo Target', icon: TrendingUp, note: '1.10x to 100x · Min 10' },
  { id: 'hilo', label: 'Hi-Lo Cards', icon: Spade, note: 'Stack streaks · Cash out' },
];

export function ArcadeGamesView({ bankroll, adFree = false, onAdjustCoins, onOpenAds }: ArcadeGamesViewProps) {
  const [active, setActive] = useState<ArcadeGameId>('spin');
  const [soundOn, setSoundOn] = useState(true);
  const [recentWins, setRecentWins] = useState<GameRoundResult[]>([]);

  const handleAdjust = (delta: number, result?: GameRoundResult) => {
    onAdjustCoins(delta, result);
    if (result) {
      setRecentWins((prev) => [result, ...prev].slice(0, 10));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[var(--ink)] sm:text-4xl">
            Coin Arcade
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            10 free-to-play games · Minimum bet 10 coins · Shared virtual coin wallet (no real money).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenAds && (
            <button
              type="button"
              onClick={onOpenAds}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--amber)] bg-[var(--amber-soft)] px-3 py-1.5 text-xs font-bold text-[var(--amber)] whitespace-nowrap"
            >
              <PlaySquare className="h-3.5 w-3.5" aria-hidden="true" />
              {adFree ? 'Bonus +500 (No ads)' : 'Watch ad +500'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSoundOn((s) => !s)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
          >
            {soundOn ? (
              <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
            )}
            {soundOn ? 'Sound on' : 'Muted'}
          </button>
        </div>
      </div>

      {/* 10-game selector grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
        {GAME_TABS.map((g) => {
          const Icon = g.icon;
          const isActive = active === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setActive(g.id)}
              className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                isActive
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--ink-muted)]/50'
              }`}
            >
              <Icon
                className={`h-5 w-5 ${isActive ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'}`}
                aria-hidden="true"
              />
              <span className="mt-2 text-sm font-bold text-[var(--ink)]">{g.label}</span>
              <span className="text-[11px] text-[var(--ink-muted)]">{g.note}</span>
            </button>
          );
        })}
      </div>

      {/* Active game stage */}
      <div>
        {active === 'spin' ? (
          <SpinWheelGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'mines' ? (
          <MinesGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'dice' ? (
          <DiceGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'chicken' ? (
          <ChickenRoadGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'fishing' ? (
          <FishingGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'plinko' ? (
          <PlinkoGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'coinflip' ? (
          <CoinFlipGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'limbo' ? (
          <LimboGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : active === 'hilo' ? (
          <HiLoGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        ) : (
          <CrashGame bankroll={bankroll} soundOn={soundOn} onAdjustCoins={handleAdjust} />
        )}
      </div>

      {/* Recent arcade activity */}
      {recentWins.length > 0 && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Recent rounds</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {recentWins.map((r, i) => (
              <div
                key={i}
                className="flex items-center gap-2 rounded-lg bg-[var(--surface-alt)] px-3 py-1.5 text-xs"
              >
                <span className="font-semibold text-[var(--ink)]">{r.game}</span>
                <span
                  className={`font-mono-num font-bold ${
                    r.won ? 'text-[var(--accent)]' : 'text-[var(--loss)]'
                  }`}
                >
                  {r.won ? `+${r.payout.toLocaleString()} (${r.multiplier.toFixed(2)}x)` : `-${r.stake.toLocaleString()}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
