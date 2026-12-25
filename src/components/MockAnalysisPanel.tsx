import { useMemo } from 'react';
import { ArrowRight, BarChart3, Clock, Target, TrendingUp } from 'lucide-react';
import { DownloadMenu, type DownloadOption } from './DownloadMenu';
import type { SavedMockAttempt } from '../types';

export function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

/**
 * Estimates a realistic competitive percentile based on score ratio, accuracy, and difficulty.
 */
export function estimatePercentile(attempt: SavedMockAttempt): number {
  const scoreRatio = attempt.maxMarks > 0 ? Math.max(0, attempt.score / attempt.maxMarks) : 0;
  const attempted = attempt.correct + attempt.wrong;
  const accuracy = attempted > 0 ? attempt.correct / attempted : 0;
  const diffBonus = attempt.difficulty === 'Brutal' ? 0.14 : attempt.difficulty === 'Very Hard' ? 0.08 : 0.03;
  const composite = Math.min(1, Math.max(0, scoreRatio * 0.62 + accuracy * 0.3 + diffBonus));
  const pct = 15 + Math.pow(composite, 0.72) * 84.5;
  return Math.round(Math.min(99.9, Math.max(12.0, pct)) * 10) / 10;
}

interface TopicStat {
  topic: string;
  examName: string;
  correct: number;
  wrong: number;
  skipped: number;
  total: number;
  accuracy: number;
  avgTimeSec: number;
  strength: 'Strong' | 'Average' | 'Weak';
}

function aggregateTopicStats(attempts: SavedMockAttempt[]): TopicStat[] {
  const map = new Map<
    string,
    { topic: string; examName: string; correct: number; wrong: number; skipped: number; timeSum: number; timeCount: number }
  >();

  for (const att of attempts) {
    att.questions.forEach((q, idx) => {
      const topic = (q.topic || att.subject || att.examName).trim();
      const key = `${topic.toLowerCase()}__${att.examName.toLowerCase()}`;
      const existing = map.get(key) ?? {
        topic,
        examName: att.examName,
        correct: 0,
        wrong: 0,
        skipped: 0,
        timeSum: 0,
        timeCount: 0,
      };
      const pick = att.userAnswers[idx];
      if (typeof pick !== 'number') existing.skipped += 1;
      else if (pick === q.answer) existing.correct += 1;
      else existing.wrong += 1;

      const t = att.questionTimes?.[idx];
      if (typeof t === 'number' && t >= 0) {
        existing.timeSum += t;
        existing.timeCount += 1;
      }
      map.set(key, existing);
    });
  }

  return Array.from(map.values())
    .map((item) => {
      const total = item.correct + item.wrong + item.skipped;
      const attempted = item.correct + item.wrong;
      const accuracy = attempted > 0 ? Math.round((item.correct / attempted) * 100) : 0;
      const avgTimeSec = item.timeCount > 0 ? Math.round(item.timeSum / item.timeCount) : 0;
      const strength: TopicStat['strength'] =
        attempted === 0 || accuracy < 45 ? 'Weak' : accuracy < 75 ? 'Average' : 'Strong';
      return {
        topic: item.topic,
        examName: item.examName,
        correct: item.correct,
        wrong: item.wrong,
        skipped: item.skipped,
        total,
        accuracy,
        avgTimeSec,
        strength,
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong);
}

export function PostTestAnalytics({ attempt }: { attempt: SavedMockAttempt }) {
  const percentile = estimatePercentile(attempt);
  const attempted = attempt.correct + attempt.wrong;
  const attemptRate = attempt.total > 0 ? Math.round((attempted / attempt.total) * 100) : 0;
  const avgSec = attempt.total > 0 ? Math.round(attempt.timeUsedSec / attempt.total) : 0;

  const topicStats = useMemo(() => aggregateTopicStats([attempt]), [attempt]);

  const timeInsights = useMemo(() => {
    let rushedWrong = 0;
    let fastestRight: number | null = null;
    let slowestWrong: number | null = null;
    attempt.questions.forEach((q, idx) => {
      const t = attempt.questionTimes?.[idx];
      const pick = attempt.userAnswers[idx];
      if (typeof t !== 'number' || typeof pick !== 'number') return;
      if (pick === q.answer) {
        if (fastestRight === null || t < fastestRight) fastestRight = t;
      } else {
        if (t <= 15) rushedWrong += 1;
        if (slowestWrong === null || t > slowestWrong) slowestWrong = t;
      }
    });
    return { rushedWrong, fastestRight, slowestWrong };
  }, [attempt]);

  const strongCount = topicStats.filter((t) => t.strength === 'Strong').length;
  const avgCount = topicStats.filter((t) => t.strength === 'Average').length;
  const weakCount = topicStats.filter((t) => t.strength === 'Weak').length;

  return (
    <div className="space-y-5">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
        <div className="rounded-xl border border-[var(--gold)] bg-[var(--gold-soft)] p-4">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
            <TrendingUp className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            Est. Percentile
          </p>
          <p className="mt-1 text-2xl font-semibold text-[var(--ink)]">{percentile}%</p>
        </div>

        <div className="rounded-xl bg-[var(--card-subtle)] p-4">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
            <Target className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            Attempt Rate
          </p>
          <p className="mt-1 text-2xl font-semibold text-[var(--ink)]">{attemptRate}%</p>
          <p className="text-[11px] text-[var(--ink-muted)]">
            {attempted} of {attempt.total} attempted
          </p>
        </div>

        <div className="rounded-xl bg-[var(--card-subtle)] p-4">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
            <Clock className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            Avg Time / Q
          </p>
          <p className="mt-1 text-2xl font-semibold text-[var(--ink)]">{formatDuration(avgSec)}</p>
          <p className="text-[11px] text-[var(--ink-muted)]">
            Total {formatDuration(attempt.timeUsedSec)}
          </p>
        </div>

        <div className="rounded-xl bg-[var(--card-subtle)] p-4">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)]">
            <BarChart3 className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            Topic Health
          </p>
          <p className="mt-1 text-sm font-semibold text-[var(--ink)]">
            {strongCount} Strong · {avgCount} Avg · {weakCount} Weak
          </p>
          {timeInsights.rushedWrong > 0 && (
            <p className="mt-0.5 text-[11px] text-[var(--no-ink)]">
              {timeInsights.rushedWrong} rushed wrong (&le;15s)
            </p>
          )}
        </div>
      </div>

      {/* Strong vs Weak Topic Breakdown */}
      {topicStats.length > 0 && (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-[var(--ink)]">
              Section & Topic Strength Analysis
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Sorted from weakest to strongest so you know what to revise first
            </p>
          </div>

          <div className="mt-4 space-y-3">
            {topicStats.map((t) => {
              const barColor =
                t.strength === 'Strong'
                  ? 'bg-[#2c8a56]'
                  : t.strength === 'Average'
                    ? 'bg-[var(--gold)]'
                    : 'bg-[#c2414b]';
              const badgeCls =
                t.strength === 'Strong'
                  ? 'bg-[var(--ok)] text-[var(--ok-ink)]'
                  : t.strength === 'Average'
                    ? 'bg-[var(--gold-soft)] text-[var(--ink)]'
                    : 'bg-[var(--no)] text-[var(--no-ink)]';

              return (
                <div key={`${t.topic}-${t.examName}`} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--ink)]">{t.topic}</span>
                      <span className={`rounded-md px-2 py-0.5 font-semibold ${badgeCls}`}>
                        {t.strength}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[var(--ink-muted)] tabular-nums">
                      <span>
                        {t.correct}✓ · {t.wrong}✗ · {t.skipped}–
                      </span>
                      {t.avgTimeSec > 0 && <span>{formatDuration(t.avgTimeSec)}/Q</span>}
                      <span className="font-semibold text-[var(--ink)]">{t.accuracy}%</span>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--card-subtle)]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.max(4, t.accuracy)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface OverallPerformanceHubProps {
  attempts: SavedMockAttempt[];
  onReviewAttempt: (att: SavedMockAttempt) => void;
  onPracticeWeakTopic: (examName: string, topic: string) => void;
  onBuildDownloadOptions: (att: SavedMockAttempt) => DownloadOption[];
  onBrowseTests: () => void;
}

export function OverallPerformanceHub({
  attempts,
  onReviewAttempt,
  onPracticeWeakTopic,
  onBuildDownloadOptions,
  onBrowseTests,
}: OverallPerformanceHubProps) {
  const summary = useMemo(() => {
    let totalQs = 0;
    let totalCorrect = 0;
    let totalWrong = 0;
    let totalTime = 0;
    let pctSum = 0;
    for (const att of attempts) {
      totalQs += att.total;
      totalCorrect += att.correct;
      totalWrong += att.wrong;
      totalTime += att.timeUsedSec;
      pctSum += estimatePercentile(att);
    }
    const attempted = totalCorrect + totalWrong;
    const accuracy = attempted > 0 ? Math.round((totalCorrect / attempted) * 100) : 0;
    const avgPct = attempts.length > 0 ? Math.round((pctSum / attempts.length) * 10) / 10 : 0;
    const avgSec = totalQs > 0 ? Math.round(totalTime / totalQs) : 0;
    return { totalQs, totalCorrect, totalWrong, accuracy, avgPct, avgSec };
  }, [attempts]);

  const examBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { examName: string; tests: number; correct: number; wrong: number; total: number; scoreSum: number; maxSum: number }
    >();
    for (const att of attempts) {
      const e = map.get(att.examName) ?? {
        examName: att.examName,
        tests: 0,
        correct: 0,
        wrong: 0,
        total: 0,
        scoreSum: 0,
        maxSum: 0,
      };
      e.tests += 1;
      e.correct += att.correct;
      e.wrong += att.wrong;
      e.total += att.total;
      e.scoreSum += att.score;
      e.maxSum += att.maxMarks;
      map.set(att.examName, e);
    }
    return Array.from(map.values())
      .map((e) => {
        const attCount = e.correct + e.wrong;
        return {
          ...e,
          accuracy: attCount > 0 ? Math.round((e.correct / attCount) * 100) : 0,
        };
      })
      .sort((a, b) => b.tests - a.tests);
  }, [attempts]);

  const weakTopics = useMemo(() => aggregateTopicStats(attempts).slice(0, 8), [attempts]);

  if (attempts.length === 0) {
    return (
      <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] px-6 py-14 text-center">
        <BarChart3 className="mx-auto h-8 w-8 text-[var(--gold)]" aria-hidden="true" />
        <h2 className="mt-4 text-2xl font-semibold text-[var(--ink)]">
          Your Testbook-style analysis appears here
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--ink-muted)]">
          Complete your first tough mock test to unlock percentile estimates, time-per-question speed checks, strong/weak topic bars, and targeted revision drills.
        </p>
        <button
          type="button"
          onClick={onBrowseTests}
          className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--acc)] px-5 py-2.5 text-sm font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)]"
        >
          Browse mock tests
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Overall KPI cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
        <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Tests Taken</p>
          <p className="mt-1.5 text-3xl font-semibold text-[var(--ink)]">{attempts.length}</p>
          <p className="text-xs text-[var(--ink-muted)]">{summary.totalQs} questions solved</p>
        </div>
        <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Overall Accuracy</p>
          <p className="mt-1.5 text-3xl font-semibold text-[var(--ink)]">{summary.accuracy}%</p>
          <p className="text-xs text-[var(--ink-muted)]">
            {summary.totalCorrect} right · {summary.totalWrong} wrong
          </p>
        </div>
        <div className="premium-card rounded-2xl border border-[var(--gold)] bg-[var(--gold-soft)] p-5">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Avg Est. Percentile</p>
          <p className="mt-1.5 text-3xl font-semibold text-[var(--ink)]">{summary.avgPct}%</p>
          <p className="text-xs text-[var(--ink-muted)]">Across attempted exams</p>
        </div>
        <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Avg Speed</p>
          <p className="mt-1.5 text-3xl font-semibold text-[var(--ink)]">
            {formatDuration(summary.avgSec)}
          </p>
          <p className="text-xs text-[var(--ink-muted)]">Per question</p>
        </div>
      </div>

      {/* Two-column exam breakdown & weak topics */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6">
          <h3 className="text-xl font-semibold text-[var(--ink)]">Exam-wise Accuracy</h3>
          <div className="mt-4 space-y-3.5">
            {examBreakdown.map((item) => (
              <div key={item.examName} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--ink)]">{item.examName}</span>
                  <span className="text-[var(--ink-muted)] tabular-nums">
                    {item.tests} {item.tests === 1 ? 'test' : 'tests'} · {item.accuracy}% accuracy
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--card-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--gold)]"
                    style={{ width: `${Math.max(4, item.accuracy)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6">
          <h3 className="text-xl font-semibold text-[var(--ink)]">Priority Weak Topics</h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Practice targeted tough drills on your lowest-accuracy areas
          </p>
          <ul className="mt-4 divide-y divide-[var(--line)]">
            {weakTopics.map((t) => (
              <li
                key={`${t.topic}-${t.examName}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">{t.topic}</p>
                  <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                    {t.examName} · {t.accuracy}% ({t.correct}/{t.correct + t.wrong})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onPracticeWeakTopic(t.examName, t.topic)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                >
                  Drill topic
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* All recent reports table */}
      <div className="premium-card rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6">
        <h3 className="text-xl font-semibold text-[var(--ink)]">Attempt History</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line)] text-[var(--ink-muted)]">
                <th className="pb-2.5 pr-3 font-semibold">Test</th>
                <th className="pb-2.5 px-3 font-semibold">Score</th>
                <th className="pb-2.5 px-3 font-semibold">Est. %ile</th>
                <th className="pb-2.5 px-3 font-semibold">Accuracy</th>
                <th className="pb-2.5 px-3 font-semibold">Time</th>
                <th className="pb-2.5 pl-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] tabular-nums">
              {attempts.map((att) => {
                const attempted = att.correct + att.wrong;
                const acc = attempted > 0 ? Math.round((att.correct / attempted) * 100) : 0;
                return (
                  <tr key={att.id}>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-[var(--ink)]">{att.title}</p>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {att.difficulty} · {new Date(att.completedAt).toLocaleDateString()}
                      </p>
                    </td>
                    <td className="py-3 px-3 font-semibold text-[var(--ink)]">
                      {att.score}/{att.maxMarks}
                    </td>
                    <td className="py-3 px-3 font-semibold text-[var(--gold)]">
                      {estimatePercentile(att)}%
                    </td>
                    <td className="py-3 px-3 text-[var(--ink)]">{acc}%</td>
                    <td className="py-3 px-3 text-[var(--ink-muted)]">
                      {formatDuration(att.timeUsedSec)}
                    </td>
                    <td className="py-3 pl-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onReviewAttempt(att)}
                          className="rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-2.5 py-1.5 font-semibold text-[var(--ink)] hover:border-[var(--gold)] whitespace-nowrap"
                        >
                          Analysis
                        </button>
                        <DownloadMenu
                          label="Download"
                          variant="subtle"
                          options={onBuildDownloadOptions(att)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
