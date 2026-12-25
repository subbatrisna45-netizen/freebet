import { BookOpen, Trash2 } from 'lucide-react';
import { DownloadMenu, type DownloadOption } from './DownloadMenu';
import {
  downloadDocumentAsImage,
  downloadPdf,
  downloadTextFile,
  formatQuizAsCsv,
  formatQuizAsText,
  slugifyFilename,
} from '../utils/download';
import type { SavedQuizSet, StudyMode } from '../types';

interface SavedSetsViewProps {
  sets: SavedQuizSet[];
  onOpen: (set: SavedQuizSet, mode: StudyMode) => void;
  onDelete: (id: string) => void;
  onGoToWorkspace: () => void;
}

function formatDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function SavedSetsView({
  sets,
  onOpen,
  onDelete,
  onGoToWorkspace,
}: SavedSetsViewProps) {
  if (sets.length === 0) {
    return (
      <section className="rounded-2xl border border-[var(--line)] bg-[var(--card)] px-6 py-14 text-center">
        <BookOpen
          className="mx-auto h-7 w-7 text-[var(--gold)]"
          aria-hidden="true"
        />
        <h2 className="mt-4 text-2xl font-semibold text-[var(--ink)]">
          No saved question sets yet
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--ink-muted)]">
          Each quiz you generate is saved locally on this device so you can come back and study it again later.
        </p>
        <button
          type="button"
          onClick={onGoToWorkspace}
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--acc)] px-5 py-2.5 text-sm font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
        >
          Make questions
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-3">
        <div>
          <h2 className="text-2xl font-semibold text-[var(--ink)]">
            Saved sets
          </h2>
          <p className="text-xs text-[var(--ink-muted)] tabular-nums">
            {sets.length} saved on this device
          </p>
        </div>

        <DownloadMenu
          label="Download all"
          options={[
            {
              id: 'all-pdf',
              label: 'All Sets (PDF)',
              ext: '.pdf',
              onSelect: () => {
                const bundle = sets
                  .map((s) => formatQuizAsText(s.title, s.questions, true))
                  .join('\n\n' + '='.repeat(56) + '\n\n');
                downloadPdf(
                  'all-saved-quizzes.pdf',
                  'Saved Practice Sets',
                  `${sets.length} sets · ${new Date().toLocaleDateString()}`,
                  bundle,
                );
              },
            },
            {
              id: 'all-txt',
              label: 'All Sets (Text)',
              ext: '.txt',
              onSelect: () => {
                const bundle = sets
                  .map((s) => formatQuizAsText(s.title, s.questions, true))
                  .join('\n\n' + '#'.repeat(56) + '\n\n');
                downloadTextFile('all-saved-quizzes.txt', bundle);
              },
            },
            {
              id: 'all-json',
              label: 'All Sets Backup',
              ext: '.json',
              onSelect: () =>
                downloadTextFile(
                  'all-saved-quizzes.json',
                  JSON.stringify(sets, null, 2),
                  'application/json;charset=utf-8',
                ),
            },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {sets.map((set) => (
          <article
            key={set.id}
            className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5"
          >
            <div>
              <h3 className="line-clamp-2 text-lg font-semibold leading-snug text-[var(--ink)]">
                {set.title}
              </h3>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                <span>{set.questions.length} questions</span>
                {set.photoCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {set.photoCount} {set.photoCount === 1 ? 'photo' : 'photos'}
                    </span>
                  </>
                )}
                {typeof set.bestScore === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Best: {set.bestScore}/{set.questions.length}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{formatDate(set.createdAt)}</span>
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onOpen(set, 'quiz')}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--acc)] px-4 py-2 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
                >
                  Open quiz
                </button>
                <button
                  type="button"
                  onClick={() => onOpen(set, 'cards')}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--card)] px-4 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--card-subtle)] whitespace-nowrap shrink-0"
                >
                  Flashcards
                </button>
                <DownloadMenu
                  label="Download"
                  options={(() => {
                    const base = slugifyFilename(set.title, 'quiz');
                    const subtitle = `${set.questions.length} questions · ${new Date(set.createdAt).toLocaleDateString()}`;
                    const fullText = () => formatQuizAsText(set.title, set.questions, true);
                    const opts: DownloadOption[] = [
                      {
                        id: 'pdf',
                        label: 'Quiz + Answers (PDF)',
                        ext: '.pdf',
                        onSelect: () => downloadPdf(`${base}-quiz.pdf`, set.title, subtitle, fullText()),
                      },
                      {
                        id: 'png',
                        label: 'Photo (PNG)',
                        ext: '.png',
                        onSelect: () =>
                          downloadDocumentAsImage(`${base}-quiz.png`, set.title, subtitle, fullText(), 'png'),
                      },
                      {
                        id: 'jpg',
                        label: 'Photo (JPG)',
                        ext: '.jpg',
                        onSelect: () =>
                          downloadDocumentAsImage(`${base}-quiz.jpg`, set.title, subtitle, fullText(), 'jpg'),
                      },
                      {
                        id: 'webp',
                        label: 'Photo (WebP)',
                        ext: '.webp',
                        onSelect: () =>
                          downloadDocumentAsImage(`${base}-quiz.webp`, set.title, subtitle, fullText(), 'webp'),
                      },
                      {
                        id: 'txt',
                        label: 'Quiz + Answers',
                        ext: '.txt',
                        onSelect: () => downloadTextFile(`${base}.txt`, fullText()),
                      },
                      {
                        id: 'txt-key',
                        label: 'Paper + Answer Key',
                        ext: '.txt',
                        onSelect: () =>
                          downloadTextFile(`${base}-paper.txt`, formatQuizAsText(set.title, set.questions, false)),
                      },
                      {
                        id: 'csv',
                        label: 'MCQ Spreadsheet',
                        ext: '.csv',
                        onSelect: () =>
                          downloadTextFile(`${base}-mcqs.csv`, formatQuizAsCsv(set.questions), 'text/csv;charset=utf-8'),
                      },
                      {
                        id: 'json',
                        label: 'Full Data Backup',
                        ext: '.json',
                        onSelect: () =>
                          downloadTextFile(
                            `${base}.json`,
                            JSON.stringify(set, null, 2),
                            'application/json;charset=utf-8',
                          ),
                      },
                    ];
                    return opts;
                  })()}
                />
              </div>

              <button
                type="button"
                onClick={() => onDelete(set.id)}
                aria-label={`Delete ${set.title}`}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--no)] hover:text-[var(--no-ink)]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
