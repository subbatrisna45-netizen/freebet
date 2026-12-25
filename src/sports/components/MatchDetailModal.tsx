import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, MessageSquare, RefreshCw, Tv, X } from 'lucide-react';
import type { LiveMatchItem, MarketOption, MatchSummaryData } from '../types';
import { TeamCrest } from './TeamCrest';

interface MatchDetailModalProps {
  match: LiveMatchItem | null;
  initialTab?: 'watch' | 'plays' | 'stats' | 'sessions' | 'odds';
  selectedMarketIds: Set<string>;
  onToggleMarket: (match: LiveMatchItem, market: MarketOption) => void;
  onAskAnalyst: (match: LiveMatchItem) => void;
  onClose: () => void;
}

function extractEventId(matchId: string): string {
  const parts = matchId.split('-');
  return parts[parts.length - 1] || '';
}

function StadiumVisualizer({ match, homeWinProb }: { match: LiveMatchItem; homeWinProb: number | null }) {
  const isCourt = match.sport === 'basketball';
  const isPitch = match.sport === 'soccer' || match.sport === 'cricket' || match.sport === 'football';
  const wpHome = homeWinProb ?? 50;
  const wpAway = 100 - wpHome;

  return (
    <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] p-4">
      <div className="relative overflow-hidden rounded-lg border border-[var(--line)] bg-[#0c261c] p-4">
        {/* Stylized pitch / court lines */}
        <svg
          viewBox="0 0 400 130"
          className="h-28 w-full"
          aria-hidden="true"
        >
          <rect x="6" y="6" width="388" height="118" rx="8" fill={isCourt ? '#2d1c10' : '#0b2d1f'} stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
          <line x1="200" y1="6" x2="200" y2="124" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
          <circle cx="200" cy="65" r="26" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
          {isPitch && (
            <>
              <rect x="6" y="34" width="44" height="62" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="1.5" />
              <rect x="350" y="34" width="44" height="62" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="1.5" />
            </>
          )}
          {isCourt && (
            <>
              <path d="M 6 24 Q 82 65 6 106" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
              <path d="M 394 24 Q 318 65 394 106" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
            </>
          )}
          {/* Momentum ball position marker mapped from live win probability */}
          <circle
            cx={50 + (wpHome / 100) * 300}
            cy="65"
            r="8"
            fill="#10b981"
            opacity="0.32"
          />
          <circle
            cx={50 + (wpHome / 100) * 300}
            cy="65"
            r="4.5"
            fill="#f59e0b"
          />
          {/* Team labels */}
          <text x="22" y="25" fill="rgba(255,255,255,0.85)" fontSize="12" fontWeight="700">
            {match.away.abbreviation}
          </text>
          <text x="378" y="25" textAnchor="end" fill="rgba(255,255,255,0.85)" fontSize="12" fontWeight="700">
            {match.home.abbreviation}
          </text>
          {/* Centered live score */}
          <text x="200" y="73" textAnchor="middle" fill="#ffffff" fontSize="28" fontWeight="700" fontFamily="Barlow Condensed, sans-serif">
            {match.away.score} – {match.home.score}
          </text>
          <text x="200" y="114" textAnchor="middle" fill="rgba(255,255,255,0.75)" fontSize="11" fontWeight="600">
            {match.clock || match.statusText}
          </text>
        </svg>
      </div>

      {/* Momentum / Win Probability bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--ink)]">
            {match.away.shortName} <span className="font-mono-num text-[var(--ink-muted)]">{wpAway}%</span>
          </span>
          <span className="text-[11px] text-[var(--ink-muted)]">Win probability</span>
          <span className="font-semibold text-[var(--ink)]">
            <span className="font-mono-num text-[var(--ink-muted)]">{wpHome}%</span> {match.home.shortName}
          </span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--surface)]">
          <div
            className="h-full transition-all duration-500"
            style={{ width: `${wpAway}%`, backgroundColor: match.away.color || '#f59e0b' }}
          />
          <div
            className="h-full transition-all duration-500"
            style={{ width: `${wpHome}%`, backgroundColor: match.home.color || '#10b981' }}
          />
        </div>
      </div>
    </div>
  );
}

export function MatchDetailModal({
  match,
  initialTab = 'watch',
  selectedMarketIds,
  onToggleMarket,
  onAskAnalyst,
  onClose,
}: MatchDetailModalProps) {
  const [tab, setTab] = useState<'watch' | 'plays' | 'stats' | 'sessions' | 'odds'>(initialTab);
  const [summary, setSummary] = useState<MatchSummaryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadSummary = async (target: LiveMatchItem) => {
    const eventId = extractEventId(target.id);
    if (!/^\d+$/.test(eventId)) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/sports/match-summary?leagueSlug=${encodeURIComponent(target.leagueSlug)}&eventId=${encodeURIComponent(eventId)}`,
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Detailed live tracker is unavailable for this match.');
        setSummary(null);
        return;
      }
      setSummary(data as MatchSummaryData);
    } catch {
      setError('Could not load live match updates.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!match) {
      setSummary(null);
      setError('');
      return;
    }
    setTab(
      initialTab === 'sessions' && !match.sessionMarkets?.length ? 'watch' : initialTab,
    );
    void loadSummary(match);
    const interval =
      match.state === 'live' ? window.setInterval(() => void loadSummary(match), 20_000) : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (interval) window.clearInterval(interval);
    };
  }, [match, initialTab, onClose]);

  if (!match) return null;

  const isFinal = match.state === 'final';
  const winnerMarkets = match.markets.filter((m) => m.market === 'winner');
  const spreadMarkets = match.markets.filter((m) => m.market === 'spread');
  const totalMarkets = match.markets.filter((m) => m.market === 'total');

  const safeWatchUrl =
    summary?.watchUrl && summary.watchUrl.startsWith('https://') ? summary.watchUrl : null;

  const renderGroup = (title: string, items: MarketOption[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2 border-t border-[var(--line)] pt-4 first:border-t-0 first:pt-0">
        <p className="text-xs font-semibold text-[var(--ink-muted)]">{title}</p>
        <div className={`grid gap-2 ${items.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {items.map((mkt) => {
            const selected = selectedMarketIds.has(mkt.id);
            return (
              <button
                key={mkt.id}
                type="button"
                disabled={isFinal}
                onClick={() => onToggleMarket(match, mkt)}
                className={`flex min-h-14 flex-col items-center justify-center rounded-lg border px-3 py-2 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--accent)]'
                }`}
              >
                <span className="max-w-full truncate text-xs font-medium text-[var(--ink-muted)]">
                  {mkt.label}
                </span>
                <span className="font-mono-num mt-0.5 text-sm font-bold text-[var(--ink)]">
                  {mkt.baseOdds.toFixed(2)}x
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] p-4 sm:p-5">
          <div className="min-w-0">
            <p className="text-xs text-[var(--ink-muted)]">
              {match.sportLabel} · {match.league} ·{' '}
              <span className={match.state === 'live' ? 'font-semibold text-[var(--live)]' : ''}>
                {match.statusText}
              </span>
            </p>
            <h2 id="match-detail-title" className="font-display mt-0.5 text-2xl font-bold text-[var(--ink)] sm:text-3xl">
              {match.isIndividualEvent ? match.name : `${match.away.name} at ${match.home.name}`}
            </h2>
            {match.venue && (
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{match.venue}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSummary(match)}
              aria-label="Refresh match tracker"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-45"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close match details"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--line)] bg-[var(--surface-alt)] px-4 py-1.5">
          {(
            [
              ['watch', 'Live Tracker'],
              ...(match.sessionMarkets?.length
                ? ([['sessions', 'Sessions (Min 100)']] as const)
                : []),
              ['plays', `Play-by-Play${summary?.plays.length ? ` (${summary.plays.length})` : ''}`],
              ['stats', 'Stats & Leaders'],
              ['odds', 'All Odds'],
            ] as ReadonlyArray<readonly ['watch' | 'plays' | 'stats' | 'sessions' | 'odds', string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-9 shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === id
                  ? 'bg-[var(--surface)] text-[var(--ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {tab === 'watch' && (
            <>
              <div className="grid grid-cols-3 items-center gap-2">
                <div className="flex flex-col items-center text-center">
                  <TeamCrest
                    name={match.away.name}
                    abbreviation={match.away.abbreviation}
                    logo={match.away.logo}
                    color={match.away.color}
                    size="lg"
                  />
                  <p className="mt-1.5 line-clamp-2 text-xs font-semibold text-[var(--ink)]">
                    {match.away.shortName}
                  </p>
                  {match.away.record && (
                    <p className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                      {match.away.record}
                    </p>
                  )}
                </div>
                <div className="text-center">
                  <p className="text-xs font-semibold text-[var(--accent)]">
                    {match.state === 'live' ? 'Live Match Center' : match.state === 'final' ? 'Final Summary' : 'Pre-Game Center'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    Auto-updates every 20s when live
                  </p>
                </div>
                <div className="flex flex-col items-center text-center">
                  <TeamCrest
                    name={match.home.name}
                    abbreviation={match.home.abbreviation}
                    logo={match.home.logo}
                    color={match.home.color}
                    size="lg"
                  />
                  <p className="mt-1.5 line-clamp-2 text-xs font-semibold text-[var(--ink)]">
                    {match.home.shortName}
                  </p>
                  {match.home.record && (
                    <p className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                      {match.home.record}
                    </p>
                  )}
                </div>
              </div>

              <StadiumVisualizer match={match} homeWinProb={summary?.homeWinProb ?? null} />

              {/* Where to watch live video broadcast */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] p-3.5">
                <div className="flex items-center gap-2.5 text-xs">
                  <Tv className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-[var(--ink)]">
                      {summary?.broadcasts.length
                        ? `Live broadcast: ${summary.broadcasts.join(', ')}`
                        : 'Official live stream & Gamecast'}
                    </p>
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      Live TV video streams play on the official broadcaster portal.
                    </p>
                  </div>
                </div>
                {safeWatchUrl && (
                  <a
                    href={safeWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
                  >
                    Open Gamecast
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>

              {/* Latest 3 plays preview */}
              {summary?.plays.length ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">Latest live moments</p>
                  <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5">
                    {summary.plays.slice(0, 4).map((p) => (
                      <li key={p.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                        <span className="text-[var(--ink)]">{p.text}</span>
                        <span className="font-mono-num shrink-0 text-[var(--ink-muted)]">
                          {p.clock || p.period}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : loading ? (
                <div className="flex items-center justify-center gap-2 py-4 text-xs text-[var(--ink-muted)]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Loading live play-by-play…
                </div>
              ) : error ? (
                <p className="text-xs text-[var(--ink-muted)]">{error}</p>
              ) : null}

              {renderGroup('Quick pick · Match winner', winnerMarkets)}
            </>
          )}

          {tab === 'plays' && (
            loading && !summary ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--ink-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Loading play-by-play feed…
              </div>
            ) : summary?.plays.length ? (
              <ul className="divide-y divide-[var(--line)]">
                {summary.plays.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className={p.scoring ? 'font-semibold text-[var(--accent)]' : 'text-[var(--ink)]'}>
                        {p.text}
                      </p>
                      {(p.awayScore !== undefined || p.homeScore !== undefined) && (
                        <p className="font-mono-num mt-0.5 text-[11px] text-[var(--ink-muted)]">
                          Score: {p.awayScore ?? '-'} – {p.homeScore ?? '-'}
                        </p>
                      )}
                    </div>
                    <span className="font-mono-num shrink-0 text-xs text-[var(--ink-muted)]">
                      {[p.period, p.clock].filter(Boolean).join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-12 text-center text-sm text-[var(--ink-muted)]">
                Play-by-play updates appear here once the match starts.
              </p>
            )
          )}

          {tab === 'stats' && (
            <div className="space-y-5">
              {summary?.teamStats.length ? (
                <div className="space-y-2.5">
                  <div className="flex justify-between text-xs font-semibold text-[var(--ink-muted)]">
                    <span>{match.away.abbreviation}</span>
                    <span>Team comparison</span>
                    <span>{match.home.abbreviation}</span>
                  </div>
                  <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-4">
                    {summary.teamStats.map((st) => (
                      <li key={st.label} className="grid grid-cols-3 items-center py-2.5 text-xs">
                        <span className="font-mono-num font-bold text-[var(--ink)]">{st.away}</span>
                        <span className="text-center text-[var(--ink-muted)]">{st.label}</span>
                        <span className="font-mono-num text-right font-bold text-[var(--ink)]">{st.home}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                  Team box score stats will show here during and after the game.
                </p>
              )}

              {summary?.leaders.length ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">Top performers</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {summary.leaders.map((l, idx) => (
                      <div
                        key={`${l.team}-${l.stat}-${idx}`}
                        className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[var(--ink)]">{l.player}</p>
                          <p className="text-[11px] text-[var(--ink-muted)]">
                            {l.team} · {l.stat}
                          </p>
                        </div>
                        <span className="font-mono-num ml-2 shrink-0 font-bold text-[var(--accent)]">
                          {l.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {tab === 'sessions' && match.sessionMarkets?.length ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--amber)]/40 bg-[var(--amber-soft)] px-3.5 py-2.5 text-xs text-[var(--ink)]">
                <span className="font-semibold text-[var(--amber)]">Cricket Session Play:</span> Minimum stake is{' '}
                <span className="font-mono-num font-bold">100 coins</span> per session pick. Tap YES (Over) or NO (Under) to add to your slip.
              </div>
              {Array.from(
                match.sessionMarkets.reduce((acc, m) => {
                  const key = m.sessionGroup || 'Session Market';
                  const list = acc.get(key) ?? [];
                  list.push(m);
                  acc.set(key, list);
                  return acc;
                }, new Map<string, MarketOption[]>()),
              ).map(([groupTitle, items]) => (
                <div key={groupTitle} className="space-y-2 border-t border-[var(--line)] pt-3.5 first:border-t-0 first:pt-0">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">{groupTitle}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {items.map((mkt) => {
                      const selected = selectedMarketIds.has(mkt.id);
                      return (
                        <button
                          key={mkt.id}
                          type="button"
                          disabled={isFinal}
                          onClick={() => onToggleMarket(match, mkt)}
                          className={`flex min-h-14 flex-col items-center justify-center rounded-lg border px-3 py-2 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                            selected
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--line)] bg-[var(--surface-alt)] hover:border-[var(--accent)]'
                          }`}
                        >
                          <span className="max-w-full truncate text-xs font-semibold text-[var(--ink)]">
                            {mkt.label}
                          </span>
                          <span className="font-mono-num mt-0.5 text-xs font-bold text-[var(--accent)]">
                            {mkt.baseOdds.toFixed(2)}x · Min 100
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'odds' && (
            <div className="space-y-4">
              {renderGroup('Match winner', winnerMarkets)}
              {renderGroup('Point spread', spreadMarkets)}
              {renderGroup('Total points (Over / Under)', totalMarkets)}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] p-4">
          <button
            type="button"
            onClick={() => {
              onAskAnalyst(match);
              onClose();
            }}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
          >
            <MessageSquare className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            Ask AI Analyst
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-lg bg-[var(--accent)] px-5 py-2 text-xs font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
