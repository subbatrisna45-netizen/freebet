import { useEffect, useState } from 'react';
import { CheckCircle2, Coins, Loader2, PlaySquare, X } from 'lucide-react';
import type { AdStatus, SportsUser } from '../types';

interface WatchAdsModalProps {
  open: boolean;
  onRewardClaimed: (rewardCoins: number, updatedUser: SportsUser | null) => void;
  onClose: () => void;
}

const AD_DURATION_SECONDS = 12;
const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT_ID as string | undefined) || '';
const ADSENSE_SLOT = (import.meta.env.VITE_ADSENSE_REWARDED_SLOT as string | undefined) || '';

export function WatchAdsModal({ open, onRewardClaimed, onClose }: WatchAdsModalProps) {
  const [status, setStatus] = useState<AdStatus | null>(null);
  const [watching, setWatching] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(AD_DURATION_SECONDS);
  const [readyToClaim, setReadyToClaim] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showOwnerSetup, setShowOwnerSetup] = useState(false);

  const isAdFree = Boolean(status?.adFree);
  const hasLiveAdUnit = !isAdFree && Boolean(ADSENSE_CLIENT && ADSENSE_SLOT);

  const fetchStatus = async () => {
    try {
      const r = await fetch('/api/sports/ads/status');
      if (r.ok) {
        const d = (await r.json()) as AdStatus;
        setStatus(d);
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    if (!open) {
      setWatching(false);
      setReadyToClaim(false);
      setSecondsLeft(AD_DURATION_SECONDS);
      setMessage('');
      setError('');
      return;
    }
    void fetchStatus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !watching) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, watching, onClose]);

  // Countdown while ad plays
  useEffect(() => {
    if (!watching) return;
    if (secondsLeft <= 0) {
      setWatching(false);
      setReadyToClaim(true);
      return;
    }
    const timer = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [watching, secondsLeft]);

  // Load Google AdSense script only for non-plan users when real env vars are configured
  useEffect(() => {
    if (!open || !watching || !hasLiveAdUnit || isAdFree) return;
    const scriptId = 'arenapicks-adsense-sdk';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.async = true;
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ADSENSE_CLIENT)}`;
      script.crossOrigin = 'anonymous';
      document.head.appendChild(script);
    }
    const timer = window.setTimeout(() => {
      try {
        const w = window as unknown as { adsbygoogle?: Array<Record<string, unknown>> };
        w.adsbygoogle = w.adsbygoogle || [];
        w.adsbygoogle.push({});
      } catch {
        // ad blocker or pending approval
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, watching, hasLiveAdUnit, isAdFree]);

  // Cooldown ticker
  useEffect(() => {
    if (!open || !status || status.cooldownSecondsLeft <= 0) return;
    const timer = window.setTimeout(() => {
      setStatus((prev) =>
        prev ? { ...prev, cooldownSecondsLeft: Math.max(0, prev.cooldownSecondsLeft - 1) } : prev,
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [open, status]);

  if (!open) return null;

  const limitReached = status ? status.dailyWatched >= status.dailyLimit : false;
  const coolingDown = status ? status.cooldownSecondsLeft > 0 : false;

  const startAd = () => {
    if (limitReached || coolingDown || watching) return;
    setMessage('');
    setError('');
    setReadyToClaim(false);
    setSecondsLeft(AD_DURATION_SECONDS);
    setWatching(true);
  };

  const claimReward = async () => {
    if ((!readyToClaim && !isAdFree) || claiming) return;
    setClaiming(true);
    setError('');
    try {
      const res = await fetch('/api/sports/ads/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ArenaPicks' },
      });
      const data = (await res.json()) as {
        rewardCoins?: number;
        status?: AdStatus;
        user?: SportsUser | null;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not claim ad reward right now.');
        return;
      }
      if (data.status) setStatus(data.status);
      const earned = data.rewardCoins ?? 500;
      setReadyToClaim(false);
      setMessage(`+${earned.toLocaleString()} free virtual coins added to your wallet!`);
      onRewardClaimed(earned, data.user ?? null);
    } catch {
      setError('Network error while claiming your reward.');
    } finally {
      setClaiming(false);
    }
  };

  const pct = Math.round(((AD_DURATION_SECONDS - secondsLeft) / AD_DURATION_SECONDS) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="watch-ads-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !watching) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-4">
          <div>
            <h2 id="watch-ads-title" className="font-display text-2xl font-bold text-[var(--ink)]">
              {isAdFree ? 'Ad-Free Plan Bonus' : 'Watch Ads, Earn Free Coins'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {isAdFree
                ? `Your active plan removes all ads. Claim +${status?.rewardCoins ?? 500} coins instantly (up to ${status?.dailyLimit ?? 10}/day).`
                : `Earn +${status?.rewardCoins ?? 500} virtual coins per completed ad · Up to ${status?.dailyLimit ?? 10} ads/day.`}
            </p>
          </div>
          <button
            type="button"
            disabled={watching}
            onClick={onClose}
            aria-label="Close reward modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-35"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Ad Slot Frame (skipped completely for active paid/lifetime plans) */}
          <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[#0b121b] p-5 text-center">
            {isAdFree ? (
              <div className="flex min-h-[150px] flex-col items-center justify-center gap-2">
                <CheckCircle2 className="h-10 w-10 text-[var(--accent)]" aria-hidden="true" />
                <p className="text-base font-bold text-white">No Ads · Active Plan</p>
                <p className="text-xs text-slate-300">
                  Because you already have a plan, you skip every ad and claim your +{status?.rewardCoins ?? 500} coins right away.
                </p>
              </div>
            ) : watching ? (
              <div className="space-y-3">
                {hasLiveAdUnit ? (
                  <ins
                    className="adsbygoogle block min-h-[160px] w-full"
                    style={{ display: 'block' }}
                    data-ad-client={ADSENSE_CLIENT}
                    data-ad-slot={ADSENSE_SLOT}
                    data-ad-format="auto"
                    data-full-width-responsive="true"
                  />
                ) : (
                  <div className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 px-4">
                    <PlaySquare className="h-8 w-8 text-[var(--amber)]" aria-hidden="true" />
                    <p className="text-sm font-bold text-white">Sponsor Ad Preview</p>
                    <p className="text-xs text-slate-400">
                      Real paid video/display ads play here once your AdSense Publisher ID is connected.
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-1000"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="font-mono-num text-xs font-semibold text-slate-300">
                    Reward unlocks in {secondsLeft}s…
                  </p>
                </div>
              </div>
            ) : readyToClaim ? (
              <div className="flex min-h-[150px] flex-col items-center justify-center gap-2">
                <CheckCircle2 className="h-10 w-10 text-[var(--accent)]" aria-hidden="true" />
                <p className="text-base font-bold text-white">Ad complete!</p>
                <p className="text-xs text-slate-300">
                  Tap below to claim +{status?.rewardCoins ?? 500} free virtual coins.
                </p>
              </div>
            ) : (
              <div className="flex min-h-[150px] flex-col items-center justify-center gap-2">
                <Coins className="h-10 w-10 text-[var(--amber)]" aria-hidden="true" />
                <p className="font-display text-2xl font-bold text-white">
                  +{status?.rewardCoins ?? 500} Free Coins
                </p>
                <p className="text-xs text-slate-400">
                  Watch a short {AD_DURATION_SECONDS}s {hasLiveAdUnit ? 'sponsor ad' : 'ad preview'} to top up your balance for cricket sessions &amp; arcade games.
                </p>
              </div>
            )}
          </div>

          {/* Daily stats */}
          {status && (
            <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
              <span>
                Claimed today:{' '}
                <strong className="font-mono-num text-[var(--ink)]">
                  {status.dailyWatched} / {status.dailyLimit}
                </strong>
              </span>
              <span>
                Earned via bonuses:{' '}
                <strong className="font-mono-num text-[var(--accent)]">
                  {status.totalAdCoinsEarned.toLocaleString()} coins
                </strong>
              </span>
            </div>
          )}

          {message && <p className="text-xs font-semibold text-[var(--accent)]">{message}</p>}
          {error && <p className="text-xs font-medium text-[var(--loss)]">{error}</p>}

          {/* Primary action */}
          {isAdFree ? (
            <button
              type="button"
              disabled={claiming || limitReached || coolingDown}
              onClick={() => void claimReward()}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {claiming && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {limitReached
                ? 'Daily bonus limit reached'
                : coolingDown
                  ? `Next bonus ready in ${status?.cooldownSecondsLeft}s`
                  : `Claim +${status?.rewardCoins ?? 500} coins (no ads)`}
            </button>
          ) : readyToClaim ? (
            <button
              type="button"
              disabled={claiming}
              onClick={() => void claimReward()}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {claiming && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Claim +{status?.rewardCoins ?? 500} coins
            </button>
          ) : (
            <button
              type="button"
              disabled={watching || limitReached || coolingDown}
              onClick={startAd}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--amber)] px-4 py-3 text-sm font-bold text-[#1b1305] hover:opacity-95 disabled:opacity-45"
            >
              <PlaySquare className="h-4 w-4" aria-hidden="true" />
              {watching
                ? `Watching ad (${secondsLeft}s)…`
                : limitReached
                  ? 'Daily ad limit reached'
                  : coolingDown
                    ? `Next ad ready in ${status?.cooldownSecondsLeft}s`
                    : `Watch ad for +${status?.rewardCoins ?? 500} coins`}
            </button>
          )}

          {/* Honest revenue setup section for the app owner */}
          {!isAdFree && (
            <div className="border-t border-[var(--line)] pt-3">
              <button
                type="button"
                onClick={() => setShowOwnerSetup((v) => !v)}
                className="text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {showOwnerSetup ? 'Hide' : 'App owner:'} How to earn real money from ads
              </button>
              {showOwnerSetup && (
                <div className="mt-2 space-y-1.5 rounded-lg bg-[var(--surface-alt)] p-3 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  <p>
                    This slot is currently in{' '}
                    <strong className="text-[var(--ink)]">
                      {hasLiveAdUnit ? 'Live AdSense mode' : 'Preview mode (no real money earned yet)'}
                    </strong>
                    .
                  </p>
                  <p>
                    To earn real ad revenue directly in your bank account, create a{' '}
                    <strong className="text-[var(--ink)]">Google AdSense</strong> (or Google Ad Manager) account, verify your deployed domain, and add these two variables in your environment settings:
                  </p>
                  <p className="font-mono-num text-[var(--ink)]">
                    VITE_ADSENSE_CLIENT_ID &amp; VITE_ADSENSE_REWARDED_SLOT
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
