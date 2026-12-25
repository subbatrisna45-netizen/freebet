import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search, Trophy, UserPlus } from 'lucide-react';
import type { LeaderboardEntry, SportsUser } from '../types';

interface LeaderboardViewProps {
  user: SportsUser | null;
  onOpenAuth: () => void;
}

type SortKey = 'coins' | 'profit' | 'wins' | 'multiplier';

export function LeaderboardView({ user, onOpenAuth }: LeaderboardViewProps) {
  const [sortBy, setSortBy] = useState<SortKey>('coins');
  const [search, setSearch] = useState('');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [totalPlayers, setTotalPlayers] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (sort: SortKey) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/sports/leaderboard?sort=${encodeURIComponent(sort)}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not load leaderboard.');
        return;
      }
      setEntries(Array.isArray(data.entries) ? data.entries : []);
      setTotalPlayers(Number(data.totalPlayers) || 0);
    } catch {
      setError('Unable to reach leaderboard right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(sortBy);
  }, [sortBy, load]);

  const visible = entries.filter((e) => {
    if (!search.trim()) return true;
    return e.username.toLowerCase().includes(search.trim().toLowerCase());
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[var(--ink)] sm:text-4xl">
            Global Leaderboard
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            {totalPlayers} registered {totalPlayers === 1 ? 'player' : 'players'} competing with free virtual coins.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!user && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Claim username
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void load(sortBy)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-45"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {/* Sort tabs + search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
          {(
            [
              ['coins', 'Top Coins'],
              ['profit', 'Net Profit'],
              ['wins', 'Most Wins'],
              ['multiplier', 'Best Multi'],
            ] as Array<[SortKey, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSortBy(id)}
              className={`min-h-9 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                sortBy === id
                  ? 'bg-[var(--surface)] text-[var(--ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find username…"
            className="min-h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] pl-9 pr-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-[var(--loss)]/40 bg-[var(--loss-soft)] p-6 text-center text-sm text-[var(--loss)]">
          {error}
        </div>
      ) : loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg border border-[var(--line)] bg-[var(--surface)]" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center">
          <Trophy className="mx-auto h-8 w-8 text-[var(--amber)]" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold text-[var(--ink)]">
            {totalPlayers === 0 ? 'Be the #1 player on the board' : 'No usernames matched your search'}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--ink-muted)]">
            {totalPlayers === 0
              ? 'Create a unique username to save your virtual coins and appear at the top of the leaderboard.'
              : 'Try a different username search term.'}
          </p>
          {!user && totalPlayers === 0 && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="mt-4 min-h-10 rounded-lg bg-[var(--accent)] px-5 py-2 text-sm font-bold text-[var(--on-accent)]"
            >
              Create username
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[540px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line)] text-xs text-[var(--ink-muted)]">
                <th className="px-4 py-3 font-semibold">Rank</th>
                <th className="px-4 py-3 font-semibold">Username</th>
                <th className="px-4 py-3 text-right font-semibold">Coins</th>
                <th className="px-4 py-3 text-right font-semibold">Net profit</th>
                <th className="px-4 py-3 text-right font-semibold">Wins</th>
                <th className="px-4 py-3 text-right font-semibold">Best multi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {visible.map((row) => (
                <tr
                  key={row.username}
                  className={row.isMe ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-alt)]/60'}
                >
                  <td className="font-mono-num px-4 py-3 font-bold text-[var(--ink)]">
                    #{row.rank}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[var(--ink)]">
                    @{row.username}
                    {row.isMe && (
                      <span className="ml-2 text-xs font-medium text-[var(--accent)]">You</span>
                    )}
                  </td>
                  <td className="font-mono-num px-4 py-3 text-right font-bold text-[var(--ink)]">
                    {row.coins.toLocaleString()}
                  </td>
                  <td
                    className={`font-mono-num px-4 py-3 text-right font-semibold ${
                      row.netProfit > 0 ? 'text-[var(--accent)]' : row.netProfit < 0 ? 'text-[var(--loss)]' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {row.netProfit > 0 ? `+${row.netProfit.toLocaleString()}` : row.netProfit.toLocaleString()}
                  </td>
                  <td className="font-mono-num px-4 py-3 text-right text-[var(--ink)]">
                    {row.wins}
                  </td>
                  <td className="font-mono-num px-4 py-3 text-right font-semibold text-[var(--amber)]">
                    {row.bestMultiplier > 0 ? `${row.bestMultiplier.toFixed(2)}x` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
