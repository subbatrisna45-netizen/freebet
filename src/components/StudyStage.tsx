import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  RotateCcw,
  Shuffle,
  XCircle,
} from 'lucide-react';
import { DownloadMenu, type DownloadOption } from './DownloadMenu';
import {
  downloadDocumentAsImage,
  downloadPdf,
  downloadTextFile,
  formatQuizAsCsv,
  formatQuizAsText,
  slugifyFilename,
} from '../utils/download';
import type { QuizQuestion, StudyMode } from '../types';

interface StudyStageProps {
  questions: QuizQuestion[];
  title?: string;
  mode: StudyMode;
  generatingMore?: boolean;
  targetCount?: number;
  onModeChange: (mode: StudyMode) => void;
  onShuffle: () => void;
  onScoreComplete?: (score: number, total: number) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function StudyStage({
  questions,
  title = 'Quiz Practice Set',
  mode,
  generatingMore = false,
  targetCount,
  onModeChange,
  onShuffle,
  onScoreComplete,
}: StudyStageProps) {
  const [index, setIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState(0);
  const [missedIndices, setMissedIndices] = useState<number[]>([]);
  const [reviewQueue, setReviewQueue] = useState<number[] | null>(null);
  const [reviewPos, setReviewPos] = useState(0);
  const baseName = slugifyFilename(title, 'quiz-set');
  const quizTextWithAnswers = () => formatQuizAsText(title, questions, true);
  const subtitle = `${questions.length} questions · ${new Date().toLocaleDateString()}`;

  const downloadOptions: DownloadOption[] = [
    {
      id: 'pdf',
      label: 'Quiz + Answers (PDF)',
      ext: '.pdf',
      onSelect: () => downloadPdf(`${baseName}-quiz.pdf`, title, subtitle, quizTextWithAnswers()),
    },
    {
      id: 'pdf-key',
      label: 'Question Paper (PDF)',
      ext: '.pdf',
      onSelect: () =>
        downloadPdf(
          `${baseName}-question-paper.pdf`,
          title,
          `${questions.length} questions · Answer key at end`,
          formatQuizAsText(title, questions, false),
        ),
    },
    {
      id: 'png',
      label: 'Photo (PNG)',
      ext: '.png',
      onSelect: () =>
        downloadDocumentAsImage(`${baseName}-quiz.png`, title, subtitle, quizTextWithAnswers(), 'png'),
    },
    {
      id: 'jpg',
      label: 'Photo (JPG)',
      ext: '.jpg',
      onSelect: () =>
        downloadDocumentAsImage(`${baseName}-quiz.jpg`, title, subtitle, quizTextWithAnswers(), 'jpg'),
    },
    {
      id: 'webp',
      label: 'Photo (WebP)',
      ext: '.webp',
      onSelect: () =>
        downloadDocumentAsImage(`${baseName}-quiz.webp`, title, subtitle, quizTextWithAnswers(), 'webp'),
    },
    {
      id: 'txt-full',
      label: 'Quiz + Answers',
      ext: '.txt',
      onSelect: () => downloadTextFile(`${baseName}-quiz.txt`, quizTextWithAnswers()),
    },
    {
      id: 'txt-key',
      label: 'Paper + Answer Key',
      ext: '.txt',
      onSelect: () =>
        downloadTextFile(`${baseName}-question-paper.txt`, formatQuizAsText(title, questions, false)),
    },
    {
      id: 'csv',
      label: 'MCQ Spreadsheet',
      ext: '.csv',
      onSelect: () =>
        downloadTextFile(`${baseName}-mcqs.csv`, formatQuizAsCsv(questions), 'text/csv;charset=utf-8'),
    },
    {
      id: 'json',
      label: 'Full Data Backup',
      ext: '.json',
      onSelect: () =>
        downloadTextFile(
          `${baseName}.json`,
          JSON.stringify({ title, questions }, null, 2),
          'application/json;charset=utf-8',
        ),
    },
  ];

  // Reset progression when a brand-new set is loaded or mode changes
  const firstQuestionKey = questions[0]?.q ?? '';
  useEffect(() => {
    setIndex(0);
    setSelectedOption(null);
    setRevealed(false);
    setScore(0);
    setMissedIndices([]);
    setReviewQueue(null);
    setReviewPos(0);
  }, [firstQuestionKey, mode]);

  const activeListLength = reviewQueue ? reviewQueue.length : questions.length;
  const activePos = reviewQueue ? reviewPos : index;
  const isFinished = activeListLength > 0 && activePos >= activeListLength;
  const currentQuestionIndex = reviewQueue
    ? reviewQueue[reviewPos] ?? 0
    : index;
  const current = !isFinished ? questions[currentQuestionIndex] : undefined;

  useEffect(() => {
    if (isFinished && mode === 'quiz' && !reviewQueue && onScoreComplete) {
      onScoreComplete(score, questions.length);
    }
  }, [isFinished, mode, reviewQueue, score, questions.length, onScoreComplete]);

  function selectAnswer(optionIndex: number) {
    if (!current || selectedOption !== null) return;
    setSelectedOption(optionIndex);
    if (optionIndex === current.answer) {
      setScore((prev) => prev + 1);
    } else if (!reviewQueue) {
      setMissedIndices((prev) =>
        prev.includes(currentQuestionIndex) ? prev : [...prev, currentQuestionIndex],
      );
    }
  }

  function handleNext() {
    setSelectedOption(null);
    setRevealed(false);
    if (reviewQueue) {
      setReviewPos((prev) => prev + 1);
    } else {
      setIndex((prev) => prev + 1);
    }
  }

  function handlePrevious() {
    if (activePos <= 0) return;
    setSelectedOption(null);
    setRevealed(false);
    if (reviewQueue) {
      setReviewPos((prev) => prev - 1);
    } else {
      setIndex((prev) => prev - 1);
    }
  }

  function handleRestart() {
    setIndex(0);
    setSelectedOption(null);
    setRevealed(false);
    setScore(0);
    setMissedIndices([]);
    setReviewQueue(null);
    setReviewPos(0);
  }

  function handleReviewMissed() {
    if (missedIndices.length === 0) return;
    setReviewQueue(missedIndices);
    setReviewPos(0);
    setSelectedOption(null);
    setRevealed(false);
    setScore(0);
  }

  // Keyboard shortcuts for smooth studying (ignored while typing in inputs/textareas)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!current) return;

      if (mode === 'quiz') {
        if (selectedOption === null) {
          const num = Number(event.key);
          if (num >= 1 && num <= current.options.length) {
            event.preventDefault();
            selectAnswer(num - 1);
          }
        } else if (event.key === 'Enter' || event.key === 'ArrowRight') {
          event.preventDefault();
          handleNext();
        }
      } else {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          if (!revealed) {
            setRevealed(true);
          } else {
            handleNext();
          }
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          handleNext();
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          handlePrevious();
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const progressPct =
    activeListLength > 0
      ? Math.min(100, Math.round(((isFinished ? activeListLength : activePos + 1) / activeListLength) * 100))
      : 0;

  return (
    <div className="flex h-full flex-col rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-7">
      {/* Stage toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
        <div
          className="inline-flex rounded-lg bg-[var(--card-subtle)] p-1"
          role="tablist"
          aria-label="Study mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'quiz'}
            onClick={() => onModeChange('quiz')}
            className={`min-h-9 rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'quiz'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Quiz
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cards'}
            onClick={() => onModeChange('cards')}
            className={`min-h-9 rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'cards'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Flashcards
          </button>
        </div>

        <div className="flex items-center gap-4 text-sm text-[var(--ink-muted)]">
          <button
            type="button"
            onClick={() => {
              onShuffle();
              handleRestart();
            }}
            disabled={generatingMore || questions.length < 2}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:cursor-default disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
            Shuffle
          </button>
          <button
            type="button"
            onClick={handleRestart}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Restart
          </button>
          <DownloadMenu
            options={downloadOptions}
            label="Download"
            variant="subtle"
            disabled={questions.length === 0}
          />
        </div>
      </div>

      {/* Progress metadata */}
      <div className="mt-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[var(--ink-muted)]">
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span>
              {reviewQueue ? 'Reviewing missed · ' : ''}
              {isFinished
                ? `Completed ${activeListLength} of ${activeListLength}`
                : `${mode === 'quiz' ? 'Question' : 'Card'} ${activePos + 1} of ${activeListLength}`}
            </span>
            {generatingMore && targetCount && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Writing more ({questions.length} of {targetCount} ready)
                </span>
              </>
            )}
          </div>
          {mode === 'quiz' && (
            <span className="tabular-nums">
              Score: {score} of {activeListLength}
            </span>
          )}
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--card-subtle)]">
          <div
            className="h-full rounded-full bg-[var(--gold)] transition-transform duration-300 ease-out origin-left"
            style={{ transform: `scaleX(${progressPct / 100})` }}
          />
        </div>
      </div>

      {/* Main question or completion content */}
      {isFinished ? (
        <div className="my-auto flex flex-col items-start py-10">
          {mode === 'quiz' ? (
            <>
              <p className="text-sm font-medium text-[var(--ink-muted)] tabular-nums">
                {reviewQueue ? 'Missed question review' : 'Final score'} ·{' '}
                {Math.round((score / Math.max(1, activeListLength)) * 100)}%
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--ink)] tabular-nums sm:text-4xl">
                You scored {score} of {activeListLength}
              </h2>
              <p className="mt-3 max-w-md text-sm text-[var(--ink-muted)]">
                {score === activeListLength
                  ? 'Every answer matched your notes cleanly.'
                  : 'Revisit the questions you missed or switch to flashcards to lock in the details.'}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-[var(--ink-muted)] tabular-nums">
                {activeListLength} cards reviewed
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
                You’ve been through every card.
              </h2>
              <p className="mt-3 max-w-md text-sm text-[var(--ink-muted)]">
                Run through the deck again or switch to quiz mode to test yourself with multiple choice.
              </p>
            </>
          )}

          <div className="mt-7 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--acc)] px-5 py-2.5 text-sm font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Start again
            </button>

            {mode === 'quiz' && !reviewQueue && missedIndices.length > 0 && (
              <button
                type="button"
                onClick={handleReviewMissed}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--gold)] bg-[var(--card)] px-5 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--card-subtle)] whitespace-nowrap shrink-0"
              >
                Review missed ({missedIndices.length})
              </button>
            )}

            <button
              type="button"
              onClick={() => onModeChange(mode === 'quiz' ? 'cards' : 'quiz')}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--card)] px-5 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--card-subtle)] whitespace-nowrap shrink-0"
            >
              {mode === 'quiz' ? 'Study as flashcards' : 'Take as quiz'}
            </button>

            <DownloadMenu
              options={downloadOptions}
              label="Download"
              disabled={questions.length === 0}
            />
          </div>
        </div>
      ) : current ? (
        <div className="mt-6 flex flex-1 flex-col">
          <h2 className="text-xl font-semibold leading-snug text-[var(--ink)] sm:text-2xl">
            {current.q}
          </h2>

          {mode === 'quiz' ? (
            <div className="mt-6 space-y-3" role="group" aria-label="Answer options">
              {current.options.map((option, optionIdx) => {
                const answered = selectedOption !== null;
                const isCorrect = optionIdx === current.answer;
                const isPicked = optionIdx === selectedOption;

                let stateClasses =
                  'border-[var(--line)] bg-[var(--card)] text-[var(--ink)] hover:border-[var(--gold)] hover:bg-[var(--card-subtle)]';
                if (answered) {
                  if (isCorrect) {
                    stateClasses =
                      'border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)]';
                  } else if (isPicked) {
                    stateClasses =
                      'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]';
                  } else {
                    stateClasses =
                      'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] opacity-70';
                  }
                }

                return (
                  <button
                    key={`${currentQuestionIndex}-${optionIdx}`}
                    type="button"
                    disabled={answered}
                    onClick={() => selectAnswer(optionIdx)}
                    className={`flex min-h-12 w-full items-start justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors sm:text-[15px] disabled:cursor-default ${stateClasses}`}
                  >
                    <span className="flex items-start gap-3">
                      <span className="mt-0.5 font-semibold tabular-nums opacity-75">
                        {OPTION_LETTERS[optionIdx] ?? optionIdx + 1}.
                      </span>
                      <span>
                        {option}
                        {answered && isCorrect && (
                          <span className="ml-2 font-semibold">(correct)</span>
                        )}
                        {answered && isPicked && !isCorrect && (
                          <span className="ml-2 font-semibold">(your choice)</span>
                        )}
                      </span>
                    </span>

                    {answered && isCorrect && (
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    {answered && isPicked && !isCorrect && (
                      <XCircle
                        className="mt-0.5 h-5 w-5 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-6 flex flex-1 flex-col">
              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="flex min-h-40 w-full flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--gold)] bg-[var(--card-subtle)] p-6 text-center transition-colors hover:bg-[var(--gold-soft)]"
                >
                  <Eye className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
                  <span className="text-base font-semibold text-[var(--ink)]">
                    Show answer
                  </span>
                  <span className="text-xs text-[var(--ink-muted)]">
                    Click or press Space to reveal
                  </span>
                </button>
              ) : (
                <div className="rounded-xl border border-[var(--ok-border)] bg-[var(--ok)] p-5 text-[var(--ok-ink)]">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Answer</span>
                  </div>
                  <p className="mt-2 text-lg font-semibold leading-snug">
                    {current.options[current.answer]}
                  </p>
                  {current.why && (
                    <p className="mt-3 text-sm leading-relaxed opacity-90">
                      {current.why}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Quiz explanation panel */}
          {mode === 'quiz' && selectedOption !== null && current.why && (
            <div className="mt-5 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-4">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">
                Why this is correct
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink)]">
                {current.why}
              </p>
            </div>
          )}

          {/* Bottom navigation controls */}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-6">
            <div className="text-xs text-[var(--ink-muted)]">
              {mode === 'quiz'
                ? 'Press 1–4 to answer, Enter for next'
                : 'Press Space to flip, arrows to move'}
            </div>

            <div className="flex items-center gap-2">
              {mode === 'cards' && (
                <button
                  type="button"
                  onClick={handlePrevious}
                  disabled={activePos === 0}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--card-subtle)] disabled:cursor-default disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </button>
              )}

              {(mode === 'cards' || selectedOption !== null) && (
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--acc)] px-5 py-2 text-sm font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
                >
                  {activePos + 1 >= activeListLength ? 'Finish' : 'Next'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
