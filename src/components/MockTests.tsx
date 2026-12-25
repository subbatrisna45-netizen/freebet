import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Flag,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  EXAM_FAMILIES,
  TOTAL_MOCK_TEST_COUNT,
  TOTAL_QUESTION_CAPACITY,
  TOTAL_SUBJECT_COUNT,
  getNextSequentialTest,
  getSubjectFocusTopics,
  queryMockTestsPage,
  searchSubjectTracks,
  type SubjectTrack,
} from '../data/mockCatalog';
import {
  isNearDuplicate,
  loadSeenHashSet,
  pickBatchShard,
  recordSeenHashes,
  stemHash,
  stemTokens,
} from '../utils/questionUniqueness';
import { DownloadMenu, type DownloadOption } from './DownloadMenu';
import { OverallPerformanceHub, PostTestAnalytics } from './MockAnalysisPanel';
import { APP_LANGUAGES } from './SettingsModal';
import {
  downloadDocumentAsImage,
  downloadPdf,
  downloadTextFile,
  formatMockTestAsCsv,
  formatMockTestAsText,
  slugifyFilename,
} from '../utils/download';
import type {
  AiQualityMode,
  AppSettings,
  MockDifficulty,
  MockQuestion,
  MockTestSpec,
  MockTestType,
  SavedMockAttempt,
} from '../types';

interface MockTestsProps {
  quality: AiQualityMode;
  settings: AppSettings;
  savedAttempts: SavedMockAttempt[];
  onSaveAttempt: (attempt: SavedMockAttempt) => void;
  onDeleteAttempt: (id: string) => void;
}

const LETTERS = ['A', 'B', 'C', 'D'];
const PAGE_SIZE = 12;
const COUNTS = [10, 15, 20, 30, 50, 75, 100];
const TEST_TYPES: Array<'All' | MockTestType> = [
  'All',
  'Full-Length Mock',
  'Sectional Mock',
  'Chapter Mastery',
  'PYQ Pattern Tough',
  'Grand Ranker Test',
];
const DIFFICULTIES: Array<'All' | MockDifficulty> = ['All', 'Hard', 'Very Hard', 'Brutal'];

function formatClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function roundScore(val: number): number {
  return Math.round(val * 100) / 100;
}

function playSubtleTone(enabled: boolean, freq = 520, durationMs = 120) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, durationMs + 120);
  } catch {
    // Ignore audio context restriction errors
  }
}

function computeResult(
  questions: MockQuestion[],
  userAnswers: Record<number, number>,
  marksCorrect: number,
  marksWrong: number,
) {
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  questions.forEach((q, idx) => {
    const pick = userAnswers[idx];
    if (typeof pick !== 'number') {
      skipped += 1;
    } else if (pick === q.answer) {
      correct += 1;
    } else {
      wrong += 1;
    }
  });
  const score = roundScore(correct * marksCorrect - wrong * marksWrong);
  const maxMarks = roundScore(questions.length * marksCorrect);
  const attempted = correct + wrong;
  const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
  return { correct, wrong, skipped, score, maxMarks, accuracy };
}

function AnswerReasonsPanel({
  question,
  pickedIndex,
}: {
  question: MockQuestion;
  pickedIndex?: number;
}) {
  const rightLetter = LETTERS[question.answer] ?? 'A';
  return (
    <div className="mt-4 space-y-3">
      <div className="rounded-xl border border-[var(--ok-border)] bg-[var(--ok)] p-4 text-[var(--ok-ink)]">
        <p className="text-xs font-semibold uppercase tracking-wide">
          Why {rightLetter} is right
        </p>
        <p className="mt-1.5 text-sm leading-relaxed">{question.why}</p>
      </div>

      <div className="rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
          Why the other options are wrong
        </p>
        <ul className="mt-2.5 space-y-2">
          {question.options.map((_opt, optIdx) => {
            if (optIdx === question.answer) return null;
            const letter = LETTERS[optIdx] ?? String(optIdx + 1);
            const isUserMistake = pickedIndex === optIdx;
            const reason =
              question.wrongReasons?.[optIdx]?.trim() ||
              'This option does not satisfy the required exam condition.';
            return (
              <li
                key={optIdx}
                className={`rounded-lg px-3 py-2 text-sm leading-relaxed ${
                  isUserMistake
                    ? 'border border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]'
                    : 'bg-[var(--card)] text-[var(--ink)]'
                }`}
              >
                <span className="font-semibold">
                  Option {letter}
                  {isUserMistake ? ' (your wrong pick)' : ''}:
                </span>{' '}
                {reason}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export function MockTests({
  quality,
  settings,
  savedAttempts,
  onSaveAttempt,
  onDeleteAttempt,
}: MockTestsProps) {
  // Top sub-view inside Mock Tests
  const [catalogTab, setCatalogTab] = useState<'browse' | 'analysis'>('browse');

  // Catalog filter state
  const [selectedExamId, setSelectedExamId] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<string>('All');
  const [selectedType, setSelectedType] = useState<'All' | MockTestType>('All');
  const [selectedDifficulty, setSelectedDifficulty] = useState<'All' | MockDifficulty>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [language, setLanguage] = useState(settings.language || 'English');
  const [questionCount, setQuestionCount] = useState(75);
  const [page, setPage] = useState(1);
  const [paletteBlock, setPaletteBlock] = useState(0);
  const [launchCount, setLaunchCount] = useState(75);
  const [targetCountState, setTargetCountState] = useState(75);
  const deferredSearch = useDeferredValue(searchQuery);

  // Sync default language when changed in global Settings
  useEffect(() => {
    setLanguage(settings.language || 'English');
  }, [settings.language]);

  // Custom exam launcher
  const [showCustom, setShowCustom] = useState(false);
  const [customExam, setCustomExam] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [customDiff, setCustomDiff] = useState<MockDifficulty>('Very Hard');

  // Flow view: catalog | instructions | exam | review
  const [view, setView] = useState<'catalog' | 'instructions' | 'exam' | 'review'>('catalog');
  const [pendingSpec, setPendingSpec] = useState<MockTestSpec | null>(null);
  const [agreedTerms, setAgreedTerms] = useState(false);

  // Active exam state
  const [activeSpec, setActiveSpec] = useState<MockTestSpec | null>(null);
  const [questions, setQuestions] = useState<MockQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingNote, setLoadingNote] = useState('');
  const [error, setError] = useState('');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [visited, setVisited] = useState<Record<number, boolean>>({ 0: true });
  const [userAnswers, setUserAnswers] = useState<Record<number, number>>({});
  const [flagged, setFlagged] = useState<Record<number, boolean>>({});
  const [questionTimes, setQuestionTimes] = useState<Record<number, number>>({});
  const [instantFeedback, setInstantFeedback] = useState(settings.defaultExamMode === 'practice');
  const [remainingSec, setRemainingSec] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);
  const [timeUsedSec, setTimeUsedSec] = useState(0);
  const [examFontScale, setExamFontScale] = useState<'normal' | 'large'>('normal');
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Review state
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong' | 'correct' | 'skipped'>('all');
  const [reviewAttempt, setReviewAttempt] = useState<SavedMockAttempt | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const startTimeRef = useRef<number>(0);
  const lowTimeAlertedRef = useRef(false);
  const examRootRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setInstantFeedback(settings.defaultExamMode === 'practice');
  }, [settings.defaultExamMode]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Mark current question visited & auto-switch palette block for 75/100Q tests
  useEffect(() => {
    if (view === 'exam') {
      setVisited((prev) => (prev[currentIdx] ? prev : { ...prev, [currentIdx]: true }));
      setPaletteBlock(Math.floor(currentIdx / 25));
    }
  }, [view, currentIdx]);

  // Smooth keyboard shortcuts in CBT exam hall (A-D/1-4, Left/Right, M to mark)
  useEffect(() => {
    if (view !== 'exam' || showSubmitConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (questions.length === 0) return;

      if (key === 'arrowright') {
        setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
      } else if (key === 'arrowleft') {
        setCurrentIdx((i) => Math.max(0, i - 1));
      } else if (key === 'm') {
        setFlagged((prev) => ({ ...prev, [currentIdx]: !prev[currentIdx] }));
      } else if (['a', 'b', 'c', 'd'].includes(key)) {
        const idx = 'abcd'.indexOf(key);
        setUserAnswers((prev) => ({ ...prev, [currentIdx]: idx }));
      } else if (['1', '2', '3', '4'].includes(key)) {
        const idx = Number(key) - 1;
        setUserAnswers((prev) => ({ ...prev, [currentIdx]: idx }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, showSubmitConfirm, questions.length, currentIdx]);

  const finalizeSubmit = useCallback(() => {
    if (!activeSpec || questions.length === 0) return;
    abortRef.current?.abort();
    setShowSubmitConfirm(false);
    playSubtleTone(settings.soundAlerts, 640, 140);

    const stats = computeResult(
      questions,
      userAnswers,
      activeSpec.marksCorrect,
      activeSpec.marksWrong,
    );
    const usedSec = Math.max(
      1,
      timeUsedSec > 0 ? timeUsedSec : Math.round((Date.now() - startTimeRef.current) / 1000),
    );
    const attempt: SavedMockAttempt = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      testId: activeSpec.id,
      title: activeSpec.title,
      examName: activeSpec.examName,
      subject: activeSpec.subject,
      difficulty: activeSpec.difficulty,
      score: stats.score,
      maxMarks: stats.maxMarks,
      correct: stats.correct,
      wrong: stats.wrong,
      skipped: stats.skipped,
      total: questions.length,
      marksCorrect: activeSpec.marksCorrect,
      marksWrong: activeSpec.marksWrong,
      timeUsedSec: usedSec,
      questions,
      userAnswers: { ...userAnswers },
      questionTimes: { ...questionTimes },
      language,
      completedAt: Date.now(),
    };
    setTimeUsedSec(usedSec);
    setReviewAttempt(attempt);
    setReviewFilter('all');
    onSaveAttempt(attempt);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    }
    setView('review');
  }, [activeSpec, language, onSaveAttempt, questionTimes, questions, settings.soundAlerts, timeUsedSec, userAnswers]);

  // Countdown + per-question timer during live exam
  useEffect(() => {
    if (view !== 'exam' || timerPaused || (loading && questions.length === 0)) return;
    const id = window.setInterval(() => {
      setQuestionTimes((prev) => ({
        ...prev,
        [currentIdx]: (prev[currentIdx] ?? 0) + 1,
      }));
      setRemainingSec((prev) => {
        if (prev === 120 && !lowTimeAlertedRef.current) {
          lowTimeAlertedRef.current = true;
          playSubtleTone(settings.soundAlerts, 440, 220);
        }
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [view, timerPaused, loading, questions.length, currentIdx, settings.soundAlerts]);

  // Auto-submit when countdown hits 0 if enabled in Settings
  useEffect(() => {
    if (
      view === 'exam' &&
      remainingSec === 0 &&
      questions.length > 0 &&
      settings.autoSubmitOnTimeout &&
      !loading
    ) {
      finalizeSubmit();
    }
  }, [view, remainingSec, questions.length, settings.autoSubmitOnTimeout, loading, finalizeSubmit]);

  // Fast <1ms subject tracks matching deferred search + selected exam family
  const matchingSubjectTracks = useMemo(
    () => searchSubjectTracks(deferredSearch, selectedExamId),
    [deferredSearch, selectedExamId],
  );

  const availableSubjects = useMemo(() => {
    if (selectedExamId === 'all') return ['All'];
    const fam = EXAM_FAMILIES.find((e) => e.id === selectedExamId);
    if (!fam) return ['All'];
    return ['All', ...fam.subjects.map((s) => s.name)];
  }, [selectedExamId]);

  // Zero-allocation lazy pagination across 20,000+ mock tests
  const pagedResult = useMemo(
    () =>
      queryMockTestsPage({
        examId: selectedExamId,
        subject: selectedSubject,
        testType: selectedType,
        difficulty: selectedDifficulty,
        searchQuery: deferredSearch,
        page,
        pageSize: PAGE_SIZE,
      }),
    [selectedExamId, selectedSubject, selectedType, selectedDifficulty, deferredSearch, page],
  );
  const pageItems = pagedResult.items;
  const totalFilteredCount = pagedResult.totalCount;
  const totalPages = pagedResult.totalPages;
  const safePage = pagedResult.safePage;

  // Best attempt per testId and count per exam/subject track
  const { bestByTestId, attemptsBySubjectKey } = useMemo(() => {
    const best = new Map<string, SavedMockAttempt>();
    const bySub = new Map<string, number>();
    for (const att of savedAttempts) {
      const prev = best.get(att.testId);
      if (!prev || att.score > prev.score) best.set(att.testId, att);
      const subKey = `${att.examName.toLowerCase()}__${att.subject.toLowerCase()}`;
      bySub.set(subKey, (bySub.get(subKey) ?? 0) + 1);
    }
    return { bestByTestId: best, attemptsBySubjectKey: bySub };
  }, [savedAttempts]);

  function openInstructions(spec: MockTestSpec, overrideCount?: number) {
    // Full-Length & Grand Ranker mocks automatically launch with their official 75 or 100 Q count!
    const smartCount =
      overrideCount ??
      (spec.testType === 'Full-Length Mock' || spec.testType === 'Grand Ranker Test'
        ? spec.defaultQuestionCount
        : questionCount);
    setPendingSpec(spec);
    setLaunchCount(smartCount);
    setAgreedTerms(true);
    setError('');
    setView('instructions');
  }

  async function launchMockTest(spec: MockTestSpec, targetCount?: number, langOverride?: string) {
    const desired = targetCount ?? launchCount;
    const useLang = langOverride ?? language;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveSpec(spec);
    setTargetCountState(desired);
    setQuestions([]);
    setUserAnswers({});
    setFlagged({});
    setVisited({ 0: true });
    setQuestionTimes({});
    setCurrentIdx(0);
    setPaletteBlock(0);
    setError('');
    setTimerPaused(false);
    setTimeUsedSec(0);
    setReviewAttempt(null);
    setShowSubmitConfirm(false);
    lowTimeAlertedRef.current = false;
    setRemainingSec(Math.max(15, Math.round(desired * (desired >= 75 ? 1.4 : 1.35))) * 60);
    startTimeRef.current = Date.now();
    setLoading(true);
    setLoadingNote(`Preparing ${desired} unique, tough ${spec.examName} questions in ${useLang}…`);
    setView('exam');

    const focusTopics = getSubjectFocusTopics(spec.examId, spec.subject);
    const topicPool = focusTopics.length > 0 ? focusTopics : [spec.focusTopic || spec.subject || spec.examName];
    const batchSize = desired >= 50 ? 10 : desired <= 10 ? desired : 10;
    const collected: MockQuestion[] = [];
    const sessionHashes = new Set<string>();
    const sessionTokenLists: Set<string>[] = [];
    const priorHashes = loadSeenHashSet();
    const freshRecordedStems: string[] = [];

    const fetchBatch = async (bIdx: number, need: number, excludeList: string[]) => {
      const shard = pickBatchShard(topicPool, spec.testNumber, bIdx);
      const res = await fetch('/api/mock/generate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        signal: controller.signal,
        body: JSON.stringify({
          testId: spec.id,
          examName: spec.examName,
          subject: spec.subject,
          testType: spec.testType,
          focusTopic: spec.focusTopic,
          shardTopic: shard.shardTopic,
          cognitiveLens: shard.cognitiveLens,
          seedTag: shard.seedTag,
          testNumber: spec.testNumber,
          difficulty: spec.difficulty,
          language: useLang,
          count: Math.min(12, Math.max(1, need)),
          batchIndex: bIdx,
          quality,
          excludeQuestions: excludeList,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        questions?: MockQuestion[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.questions)) {
        throw new Error(data.error || 'Could not generate this mock test right now.');
      }
      return data.questions;
    };

    const appendUnique = (items: MockQuestion[], allowPriorSeenFallback = false): number => {
      let added = 0;
      for (const item of items) {
        if (collected.length >= desired) break;
        if (!item || typeof item.q !== 'string' || !Array.isArray(item.options) || item.options.length !== 4) {
          continue;
        }
        const h = stemHash(item.q);
        // Never allow duplicate inside the same test paper
        if (sessionHashes.has(h)) continue;
        // Skip questions the user already solved in recent mock tests (unless topping up final slot)
        if (!allowPriorSeenFallback && priorHashes.has(h)) continue;

        const tokens = stemTokens(item.q);
        if (isNearDuplicate(tokens, sessionTokenLists, 0.62)) continue;

        sessionHashes.add(h);
        sessionTokenLists.push(tokens);
        collected.push(item);
        freshRecordedStems.push(item.q);
        added += 1;
      }
      if (added > 0) {
        setQuestions([...collected]);
      }
      return added;
    };

    try {
      // Batch 0 loads first so user can start solving Q1 immediately
      const firstNeed = Math.min(batchSize, desired);
      const firstBatch = await fetchBatch(0, firstNeed, []);
      if (controller.signal.aborted) return;
      appendUnique(firstBatch, true);

      // Run remaining shards through a smooth 3-worker parallel pool with zero duplicate overlap
      let nextBatchIdx = 1;
      const plannedTotalBatches = Math.ceil(desired / batchSize) + 2; // Allow up to 2 top-up batches
      const workerCount = desired >= 50 ? 3 : 2;

      const runWorkers = async () => {
        const workers: Array<Promise<void>> = [];
        for (let w = 0; w < workerCount; w++) {
          workers.push(
            (async () => {
              while (!controller.signal.aborted && collected.length < desired && nextBatchIdx < plannedTotalBatches) {
                const myIdx = nextBatchIdx;
                nextBatchIdx += 1;
                const remaining = desired - collected.length;
                if (remaining <= 0) break;
                const need = Math.min(batchSize, remaining);
                const excludeSnap = collected.slice(-60).map((q) => q.q.slice(0, 140));
                try {
                  const batch = await fetchBatch(myIdx, need, excludeSnap);
                  if (controller.signal.aborted) return;
                  const added = appendUnique(batch, myIdx >= Math.ceil(desired / batchSize));
                  if (added === 0 && myIdx > Math.ceil(desired / batchSize)) {
                    break;
                  }
                  setLoadingNote(
                    collected.length < desired
                      ? `Loaded ${collected.length} of ${desired} unique questions — streaming next shard in parallel…`
                      : '',
                  );
                } catch {
                  // Continue smoothly with remaining workers if one transient batch fails
                }
              }
            })(),
          );
        }
        await Promise.allSettled(workers);
      };

      if (collected.length < desired) {
        setLoadingNote(
          `Loaded ${collected.length} of ${desired} unique questions — streaming remaining sections in parallel…`,
        );
        await runWorkers();
      }

      if (freshRecordedStems.length > 0) {
        recordSeenHashes(freshRecordedStems);
      }
    } catch (err) {
      if (!controller.signal.aborted && collected.length === 0) {
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Network error while creating the mock test. Please try again.',
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
      setLoadingNote('');
    }
  }

  function handleLaunchCustom() {
    const cleanExam = customExam.trim();
    if (cleanExam.length < 2) {
      setError('Enter any exam name (e.g., CUET PG Geography, IBPS SO, GRE, AIIMS).');
      return;
    }
    const spec: MockTestSpec = {
      id: `custom__${slugifyFilename(cleanExam)}__${Date.now()}`,
      testNumber: Math.floor(Math.random() * 900) + 100,
      title: `${cleanExam}${customSubject.trim() ? ` — ${customSubject.trim()}` : ''} (Tough Mock)`,
      examId: 'custom',
      examName: cleanExam,
      category: 'Custom Exam',
      subject: customSubject.trim() || 'Full Syllabus',
      testType: 'Full-Length Mock',
      focusTopic: customSubject.trim() || 'Most Challenging Exam Topics',
      defaultQuestionCount: questionCount,
      durationMin: Math.max(15, Math.round(questionCount * 1.4)),
      marksCorrect: 4,
      marksWrong: 1,
      difficulty: customDiff,
    };
    openInstructions(spec, questionCount);
  }

  function handlePracticeWeakTopic(examName: string, topic: string) {
    const spec: MockTestSpec = {
      id: `weak__${slugifyFilename(examName)}__${slugifyFilename(topic)}__${Date.now()}`,
      testNumber: Math.floor(Math.random() * 900) + 100,
      title: `${examName} — ${topic} Weak-Area Drill`,
      examId: 'custom',
      examName,
      category: 'Targeted Revision',
      subject: topic,
      testType: 'Chapter Mastery',
      focusTopic: topic,
      defaultQuestionCount: 15,
      durationMin: 20,
      marksCorrect: 4,
      marksWrong: 1,
      difficulty: 'Very Hard',
    };
    openInstructions(spec, 15);
  }

  function handleOpenSubjectTrack(track: SubjectTrack) {
    setSelectedExamId(track.examId);
    setSelectedSubject(track.subjectName);
    setSearchQuery('');
    setPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleNextSequentialTest() {
    if (!activeSpec) return;
    const next = getNextSequentialTest(activeSpec.id);
    if (next) {
      openInstructions(next);
    } else {
      setView('catalog');
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      examRootRef.current?.requestFullscreen?.().catch(() => undefined);
    } else {
      document.exitFullscreen?.().catch(() => undefined);
    }
  }

  function buildDownloadOptions(att: SavedMockAttempt): DownloadOption[] {
    const base = slugifyFilename(att.title, 'mock-test');
    const meta = `${att.examName} · ${att.difficulty} · Score ${att.score}/${att.maxMarks} · +${att.marksCorrect}/-${att.marksWrong}`;
    const fullText = () => formatMockTestAsText(att.title, meta, att.questions, att.userAnswers);
    return [
      {
        id: 'pdf',
        label: 'Full Report + Reasons (PDF)',
        ext: '.pdf',
        onSelect: () => downloadPdf(`${base}-report.pdf`, att.title, meta, fullText()),
      },
      {
        id: 'png',
        label: 'Photo (PNG)',
        ext: '.png',
        onSelect: () => downloadDocumentAsImage(`${base}-report.png`, att.title, meta, fullText(), 'png'),
      },
      {
        id: 'jpg',
        label: 'Photo (JPG)',
        ext: '.jpg',
        onSelect: () => downloadDocumentAsImage(`${base}-report.jpg`, att.title, meta, fullText(), 'jpg'),
      },
      {
        id: 'webp',
        label: 'Photo (WebP)',
        ext: '.webp',
        onSelect: () => downloadDocumentAsImage(`${base}-report.webp`, att.title, meta, fullText(), 'webp'),
      },
      {
        id: 'txt',
        label: 'Text + Right/Wrong Reasons',
        ext: '.txt',
        onSelect: () => downloadTextFile(`${base}-report.txt`, fullText()),
      },
      {
        id: 'csv',
        label: 'MCQ + Wrong Reasons CSV',
        ext: '.csv',
        onSelect: () =>
          downloadTextFile(`${base}.csv`, formatMockTestAsCsv(att.questions), 'text/csv;charset=utf-8'),
      },
      {
        id: 'json',
        label: 'Full Data Backup',
        ext: '.json',
        onSelect: () =>
          downloadTextFile(
            `${base}.json`,
            JSON.stringify(att, null, 2),
            'application/json;charset=utf-8',
          ),
      },
    ];
  }

  // ============== PRE-EXAM INSTRUCTIONS (TESTBOOK / NTA STYLE) ==============
  if (view === 'instructions' && pendingSpec) {
    const estDuration = Math.max(15, Math.round(launchCount * 1.4));
    return (
      <section className="mx-auto max-w-3xl space-y-5" aria-label="Exam Instructions">
        <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 sm:p-8">
          <div className="border-b border-[var(--line)] pb-4">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--gold)]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Exam Hall Instructions
            </p>
            <h1 className="mt-1.5 text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
              {pendingSpec.title}
            </h1>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              {pendingSpec.examName} · {pendingSpec.subject} · {pendingSpec.difficulty} Level
            </p>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
            <div className="rounded-xl bg-[var(--card-subtle)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--ink-muted)]">Questions</p>
              <p className="mt-0.5 text-xl font-semibold text-[var(--ink)]">{launchCount}</p>
            </div>
            <div className="rounded-xl bg-[var(--card-subtle)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--ink-muted)]">Duration</p>
              <p className="mt-0.5 text-xl font-semibold text-[var(--ink)]">{estDuration} min</p>
            </div>
            <div className="rounded-xl bg-[var(--ok)] p-3.5 text-[var(--ok-ink)]">
              <p className="text-[11px] font-semibold">Correct</p>
              <p className="mt-0.5 text-xl font-semibold">+{pendingSpec.marksCorrect}</p>
            </div>
            <div className="rounded-xl bg-[var(--no)] p-3.5 text-[var(--no-ink)]">
              <p className="text-[11px] font-semibold">Wrong</p>
              <p className="mt-0.5 text-xl font-semibold">-{pendingSpec.marksWrong}</p>
            </div>
          </div>

          <div className="mt-6 space-y-3 text-sm text-[var(--ink)]">
            <p className="font-semibold">Read carefully before starting:</p>
            <ul className="list-disc space-y-1.5 pl-5 text-[var(--ink-muted)]">
              <li>Questions are strictly exam-level tough (multi-statement, assertion-reason, numerical, and conceptual traps).</li>
              <li>Each question tracks time spent individually for your Testbook-style post-test analysis.</li>
              <li>After submitting, you get percentile estimates, strong/weak topic bars, and detailed reasons for BOTH the right answer and every wrong option.</li>
            </ul>
          </div>

          {/* 5-state palette legend */}
          <div className="mt-5 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-4">
            <p className="text-xs font-semibold text-[var(--ink)]">Question Palette Legend</p>
            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs text-[var(--ink-muted)] sm:grid-cols-3">
              <div className="flex items-center gap-2">
                <span className="h-5 w-5 rounded border border-[var(--line)] bg-[var(--card)]" />
                Not Visited
              </div>
              <div className="flex items-center gap-2">
                <span className="h-5 w-5 rounded border border-[var(--no-border)] bg-[var(--no)]" />
                Not Answered
              </div>
              <div className="flex items-center gap-2">
                <span className="h-5 w-5 rounded border border-[var(--ok-border)] bg-[var(--ok)]" />
                Answered
              </div>
              <div className="flex items-center gap-2">
                <span className="h-5 w-5 rounded border border-[var(--gold)] bg-[var(--gold-soft)]" />
                Marked for Review
              </div>
              <div className="flex items-center gap-2">
                <span className="relative h-5 w-5 rounded border border-[var(--acc)] bg-[var(--acc)]">
                  <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--gold)]" />
                </span>
                Answered & Marked
              </div>
            </div>
          </div>

          {/* Language & mode selector before launch */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="inst-lang" className="block text-xs font-semibold text-[var(--ink)]">
                Choose paper language
              </label>
              <select
                id="inst-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3.5 py-2 text-sm font-medium text-[var(--ink)]"
              >
                {APP_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inst-count" className="block text-xs font-semibold text-[var(--ink)]">
                Number of questions (Full-Length: 75 or 100)
              </label>
              <select
                id="inst-count"
                value={launchCount}
                onChange={(e) => setLaunchCount(Number(e.target.value))}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3.5 py-2 text-sm font-medium text-[var(--ink)]"
              >
                {COUNTS.map((c) => (
                  <option key={c} value={c}>
                    {c === 75
                      ? '75 questions (Full-Length Mock)'
                      : c === 100
                        ? '100 questions (Mega Full Mock)'
                        : `${c} tough questions`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setLaunchCount(75)}
              className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                launchCount === 75
                  ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              75 Q Full-Length
            </button>
            <button
              type="button"
              onClick={() => setLaunchCount(100)}
              className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                launchCount === 100
                  ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              100 Q Mega Mock
            </button>
          </div>

          <label className="mt-5 flex cursor-pointer items-start gap-2.5 text-xs text-[var(--ink-muted)]">
            <input
              type="checkbox"
              checked={agreedTerms}
              onChange={(e) => setAgreedTerms(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--gold)]"
            />
            <span>
              I have read the marking scheme (+{pendingSpec.marksCorrect} / -{pendingSpec.marksWrong}) and know shortcuts (A–D pick, ←/→ navigate, M mark).
            </span>
          </label>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
            <button
              type="button"
              onClick={() => setView('catalog')}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2 text-sm font-semibold text-[var(--ink)] hover:border-[var(--gold)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </button>
            <button
              type="button"
              disabled={!agreedTerms}
              onClick={() => launchMockTest(pendingSpec, launchCount, language)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--acc)] px-6 py-2.5 text-sm font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)] disabled:opacity-45"
            >
              Start {launchCount}-Question Mock
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    );
  }

  // ============== LIVE CBT EXAM HALL ==============
  if (view === 'exam' && activeSpec) {
    const currentQ = questions[currentIdx];
    const picked = userAnswers[currentIdx];

    // 5-state Testbook/NTA palette counts
    let countAnswered = 0;
    let countNotAnswered = 0;
    let countNotVisited = 0;
    let countMarked = 0;
    let countAnsweredMarked = 0;
    questions.forEach((_q, idx) => {
      const ans = typeof userAnswers[idx] === 'number';
      const mrk = Boolean(flagged[idx]);
      const vis = Boolean(visited[idx]);
      if (ans && mrk) countAnsweredMarked += 1;
      else if (mrk) countMarked += 1;
      else if (ans) countAnswered += 1;
      else if (vis) countNotAnswered += 1;
      else countNotVisited += 1;
    });

    const isLowTime = remainingSec > 0 && remainingSec <= 120;

    return (
      <section
        ref={examRootRef}
        className={`space-y-4 ${isFullscreen ? 'min-h-dvh overflow-y-auto bg-[var(--bg)] p-4 sm:p-6' : ''}`}
        aria-label="CBT Mock Test Runner"
      >
        {/* Authentic CBT header */}
        <div className="premium-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--gold)]">
              <span>{activeSpec.examName}</span>
              <span aria-hidden="true">·</span>
              <span>{activeSpec.difficulty}</span>
              <span aria-hidden="true">·</span>
              <span>+{activeSpec.marksCorrect} / -{activeSpec.marksWrong}</span>
              <span aria-hidden="true">·</span>
              <span>{language}</span>
            </div>
            <h1 className="mt-0.5 truncate text-base font-semibold text-[var(--ink)] sm:text-lg">
              {activeSpec.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]">
              <input
                type="checkbox"
                checked={instantFeedback}
                onChange={(e) => setInstantFeedback(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--gold)]"
              />
              Instant reasons
            </label>

            <button
              type="button"
              onClick={() => setExamFontScale((s) => (s === 'normal' ? 'large' : 'normal'))}
              title="Toggle question text size"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-2.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)]"
            >
              {examFontScale === 'normal' ? 'A+' : 'A-'}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="Toggle fullscreen exam view"
              aria-label="Toggle fullscreen"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink)] hover:border-[var(--gold)]"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>

            <div
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums ${
                isLowTime
                  ? 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]'
                  : 'border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink)]'
              }`}
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {formatClock(remainingSec)}
            </div>

            <button
              type="button"
              onClick={() => setTimerPaused((p) => !p)}
              aria-label={timerPaused ? 'Resume timer' : 'Pause timer'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] hover:border-[var(--gold)]"
            >
              {timerPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              disabled={questions.length === 0}
              onClick={() => setShowSubmitConfirm(true)}
              className="inline-flex min-h-9 items-center justify-center rounded-lg bg-[var(--acc)] px-4 py-1.5 text-xs font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Submit
            </button>
          </div>
        </div>

        {(loading || loadingNote) && (
          <div className="space-y-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5" role="status">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--ink-muted)] tabular-nums">
              <span>{loadingNote || `Preparing ${targetCountState} unique questions…`}</span>
              <span>
                {questions.length} / {targetCountState}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--card-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--gold)] transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.round((questions.length / Math.max(1, targetCountState)) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        {error && questions.length === 0 ? (
          <div className="rounded-2xl border border-[var(--no-border)] bg-[var(--no)] p-6 text-[var(--no-ink)]">
            <p className="font-semibold">{error}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => launchMockTest(activeSpec, targetCountState, language)}
                className="inline-flex min-h-10 items-center rounded-lg bg-[var(--acc)] px-4 py-2 text-xs font-semibold text-[var(--on)]"
              >
                Retry test
              </button>
              <button
                type="button"
                onClick={() => setView('catalog')}
                className="inline-flex min-h-10 items-center rounded-lg border border-[var(--line)] bg-[var(--card)] px-4 py-2 text-xs font-semibold text-[var(--ink)]"
              >
                Back to catalog
              </button>
            </div>
          </div>
        ) : !currentQ ? (
          <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-8">
            <h2 className="text-2xl font-semibold text-[var(--ink)]">
              Setting your tough {activeSpec.examName} exam paper…
            </h2>
            <p className="mt-2 max-w-xl text-sm text-[var(--ink-muted)]">
              Generating multi-concept questions with tricky exam distractors, right-answer derivations, and specific reasons why every wrong option fails.
            </p>
            <div className="mt-6 space-y-3" aria-hidden="true">
              <div className="h-5 w-4/5 rounded-lg bg-[var(--card-subtle)]" />
              <div className="h-12 w-full rounded-xl bg-[var(--card-subtle)]" />
              <div className="h-12 w-full rounded-xl bg-[var(--card-subtle)]" />
              <div className="h-12 w-full rounded-xl bg-[var(--card-subtle)]" />
              <div className="h-12 w-full rounded-xl bg-[var(--card-subtle)]" />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* Active Question Card */}
            <div className="premium-card flex flex-col rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-7 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3 text-xs font-semibold text-[var(--ink-muted)]">
                <div className="flex flex-wrap items-center gap-2 tabular-nums">
                  <span className="text-[var(--ink)]">
                    Q{currentIdx + 1} of {questions.length}
                  </span>
                  {currentQ.questionType && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{currentQ.questionType}</span>
                    </>
                  )}
                  {currentQ.topic && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{currentQ.topic}</span>
                    </>
                  )}
                </div>
                <span className="tabular-nums">
                  Time on Q: {formatClock(questionTimes[currentIdx] ?? 0)}
                </span>
              </div>

              <h2
                className={`mt-5 whitespace-pre-wrap font-semibold leading-relaxed text-[var(--ink)] ${
                  examFontScale === 'large' ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'
                }`}
              >
                {currentQ.q}
              </h2>

              <div className="mt-6 space-y-3" role="group" aria-label="Answer options">
                {currentQ.options.map((opt, optIdx) => {
                  const isSelected = picked === optIdx;
                  const showResult = instantFeedback && typeof picked === 'number';
                  const isRight = optIdx === currentQ.answer;

                  let cls =
                    'border-[var(--line)] bg-[var(--card)] text-[var(--ink)] hover:border-[var(--gold)] hover:bg-[var(--card-subtle)]';
                  if (showResult) {
                    if (isRight) {
                      cls = 'border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)]';
                    } else if (isSelected) {
                      cls = 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]';
                    } else {
                      cls = 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] opacity-80';
                    }
                  } else if (isSelected) {
                    cls = 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]';
                  }

                  return (
                    <button
                      key={optIdx}
                      type="button"
                      onClick={() =>
                        setUserAnswers((prev) => ({
                          ...prev,
                          [currentIdx]: optIdx,
                        }))
                      }
                      className={`flex min-h-12 w-full items-start justify-between gap-3 rounded-xl border px-4 py-3 text-left font-medium transition-colors ${
                        examFontScale === 'large' ? 'text-base' : 'text-sm sm:text-[15px]'
                      } ${cls}`}
                    >
                      <span className="flex items-start gap-3">
                        <span className="mt-0.5 font-semibold tabular-nums">
                          {LETTERS[optIdx]}.
                        </span>
                        <span>{opt}</span>
                      </span>
                      {showResult && isRight && <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />}
                      {showResult && isSelected && !isRight && <XCircle className="mt-0.5 h-5 w-5 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {instantFeedback && typeof picked === 'number' && (
                <AnswerReasonsPanel question={currentQ} pickedIndex={picked} />
              )}

              {/* CBT bottom controls */}
              <div className="mt-7 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--line)] pt-4">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)] disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFlagged((prev) => ({ ...prev, [currentIdx]: true }));
                      if (currentIdx + 1 < questions.length) setCurrentIdx((i) => i + 1);
                    }}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--gold)] bg-[var(--gold-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] whitespace-nowrap shrink-0"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Mark for Review & Next
                  </button>
                  {typeof picked === 'number' && (
                    <button
                      type="button"
                      onClick={() =>
                        setUserAnswers((prev) => {
                          const copy = { ...prev };
                          delete copy[currentIdx];
                          return copy;
                        })
                      }
                      className="inline-flex min-h-10 items-center rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap shrink-0"
                    >
                      Clear Response
                    </button>
                  )}
                </div>

                {currentIdx + 1 < questions.length ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--acc)] px-5 py-2 text-xs font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
                  >
                    Save & Next
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSubmitConfirm(true)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--acc)] px-5 py-2 text-xs font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
                  >
                    Submit Test
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Testbook / NTA 5-State Question Palette */}
            <aside className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--ink)]">Question Palette</h3>
                <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                  {questions.length} Qs
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] font-semibold tabular-nums">
                <div className="flex items-center gap-2 rounded-lg bg-[var(--card-subtle)] px-2.5 py-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)]">
                    {countAnswered}
                  </span>
                  <span className="text-[var(--ink-muted)]">Answered</span>
                </div>
                <div className="flex items-center gap-2 rounded-lg bg-[var(--card-subtle)] px-2.5 py-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]">
                    {countNotAnswered}
                  </span>
                  <span className="text-[var(--ink-muted)]">Not Answered</span>
                </div>
                <div className="flex items-center gap-2 rounded-lg bg-[var(--card-subtle)] px-2.5 py-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]">
                    {countMarked}
                  </span>
                  <span className="text-[var(--ink-muted)]">Marked</span>
                </div>
                <div className="flex items-center gap-2 rounded-lg bg-[var(--card-subtle)] px-2.5 py-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)]">
                    {countNotVisited}
                  </span>
                  <span className="text-[var(--ink-muted)]">Not Visited</span>
                </div>
              </div>
              {countAnsweredMarked > 0 && (
                <p className="mt-2 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                  {countAnsweredMarked} answered & marked for review (will be evaluated)
                </p>
              )}

              {questions.length > 25 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {Array.from({ length: Math.ceil(questions.length / 25) }).map((_, bIdx) => {
                    const start = bIdx * 25 + 1;
                    const end = Math.min(questions.length, (bIdx + 1) * 25);
                    return (
                      <button
                        key={bIdx}
                        type="button"
                        onClick={() => setPaletteBlock(bIdx)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                          paletteBlock === bIdx
                            ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                            : 'border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        Q{start}–{end}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 grid max-h-72 grid-cols-5 gap-2 overflow-y-auto pr-1">
                {questions
                  .map((q, idx) => ({ q, idx }))
                  .filter(({ idx }) =>
                    questions.length <= 25 ? true : Math.floor(idx / 25) === paletteBlock,
                  )
                  .map(({ idx }) => {
                    const isCurr = idx === currentIdx;
                    const ans = typeof userAnswers[idx] === 'number';
                    const mrk = Boolean(flagged[idx]);
                    const vis = Boolean(visited[idx]);
                    let paletteCls = 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)]';
                    if (ans && mrk) {
                      paletteCls = 'border-[var(--acc)] bg-[var(--acc)] text-[var(--on)]';
                    } else if (mrk) {
                      paletteCls = 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]';
                    } else if (ans) {
                      paletteCls = 'border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)]';
                    } else if (vis) {
                      paletteCls = 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]';
                    }
                    if (isCurr) {
                      paletteCls += ' ring-2 ring-[var(--gold)] ring-offset-1';
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setCurrentIdx(idx)}
                        className={`relative h-10 rounded-lg border text-xs font-semibold tabular-nums transition-colors ${paletteCls}`}
                      >
                        {idx + 1}
                        {ans && mrk && (
                          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--gold)]" />
                        )}
                      </button>
                    );
                  })}
              </div>

              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(true)}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[var(--acc)] px-4 py-2.5 text-sm font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)]"
                >
                  Submit Test & View Analysis
                </button>
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    if (document.fullscreenElement) {
                      document.exitFullscreen?.().catch(() => undefined);
                    }
                    setView('catalog');
                  }}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  Exit to catalog
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Submit Confirmation Modal (no window.confirm) */}
        {showSubmitConfirm && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="submit-summary-title"
          >
            <div className="premium-card w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6">
              <h2 id="submit-summary-title" className="text-xl font-semibold text-[var(--ink)]">
                Submit Mock Test?
              </h2>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                You still have {formatClock(remainingSec)} remaining. Review your exam summary:
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs tabular-nums">
                <div className="rounded-lg bg-[var(--ok)] p-3 text-[var(--ok-ink)]">
                  <p className="font-semibold text-base">{countAnswered + countAnsweredMarked}</p>
                  <p>Answered</p>
                </div>
                <div className="rounded-lg bg-[var(--no)] p-3 text-[var(--no-ink)]">
                  <p className="font-semibold text-base">{countNotAnswered}</p>
                  <p>Not Answered</p>
                </div>
                <div className="rounded-lg bg-[var(--gold-soft)] p-3 text-[var(--ink)]">
                  <p className="font-semibold text-base">{countMarked}</p>
                  <p>Marked for Review</p>
                </div>
                <div className="rounded-lg bg-[var(--card-subtle)] p-3 text-[var(--ink-muted)]">
                  <p className="font-semibold text-base text-[var(--ink)]">{countNotVisited}</p>
                  <p>Not Visited</p>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(false)}
                  className="min-h-10 rounded-xl border border-[var(--line)] px-4 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)]"
                >
                  Continue Test
                </button>
                <button
                  type="button"
                  onClick={finalizeSubmit}
                  className="min-h-10 rounded-xl bg-[var(--acc)] px-5 py-2 text-xs font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)]"
                >
                  Submit & Analyze
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }

  // ============== REVIEW, TESTBOOK ANALYSIS & RIGHT/WRONG REASONS ==============
  if (view === 'review' && reviewAttempt) {
    const accuracy =
      reviewAttempt.correct + reviewAttempt.wrong > 0
        ? Math.round((reviewAttempt.correct / (reviewAttempt.correct + reviewAttempt.wrong)) * 100)
        : 0;

    const visibleItems = reviewAttempt.questions
      .map((q, idx) => ({ q, idx, pick: reviewAttempt.userAnswers[idx] }))
      .filter(({ q, pick }) => {
        if (reviewFilter === 'wrong') return typeof pick === 'number' && pick !== q.answer;
        if (reviewFilter === 'correct') return pick === q.answer;
        if (reviewFilter === 'skipped') return typeof pick !== 'number';
        return true;
      });

    return (
      <section className="space-y-6" aria-label="Mock Test Analysis">
        {/* Scorecard */}
        <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
            <div>
              <p className="text-xs font-semibold text-[var(--gold)]">
                {reviewAttempt.examName} · {reviewAttempt.difficulty} Level · +{reviewAttempt.marksCorrect}/-{reviewAttempt.marksWrong}
              </p>
              <h1 className="mt-1 text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
                {reviewAttempt.title}
              </h1>
            </div>

            <div className="flex flex-wrap gap-2">
              <DownloadMenu label="Download report" options={buildDownloadOptions(reviewAttempt)} />
              {activeSpec && (
                <>
                  <button
                    type="button"
                    onClick={() => openInstructions(activeSpec)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retake
                  </button>
                  <button
                    type="button"
                    onClick={handleNextSequentialTest}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--acc)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
                  >
                    Next mock test
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setView('catalog')}
                className="inline-flex min-h-9 items-center rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap shrink-0"
              >
                All {TOTAL_MOCK_TEST_COUNT.toLocaleString()}+ tests
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
            <div className="rounded-xl bg-[var(--card-subtle)] p-4">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Final Score</p>
              <p className="mt-1 text-2xl font-semibold text-[var(--ink)]">
                {reviewAttempt.score} / {reviewAttempt.maxMarks}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--card-subtle)] p-4">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Accuracy</p>
              <p className="mt-1 text-2xl font-semibold text-[var(--ink)]">{accuracy}%</p>
            </div>
            <div className="rounded-xl bg-[var(--ok)] p-4 text-[var(--ok-ink)]">
              <p className="text-xs font-semibold">Correct</p>
              <p className="mt-1 text-2xl font-semibold">{reviewAttempt.correct}</p>
            </div>
            <div className="rounded-xl bg-[var(--no)] p-4 text-[var(--no-ink)]">
              <p className="text-xs font-semibold">Wrong</p>
              <p className="mt-1 text-2xl font-semibold">{reviewAttempt.wrong}</p>
            </div>
          </div>
        </div>

        {/* Full Testbook-Style Analytics */}
        <PostTestAnalytics attempt={reviewAttempt} />

        {/* Review filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {([
              ['all', `All (${reviewAttempt.total})`],
              ['wrong', `Wrong (${reviewAttempt.wrong})`],
              ['correct', `Correct (${reviewAttempt.correct})`],
              ['skipped', `Skipped (${reviewAttempt.skipped})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setReviewFilter(key)}
                className={`min-h-9 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  reviewFilter === key
                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Detailed Question Solutions */}
        <div className="space-y-4">
          {visibleItems.map(({ q, idx, pick }) => {
            const isCorrect = pick === q.answer;
            const isSkipped = typeof pick !== 'number';
            const earned = isSkipped
              ? '0'
              : isCorrect
                ? `+${reviewAttempt.marksCorrect}`
                : `-${reviewAttempt.marksWrong}`;
            const spent = reviewAttempt.questionTimes?.[idx];

            return (
              <article
                key={idx}
                className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                  <div className="flex flex-wrap items-center gap-2 text-[var(--ink-muted)]">
                    <span className="text-[var(--ink)] tabular-nums">Q{idx + 1}</span>
                    {q.questionType && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{q.questionType}</span>
                      </>
                    )}
                    {q.topic && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{q.topic}</span>
                      </>
                    )}
                    {typeof spent === 'number' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatClock(spent)}</span>
                      </>
                    )}
                  </div>
                  <span
                    className={`rounded-md px-2.5 py-0.5 tabular-nums ${
                      isSkipped
                        ? 'bg-[var(--card-subtle)] text-[var(--ink-muted)]'
                        : isCorrect
                          ? 'bg-[var(--ok)] text-[var(--ok-ink)]'
                          : 'bg-[var(--no)] text-[var(--no-ink)]'
                    }`}
                  >
                    {isSkipped ? 'Skipped' : isCorrect ? 'Correct' : 'Wrong'} ({earned})
                  </span>
                </div>

                <h3 className="mt-3 whitespace-pre-wrap text-base font-semibold leading-relaxed text-[var(--ink)] sm:text-lg">
                  {q.q}
                </h3>

                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {q.options.map((opt, optIdx) => {
                    const right = optIdx === q.answer;
                    const chosen = optIdx === pick;
                    let cls = 'border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink)]';
                    if (right) cls = 'border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)] font-semibold';
                    else if (chosen) cls = 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)] font-semibold';
                    return (
                      <div key={optIdx} className={`rounded-xl border px-3.5 py-2.5 text-sm ${cls}`}>
                        <span className="font-semibold">{LETTERS[optIdx]}.</span> {opt}
                        {right && <span className="ml-1.5 text-xs">(Correct)</span>}
                        {chosen && !right && <span className="ml-1.5 text-xs">(Your pick)</span>}
                      </div>
                    );
                  })}
                </div>

                <AnswerReasonsPanel question={q} pickedIndex={pick} />
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  // ============== MAIN CATALOG & TESTBOOK PERFORMANCE HUB ==============
  const showSubjectDirectory =
    searchQuery.trim().length > 0 || (selectedExamId !== 'all' && selectedSubject === 'All');

  return (
    <section className="space-y-6" aria-label="Competitive Exam Mock Test Library">
      {/* Header with Explore Tests vs My Analysis switch */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-[var(--gold)] pb-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
            Competitive mock tests
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[var(--ink-muted)] tabular-nums">
            {TOTAL_MOCK_TEST_COUNT.toLocaleString()}+ tough mock tests across {TOTAL_SUBJECT_COUNT}+ subjects ({TOTAL_QUESTION_CAPACITY.toLocaleString()}+ non-repeating question slots) — Full-Length Mocks default to 75 or 100 questions with CBT interface and complete right/wrong analysis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-1">
            <button
              type="button"
              onClick={() => setCatalogTab('browse')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                catalogTab === 'browse'
                  ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Tests ({TOTAL_MOCK_TEST_COUNT.toLocaleString()})
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab('analysis')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                catalogTab === 'analysis'
                  ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              My Analysis{savedAttempts.length > 0 ? ` (${savedAttempts.length})` : ''}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setCatalogTab('browse');
              setShowCustom((v) => !v);
            }}
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[var(--acc)] px-4 py-2 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
          >
            {showCustom ? 'Hide custom' : 'Custom exam'}
          </button>
        </div>
      </div>

      {catalogTab === 'analysis' ? (
        <OverallPerformanceHub
          attempts={savedAttempts}
          onReviewAttempt={(att) => {
            setReviewAttempt(att);
            setReviewFilter('all');
            setView('review');
          }}
          onPracticeWeakTopic={handlePracticeWeakTopic}
          onBuildDownloadOptions={buildDownloadOptions}
          onBrowseTests={() => setCatalogTab('browse')}
        />
      ) : (
        <>
          {/* Custom exam builder */}
          {showCustom && (
            <div className="premium-card grid grid-cols-1 gap-3 rounded-2xl border border-[var(--gold)] bg-[var(--card)] p-5 sm:grid-cols-12">
              <input
                type="text"
                value={customExam}
                onChange={(e) => setCustomExam(e.target.value)}
                placeholder="Exam name (e.g., CUET PG Physics, SSC CPO, AIIMS, GRE)"
                className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--gold)] focus:outline-none sm:col-span-4"
              />
              <input
                type="text"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="Subject / chapter (optional)"
                className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--gold)] focus:outline-none sm:col-span-4"
              />
              <select
                aria-label="Custom mock difficulty"
                value={customDiff}
                onChange={(e) => setCustomDiff(e.target.value as MockDifficulty)}
                className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3 py-2 text-sm font-medium text-[var(--ink)] sm:col-span-2"
              >
                <option value="Hard">Hard</option>
                <option value="Very Hard">Very Hard</option>
                <option value="Brutal">Brutal</option>
              </select>
              <button
                type="button"
                onClick={handleLaunchCustom}
                className="min-h-11 rounded-xl bg-[var(--acc)] px-4 py-2 text-sm font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)] sm:col-span-2"
              >
                Start mock
              </button>
            </div>
          )}

          {/* Exam family strip */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedExamId('all');
                setSelectedSubject('All');
                setPage(1);
              }}
              className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedExamId === 'all'
                  ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              All Exams ({TOTAL_MOCK_TEST_COUNT.toLocaleString()})
            </button>
            {EXAM_FAMILIES.map((fam) => (
              <button
                key={fam.id}
                type="button"
                onClick={() => {
                  setSelectedExamId(fam.id);
                  setSelectedSubject('All');
                  setPage(1);
                }}
                className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  selectedExamId === fam.id
                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {fam.shortName}
              </button>
            ))}
          </div>

          {/* Search & filter bar */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search any subject, exam, topic (e.g. Polity, Physics)…"
                className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] pl-9 pr-9 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--gold)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Subject filter"
              value={selectedSubject}
              onChange={(e) => {
                setSelectedSubject(e.target.value);
                setPage(1);
              }}
              className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-sm font-medium text-[var(--ink)]"
            >
              {availableSubjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub === 'All' ? 'All subjects' : sub}
                </option>
              ))}
            </select>

            <select
              aria-label="Test type filter"
              value={selectedType}
              onChange={(e) => {
                setSelectedType(e.target.value as 'All' | MockTestType);
                setPage(1);
              }}
              className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-sm font-medium text-[var(--ink)]"
            >
              {TEST_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === 'All' ? 'All test types' : t}
                </option>
              ))}
            </select>

            <select
              aria-label="Difficulty filter"
              value={selectedDifficulty}
              onChange={(e) => {
                setSelectedDifficulty(e.target.value as 'All' | MockDifficulty);
                setPage(1);
              }}
              className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-sm font-medium text-[var(--ink)]"
            >
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d === 'All' ? 'All tough levels' : d}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Question count"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card)] px-2.5 py-2 text-sm font-medium text-[var(--ink)]"
              >
                {COUNTS.map((c) => (
                  <option key={c} value={c}>
                    {c} Qs
                  </option>
                ))}
              </select>
              <select
                aria-label="Mock test language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--card)] px-2.5 py-2 text-sm font-medium text-[var(--ink)]"
              >
                {APP_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* INSTANT SEARCH-TO-SUBJECT ORGANIZER */}
          {showSubjectDirectory && matchingSubjectTracks.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--card-subtle)]/65 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-[var(--ink)]">
                  {searchQuery.trim()
                    ? `Matching Subjects for “${searchQuery.trim()}” (${matchingSubjectTracks.length})`
                    : `${EXAM_FAMILIES.find((e) => e.id === selectedExamId)?.name ?? ''} Subjects (${matchingSubjectTracks.length})`}
                </h2>
                <span className="text-xs text-[var(--ink-muted)]">
                  Pick a subject to jump straight into its mock test series
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {matchingSubjectTracks.slice(0, 12).map((track) => {
                  const key = `${track.examName.toLowerCase()}__${track.subjectName.toLowerCase()}`;
                  const done = attemptsBySubjectKey.get(key) ?? 0;
                  const pct = Math.min(100, Math.round((done / track.testCount) * 100));
                  return (
                    <div
                      key={track.id}
                      className="premium-card premium-card-hover flex flex-col justify-between rounded-xl border border-[var(--line)] bg-[var(--card)] p-4"
                    >
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--gold)]">
                          {track.examShortName} · +{track.marksCorrect} / -{track.marksWrong}
                        </p>
                        <h3 className="mt-1 text-base font-semibold leading-snug text-[var(--ink)]">
                          {track.subjectName}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-[var(--ink-muted)]">
                          {track.focusTopics.slice(0, 4).join(' · ')}
                        </p>
                        <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                          <span>{track.testCount} tough tests</span>
                          <span>{done} taken</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--card-subtle)]">
                          <div
                            className="h-full rounded-full bg-[var(--gold)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      <div className="mt-3.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenSubjectTrack(track)}
                          className="min-h-9 flex-1 rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)]"
                        >
                          View all {track.testCount}
                        </button>
                        <button
                          type="button"
                          onClick={() => openInstructions(track.firstTest)}
                          className="min-h-9 flex-1 rounded-lg bg-[var(--acc)] px-3 py-1.5 text-xs font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)]"
                        >
                          Start #1
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Subject breadcrumb when drilled down */}
          {selectedSubject !== 'All' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-2.5 text-xs">
              <span className="font-semibold text-[var(--ink)] tabular-nums">
                Showing: {EXAM_FAMILIES.find((e) => e.id === selectedExamId)?.shortName} → {selectedSubject} ({totalFilteredCount.toLocaleString()} tests)
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedSubject('All');
                  setPage(1);
                }}
                className="font-semibold text-[var(--ink)] underline underline-offset-4 hover:text-[var(--gold)]"
              >
                Show all subjects
              </button>
            </div>
          )}

          {/* Results count & pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)] tabular-nums">
            <span>
              Showing {pageItems.length > 0 ? (safePage - 1) * PAGE_SIZE + 1 : 0}–
              {(safePage - 1) * PAGE_SIZE + pageItems.length} of {totalFilteredCount.toLocaleString()} tough mock tests
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1 font-semibold text-[var(--ink)] disabled:opacity-45"
              >
                Prev
              </button>
              <span>
                Page {safePage} of {totalPages.toLocaleString()}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1 font-semibold text-[var(--ink)] disabled:opacity-45"
              >
                Next
              </button>
            </div>
          </div>

          {/* Mock Test Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {pageItems.map((test) => {
              const best = bestByTestId.get(test.id);
              const isFullLen =
                test.testType === 'Full-Length Mock' || test.testType === 'Grand Ranker Test';
              const cardQCount = isFullLen ? test.defaultQuestionCount : questionCount;
              const cardDuration = Math.max(20, Math.round(cardQCount * 1.4));
              return (
                <article
                  key={test.id}
                  className="premium-card premium-card-hover flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 hover:border-[var(--gold)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                      <span className="text-[var(--gold)] tabular-nums">
                        #{test.testNumber} · {test.examName}
                      </span>
                      <span className="text-[var(--ink-muted)]">{test.difficulty}</span>
                    </div>
                    <h2 className="mt-2 line-clamp-2 text-base font-semibold leading-snug text-[var(--ink)]">
                      {test.title}
                    </h2>
                    <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
                      Focus: {test.focusTopic}
                    </p>
                    <p className="mt-2 text-xs font-medium text-[var(--ink-muted)] tabular-nums">
                      {cardQCount} Qs{isFullLen ? ' (Full-Length)' : ''} · +{test.marksCorrect} / -{test.marksWrong} · {cardDuration} min
                    </p>
                    {best && (
                      <p className="mt-1.5 text-xs font-semibold text-[var(--ok-ink)] tabular-nums">
                        Best score: {best.score}/{best.maxMarks} ({best.correct}/{best.total} right)
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openInstructions(test, cardQCount)}
                    className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--acc)] px-4 py-2 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)]"
                  >
                    {best ? 'Reattempt Test' : `Start ${cardQCount}Q Test`}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </article>
              );
            })}
          </div>

          {/* Bottom pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-2 text-xs tabular-nums">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-4 py-2 font-semibold text-[var(--ink)] disabled:opacity-45"
              >
                Previous page
              </button>
              <span className="text-[var(--ink-muted)]">
                Page {safePage} / {totalPages.toLocaleString()}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-4 py-2 font-semibold text-[var(--ink)] disabled:opacity-45"
              >
                Next page
              </button>
            </div>
          )}

          {/* Quick recent reports footer */}
          {savedAttempts.length > 0 && (
            <div className="space-y-3 border-t border-[var(--line)] pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold text-[var(--ink)] tabular-nums">
                  Recent reports ({savedAttempts.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setCatalogTab('analysis')}
                  className="text-xs font-semibold text-[var(--gold)] underline underline-offset-4 hover:text-[var(--ink)]"
                >
                  Open full Testbook analysis →
                </button>
              </div>
              <ul className="premium-card divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--card)]">
                {savedAttempts.slice(0, 5).map((att) => (
                  <li
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[var(--ink)]">{att.title}</p>
                      <p className="mt-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                        Score: {att.score}/{att.maxMarks} · {att.correct}✓ · {att.wrong}✗ · {att.skipped}–
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setReviewAttempt(att);
                          setReviewFilter('all');
                          setView('review');
                        }}
                        className="min-h-9 rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)] whitespace-nowrap"
                      >
                        Analysis
                      </button>
                      <DownloadMenu label="Download" variant="subtle" options={buildDownloadOptions(att)} />
                      <button
                        type="button"
                        onClick={() => onDeleteAttempt(att.id)}
                        aria-label={`Delete ${att.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--no)] hover:text-[var(--no-ink)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
