import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Coins,
  Gamepad2,
  Gift,
  History,
  LogIn,
  MessageSquare,
  Moon,
  PlaySquare,
  RefreshCw,
  Search,
  Sun,
  Trophy,
  UserCircle2,
} from 'lucide-react';
import { AnalystView } from './sports/components/AnalystView';
import { ArcadeGamesView } from './sports/components/ArcadeGamesView';
import { LeaderboardView } from './sports/components/LeaderboardView';
import { MatchDetailModal } from './sports/components/MatchDetailModal';
import { MatchRow } from './sports/components/MatchRow';
import { MyPicksView } from './sports/components/MyPicksView';
import { PickSlipPanel } from './sports/components/PickSlipPanel';
import { SportsAuthModal } from './sports/components/SportsAuthModal';
import { WatchAdsModal } from './sports/components/WatchAdsModal';
import {
  SPORT_TABS,
  type AiOddsQuote,
  type AppView,
  type GameRoundResult,
  type LiveMatchItem,
  type MarketOption,
  type SavedPickRecord,
  type SlipSelection,
  type SportCategory,
  type SportsUser,
} from './sports/types';

const STORAGE_COINS = 'arenapicks-coins-v1';
const STORAGE_PICKS = 'arenapicks-picks-v1';
const STORAGE_BONUS_DAY = 'arenapicks-bonus-day-v1';
const STORAGE_THEME = 'arenapicks-theme';
const STARTING_COINS = 10000;
const DAILY_BONUS_COINS = 2500;

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function loadCoins(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_COINS);
    const n = Number(raw);
    if (raw !== null && Number.isFinite(n) && n >= 0) return Math.round(n);
  } catch {
    // ignore
  }
  return STARTING_COINS;
}

function loadPicks(): SavedPickRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_PICKS);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function parseNumericScore(raw: string): number | null {
  const m = String(raw || '').match(/^(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function evaluateLegResult(
  sel: SlipSelection,
  match: LiveMatchItem,
): 'won' | 'lost' | 'pushed' | 'pending' {
  if (match.state !== 'final') return 'pending';
  const h = parseNumericScore(match.home.score);
  const a = parseNumericScore(match.away.score);

  if (sel.market === 'winner') {
    if (sel.side === 'home') {
      if (match.home.winner) return 'won';
      if (match.away.winner) return 'lost';
      if (h !== null && a !== null) return h > a ? 'won' : h < a ? 'lost' : 'pushed';
    }
    if (sel.side === 'away') {
      if (match.away.winner) return 'won';
      if (match.home.winner) return 'lost';
      if (h !== null && a !== null) return a > h ? 'won' : a < h ? 'lost' : 'pushed';
    }
    if (sel.side === 'draw' && h !== null && a !== null) {
      return h === a ? 'won' : 'lost';
    }
    return 'pending';
  }

  if (sel.market === 'total' && h !== null && a !== null && sel.line) {
    const lineVal = Number(sel.line.replace(/^[ou]/i, ''));
    if (!Number.isFinite(lineVal)) return 'pending';
    const sum = h + a;
    if (sum === lineVal) return 'pushed';
    if (sel.side === 'over') return sum > lineVal ? 'won' : 'lost';
    if (sel.side === 'under') return sum < lineVal ? 'won' : 'lost';
  }

  if (sel.market === 'spread' && h !== null && a !== null && sel.line) {
    const spreadVal = Number(sel.line);
    if (!Number.isFinite(spreadVal)) return 'pending';
    const diff = sel.side === 'home' ? h + spreadVal - a : a + spreadVal - h;
    if (diff === 0) return 'pushed';
    return diff > 0 ? 'won' : 'lost';
  }

  return 'pending';
}

export function App() {
  const [view, setView] = useState<AppView>('scores');
  const [sport, setSport] = useState<SportCategory>('all');
  const [search, setSearch] = useState('');
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true,
  );

  const [matches, setMatches] = useState<LiveMatchItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loadingMatches, setLoadingMatches] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [matchesError, setMatchesError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<number>(0);

  const [bankroll, setBankroll] = useState<number>(loadCoins);
  const [picks, setPicks] = useState<SavedPickRecord[]>(loadPicks);
  const [user, setUser] = useState<SportsUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [bonusClaimedToday, setBonusClaimedToday] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STORAGE_BONUS_DAY) === todayKey();
    } catch {
      return false;
    }
  });

  const [selections, setSelections] = useState<SlipSelection[]>([]);
  const [stake, setStake] = useState<number>(500);
  const [quote, setQuote] = useState<AiOddsQuote | null>(null);
  const [pricing, setPricing] = useState(false);
  const [pricingError, setPricingError] = useState('');

  const [mobileSlipOpen, setMobileSlipOpen] = useState(false);
  const [detailMatch, setDetailMatch] = useState<LiveMatchItem | null>(null);
  const [detailInitialTab, setDetailInitialTab] = useState<'watch' | 'sessions'>('watch');
  const [adsOpen, setAdsOpen] = useState(false);
  const [adFree, setAdFree] = useState(false);
  const [analystSeed, setAnalystSeed] = useState('');
  const [toast, setToast] = useState<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const priceAbortRef = useRef<AbortController | null>(null);
  const bankrollRef = useRef<number>(bankroll);
  const userRef = useRef<SportsUser | null>(user);

  useEffect(() => {
    bankrollRef.current = bankroll;
  }, [bankroll]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 4000);
  }, []);

  // Load authenticated player session on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/sports/auth/me');
        if (res.ok) {
          const data = (await res.json()) as { loggedIn?: boolean; user?: SportsUser | null };
          if (active && data.loggedIn && data.user) {
            setUser(data.user);
            userRef.current = data.user;
            setBankroll(data.user.coins);
            bankrollRef.current = data.user.coins;
          }
        }
        const adRes = await fetch('/api/sports/ads/status');
        if (adRes.ok) {
          const adData = (await adRes.json()) as { adFree?: boolean };
          if (active) setAdFree(Boolean(adData.adFree));
        }
      } catch {
        // remain in guest mode if offline
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const syncAccountStats = useCallback(
    async (
      nextCoins: number,
      patch?: {
        netProfitDelta?: number;
        winsDelta?: number;
        lossesDelta?: number;
        gamesPlayedDelta?: number;
        bestMultiplier?: number;
      },
    ) => {
      if (!userRef.current) return;
      try {
        const res = await fetch('/api/sports/account/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ArenaPicks',
          },
          body: JSON.stringify({
            coins: nextCoins,
            ...patch,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { user?: SportsUser };
        if (data.user) {
          setUser(data.user);
          userRef.current = data.user;
        }
      } catch {
        // silent retry on next action
      }
    },
    [],
  );

  const applyCoinsDelta = useCallback(
    (delta: number, result?: GameRoundResult) => {
      const next = Math.max(0, Math.round(bankrollRef.current + delta));
      bankrollRef.current = next;
      setBankroll(next);
      if (result) {
        const netDelta = result.won ? result.payout - result.stake : -result.stake;
        void syncAccountStats(next, {
          netProfitDelta: netDelta,
          winsDelta: result.won ? 1 : 0,
          lossesDelta: result.won ? 0 : 1,
          gamesPlayedDelta: 1,
          bestMultiplier: result.won ? result.multiplier : undefined,
        });
      } else {
        void syncAccountStats(next);
      }
    },
    [syncAccountStats],
  );

  const handleAuthSuccess = useCallback(
    (signedInUser: SportsUser) => {
      setUser(signedInUser);
      userRef.current = signedInUser;
      setBankroll(signedInUser.coins);
      bankrollRef.current = signedInUser.coins;
      showToast(`Welcome, @${signedInUser.username}! Coins & rank are now saved.`);
    },
    [showToast],
  );

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/sports/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'ArenaPicks' },
      });
    } catch {
      // clear local session regardless
    }
    setUser(null);
    userRef.current = null;
    showToast('Logged out — your coins & leaderboard rank stay saved!');
  }, [showToast]);

  const handleAdRewardClaimed = useCallback(
    (rewardCoins: number, updatedUser: SportsUser | null) => {
      if (updatedUser) {
        setUser(updatedUser);
        userRef.current = updatedUser;
        setBankroll(updatedUser.coins);
        bankrollRef.current = updatedUser.coins;
      } else {
        const nextCoins = Math.round(bankrollRef.current + rewardCoins);
        bankrollRef.current = nextCoins;
        setBankroll(nextCoins);
      }
      showToast(`Earned +${rewardCoins.toLocaleString()} free coins from watching an ad!`);
    },
    [showToast],
  );

  // Persist coins & picks
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_COINS, String(bankroll));
    } catch {
      // ignore
    }
  }, [bankroll]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PICKS, JSON.stringify(picks));
    } catch {
      // ignore
    }
  }, [picks]);

  // Toggle dark / light theme
  const toggleTheme = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        window.localStorage.setItem(STORAGE_THEME, next ? 'dark' : 'light');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Fetch real live scores from ESPN via server
  const fetchMatches = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    setMatchesError('');
    try {
      const res = await fetch(`/api/sports/live${force ? '?refresh=1' : ''}`);
      const data = await res.json();
      if (!res.ok) {
        setMatchesError(data.error || 'Could not load live sports scores.');
        return;
      }
      setMatches(Array.isArray(data.matches) ? data.matches : []);
      setCounts(data.counts ?? {});
      setUpdatedAt(Number(data.updatedAt) || Date.now());
    } catch {
      setMatchesError('Unable to reach live scores feed. Please try refreshing.');
    } finally {
      setLoadingMatches(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchMatches(false);
    const id = window.setInterval(() => void fetchMatches(false), 30_000);
    return () => window.clearInterval(id);
  }, [fetchMatches]);

  const liveMatchesById = useMemo(
    () => new Map(matches.map((m) => [m.id, m])),
    [matches],
  );

  // Automatic real-result settlement when any match reaches final
  useEffect(() => {
    if (matches.length === 0) return;
    let coinsWon = 0;
    let settledCount = 0;
    let winsCount = 0;
    let lossesCount = 0;
    let netProfitDelta = 0;
    let bestMult = 0;

    setPicks((prev) => {
      let changed = false;
      const next = prev.map((pick) => {
        if (pick.status !== 'open') return pick;
        const results = pick.selections.map((s) => {
          const m = liveMatchesById.get(s.matchId);
          return m ? evaluateLegResult(s, m) : 'pending';
        });
        if (results.includes('lost')) {
          changed = true;
          settledCount++;
          lossesCount++;
          netProfitDelta -= pick.stake;
          return { ...pick, status: 'lost' as const, settledAt: Date.now(), payoutCoins: 0 };
        }
        if (results.includes('pending')) return pick;
        const allPushed = results.every((r) => r === 'pushed');
        changed = true;
        settledCount++;
        if (allPushed) {
          coinsWon += pick.stake;
          return { ...pick, status: 'pushed' as const, settledAt: Date.now(), payoutCoins: pick.stake };
        }
        winsCount++;
        coinsWon += pick.potentialWin;
        netProfitDelta += pick.potentialWin - pick.stake;
        if (pick.adjustedMultiplier > bestMult) bestMult = pick.adjustedMultiplier;
        return { ...pick, status: 'won' as const, settledAt: Date.now(), payoutCoins: pick.potentialWin };
      });
      return changed ? next : prev;
    });

    if (settledCount > 0) {
      const nextCoins = Math.max(0, Math.round(bankrollRef.current + coinsWon));
      bankrollRef.current = nextCoins;
      setBankroll(nextCoins);
      void syncAccountStats(nextCoins, {
        netProfitDelta,
        winsDelta: winsCount,
        lossesDelta: lossesCount,
        gamesPlayedDelta: settledCount,
        bestMultiplier: bestMult > 0 ? bestMult : undefined,
      });
      if (coinsWon > 0) {
        showToast(`Auto-settled ${settledCount} pick${settledCount > 1 ? 's' : ''}: +${coinsWon.toLocaleString()} coins`);
      }
    }
  }, [matches, liveMatchesById, showToast, syncAccountStats]);

  // Call Gemini AI to dynamically adjust winning amount whenever picks or stake change
  const requestAiQuote = useCallback(
    async (selList: SlipSelection[], stakeVal: number) => {
      priceAbortRef.current?.abort();
      if (selList.length === 0 || stakeVal < 10) {
        setQuote(null);
        setPricing(false);
        setPricingError('');
        return;
      }
      const controller = new AbortController();
      priceAbortRef.current = controller;
      setPricing(true);
      setPricingError('');
      try {
        const res = await fetch('/api/sports/ai-odds', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            selections: selList,
            stake: stakeVal,
            bankroll,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setPricingError(data.error || 'AI could not update your payout right now.');
          return;
        }
        setQuote(data as AiOddsQuote);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setPricingError('Connection interrupted while recalculating odds.');
      } finally {
        if (!controller.signal.aborted) setPricing(false);
      }
    },
    [bankroll],
  );

  // Debounced auto-repricing whenever selections or stake change
  useEffect(() => {
    if (selections.length === 0 || stake < 10) {
      setQuote(null);
      setPricingError('');
      return;
    }
    const timer = window.setTimeout(() => {
      void requestAiQuote(selections, stake);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [selections, stake, requestAiQuote]);

  const selectedMarketIds = useMemo(
    () => new Set(selections.map((s) => s.marketId)),
    [selections],
  );

  const handleToggleMarket = useCallback((match: LiveMatchItem, mkt: MarketOption) => {
    setSelections((prev) => {
      const exists = prev.some((s) => s.marketId === mkt.id);
      if (exists) {
        return prev.filter((s) => s.marketId !== mkt.id);
      }
      // Replace any previous pick from the same match so users can build clean combos
      const filtered = prev.filter((s) => s.matchId !== match.id);
      if (filtered.length >= 6) {
        return filtered;
      }
      const next: SlipSelection = {
        matchId: match.id,
        matchName: match.name,
        sportLabel: match.sportLabel,
        league: match.league,
        state: match.state,
        statusText: match.statusText,
        homeName: match.home.name,
        homeAbbr: match.home.abbreviation,
        homeScore: match.home.score,
        homeRecord: match.home.record,
        awayName: match.away.name,
        awayAbbr: match.away.abbreviation,
        awayScore: match.away.score,
        awayRecord: match.away.record,
        marketId: mkt.id,
        market: mkt.market,
        side: mkt.side,
        line: mkt.line,
        pickLabel: mkt.market === 'winner' ? `${mkt.label} to win` : mkt.label,
        baseOdds: mkt.baseOdds,
        minStake: mkt.minStake,
      };
      if (mkt.market === 'session' || (mkt.minStake ?? 0) >= 100) {
        setStake((cur) => (cur < 100 ? 100 : cur));
      }
      return [...filtered, next];
    });
  }, []);

  const handlePlacePick = useCallback(() => {
    const minRequired = selections.some((s) => s.market === 'session' || (s.minStake ?? 0) >= 100)
      ? 100
      : 10;
    if (selections.length === 0 || stake < minRequired || stake > bankroll) return;
    const baseCombined =
      Math.round(selections.reduce((acc, s) => acc * s.baseOdds, 1) * 100) / 100;
    const finalMult = quote?.adjustedMultiplier ?? baseCombined;
    const finalWin = quote?.potentialWin ?? Math.round(stake * finalMult);
    const record: SavedPickRecord = {
      id: `pick-${Date.now()}`,
      placedAt: Date.now(),
      stake,
      baseMultiplier: quote?.baseMultiplier ?? baseCombined,
      adjustedMultiplier: finalMult,
      potentialWin: finalWin,
      adjustmentDelta: quote?.adjustmentDelta ?? 0,
      adjustmentLabel: quote?.adjustmentLabel ?? 'Fair Market',
      winProbability: quote?.winProbability ?? 50,
      riskLevel: quote?.riskLevel ?? 'Moderate',
      aiReason: quote?.reason ?? '',
      status: 'open',
      selections: [...selections],
    };
    const nextCoins = Math.max(0, Math.round(bankrollRef.current - stake));
    bankrollRef.current = nextCoins;
    setBankroll(nextCoins);
    void syncAccountStats(nextCoins);
    setPicks((prev) => [record, ...prev]);
    setSelections([]);
    setQuote(null);
    setMobileSlipOpen(false);
    showToast(`Locked free pick for ${stake.toLocaleString()} coins · To win ${finalWin.toLocaleString()}`);
  }, [selections, stake, bankroll, quote, showToast, syncAccountStats]);

  const handleCashOut = useCallback(
    (pickId: string, coins: number) => {
      const target = picks.find((p) => p.id === pickId && p.status === 'open');
      setPicks((prev) =>
        prev.map((p) =>
          p.id === pickId && p.status === 'open'
            ? { ...p, status: 'cashed_out', settledAt: Date.now(), payoutCoins: coins }
            : p,
        ),
      );
      const nextCoins = Math.max(0, Math.round(bankrollRef.current + coins));
      bankrollRef.current = nextCoins;
      setBankroll(nextCoins);
      if (target) {
        const profit = coins - target.stake;
        void syncAccountStats(nextCoins, {
          netProfitDelta: profit,
          winsDelta: profit >= 0 ? 1 : 0,
          lossesDelta: profit < 0 ? 1 : 0,
          gamesPlayedDelta: 1,
        });
      } else {
        void syncAccountStats(nextCoins);
      }
      showToast(`Cashed out early: +${coins.toLocaleString()} free coins`);
    },
    [picks, showToast, syncAccountStats],
  );

  const handleClaimBonus = useCallback(() => {
    if (bonusClaimedToday && bankrollRef.current >= 500) return;
    const amount = bonusClaimedToday ? 2500 : DAILY_BONUS_COINS;
    const nextCoins = Math.round(bankrollRef.current + amount);
    bankrollRef.current = nextCoins;
    setBankroll(nextCoins);
    void syncAccountStats(nextCoins);
    if (!bonusClaimedToday) {
      setBonusClaimedToday(true);
      try {
        window.localStorage.setItem(STORAGE_BONUS_DAY, todayKey());
      } catch {
        // ignore
      }
    }
    showToast(`Added +${amount.toLocaleString()} free virtual coins`);
  }, [bonusClaimedToday, showToast, syncAccountStats]);

  // Filter matches for active view, sport, and search query
  const filteredMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matches.filter((m) => {
      if (sport !== 'all' && m.sport !== sport) return false;
      if (view === 'upcoming' && m.state !== 'upcoming') return false;
      if (view === 'results' && m.state !== 'final') return false;
      if (view === 'scores' && m.state === 'final' && counts.live + counts.upcoming > 12) return false;
      if (q) {
        const hay = `${m.name} ${m.league} ${m.sportLabel} ${m.home.name} ${m.away.name} ${m.home.abbreviation} ${m.away.abbreviation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [matches, sport, view, search, counts.live, counts.upcoming]);

  const openCount = picks.filter((p) => p.status === 'open').length;

  const canClaimRefill = !bonusClaimedToday || bankroll < 500;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          <button
            type="button"
            onClick={() => setView('scores')}
            className="font-display text-2xl font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
          >
            ArenaPicks
          </button>

          <nav className="hidden items-center gap-5 text-sm font-medium md:flex" aria-label="Primary">
            {(
              [
                ['scores', 'Live Board'],
                ['games', 'Games'],
                ['leaderboard', 'Leaderboard'],
                ['picks', openCount > 0 ? `My Picks (${openCount})` : 'My Picks'],
                ['analyst', 'AI Analyst'],
              ] as Array<[AppView, string]>
            ).map(([id, label]) => {
              const isActive =
                id === 'scores'
                  ? view === 'scores' || view === 'upcoming' || view === 'results'
                  : view === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-[var(--accent)] text-[var(--ink)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {dark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] whitespace-nowrap shrink-0"
            >
              {user ? (
                <>
                  <UserCircle2 className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                  <span className="max-w-[96px] truncate sm:max-w-[140px]">@{user.username}</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Log in</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (canClaimRefill) handleClaimBonus();
                else setView('picks');
              }}
              className="font-mono-num inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 text-sm font-bold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap shrink-0"
            >
              {canClaimRefill ? (
                <Gift className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Coins className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{bankroll.toLocaleString()}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast notice */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 top-20 z-50 -translate-x-1/2 rounded-lg border border-[var(--accent)] bg-[var(--surface)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)] shadow-lg"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            {toast}
          </span>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 pb-28 sm:px-6 md:pb-10">
        {view === 'games' ? (
          <ArcadeGamesView
            bankroll={bankroll}
            adFree={adFree}
            onAdjustCoins={applyCoinsDelta}
            onOpenAds={() => setAdsOpen(true)}
          />
        ) : view === 'leaderboard' ? (
          <LeaderboardView user={user} onOpenAuth={() => setAuthOpen(true)} />
        ) : view === 'picks' ? (
          <MyPicksView
            picks={picks}
            liveMatchesById={liveMatchesById}
            bankroll={bankroll}
            onCashOut={handleCashOut}
            onGoToScores={() => setView('scores')}
          />
        ) : view === 'analyst' ? (
          <div className="mx-auto max-w-4xl">
            <AnalystView
              bankroll={bankroll}
              seedPrompt={analystSeed}
              onConsumeSeed={() => setAnalystSeed('')}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Left: Live Scoreboard & Filters */}
            <section className="space-y-4 lg:col-span-8">
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div>
                  <h1 className="font-display text-3xl font-bold leading-none text-[var(--ink)] sm:text-4xl">
                    {view === 'upcoming'
                      ? 'Upcoming Fixtures'
                      : view === 'results'
                        ? 'Final Results'
                        : 'Live Sports Board'}
                  </h1>
                  <p className="mt-1.5 text-xs text-[var(--ink-muted)] sm:text-sm">
                    {counts.all
                      ? `${counts.all} real matches across football, cricket, NBA, NFL, hockey, baseball, tennis, UFC, F1 & golf · Free virtual coins only`
                      : 'Loading live scoreboards across every major sport · Free virtual coins only'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdsOpen(true)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] whitespace-nowrap"
                  >
                    <PlaySquare className="h-3.5 w-3.5" aria-hidden="true" />
                    {adFree ? 'Bonus +500 (No ads)' : 'Watch ad +500'}
                  </button>
                  {canClaimRefill && (
                    <button
                      type="button"
                      onClick={handleClaimBonus}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--amber)] bg-[var(--amber-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--amber)] whitespace-nowrap"
                    >
                      <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                      {bonusClaimedToday ? 'Refill +2,500' : 'Daily +2,500'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void fetchMatches(true)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {updatedAt
                      ? new Date(updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : 'Refresh'}
                  </button>
                </div>
              </div>

              {/* Board state switcher: Live & Upcoming / Upcoming / Results */}
              <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
                {(
                  [
                    ['scores', 'Live & Upcoming'],
                    ['upcoming', 'Upcoming'],
                    ['results', 'Final Results'],
                  ] as Array<[AppView, string]>
                ).map(([tabId, tabLabel]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setView(tabId)}
                    className={`min-h-8 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      view === tabId
                        ? 'bg-[var(--surface)] text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {tabLabel}
                  </button>
                ))}
              </div>

              {/* Sport category filter bar */}
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
                {SPORT_TABS.map((tab) => {
                  const count = tab.id === 'all' ? counts.all : counts[tab.id];
                  const active = sport === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSport(tab.id)}
                      className={`min-h-9 shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {tab.label}
                      {typeof count === 'number' && count > 0 ? (
                        <span className="font-mono-num ml-1.5 opacity-70">{count}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Search input */}
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search team, league, or sport (e.g., Lakers, Premier League, NFL, UFC)…"
                  className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] pl-10 pr-4 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              {/* Match list */}
              {loadingMatches ? (
                <div className="space-y-3" aria-busy="true">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-[126px] rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 animate-pulse"
                    />
                  ))}
                </div>
              ) : matchesError ? (
                <div className="rounded-xl border border-[var(--loss)]/40 bg-[var(--loss-soft)] p-6 text-center">
                  <p className="text-sm font-semibold text-[var(--loss)]">{matchesError}</p>
                  <button
                    type="button"
                    onClick={() => void fetchMatches(true)}
                    className="mt-3 min-h-9 rounded-lg bg-[var(--surface)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)]"
                  >
                    Try again
                  </button>
                </div>
              ) : filteredMatches.length === 0 ? (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center">
                  <p className="text-base font-semibold text-[var(--ink)]">
                    No matching games right now
                  </p>
                  <p className="mt-1 text-sm text-[var(--ink-muted)]">
                    Switch to All Sports or view Upcoming / Final Results to see more real fixtures.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSport('all');
                      setSearch('');
                      setView('upcoming');
                    }}
                    className="mt-4 min-h-9 rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-bold text-[var(--on-accent)]"
                  >
                    Show all upcoming games
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredMatches.map((match) => (
                    <MatchRow
                      key={match.id}
                      match={match}
                      selectedMarketIds={selectedMarketIds}
                      onToggleMarket={handleToggleMarket}
                      onInspect={(m, tab) => {
                        setDetailInitialTab(tab ?? 'watch');
                        setDetailMatch(m);
                      }}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Right: Sticky Desktop Pick Slip & AI Payout Engine */}
            <aside className="hidden lg:sticky lg:top-22 lg:col-span-4 lg:block lg:max-h-[calc(100dvh-6.5rem)]">
              <PickSlipPanel
                selections={selections}
                stake={stake}
                bankroll={bankroll}
                quote={quote}
                pricing={pricing}
                pricingError={pricingError}
                onChangeStake={setStake}
                onRemoveSelection={(id) =>
                  setSelections((prev) => prev.filter((s) => s.marketId !== id))
                }
                onClearAll={() => {
                  setSelections([]);
                  setQuote(null);
                }}
                onRecalculateAi={() => void requestAiQuote(selections, stake)}
                onPlacePick={handlePlacePick}
                onOpenAds={() => setAdsOpen(true)}
                adFree={adFree}
              />
            </aside>
          </div>
        )}
      </main>

      {/* Mobile slide-up Pick Slip drawer */}
      {mobileSlipOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-[2px] lg:hidden"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSlipOpen(false);
          }}
        >
          <div className="max-h-[88dvh] w-full overflow-hidden rounded-t-2xl">
            <PickSlipPanel
              selections={selections}
              stake={stake}
              bankroll={bankroll}
              quote={quote}
              pricing={pricing}
              pricingError={pricingError}
              onChangeStake={setStake}
              onRemoveSelection={(id) =>
                setSelections((prev) => prev.filter((s) => s.marketId !== id))
              }
              onClearAll={() => {
                setSelections([]);
                setQuote(null);
              }}
              onRecalculateAi={() => void requestAiQuote(selections, stake)}
              onPlacePick={handlePlacePick}
              onOpenAds={() => setAdsOpen(true)}
              adFree={adFree}
              onCloseMobile={() => setMobileSlipOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-[var(--line)] bg-[var(--surface)]/95 py-1.5 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)] md:hidden"
      >
        <button
          type="button"
          onClick={() => setView('scores')}
          className={`flex min-h-11 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'scores' || view === 'upcoming' || view === 'results'
              ? 'text-[var(--accent)]'
              : 'text-[var(--ink-muted)]'
          }`}
        >
          <Activity className="h-4 w-4" aria-hidden="true" />
          Scores
        </button>
        <button
          type="button"
          onClick={() => setView('games')}
          className={`flex min-h-11 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'games' ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
          }`}
        >
          <Gamepad2 className="h-4 w-4" aria-hidden="true" />
          Games
        </button>
        <button
          type="button"
          onClick={() => setMobileSlipOpen(true)}
          className="flex min-h-11 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[var(--amber)]"
        >
          <Trophy className="h-4 w-4" aria-hidden="true" />
          Slip{selections.length > 0 ? ` (${selections.length})` : ''}
        </button>
        <button
          type="button"
          onClick={() => setView('leaderboard')}
          className={`flex min-h-11 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'leaderboard' ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
          }`}
        >
          <Award className="h-4 w-4" aria-hidden="true" />
          Rank
        </button>
        <button
          type="button"
          onClick={() => setView('picks')}
          className={`flex min-h-11 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'picks' ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
          }`}
        >
          <History className="h-4 w-4" aria-hidden="true" />
          Picks
        </button>
        <button
          type="button"
          onClick={() => setView('analyst')}
          className={`flex min-h-11 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'analyst' ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
          }`}
        >
          <MessageSquare className="h-4 w-4" aria-hidden="true" />
          Analyst
        </button>
      </nav>

      {/* Match Detail / Watch Live Tracker & Cricket Sessions Modal */}
      <MatchDetailModal
        match={detailMatch}
        initialTab={detailInitialTab}
        selectedMarketIds={selectedMarketIds}
        onToggleMarket={handleToggleMarket}
        onAskAnalyst={(m) => {
          setAnalystSeed(
            `Analyze ${m.away.name} vs ${m.home.name} (${m.league}, current status: ${m.statusText}, score: ${m.away.score}-${m.home.score}) and suggest a smart virtual-coin pick.`,
          );
          setView('analyst');
        }}
        onClose={() => setDetailMatch(null)}
      />

      {/* Watch Ads to Earn Free Coins Modal */}
      <WatchAdsModal
        open={adsOpen}
        onRewardClaimed={handleAdRewardClaimed}
        onClose={() => setAdsOpen(false)}
      />

      {/* Player Account & Unique Username Modal */}
      <SportsAuthModal
        open={authOpen}
        user={user}
        guestCoins={bankroll}
        onAuthSuccess={handleAuthSuccess}
        onLogout={handleLogout}
        onClose={() => setAuthOpen(false)}
      />
    </div>
  );
}

export default App;
