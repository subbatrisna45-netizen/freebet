import { useState } from 'react';
import { Check, Crown, KeyRound, LogIn, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import type {
  BillingStatus,
  CurrencyCode,
  PlanCatalogItem,
  PlanId,
} from '../types';

interface SubscriptionPlansProps {
  billing: BillingStatus;
  compact?: boolean;
  onOpenSaved?: () => void;
  onOpenAuth?: (mode: 'login' | 'signup') => void;
  onLogout?: () => Promise<void> | void;
  onBillingUpdate?: (billing: BillingStatus) => void;
}

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: () => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

export const FALLBACK_PLAN_CATALOG: PlanCatalogItem[] = [
  {
    id: 'monthly',
    name: 'Monthly Pro',
    mode: 'subscription',
    cadence: '/ month',
    cta: 'Subscribe Monthly',
    highlighted: false,
    features: [
      'Everything in Free (Mock, Quiz, PYQ & Tutor)',
      '100% Ad-free experience (no ads)',
      'AI Study Notes Generator unlocked',
      'Visual Studio AI Diagrams unlocked',
      'Animated Explainer Videos unlocked',
    ],
    pricing: {
      usd: {
        amountMinor: 499,
        displayPrice: '$4.99',
        subnote: 'After 1-month free trial. Cancel anytime.',
        kicker: 'Everything Unlocked',
      },
      inr: {
        amountMinor: 14900,
        displayPrice: '₹149',
        subnote: 'After 1-month free trial. Cancel anytime.',
        kicker: 'Everything Unlocked',
      },
    },
  },
  {
    id: 'annual',
    name: 'Annual Pro',
    mode: 'subscription',
    cadence: '/ year',
    cta: 'Subscribe Annual',
    highlighted: true,
    features: [
      'Everything unlocked all year long',
      '100% Ad-free experience (no ads)',
      'AI Study Notes Generator unlimited',
      'Visual Studio Diagrams & Videos unlimited',
      'Mock Tests, Quiz Maker, PYQ & Tutor included',
    ],
    pricing: {
      usd: {
        amountMinor: 3999,
        displayPrice: '$39.99',
        subnote: '$3.33 per month, billed annually.',
        kicker: 'Best value · Save 33%',
      },
      inr: {
        amountMinor: 99900,
        displayPrice: '₹999',
        subnote: '₹83 per month, billed annually.',
        kicker: 'Best value · Save 44%',
      },
    },
  },
  {
    id: 'pass',
    name: '30-Day Exam Pass',
    mode: 'payment',
    cadence: '/ 30 days',
    cta: 'Get 30-Day Pass',
    highlighted: false,
    features: [
      'Everything unlocked for 30 days',
      '100% Ad-free experience (no ads)',
      'AI Study Notes Generator unlocked',
      'Visual Studio Diagrams & Videos unlocked',
      'One-time payment — no auto-renewal',
    ],
    pricing: {
      usd: {
        amountMinor: 799,
        displayPrice: '$7.99',
        subnote: 'One-time payment. No auto-renewal.',
        kicker: 'One-time pass',
      },
      inr: {
        amountMinor: 24900,
        displayPrice: '₹249',
        subnote: 'One-time payment. No auto-renewal.',
        kicker: 'One-time pass',
      },
    },
  },
];

const CURRENCY_STORAGE_KEY = 'notes-to-quiz-currency';
const RAZORPAY_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

function loadInitialCurrency(): CurrencyCode {
  try {
    const saved = localStorage.getItem(CURRENCY_STORAGE_KEY);
    if (saved === 'usd' || saved === 'inr') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'inr';
}

function loadRazorpayScript(): Promise<boolean> {
  if (window.Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_SCRIPT_SRC}"]`,
    );
    if (existing) {
      if (existing.dataset.failed === 'true') {
        existing.remove();
      } else {
        existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
        existing.addEventListener('error', () => {
          existing.dataset.failed = 'true';
          resolve(false);
        }, { once: true });
        return;
      }
    }
    const script = document.createElement('script');
    script.src = RAZORPAY_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      script.dataset.failed = 'true';
      resolve(false);
    };
    document.head.appendChild(script);
  });
}

async function safeReadJson<T>(res: Response): Promise<Partial<T>> {
  try {
    return (await res.json()) as Partial<T>;
  } catch {
    return {};
  }
}

export function SubscriptionPlans({
  billing,
  compact = false,
  onOpenSaved,
  onOpenAuth,
  onLogout,
  onBillingUpdate,
}: SubscriptionPlansProps) {
  const [currency, setCurrency] = useState<CurrencyCode>(loadInitialCurrency);
  const [loadingPlan, setLoadingPlan] = useState<PlanId | null>(null);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState('');
  const [checkoutSuccess, setCheckoutSuccess] = useState(false);

  const [showCodeBox, setShowCodeBox] = useState(false);
  const [unlockCode, setUnlockCode] = useState('');
  const [redeemingCode, setRedeemingCode] = useState(false);
  const [codeMessage, setCodeMessage] = useState('');
  const [codeSuccess, setCodeSuccess] = useState(false);

  const isLoggedIn = Boolean(billing.loggedIn && billing.registeredEmail);
  const isLifetime = Boolean(billing.isLifetime || billing.plan === 'lifetime');

  const plans =
    billing.plans && billing.plans.length > 0
      ? billing.plans
      : FALLBACK_PLAN_CATALOG;

  function promptLogin(message: string, mode: 'login' | 'signup' = 'signup') {
    setCheckoutSuccess(false);
    setCheckoutMessage(message);
    onOpenAuth?.(mode);
  }

  function handleCurrencyChange(next: CurrencyCode) {
    setCurrency(next);
    setCheckoutMessage('');
    setCheckoutSuccess(false);
    try {
      localStorage.setItem(CURRENCY_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }

  async function handleLogoutClick() {
    setLoggingOut(true);
    setCheckoutMessage('');
    setCodeMessage('');
    try {
      if (onLogout) {
        await onLogout();
      } else {
        const res = await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'fetch',
          },
        });
        const data = await safeReadJson<{ billing?: BillingStatus }>(res);
        if (res.ok && data.billing) {
          onBillingUpdate?.(data.billing);
        }
      }
      setCheckoutSuccess(true);
      setCheckoutMessage('Logged out safely. Your plan remains protected on your email — log back in anytime to restore it.');
    } catch {
      setCheckoutSuccess(false);
      setCheckoutMessage('Could not log out right now. Please try again.');
    } finally {
      setLoggingOut(false);
    }
  }

  async function handleRedeemCode(e: React.FormEvent) {
    e.preventDefault();
    if (!isLoggedIn) {
      promptLogin('Please log in or create an account first so your Lifetime Pro plan is saved to your email.', 'signup');
      return;
    }

    const trimmed = unlockCode.trim();
    if (!trimmed) {
      setCodeSuccess(false);
      setCodeMessage('Enter your secret unlock code.');
      return;
    }

    setRedeemingCode(true);
    setCodeMessage('');
    setCodeSuccess(false);
    setCheckoutMessage('');
    try {
      const response = await fetch('/api/billing/redeem-code', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = await safeReadJson<{
        activated?: boolean;
        billing?: BillingStatus;
        code?: string;
        error?: string;
      }>(response);

      if (response.status === 401 && (data.code === 'AUTH_REQUIRED' || data.code === 'EMAIL_REQUIRED')) {
        promptLogin(data.error || 'Please log in or create an account first.', 'login');
        return;
      }

      if (!response.ok || !data.activated || !data.billing) {
        setCodeSuccess(false);
        setCodeMessage(data.error || 'Invalid unlock code. Please check and try again.');
        return;
      }

      setCodeSuccess(true);
      setCodeMessage('Lifetime Pro unlocked and saved permanently to your email account!');
      setUnlockCode('');
      onBillingUpdate?.(data.billing);
    } catch {
      setCodeSuccess(false);
      setCodeMessage('Could not verify the unlock code right now. Please try again.');
    } finally {
      setRedeemingCode(false);
    }
  }

  async function handleManageBilling() {
    setOpeningPortal(true);
    setCheckoutMessage('');
    setCheckoutSuccess(false);
    try {
      const response = await fetch('/api/billing/create-portal-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
      });
      const data = await safeReadJson<{ url?: string; error?: string }>(response);
      if (!response.ok || !data.url) {
        setCheckoutMessage(
          data.error || 'Could not open billing management right now.',
        );
        return;
      }
      if (data.url.startsWith('https://billing.stripe.com/')) {
        window.location.assign(data.url);
      } else {
        setCheckoutMessage('Unexpected billing portal URL returned.');
      }
    } catch {
      setCheckoutMessage('Could not reach the billing server. Please try again.');
    } finally {
      setOpeningPortal(false);
    }
  }

  async function handleRazorpayUpiCheckout(planId: PlanId): Promise<boolean> {
    const orderRes = await fetch('/api/billing/razorpay/create-order', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      },
      body: JSON.stringify({ planId }),
    });

    const orderData = await safeReadJson<{
      orderId?: string;
      amount?: number;
      currency?: string;
      keyId?: string;
      planName?: string;
      code?: string;
      error?: string;
    }>(orderRes);

    if (orderRes.status === 401 && (orderData.code === 'AUTH_REQUIRED' || orderData.code === 'EMAIL_REQUIRED')) {
      promptLogin(
        orderData.error || 'Please log in or create an account before purchasing a plan.',
        'login',
      );
      return false;
    }

    if (!orderRes.ok || !orderData.orderId || !orderData.keyId) {
      setCheckoutMessage(
        orderData.error || 'Could not start UPI checkout right now.',
      );
      return false;
    }

    const sdkReady = await loadRazorpayScript();
    if (!sdkReady || !window.Razorpay) {
      setCheckoutMessage(
        'Could not load the UPI payment window. Check your internet connection and try again.',
      );
      return false;
    }

    const rzp = new window.Razorpay({
      key: orderData.keyId,
      amount: orderData.amount,
      currency: orderData.currency || 'INR',
      name: 'Notes to Quiz',
      description: orderData.planName || 'Pro Access — Everything Unlocked',
      order_id: orderData.orderId,
      prefill: {
        email: billing.registeredEmail || undefined,
        name: billing.registeredName || undefined,
      },
      theme: {
        color: '#1c2250',
      },
      config: {
        display: {
          blocks: {
            upi: {
              name: 'Pay using UPI',
              instruments: [{ method: 'upi' }],
            },
          },
          sequence: ['block.upi', 'card', 'netbanking'],
          preferences: {
            show_default_blocks: true,
          },
        },
      },
      modal: {
        ondismiss: () => {
          setLoadingPlan(null);
        },
      },
      handler: async (response: RazorpayHandlerResponse) => {
        try {
          const verifyRes = await fetch('/api/billing/razorpay/verify-payment', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'fetch',
            },
            body: JSON.stringify({
              ...response,
              planId,
            }),
          });
          const verifyData = await safeReadJson<{
            activated?: boolean;
            billing?: BillingStatus;
            error?: string;
          }>(verifyRes);
          if (!verifyRes.ok || !verifyData.activated || !verifyData.billing) {
            setCheckoutSuccess(false);
            setCheckoutMessage(
              verifyData.error ||
                'Payment received, but activation failed. Please contact support.',
            );
            return;
          }
          setCheckoutSuccess(true);
          setCheckoutMessage(
            `${orderData.planName ?? 'Plan'} activated and saved to ${billing.registeredEmail}!`,
          );
          onBillingUpdate?.(verifyData.billing);
        } catch {
          setCheckoutSuccess(false);
          setCheckoutMessage(
            'Could not verify payment right now. Please refresh and try again.',
          );
        } finally {
          setLoadingPlan(null);
        }
      },
    });

    rzp.on('payment.failed', () => {
      setCheckoutSuccess(false);
      setCheckoutMessage('UPI payment did not complete. No charge was activated.');
      setLoadingPlan(null);
    });

    rzp.open();
    return true;
  }

  async function handleSelectPlan(planId: PlanId) {
    if (isLifetime) {
      return;
    }
    if (!isLoggedIn) {
      promptLogin('Please create an account or log in first so your plan is saved securely to your email.', 'signup');
      return;
    }

    setLoadingPlan(planId);
    setCheckoutMessage('');
    setCheckoutSuccess(false);
    let modalOpened = false;
    try {
      if (currency === 'inr') {
        modalOpened = await handleRazorpayUpiCheckout(planId);
        return;
      }

      const response = await fetch('/api/billing/create-checkout-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({ planId, currency }),
      });

      const data = await safeReadJson<{
        url?: string;
        code?: string;
        error?: string;
      }>(response);

      if (response.status === 401 && (data.code === 'AUTH_REQUIRED' || data.code === 'EMAIL_REQUIRED')) {
        promptLogin(
          data.error || 'Please log in or create an account before purchasing a plan.',
          'login',
        );
        return;
      }

      if (!response.ok || !data.url) {
        setCheckoutMessage(
          data.error ||
            'Could not start checkout right now. Please try again in a moment.',
        );
        return;
      }

      if (data.url.startsWith('https://checkout.stripe.com/')) {
        window.location.assign(data.url);
      } else {
        setCheckoutMessage('Unexpected checkout URL returned. Please try again.');
      }
    } catch {
      setCheckoutMessage(
        'Could not reach the billing server. Please try again in a moment.',
      );
    } finally {
      if (!modalOpened) {
        setLoadingPlan(null);
      }
    }
  }

  const activeUntilLabel = billing.activeUntil
    ? new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(new Date(billing.activeUntil))
    : null;

  const activePlanName = isLifetime
    ? 'Lifetime Pro'
    : plans.find((p) => p.id === billing.plan)?.name ??
      (billing.plan === 'annual'
        ? 'Annual Pro'
        : billing.plan === 'pass'
          ? '30-Day Exam Pass'
          : 'Monthly Pro');

  const upiNotReady = currency === 'inr' && !billing.razorpayConfigured;
  const stripeNotReady = currency === 'usd' && !billing.stripeConfigured;

  return (
    <div>
      {/* Account status & plan protection card */}
      <div className="mb-5 rounded-2xl border border-[var(--line)] bg-[var(--card-subtle)] p-4 sm:px-5">
        {isLoggedIn ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[var(--ink)]">
                  {billing.registeredName ? `${billing.registeredName} · ` : ''}
                  {billing.registeredEmail}
                </p>
                <p className="text-xs text-[var(--ink-muted)]">
                  Your plan is saved securely to this email — it stays safe even after you log out.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={loggingOut}
              onClick={handleLogoutClick}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {loggingOut ? 'Logging out…' : 'Log out'}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[var(--ink)]">
                  Save &amp; protect your plan with an account
                </p>
                <p className="text-xs text-[var(--ink-muted)]">
                  Log in to restore an existing plan, or create an account before buying or redeeming a code.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenAuth?.('login')}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Log in
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth?.('signup')}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-[var(--acc)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Create account
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--ink-muted)]">
          {currency === 'inr'
            ? 'Pay with UPI (GPay, PhonePe, Paytm, BHIM), cards, or netbanking.'
            : 'International card checkout powered by Stripe.'}
        </p>

        <div
          className="inline-flex rounded-lg bg-[var(--card-subtle)] p-1"
          role="group"
          aria-label="Payment method and currency"
        >
          <button
            type="button"
            onClick={() => handleCurrencyChange('inr')}
            aria-pressed={currency === 'inr'}
            className={`min-h-8 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              currency === 'inr'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            INR (₹ · UPI)
          </button>
          <button
            type="button"
            onClick={() => handleCurrencyChange('usd')}
            aria-pressed={currency === 'usd'}
            className={`min-h-8 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              currency === 'usd'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            USD ($ · Card)
          </button>
        </div>
      </div>

      {billing.subscribed && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--gold)] bg-[var(--card-subtle)] px-5 py-4">
          <div className="flex items-center gap-3 text-sm">
            {isLifetime && (
              <Crown className="h-5 w-5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            )}
            <div>
              <p className="font-semibold text-[var(--ink)]">
                {activePlanName} is active
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                {isLifetime
                  ? 'Saved permanently to your email — no renewals or charges.'
                  : activeUntilLabel
                    ? `Access through ${activeUntilLabel}`
                    : 'Everything is unlocked.'}
              </p>
            </div>
          </div>
          {billing.canManageBilling && !isLifetime && (
            <button
              type="button"
              disabled={openingPortal}
              onClick={handleManageBilling}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {openingPortal ? 'Opening portal…' : 'Manage billing'}
            </button>
          )}
        </div>
      )}

      {/* Free Forever tier summary */}
      <div className="mb-5 rounded-2xl border border-[var(--line)] bg-[var(--card-subtle)] p-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[var(--gold)]">
              Always Free · {currency === 'inr' ? '₹0' : '$0'} forever
            </p>
            <h3 className="mt-0.5 text-base font-semibold text-[var(--ink)]">
              Free Plan includes
            </h3>
          </div>
          <span className="text-xs font-semibold text-[var(--ink-muted)]">
            1-month free trial unlocks everything
          </span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-semibold text-[var(--ink)] sm:grid-cols-4">
          <div className="flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            Mock Tests
          </div>
          <div className="flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            Notes to Quiz
          </div>
          <div className="flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            PYQ Papers
          </div>
          <div className="flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            AI Study Tutor
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = isLifetime || (billing.subscribed && billing.plan === plan.id);
          const isLoading = loadingPlan === plan.id;
          const priceInfo = plan.pricing[currency] ?? plan.pricing.inr;

          return (
            <div
              key={plan.id}
              className={`flex flex-col rounded-2xl border ${compact ? 'p-5' : 'p-6'} ${
                plan.highlighted
                  ? 'border-[var(--gold)] bg-[var(--card-subtle)]'
                  : 'border-[var(--line)] bg-[var(--card)]'
              }`}
            >
              <p
                className={`text-xs font-semibold ${
                  plan.highlighted
                    ? 'text-[var(--gold)]'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {priceInfo.kicker}
              </p>

              <h3 className="mt-1.5 text-xl font-semibold text-[var(--ink)]">
                {plan.name}
              </h3>

              <div className="mt-3 flex items-baseline gap-1 tabular-nums">
                <span className="font-display text-3xl font-semibold text-[var(--ink)]">
                  {priceInfo.displayPrice}
                </span>
                <span className="text-sm text-[var(--ink-muted)]">
                  {plan.cadence}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                {priceInfo.subnote}
              </p>

              <ul className="mt-5 flex-1 space-y-2.5 border-t border-[var(--line)] pt-4 text-sm text-[var(--ink)]">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]"
                      aria-hidden="true"
                    />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={loadingPlan !== null || isCurrent}
                onClick={() => handleSelectPlan(plan.id)}
                className={`mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-default disabled:opacity-65 whitespace-nowrap shrink-0 ${
                  plan.highlighted
                    ? 'bg-[var(--acc)] text-[var(--on)] hover:bg-[var(--acc-hover)]'
                    : 'border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] hover:border-[var(--gold)] hover:bg-[var(--card-subtle)]'
                }`}
              >
                {isLifetime
                  ? 'Unlocked forever'
                  : isCurrent
                    ? 'Current plan'
                    : isLoading
                      ? 'Opening checkout…'
                      : currency === 'inr'
                        ? `Pay ${priceInfo.displayPrice} with UPI`
                        : plan.cta}
              </button>
            </div>
          );
        })}
      </div>

      {/* Secret unlock code section (verified strictly on the server) */}
      {!isLifetime && (
        <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4">
          {!showCodeBox ? (
            <button
              type="button"
              onClick={() => {
                setShowCodeBox(true);
                setCodeMessage('');
              }}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
            >
              <KeyRound className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              Have a secret unlock code?
            </button>
          ) : (
            <form onSubmit={handleRedeemCode} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="lifetime-unlock-code"
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ink)]"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                  Redeem secret unlock code
                </label>
                <button
                  type="button"
                  onClick={() => setShowCodeBox(false)}
                  className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  Hide
                </button>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="lifetime-unlock-code"
                  type="password"
                  autoComplete="off"
                  value={unlockCode}
                  onChange={(e) => {
                    setUnlockCode(e.target.value);
                    if (codeMessage) setCodeMessage('');
                  }}
                  placeholder="Enter unlock code"
                  className="min-h-10 flex-1 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3.5 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--gold)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={redeemingCode}
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[var(--gold)] bg-[var(--card-subtle)] px-4 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--acc)] hover:text-[var(--on)] disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {redeemingCode ? 'Checking…' : 'Unlock'}
                </button>
              </div>
              {codeMessage && (
                <p
                  role="status"
                  className={`text-xs font-medium ${
                    codeSuccess ? 'text-[var(--ok-ink)]' : 'text-[var(--no-ink)]'
                  }`}
                >
                  {codeMessage}
                </p>
              )}
            </form>
          )}
        </div>
      )}

      {checkoutMessage && (
        <div
          role="status"
          className={`mt-5 rounded-xl border px-4 py-3 text-sm font-medium ${
            checkoutSuccess
              ? 'border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)]'
              : 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]'
          }`}
        >
          {checkoutMessage}
        </div>
      )}

      {!checkoutMessage && !isLifetime && upiNotReady && (
        <p className="mt-5 text-center text-xs text-[var(--ink-muted)]">
          {billing.razorpayIssue === 'missing_key_id' ? (
            <>
              Add <span className="font-semibold text-[var(--ink)]">RAZORPAY_KEY_ID</span> (starting with <span className="font-semibold text-[var(--ink)]">rzp_test_</span> or <span className="font-semibold text-[var(--ink)]">rzp_live_</span>) in Settings &gt; Secrets to finish connecting UPI.
            </>
          ) : billing.razorpayIssue === 'missing_key_secret' ? (
            <>
              Add <span className="font-semibold text-[var(--ink)]">RAZORPAY_KEY_SECRET</span> in Settings &gt; Secrets to finish connecting UPI.
            </>
          ) : billing.razorpayIssue === 'invalid_key_id_format' ? (
            <>
              Update <span className="font-semibold text-[var(--ink)]">RAZORPAY_KEY_ID</span> in Settings &gt; Secrets so it starts with <span className="font-semibold text-[var(--ink)]">rzp_test_</span> or <span className="font-semibold text-[var(--ink)]">rzp_live_</span>.
            </>
          ) : (
            <>
              To accept live UPI payments into your Indian bank account, add{' '}
              <span className="font-semibold text-[var(--ink)]">RAZORPAY_KEY_ID</span> and{' '}
              <span className="font-semibold text-[var(--ink)]">RAZORPAY_KEY_SECRET</span> in Settings &gt; Secrets.
            </>
          )}
        </p>
      )}

      {!checkoutMessage && !isLifetime && stripeNotReady && (
        <p className="mt-5 text-center text-xs text-[var(--ink-muted)]">
          {billing.stripeKeyState === 'invalid' ? (
            <>
              Replace <span className="font-semibold text-[var(--ink)]">STRIPE_SECRET_KEY</span> in Settings &gt; Secrets with a real Stripe key starting with <span className="font-semibold text-[var(--ink)]">sk_test_</span> or <span className="font-semibold text-[var(--ink)]">sk_live_</span> to activate card checkout.
            </>
          ) : (
            <>
              International card checkout activates once{' '}
              <span className="font-semibold text-[var(--ink)]">STRIPE_SECRET_KEY</span>{' '}
              is added in Settings &gt; Secrets.
            </>
          )}
        </p>
      )}

      {onOpenSaved && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4 text-xs text-[var(--ink-muted)]">
          <span>Mock Tests, Notes to Quiz, PYQ Papers &amp; AI Tutor are always free forever.</span>
          <button
            type="button"
            onClick={onOpenSaved}
            className="font-semibold text-[var(--ink)] underline underline-offset-4 transition-colors hover:text-[var(--gold)] whitespace-nowrap shrink-0"
          >
            Open saved sets
          </button>
        </div>
      )}
    </div>
  );
}
