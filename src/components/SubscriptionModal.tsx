import { useEffect } from 'react';
import { X } from 'lucide-react';
import { SubscriptionPlans } from './SubscriptionPlans';
import type { BillingStatus } from '../types';

interface SubscriptionModalProps {
  open: boolean;
  billing: BillingStatus;
  limitTriggered?: boolean;
  onClose: () => void;
  onOpenSaved: () => void;
  onOpenAuth?: (mode: 'login' | 'signup') => void;
  onLogout?: () => Promise<void> | void;
  onBillingUpdate?: (billing: BillingStatus) => void;
}

export function SubscriptionModal({
  open,
  billing,
  limitTriggered = false,
  onClose,
  onOpenSaved,
  onOpenAuth,
  onLogout,
  onBillingUpdate,
}: SubscriptionModalProps) {
  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[var(--ink)]/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plans-heading"
      onClick={onClose}
    >
      <div
        className="relative my-auto w-full max-w-4xl rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 shadow-xl sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
          <div>
            <p className="text-xs font-semibold text-[var(--gold)]">
              {billing.isLifetime || billing.plan === 'lifetime'
                ? 'Lifetime Pro unlocked · Saved to your account'
                : limitTriggered
                  ? '1-month free trial ended'
                  : billing.subscribed
                    ? 'Everything unlocked · Active subscription'
                    : `${billing.trialDaysLeft} ${billing.trialDaysLeft === 1 ? 'day' : 'days'} left in your 1-month free trial`}
            </p>
            <h2
              id="plans-heading"
              className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--ink)] sm:text-3xl"
            >
              {billing.isLifetime || billing.plan === 'lifetime'
                ? 'You have Lifetime Pro access'
                : limitTriggered
                  ? 'Subscribe to unlock everything'
                  : 'Free essentials. Subscribe for everything unlocked.'}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-[var(--ink-muted)]">
              {billing.isLifetime || billing.plan === 'lifetime'
                ? 'Your Lifetime Pro plan is saved safely under your email — even if you log out, log back in anytime to restore everything.'
                : limitTriggered
                  ? 'Mock Tests, Notes to Quiz, PYQ Papers, and AI Tutor remain free forever. Log in or create an account to subscribe and protect your plan.'
                  : 'Mock Tests, Notes to Quiz, PYQ Papers, and AI Tutor are free forever. Log in or create an account so your plan stays safely saved on your email.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close plans"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] transition-colors hover:border-[var(--gold)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <SubscriptionPlans
          billing={billing}
          compact
          onOpenAuth={onOpenAuth}
          onLogout={onLogout}
          onBillingUpdate={onBillingUpdate}
          onOpenSaved={() => {
            onClose();
            onOpenSaved();
          }}
        />
      </div>
    </div>
  );
}
