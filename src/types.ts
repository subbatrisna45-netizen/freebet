export interface QuizQuestion {
  q: string;
  options: string[];
  answer: number;
  why: string;
}

export interface NotePhoto {
  id: string;
  dataUrl: string;
  mimeType: string;
  base64: string;
  name: string;
}

export type StudyMode = 'quiz' | 'cards';

export type AiQualityMode = 'fast' | 'best';

export type WorkspaceTab =
  | 'workspace'
  | 'mock'
  | 'notes'
  | 'pyq'
  | 'studio'
  | 'tutor'
  | 'saved';

export type MockDifficulty = 'Hard' | 'Very Hard' | 'Brutal';

export type MockTestType =
  | 'Full-Length Mock'
  | 'Sectional Mock'
  | 'Chapter Mastery'
  | 'PYQ Pattern Tough'
  | 'Grand Ranker Test';

export interface MockQuestion extends QuizQuestion {
  wrongReasons: string[];
  topic?: string;
  questionType?: string;
  difficulty?: MockDifficulty;
}

export interface MockTestSpec {
  id: string;
  testNumber: number;
  title: string;
  examId: string;
  examName: string;
  category: string;
  subject: string;
  testType: MockTestType;
  focusTopic: string;
  defaultQuestionCount: number;
  durationMin: number;
  marksCorrect: number;
  marksWrong: number;
  difficulty: MockDifficulty;
}

export interface SavedMockAttempt {
  id: string;
  testId: string;
  title: string;
  examName: string;
  subject: string;
  difficulty: MockDifficulty;
  score: number;
  maxMarks: number;
  correct: number;
  wrong: number;
  skipped: number;
  total: number;
  marksCorrect: number;
  marksWrong: number;
  timeUsedSec: number;
  questions: MockQuestion[];
  userAnswers: Record<number, number>;
  questionTimes?: Record<number, number>;
  language?: string;
  completedAt: number;
}

export type TextSizeScale = 'standard' | 'comfortable' | 'large';

export interface AppSettings {
  language: string;
  textSize: TextSizeScale;
  defaultExamMode: 'exam' | 'practice';
  autoSubmitOnTimeout: boolean;
  soundAlerts: boolean;
}

export interface SavedQuizSet {
  id: string;
  title: string;
  createdAt: number;
  questions: QuizQuestion[];
  bestScore?: number;
  photoCount: number;
}

export interface SavedNoteDoc {
  id: string;
  title: string;
  content: string;
  level: string;
  language: string;
  createdAt: number;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

export interface PyqSource {
  url: string;
  title?: string;
}

export interface PyqPaperDoc {
  id: string;
  exam: string;
  subject: string;
  year: string;
  paperType: string;
  language: string;
  title: string;
  content: string;
  questions: QuizQuestion[];
  sources: PyqSource[];
  createdAt: number;
  isBuiltIn?: boolean;
  hasUploadedFile?: boolean;
  uploadedFileName?: string;
  uploadedMimeType?: string;
}

export interface VisualDiagramDoc {
  id: string;
  title: string;
  style: string;
  summary: string;
  svg: string;
  createdAt: number;
}

export interface VideoScene {
  heading: string;
  caption: string;
  bullets: string[];
  callout?: string;
  accentHex?: string;
  durationSec: number;
}

export interface ExplainerVideoDoc {
  id: string;
  title: string;
  subtitle: string;
  language: string;
  scenes: VideoScene[];
  createdAt: number;
}

export type PlanId = 'monthly' | 'annual' | 'pass';

export type CurrencyCode = 'usd' | 'inr';

export type StripeKeyState = 'missing' | 'invalid' | 'configured';

export interface PlanPriceInfo {
  amountMinor: number;
  displayPrice: string;
  subnote: string;
  kicker: string;
}

export interface PlanCatalogItem {
  id: PlanId;
  name: string;
  mode: 'subscription' | 'payment';
  cadence: string;
  cta: string;
  highlighted: boolean;
  features: string[];
  pricing: Record<CurrencyCode, PlanPriceInfo>;
}

export interface BillingStatus {
  trialDays: number;
  trialActive: boolean;
  trialEndsAt: number | null;
  trialDaysLeft: number;
  hasAccess: boolean;
  subscribed: boolean;
  isLifetime?: boolean;
  adFree?: boolean;
  plan: PlanId | 'lifetime' | null;
  activeUntil: number | null;
  emailRegistered?: boolean;
  loggedIn?: boolean;
  registeredEmail?: string | null;
  registeredName?: string | null;
  stripeConfigured: boolean;
  stripeKeyState?: StripeKeyState;
  razorpayConfigured?: boolean;
  razorpayKeyState?: StripeKeyState;
  razorpayIssue?:
    | 'missing_both'
    | 'missing_key_id'
    | 'missing_key_secret'
    | 'invalid_key_id_format'
    | null;
  canManageBilling?: boolean;
  plans?: PlanCatalogItem[];
}

