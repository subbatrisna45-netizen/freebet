import { Loader2, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import type { AiOddsQuote, SlipSelection } from '../types';

interface PickSlipPanelProps {
  selections: SlipSelection[];
  stake: number;
  bankroll: number;
  quote: AiOddsQuote | null;
  pricing: boolean;
  pricingError: string;
  onChangeStake: (next: number) => void;
  onRemoveSelection: (marketId: string) => void;
  onClearAll: () => void;
  onRecalculateAi: () => void;
  onPlacePick: () => void;
  onOpenAds?: () => void;
  adFree?: boolean;
  onCloseMobile?: () => void;
}

const PRESET_STAKES = [100, 250, 500, 1000, 2500];

export function PickSlipPanel({
  selections,
  stake,
  bankroll,
  quote,
  pricing,
  pricingError,
  onChangeStake,
  onRemoveSelection,
  onClearAll,
  onRecalculateAi,
  onPlacePick,
  onOpenAds,
  adFree = false,
  onCloseMobile,
}: PickSlipPanelProps) {
  const hasSession = selections.some((s) => s.market === 'session' || (s.minStake ?? 0) >= 100);
  const minStake = hasSession ? 100 : 10;
  const baseCombined =
    selections.length > 0
      ? Math.round(selections.reduce((acc, s) => acc * s.baseOdds, 1) * 100) / 100
      : 0;
  const fallbackWin = Math.round(stake * baseCombined);
  const insufficient = stake > bankroll;
  const belowMin = stake < minStake;
  const sliderMax = Math.max(minStake, Math.min(bankroll, 10000));

  const displayMult = quote ? quote.adjustedMultiplier : baseCombined;
  const displayWin = quote ? quote.potentialWin : fallbackWin;
  const displayProfit = displayWin - stake;
  const delta = quote ? quote.adjustmentDelta : 0;

  return (
    <div className="flex h-full flex-col rounded-xl border border-[var(--line)] bg-[var(--surface)]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3.5">
        <div>
          <h2 className="font-display text-xl font-bold leading-none text-[var(--ink)]">
            Pick Slip
          </h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {selections.length === 0
              ? 'Free play · Virtual coins only'
              : `${selections.length} ${selections.length === 1 ? 'selection' : 'selections · Combo'} · AI-priced`}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {selections.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close pick slip"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {selections.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">
              Tap any odds button to add a pick
            </p>
            <p className="mx-auto mt-1.5 max-w-[240px] text-xs leading-relaxed text-[var(--ink-muted)]">
              Our AI dynamically adjusts your winning amount based on live scores, team records, and how many coins you stake.
            </p>
          </div>
        ) : (
          <>
            {/* Selected picks list */}
            <ul className="divide-y divide-[var(--line)] border-b border-[var(--line)]">
              {selections.map((sel) => (
                <li key={sel.marketId} className="flex items-start justify-between gap-2 py-2.5 first:pt-0">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--ink)]">
                      {sel.pickLabel}
                      <span className="ml-2 font-mono-num font-bold text-[var(--accent)]">
                        {sel.baseOdds.toFixed(2)}x
                      </span>
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                      {sel.awayAbbr} vs {sel.homeAbbr} · {sel.league}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveSelection(sel.marketId)}
                    aria-label={`Remove ${sel.pickLabel}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>

            {/* Stake input + slider */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="stake-input" className="font-semibold text-[var(--ink)]">
                  Your stake (coins)
                </label>
                <span className="font-mono-num text-[var(--ink-muted)]">
                  Balance: {bankroll.toLocaleString()}
                </span>
              </div>

              <div className="relative">
                <input
                  id="stake-input"
                  type="number"
                  min={minStake}
                  max={Math.max(bankroll, minStake)}
                  step={10}
                  value={stake}
                  onChange={(e) => {
                    const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                    onChangeStake(val);
                  }}
                  className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-2 pr-16 text-base font-bold text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[var(--ink-muted)]">
                  coins
                </span>
              </div>

              {hasSession && (
                <p className="text-[11px] font-medium text-[var(--amber)]">
                  Cricket session pick in slip · Minimum stake is 100 coins.
                </p>
              )}

              <input
                type="range"
                aria-label="Adjust virtual coin stake"
                min={minStake}
                max={sliderMax}
                step={10}
                value={Math.min(Math.max(minStake, stake), sliderMax)}
                onChange={(e) => onChangeStake(Number(e.target.value))}
                className="stake-slider h-1.5 w-full cursor-pointer"
              />

              <div className="flex flex-wrap gap-1.5">
                {PRESET_STAKES.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={amt > bankroll}
                    onClick={() => onChangeStake(amt)}
                    className={`font-mono-num min-h-8 flex-1 rounded-md border px-2 py-1 text-xs font-semibold transition-colors disabled:opacity-35 ${
                      stake === amt
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {amt >= 1000 ? `${amt / 1000}K` : amt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onChangeStake(Math.max(10, Math.floor(bankroll / 2)))}
                  className="min-h-8 rounded-md border border-[var(--line)] bg-[var(--surface-alt)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  Half
                </button>
              </div>
            </div>

            {/* AI Payout Adjustment Breakdown */}
            <div className="space-y-3 border-t border-[var(--line)] pt-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--amber)]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {pricing ? 'AI adjusting payout…' : quote ? quote.adjustmentLabel : 'AI dynamic payout'}
                </span>
                <button
                  type="button"
                  disabled={pricing || stake < 10}
                  onClick={onRecalculateAi}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-45"
                >
                  {pricing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Recalculate
                </button>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-[var(--ink-muted)]">
                  <span>Base market line</span>
                  <span className="font-mono-num">
                    {baseCombined.toFixed(2)}x · {fallbackWin.toLocaleString()} coins
                  </span>
                </div>
                <div className="flex items-center justify-between text-[var(--ink-muted)]">
                  <span>AI adjustment</span>
                  <span
                    className={`font-mono-num font-semibold ${
                      delta > 0
                        ? 'text-[var(--accent)]'
                        : delta < 0
                          ? 'text-[var(--loss)]'
                          : 'text-[var(--ink)]'
                    }`}
                  >
                    {quote
                      ? `${delta >= 0 ? '+' : ''}${delta.toLocaleString()} coins`
                      : 'Pending'}
                  </span>
                </div>
                {quote && (
                  <div className="flex items-center justify-between text-[var(--ink-muted)]">
                    <span>Est. win chance · Risk</span>
                    <span className="font-mono-num font-semibold text-[var(--ink)]">
                      {quote.winProbability}% · {quote.riskLevel}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-baseline justify-between border-t border-[var(--line)] pt-2.5">
                <div>
                  <p className="text-xs font-medium text-[var(--ink-muted)]">Total winning amount</p>
                  <p className="font-mono-num text-[11px] text-[var(--accent)]">
                    +{Math.max(0, displayProfit).toLocaleString()} profit ({displayMult.toFixed(2)}x)
                  </p>
                </div>
                <p className="font-display font-mono-num text-3xl font-bold leading-none text-[var(--ink)]">
                  {displayWin.toLocaleString()}
                </p>
              </div>

              {pricingError && (
                <p className="text-xs font-medium text-[var(--loss)]">{pricingError}</p>
              )}

              {quote && !pricing && (
                <div className="space-y-1 rounded-lg bg-[var(--surface-alt)] p-3 text-xs leading-relaxed text-[var(--ink-muted)]">
                  <p className="text-[var(--ink)]">{quote.reason}</p>
                  {quote.stakeTip && <p className="text-[11px]">{quote.stakeTip}</p>}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Footer CTA */}
      {selections.length > 0 && (
        <div className="border-t border-[var(--line)] p-4">
          <button
            type="button"
            disabled={insufficient || belowMin || pricing}
            onClick={onPlacePick}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {insufficient
              ? 'Not enough free coins'
              : belowMin
                ? `Minimum stake is ${minStake} coins`
                : pricing
                  ? 'Calculating AI payout…'
                  : `Lock free pick · Win ${displayWin.toLocaleString()}`}
          </button>
          {insufficient && onOpenAds && (
            <button
              type="button"
              onClick={onOpenAds}
              className="mt-2 min-h-9 w-full rounded-lg border border-[var(--amber)] bg-[var(--amber-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--amber)]"
            >
              {adFree ? 'Claim +500 ad-free bonus coins' : 'Watch an ad to earn +500 free coins'}
            </button>
          )}
          <p className="mt-2 text-center text-[11px] text-[var(--ink-muted)]">
            100% free virtual coins · No real money involved
          </p>
        </div>
      )}
    </div>
  );
}
