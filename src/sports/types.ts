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

export type AppView =
  | 'scores'
  | 'upcoming'
  | 'results'
  | 'games'
  | 'leaderboard'
  | 'picks'
  | 'analyst';

export interface SportsUser {
  username: string;
  email: string;
  coins: number;
  netProfit: number;
  wins: number;
  losses: number;
  gamesPlayed: number;
  bestMultiplier: number;
  joinedAt: number;
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  coins: number;
  netProfit: number;
  wins: number;
  losses: number;
  gamesPlayed: number;
  bestMultiplier: number;
  joinedAt: number;
  isMe: boolean;
}

export interface MatchSummaryPlay {
  id: string;
  clock: string;
  period: string;
  text: string;
  scoring: boolean;
  awayScore?: string;
  homeScore?: string;
}

export interface MatchSummaryData {
  broadcasts: string[];
  watchUrl: string | null;
  plays: MatchSummaryPlay[];
  teamStats: Array<{ label: string; away: string; home: string }>;
  leaders: Array<{ team: string; stat: string; player: string; value: string }>;
  homeWinProb: number | null;
  updatedAt: number;
}

export interface GameRoundResult {
  game: string;
  stake: number;
  payout: number;
  multiplier: number;
  won: boolean;
}

export interface AdStatus {
  dailyWatched: number;
  dailyLimit: number;
  rewardCoins: number;
  cooldownSecondsLeft: number;
  totalAdCoinsEarned: number;
  adClientIdConfigured: boolean;
  adFree?: boolean;
}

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

export interface SlipSelection {
  matchId: string;
  matchName: string;
  sportLabel: string;
  league: string;
  state: MatchState;
  statusText: string;
  homeName: string;
  homeAbbr: string;
  homeScore: string;
  homeRecord?: string;
  awayName: string;
  awayAbbr: string;
  awayScore: string;
  awayRecord?: string;
  marketId: string;
  market: 'winner' | 'spread' | 'total' | 'session';
  side: 'home' | 'away' | 'draw' | 'over' | 'under';
  line?: string;
  pickLabel: string;
  baseOdds: number;
  minStake?: number;
}

export interface AiOddsQuote {
  baseMultiplier: number;
  adjustedMultiplier: number;
  baseWin: number;
  potentialWin: number;
  potentialProfit: number;
  adjustmentDelta: number;
  winProbability: number;
  riskLevel: 'Low' | 'Moderate' | 'High' | 'Longshot';
  adjustmentLabel: string;
  reason: string;
  stakeTip: string;
  stakePct: number;
  pricedAt: number;
}

export interface SavedPickRecord {
  id: string;
  placedAt: number;
  stake: number;
  baseMultiplier: number;
  adjustedMultiplier: number;
  potentialWin: number;
  adjustmentDelta: number;
  adjustmentLabel: string;
  winProbability: number;
  riskLevel: string;
  aiReason: string;
  status: 'open' | 'won' | 'lost' | 'pushed' | 'cashed_out';
  settledAt?: number;
  payoutCoins?: number;
  selections: SlipSelection[];
}

export interface CashoutOffer {
  cashoutCoins: number;
  percentageOfPotential: number;
  verdict: 'Hold' | 'Consider Cash Out' | 'Take Profit';
  reason: string;
}

export interface AnalystMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
}

export const SPORT_TABS: Array<{ id: SportCategory; label: string }> = [
  { id: 'all', label: 'All Sports' },
  { id: 'soccer', label: 'Football' },
  { id: 'cricket', label: 'Cricket' },
  { id: 'basketball', label: 'Basketball' },
  { id: 'football', label: 'NFL & CFB' },
  { id: 'hockey', label: 'Hockey' },
  { id: 'baseball', label: 'Baseball' },
  { id: 'tennis', label: 'Tennis' },
  { id: 'mma', label: 'UFC / MMA' },
  { id: 'racing', label: 'Formula 1' },
  { id: 'golf', label: 'Golf' },
];
