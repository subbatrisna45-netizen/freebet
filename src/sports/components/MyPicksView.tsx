import { useState } from 'react';
import { CheckCircle2, Loader2, Sparkles, XCircle } from 'lucide-react';
import type { CashoutOffer, LiveMatchItem, SavedPickRecord } from '../types';

interface MyPicksViewProps {
  picks: SavedPickRecord[];
  liveMatchesById: Map<string, LiveMatchItem>;
  bankroll: number;
  onCashOut: (pickId: string, coins: number) => void;
  onGoToScores: () => void;
}

export function MyPicksView({
  picks,
  liveMatchesById,
  bankroll,
  onCashOut,
  onGoToScores,
}: MyPicksViewProps) {
  const [filter, setFilter] = useState<'all' | 'open' | 'settled'>('all');
  const [offers, setOffers] = useState<Record<string, CashoutOffer>>({});
  const [loadingOfferId, setLoadingOfferId] = useState<string | null>(null);
  const [offerError, setOfferError] = useState<Record<string, string>>({});

  const openPicks = picks.filter((p) => p.status === 'open');
  const settledPicks = picks.filter((p) => p.status !== 'open');
  const wonCount = settledPicks.filter((p) => p.status === 'won' || p.status === 'cashed_out').length;
  const totalReturned = settledPicks.reduce((s, p) => s + (p.payoutCoins ?? 0), 0);
  const totalStakedSettled = settledPicks.reduce((s, p) => s + p.stake, 0);
  const netProfit = totalReturned - totalStakedSettled;

  const visible =
    filter === 'open' ? openPicks : filter === 'settled' ? settledPicks : picks;

  async function requestCashoutOffer(pick: SavedPickRecord) {
    setLoadingOfferId(pick.id);
    setOfferError((prev) => ({ ...prev, [pick.id]: '' }));
    try {
      const enriched = pick.selections.map((s) => {
        const live = liveMatchesById.get(s.matchId);
        return {
          ...s,
          state: live?.state ?? s.state,
          statusText: live?.statusText ?? s.statusText,
          homeScore: live?.home.score ?? s.homeScore,
          awayScore: live?.away.score ?? s.awayScore,
        };
      });
      const res = await fetch('/api/sports/ai-cashout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stake: pick.stake,
          potentialWin: pick.potentialWin,
          selections: enriched,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOfferError((prev) => ({ ...prev, [pick.id]: data.error || 'Could not price cash out.' }));
        return;
      }
      setOffers((prev) => ({ ...prev, [pick.id]: data as CashoutOffer }));
    } catch {
      setOfferError((prev) => ({ ...prev, [pick.id]: 'Network error calculating cash out.' }));
    } finally {
      setLoadingOfferId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[var(--ink)] sm:text-4xl">
            My Predictions
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Open slips settle automatically from real final scores, or cash out anytime at an AI-adjusted value.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
          {(['all', 'open', 'settled'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`min-h-9 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-[var(--surface)] text-[var(--ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {tab === 'all'
                ? `All (${picks.length})`
                : tab === 'open'
                  ? `Open (${openPicks.length})`
                  : `Settled (${settledPicks.length})`}
            </button>
          ))}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Virtual balance</p>
          <p className="font-display font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
            {bankroll.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Open slips</p>
          <p className="font-display font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
            {openPicks.length}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Win / cash-out</p>
          <p className="font-display font-mono-num mt-1 text-2xl font-bold text-[var(--ink)]">
            {settledPicks.length > 0 ? `${Math.round((wonCount / settledPicks.length) * 100)}%` : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Net coins</p>
          <p
            className={`font-display font-mono-num mt-1 text-2xl font-bold ${
              netProfit > 0 ? 'text-[var(--accent)]' : netProfit < 0 ? 'text-[var(--loss)]' : 'text-[var(--ink)]'
            }`}
          >
            {netProfit > 0 ? `+${netProfit.toLocaleString()}` : netProfit.toLocaleString()}
          </p>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center">
          <p className="text-base font-semibold text-[var(--ink)]">No predictions here yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--ink-muted)]">
            Browse live and upcoming matches across all sports, pick a team, and watch the AI calculate your winning coins.
          </p>
          <button
            type="button"
            onClick={onGoToScores}
            className="mt-5 min-h-10 rounded-lg bg-[var(--accent)] px-5 py-2 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
          >
            Explore live scores
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((pick) => {
            const offer = offers[pick.id];
            const statusLabel =
              pick.status === 'won'
                ? 'Won'
                : pick.status === 'lost'
                  ? 'Lost'
                  : pick.status === 'pushed'
                    ? 'Refunded'
                    : pick.status === 'cashed_out'
                      ? 'Cashed out'
                      : 'Open';

            return (
              <article
                key={pick.id}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          pick.status === 'won' || pick.status === 'cashed_out'
                            ? 'text-[var(--accent)]'
                            : pick.status === 'lost'
                              ? 'text-[var(--loss)]'
                              : 'text-[var(--amber)]'
                        }`}
                      >
                        {pick.status === 'won' && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        {pick.status === 'lost' && <XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                        {statusLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {new Date(pick.placedAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{pick.adjustmentLabel}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-mono-num text-xs text-[var(--ink-muted)]">
                      Stake {pick.stake.toLocaleString()} · {pick.adjustedMultiplier.toFixed(2)}x
                    </p>
                    <p className="font-display font-mono-num text-xl font-bold text-[var(--ink)]">
                      {pick.status === 'open'
                        ? `To win ${pick.potentialWin.toLocaleString()}`
                        : `Returned ${(pick.payoutCoins ?? 0).toLocaleString()}`}
                    </p>
                  </div>
                </div>

                <ul className="mt-3 space-y-2">
                  {pick.selections.map((sel) => {
                    const live = liveMatchesById.get(sel.matchId);
                    const scoreStr = live
                      ? `${live.away.score} – ${live.home.score} (${live.statusText})`
                      : `${sel.awayScore} – ${sel.homeScore}`;
                    return (
                      <li
                        key={sel.marketId}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <div>
                          <span className="font-semibold text-[var(--ink)]">{sel.pickLabel}</span>
                          <span className="ml-2 text-xs text-[var(--ink-muted)]">
                            {sel.awayAbbr} vs {sel.homeAbbr} · {sel.league}
                          </span>
                        </div>
                        <span className="font-mono-num text-xs text-[var(--ink-muted)]">
                          {scoreStr}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                {pick.aiReason && (
                  <p className="mt-3 text-xs leading-relaxed text-[var(--ink-muted)]">
                    AI note: {pick.aiReason}
                  </p>
                )}

                {pick.status === 'open' && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
                    {offer ? (
                      <>
                        <div className="text-xs">
                          <span className="font-semibold text-[var(--amber)]">
                            AI Cash Out: {offer.cashoutCoins.toLocaleString()} coins ({offer.verdict})
                          </span>
                          <p className="mt-0.5 text-[var(--ink-muted)]">{offer.reason}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onCashOut(pick.id, offer.cashoutCoins)}
                          className="min-h-9 rounded-lg bg-[var(--amber)] px-4 py-1.5 text-xs font-bold text-slate-950 transition-opacity hover:opacity-90 whitespace-nowrap"
                        >
                          Accept {offer.cashoutCoins.toLocaleString()} coins
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-xs text-[var(--ink-muted)]">
                          {offerError[pick.id] ? (
                            <span className="text-[var(--loss)]">{offerError[pick.id]}</span>
                          ) : (
                            'Want to lock in coins early?'
                          )}
                        </span>
                        <button
                          type="button"
                          disabled={loadingOfferId === pick.id}
                          onClick={() => void requestCashoutOffer(pick)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
                        >
                          {loadingOfferId === pick.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5 text-[var(--amber)]" aria-hidden="true" />
                          )}
                          Get AI cash-out quote
                        </button>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
