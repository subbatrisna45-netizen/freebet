import { ChevronRight } from 'lucide-react';
import type { LiveMatchItem, MarketOption } from '../types';
import { TeamCrest } from './TeamCrest';

interface MatchRowProps {
  match: LiveMatchItem;
  selectedMarketIds: Set<string>;
  onToggleMarket: (match: LiveMatchItem, market: MarketOption) => void;
  onInspect: (match: LiveMatchItem, tab?: 'watch' | 'sessions') => void;
}

function formatStartTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function MatchRow({
  match,
  selectedMarketIds,
  onToggleMarket,
  onInspect,
}: MatchRowProps) {
  const winnerMarkets = match.markets.filter((m) => m.market === 'winner');
  const isFinal = match.state === 'final';
  const isLive = match.state === 'live';

  const statusLine = isLive
    ? match.clock
      ? `Live · ${match.clock}`
      : `Live · ${match.statusText}`
    : isFinal
      ? match.statusText || 'Final'
      : formatStartTime(match.date) || match.statusText;

  return (
    <article className="rounded-xl border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--ink-muted)]/40">
      <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Match meta & teams with tabular scores */}
        <button
          type="button"
          onClick={() => onInspect(match)}
          className="min-w-0 flex-1 text-left focus-visible:rounded-lg"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-muted)]">
            <span className="font-semibold text-[var(--ink)]/85">{match.league}</span>
            {match.formatLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[var(--amber)]">{match.formatLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={`font-medium ${
                isLive ? 'text-[var(--live)]' : isFinal ? 'text-[var(--ink-muted)]' : 'text-[var(--accent)]'
              }`}
            >
              {isLive && (
                <span
                  className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--live)] align-middle"
                  aria-hidden="true"
                />
              )}
              {statusLine}
            </span>
            {match.venue && (
              <>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden max-w-[16rem] truncate sm:inline">{match.venue}</span>
              </>
            )}
          </div>

          {match.isIndividualEvent ? (
            <div className="mt-2.5">
              <p className="font-display text-xl font-bold leading-tight text-[var(--ink)]">
                {match.name}
              </p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                {match.home.name} vs {match.away.name}
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <TeamCrest
                    name={match.away.name}
                    abbreviation={match.away.abbreviation}
                    logo={match.away.logo}
                    color={match.away.color}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p
                      className={`truncate text-sm font-semibold ${
                        match.away.winner ? 'text-[var(--ink)]' : 'text-[var(--ink)]/90'
                      }`}
                    >
                      {match.away.name}
                    </p>
                    {match.away.record && (
                      <p className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                        {match.away.record}
                      </p>
                    )}
                  </div>
                </div>
                <span
                  className={`font-display text-2xl font-bold leading-none font-mono-num ${
                    match.away.winner ? 'text-[var(--accent)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {match.away.score}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <TeamCrest
                    name={match.home.name}
                    abbreviation={match.home.abbreviation}
                    logo={match.home.logo}
                    color={match.home.color}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p
                      className={`truncate text-sm font-semibold ${
                        match.home.winner ? 'text-[var(--ink)]' : 'text-[var(--ink)]/90'
                      }`}
                    >
                      {match.home.name}
                    </p>
                    {match.home.record && (
                      <p className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                        {match.home.record}
                      </p>
                    )}
                  </div>
                </div>
                <span
                  className={`font-display text-2xl font-bold leading-none font-mono-num ${
                    match.home.winner ? 'text-[var(--accent)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {match.home.score}
                </span>
              </div>
            </div>
          )}
        </button>

        {/* Right: Interactive pick odds buttons */}
        <div className="flex shrink-0 flex-col gap-2 lg:w-[290px]">
          <div
            className={`grid gap-1.5 ${
              winnerMarkets.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            {winnerMarkets.map((mkt) => {
              const selected = selectedMarketIds.has(mkt.id);
              return (
                <button
                  key={mkt.id}
                  type="button"
                  disabled={isFinal}
                  onClick={() => onToggleMarket(match, mkt)}
                  aria-pressed={selected}
                  className={`flex min-h-[52px] flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink)] hover:border-[var(--accent)]'
                  }`}
                >
                  <span className="max-w-full truncate text-[11px] font-medium text-[var(--ink-muted)]">
                    {mkt.side === 'draw' ? 'Draw' : mkt.label.split(' ').slice(-1)[0]}
                  </span>
                  <span
                    className={`font-mono-num text-sm font-bold ${
                      selected ? 'text-[var(--accent)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {mkt.baseOdds.toFixed(2)}x
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
            {match.sessionMarkets?.length && !isFinal ? (
              <button
                type="button"
                onClick={() => onInspect(match, 'sessions')}
                className="font-semibold text-[var(--amber)] hover:underline whitespace-nowrap"
              >
                Sessions (Min 100)
              </button>
            ) : (
              <span>{isFinal ? 'Match settled' : match.hasRealOdds ? 'Live market line' : 'AI fair line'}</span>
            )}
            <button
              type="button"
              onClick={() => onInspect(match, 'watch')}
              className="inline-flex items-center gap-1 font-semibold text-[var(--ink)] hover:text-[var(--accent)] whitespace-nowrap"
            >
              {isLive ? 'Watch live' : 'Tracker & lines'}
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
