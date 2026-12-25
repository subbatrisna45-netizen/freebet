import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Express, Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'sports_accounts.json');
const SESSION_COOKIE = 'ap_session';
const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const STARTING_COINS = 10000;
const MAX_AUTH_ATTEMPTS = 15;
const AUTH_WINDOW_MS = 10 * 60 * 1000;
const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface SportsAccount {
  username: string; // canonical display case
  usernameKey: string; // lowercase unique key
  email: string; // lowercase unique key
  passwordHash: string; // saltHex:scryptHex
  coins: number;
  netProfit: number;
  wins: number;
  losses: number;
  gamesPlayed: number;
  bestMultiplier: number;
  createdAt: number;
  updatedAt: number;
}

interface SportsSession {
  idHash: string;
  usernameKey: string;
  createdAt: number;
  expiresAt: number;
}

const accountsByUsername = new Map<string, SportsAccount>();
const usernameByEmail = new Map<string, string>();
const sessionsByHash = new Map<string, SportsSession>();
const authRateMap = new Map<string, { count: number; resetAt: number }>();

const AD_REWARD_COINS = 500;
const AD_DAILY_LIMIT = 10;
const AD_COOLDOWN_MS = 20_000;
interface AdWatchTracker {
  day: string;
  count: number;
  lastClaimAt: number;
  totalCoins: number;
}
const adWatchMap = new Map<string, AdWatchTracker>();

function adDayKey(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
}

function getAdTrackerKey(req: Request, auth: { account: SportsAccount } | null): string {
  if (auth) return `u:${auth.account.usernameKey}`;
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'guest')
    .split(',')[0]
    .trim();
  return `ip:${ip}`;
}

function getAdStatusPayload(
  req: Request,
  auth: { account: SportsAccount } | null,
  hasAdFreePlan?: (req: Request) => boolean,
) {
  const key = getAdTrackerKey(req, auth);
  const today = adDayKey();
  let t = adWatchMap.get(key);
  if (!t || t.day !== today) {
    t = { day: today, count: 0, lastClaimAt: t?.lastClaimAt ?? 0, totalCoins: t?.totalCoins ?? 0 };
    adWatchMap.set(key, t);
  }
  const elapsed = Date.now() - t.lastClaimAt;
  const cooldownSecondsLeft =
    t.lastClaimAt > 0 && elapsed < AD_COOLDOWN_MS ? Math.ceil((AD_COOLDOWN_MS - elapsed) / 1000) : 0;
  const adClientIdConfigured = Boolean(
    process.env.VITE_ADSENSE_CLIENT_ID && process.env.VITE_ADSENSE_REWARDED_SLOT,
  );
  const adFree = Boolean(hasAdFreePlan?.(req));
  return {
    dailyWatched: t.count,
    dailyLimit: AD_DAILY_LIMIT,
    rewardCoins: AD_REWARD_COINS,
    cooldownSecondsLeft,
    totalAdCoinsEarned: t.totalCoins,
    adClientIdConfigured,
    adFree,
  };
}

function loadStore(): void {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as {
      accounts?: SportsAccount[];
      sessions?: SportsSession[];
    };
    const now = Date.now();
    if (Array.isArray(raw.accounts)) {
      for (const acc of raw.accounts) {
        if (acc && typeof acc.usernameKey === 'string' && typeof acc.passwordHash === 'string') {
          accountsByUsername.set(acc.usernameKey, acc);
          if (typeof acc.email === 'string') usernameByEmail.set(acc.email.toLowerCase(), acc.usernameKey);
        }
      }
    }
    if (Array.isArray(raw.sessions)) {
      for (const s of raw.sessions) {
        if (
          s &&
          typeof s.idHash === 'string' &&
          typeof s.usernameKey === 'string' &&
          typeof s.expiresAt === 'number' &&
          s.expiresAt > now &&
          accountsByUsername.has(s.usernameKey)
        ) {
          sessionsByHash.set(s.idHash, s);
        }
      }
    }
  } catch (err) {
    console.error('Could not load sports accounts store:', err instanceof Error ? err.message : err);
  }
}

function saveStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
    const payload = JSON.stringify({
      accounts: Array.from(accountsByUsername.values()),
      sessions: Array.from(sessionsByHash.values()),
    });
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error('Could not persist sports accounts store:', err instanceof Error ? err.message : err);
  }
}

loadStore();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${key}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function emitSessionCookie(res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_MAX_AGE_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

function getAuthenticatedAccount(req: Request): { account: SportsAccount; session: SportsSession } | null {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[SESSION_COOKIE];
  if (!raw || raw.length < 16) return null;
  const idHash = hashToken(raw);
  const sess = sessionsByHash.get(idHash);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    sessionsByHash.delete(idHash);
    saveStore();
    return null;
  }
  const acc = accountsByUsername.get(sess.usernameKey);
  if (!acc) return null;
  return { account: acc, session: sess };
}

function checkOriginSafe(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (xrw) return true;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin / non-browser client
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwarded = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    return originHost === forwarded || originHost === host;
  } catch {
    return false;
  }
}

function checkRateLimit(req: Request): boolean {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'anon')
    .split(',')[0]
    .trim();
  const now = Date.now();
  const entry = authRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    authRateMap.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_AUTH_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}

function toPublicProfile(acc: SportsAccount) {
  return {
    username: acc.username,
    email: acc.email,
    coins: Math.round(acc.coins),
    netProfit: Math.round(acc.netProfit),
    wins: acc.wins,
    losses: acc.losses,
    gamesPlayed: acc.gamesPlayed,
    bestMultiplier: Math.round(acc.bestMultiplier * 100) / 100,
    joinedAt: acc.createdAt,
  };
}

function toLeaderboardEntry(acc: SportsAccount) {
  return {
    username: acc.username,
    coins: Math.round(acc.coins),
    netProfit: Math.round(acc.netProfit),
    wins: acc.wins,
    losses: acc.losses,
    gamesPlayed: acc.gamesPlayed,
    bestMultiplier: Math.round(acc.bestMultiplier * 100) / 100,
    joinedAt: acc.createdAt,
  };
}

export function registerSportsAccountRoutes(
  app: Express,
  opts?: { hasAdFreePlan?: (req: Request) => boolean },
): void {
  const hasAdFreePlan = opts?.hasAdFreePlan;
  app.get('/api/sports/auth/me', (req: Request, res: Response) => {
    const auth = getAuthenticatedAccount(req);
    if (!auth) {
      return res.json({ loggedIn: false, user: null });
    }
    return res.json({ loggedIn: true, user: toPublicProfile(auth.account) });
  });

  app.post('/api/sports/auth/signup', (req: Request, res: Response) => {
    if (!checkOriginSafe(req)) {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    }
    const body = (req.body ?? {}) as {
      username?: string;
      email?: string;
      password?: string;
      startingCoins?: number;
    };
    const username = String(body.username || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!USERNAME_PATTERN.test(username)) {
      return res.status(400).json({
        error: 'Username must be 3–20 characters using only letters, numbers, or underscores.',
      });
    }
    if (!EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const usernameKey = username.toLowerCase();
    if (accountsByUsername.has(usernameKey)) {
      return res.status(409).json({ error: 'That username is already taken. Try another one.' });
    }
    if (usernameByEmail.has(email)) {
      return res.status(409).json({ error: 'An account with this email already exists. Log in instead.' });
    }

    const now = Date.now();
    const guestCoins = Number(body.startingCoins);
    const coins =
      Number.isFinite(guestCoins) && guestCoins >= 0 && guestCoins <= 100_000
        ? Math.max(STARTING_COINS, Math.round(guestCoins))
        : STARTING_COINS;

    const acc: SportsAccount = {
      username,
      usernameKey,
      email,
      passwordHash: hashPassword(password),
      coins,
      netProfit: 0,
      wins: 0,
      losses: 0,
      gamesPlayed: 0,
      bestMultiplier: 0,
      createdAt: now,
      updatedAt: now,
    };

    accountsByUsername.set(usernameKey, acc);
    usernameByEmail.set(email, usernameKey);

    const token = crypto.randomBytes(32).toString('hex');
    const sess: SportsSession = {
      idHash: hashToken(token),
      usernameKey,
      createdAt: now,
      expiresAt: now + SESSION_MAX_AGE_MS,
    };
    sessionsByHash.set(sess.idHash, sess);
    saveStore();

    emitSessionCookie(res, token);
    return res.status(201).json({ loggedIn: true, user: toPublicProfile(acc) });
  });

  app.post('/api/sports/auth/login', (req: Request, res: Response) => {
    if (!checkOriginSafe(req)) {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
    if (!checkRateLimit(req)) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    }
    const body = (req.body ?? {}) as { identifier?: string; password?: string };
    const identifier = String(body.identifier || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Enter your username (or email) and password.' });
    }

    const mappedKey = usernameByEmail.get(identifier) ?? identifier;
    const acc = accountsByUsername.get(mappedKey);
    if (!acc || !verifyPassword(password, acc.passwordHash)) {
      return res.status(401).json({ error: 'Incorrect username, email, or password.' });
    }

    const now = Date.now();
    const token = crypto.randomBytes(32).toString('hex');
    const sess: SportsSession = {
      idHash: hashToken(token),
      usernameKey: acc.usernameKey,
      createdAt: now,
      expiresAt: now + SESSION_MAX_AGE_MS,
    };
    sessionsByHash.set(sess.idHash, sess);
    saveStore();

    emitSessionCookie(res, token);
    return res.json({ loggedIn: true, user: toPublicProfile(acc) });
  });

  app.post('/api/sports/auth/logout', (req: Request, res: Response) => {
    if (!checkOriginSafe(req)) {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
    const auth = getAuthenticatedAccount(req);
    if (auth) {
      sessionsByHash.delete(auth.session.idHash);
      saveStore();
    }
    clearSessionCookie(res);
    return res.json({ loggedIn: false, user: null });
  });

  // Persist coin balance & arcade/prediction stats for logged-in user
  app.post('/api/sports/account/sync', (req: Request, res: Response) => {
    if (!checkOriginSafe(req)) {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
    const auth = getAuthenticatedAccount(req);
    if (!auth) {
      return res.status(401).json({ error: 'Log in to save your stats and appear on the leaderboard.' });
    }

    const body = (req.body ?? {}) as {
      coins?: number;
      netProfitDelta?: number;
      winsDelta?: number;
      lossesDelta?: number;
      gamesPlayedDelta?: number;
      bestMultiplier?: number;
    };

    const acc = auth.account;
    if (typeof body.coins === 'number' && Number.isFinite(body.coins)) {
      acc.coins = Math.max(0, Math.min(10_000_000, Math.round(body.coins)));
    }
    if (typeof body.netProfitDelta === 'number' && Number.isFinite(body.netProfitDelta)) {
      acc.netProfit += Math.max(-500_000, Math.min(500_000, Math.round(body.netProfitDelta)));
    }
    if (typeof body.winsDelta === 'number' && Number.isFinite(body.winsDelta) && body.winsDelta > 0) {
      acc.wins += Math.min(50, Math.round(body.winsDelta));
    }
    if (typeof body.lossesDelta === 'number' && Number.isFinite(body.lossesDelta) && body.lossesDelta > 0) {
      acc.losses += Math.min(50, Math.round(body.lossesDelta));
    }
    if (typeof body.gamesPlayedDelta === 'number' && Number.isFinite(body.gamesPlayedDelta) && body.gamesPlayedDelta > 0) {
      acc.gamesPlayed += Math.min(50, Math.round(body.gamesPlayedDelta));
    }
    if (typeof body.bestMultiplier === 'number' && Number.isFinite(body.bestMultiplier)) {
      acc.bestMultiplier = Math.max(acc.bestMultiplier, Math.min(500, body.bestMultiplier));
    }
    acc.updatedAt = Date.now();
    saveStore();

    return res.json({ user: toPublicProfile(acc) });
  });

  // Public global leaderboard (usernames + coin stats only — zero emails or hashes)
  app.get('/api/sports/leaderboard', (req: Request, res: Response) => {
    const sortBy = String(req.query.sort || 'coins');
    const auth = getAuthenticatedAccount(req);
    const list = Array.from(accountsByUsername.values()).map(toLeaderboardEntry);

    list.sort((a, b) => {
      if (sortBy === 'profit') return b.netProfit - a.netProfit || b.coins - a.coins;
      if (sortBy === 'wins') return b.wins - a.wins || b.coins - a.coins;
      if (sortBy === 'multiplier') return b.bestMultiplier - a.bestMultiplier || b.coins - a.coins;
      return b.coins - a.coins || b.netProfit - a.netProfit;
    });

    const ranked = list.slice(0, 100).map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
      isMe: auth ? entry.username.toLowerCase() === auth.account.usernameKey : false,
    }));

    return res.json({
      entries: ranked,
      totalPlayers: list.length,
      currentUsername: auth?.account.username ?? null,
    });
  });

  // Watch-ads coin reward status (marks adFree true for active paid/lifetime plans)
  app.get('/api/sports/ads/status', (req: Request, res: Response) => {
    const auth = getAuthenticatedAccount(req);
    return res.json(getAdStatusPayload(req, auth, hasAdFreePlan));
  });

  // Watch-ads coin reward claim (daily cap + cooldown enforced server-side)
  app.post('/api/sports/ads/claim', (req: Request, res: Response) => {
    if (!checkOriginSafe(req)) {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
    const auth = getAuthenticatedAccount(req);
    const key = getAdTrackerKey(req, auth);
    const today = adDayKey();
    let t = adWatchMap.get(key);
    if (!t || t.day !== today) {
      t = { day: today, count: 0, lastClaimAt: t?.lastClaimAt ?? 0, totalCoins: t?.totalCoins ?? 0 };
      adWatchMap.set(key, t);
    }

    if (t.count >= AD_DAILY_LIMIT) {
      return res.status(429).json({
        error: `Daily reward limit reached (${AD_DAILY_LIMIT}/${AD_DAILY_LIMIT}). Come back tomorrow for more free coins!`,
      });
    }

    const elapsed = Date.now() - t.lastClaimAt;
    if (t.lastClaimAt > 0 && elapsed < AD_COOLDOWN_MS) {
      const wait = Math.ceil((AD_COOLDOWN_MS - elapsed) / 1000);
      return res.status(429).json({ error: `Please wait ${wait}s before claiming the next bonus.` });
    }

    t.count += 1;
    t.lastClaimAt = Date.now();
    t.totalCoins += AD_REWARD_COINS;

    let updatedUser = null;
    if (auth) {
      auth.account.coins = Math.min(10_000_000, Math.round(auth.account.coins + AD_REWARD_COINS));
      auth.account.updatedAt = Date.now();
      saveStore();
      updatedUser = toPublicProfile(auth.account);
    }

    return res.json({
      rewardCoins: AD_REWARD_COINS,
      status: getAdStatusPayload(req, auth, hasAdFreePlan),
      user: updatedUser,
    });
  });
}
