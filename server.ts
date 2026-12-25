import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { registerSportsRoutes } from './server/sportsRoutes';
import { registerSportsAccountRoutes } from './server/sportsAccountRoutes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Signing secret for tamper-evident usage & subscription cookie
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const BILLING_COOKIE_NAME = 'ntq_access';
const SESSION_COOKIE_NAME = 'ntq_session';
const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const ACCOUNTS_DATA_DIR = path.resolve(__dirname, 'data');
const ACCOUNTS_DATA_FILE = path.join(ACCOUNTS_DATA_DIR, 'accounts.json');
const MAX_AUTH_ATTEMPTS = 12;
const AUTH_WINDOW_MS = 10 * 60 * 1000;
const authAttempts = new Map<string, { count: number; resetAt: number }>();

const FREE_TRIAL_DAYS = 30;
const FREE_TRIAL_MS = FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000;
const LIFETIME_MS = 100 * 365 * 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_REDEEM_ATTEMPTS = 10;
const REDEEM_WINDOW_MS = 10 * 60 * 1000;
const redeemAttempts = new Map<string, { count: number; resetAt: number }>();

interface StoredAccount {
  email: string;
  name?: string;
  passwordHash: string; // `${saltHex}:${derivedKeyHex}`
  createdAt: number;
  updatedAt: number;
  trialStartedAt: number;
  plan: PlanId | 'lifetime' | null;
  lifetime: boolean;
  activeUntil: number | null;
  paymentProvider?: 'stripe' | 'razorpay' | 'code';
  stripeSessionId?: string;
  stripeCustomerId?: string;
  razorpayPaymentId?: string;
}

interface StoredSession {
  idHash: string;
  email: string;
  createdAt: number;
  expiresAt: number;
}

const accountsByEmail = new Map<string, StoredAccount>();
const sessionsByIdHash = new Map<string, StoredSession>();

function loadAccountsStore(): void {
  try {
    if (!fs.existsSync(ACCOUNTS_DATA_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(ACCOUNTS_DATA_FILE, 'utf8')) as {
      accounts?: StoredAccount[];
      sessions?: StoredSession[];
    };
    const now = Date.now();
    if (Array.isArray(raw.accounts)) {
      for (const acc of raw.accounts) {
        if (acc && typeof acc.email === 'string' && typeof acc.passwordHash === 'string') {
          accountsByEmail.set(acc.email.toLowerCase(), acc);
        }
      }
    }
    if (Array.isArray(raw.sessions)) {
      for (const sess of raw.sessions) {
        if (
          sess &&
          typeof sess.idHash === 'string' &&
          typeof sess.email === 'string' &&
          typeof sess.expiresAt === 'number' &&
          sess.expiresAt > now &&
          accountsByEmail.has(sess.email.toLowerCase())
        ) {
          sessionsByIdHash.set(sess.idHash, sess);
        }
      }
    }
  } catch (err) {
    console.error('Could not load accounts store:', err instanceof Error ? err.message : err);
  }
}

function saveAccountsStore(): void {
  try {
    fs.mkdirSync(ACCOUNTS_DATA_DIR, { recursive: true });
    const now = Date.now();
    for (const [key, sess] of sessionsByIdHash) {
      if (sess.expiresAt <= now) sessionsByIdHash.delete(key);
    }
    const payload = JSON.stringify({
      accounts: Array.from(accountsByEmail.values()),
      sessions: Array.from(sessionsByIdHash.values()),
    });
    const tmpPath = `${ACCOUNTS_DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, ACCOUNTS_DATA_FILE);
  } catch (err) {
    console.error('Could not save accounts store:', err instanceof Error ? err.message : err);
  }
}

loadAccountsStore();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[a-f0-9]+$/i.test(expectedHex)) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function checkRateBucket(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxAttempts: number,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (map.size > 500) {
    for (const [k, entry] of map) {
      if (entry.resetAt <= now) map.delete(k);
    }
  }
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordRateFailure(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  windowMs: number,
): void {
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  entry.count += 1;
}

function createServerSession(res: Response, email: string): void {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const idHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  const now = Date.now();
  sessionsByIdHash.set(idHash, {
    idHash,
    email: email.toLowerCase(),
    createdAt: now,
    expiresAt: now + SESSION_MAX_AGE_MS,
  });
  saveAccountsStore();
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  });
}

function revokeServerSession(req: Request, res: Response): void {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (rawToken) {
    const idHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
    if (sessionsByIdHash.delete(idHash)) {
      saveAccountsStore();
    }
  }
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

function getAuthenticatedAccount(req: Request): StoredAccount | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken || rawToken.length < 20) return null;
  const idHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  const sess = sessionsByIdHash.get(idHash);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    sessionsByIdHash.delete(idHash);
    saveAccountsStore();
    return null;
  }
  return accountsByEmail.get(sess.email) ?? null;
}

function accountToAccessState(acc: StoredAccount): AccessTokenPayload {
  return {
    freeUsed: 0,
    trialStartedAt: acc.trialStartedAt,
    email: acc.email,
    userName: acc.name,
    lifetime: acc.lifetime || undefined,
    plan: acc.lifetime ? 'lifetime' : acc.plan,
    activeUntil: acc.activeUntil,
    paymentProvider: acc.paymentProvider === 'code' ? undefined : acc.paymentProvider,
    stripeSessionId: acc.stripeSessionId,
    stripeCustomerId: acc.stripeCustomerId,
    razorpayPaymentId: acc.razorpayPaymentId,
  };
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254) return null;
  if (!EMAIL_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function sanitizeUserName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/[\r\n\t<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sha256Digest(input: string): Buffer {
  return crypto.createHash('sha256').update(input, 'utf8').digest();
}

function verifyLifetimeUnlockCode(input: string): boolean {
  const configuredCode = cleanEnvValue(process.env.LIFETIME_UNLOCK_CODE) || 'kaddu123';
  const expectedDigest = sha256Digest(configuredCode.toLowerCase());
  const actualDigest = sha256Digest(input.trim().toLowerCase());
  return crypto.timingSafeEqual(expectedDigest, actualDigest);
}

function checkRedeemRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  // Prune expired buckets occasionally to keep memory bounded
  if (redeemAttempts.size > 500) {
    for (const [k, entry] of redeemAttempts) {
      if (entry.resetAt <= now) redeemAttempts.delete(k);
    }
  }
  const entry = redeemAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_REDEEM_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedRedeemAttempt(key: string): void {
  const now = Date.now();
  const entry = redeemAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    redeemAttempts.set(key, { count: 1, resetAt: now + REDEEM_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MAX_NOTES_CHARS = 100000;
const MAX_IMAGES = 12;
const MAX_IMAGE_BASE64_LEN = 10 * 1024 * 1024; // ~7.5MB binary per image
const MAX_BATCH_SIZE = 15;
const MAX_EXCLUDE_ITEMS = 250;

type PlanId = 'monthly' | 'annual' | 'pass';
type CurrencyCode = 'usd' | 'inr';
type StripeKeyState = 'missing' | 'invalid' | 'configured';

interface PlanPriceConfig {
  amountMinor: number; // cents (USD) or paise (INR)
  displayPrice: string;
  subnote: string;
  kicker: string;
}

interface PlanConfig {
  id: PlanId;
  name: string;
  mode: 'subscription' | 'payment';
  interval?: 'month' | 'year';
  durationDays: number;
  cadence: string;
  cta: string;
  highlighted?: boolean;
  features: string[];
  priceEnvKey: string;
  pricing: Record<CurrencyCode, PlanPriceConfig>;
}

const PLAN_CONFIGS: Record<PlanId, PlanConfig> = {
  monthly: {
    id: 'monthly',
    name: 'Monthly Pro',
    mode: 'subscription',
    interval: 'month',
    durationDays: 31,
    cadence: '/ month',
    cta: 'Subscribe Monthly',
    features: [
      'Everything in Free (Mock, Quiz, PYQ & Tutor)',
      '100% Ad-free experience (no ads)',
      'AI Study Notes Generator unlocked',
      'Visual Studio AI Diagrams unlocked',
      'Animated Explainer Videos unlocked',
    ],
    priceEnvKey: 'STRIPE_PRICE_MONTHLY',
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
  annual: {
    id: 'annual',
    name: 'Annual Pro',
    mode: 'subscription',
    interval: 'year',
    durationDays: 366,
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
    priceEnvKey: 'STRIPE_PRICE_ANNUAL',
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
  pass: {
    id: 'pass',
    name: '30-Day Exam Pass',
    mode: 'payment',
    durationDays: 30,
    cadence: '/ 30 days',
    cta: 'Get 30-Day Pass',
    features: [
      'Everything unlocked for 30 days',
      '100% Ad-free experience (no ads)',
      'AI Study Notes Generator unlocked',
      'Visual Studio Diagrams & Videos unlocked',
      'One-time payment — no auto-renewal',
    ],
    priceEnvKey: 'STRIPE_PRICE_PASS',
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
};

const PLAN_ORDER: PlanId[] = ['monthly', 'annual', 'pass'];

interface AccessTokenPayload {
  freeUsed: number;
  trialStartedAt?: number; // epoch ms
  email?: string;
  userName?: string;
  lifetime?: boolean;
  plan: PlanId | 'lifetime' | null;
  activeUntil: number | null; // epoch ms
  paymentProvider?: 'stripe' | 'razorpay';
  stripeSessionId?: string;
  stripeCustomerId?: string;
  razorpayPaymentId?: string;
}

interface IncomingImage {
  mimeType: string;
  data: string;
}

interface GeneratedQuestion {
  q: string;
  options: string[];
  answer: number;
  why: string;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function signPayload(encoded: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
}

function encodeAccessToken(payload: AccessTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(encoded);
  return `${encoded}.${sig}`;
}

function decodeAccessToken(token: string | undefined): AccessTokenPayload {
  const fallback: AccessTokenPayload = {
    freeUsed: 0,
    plan: null,
    activeUntil: null,
  };
  if (!token) return fallback;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return fallback;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(encoded);

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return fallback;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return fallback;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<AccessTokenPayload>;
    const freeUsed =
      typeof parsed.freeUsed === 'number' && Number.isFinite(parsed.freeUsed)
        ? Math.max(0, Math.floor(parsed.freeUsed))
        : 0;
    const trialStartedAt =
      typeof parsed.trialStartedAt === 'number' && Number.isFinite(parsed.trialStartedAt)
        ? parsed.trialStartedAt
        : undefined;
    const email = normalizeEmail(parsed.email) ?? undefined;
    const userName = sanitizeUserName(parsed.userName);
    const lifetime = parsed.lifetime === true || parsed.plan === 'lifetime';
    const plan: PlanId | 'lifetime' | null =
      lifetime
        ? 'lifetime'
        : parsed.plan === 'monthly' ||
            parsed.plan === 'annual' ||
            parsed.plan === 'pass'
          ? parsed.plan
          : null;
    const activeUntil =
      typeof parsed.activeUntil === 'number' && Number.isFinite(parsed.activeUntil)
        ? parsed.activeUntil
        : null;
    const paymentProvider =
      parsed.paymentProvider === 'stripe' || parsed.paymentProvider === 'razorpay'
        ? parsed.paymentProvider
        : undefined;
    const stripeSessionId =
      typeof parsed.stripeSessionId === 'string' ? parsed.stripeSessionId : undefined;
    const stripeCustomerId =
      typeof parsed.stripeCustomerId === 'string' && /^cus_[A-Za-z0-9_]+$/.test(parsed.stripeCustomerId)
        ? parsed.stripeCustomerId
        : undefined;
    const razorpayPaymentId =
      typeof parsed.razorpayPaymentId === 'string' && /^pay_[A-Za-z0-9]+$/.test(parsed.razorpayPaymentId)
        ? parsed.razorpayPaymentId
        : undefined;

    return {
      freeUsed,
      trialStartedAt,
      email,
      userName,
      lifetime: lifetime || undefined,
      plan,
      activeUntil,
      paymentProvider,
      stripeSessionId,
      stripeCustomerId,
      razorpayPaymentId,
    };
  } catch {
    return fallback;
  }
}

function getGuestAccessState(req: Request): AccessTokenPayload {
  const cookies = parseCookies(req.headers.cookie);
  return decodeAccessToken(cookies[BILLING_COOKIE_NAME]);
}

function getAccessState(req: Request): AccessTokenPayload {
  const account = getAuthenticatedAccount(req);
  if (account) {
    return accountToAccessState(account);
  }
  const guest = getGuestAccessState(req);
  // Logged-out browsers only retain anonymous trial tracking, never paid/account plans
  return {
    freeUsed: 0,
    trialStartedAt: guest.trialStartedAt,
    plan: null,
    activeUntil: null,
  };
}

function setAccessCookie(res: Response, payload: AccessTokenPayload): void {
  const value = encodeAccessToken(payload);
  res.cookie(BILLING_COOKIE_NAME, value, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 365 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function isSubscriptionActive(state: AccessTokenPayload): boolean {
  if (state.lifetime) return true;
  if (!state.plan || !state.activeUntil) return false;
  return state.activeUntil > Date.now();
}

const STRIPE_SECRET_KEY_PATTERN = /^(?:sk|rk)_(?:test|live)_[A-Za-z0-9_]{10,}$/;
const STRIPE_PRICE_ID_PATTERN = /^price_[A-Za-z0-9_]+$/;

function getStripeKeyState(): StripeKeyState {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return 'missing';
  if (!STRIPE_SECRET_KEY_PATTERN.test(key)) return 'invalid';
  return 'configured';
}

function getValidStripeSecretKey(): string | null {
  return getStripeKeyState() === 'configured'
    ? process.env.STRIPE_SECRET_KEY!.trim()
    : null;
}

const RAZORPAY_KEY_ID_PATTERN = /^rzp_(?:test|live)_[A-Za-z0-9_-]{6,}$/;

type RazorpayIssue =
  | 'missing_both'
  | 'missing_key_id'
  | 'missing_key_secret'
  | 'invalid_key_id_format'
  | null;

function cleanEnvValue(value: string | undefined): string {
  if (!value) return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

function getRazorpayDiagnostics(): {
  state: StripeKeyState;
  issue: RazorpayIssue;
} {
  const keyId = cleanEnvValue(process.env.RAZORPAY_KEY_ID);
  const keySecret = cleanEnvValue(process.env.RAZORPAY_KEY_SECRET);
  if (!keyId && !keySecret) return { state: 'missing', issue: 'missing_both' };
  if (!keyId) return { state: 'invalid', issue: 'missing_key_id' };
  if (!RAZORPAY_KEY_ID_PATTERN.test(keyId)) {
    return { state: 'invalid', issue: 'invalid_key_id_format' };
  }
  if (!keySecret) return { state: 'invalid', issue: 'missing_key_secret' };
  return { state: 'configured', issue: null };
}

function getRazorpayKeyState(): StripeKeyState {
  return getRazorpayDiagnostics().state;
}

function getValidRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  if (getRazorpayDiagnostics().state !== 'configured') return null;
  return {
    keyId: cleanEnvValue(process.env.RAZORPAY_KEY_ID),
    keySecret: cleanEnvValue(process.env.RAZORPAY_KEY_SECRET),
  };
}

function getValidStripePriceId(envKey: string): string | null {
  const val = process.env[envKey]?.trim();
  if (!val || !STRIPE_PRICE_ID_PATTERN.test(val)) {
    return null;
  }
  return val;
}

function verifyStripeSignature(
  rawBody: Buffer,
  sigHeader: string | undefined,
  secret: string,
): boolean {
  if (!sigHeader) return false;
  const parts = sigHeader.split(',');
  let timestamp = '';
  const signatures: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't') timestamp = val;
    if (key === 'v1' && val) signatures.push(val);
  }

  if (!timestamp || signatures.length === 0 || !/^\d+$/.test(timestamp)) {
    return false;
  }

  const tsSec = Number(timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsSec) > 300) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(signedPayload, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');

  return signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, 'utf8');
    return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
  });
}

function buildPublicPlanCatalog() {
  return PLAN_ORDER.map((id) => {
    const p = PLAN_CONFIGS[id];
    return {
      id: p.id,
      name: p.name,
      mode: p.mode,
      cadence: p.cadence,
      cta: p.cta,
      highlighted: Boolean(p.highlighted),
      features: p.features,
      pricing: p.pricing,
    };
  });
}

function getTrialInfo(state: AccessTokenPayload): {
  trialActive: boolean;
  trialEndsAt: number | null;
  trialDaysLeft: number;
} {
  if (!state.trialStartedAt) {
    // New visitor qualifies for a fresh 1-month (30-day) free trial starting now
    return {
      trialActive: true,
      trialEndsAt: Date.now() + FREE_TRIAL_MS,
      trialDaysLeft: FREE_TRIAL_DAYS,
    };
  }
  const trialEndsAt = state.trialStartedAt + FREE_TRIAL_MS;
  const remainingMs = trialEndsAt - Date.now();
  if (remainingMs <= 0) {
    return { trialActive: false, trialEndsAt, trialDaysLeft: 0 };
  }
  return {
    trialActive: true,
    trialEndsAt,
    trialDaysLeft: Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000))),
  };
}

function hasFullAccess(state: AccessTokenPayload): boolean {
  // Mock Tests, Notes to Quiz, PYQ Papers, and AI Tutor are always free.
  // Pro features (AI Notes Generator, Visual Studio Diagrams & Explainer Videos)
  // are unlocked during the 1-month (30-day) free trial or with an active subscription.
  return isSubscriptionActive(state) || getTrialInfo(state).trialActive;
}

function buildPublicBillingStatus(state: AccessTokenPayload, loggedIn = false) {
  const isLifetime = Boolean(state.lifetime);
  const subscribed = isSubscriptionActive(state);
  const trial = getTrialInfo(state);
  const trialActive = !subscribed && trial.trialActive;
  const stripeKeyState = getStripeKeyState();
  const stripeConfigured = stripeKeyState === 'configured';
  const rzp = getRazorpayDiagnostics();
  const razorpayKeyState = rzp.state;
  const razorpayConfigured = razorpayKeyState === 'configured';
  const registeredEmail = loggedIn ? state.email ?? null : null;
  const registeredName = loggedIn ? state.userName ?? null : null;
  return {
    trialDays: FREE_TRIAL_DAYS,
    trialActive,
    trialEndsAt: subscribed ? null : trial.trialEndsAt,
    trialDaysLeft: subscribed ? 0 : trial.trialDaysLeft,
    hasAccess: subscribed || trialActive,
    subscribed,
    isLifetime,
    adFree: subscribed || isLifetime,
    plan: isLifetime ? 'lifetime' : subscribed ? state.plan : null,
    activeUntil: isLifetime ? null : subscribed ? state.activeUntil : null,
    emailRegistered: Boolean(registeredEmail),
    loggedIn,
    registeredEmail,
    registeredName,
    stripeConfigured,
    stripeKeyState,
    razorpayConfigured,
    razorpayKeyState,
    razorpayIssue: rzp.issue,
    canManageBilling: Boolean(loggedIn && subscribed && !isLifetime && state.stripeCustomerId && stripeConfigured),
    plans: buildPublicPlanCatalog(),
  };
}

function verifyRequestOrigin(req: Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.length > 0) {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = req.headers['x-forwarded-host'];
    const hostHeader =
      (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ||
      req.headers.host ||
      '';
    const expectedHost = hostHeader.split(',')[0].trim();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

function getTrustedAppBaseUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/+$/, '');
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto) ||
    req.protocol ||
    'https';
  const forwardedHost = req.headers['x-forwarded-host'];
  const host =
    (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ||
    req.headers.host ||
    `localhost:${PORT}`;
  const safeHost = host.split(',')[0].trim();
  const safeProto = proto.split(',')[0].trim() === 'http' ? 'http' : 'https';
  return `${safeProto}://${safeHost}`;
}

type AiQualityMode = 'fast' | 'best';

function parseQualityMode(value: unknown): AiQualityMode {
  return value === 'best' ? 'best' : 'fast';
}

function getAiModelConfig(quality: AiQualityMode): {
  model: string;
  thinkingLevel: 'minimal' | 'low' | 'medium';
} {
  // Use gemini-3.5-flash-lite as primary across both modes: verified high quota on free tier,
  // supports minimal/low/medium/high thinking, structured JSON, and fast streaming without 20/day caps.
  if (quality === 'best') {
    return { model: 'gemini-3.5-flash-lite', thinkingLevel: 'medium' };
  }
  return { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' };
}

const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;
const modelCooldownUntil = new Map<string, number>();

// Lightweight FIFO semaphore so parallel mock/quiz batches glide smoothly without burst 429s
const MAX_CONCURRENT_GEMINI = 3;
let activeGeminiCalls = 0;
const geminiQueue: Array<() => void> = [];

async function withGeminiSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeGeminiCalls >= MAX_CONCURRENT_GEMINI) {
    await new Promise<void>((resolve) => geminiQueue.push(resolve));
  }
  activeGeminiCalls++;
  try {
    return await fn();
  } finally {
    activeGeminiCalls--;
    const next = geminiQueue.shift();
    if (next) next();
  }
}

function getErrStatus(err: unknown): number {
  return err && typeof err === 'object' && 'status' in err
    ? Number((err as { status?: unknown }).status)
    : 0;
}

function isRateLimitErr(err: unknown): boolean {
  const status = getErrStatus(err);
  const msg = err instanceof Error ? err.message : '';
  return status === 429 || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg);
}

function isRetryableErr(err: unknown): boolean {
  const status = getErrStatus(err);
  return (
    isRateLimitErr(err) ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

function markModelCooldown(model: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : '';
  // If error explicitly says "per day", cool down for 30 min; otherwise short 45s cooldown.
  const isDaily = /per day|daily/i.test(msg);
  const ms = isDaily ? 30 * 60 * 1000 : 45 * 1000;
  modelCooldownUntil.set(model, Date.now() + ms);
}

function isModelAvailable(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return true;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return true;
  }
  return false;
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const rec = interaction as {
    output_text?: unknown;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (typeof rec.output_text === 'string' && rec.output_text.trim()) {
    return rec.output_text.trim();
  }
  if (Array.isArray(rec.steps)) {
    let combined = '';
    for (const step of rec.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === 'text' && typeof block.text === 'string') {
            combined += block.text;
          }
        }
      }
    }
    return combined.trim();
  }
  return '';
}

async function createInteractionResilient<T = unknown>(
  ai: GoogleGenAI,
  preferredModel: string,
  buildParams: (model: string, thinkingOverride?: 'minimal' | 'low' | 'medium') => Record<string, unknown>,
  maxAttempts = 3,
): Promise<T> {
  return withGeminiSlot(async () => {
    const candidates = [
      preferredModel,
      ...FALLBACK_MODELS.filter((m) => m !== preferredModel),
    ];
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const available = candidates.filter((m) => isModelAvailable(m));
      const model = available[0] ?? candidates[0];
      const thinkingOverride = attempt >= 2 ? 'minimal' : undefined;

      try {
        const result = await ai.interactions.create(
          buildParams(model, thinkingOverride) as Parameters<typeof ai.interactions.create>[0],
        );
        return result as T;
      } catch (err) {
        lastError = err;
        if (isRateLimitErr(err)) {
          markModelCooldown(model, err);
        }
        const retryable = isRetryableErr(err);
        if (!retryable || attempt === maxAttempts) {
          throw err;
        }
        const baseDelay = isRateLimitErr(err) ? 550 * attempt : 400 * attempt;
        const jitter = Math.floor(Math.random() * 250);
        await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
      }
    }

    throw lastError;
  });
}

let sharedGeminiClient: GoogleGenAI | null = null;
let sharedGeminiKey = '';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  if (!sharedGeminiClient || sharedGeminiKey !== apiKey) {
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    sharedGeminiKey = apiKey;
  }
  return sharedGeminiClient;
}

// Dedicated v1beta clients for Gemini Live API (BidiGenerateContent) and TTS/Transcription
let sharedLiveClient: GoogleGenAI | null = null;
let sharedLiveKey = '';
function getLiveGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  if (!sharedLiveClient || sharedLiveKey !== apiKey) {
    sharedLiveClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    sharedLiveKey = apiKey;
  }
  return sharedLiveClient;
}

let sharedAudioClient: GoogleGenAI | null = null;
let sharedAudioKey = '';
function getAudioGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  if (!sharedAudioClient || sharedAudioKey !== apiKey) {
    sharedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    sharedAudioKey = apiKey;
  }
  return sharedAudioClient;
}

const ALLOWED_TUTOR_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon']);
function sanitizeTutorVoice(value: unknown): string {
  if (typeof value === 'string' && ALLOWED_TUTOR_VOICES.has(value.trim())) {
    return value.trim();
  }
  return 'Zephyr';
}

function buildTutorSystemInstruction(params: {
  contextNotes: string;
  language?: string;
  spoken?: boolean;
}): string {
  const { contextNotes, language, spoken = false } = params;
  return [
    'You are a warm, sharp, super-fast personal AI tutor talking directly with a student.',
    'Answer every question clearly, accurately, and immediately — covering exams, science, math, geography, history, polity, economics, coding, languages, and general knowledge.',
    language && language.trim()
      ? `Default to ${language.trim()} unless the student speaks or writes in another language, then match the student’s language naturally (English, Hindi, Hinglish, or regional language).`
      : 'Always reply directly in the exact language the student uses (English, Hindi, Hinglish, or regional language).',
    spoken
      ? 'You are in a live voice conversation. Speak naturally like a friendly teacher: lead with the direct answer in the first sentence, keep replies crisp and conversational (typically 2 to 4 short sentences unless asked to explain deeply), never read markdown symbols, and invite a quick follow-up when helpful.'
      : 'Lead with the direct answer immediately, then give concise step-by-step reasoning and one clear example or memory trick when helpful. Avoid raw markdown symbols like ** or ###.',
    contextNotes
      ? `When relevant, prioritize facts and explanations from the student’s current study notes below:\n${contextNotes}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function isAllowedUpgradeOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = req.headers['x-forwarded-host'];
    const hostHeader =
      (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ||
      req.headers.host ||
      '';
    const expectedHost = hostHeader.split(',')[0].trim();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

// Fast in-memory LRU cache (SHA-256 keyed, 2-hour TTL, max 500 entries)
const CACHE_MAX_ENTRIES = 500;
const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const responseCache = new Map<string, { expiresAt: number; value: unknown }>();

function makeCacheKey(namespace: string, payload: unknown): string {
  return `${namespace}:${crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')}`;
}

function getCachedValue<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    responseCache.delete(key);
    return null;
  }
  // Refresh LRU recency
  responseCache.delete(key);
  responseCache.set(key, entry);
  return entry.value as T;
}

function setCachedValue(key: string, value: unknown): void {
  if (responseCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) {
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

function sanitizeSvgMarkup(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return '';
  let svg = match[0];

  // Strip dangerous elements
  svg = svg.replace(
    /<\s*(script|foreignObject|iframe|object|embed|link|meta|base)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi,
    '',
  );
  svg = svg.replace(
    /<\s*(script|foreignObject|iframe|object|embed|link|meta|base)\b[^>]*\/?>/gi,
    '',
  );
  // Strip inline event handlers
  svg = svg.replace(/\s+on[a-z0-9_-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Strip javascript: / data:text/html / external http(s) hrefs
  svg = svg.replace(
    /\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript:|data:text\/html|https?:\/\/)[^"]*"|'\s*(?:javascript:|data:text\/html|https?:\/\/)[^']*')/gi,
    '',
  );
  // Ensure xmlns and crisp viewBox exist
  if (!/\bxmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg viewBox="0 0 960 540"');
  }
  return svg;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function parseMcqsFromPaperText(text: string): GeneratedQuestion[] {
  const questions: GeneratedQuestion[] = [];
  const seen = new Set<string>();
  const blocks = text.split(/(?=(?:^|\n)\s*(?:Q(?:uestion)?\s*)?\d{1,2}\s*[.)]\s+)/i);

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    const qMatch = trimmed.match(/^(?:Q(?:uestion)?\s*)?\d{1,2}\s*[.)]\s*([\s\S]*?)(?=\n\s*(?:\(?[A-D]\)?[.)]|Option\s+[A-D]))/i);
    if (!qMatch) continue;
    const q = qMatch[1].replace(/\s+/g, ' ').trim();
    if (q.length < 8 || seen.has(q.toLowerCase())) continue;

    const optA = trimmed.match(/\n\s*\(?A\)?[.)]\s*([^\n]+)/i);
    const optB = trimmed.match(/\n\s*\(?B\)?[.)]\s*([^\n]+)/i);
    const optC = trimmed.match(/\n\s*\(?C\)?[.)]\s*([^\n]+)/i);
    const optD = trimmed.match(/\n\s*\(?D\)?[.)]\s*([^\n]+)/i);
    if (!optA || !optB || !optC || !optD) continue;

    const options = [optA[1], optB[1], optC[1], optD[1]].map((s) => s.trim()).filter(Boolean);
    if (options.length !== 4) continue;

    const ansMatch = trimmed.match(/(?:Answer|Ans|Correct(?:\s+Answer)?)\s*[:\-]\s*\(?([A-D])\)?/i);
    if (!ansMatch) continue;
    const answerIdx = 'ABCD'.indexOf(ansMatch[1].toUpperCase());
    if (answerIdx < 0 || answerIdx > 3) continue;

    const expMatch = trimmed.match(/(?:Explanation|Solution|Reason|Why)\s*[:\-]\s*([\s\S]*?)(?=\n\s*$|$)/i);
    const why = expMatch ? expMatch[1].replace(/\s+/g, ' ').trim().slice(0, 400) : '';

    seen.add(q.toLowerCase());
    questions.push({ q, options, answer: answerIdx, why });
    if (questions.length >= 25) break;
  }

  return questions;
}

function sanitizeQuestions(raw: unknown, maxCount: number): GeneratedQuestion[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const results: GeneratedQuestion[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    const q = typeof candidate.q === 'string' ? candidate.q.trim() : '';
    if (!q || seen.has(q.toLowerCase())) continue;

    if (!Array.isArray(candidate.options)) continue;
    const options = candidate.options
      .filter((opt): opt is string => typeof opt === 'string')
      .map((opt) => opt.trim())
      .filter((opt) => opt.length > 0);

    if (options.length < 2 || options.length > 6) continue;

    const answer = candidate.answer;
    if (
      typeof answer !== 'number' ||
      !Number.isInteger(answer) ||
      answer < 0 ||
      answer >= options.length
    ) {
      continue;
    }

    const why =
      typeof candidate.why === 'string' ? candidate.why.trim() : '';

    seen.add(q.toLowerCase());
    results.push({ q, options, answer, why });
    if (results.length >= maxCount) break;
  }

  return results;
}

function parseJsonArray(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    return JSON.parse(trimmed);
  } catch {
    const cleaned = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    return JSON.parse(cleaned);
  }
}

async function createQuizBatchWithRetry(
  ai: GoogleGenAI,
  params: {
    notes: string;
    images: IncomingImage[];
    count: number;
    excludeQuestions: string[];
    quality?: AiQualityMode;
    focusAngle?: string;
  },
): Promise<GeneratedQuestion[]> {
  const { notes, images, count, excludeQuestions, quality = 'fast', focusAngle = '' } = params;
  const modelCfg = getAiModelConfig(quality);

  const excludeSection =
    excludeQuestions.length > 0
      ? `\nDo not repeat or reword any of these earlier questions:\n${JSON.stringify(excludeQuestions)}\n`
      : '';

  const angleSection = focusAngle ? `\nFocus area for this batch: ${focusAngle}\n` : '';

  const promptText = [
    `Write up to ${count} multiple-choice questions that test ONLY facts, concepts, definitions, or details present in the notes below and in any attached photos of notes.`,
    `Use the same language as the notes (or photos if no text notes are provided).`,
    `Each question must have exactly 4 distinct answer options, one unambiguously correct option, a 0-based integer "answer" index pointing to the correct option, and a brief clear "why" explanation grounded directly in the notes.`,
    `If the notes and photos have nothing new left to ask beyond the earlier questions, return an empty JSON array [].`,
    angleSection,
    excludeSection,
    notes ? `NOTES:\n${notes}` : 'NOTES: (Refer strictly to the attached photos of notes.)',
  ]
    .filter(Boolean)
    .join('\n\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [
    ...images.map((img) => ({
      type: 'image' as const,
      mime_type: img.mimeType,
      data: img.data,
    })),
    { type: 'text' as const, text: promptText },
  ];

  const interaction = await createInteractionResilient(
    ai,
    modelCfg.model,
    (model, thinkingOverride) => ({
      model,
      system_instruction:
        'You are an accurate, fast study-question writer. Generate concise, fair, non-repetitive multiple-choice questions strictly grounded in the provided notes and images. Never invent outside facts.',
      input: inputBlocks,
      store: false,
      generation_config: {
        thinking_level: thinkingOverride ?? modelCfg.thinkingLevel,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              q: { type: 'string', description: 'The question text.' },
              options: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly four distinct answer options.',
              },
              answer: {
                type: 'integer',
                description: '0-based index of the correct option in options.',
              },
              why: {
                type: 'string',
                description: 'Brief explanation citing the fact from the notes.',
              },
            },
            required: ['q', 'options', 'answer', 'why'],
          },
        },
      },
    }),
    3,
  );

  const rawText = extractInteractionText(interaction) || '[]';
  const parsed = parseJsonArray(rawText);
  return sanitizeQuestions(parsed, count);
}

function mapErrorResponse(err: unknown): { status: number; message: string } {
  if (err instanceof Error && err.message === 'MISSING_API_KEY') {
    return {
      status: 500,
      message:
        'The Gemini API key is not configured. Check Settings > Secrets to make sure GEMINI_API_KEY is set.',
    };
  }

  const rawStatus =
    err && typeof err === 'object' && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;
  const rawMessage = err instanceof Error ? err.message : '';

  if (
    rawStatus === 403 ||
    /PERMISSION_DENIED|API_KEY_INVALID/i.test(rawMessage)
  ) {
    return {
      status: rawStatus === 403 ? 403 : 400,
      message:
        'Your API key could not be verified. Please check GEMINI_API_KEY in the Settings > Secrets panel.',
    };
  }

  if (rawStatus === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMessage)) {
    return {
      status: 429,
      message: 'The AI is momentarily busy. Please wait 2–3 seconds and click again.',
    };
  }

  if (rawStatus === 400 && /image|mime/i.test(rawMessage)) {
    return {
      status: 400,
      message:
        'One of the photos could not be read. Try fewer or clearer JPEG/PNG photos.',
    };
  }

  return {
    status: 502,
    message:
      'Couldn’t write the questions right now. Try again in a moment, or use fewer or clearer photos.',
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  // Stripe webhook endpoint (must receive raw body before express.json)
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json' }),
    (req: Request, res: Response) => {
      const webhookSecret = cleanEnvValue(process.env.STRIPE_WEBHOOK_SECRET);
      if (!webhookSecret) {
        res.status(503).json({ error: 'Stripe webhook secret is not configured.' });
        return;
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      const sigHeader = req.headers['stripe-signature'];
      const sig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;

      if (!verifyStripeSignature(rawBody, sig, webhookSecret)) {
        res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
        return;
      }

      try {
        const event = JSON.parse(rawBody.toString('utf8')) as {
          id?: string;
          type?: string;
        };
        if (event.type) {
          console.log(`Stripe webhook verified: ${event.type}`);
        }
        res.json({ received: true });
      } catch {
        res.status(400).json({ error: 'Invalid webhook payload.' });
      }
    },
  );

  // Razorpay webhook endpoint (must receive raw body before express.json)
  app.post(
    '/api/billing/razorpay/webhook',
    express.raw({ type: 'application/json' }),
    (req: Request, res: Response) => {
      const webhookSecret = cleanEnvValue(process.env.RAZORPAY_WEBHOOK_SECRET);
      if (!webhookSecret) {
        res.status(503).json({ error: 'Razorpay webhook secret is not configured.' });
        return;
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      const sigHeader = req.headers['x-razorpay-signature'];
      const sig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
      if (!sig || !/^[a-f0-9]{64}$/i.test(sig)) {
        res.status(400).json({ error: 'Invalid Razorpay webhook signature.' });
        return;
      }

      const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBody)
        .digest('hex');
      const sigBuf = Buffer.from(sig.toLowerCase(), 'utf8');
      const expBuf = Buffer.from(expected.toLowerCase(), 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        res.status(400).json({ error: 'Invalid Razorpay webhook signature.' });
        return;
      }

      try {
        const event = JSON.parse(rawBody.toString('utf8')) as { event?: string };
        if (event.event) {
          console.log(`Razorpay webhook verified: ${event.event}`);
        }
        res.json({ received: true });
      } catch {
        res.status(400).json({ error: 'Invalid webhook payload.' });
      }
    },
  );

  // Lightweight gzip compression for JSON & text API responses (zero extra deps)
  app.use((req: Request, res: Response, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(accept) || req.path.includes('webhook')) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.headersSent) return origJson(body);
      const serialized = Buffer.from(JSON.stringify(body), 'utf8');
      if (serialized.length < 1024) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.send(serialized);
      }
      zlib.gzip(serialized, { level: 1 }, (err, compressed) => {
        if (err || res.headersSent) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.send(serialized);
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        res.send(compressed);
      });
      return res;
    };
    next();
  });

  app.use(express.json({ limit: '40mb' }));

  // Current trial, usage & subscription status (starts 30-day free trial automatically)
  app.get('/api/billing/status', (req: Request, res: Response) => {
    const account = getAuthenticatedAccount(req);
    if (account) {
      res.json(buildPublicBillingStatus(accountToAccessState(account), true));
      return;
    }
    let state = getAccessState(req);
    if (!state.trialStartedAt) {
      state = {
        ...state,
        trialStartedAt: Date.now(),
      };
      setAccessCookie(res, state);
    }
    res.json(buildPublicBillingStatus(state, false));
  });

  // Current authenticated user info
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const account = getAuthenticatedAccount(req);
    if (!account) {
      const guest = getAccessState(req);
      res.json({ loggedIn: false, billing: buildPublicBillingStatus(guest, false) });
      return;
    }
    res.json({
      loggedIn: true,
      user: { email: account.email, name: account.name ?? null },
      billing: buildPublicBillingStatus(accountToAccessState(account), true),
    });
  });

  // Create a password-protected account tied to email (protects and saves plan across logout/login)
  app.post('/api/auth/signup', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const email = normalizeEmail(body?.email);
    const password = typeof body?.password === 'string' ? body.password : '';
    const name = sanitizeUserName(body?.name);

    if (!email) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const rateKey = `signup:${req.ip || 'unknown'}:${email}`;
    const rate = checkRateBucket(authAttempts, rateKey, MAX_AUTH_ATTEMPTS);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many attempts. Please wait ${rate.retryAfterSec} seconds and try again.`,
      });
      return;
    }

    if (accountsByEmail.has(email)) {
      recordRateFailure(authAttempts, rateKey, AUTH_WINDOW_MS);
      res.status(409).json({
        code: 'ACCOUNT_EXISTS',
        error: 'An account with this email already exists. Please log in instead.',
      });
      return;
    }

    // Smoothly migrate any verified plan from a legacy cookie ONLY when the email matches exactly
    const guestCookie = getGuestAccessState(req);
    const legacyMatch = guestCookie.email === email;
    const now = Date.now();
    const account: StoredAccount = {
      email,
      name,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
      trialStartedAt: guestCookie.trialStartedAt ?? now,
      plan: legacyMatch ? guestCookie.plan : null,
      lifetime: legacyMatch ? Boolean(guestCookie.lifetime) : false,
      activeUntil: legacyMatch ? guestCookie.activeUntil : null,
      paymentProvider: legacyMatch ? guestCookie.paymentProvider : undefined,
      stripeSessionId: legacyMatch ? guestCookie.stripeSessionId : undefined,
      stripeCustomerId: legacyMatch ? guestCookie.stripeCustomerId : undefined,
      razorpayPaymentId: legacyMatch ? guestCookie.razorpayPaymentId : undefined,
    };

    accountsByEmail.set(email, account);
    createServerSession(res, email);

    // Strip any plan/email fields from guest cookie so logging out protects the account plan
    setAccessCookie(res, {
      freeUsed: 0,
      trialStartedAt: account.trialStartedAt,
      plan: null,
      activeUntil: null,
    });

    res.status(201).json({
      loggedIn: true,
      user: { email: account.email, name: account.name ?? null },
      billing: buildPublicBillingStatus(accountToAccessState(account), true),
    });
  });

  // Log in to an existing email account and restore its saved plan
  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const email = normalizeEmail(body?.email);
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Please enter both your email and password.' });
      return;
    }

    const rateKey = `login:${req.ip || 'unknown'}:${email}`;
    const rate = checkRateBucket(authAttempts, rateKey, MAX_AUTH_ATTEMPTS);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many login attempts. Please wait ${rate.retryAfterSec} seconds and try again.`,
      });
      return;
    }

    const account = accountsByEmail.get(email);
    if (!account || !verifyPassword(password, account.passwordHash)) {
      recordRateFailure(authAttempts, rateKey, AUTH_WINDOW_MS);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    authAttempts.delete(rateKey);
    createServerSession(res, account.email);

    // Ensure guest cookie carries no stale plan data from another session
    setAccessCookie(res, {
      freeUsed: 0,
      trialStartedAt: account.trialStartedAt,
      plan: null,
      activeUntil: null,
    });

    res.json({
      loggedIn: true,
      user: { email: account.email, name: account.name ?? null },
      billing: buildPublicBillingStatus(accountToAccessState(account), true),
    });
  });

  // Log out (revokes session cookie while keeping the user's plan safely stored on their email account)
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const prevAccount = getAuthenticatedAccount(req);
    revokeServerSession(req, res);

    // Keep only anonymous trial timestamp in the guest cookie; plan stays locked inside the account
    const guestState: AccessTokenPayload = {
      freeUsed: 0,
      trialStartedAt: prevAccount?.trialStartedAt ?? getGuestAccessState(req).trialStartedAt ?? Date.now(),
      plan: null,
      activeUntil: null,
    };
    setAccessCookie(res, guestState);

    res.json({
      loggedOut: true,
      billing: buildPublicBillingStatus(guestState, false),
    });
  });

  // Legacy endpoints kept safe and informative
  app.post('/api/auth/register-email', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    res.status(400).json({
      code: 'PASSWORD_REQUIRED',
      error: 'Please create an account with a password or log in to protect and save your plan.',
    });
  });

  app.post('/api/auth/clear-email', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    revokeServerSession(req, res);
    const guestState: AccessTokenPayload = {
      freeUsed: 0,
      trialStartedAt: getGuestAccessState(req).trialStartedAt ?? Date.now(),
      plan: null,
      activeUntil: null,
    };
    setAccessCookie(res, guestState);
    res.json({
      cleared: true,
      billing: buildPublicBillingStatus(guestState, false),
    });
  });

  // Redeem secret lifetime unlock code (strictly server-verified, saved to logged-in email account)
  app.post('/api/billing/redeem-code', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const account = getAuthenticatedAccount(req);
    if (!account) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Please log in or create an account before redeeming an unlock code.',
      });
      return;
    }

    const rateKey = `${req.ip || 'unknown'}:${account.email}`;
    const rate = checkRedeemRateLimit(rateKey);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many attempts. Please wait ${rate.retryAfterSec} seconds and try again.`,
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawCode = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!rawCode || rawCode.length > 64) {
      recordFailedRedeemAttempt(rateKey);
      res.status(400).json({ error: 'Please enter a valid unlock code.' });
      return;
    }

    if (!verifyLifetimeUnlockCode(rawCode)) {
      recordFailedRedeemAttempt(rateKey);
      res.status(400).json({ error: 'Invalid unlock code. Please check and try again.' });
      return;
    }

    redeemAttempts.delete(rateKey);
    account.lifetime = true;
    account.plan = 'lifetime';
    account.activeUntil = Date.now() + LIFETIME_MS;
    account.paymentProvider = 'code';
    account.updatedAt = Date.now();
    saveAccountsStore();

    res.json({
      activated: true,
      billing: buildPublicBillingStatus(accountToAccessState(account), true),
    });
  });

  // Stream AI-generated study notes for any topic (helps people get notes instantly)
  app.post('/api/notes/generate', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    let state = getAccessState(req);
    if (!isSubscriptionActive(state) && !state.trialStartedAt) {
      state = { ...state, trialStartedAt: Date.now() };
      setAccessCookie(res, state);
    }
    if (!hasFullAccess(state)) {
      res.status(402).json({
        code: 'TRIAL_ENDED',
        error: 'Your 1-month free trial has ended. Subscribe to unlock AI Study Notes, Visual Diagrams, and Explainer Videos. Mock Tests, Notes to Quiz, PYQ, and Tutor remain free forever.',
        billing: buildPublicBillingStatus(state),
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const topic = typeof body?.topic === 'string' ? body.topic.trim().slice(0, 300) : '';
    const level = typeof body?.level === 'string' ? body.level.trim().slice(0, 60) : 'College';
    const language = typeof body?.language === 'string' ? body.language.trim().slice(0, 60) : 'English';
    const quality = parseQualityMode(body?.quality);
    const modelCfg = getAiModelConfig(quality);

    if (topic.length < 2) {
      res.status(400).json({ error: 'Enter a topic to write study notes for.' });
      return;
    }

    try {
      const cacheKey = makeCacheKey('notes', {
        topic: topic.toLowerCase(),
        level,
        language,
        quality,
      });
      const cachedNotes = getCachedValue<string>(cacheKey);
      if (cachedNotes) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        res.write(`data: ${JSON.stringify({ text: cachedNotes, cached: true })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true, cached: true })}\n\n`);
        res.end();
        return;
      }

      const ai = getGeminiClient();
      const prompt = [
        `Write clear, accurate, exam-ready study notes on: "${topic}".`,
        `Target level: ${level}.`,
        `Language: ${language}.`,
        `Format cleanly with plain headings (no # markdown symbols or ** bold asterisks) and short bullet points using "- ".`,
        `Include: Overview, Key Concepts, Important Definitions or Formulas (if relevant), Practical Examples, and a Quick Revision Summary.`,
        `Keep the notes crisp, easy to scan, and directly ready to turn into multiple-choice quiz questions.`,
      ].join('\n');

      // Open the Gemini stream BEFORE flushing headers so retries/fallbacks succeed transparently.
      const stream = await createInteractionResilient<AsyncIterable<{
        event_type?: string;
        delta?: { type?: string; text?: string };
      }>>(
        ai,
        modelCfg.model,
        (model, thinkingOverride) => ({
          model,
          system_instruction:
            'You are an experienced teacher writing crisp, well-structured, accurate study notes that students can learn from quickly and turn into quizzes. Avoid markdown noise like ** or ###.',
          input: prompt,
          generation_config: {
            thinking_level: thinkingOverride ?? (quality === 'best' ? 'low' : 'minimal'),
          },
          stream: true,
          store: false,
        }),
        3,
      );

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      let fullText = '';
      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          fullText += event.delta.text;
          res.write(`data: ${JSON.stringify({ text: event.delta.text })}\n\n`);
        }
      }
      if (fullText.trim().length > 80) {
        setCachedValue(cacheKey, fullText);
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const mapped = mapErrorResponse(err);
      if (!res.headersSent) {
        res.status(mapped.status).json({ error: mapped.message });
      } else {
        res.write(`data: ${JSON.stringify({ error: mapped.message })}\n\n`);
        res.end();
      }
    }
  });

  // Stream AI Study Tutor chat grounded in optional notes or question context
  app.post('/api/tutor/chat', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    let state = getAccessState(req);
    if (!isSubscriptionActive(state) && !state.trialStartedAt) {
      state = { ...state, trialStartedAt: Date.now() };
      setAccessCookie(res, state);
    }
    // AI Study Tutor is always free on the Free plan.

    const body = req.body as Record<string, unknown> | undefined;
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const contextNotes =
      typeof body?.notes === 'string' ? body.notes.trim().slice(0, 8000) : '';
    const language =
      typeof body?.language === 'string' ? body.language.trim().slice(0, 40) : '';
    const spokenMode = body?.spoken === true;

    const validMessages = rawMessages
      .filter((m): m is { role: 'user' | 'assistant'; text: string } => {
        if (!m || typeof m !== 'object') return false;
        const msg = m as Record<string, unknown>;
        return (
          (msg.role === 'user' || msg.role === 'assistant') &&
          typeof msg.text === 'string' &&
          msg.text.trim().length > 0
        );
      })
      .map((m) => ({ role: m.role, text: m.text.trim().slice(0, 2000) }))
      .slice(-14);

    if (validMessages.length === 0) {
      res.status(400).json({ error: 'Ask a question to start learning.' });
      return;
    }

    const quality = parseQualityMode(body?.quality);
    const modelCfg = getAiModelConfig(quality);

    try {
      const ai = getGeminiClient();
      const systemInstruction = buildTutorSystemInstruction({
        contextNotes,
        language,
        spoken: spokenMode,
      });

      const transcript = validMessages
        .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text}`)
        .join('\n\n');

      // Open stream BEFORE flushing headers so transient errors/fallbacks recover seamlessly.
      const stream = await createInteractionResilient<AsyncIterable<{
        event_type?: string;
        delta?: { type?: string; text?: string };
      }>>(
        ai,
        modelCfg.model,
        (model, thinkingOverride) => ({
          model,
          system_instruction: systemInstruction,
          input: `${transcript}\n\nTutor:`,
          generation_config: {
            // Keep spoken/direct chat ultra-fast with minimal thinking on default turns
            thinking_level: thinkingOverride ?? (spokenMode ? 'minimal' : quality === 'best' ? 'low' : 'minimal'),
          },
          stream: true,
          store: false,
        }),
        3,
      );

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      let emitted = false;
      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          emitted = true;
          res.write(`data: ${JSON.stringify({ text: event.delta.text })}\n\n`);
        }
      }
      if (!emitted) {
        res.write(`data: ${JSON.stringify({ text: 'Could you share a little more detail about your question? I am ready to answer it right away.' })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const mapped = mapErrorResponse(err);
      if (!res.headersSent) {
        res.status(mapped.status).json({ error: mapped.message });
      } else {
        res.write(`data: ${JSON.stringify({ error: mapped.message })}\n\n`);
        res.end();
      }
    }
  });

  // Fast natural Text-to-Speech for reading tutor replies aloud (gemini-3.8-flash-lite-tts)
  app.post('/api/tutor/speak', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawText = typeof body?.text === 'string' ? body.text.trim() : '';
    const text = rawText.replace(/[*#_`~]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!text) {
      res.status(400).json({ error: 'No text provided to speak.' });
      return;
    }
    const voice = sanitizeTutorVoice(body?.voice);

    const cacheKey = makeCacheKey('tutor_tts', { text, voice });
    const cached = getCachedValue<string>(cacheKey);
    if (cached) {
      res.json({ audioBase64: cached, mimeType: 'audio/wav' });
      return;
    }

    try {
      const audioAi = getAudioGeminiClient();
      const interaction = await withGeminiSlot(() =>
        audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: 'Warm, clear, friendly, natural tutor speaking at a brisk conversational pace',
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ voice }],
          },
          store: false,
        } as Parameters<typeof audioAi.interactions.create>[0]),
      );

      const audio = (interaction as { output_audio?: { data?: string; mime_type?: string } }).output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'Could not synthesize voice audio right now.' });
        return;
      }

      setCachedValue(cacheKey, audio.data);
      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      const mapped = mapErrorResponse(err);
      console.error('Tutor TTS error:', err instanceof Error ? err.message : err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Previous Year Question Papers generator (search-grounded with official source links)
  app.post('/api/pyq/generate', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    let state = getAccessState(req);
    if (!isSubscriptionActive(state) && !state.trialStartedAt) {
      state = { ...state, trialStartedAt: Date.now() };
      setAccessCookie(res, state);
    }
    // PYQ Papers are always free on the Free plan.

    const body = req.body as Record<string, unknown> | undefined;
    const exam = typeof body?.exam === 'string' ? body.exam.trim().slice(0, 120) : '';
    const subject = typeof body?.subject === 'string' ? body.subject.trim().slice(0, 140) : '';
    const year = typeof body?.year === 'string' ? body.year.trim().slice(0, 50) : 'Recent Years (2021–2025)';
    const shift = typeof body?.shift === 'string' ? body.shift.trim().slice(0, 50) : 'All Shifts';
    const paperType = typeof body?.paperType === 'string' ? body.paperType.trim().slice(0, 80) : 'Solved MCQ Paper';
    const language = typeof body?.language === 'string' ? body.language.trim().slice(0, 50) : 'English';
    const batchIndex =
      typeof body?.batchIndex === 'number' && Number.isFinite(body.batchIndex)
        ? Math.max(0, Math.floor(body.batchIndex))
        : 0;
    const shardTopic = typeof body?.shardTopic === 'string' ? body.shardTopic.trim().slice(0, 180) : '';
    const rawCount = typeof body?.count === 'number' ? Math.floor(body.count) : 15;
    const count = Math.max(5, Math.min(25, rawCount));
    const quality = parseQualityMode(body?.quality);
    const excludeQuestions = Array.isArray(body?.excludeQuestions)
      ? body.excludeQuestions
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 220))
          .filter(Boolean)
          .slice(-80)
      : [];

    if (exam.length < 2) {
      res.status(400).json({ error: 'Choose or enter an exam name (for example CUET PG Geography, NEET, JEE Main, UPSC).' });
      return;
    }

    const cacheEligible = excludeQuestions.length === 0;
    const cacheKey = cacheEligible
      ? makeCacheKey('pyq', {
          exam: exam.toLowerCase(),
          subject: subject.toLowerCase(),
          year,
          shift,
          paperType,
          language,
          count,
          batchIndex,
          shardTopic: shardTopic.toLowerCase(),
          quality,
        })
      : '';
    if (cacheEligible) {
      const cached = getCachedValue<{
        title: string;
        content: string;
        questions: GeneratedQuestion[];
        sources: Array<{ url: string; title?: string }>;
      }>(cacheKey);
      if (cached) {
        res.json({ ...cached, cached: true });
        return;
      }
    }

    try {
      const ai = getGeminiClient();
      const subjectLabel = subject || 'Mixed Core Subjects';
      const excludeSection =
        excludeQuestions.length > 0
          ? `DO NOT repeat or reword any of these already-used questions:\n${JSON.stringify(excludeQuestions)}`
          : '';
      // Only enable google_search if explicitly enabled via env (it triggers 429 quota errors on free tier).
      const useSearch = batchIndex === 0 && process.env.ENABLE_SEARCH_GROUNDING === 'true';
      const pyqModelCfg = getAiModelConfig(quality);
      const startNum = batchIndex * count + 1;
      const prompt = [
        `Compile ${count} authentic previous year exam questions and real repeated question patterns for: ${exam}.`,
        `Subject / Paper: ${subjectLabel}.`,
        shardTopic ? `Section Emphasis for Part ${batchIndex + 1}: ${shardTopic}.` : '',
        `Year / Session: ${year} · Shift / Paper: ${shift}.`,
        `Format: ${paperType}.`,
        `Language: ${language}.`,
        `Output ONLY clean plain text (no markdown # symbols or ** bold asterisks).`,
        batchIndex === 0
          ? `Start with a short Paper Header (Exam Name, Subject, Year, Shift, Total Questions, Marking Scheme note).`
          : `Skip the paper header and start directly at Q${startNum}.`,
        `Write each question numbered from Q${startNum} strictly in this consistent structure:`,
        `Q${startNum}. [Question text with year/shift tag if known, e.g. (2024 Shift 1)]`,
        `A) [Option 1]`,
        `B) [Option 2]`,
        `C) [Option 3]`,
        `D) [Option 4]`,
        `Answer: [A/B/C/D]`,
        `Explanation: [Clear concise step-by-step solution]`,
        `Ensure accuracy, authentic exam difficulty, zero duplicate questions, and honest year attribution.`,
        excludeSection,
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await createInteractionResilient<{
        output_text?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; annotations?: Array<{ type?: string; url?: string; title?: string }> }> }>;
      }>(
        ai,
        pyqModelCfg.model,
        (model, thinkingOverride) => ({
          model,
          system_instruction:
            'You are a senior exam-paper compiler specializing in every major Indian and international competitive & board exam (CUET PG including Geography HUQP08, CUET UG, NEET, JEE, CBSE, UPSC, SSC, Banking, Railways, GATE, CAT, CLAT, Defence, UGC NET, CTET, State PSC, CA). Never fabricate official URLs. Never repeat questions. Write crisp, accurate solutions.',
          input: prompt,
          ...(useSearch && !thinkingOverride ? { tools: [{ type: 'google_search' as const }] } : {}),
          generation_config: {
            thinking_level: thinkingOverride ?? (quality === 'best' ? 'medium' : 'low'),
          },
          store: false,
        }),
        3,
      );

      const content = extractInteractionText(interaction);
      if (!content) {
        res.status(502).json({ error: 'Could not compile that question paper right now. Please try again.' });
        return;
      }

      const sourceMap = new Map<string, { url: string; title?: string }>();
      if (useSearch) {
        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'text') {
                for (const ann of block.annotations ?? []) {
                  if (ann.type === 'url_citation' && ann.url && /^https?:\/\//i.test(ann.url)) {
                    if (!sourceMap.has(ann.url)) {
                      sourceMap.set(ann.url, { url: ann.url, title: ann.title });
                    }
                  }
                }
              }
            }
          }
        }
      }

      const questions = parseMcqsFromPaperText(content);
      const sources = Array.from(sourceMap.values()).slice(0, 8);
      const title = `${exam} — ${subjectLabel} (${year}${shift !== 'All Shifts' ? ` · ${shift}` : ''})`;

      const result = { title, content, questions, sources };
      if (cacheEligible) {
        setCachedValue(cacheKey, result);
      }
      res.json(result);
    } catch (err) {
      const mapped = mapErrorResponse(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Visual Studio: Vector Study Diagram / Infographic generator (SVG, sanitized server-side)
  app.post('/api/studio/diagram', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    let state = getAccessState(req);
    if (!isSubscriptionActive(state) && !state.trialStartedAt) {
      state = { ...state, trialStartedAt: Date.now() };
      setAccessCookie(res, state);
    }
    if (!hasFullAccess(state)) {
      res.status(402).json({
        code: 'TRIAL_ENDED',
        error: 'Your 1-month free trial has ended. Subscribe to unlock Visual Studio diagrams and videos.',
        billing: buildPublicBillingStatus(state),
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const topic = typeof body?.topic === 'string' ? body.topic.trim().slice(0, 260) : '';
    const style = typeof body?.style === 'string' ? body.style.trim().slice(0, 60) : 'Concept Flowchart';
    const quality = parseQualityMode(body?.quality);
    const modelCfg = getAiModelConfig(quality);

    if (topic.length < 2) {
      res.status(400).json({ error: 'Enter a topic or visual description for your diagram.' });
      return;
    }

    const cacheKey = makeCacheKey('diagram', {
      topic: topic.toLowerCase(),
      style,
      quality,
    });
    const cached = getCachedValue<{ title: string; summary: string; svg: string }>(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    try {
      const ai = getGeminiClient();
      const prompt = [
        `Design a clean, accurate, textbook-quality educational SVG visual diagram for: "${topic}".`,
        `Visual style: ${style}.`,
        `Return strict JSON with keys: "title" (short), "summary" (1-2 sentence explanation), and "svg" (a complete self-contained <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="960" height="540">...</svg>).`,
        `SVG design rules:`,
        `- Use a clean off-white background #f8f5ef or warm white #ffffff with subtle rounded cards, crisp geometric shapes, connecting arrows with <defs><marker>, clear labels, and strong contrast.`,
        `- Palette: deep scholarly indigo #1e295b, royal gold #c5962c, slate #475569, soft tint panels #eef2ff and #fef7e6.`,
        `- Font: font-family="system-ui, -apple-system, sans-serif", readable font sizes (13px to 26px), generous padding so NO text ever overlaps or clips outside boxes.`,
        `- Strictly no <script>, no <foreignObject>, no external image URLs, no event handlers.`,
      ].join('\n');

      const interaction = await createInteractionResilient(
        ai,
        modelCfg.model,
        (model, thinkingOverride) => ({
          model,
          system_instruction:
            'You are an expert educational illustrator and infographic designer. Create clean, balanced, accurately labeled vector SVG diagrams with zero overlapping text.',
          input: prompt,
          store: false,
          generation_config: {
            thinking_level: thinkingOverride ?? modelCfg.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                summary: { type: 'string' },
                svg: { type: 'string' },
              },
              required: ['title', 'summary', 'svg'],
            },
          },
        }),
        3,
      );

      const parsed = parseJsonObject(extractInteractionText(interaction));
      const rawSvg = typeof parsed?.svg === 'string' ? parsed.svg : '';
      const svg = sanitizeSvgMarkup(rawSvg);
      if (!svg) {
        res.status(502).json({ error: 'Could not draw a valid diagram for that topic. Try rephrasing slightly.' });
        return;
      }

      const result = {
        title: typeof parsed?.title === 'string' && parsed.title.trim() ? parsed.title.trim() : topic,
        summary: typeof parsed?.summary === 'string' ? parsed.summary.trim() : '',
        svg,
      };
      setCachedValue(cacheKey, result);
      res.json(result);
    } catch (err) {
      const mapped = mapErrorResponse(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Visual Studio: Animated Explainer Video Storyboard generator (played + exported to .webm in browser)
  app.post('/api/studio/video', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    let state = getAccessState(req);
    if (!isSubscriptionActive(state) && !state.trialStartedAt) {
      state = { ...state, trialStartedAt: Date.now() };
      setAccessCookie(res, state);
    }
    if (!hasFullAccess(state)) {
      res.status(402).json({
        code: 'TRIAL_ENDED',
        error: 'Your 1-month free trial has ended. Subscribe to unlock animated explainer videos.',
        billing: buildPublicBillingStatus(state),
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const topic = typeof body?.topic === 'string' ? body.topic.trim().slice(0, 260) : '';
    const language = typeof body?.language === 'string' ? body.language.trim().slice(0, 50) : 'English';
    const rawScenes = typeof body?.sceneCount === 'number' ? Math.floor(body.sceneCount) : 5;
    const sceneCount = Math.max(4, Math.min(7, rawScenes));
    const quality = parseQualityMode(body?.quality);
    const modelCfg = getAiModelConfig(quality);

    if (topic.length < 2) {
      res.status(400).json({ error: 'Enter a topic to build an explainer video.' });
      return;
    }

    const cacheKey = makeCacheKey('video', {
      topic: topic.toLowerCase(),
      language,
      sceneCount,
      quality,
    });
    const cached = getCachedValue<{
      title: string;
      subtitle: string;
      scenes: Array<{
        heading: string;
        caption: string;
        bullets: string[];
        callout?: string;
        accentHex?: string;
        durationSec: number;
      }>;
    }>(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    try {
      const ai = getGeminiClient();
      const prompt = [
        `Create a crisp ${sceneCount}-scene educational explainer video storyboard about: "${topic}".`,
        `Language: ${language}.`,
        `Each scene should have:`,
        `- "heading": punchy 2-6 word slide title`,
        `- "caption": 1-2 clear spoken narration sentences (great for voiceover + subtitles)`,
        `- "bullets": 2 to 4 short key points (under 10 words each)`,
        `- "callout": optional key formula, date, statistic, or memory cue (short)`,
        `- "accentHex": a rich high-contrast hex accent color (such as "#c5962c", "#2d6a4f", "#3a508c", "#9b2c2c", "#6d28d9")`,
        `- "durationSec": recommended viewing time between 5 and 8 seconds.`,
        `Make it flow like an engaging visual revision video: Hook -> Core Idea -> Steps/Mechanism -> Example -> Exam Takeaway.`,
      ].join('\n');

      const interaction = await createInteractionResilient(
        ai,
        modelCfg.model,
        (model, thinkingOverride) => ({
          model,
          system_instruction:
            'You are an award-winning educational video director who writes crisp, memorable animated explainer storyboards for students.',
          input: prompt,
          store: false,
          generation_config: {
            thinking_level: thinkingOverride ?? modelCfg.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                subtitle: { type: 'string' },
                scenes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      heading: { type: 'string' },
                      caption: { type: 'string' },
                      bullets: { type: 'array', items: { type: 'string' } },
                      callout: { type: 'string' },
                      accentHex: { type: 'string' },
                      durationSec: { type: 'integer' },
                    },
                    required: ['heading', 'caption', 'bullets', 'durationSec'],
                  },
                },
              },
              required: ['title', 'subtitle', 'scenes'],
            },
          },
        }),
        3,
      );

      const parsed = parseJsonObject(extractInteractionText(interaction));
      const rawSceneArr = Array.isArray(parsed?.scenes) ? parsed.scenes : [];
      const scenes = rawSceneArr
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => {
          const duration =
            typeof s.durationSec === 'number' && Number.isFinite(s.durationSec)
              ? Math.max(4, Math.min(10, Math.round(s.durationSec)))
              : 6;
          const accent =
            typeof s.accentHex === 'string' && /^#[0-9a-f]{6}$/i.test(s.accentHex.trim())
              ? s.accentHex.trim()
              : '#c5962c';
          const bullets = Array.isArray(s.bullets)
            ? s.bullets
                .filter((b): b is string => typeof b === 'string')
                .map((b) => b.trim())
                .filter(Boolean)
                .slice(0, 4)
            : [];
          return {
            heading: typeof s.heading === 'string' ? s.heading.trim() : topic,
            caption: typeof s.caption === 'string' ? s.caption.trim() : '',
            bullets,
            callout: typeof s.callout === 'string' ? s.callout.trim() : undefined,
            accentHex: accent,
            durationSec: duration,
          };
        })
        .slice(0, 8);

      if (scenes.length === 0) {
        res.status(502).json({ error: 'Could not build that explainer storyboard right now. Please try again.' });
        return;
      }

      const result = {
        title: typeof parsed?.title === 'string' && parsed.title.trim() ? parsed.title.trim() : topic,
        subtitle: typeof parsed?.subtitle === 'string' ? parsed.subtitle.trim() : 'Animated visual summary',
        scenes,
      };
      setCachedValue(cacheKey, result);
      res.json(result);
    } catch (err) {
      const mapped = mapErrorResponse(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Competitive Exam Mock Test Generator (strictly tough exam-level MCQs with right + every wrong option reasons)
  app.post('/api/mock/generate', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const examName = typeof body?.examName === 'string' ? body.examName.trim().slice(0, 120) : '';
    const subject = typeof body?.subject === 'string' ? body.subject.trim().slice(0, 140) : '';
    const testType = typeof body?.testType === 'string' ? body.testType.trim().slice(0, 60) : 'Full-Length Mock';
    const focusTopic = typeof body?.focusTopic === 'string' ? body.focusTopic.trim().slice(0, 160) : '';
    const shardTopic = typeof body?.shardTopic === 'string' ? body.shardTopic.trim().slice(0, 220) : '';
    const cognitiveLens = typeof body?.cognitiveLens === 'string' ? body.cognitiveLens.trim().slice(0, 200) : '';
    const seedTag = typeof body?.seedTag === 'string' ? body.seedTag.trim().slice(0, 40) : '';
    const testId = typeof body?.testId === 'string' ? body.testId.trim().slice(0, 100) : '';
    const rawDifficulty = typeof body?.difficulty === 'string' ? body.difficulty.trim() : 'Hard';
    const difficulty =
      rawDifficulty === 'Brutal' || rawDifficulty === 'Very Hard' ? rawDifficulty : 'Hard';
    const language = typeof body?.language === 'string' ? body.language.trim().slice(0, 40) : 'English';
    const testNumber =
      typeof body?.testNumber === 'number' && Number.isFinite(body.testNumber)
        ? Math.max(1, Math.floor(body.testNumber))
        : 1;
    const batchIndex =
      typeof body?.batchIndex === 'number' && Number.isFinite(body.batchIndex)
        ? Math.max(0, Math.floor(body.batchIndex))
        : 0;
    const rawCount = typeof body?.count === 'number' ? Math.floor(body.count) : 10;
    const count = Math.max(1, Math.min(12, rawCount));
    const quality = parseQualityMode(body?.quality);

    const excludeQuestions = Array.isArray(body?.excludeQuestions)
      ? body.excludeQuestions
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 220))
          .filter(Boolean)
          .slice(-120)
      : [];

    if (examName.length < 2) {
      res.status(400).json({ error: 'Choose or enter a competitive exam name.' });
      return;
    }

    const cacheEligible = excludeQuestions.length === 0;
    const cacheKey = cacheEligible
      ? makeCacheKey('mock', {
          testId,
          examName: examName.toLowerCase(),
          subject: subject.toLowerCase(),
          testType,
          focusTopic: focusTopic.toLowerCase(),
          shardTopic: shardTopic.toLowerCase(),
          seedTag,
          difficulty,
          language,
          testNumber,
          batchIndex,
          count,
          quality,
        })
      : '';

    interface MockGeneratedQuestion extends GeneratedQuestion {
      wrongReasons: string[];
      topic?: string;
      questionType?: string;
      difficulty: 'Hard' | 'Very Hard' | 'Brutal';
    }

    if (cacheEligible) {
      const cached = getCachedValue<MockGeneratedQuestion[]>(cacheKey);
      if (cached && cached.length > 0) {
        res.json({ questions: cached, cached: true });
        return;
      }
    }

    const anglePool = [
      'Multi-statement evaluation ("Consider the following statements I, II, III — how many/which are correct?") and Assertion-Reason traps',
      'Deep numerical / analytical multi-step problems requiring combining 2+ concepts and spotting sign/unit/boundary traps',
      'Exception-based, edge-case, Match-the-Following, and subtle conceptual distinction questions that eliminate surface-level guessing',
      'Passage/data-interpretation or tricky chronological/mechanism/legal-principle application questions matching top-ranker cutoff items',
    ];
    const batchAngle = cognitiveLens || anglePool[(testNumber + batchIndex) % anglePool.length];
    const activeShard = shardTopic || focusTopic || subject || 'Full Exam Syllabus';
    const excludeBlock =
      excludeQuestions.length > 0
        ? `\nSTRICT ANTI-REPEAT LIST — DO NOT repeat, paraphrase, or ask about the same exact scenario as ANY of these questions:\n${JSON.stringify(excludeQuestions)}\n`
        : '';

    const prompt = [
      `Design exactly ${count} UNIQUE, GENUINELY TOUGH competitive-exam multiple-choice questions for:`,
      `Exam: ${examName}`,
      `Subject / Paper: ${subject || 'Full Exam Syllabus'}`,
      `Test Format: ${testType} (Mock Test #${testNumber}, Section Part ${batchIndex + 1}${seedTag ? `, Shard ${seedTag}` : ''})`,
      `UNIQUE SUB-TOPIC SHARD for this batch (write EVERY question distinctly from this angle): ${activeShard}`,
      `Difficulty Level: ${difficulty} (STRICTLY NO easy or basic textbook recall questions!)`,
      `Language: ${language}`,
      `Question Style Mix for this batch: ${batchAngle}`,
      ``,
      `MANDATORY QUALITY & ANTI-REPETITION RULES:`,
      `1. Write real exam-hard questions comparable to the toughest 25% of actual ${examName} papers (multi-concept synthesis, assertion-reason, multi-statement, numerical traps, or subtle edge cases).`,
      `2. ZERO REPETITION: Every question in this batch must test a DIFFERENT sub-concept, thinker/author/article, formula, region, or case — never recycle the same question template or fact twice.`,
      `3. Never write trivial 1-line definition questions or silly distractors. Every wrong option must be plausible and target a realistic student mistake.`,
      `4. Every question MUST have exactly 4 distinct options and 1 unambiguously correct answer (0-based integer "answer" from 0 to 3). Double-check math, dates, coordinates, facts, and logic!`,
      `5. "why": Clear, complete explanation of WHY the correct option is right (key concept, formula, step-by-step derivation, or reasoning).`,
      `6. "wrongReasons": Array of EXACTLY 4 strings aligned with options[0..3]. Empty string "" at index "answer". Specific 1-sentence reason explaining WHY each of the other 3 wrong options fails.`,
      `7. "topic": Short specific chapter/sub-topic label (e.g., "Geomorphology", "Map Projections", "SN1 vs SN2").`,
      `8. "questionType": One of "Assertion-Reason", "Multi-Statement", "Numerical", "Match-the-Following", "Conceptual Trap", "Analytical MCQ".`,
      excludeBlock,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const ai = getGeminiClient();
      const maxAttempts = 2;
      let lastError: unknown;
      let questions: MockGeneratedQuestion[] = [];

      const mockModelCfg = getAiModelConfig(quality);
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const interaction = await createInteractionResilient(
            ai,
            mockModelCfg.model,
            (model, thinkingOverride) => ({
              model,
              system_instruction:
                'You are a ruthless chief paper-setter for India’s toughest competitive exams (CUET PG including Geography HUQP08, CUET UG, JEE Advanced/Main, NEET UG, UPSC CSE, SSC CGL, GATE, CAT, IBPS/SBI PO, CLAT, UGC NET, State PSC, NDA/CDS, CTET, CA). Never generate easy or repeated questions. Double-check every answer key for 100% accuracy. Always provide both the reason why the right answer is right AND the specific reason why EACH wrong option is wrong.',
              input: prompt,
              store: false,
              generation_config: {
                thinking_level: thinkingOverride ?? (quality === 'best' ? 'medium' : 'low'),
              },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      q: { type: 'string' },
                      options: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'Exactly 4 plausible, exam-tough options.',
                      },
                      answer: {
                        type: 'integer',
                        description: '0-based index (0..3) of the single correct option.',
                      },
                      why: {
                        type: 'string',
                        description: 'Clear reason and derivation explaining why the correct option is right.',
                      },
                      wrongReasons: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'Array of exactly 4 strings. Empty string at the correct option index; specific reason why each wrong option is incorrect at the other 3 indices.',
                      },
                      topic: { type: 'string' },
                      questionType: { type: 'string' },
                    },
                    required: ['q', 'options', 'answer', 'why', 'wrongReasons'],
                  },
                },
              },
            }),
            3,
          );

          const parsed = parseJsonArray(extractInteractionText(interaction) || '[]');
          if (Array.isArray(parsed)) {
            const seen = new Set<string>();
            for (const rawItem of parsed) {
              if (!rawItem || typeof rawItem !== 'object') continue;
              const rec = rawItem as Record<string, unknown>;
              const q = typeof rec.q === 'string' ? rec.q.trim() : '';
              if (!q || seen.has(q.toLowerCase())) continue;

              const opts = Array.isArray(rec.options)
                ? rec.options
                    .filter((o): o is string => typeof o === 'string')
                    .map((o) => o.trim())
                    .filter(Boolean)
                : [];
              if (opts.length !== 4) continue;

              const answer = rec.answer;
              if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer > 3) {
                continue;
              }

              const why =
                typeof rec.why === 'string' && rec.why.trim()
                  ? rec.why.trim()
                  : `Option ${'ABCD'[answer]} is the correct choice based on ${examName} core principles.`;

              const rawWrongs = Array.isArray(rec.wrongReasons) ? rec.wrongReasons : [];
              const wrongReasons = opts.map((_opt, idx) => {
                if (idx === answer) return '';
                const r = rawWrongs[idx];
                return typeof r === 'string' && r.trim()
                  ? r.trim()
                  : `This option does not satisfy the required condition for this ${examName} question.`;
              });

              const topic =
                typeof rec.topic === 'string' && rec.topic.trim()
                  ? rec.topic.trim().slice(0, 60)
                  : focusTopic || subject || examName;
              const questionType =
                typeof rec.questionType === 'string' && rec.questionType.trim()
                  ? rec.questionType.trim().slice(0, 40)
                  : 'Analytical MCQ';

              seen.add(q.toLowerCase());
              questions.push({
                q,
                options: opts,
                answer,
                why,
                wrongReasons,
                topic,
                questionType,
                difficulty,
              });
              if (questions.length >= count) break;
            }
          }
          break;
        } catch (err) {
          lastError = err;
          const status =
            err && typeof err === 'object' && 'status' in err
              ? Number((err as { status?: unknown }).status)
              : 0;
          const retryable = status === 500 || status === 502 || status === 503 || status === 504;
          if (!retryable || attempt === maxAttempts) {
            throw err;
          }
          await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
        }
      }

      if (questions.length === 0) {
        if (lastError) throw lastError;
        res.status(502).json({ error: 'Could not generate tough mock questions right now. Please try again.' });
        return;
      }

      if (cacheEligible) {
        setCachedValue(cacheKey, questions);
      }

      res.json({ questions });
    } catch (err) {
      const mapped = mapErrorResponse(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Create a Razorpay order for UPI / PhonePe / GPay / Paytm / INR payments
  app.post(
    '/api/billing/razorpay/create-order',
    async (req: Request, res: Response) => {
      if (!verifyRequestOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }

      const account = getAuthenticatedAccount(req);
      if (!account) {
        res.status(401).json({
          code: 'AUTH_REQUIRED',
          error: 'Please log in or create an account before purchasing a plan.',
        });
        return;
      }
      const state = accountToAccessState(account);

      const body = req.body as Record<string, unknown> | undefined;
      const planId = body?.planId;
      if (planId !== 'monthly' && planId !== 'annual' && planId !== 'pass') {
        res.status(400).json({ error: 'Please select a valid plan.' });
        return;
      }

      const rzpDiag = getRazorpayDiagnostics();
      if (rzpDiag.state !== 'configured') {
        const messageByIssue: Record<Exclude<RazorpayIssue, null>, string> = {
          missing_both:
            'UPI payments are not connected yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings > Secrets.',
          missing_key_id:
            'RAZORPAY_KEY_ID is missing in Settings > Secrets. Add your Key ID (starts with rzp_test_ or rzp_live_).',
          missing_key_secret:
            'RAZORPAY_KEY_SECRET is missing in Settings > Secrets. Add your matching Razorpay Key Secret.',
          invalid_key_id_format:
            'RAZORPAY_KEY_ID in Settings > Secrets must start with rzp_test_ or rzp_live_. Check your Razorpay API Keys page.',
        };
        res.status(503).json({
          code: rzpDiag.state === 'invalid' ? 'RAZORPAY_KEY_INVALID' : 'RAZORPAY_NOT_CONFIGURED',
          error: rzpDiag.issue
            ? messageByIssue[rzpDiag.issue]
            : 'UPI payments are not configured yet.',
        });
        return;
      }

      const creds = getValidRazorpayCredentials()!;
      const plan = PLAN_CONFIGS[planId];
      const amountPaise = plan.pricing.inr.amountMinor;

      try {
        const auth = Buffer.from(`${creds.keyId}:${creds.keySecret}`, 'utf8').toString('base64');
        const receipt = `ntq_${plan.id}_${Date.now().toString(36)}`;
        const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt,
            notes: {
              planId: plan.id,
              email: state.email,
            },
          }),
        });

        const orderData = (await orderRes.json().catch(() => ({}))) as {
          id?: string;
          amount?: number;
          currency?: string;
          error?: { code?: string };
        };

        if (!orderRes.ok || !orderData.id) {
          const isAuth = orderRes.status === 401;
          res.status(isAuth ? 503 : 502).json({
            code: isAuth ? 'RAZORPAY_KEY_INVALID' : 'RAZORPAY_ERROR',
            error: isAuth
              ? 'Razorpay rejected your API credentials. Check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings > Secrets.'
              : 'Could not start UPI checkout right now. Please try again.',
          });
          return;
        }

        res.json({
          orderId: orderData.id,
          amount: orderData.amount ?? amountPaise,
          currency: 'INR',
          keyId: creds.keyId,
          planId: plan.id,
          planName: plan.name,
        });
      } catch {
        res.status(502).json({
          error: 'Could not reach Razorpay right now. Please try again.',
        });
      }
    },
  );

  // Verify a completed Razorpay UPI payment signature + API status
  app.post(
    '/api/billing/razorpay/verify-payment',
    async (req: Request, res: Response) => {
      if (!verifyRequestOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }

      const body = req.body as Record<string, unknown> | undefined;
      const orderId =
        typeof body?.razorpay_order_id === 'string'
          ? body.razorpay_order_id.trim()
          : '';
      const paymentId =
        typeof body?.razorpay_payment_id === 'string'
          ? body.razorpay_payment_id.trim()
          : '';
      const signature =
        typeof body?.razorpay_signature === 'string'
          ? body.razorpay_signature.trim()
          : '';
      const planId = body?.planId;

      if (
        !/^order_[A-Za-z0-9]+$/.test(orderId) ||
        !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
        !/^[a-f0-9]{64}$/i.test(signature) ||
        (planId !== 'monthly' && planId !== 'annual' && planId !== 'pass')
      ) {
        res.status(400).json({ error: 'Invalid payment verification details.' });
        return;
      }

      const creds = getValidRazorpayCredentials();
      if (!creds) {
        res.status(503).json({
          error: 'UPI payments are not configured on this server.',
        });
        return;
      }

      const expectedSig = crypto
        .createHmac('sha256', creds.keySecret)
        .update(`${orderId}|${paymentId}`, 'utf8')
        .digest('hex');

      const sigBuf = Buffer.from(signature.toLowerCase(), 'utf8');
      const expBuf = Buffer.from(expectedSig.toLowerCase(), 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        res.status(400).json({ error: 'Payment signature could not be verified.' });
        return;
      }

      const plan = PLAN_CONFIGS[planId];
      const expectedAmount = plan.pricing.inr.amountMinor;

      try {
        // Confirm payment status, order binding, and amount directly with Razorpay
        const auth = Buffer.from(`${creds.keyId}:${creds.keySecret}`, 'utf8').toString('base64');
        const paymentRes = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
          {
            headers: {
              Authorization: `Basic ${auth}`,
            },
          },
        );
        const payment = (await paymentRes.json().catch(() => ({}))) as {
          order_id?: string;
          amount?: number;
          currency?: string;
          status?: string;
          notes?: { planId?: string };
        };

        if (!paymentRes.ok) {
          res.status(400).json({ error: 'Could not confirm payment with Razorpay.' });
          return;
        }

        const paidOk =
          (payment.status === 'captured' || payment.status === 'authorized') &&
          payment.order_id === orderId &&
          payment.currency === 'INR' &&
          payment.amount === expectedAmount &&
          (!payment.notes?.planId || payment.notes.planId === plan.id);

        if (!paidOk) {
          res.status(402).json({ error: 'Payment could not be confirmed for this plan.' });
          return;
        }

        const account = getAuthenticatedAccount(req);
        if (!account) {
          res.status(401).json({
            code: 'AUTH_REQUIRED',
            error: 'Please log in to activate your purchased plan.',
          });
          return;
        }
        const keepLifetime = Boolean(account.lifetime);
        account.plan = keepLifetime ? 'lifetime' : planId;
        account.lifetime = keepLifetime;
        account.activeUntil = keepLifetime
          ? account.activeUntil ?? Date.now() + LIFETIME_MS
          : Date.now() + plan.durationDays * 24 * 60 * 60 * 1000;
        account.paymentProvider = 'razorpay';
        account.razorpayPaymentId = paymentId;
        account.updatedAt = Date.now();
        saveAccountsStore();

        res.json({
          activated: true,
          billing: buildPublicBillingStatus(accountToAccessState(account), true),
        });
      } catch {
        res.status(502).json({ error: 'Could not verify payment right now.' });
      }
    },
  );

  // Create a Stripe Checkout session for the chosen plan
  app.post(
    '/api/billing/create-checkout-session',
    async (req: Request, res: Response) => {
      if (!verifyRequestOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }

      const account = getAuthenticatedAccount(req);
      if (!account) {
        res.status(401).json({
          code: 'AUTH_REQUIRED',
          error: 'Please log in or create an account before purchasing a plan.',
        });
        return;
      }
      const state = accountToAccessState(account);

      const body = req.body as Record<string, unknown> | undefined;
      const planId = body?.planId;
      if (planId !== 'monthly' && planId !== 'annual' && planId !== 'pass') {
        res.status(400).json({ error: 'Please select a valid plan.' });
        return;
      }

      const rawCurrency =
        typeof body?.currency === 'string' ? body.currency.toLowerCase() : 'usd';
      const currency: CurrencyCode = rawCurrency === 'inr' ? 'inr' : 'usd';

      const keyState = getStripeKeyState();
      if (keyState !== 'configured') {
        res.status(503).json({
          code: keyState === 'invalid' ? 'STRIPE_KEY_INVALID' : 'STRIPE_NOT_CONFIGURED',
          error:
            keyState === 'invalid'
              ? 'Your STRIPE_SECRET_KEY in Settings > Secrets has an invalid format. Replace it with a real Stripe key starting with sk_test_ or sk_live_.'
              : 'Live payments are not enabled yet. Add a STRIPE_SECRET_KEY starting with sk_test_ or sk_live_ in Settings > Secrets.',
        });
        return;
      }

      const stripeKey = getValidStripeSecretKey()!;

      try {
        const plan = PLAN_CONFIGS[planId];
        const priceInfo = plan.pricing[currency];
        const baseUrl = getTrustedAppBaseUrl(req);
        // Only apply optional STRIPE_PRICE_* overrides when paying in default USD
        const configuredPriceId =
          currency === 'usd' ? getValidStripePriceId(plan.priceEnvKey) : null;

        const params = new URLSearchParams();
        params.set('mode', plan.mode);
        params.set('customer_email', account.email);
        params.set(
          'success_url',
          `${baseUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        );
        params.set('cancel_url', `${baseUrl}/?checkout=cancelled`);
        params.set('metadata[planId]', plan.id);
        params.set('metadata[currency]', currency);
        params.set('metadata[email]', account.email);
        params.set('line_items[0][quantity]', '1');

        if (configuredPriceId) {
          params.set('line_items[0][price]', configuredPriceId);
        } else {
          params.set('line_items[0][price_data][currency]', currency);
          params.set(
            'line_items[0][price_data][unit_amount]',
            String(priceInfo.amountMinor),
          );
          params.set(
            'line_items[0][price_data][product_data][name]',
            `Notes to Quiz — ${plan.name}`,
          );
          if (plan.mode === 'subscription' && plan.interval) {
            params.set(
              'line_items[0][price_data][recurring][interval]',
              plan.interval,
            );
          }
        }

        const stripeRes = await fetch(
          'https://api.stripe.com/v1/checkout/sessions',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${stripeKey}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
          },
        );

        const stripeData = (await stripeRes.json().catch(() => ({}))) as {
          url?: string;
          error?: { code?: string; type?: string };
        };

        if (!stripeRes.ok || !stripeData.url) {
          const isAuthError =
            stripeRes.status === 401 ||
            stripeData.error?.code === 'api_key_expired' ||
            stripeData.error?.code === 'invalid_api_key';
          res.status(isAuthError ? 503 : 502).json({
            code: isAuthError ? 'STRIPE_KEY_INVALID' : 'STRIPE_ERROR',
            error: isAuthError
              ? 'Stripe rejected the configured secret key. Check STRIPE_SECRET_KEY (sk_test_ or sk_live_) in Settings > Secrets.'
              : 'Could not start checkout for this plan right now. Please try another currency or try again shortly.',
          });
          return;
        }

        res.json({ url: stripeData.url });
      } catch (err) {
        console.error(
          'Checkout session error:',
          err instanceof Error ? err.message : err,
        );
        res.status(502).json({
          error: 'Could not start checkout right now. Please try again.',
        });
      }
    },
  );

  // Verify a completed Stripe Checkout session and activate access cookie
  app.get('/api/billing/verify-session', async (req: Request, res: Response) => {
    const sessionId =
      typeof req.query.session_id === 'string'
        ? req.query.session_id.trim()
        : '';
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
      res.status(400).json({ error: 'Invalid checkout session ID.' });
      return;
    }

    const keyState = getStripeKeyState();
    if (keyState !== 'configured') {
      res.status(503).json({
        error:
          keyState === 'invalid'
            ? 'Your STRIPE_SECRET_KEY in Settings > Secrets has an invalid format. Replace it with a real Stripe key starting with sk_test_ or sk_live_.'
            : 'A valid Stripe secret key is not configured on this server. Add STRIPE_SECRET_KEY in Settings > Secrets.',
      });
      return;
    }

    const stripeKey = getValidStripeSecretKey()!;

    try {
      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: {
            Authorization: `Bearer ${stripeKey}`,
          },
        },
      );

      const session = (await stripeRes.json().catch(() => ({}))) as {
        payment_status?: string;
        status?: string;
        mode?: string;
        customer?: string;
        metadata?: { planId?: string };
      };

      if (!stripeRes.ok) {
        res.status(400).json({ error: 'Could not verify payment session.' });
        return;
      }

      if (session.payment_status !== 'paid') {
        res.status(402).json({ error: 'Payment has not been completed yet.' });
        return;
      }

      const metaPlan = session.metadata?.planId;
      const planId: PlanId =
        metaPlan === 'annual' || metaPlan === 'pass' || metaPlan === 'monthly'
          ? metaPlan
          : 'monthly';
      const plan = PLAN_CONFIGS[planId];

      if (session.mode && session.mode !== plan.mode) {
        res.status(400).json({ error: 'Payment mode does not match selected plan.' });
        return;
      }

      const durationMs = plan.durationDays * 24 * 60 * 60 * 1000;

      const stripeCustomerId =
        typeof session.customer === 'string' && /^cus_[A-Za-z0-9_]+$/.test(session.customer)
          ? session.customer
          : undefined;

      const metaEmail =
        typeof (session.metadata as { email?: string } | undefined)?.email === 'string'
          ? normalizeEmail((session.metadata as { email?: string }).email)
          : null;
      const loggedInAccount = getAuthenticatedAccount(req);
      const targetAccount =
        loggedInAccount || (metaEmail ? accountsByEmail.get(metaEmail) ?? null : null);

      if (targetAccount) {
        const keepLifetime = Boolean(targetAccount.lifetime);
        targetAccount.plan = keepLifetime ? 'lifetime' : planId;
        targetAccount.lifetime = keepLifetime;
        targetAccount.activeUntil = keepLifetime
          ? targetAccount.activeUntil ?? Date.now() + LIFETIME_MS
          : Date.now() + durationMs;
        targetAccount.paymentProvider = 'stripe';
        targetAccount.stripeSessionId = sessionId;
        targetAccount.stripeCustomerId = stripeCustomerId || targetAccount.stripeCustomerId;
        targetAccount.updatedAt = Date.now();
        saveAccountsStore();

        if (loggedInAccount && loggedInAccount.email === targetAccount.email) {
          res.json({
            activated: true,
            billing: buildPublicBillingStatus(accountToAccessState(targetAccount), true),
          });
          return;
        }
      }

      res.json({
        activated: Boolean(targetAccount),
        billing: buildPublicBillingStatus(getAccessState(req), Boolean(loggedInAccount)),
      });
    } catch (err) {
      console.error(
        'Session verification error:',
        err instanceof Error ? err.message : err,
      );
      res.status(502).json({ error: 'Could not verify payment session.' });
    }
  });

  // Create a Stripe Billing Portal session for managing an active subscription
  app.post(
    '/api/billing/create-portal-session',
    async (req: Request, res: Response) => {
      if (!verifyRequestOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }

      const stripeKey = getValidStripeSecretKey();
      if (!stripeKey) {
        res.status(503).json({
          error:
            'A valid Stripe secret key is not set yet. Add STRIPE_SECRET_KEY in Settings > Secrets.',
        });
        return;
      }

      const state = getAccessState(req);
      if (!isSubscriptionActive(state) || !state.stripeCustomerId) {
        res.status(400).json({
          error: 'No active Stripe customer record found for this browser.',
        });
        return;
      }

      try {
        const baseUrl = getTrustedAppBaseUrl(req);
        const params = new URLSearchParams();
        params.set('customer', state.stripeCustomerId);
        params.set('return_url', `${baseUrl}/`);

        const portalRes = await fetch(
          'https://api.stripe.com/v1/billing_portal/sessions',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${stripeKey}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
          },
        );

        const portalData = (await portalRes.json().catch(() => ({}))) as { url?: string };
        if (!portalRes.ok || !portalData.url) {
          res.status(502).json({
            error: 'Could not open the billing portal right now.',
          });
          return;
        }

        res.json({ url: portalData.url });
      } catch {
        res.status(502).json({
          error: 'Could not open the billing portal right now.',
        });
      }
    },
  );

  app.post('/api/quiz/generate', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid request body.' });
        return;
      }

      let state = getAccessState(req);
      if (!isSubscriptionActive(state) && !state.trialStartedAt) {
        state = {
          ...state,
          trialStartedAt: Date.now(),
        };
        setAccessCookie(res, state);
      }

      // Notes to Quiz is always free on the Free plan.

      const rawNotes = typeof body.notes === 'string' ? body.notes.trim() : '';
      const truncated = rawNotes.length > MAX_NOTES_CHARS;
      const notes = rawNotes.slice(0, MAX_NOTES_CHARS);

      const rawImages = Array.isArray(body.images) ? body.images : [];
      if (rawImages.length > MAX_IMAGES) {
        res
          .status(400)
          .json({ error: `Only ${MAX_IMAGES} photos can be used.` });
        return;
      }

      const images: IncomingImage[] = [];
      for (const item of rawImages) {
        if (!item || typeof item !== 'object') {
          res.status(400).json({ error: 'Invalid image attachment.' });
          return;
        }
        const img = item as Record<string, unknown>;
        const mimeType =
          typeof img.mimeType === 'string'
            ? img.mimeType.trim().toLowerCase()
            : '';
        const data = typeof img.data === 'string' ? img.data.trim() : '';

        if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
          res.status(400).json({
            error:
              'Unsupported image format. Please use JPEG, PNG, WebP, or GIF photos.',
          });
          return;
        }
        if (
          !data ||
          data.length > MAX_IMAGE_BASE64_LEN ||
          !/^[A-Za-z0-9+/=]+$/.test(data)
        ) {
          res.status(400).json({
            error:
              'One of the photos is too large or corrupted. Please try another photo.',
          });
          return;
        }
        images.push({ mimeType, data });
      }

      if (notes.length < 20 && images.length === 0) {
        res.status(400).json({
          error: 'Paste a few more lines of notes or add a photo.',
        });
        return;
      }

      const rawCount =
        typeof body.count === 'number' ? Math.floor(body.count) : 5;
      const effectiveCount = Math.max(1, Math.min(MAX_BATCH_SIZE, rawCount));

      const quality = parseQualityMode(body.quality);
      const focusAngle =
        typeof body.focusAngle === 'string' ? body.focusAngle.trim().slice(0, 140) : '';

      const excludeQuestions = Array.isArray(body.excludeQuestions)
        ? body.excludeQuestions
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().slice(0, 300))
            .filter((x) => x.length > 0)
            .slice(-MAX_EXCLUDE_ITEMS)
        : [];

      const cacheEligible = excludeQuestions.length === 0 && images.length === 0;
      const cacheKey = cacheEligible
        ? makeCacheKey('quiz', {
            notes,
            count: effectiveCount,
            quality,
            focusAngle,
          })
        : '';

      if (cacheEligible) {
        const cachedQuestions = getCachedValue<GeneratedQuestion[]>(cacheKey);
        if (cachedQuestions && cachedQuestions.length > 0) {
          res.json({
            questions: cachedQuestions,
            truncated,
            cached: true,
            billing: buildPublicBillingStatus(state),
          });
          return;
        }
      }

      const ai = getGeminiClient();
      const questions = await createQuizBatchWithRetry(ai, {
        notes,
        images,
        count: effectiveCount,
        excludeQuestions,
        quality,
        focusAngle,
      });

      if (cacheEligible && questions.length > 0) {
        setCachedValue(cacheKey, questions);
      }

      res.json({
        questions,
        truncated,
        billing: buildPublicBillingStatus(state),
      });
    } catch (err) {
      const mapped = mapErrorResponse(err);
      console.error(
        'Quiz generation error:',
        err instanceof Error ? err.message : err,
      );
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Live sports scoreboard, AI payout adjuster, user accounts & leaderboard routes
  const hasAdFreePlan = (req: Request): boolean => {
    const account = getAuthenticatedAccount(req);
    const state = account ? accountToAccessState(account) : getAccessState(req);
    return Boolean(state.lifetime) || isSubscriptionActive(state);
  };
  registerSportsRoutes(app, getGeminiClient);
  registerSportsAccountRoutes(app, { hasAdFreePlan });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          maxAge: '1y',
          immutable: true,
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  const liveWss = new WebSocketServer({
    server: httpServer,
    path: '/api/tutor/live',
    maxPayload: 256 * 1024,
  });

  liveWss.on('connection', (clientWs: WebSocket, req: http.IncomingMessage) => {
    if (!isAllowedUpgradeOrigin(req)) {
      clientWs.close(1008, 'Invalid origin');
      return;
    }

    let closed = false;
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveGeminiClient>['live']['connect']>> | null = null;
    let setupStarted = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const sendJson = (payload: Record<string, unknown>) => {
      if (closed || clientWs.readyState !== WebSocket.OPEN) return;
      try {
        clientWs.send(JSON.stringify(payload));
      } catch {
        // Ignore write error on closing socket
      }
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
      if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
        try {
          clientWs.close();
        } catch {
          // Ignore close errors
        }
      }
    };

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        sendJson({ type: 'error', message: 'Voice session paused after inactivity. Tap Talk Live to continue.' });
        cleanup();
      }, 5 * 60 * 1000);
    };

    resetIdleTimer();

    const startLiveSession = async (opts: {
      voice?: unknown;
      language?: unknown;
      notes?: unknown;
      history?: unknown;
    }) => {
      if (setupStarted || closed) return;
      setupStarted = true;

      const voice = sanitizeTutorVoice(opts.voice);
      const language = typeof opts.language === 'string' ? opts.language.trim().slice(0, 40) : '';
      const notes = typeof opts.notes === 'string' ? opts.notes.trim().slice(0, 6000) : '';

      let recentContext = '';
      if (Array.isArray(opts.history)) {
        const lines = opts.history
          .filter((item): item is { role: string; text: string } => {
            if (!item || typeof item !== 'object') return false;
            const rec = item as Record<string, unknown>;
            return (rec.role === 'user' || rec.role === 'assistant') && typeof rec.text === 'string' && rec.text.trim().length > 0;
          })
          .slice(-6)
          .map((item) => `${item.role === 'user' ? 'Student' : 'Tutor'}: ${item.text.trim().slice(0, 400)}`);
        if (lines.length > 0) {
          recentContext = `\n\nRecent conversation context:\n${lines.join('\n')}`;
        }
      }

      try {
        const liveAi = getLiveGeminiClient();
        const session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction:
              buildTutorSystemInstruction({
                contextNotes: notes,
                language,
                spoken: true,
              }) + recentContext,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (closed) return;
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendJson({ type: 'inputTranscript', text: content.inputTranscription.text });
              }
              if (content?.outputTranscription?.text) {
                sendJson({ type: 'outputTranscript', text: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson({ type: 'audio', data: part.inlineData.data });
                }
              }
              if (content?.interrupted) {
                sendJson({ type: 'interrupted' });
              }
              if (content?.turnComplete) {
                sendJson({ type: 'turnComplete' });
              }
            },
            onerror: (err) => {
              console.error('Gemini Live error:', err instanceof Error ? err.message : err);
              sendJson({
                type: 'error',
                message: 'Live voice connection ran into an issue. You can continue chatting or tap Talk Live again.',
              });
              cleanup();
            },
            onclose: () => {
              if (!closed) {
                sendJson({ type: 'closed' });
                cleanup();
              }
            },
          },
        });

        if (closed) {
          session.close();
          return;
        }
        liveSession = session;
        sendJson({ type: 'ready', voice });
      } catch (err) {
        const mapped = mapErrorResponse(err);
        console.error('Gemini Live connect failed:', err instanceof Error ? err.message : err);
        sendJson({
          type: 'error',
          message:
            err instanceof Error && err.message === 'MISSING_API_KEY'
              ? 'Please configure GEMINI_API_KEY in Settings > Secrets to use live voice chat.'
              : mapped.status === 429
                ? 'Live voice is temporarily busy. Please try again in a few seconds, or use voice dictation in chat.'
                : 'Could not start the live voice session right now. You can still use chat or voice dictation below.',
        });
        cleanup();
      }
    };

    clientWs.on('message', (raw) => {
      if (closed) return;
      resetIdleTimer();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'setup') {
        void startLiveSession(msg);
        return;
      }
      if (msg.type === 'close') {
        cleanup();
        return;
      }
      if (!liveSession) return;

      if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
        try {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // Ignore send failure while closing
        }
      } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
        try {
          liveSession.sendRealtimeInput({ text: msg.text.trim().slice(0, 1500) });
        } catch {
          // Ignore send failure while closing
        }
      }
    });

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Notes to Quiz server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
