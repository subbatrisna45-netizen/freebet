import { useEffect, useState } from 'react';
import { Loader2, LogOut, UserCircle2, X } from 'lucide-react';
import type { SportsUser } from '../types';

interface SportsAuthModalProps {
  open: boolean;
  user: SportsUser | null;
  guestCoins: number;
  onAuthSuccess: (user: SportsUser) => void;
  onLogout: () => Promise<void>;
  onClose: () => void;
}

export function SportsAuthModal({
  open,
  user,
  guestCoins,
  onAuthSuccess,
  onLogout,
  onClose,
}: SportsAuthModalProps) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'signup' ? '/api/sports/auth/signup' : '/api/sports/auth/login';
      const payload =
        mode === 'signup'
          ? { username: username.trim(), email: email.trim(), password, startingCoins: guestCoins }
          : { identifier: identifier.trim(), password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ArenaPicks' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not complete request.');
        return;
      }
      if (data.user) {
        setPassword('');
        onAuthSuccess(data.user as SportsUser);
        onClose();
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sports-auth-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-4">
          <div>
            <h2 id="sports-auth-title" className="font-display text-2xl font-bold text-[var(--ink)]">
              {user ? 'Player Account' : mode === 'signup' ? 'Create Player Username' : 'Log in to ArenaPicks'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {user
                ? 'Your coins and leaderboard rank stay saved even after logging out.'
                : 'Claim a unique username to save coins and compete on the global leaderboard.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {user ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-[var(--surface-alt)] p-4">
              <UserCircle2 className="h-10 w-10 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate font-display text-xl font-bold text-[var(--ink)]">
                  @{user.username}
                </p>
                <p className="truncate text-xs text-[var(--ink-muted)]">{user.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-center">
              <div className="rounded-lg border border-[var(--line)] p-3">
                <p className="text-[11px] text-[var(--ink-muted)]">Saved coins</p>
                <p className="font-mono-num mt-0.5 text-lg font-bold text-[var(--ink)]">
                  {user.coins.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--line)] p-3">
                <p className="text-[11px] text-[var(--ink-muted)]">Net profit</p>
                <p
                  className={`font-mono-num mt-0.5 text-lg font-bold ${
                    user.netProfit >= 0 ? 'text-[var(--accent)]' : 'text-[var(--loss)]'
                  }`}
                >
                  {user.netProfit >= 0 ? `+${user.netProfit.toLocaleString()}` : user.netProfit.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--line)] p-3">
                <p className="text-[11px] text-[var(--ink-muted)]">Wins / Losses</p>
                <p className="font-mono-num mt-0.5 text-lg font-bold text-[var(--ink)]">
                  {user.wins} / {user.losses}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--line)] p-3">
                <p className="text-[11px] text-[var(--ink-muted)]">Best multiplier</p>
                <p className="font-mono-num mt-0.5 text-lg font-bold text-[var(--amber)]">
                  {user.bestMultiplier > 0 ? `${user.bestMultiplier.toFixed(2)}x` : '—'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                await onLogout();
                onClose();
              }}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--loss)]/40 bg-[var(--loss-soft)] px-4 py-2 text-sm font-semibold text-[var(--loss)] hover:opacity-90"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Log out
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-alt)] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                }}
                className={`min-h-9 rounded-md text-xs font-semibold transition-colors ${
                  mode === 'signup' ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                Create account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`min-h-9 rounded-md text-xs font-semibold transition-colors ${
                  mode === 'login' ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                Log in
              </button>
            </div>

            {mode === 'signup' ? (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="auth-username" className="block text-xs font-semibold text-[var(--ink)]">
                    Unique username (shown on leaderboard)
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    required
                    minLength={3}
                    maxLength={20}
                    pattern="[a-zA-Z0-9_]{3,20}"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. Virat_Striker"
                    className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-[var(--ink)]">
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="auth-identifier" className="block text-xs font-semibold text-[var(--ink)]">
                  Username or email
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Your username or email"
                  className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-semibold text-[var(--ink)]">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            {error && <p className="text-xs font-medium text-[var(--loss)]">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {mode === 'signup' ? 'Create username & save coins' : 'Log in'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
