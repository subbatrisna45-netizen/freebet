import type { Express, Request, Response } from 'express';
import type { GoogleGenAI } from '@google/genai';

export type SportCategory =
  | 'all'
  | 'soccer'
  | 'cricket'
  | 'basketball'
  | 'football'
  | 'baseball'
  | 'hockey'
  | 'tennis'
  | 'mma'
  | 'racing'
  | 'golf';

export type MatchState = 'live' | 'upcoming' | 'final';

export interface MarketOption {
  id: string;
  market: 'winner' | 'spread' | 'total' | 'session';
  label: string;
  sublabel?: string;
  side: 'home' | 'away' | 'draw' | 'over' | 'under';
  baseOdds: number;
  line?: string;
  impliedProb: number;
  minStake?: number;
  sessionGroup?: string;
}

export interface LiveTeamInfo {
  id: string;
  name: string;
  shortName: string;
  abbreviation: string;
  score: string;
  record?: string;
  logo?: string;
  color: string;
  winner?: boolean;
}

export interface LiveMatchItem {
  id: string;
  sport: Exclude<SportCategory, 'all'>;
  sportLabel: string;
  league: string;
  leagueSlug: string;
  formatLabel?: string;
  name: string;
  shortName: string;
  date: string;
  state: MatchState;
  statusText: string;
  clock?: string;
  period?: number;
  venue?: string;
  home: LiveTeamInfo;
  away: LiveTeamInfo;
  hasRealOdds: boolean;
  oddsProvider?: string;
  markets: MarketOption[];
  sessionMarkets?: MarketOption[];
  isIndividualEvent?: boolean;
  eventNote?: string;
}

interface FeedConfig {
  sport: Exclude<SportCategory, 'all'>;
  sportLabel: string;
  league: string;
  leagueSlug: string;
  url: string;
  allowDraw?: boolean;
}

const ESPN_FEEDS: FeedConfig[] = [
  { sport: 'soccer', sportLabel: 'Football', league: 'Premier League', leagueSlug: 'eng.1', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard', allowDraw: true },
  { sport: 'soccer', sportLabel: 'Football', league: 'La Liga', leagueSlug: 'esp.1', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard', allowDraw: true },
  { sport: 'soccer', sportLabel: 'Football', league: 'Champions League', leagueSlug: 'uefa.champions', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard', allowDraw: true },
  { sport: 'soccer', sportLabel: 'Football', league: 'Serie A', leagueSlug: 'ita.1', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard', allowDraw: true },
  { sport: 'soccer', sportLabel: 'Football', league: 'Bundesliga', leagueSlug: 'ger.1', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1/scoreboard', allowDraw: true },
  { sport: 'soccer', sportLabel: 'Football', league: 'Ligue 1', leagueSlug: 'fra.1', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard', allowDraw: true },
  { sport: 'soccer', sportLabel: 'Football', league: 'EFL Championship', leagueSlug: 'eng.2', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.2/scoreboard', allowDraw: true },
  { sport: 'soccer', sportLabel: 'Football', league: 'ISL India', leagueSlug: 'ind.1', url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ind.1/scoreboard', allowDraw: true },
  { sport: 'basketball', sportLabel: 'Basketball', league: 'NBA', leagueSlug: 'nba', url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard' },
  { sport: 'basketball', sportLabel: 'Basketball', league: 'WNBA', leagueSlug: 'wnba', url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/wnba/scoreboard' },
  { sport: 'basketball', sportLabel: 'Basketball', league: 'NCAAM', leagueSlug: 'ncaam', url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard' },
  { sport: 'cricket', sportLabel: 'Cricket', league: 'IPL', leagueSlug: 'ipl', url: 'https://site.api.espn.com/apis/site/v2/sports/cricket/8048/scoreboard' },
  { sport: 'cricket', sportLabel: 'Cricket', league: 'Big Bash League', leagueSlug: 'bbl', url: 'https://site.api.espn.com/apis/site/v2/sports/cricket/8044/scoreboard' },
  { sport: 'cricket', sportLabel: 'Cricket', league: 'Pakistan Super League', leagueSlug: 'psl', url: 'https://site.api.espn.com/apis/site/v2/sports/cricket/8679/scoreboard' },
  { sport: 'cricket', sportLabel: 'Cricket', league: 'Bangladesh Premier League', leagueSlug: 'bpl', url: 'https://site.api.espn.com/apis/site/v2/sports/cricket/8653/scoreboard' },
  { sport: 'cricket', sportLabel: 'Cricket', league: 'ICC Champions Trophy', leagueSlug: 'icc-ct', url: 'https://site.api.espn.com/apis/site/v2/sports/cricket/8037/scoreboard' },
  { sport: 'cricket', sportLabel: 'Cricket', league: 'County Championship', leagueSlug: 'county', url: 'https://site.api.espn.com/apis/site/v2/sports/cricket/8052/scoreboard' },
  { sport: 'cricket', sportLabel: 'Cricket', league: 'Sheffield Shield', leagueSlug: 'shield', url: 'https://site.api.espn.com/apis/site/v2/sports/cricket/8043/scoreboard' },
  { sport: 'football', sportLabel: 'NFL / CFB', league: 'NFL', leagueSlug: 'nfl', url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard' },
  { sport: 'football', sportLabel: 'NFL / CFB', league: 'College Football', leagueSlug: 'cfb', url: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard' },
  { sport: 'baseball', sportLabel: 'Baseball', league: 'MLB', leagueSlug: 'mlb', url: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard' },
  { sport: 'hockey', sportLabel: 'Ice Hockey', league: 'NHL', leagueSlug: 'nhl', url: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard' },
  { sport: 'tennis', sportLabel: 'Tennis', league: 'ATP Tour', leagueSlug: 'atp', url: 'https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard' },
  { sport: 'tennis', sportLabel: 'Tennis', league: 'WTA Tour', leagueSlug: 'wta', url: 'https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard' },
  { sport: 'mma', sportLabel: 'MMA', league: 'UFC', leagueSlug: 'ufc', url: 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard' },
  { sport: 'racing', sportLabel: 'Racing', league: 'Formula 1', leagueSlug: 'f1', url: 'https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard' },
  { sport: 'golf', sportLabel: 'Golf', league: 'PGA Tour', leagueSlug: 'pga', url: 'https://site.api.espn.com/apis/site/v2/sports/golf/pga/scoreboard' },
];

const CACHE_TTL_MS = 20_000;
let cachedMatches: LiveMatchItem[] = [];
let cachedAt = 0;
let inflightFetch: Promise<LiveMatchItem[]> | null = null;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function americanToDecimal(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s || s === 'EVEN' || s === 'EV') return 2.0;
  const num = Number(s.replace(/^\+/, ''));
  if (!Number.isFinite(num) || num === 0) return null;
  if (num > 0) return round2(clamp(1 + num / 100, 1.05, 18));
  return round2(clamp(1 + 100 / Math.abs(num), 1.05, 18));
}

function parseWinPct(record?: string): number {
  if (!record) return 0.5;
  const match = record.match(/(\d+)\s*-\s*(\d+)(?:\s*-\s*(\d+))?/);
  if (!match) return 0.5;
  const w = Number(match[1]);
  const l = Number(match[2]);
  const t = match[3] ? Number(match[3]) : 0;
  const total = w + l + t;
  if (total === 0) return 0.5;
  return (w + t * 0.5) / total;
}

function parseNumericScore(scoreStr: string): number {
  if (!scoreStr) return 0;
  const m = String(scoreStr).match(/^(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

function hashSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function safeHexColor(raw: unknown, fallback: string): string {
  const s = String(raw || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s}`;
  return fallback;
}

function buildFallbackAbbr(name: string): string {
  const clean = name.trim();
  if (!clean) return 'TM';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0] + (parts[2]?.[0] || '')).toUpperCase().slice(0, 3);
  }
  return clean.slice(0, 3).toUpperCase();
}

function deriveFairMarkets(params: {
  id: string;
  sport: Exclude<SportCategory, 'all'>;
  state: MatchState;
  home: LiveTeamInfo;
  away: LiveTeamInfo;
  allowDraw: boolean;
  espnOdds: Record<string, unknown> | null;
}): { markets: MarketOption[]; hasRealOdds: boolean; oddsProvider?: string } {
  const { id, sport, state, home, away, allowDraw, espnOdds } = params;
  const markets: MarketOption[] = [];
  let hasRealOdds = false;
  let oddsProvider: string | undefined;

  if (espnOdds) {
    const provider = (espnOdds.provider as { name?: string } | undefined)?.name;
    const ml = espnOdds.moneyline as {
      home?: { close?: { odds?: string }; open?: { odds?: string } };
      away?: { close?: { odds?: string }; open?: { odds?: string } };
      draw?: { close?: { odds?: string }; open?: { odds?: string } };
    } | undefined;

    const homeOdds = americanToDecimal(ml?.home?.close?.odds ?? ml?.home?.open?.odds);
    const awayOdds = americanToDecimal(ml?.away?.close?.odds ?? ml?.away?.open?.odds);
    const drawOdds = americanToDecimal(ml?.draw?.close?.odds ?? ml?.draw?.open?.odds);

    if (homeOdds && awayOdds) {
      hasRealOdds = true;
      oddsProvider = provider || 'Market feed';
      markets.push({
        id: `${id}:ml:home`,
        market: 'winner',
        label: home.shortName || home.name,
        sublabel: 'Match winner',
        side: 'home',
        baseOdds: homeOdds,
        impliedProb: Math.round((1 / homeOdds) * 100),
      });
      if (allowDraw) {
        const dOdds = drawOdds ?? 3.35;
        markets.push({
          id: `${id}:ml:draw`,
          market: 'winner',
          label: 'Draw',
          sublabel: 'Full time',
          side: 'draw',
          baseOdds: dOdds,
          impliedProb: Math.round((1 / dOdds) * 100),
        });
      }
      markets.push({
        id: `${id}:ml:away`,
        market: 'winner',
        label: away.shortName || away.name,
        sublabel: 'Match winner',
        side: 'away',
        baseOdds: awayOdds,
        impliedProb: Math.round((1 / awayOdds) * 100),
      });
    }

    const spread = espnOdds.pointSpread as {
      home?: { close?: { line?: string; odds?: string } };
      away?: { close?: { line?: string; odds?: string } };
    } | undefined;
    const homeSpreadLine = spread?.home?.close?.line;
    const homeSpreadOdds = americanToDecimal(spread?.home?.close?.odds) ?? 1.91;
    const awaySpreadLine = spread?.away?.close?.line;
    const awaySpreadOdds = americanToDecimal(spread?.away?.close?.odds) ?? 1.91;
    if (homeSpreadLine && awaySpreadLine) {
      markets.push({
        id: `${id}:sp:home`,
        market: 'spread',
        label: `${home.abbreviation} ${homeSpreadLine}`,
        sublabel: 'Spread',
        side: 'home',
        line: homeSpreadLine,
        baseOdds: homeSpreadOdds,
        impliedProb: Math.round((1 / homeSpreadOdds) * 100),
      });
      markets.push({
        id: `${id}:sp:away`,
        market: 'spread',
        label: `${away.abbreviation} ${awaySpreadLine}`,
        sublabel: 'Spread',
        side: 'away',
        line: awaySpreadLine,
        baseOdds: awaySpreadOdds,
        impliedProb: Math.round((1 / awaySpreadOdds) * 100),
      });
    }

    const total = espnOdds.total as {
      over?: { close?: { line?: string; odds?: string } };
      under?: { close?: { line?: string; odds?: string } };
    } | undefined;
    const overLine = total?.over?.close?.line;
    const overOdds = americanToDecimal(total?.over?.close?.odds) ?? 1.9;
    const underLine = total?.under?.close?.line;
    const underOdds = americanToDecimal(total?.under?.close?.odds) ?? 1.9;
    if (overLine && underLine) {
      markets.push({
        id: `${id}:ou:over`,
        market: 'total',
        label: `Over ${overLine.replace(/^o/i, '')}`,
        sublabel: 'Total points',
        side: 'over',
        line: overLine,
        baseOdds: overOdds,
        impliedProb: Math.round((1 / overOdds) * 100),
      });
      markets.push({
        id: `${id}:ou:under`,
        market: 'total',
        label: `Under ${underLine.replace(/^u/i, '')}`,
        sublabel: 'Total points',
        side: 'under',
        line: underLine,
        baseOdds: underOdds,
        impliedProb: Math.round((1 / underOdds) * 100),
      });
    }
  }

  if (markets.filter((m) => m.market === 'winner').length === 0) {
    // Derive fair starting probabilities from team records, subtle home edge, and live score state
    const hPct = parseWinPct(home.record);
    const aPct = parseWinPct(away.record);
    const jitter = ((hashSeed(id) % 15) - 7) * 0.01;
    let pHome = clamp(0.5 + (hPct - aPct) * 0.45 + 0.04 + jitter, 0.16, 0.84);

    if (state === 'live') {
      const hScore = parseNumericScore(home.score);
      const aScore = parseNumericScore(away.score);
      const diff = hScore - aScore;
      const scale = sport === 'basketball' ? 0.018 : sport === 'football' ? 0.025 : sport === 'cricket' ? 0.005 : 0.14;
      pHome = clamp(pHome + diff * scale, 0.08, 0.92);
    }

    const pDraw = allowDraw ? clamp(0.24 - Math.abs(pHome - 0.5) * 0.25, 0.12, 0.28) : 0;
    const pAway = clamp(1 - pHome - pDraw, 0.06, 0.9);
    const pHomeNorm = pHome / (pHome + pAway + pDraw);
    const pAwayNorm = pAway / (pHome + pAway + pDraw);
    const pDrawNorm = pDraw / (pHome + pAway + pDraw);

    const homeOdds = round2(clamp(0.95 / pHomeNorm, 1.12, 9.5));
    const awayOdds = round2(clamp(0.95 / pAwayNorm, 1.12, 9.5));

    markets.push({
      id: `${id}:ml:home`,
      market: 'winner',
      label: home.shortName || home.name,
      sublabel: 'Match winner',
      side: 'home',
      baseOdds: homeOdds,
      impliedProb: Math.round(pHomeNorm * 100),
    });
    if (allowDraw) {
      const drawOdds = round2(clamp(0.95 / pDrawNorm, 2.5, 6.5));
      markets.push({
        id: `${id}:ml:draw`,
        market: 'winner',
        label: 'Draw',
        sublabel: 'Full time',
        side: 'draw',
        baseOdds: drawOdds,
        impliedProb: Math.round(pDrawNorm * 100),
      });
    }
    markets.push({
      id: `${id}:ml:away`,
      market: 'winner',
      label: away.shortName || away.name,
      sublabel: 'Match winner',
      side: 'away',
      baseOdds: awayOdds,
      impliedProb: Math.round(pAwayNorm * 100),
    });
  }

  return { markets, hasRealOdds, oddsProvider };
}

function mapState(rawState?: string): MatchState {
  if (rawState === 'in') return 'live';
  if (rawState === 'post') return 'final';
  return 'upcoming';
}

function parseEspnFeed(feed: FeedConfig, data: Record<string, unknown>): LiveMatchItem[] {
  const events = Array.isArray(data.events) ? (data.events as Array<Record<string, unknown>>) : [];
  const items: LiveMatchItem[] = [];

  for (const ev of events.slice(0, 14)) {
    const evId = String(ev.id || `${feed.leagueSlug}-${items.length}`);
    const competitions = Array.isArray(ev.competitions)
      ? (ev.competitions as Array<Record<string, unknown>>)
      : [];
    const comp = competitions[0];
    if (!comp) continue;

    const statusObj = (ev.status ?? comp.status ?? {}) as Record<string, unknown>;
    const statusType = (statusObj.type ?? {}) as Record<string, unknown>;
    const state = mapState(typeof statusType.state === 'string' ? statusType.state : undefined);
    const statusText = String(
      statusType.shortDetail || statusType.description || statusType.detail || (state === 'live' ? 'Live' : state === 'final' ? 'Final' : 'Scheduled'),
    );
    const clock = typeof statusObj.displayClock === 'string' && statusObj.displayClock !== '0:00' ? statusObj.displayClock : undefined;
    const period = typeof statusObj.period === 'number' && statusObj.period > 0 ? statusObj.period : undefined;
    const venueObj = (comp.venue ?? {}) as { fullName?: string; address?: { city?: string } };
    const venue = venueObj.fullName || venueObj.address?.city || undefined;
    const competitors = Array.isArray(comp.competitors)
      ? (comp.competitors as Array<Record<string, unknown>>)
      : [];

    const isTeamMatch =
      competitors.length >= 2 &&
      Boolean((competitors[0].team as Record<string, unknown> | undefined)?.displayName ||
        (competitors[0].team as Record<string, unknown> | undefined)?.name ||
        (competitors[0].athlete as Record<string, unknown> | undefined)?.displayName);

    if (!isTeamMatch) {
      // Event-style item (e.g., F1 Grand Prix, PGA Tour, UFC Card, ATP Tournament)
      const topTwo = competitors.slice(0, 2);
      const nameStr = String(ev.name || ev.shortName || `${feed.league} Event`);
      const firstLabel = String(
        (topTwo[0]?.athlete as { shortName?: string; displayName?: string } | undefined)?.shortName ||
          (topTwo[0]?.athlete as { displayName?: string } | undefined)?.displayName ||
          'Field Leader',
      );
      const secondLabel = String(
        (topTwo[1]?.athlete as { shortName?: string; displayName?: string } | undefined)?.shortName ||
          (topTwo[1]?.athlete as { displayName?: string } | undefined)?.displayName ||
          'Top Challenger',
      );
      const home: LiveTeamInfo = {
        id: `${evId}-h`,
        name: firstLabel,
        shortName: firstLabel,
        abbreviation: buildFallbackAbbr(firstLabel),
        score: topTwo[0]?.score !== undefined ? String(topTwo[0].score) : '-',
        color: '#10b981',
        winner: Boolean(topTwo[0]?.winner),
      };
      const away: LiveTeamInfo = {
        id: `${evId}-a`,
        name: secondLabel,
        shortName: secondLabel,
        abbreviation: buildFallbackAbbr(secondLabel),
        score: topTwo[1]?.score !== undefined ? String(topTwo[1].score) : '-',
        color: '#3b82f6',
        winner: Boolean(topTwo[1]?.winner),
      };
      const { markets, hasRealOdds, oddsProvider } = deriveFairMarkets({
        id: `${feed.leagueSlug}-${evId}`,
        sport: feed.sport,
        state,
        home,
        away,
        allowDraw: false,
        espnOdds: null,
      });
      items.push({
        id: `${feed.leagueSlug}-${evId}`,
        sport: feed.sport,
        sportLabel: feed.sportLabel,
        league: feed.league,
        leagueSlug: feed.leagueSlug,
        name: nameStr,
        shortName: String(ev.shortName || nameStr),
        date: String(ev.date || new Date().toISOString()),
        state,
        statusText,
        clock,
        period,
        venue,
        home,
        away,
        hasRealOdds,
        oddsProvider,
        markets,
        isIndividualEvent: true,
        eventNote: feed.league,
      });
      continue;
    }

    const homeRaw = competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
    const awayRaw = competitors.find((c) => c.homeAway === 'away') ?? competitors[1];

    const extractParticipant = (c: Record<string, unknown>, fallbackColor: string): LiveTeamInfo => {
      const team = (c.team ?? {}) as Record<string, unknown>;
      const athlete = (c.athlete ?? {}) as Record<string, unknown>;
      const name = String(team.displayName || athlete.displayName || team.name || athlete.shortName || 'Team');
      const shortName = String(team.shortDisplayName || athlete.shortName || team.name || name);
      const abbr = String(team.abbreviation || buildFallbackAbbr(shortName));
      const records = Array.isArray(c.records) ? (c.records as Array<{ summary?: string }>) : [];
      const record = records[0]?.summary || undefined;
      const logo =
        typeof team.logo === 'string'
          ? team.logo
          : Array.isArray(team.logos) && typeof (team.logos[0] as { href?: string })?.href === 'string'
            ? (team.logos[0] as { href: string }).href
            : typeof (athlete.flag as { href?: string } | undefined)?.href === 'string'
              ? (athlete.flag as { href: string }).href
              : undefined;
      const rawScore =
        typeof c.score === 'string' || typeof c.score === 'number'
          ? String(c.score)
          : state === 'upcoming'
            ? '-'
            : '0';

      return {
        id: String(c.id || team.id || athlete.id || abbr),
        name,
        shortName,
        abbreviation: abbr,
        score: rawScore,
        record,
        logo,
        color: safeHexColor(team.color, fallbackColor),
        winner: Boolean(c.winner),
      };
    };

    const home = extractParticipant(homeRaw, '#10b981');
    const away = extractParticipant(awayRaw, '#f59e0b');
    const oddsArr = Array.isArray(comp.odds) ? (comp.odds as Array<Record<string, unknown>>) : [];
    const espnOdds = oddsArr[0] ?? null;

    const { markets, hasRealOdds, oddsProvider } = deriveFairMarkets({
      id: `${feed.leagueSlug}-${evId}`,
      sport: feed.sport,
      state,
      home,
      away,
      allowDraw: Boolean(feed.allowDraw),
      espnOdds,
    });

    const sessionMarkets =
      feed.sport === 'cricket'
        ? buildCricketSessionMarkets(
            `${feed.leagueSlug}-${evId}`,
            detectCricketFormat(feed.league, String(ev.name || '')),
            state,
            home,
            away,
          )
        : undefined;

    items.push({
      id: `${feed.leagueSlug}-${evId}`,
      sport: feed.sport,
      sportLabel: feed.sportLabel,
      league: feed.league,
      leagueSlug: feed.leagueSlug,
      formatLabel:
        feed.sport === 'cricket'
          ? detectCricketFormat(feed.league, String(ev.name || ''))
          : undefined,
      name: String(ev.name || `${away.name} at ${home.name}`),
      shortName: String(ev.shortName || `${away.abbreviation} @ ${home.abbreviation}`),
      date: String(ev.date || new Date().toISOString()),
      state,
      statusText,
      clock,
      period,
      venue,
      home,
      away,
      hasRealOdds,
      oddsProvider,
      markets,
      sessionMarkets,
    });
  }

  return items;
}

function detectCricketFormat(league: string, notesText: string): string {
  const hay = `${league} ${notesText}`.toLowerCase();
  if (hay.includes('t20i') || hay.includes('international t20')) return 'T20I';
  if (hay.includes('odi') || hay.includes('one-day') || hay.includes('50-over')) return 'ODI';
  if (hay.includes('test') || hay.includes('first-class') || hay.includes('shield') || hay.includes('county')) return 'Test / FC';
  if (hay.includes('ipl')) return 'IPL T20';
  if (hay.includes('big bash') || hay.includes('bbl')) return 'BBL T20';
  if (hay.includes('psl') || hay.includes('pakistan super')) return 'PSL T20';
  if (hay.includes('bpl') || hay.includes('bangladesh premier')) return 'BPL T20';
  if (hay.includes('t10')) return 'T10';
  if (hay.includes('vijay hazare') || hay.includes('list a')) return 'List A';
  if (hay.includes('t20')) return 'T20';
  return 'Cricket';
}

function buildCricketSessionMarkets(
  matchId: string,
  formatLabel: string,
  state: MatchState,
  home: LiveTeamInfo,
  away: LiveTeamInfo,
): MarketOption[] {
  const seed = hashSeed(matchId);
  const jitter = (offset: number, span: number) => ((seed + offset * 17) % (span * 2 + 1)) - span;
  const isLong = formatLabel === 'ODI' || formatLabel === 'List A' || formatLabel === 'Test / FC';
  const isTest = formatLabel === 'Test / FC';

  // Read live runs if already batting
  const liveRuns = Math.max(parseNumericScore(home.score), parseNumericScore(away.score));
  const bump = state === 'live' && liveRuns > 20 ? Math.min(40, Math.floor(liveRuns * 0.15)) : 0;

  const ppLine = (isTest ? 38 : isLong ? 49 : 46) + jitter(1, 5) + Math.floor(bump * 0.2);
  const ov10Line = (isTest ? 64 : isLong ? 78 : 79) + jitter(2, 7) + Math.floor(bump * 0.35);
  const ov15Line = (isTest ? 96 : isLong ? 112 : 122) + jitter(3, 9) + Math.floor(bump * 0.5);
  const inningsLine =
    (isTest ? 295 : isLong ? 276 : 168) + jitter(4, isTest ? 24 : 18) + (state === 'live' ? Math.floor(bump * 0.6) : 0);
  const sixesLine = (isTest ? 6.5 : isLong ? 11.5 : 13.5) + (Math.abs(jitter(5, 2)) % 3);
  const foursLine = (isTest ? 34.5 : isLong ? 46.5 : 27.5) + (Math.abs(jitter(6, 3)) % 4);
  const openPartLine = (isTest ? 28.5 : isLong ? 33.5 : 24.5) + jitter(7, 4);

  const makePair = (
    slug: string,
    group: string,
    lineText: string,
    yesOdds: number,
    noOdds: number,
  ): MarketOption[] => [
    {
      id: `${matchId}:sess:${slug}:over`,
      market: 'session',
      sessionGroup: group,
      label: `${group} YES ${lineText}`,
      sublabel: 'Min 100 · Over',
      side: 'over',
      line: `o${lineText}`,
      baseOdds: yesOdds,
      impliedProb: Math.round((1 / yesOdds) * 100),
      minStake: 100,
    },
    {
      id: `${matchId}:sess:${slug}:under`,
      market: 'session',
      sessionGroup: group,
      label: `${group} NO ${lineText}`,
      sublabel: 'Min 100 · Under',
      side: 'under',
      line: `u${lineText}`,
      baseOdds: noOdds,
      impliedProb: Math.round((1 / noOdds) * 100),
      minStake: 100,
    },
  ];

  return [
    ...makePair('6ov', '6 Over Runs', `${ppLine}.5`, 1.9, 1.9),
    ...makePair('10ov', '10 Over Runs', `${ov10Line}.5`, 1.92, 1.88),
    ...makePair('15ov', '15 Over Runs', `${ov15Line}.5`, 1.9, 1.9),
    ...makePair('inn1', isTest ? '1st Inns Runs' : isLong ? '50 Over Runs' : '20 Over Runs', `${inningsLine}.5`, 1.94, 1.86),
    ...makePair('sixes', 'Total Match Sixes', `${sixesLine}`, 1.95, 1.85),
    ...makePair('fours', 'Total Match Fours', `${foursLine}`, 1.9, 1.9),
    ...makePair('openp', '1st Wkt Partnership', `${openPartLine}`, 1.9, 1.9),
    {
      id: `${matchId}:sess:nwkt:over`,
      market: 'session',
      sessionGroup: 'Next Wicket Method',
      label: 'Next Wkt: Caught',
      sublabel: 'Min 100 · Session',
      side: 'over',
      line: 'o0.5',
      baseOdds: 1.62,
      impliedProb: 62,
      minStake: 100,
    },
    {
      id: `${matchId}:sess:nwkt:under`,
      market: 'session',
      sessionGroup: 'Next Wicket Method',
      label: 'Next Wkt: Bowled / LBW / Other',
      sublabel: 'Min 100 · Session',
      side: 'under',
      line: 'u0.5',
      baseOdds: 2.3,
      impliedProb: 43,
      minStake: 100,
    },
  ];
}

function formatYmd(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

async function fetchCricketHeaderDay(dateParam?: string): Promise<LiveMatchItem[]> {
  const url = dateParam
    ? `https://site.web.api.espn.com/apis/personalized/v2/scoreboard/header?sport=cricket&dates=${encodeURIComponent(dateParam)}`
    : 'https://site.web.api.espn.com/apis/personalized/v2/scoreboard/header?sport=cricket';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      sports?: Array<{
        leagues?: Array<{
          id?: string;
          name?: string;
          events?: Array<Record<string, unknown>>;
        }>;
      }>;
    };
    const leagues = data.sports?.[0]?.leagues ?? [];
    const items: LiveMatchItem[] = [];

    for (const lg of leagues) {
      const leagueId = String(lg.id || '').replace(/\D/g, '');
      const leagueName = String(lg.name || 'International Cricket');
      const leagueSlug = leagueId ? `cric-${leagueId}` : 'cric-intl';
      const events = Array.isArray(lg.events) ? lg.events : [];

      for (const ev of events.slice(0, 12)) {
        const evId = String(ev.id || '');
        if (!evId) continue;
        const comps = Array.isArray(ev.competitors) ? (ev.competitors as Array<Record<string, unknown>>) : [];
        if (comps.length < 2) continue;
        const homeRaw = comps.find((c) => c.homeAway === 'home') ?? comps[0];
        const awayRaw = comps.find((c) => c.homeAway === 'away') ?? comps[1];

        const statusType = ((ev.fullStatus as { type?: Record<string, unknown> } | undefined)?.type ??
          (ev.status as { type?: Record<string, unknown> } | undefined)?.type ??
          {}) as Record<string, unknown>;
        const state = mapState(typeof statusType.state === 'string' ? statusType.state : undefined);
        const statusText = String(
          statusType.shortDetail ||
            statusType.description ||
            statusType.detail ||
            (state === 'live' ? 'Live' : state === 'final' ? 'Final' : 'Scheduled'),
        );

        const notesArr = Array.isArray(ev.notes) ? (ev.notes as Array<{ text?: string }>) : [];
        const notesText = notesArr.map((n) => n.text || '').join(' · ');
        const formatLabel = detectCricketFormat(leagueName, notesText);

        const toTeam = (c: Record<string, unknown>, fallbackColor: string): LiveTeamInfo => {
          const name = String(c.displayName || c.name || 'Team');
          const abbr = String(c.abbreviation || buildFallbackAbbr(name)).slice(0, 5);
          const score =
            c.score !== undefined && c.score !== ''
              ? String(c.score)
              : state === 'upcoming'
                ? '-'
                : '0';
          return {
            id: String(c.id || abbr),
            name,
            shortName: String(c.shortDisplayName || name),
            abbreviation: abbr,
            score,
            record: typeof c.record === 'string' ? c.record : undefined,
            logo: typeof c.logo === 'string' ? c.logo : undefined,
            color: safeHexColor(c.color, fallbackColor),
            winner: Boolean(c.winner),
          };
        };

        const home = toTeam(homeRaw, '#10b981');
        const away = toTeam(awayRaw, '#f59e0b');
        const id = `${leagueSlug}-${evId}`;

        const { markets, hasRealOdds, oddsProvider } = deriveFairMarkets({
          id,
          sport: 'cricket',
          state,
          home,
          away,
          allowDraw: formatLabel === 'Test / FC',
          espnOdds: null,
        });

        const sessionMarkets = buildCricketSessionMarkets(id, formatLabel, state, home, away);

        items.push({
          id,
          sport: 'cricket',
          sportLabel: 'Cricket',
          league: leagueName,
          leagueSlug,
          formatLabel,
          name: String(ev.name || `${home.name} v ${away.name}`),
          shortName: String(ev.shortName || `${home.abbreviation} v ${away.abbreviation}`),
          date: String(ev.date || new Date().toISOString()),
          state,
          statusText,
          venue: typeof ev.location === 'string' ? ev.location : undefined,
          home,
          away,
          hasRealOdds,
          oddsProvider,
          markets,
          sessionMarkets,
          eventNote: notesArr.find((n) => (n.text || '').toLowerCase().includes('toss') || (n.text || '').toLowerCase().includes('won'))?.text,
        });
      }
    }

    return items;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchSingleFeed(feed: FeedConfig): Promise<LiveMatchItem[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(feed.url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Record<string, unknown>;
    return parseEspnFeed(feed, data);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function getAllLiveMatches(force = false): Promise<LiveMatchItem[]> {
  const now = Date.now();
  if (!force && cachedMatches.length > 0 && now - cachedAt < CACHE_TTL_MS) {
    return cachedMatches;
  }
  if (inflightFetch) return inflightFetch;

  inflightFetch = (async () => {
    const [feedResults, cricToday, cricTomorrow, cricDayAfter] = await Promise.all([
      Promise.all(ESPN_FEEDS.map((f) => fetchSingleFeed(f))),
      fetchCricketHeaderDay(undefined),
      fetchCricketHeaderDay(formatYmd(1)),
      fetchCricketHeaderDay(formatYmd(2)),
    ]);

    // Deduplicate matches by trailing numeric event ID + sport
    const seen = new Set<string>();
    const combined: LiveMatchItem[] = [];
    for (const m of [...cricToday, ...cricTomorrow, ...cricDayAfter, ...feedResults.flat()]) {
      const eventNum = m.id.split('-').pop() || m.id;
      const key = `${m.sport}:${eventNum}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(m);
    }

    // Sort: live first, then upcoming (earliest soonest), then final (most recent first)
    const rank = (s: MatchState) => (s === 'live' ? 0 : s === 'upcoming' ? 1 : 2);
    combined.sort((a, b) => {
      const ra = rank(a.state);
      const rb = rank(b.state);
      if (ra !== rb) return ra - rb;
      const ta = new Date(a.date).getTime() || 0;
      const tb = new Date(b.date).getTime() || 0;
      if (a.state === 'upcoming') return ta - tb;
      return tb - ta;
    });

    if (combined.length > 0) {
      cachedMatches = combined;
      cachedAt = Date.now();
    }
    return cachedMatches;
  })();

  try {
    return await inflightFetch;
  } finally {
    inflightFetch = null;
  }
}

function extractErrorStatus(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'MISSING_API_KEY') {
    return {
      status: 500,
      message: 'Please configure GEMINI_API_KEY in Settings > Secrets to enable AI payout adjustments.',
    };
  }
  if (msg.includes('429') || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('resource_exhausted')) {
    return {
      status: 429,
      message: 'AI pricing is temporarily busy. Please try again in a few seconds.',
    };
  }
  return {
    status: 502,
    message: 'Could not reach the AI pricing service right now. Please try again.',
  };
}

interface IncomingSelection {
  matchId: string;
  matchName: string;
  sportLabel: string;
  league: string;
  state: MatchState;
  statusText: string;
  homeName: string;
  homeScore: string;
  homeRecord?: string;
  awayName: string;
  awayScore: string;
  awayRecord?: string;
  pickLabel: string;
  market: string;
  baseOdds: number;
}

export function registerSportsRoutes(
  app: Express,
  getGeminiClient: () => GoogleGenAI,
): void {
  // Real-time multi-sport scoreboard feed
  app.get('/api/sports/live', async (req: Request, res: Response) => {
    try {
      const sport = String(req.query.sport || 'all').toLowerCase() as SportCategory;
      const force = req.query.refresh === '1';
      const all = await getAllLiveMatches(force);

      const counts: Record<string, number> = { all: all.length, live: 0, upcoming: 0, final: 0 };
      for (const m of all) {
        counts[m.sport] = (counts[m.sport] || 0) + 1;
        counts[m.state] = (counts[m.state] || 0) + 1;
      }

      const matches = sport === 'all' ? all : all.filter((m) => m.sport === sport);

      res.json({
        matches,
        counts,
        updatedAt: cachedAt || Date.now(),
        source: 'Live public sports scoreboards',
      });
    } catch (err) {
      console.error('Sports live error:', err);
      res.status(502).json({ error: 'Unable to load live sports scoreboards right now.' });
    }
  });

  // Live match detail / watch tracker (real play-by-play, box score stats, broadcasts, official watch link)
  app.get('/api/sports/match-summary', async (req: Request, res: Response) => {
    try {
      const leagueSlug = String(req.query.leagueSlug || '').trim().toLowerCase();
      const eventId = String(req.query.eventId || '').trim();
      if (!/^\d{1,16}$/.test(eventId)) {
        return res.status(400).json({ error: 'Invalid match ID.' });
      }
      const feed = ESPN_FEEDS.find((f) => f.leagueSlug.toLowerCase() === leagueSlug);
      const cricDynamic = /^cric-(\d{1,10})$/.exec(leagueSlug);
      let summaryUrl: string;
      if (feed) {
        summaryUrl = feed.url.replace(/\/scoreboard$/, `/summary?event=${encodeURIComponent(eventId)}`);
      } else if (cricDynamic) {
        summaryUrl = `https://site.api.espn.com/apis/site/v2/sports/cricket/${encodeURIComponent(cricDynamic[1])}/summary?event=${encodeURIComponent(eventId)}`;
      } else {
        return res.status(400).json({ error: 'Unsupported league for live match viewer.' });
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      let data: Record<string, unknown>;
      try {
        const r = await fetch(summaryUrl, {
          signal: controller.signal,
          headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
        });
        if (!r.ok) {
          return res.status(404).json({ error: 'Detailed live feed is not available for this event yet.' });
        }
        data = (await r.json()) as Record<string, unknown>;
      } finally {
        clearTimeout(timeout);
      }

      const header = (data.header ?? {}) as Record<string, unknown>;
      const headerLinks = Array.isArray(header.links) ? (header.links as Array<{ href?: string; text?: string }>) : [];
      const rawWatchHref = headerLinks.find((l) => typeof l.href === 'string' && l.href.startsWith('https://'))?.href ?? null;

      // Broadcast channels
      const compHeader = (Array.isArray(header.competitions) ? header.competitions[0] : null) as Record<string, unknown> | null;
      const bArr = Array.isArray(compHeader?.broadcasts)
        ? (compHeader.broadcasts as Array<{ media?: { shortName?: string }; names?: string[] }>)
        : Array.isArray(data.broadcasts)
          ? (data.broadcasts as Array<{ media?: { shortName?: string }; names?: string[] }>)
          : [];
      const broadcasts: string[] = [];
      for (const b of bArr) {
        if (b?.media?.shortName) broadcasts.push(b.media.shortName);
        if (Array.isArray(b?.names)) {
          for (const n of b.names) {
            if (typeof n === 'string' && !broadcasts.includes(n)) broadcasts.push(n);
          }
        }
      }

      // Recent play-by-play / scoring plays
      const rawPlays = Array.isArray(data.plays)
        ? (data.plays as Array<Record<string, unknown>>)
        : Array.isArray(data.scoringPlays)
          ? (data.scoringPlays as Array<Record<string, unknown>>)
          : [];
      const plays = rawPlays
        .slice(-24)
        .reverse()
        .map((p, idx) => ({
          id: String(p.id ?? idx),
          clock: String((p.clock as { displayValue?: string } | undefined)?.displayValue || ''),
          period: String((p.period as { displayValue?: string; number?: number } | undefined)?.displayValue || (p.period as { number?: number } | undefined)?.number || ''),
          text: String(p.text || p.shortDescription || '').slice(0, 260),
          scoring: Boolean(p.scoringPlay),
          awayScore: p.awayScore !== undefined ? String(p.awayScore) : undefined,
          homeScore: p.homeScore !== undefined ? String(p.homeScore) : undefined,
        }))
        .filter((p) => p.text.length > 0);

      // For cricket matches where ESPN provides notes (toss, hours, match info) instead of ball-by-ball plays
      if (plays.length === 0 && Array.isArray(data.notes)) {
        const notes = data.notes as Array<{ text?: string; type?: string }>;
        notes.slice(0, 8).forEach((n, idx) => {
          const text = String(n.text || '').trim();
          if (text) {
            plays.push({
              id: `note-${idx}`,
              clock: '',
              period: String(n.type || 'Info').replace(/^\w/, (ch) => ch.toUpperCase()),
              text: text.slice(0, 260),
              scoring: false,
              awayScore: undefined,
              homeScore: undefined,
            });
          }
        });
      }

      // Team comparison stats from boxscore
      const boxscore = (data.boxscore ?? {}) as { teams?: Array<{ team?: { displayName?: string; abbreviation?: string }; statistics?: Array<{ label?: string; displayValue?: string }> }> };
      const teamStats: Array<{ label: string; away: string; home: string }> = [];
      if (Array.isArray(boxscore.teams) && boxscore.teams.length >= 2) {
        const s0 = boxscore.teams[0].statistics ?? [];
        const s1 = boxscore.teams[1].statistics ?? [];
        for (let i = 0; i < Math.min(8, s0.length); i++) {
          const item0 = s0[i];
          const item1 = s1.find((x) => x.label === item0?.label) ?? s1[i];
          if (item0?.label && item0.displayValue && item1?.displayValue) {
            teamStats.push({
              label: item0.label,
              away: String(item0.displayValue),
              home: String(item1.displayValue),
            });
          }
        }
      }

      // Top team leaders
      const rawLeaders = Array.isArray(data.leaders) ? (data.leaders as Array<Record<string, unknown>>) : [];
      const leaders: Array<{ team: string; stat: string; player: string; value: string }> = [];
      for (const teamGroup of rawLeaders.slice(0, 2)) {
        const teamName = String((teamGroup.team as { abbreviation?: string; displayName?: string } | undefined)?.abbreviation || 'Team');
        const cats = Array.isArray(teamGroup.leaders) ? (teamGroup.leaders as Array<Record<string, unknown>>) : [];
        for (const cat of cats.slice(0, 3)) {
          const top = (Array.isArray(cat.leaders) ? cat.leaders[0] : null) as Record<string, unknown> | null;
          if (!top) continue;
          const playerName = String((top.athlete as { shortName?: string; displayName?: string } | undefined)?.shortName || '');
          if (playerName) {
            leaders.push({
              team: teamName,
              stat: String(cat.displayName || cat.name || 'Stat'),
              player: playerName,
              value: String(top.displayValue || ''),
            });
          }
        }
      }

      // Win probability (if ESPN provides it)
      let homeWinProb: number | null = null;
      const wpArr = Array.isArray(data.winprobability) ? (data.winprobability as Array<{ homeWinPercentage?: number }>) : [];
      if (wpArr.length > 0) {
        const lastWp = wpArr[wpArr.length - 1]?.homeWinPercentage;
        if (typeof lastWp === 'number' && Number.isFinite(lastWp)) {
          homeWinProb = Math.round(clamp(lastWp <= 1 ? lastWp * 100 : lastWp, 1, 99));
        }
      } else {
        const predictor = (data.predictor ?? {}) as { homeTeam?: { gameProjection?: string | number } };
        const proj = Number(predictor.homeTeam?.gameProjection);
        if (Number.isFinite(proj) && proj > 0) {
          homeWinProb = Math.round(clamp(proj, 1, 99));
        }
      }

      res.json({
        broadcasts: broadcasts.slice(0, 5),
        watchUrl: rawWatchHref,
        plays,
        teamStats,
        leaders,
        homeWinProb,
        updatedAt: Date.now(),
      });
    } catch (err) {
      console.error('Match summary error:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Unable to load live match tracker right now.' });
    }
  });

  // AI dynamic winning-amount adjuster based on match state, odds, and stake amount
  app.post('/api/sports/ai-odds', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        selections?: IncomingSelection[];
        stake?: number;
        bankroll?: number;
      };
      const selections = Array.isArray(body.selections) ? body.selections.slice(0, 6) : [];
      const stake = Number(body.stake);
      const bankroll = Math.max(100, Number(body.bankroll) || 10000);

      if (selections.length === 0) {
        return res.status(400).json({ error: 'Add at least one pick to calculate an AI payout.' });
      }
      if (!Number.isFinite(stake) || stake < 10 || stake > 1_000_000) {
        return res.status(400).json({ error: 'Enter a valid virtual coin stake between 10 and 1,000,000.' });
      }

      const baseMultiplier = round2(
        clamp(
          selections.reduce((acc, s) => acc * clamp(Number(s.baseOdds) || 1.85, 1.05, 15), 1),
          1.05,
          120,
        ),
      );
      const baseWin = Math.round(stake * baseMultiplier);
      const stakePct = round2((stake / bankroll) * 100);

      const summaryLines = selections
        .map(
          (s, i) =>
            `${i + 1}. [${s.league} · ${s.state.toUpperCase()} (${s.statusText})] ${s.awayName} (${s.awayScore}${s.awayRecord ? `, ${s.awayRecord}` : ''}) vs ${s.homeName} (${s.homeScore}${s.homeRecord ? `, ${s.homeRecord}` : ''}) — User pick: "${s.pickLabel}" (${s.market}), base multiplier: ${Number(s.baseOdds).toFixed(2)}x`,
        )
        .join('\n');

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the dynamic odds & payout engine for ArenaPicks, a free-to-play virtual-coins sports prediction game (NO real money). Given match scorelines, records, market multipliers, and the user\'s virtual coin stake relative to their bankroll, compute a smart, realistic adjusted multiplier. Rules:\n- Adjust baseMultiplier within -18% to +22% based on momentum, team records, home advantage, underdog risk, combo synergy (slight boost for multi-picks), and stake sizing (small conservative stakes can earn slight value boosts; oversized stakes >25% of bankroll trigger slight volatility risk trimming).\n- Keep adjustedMultiplier >= 1.05.\n- Write crisp, plain-English `reason` (max 2 sentences explaining why the winning amount went up or down for this specific match & stake) and short `stakeTip` (1 sentence).\n- Respond strictly matching the requested JSON schema.',
        input: `Virtual stake: ${Math.round(stake)} coins (${stakePct}% of ${Math.round(bankroll)} bankroll)\nBase combined multiplier: ${baseMultiplier.toFixed(2)}x (base payout: ${baseWin} coins)\n\nSelections:\n${summaryLines}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              adjustedMultiplier: {
                type: 'number',
                description: 'Adjusted decimal odds multiplier, >= 1.05.',
              },
              winProbability: {
                type: 'integer',
                description: 'Estimated win probability percentage from 4 to 94.',
              },
              riskLevel: {
                type: 'string',
                enum: ['Low', 'Moderate', 'High', 'Longshot'],
              },
              adjustmentLabel: {
                type: 'string',
                description: 'Short 2-3 word label like "Underdog Boost", "Combo Bonus", "High-Stake Trim", "Live Edge", or "Fair Value".',
              },
              reason: {
                type: 'string',
                description: '1-2 crisp sentences explaining why the winning amount was adjusted.',
              },
              stakeTip: {
                type: 'string',
                description: 'Short 1-sentence bankroll tip based on stake %. ',
              },
            },
            required: [
              'adjustedMultiplier',
              'winProbability',
              'riskLevel',
              'adjustmentLabel',
              'reason',
              'stakeTip',
            ],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: 'AI returned an empty payout estimate. Please retry.' });
      }
      const parsed = JSON.parse(raw) as {
        adjustedMultiplier: number;
        winProbability: number;
        riskLevel: 'Low' | 'Moderate' | 'High' | 'Longshot';
        adjustmentLabel: string;
        reason: string;
        stakeTip: string;
      };

      const minMult = round2(Math.max(1.05, baseMultiplier * 0.8));
      const maxMult = round2(Math.min(150, baseMultiplier * 1.25));
      const adjustedMultiplier = round2(clamp(Number(parsed.adjustedMultiplier) || baseMultiplier, minMult, maxMult));
      const potentialWin = Math.round(stake * adjustedMultiplier);
      const potentialProfit = potentialWin - Math.round(stake);
      const adjustmentDelta = potentialWin - baseWin;

      res.json({
        baseMultiplier,
        adjustedMultiplier,
        baseWin,
        potentialWin,
        potentialProfit,
        adjustmentDelta,
        winProbability: Math.round(clamp(Number(parsed.winProbability) || 50, 4, 94)),
        riskLevel: parsed.riskLevel || 'Moderate',
        adjustmentLabel: String(parsed.adjustmentLabel || 'Fair Value').slice(0, 32),
        reason: String(parsed.reason || '').slice(0, 360),
        stakeTip: String(parsed.stakeTip || '').slice(0, 220),
        stakePct,
        pricedAt: Date.now(),
      });
    } catch (err) {
      const mapped = extractErrorStatus(err);
      console.error('AI odds error:', err instanceof Error ? err.message : err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // AI cash-out valuation for open picks
  app.post('/api/sports/ai-cashout', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        stake?: number;
        potentialWin?: number;
        selections?: IncomingSelection[];
      };
      const stake = Number(body.stake);
      const potentialWin = Number(body.potentialWin);
      const selections = Array.isArray(body.selections) ? body.selections.slice(0, 6) : [];

      if (!Number.isFinite(stake) || stake <= 0 || !Number.isFinite(potentialWin) || potentialWin <= 0 || selections.length === 0) {
        return res.status(400).json({ error: 'Invalid pick data for cash-out estimate.' });
      }

      const ai = getGeminiClient();
      const summaryLines = selections
        .map(
          (s, i) =>
            `${i + 1}. [${s.league} · ${s.state} · ${s.statusText}] ${s.awayName} ${s.awayScore} vs ${s.homeName} ${s.homeScore} — Pick: ${s.pickLabel}`,
        )
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You compute a fair virtual-coin cash-out value for an open free-to-play sports prediction slip. Output JSON strictly matching the schema. Keep cashoutCoins between 15% of stake and 92% of potentialWin.',
        input: `Stake: ${Math.round(stake)} coins\nPotential win: ${Math.round(potentialWin)} coins\nPicks:\n${summaryLines}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              cashoutCoins: { type: 'integer' },
              verdict: { type: 'string', enum: ['Hold', 'Consider Cash Out', 'Take Profit'] },
              reason: { type: 'string' },
            },
            required: ['cashoutCoins', 'verdict', 'reason'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) return res.status(502).json({ error: 'Could not calculate cash-out value right now.' });
      const parsed = JSON.parse(raw) as { cashoutCoins: number; verdict: string; reason: string };
      const minCash = Math.round(stake * 0.15);
      const maxCash = Math.round(potentialWin * 0.92);
      const cashoutCoins = Math.round(clamp(Number(parsed.cashoutCoins) || stake * 0.9, minCash, maxCash));

      res.json({
        cashoutCoins,
        percentageOfPotential: Math.round((cashoutCoins / potentialWin) * 100),
        verdict: parsed.verdict || 'Hold',
        reason: String(parsed.reason || '').slice(0, 260),
      });
    } catch (err) {
      const mapped = extractErrorStatus(err);
      console.error('AI cashout error:', err instanceof Error ? err.message : err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Fast AI sports analyst chat grounded in live scoreboard snapshot
  app.post('/api/sports/ai-analyst', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        question?: string;
        bankroll?: number;
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      };
      const question = String(body.question || '').trim().slice(0, 1200);
      if (!question) {
        return res.status(400).json({ error: 'Ask a question about any live match or sport.' });
      }

      const matches = await getAllLiveMatches(false);
      const topSnapshot = matches
        .slice(0, 40)
        .map(
          (m) =>
            `[${m.sportLabel} · ${m.league} · ${m.state.toUpperCase()} (${m.statusText})] ${m.away.name} (${m.away.score}${m.away.record ? `, ${m.away.record}` : ''}) vs ${m.home.name} (${m.home.score}${m.home.record ? `, ${m.home.record}` : ''})${m.markets[0] ? ` | Odds: ${m.markets.filter((x) => x.market === 'winner').map((x) => `${x.label} ${x.baseOdds.toFixed(2)}x`).join(', ')}` : ''}`,
        )
        .join('\n');

      const historyText = Array.isArray(body.history)
        ? body.history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'User' : 'Analyst'}: ${String(h.text).slice(0, 400)}`)
            .join('\n')
        : '';

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: `You are ArenaPicks Analyst, a sharp, friendly sports analyst for a free-to-play virtual-coins prediction app (NO real money). Always ground answers in the provided live scoreboard snapshot. Be concise, clear, and practical (short paragraphs or crisp bullet points). Remind users to manage their virtual coins smartly when discussing stakes. User's current virtual bankroll: ${Math.round(Number(body.bankroll) || 10000)} coins.`,
        input: `Live Scoreboard Snapshot (${matches.length} total real matches loaded):\n${topSnapshot}\n\n${historyText ? `Recent chat:\n${historyText}\n\n` : ''}User question: ${question}`,
        generation_config: { thinking_level: 'minimal' },
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        return res.status(502).json({ error: 'Analyst returned an empty answer. Please try again.' });
      }
      res.json({ answer });
    } catch (err) {
      const mapped = extractErrorStatus(err);
      console.error('AI analyst error:', err instanceof Error ? err.message : err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
}
