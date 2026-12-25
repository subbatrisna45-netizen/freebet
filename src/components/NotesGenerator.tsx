import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Check,
  Copy,
  FileText,
  Square,
  Trash2,
} from 'lucide-react';
import { DownloadMenu } from './DownloadMenu';
import {
  downloadDocumentAsImage,
  downloadPdf,
  downloadTextFile,
  formatNotesAsText,
  slugifyFilename,
} from '../utils/download';
import type { AiQualityMode, BillingStatus, SavedNoteDoc } from '../types';

interface NotesGeneratorProps {
  quality: AiQualityMode;
  savedNotes: SavedNoteDoc[];
  onSaveNote: (doc: SavedNoteDoc) => void;
  onDeleteNote: (id: string) => void;
  onUseForQuiz: (content: string) => void;
  onUpgradeRequired?: (billing?: BillingStatus) => void;
}

const LEVELS = [
  'Quick Exam Revision',
  'School',
  'College',
  'Beginner',
];

const LANGUAGES = [
  'English',
  'Hindi',
  'Hinglish',
  'Spanish',
  'French',
  'German',
];

const STARTER_TOPICS = [
  'Photosynthesis',
  'Newton’s Laws of Motion',
  'Indian Constitution',
  'DNA and Genetics',
  'World War II',
  'Python Basics',
];

export function NotesGenerator({
  quality,
  savedNotes,
  onSaveNote,
  onDeleteNote,
  onUseForQuiz,
  onUpgradeRequired,
}: NotesGeneratorProps) {
  const [topic, setTopic] = useState('');
  const [level, setLevel] = useState('Quick Exam Revision');
  const [language, setLanguage] = useState('English');
  const [content, setContent] = useState('');
  const [activeTitle, setActiveTitle] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState('');

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function generateNotes(targetTopic?: string) {
    const cleanTopic = (targetTopic ?? topic).trim();
    if (cleanTopic.length < 2) {
      setError('Enter a topic to write study notes for.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setTopic(cleanTopic);
    setActiveTitle(cleanTopic);
    setContent('');
    setError('');
    setCopied(false);
    setSavedNotice(false);
    setGenerating(true);

    try {
      const response = await fetch('/api/notes/generate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        signal: controller.signal,
        body: JSON.stringify({
          topic: cleanTopic,
          level,
          language,
          quality,
        }),
      });

      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
          billing?: BillingStatus;
        };
        if (response.status === 402 && data.code === 'TRIAL_ENDED') {
          onUpgradeRequired?.(data.billing);
        }
        setError(data.error || 'Could not write notes right now. Please try again.');
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const event = JSON.parse(jsonStr) as {
              text?: string;
              error?: string;
              done?: boolean;
            };
            if (event.error) {
              setError(event.error);
              break;
            }
            if (event.text) {
              accumulated += event.text;
              setContent(accumulated);
            }
          } catch {
            // Skip malformed SSE chunk
          }
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Could not write notes right now. Please try again.',
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setGenerating(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setGenerating(false);
  }

  async function handleCopy() {
    if (!content.trim()) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy to clipboard.');
    }
  }

  function handleSave() {
    if (!content.trim()) return;
    const doc: SavedNoteDoc = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: activeTitle || topic || 'Study notes',
      content: content.trim(),
      level,
      language,
      createdAt: Date.now(),
    };
    onSaveNote(doc);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  }

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      {/* Left column: Topic controls & saved notes */}
      <section className="space-y-5 lg:col-span-5" aria-label="Generate study notes">
        <div className="border-b-2 border-[var(--gold)] pb-3">
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
            Study notes library
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            Get clear, exam-ready notes on any topic in seconds, then turn them into a quiz.
          </p>
        </div>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            generateNotes();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="notes-topic" className="text-xs font-semibold text-[var(--ink)]">
              Topic
            </label>
            <input
              id="notes-topic"
              type="text"
              value={topic}
              disabled={generating}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g., Photosynthesis, Python loops, French Revolution"
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 transition-colors focus:border-[var(--gold)] focus:outline-none disabled:opacity-70"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <select
              aria-label="Study level"
              value={level}
              disabled={generating}
              onChange={(e) => setLevel(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {LEVELS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>

            <select
              aria-label="Notes language"
              value={language}
              disabled={generating}
              onChange={(e) => setLanguage(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {LANGUAGES.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="submit"
              disabled={generating}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl bg-[var(--acc)] px-5 py-3 text-base font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:cursor-default disabled:opacity-80 whitespace-nowrap shrink-0"
            >
              {generating ? 'Writing notes…' : 'Write study notes'}
            </button>
            {generating && (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-3 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Stop
              </button>
            )}
          </div>
        </form>

        {error && (
          <p role="status" className="text-sm font-medium text-[var(--no-ink)]">
            {error}
          </p>
        )}

        {/* Quick starter topics */}
        <div className="space-y-2 border-t border-[var(--line)] pt-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">
            Popular topics
          </p>
          <div className="flex flex-wrap gap-2">
            {STARTER_TOPICS.map((item) => (
              <button
                key={item}
                type="button"
                disabled={generating}
                onClick={() => generateNotes(item)}
                className="min-h-9 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] hover:bg-[var(--card-subtle)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {/* Saved notes list */}
        {savedNotes.length > 0 && (
          <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
            <p className="text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
              Saved notes ({savedNotes.length})
            </p>
            <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
              {savedNotes.map((doc) => (
                <li
                  key={doc.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTitle(doc.title);
                      setTopic(doc.title);
                      setContent(doc.content);
                      setLevel(doc.level);
                      setLanguage(doc.language);
                      setError('');
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-semibold text-[var(--ink)] hover:text-[var(--gold)]">
                      {doc.title}
                    </p>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {doc.level} · {doc.language}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <DownloadMenu
                      label="Export"
                      variant="subtle"
                      options={(() => {
                        const base = slugifyFilename(doc.title, 'study-notes');
                        const meta = `${doc.level} · ${doc.language}`;
                        const formatted = () => formatNotesAsText(doc.title, doc.content, meta);
                        return [
                          {
                            id: 'pdf',
                            label: 'Document (PDF)',
                            ext: '.pdf',
                            onSelect: () => downloadPdf(`${base}.pdf`, doc.title, meta, doc.content),
                          },
                          {
                            id: 'png',
                            label: 'Photo (PNG)',
                            ext: '.png',
                            onSelect: () => downloadDocumentAsImage(`${base}.png`, doc.title, meta, doc.content, 'png'),
                          },
                          {
                            id: 'jpg',
                            label: 'Photo (JPG)',
                            ext: '.jpg',
                            onSelect: () => downloadDocumentAsImage(`${base}.jpg`, doc.title, meta, doc.content, 'jpg'),
                          },
                          {
                            id: 'webp',
                            label: 'Photo (WebP)',
                            ext: '.webp',
                            onSelect: () => downloadDocumentAsImage(`${base}.webp`, doc.title, meta, doc.content, 'webp'),
                          },
                          {
                            id: 'txt',
                            label: 'Plain Text',
                            ext: '.txt',
                            onSelect: () => downloadTextFile(`${base}.txt`, formatted()),
                          },
                        ];
                      })()}
                    />
                    <button
                      type="button"
                      onClick={() => onDeleteNote(doc.id)}
                      aria-label={`Delete ${doc.title}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--no)] hover:text-[var(--no-ink)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Right column: Live streaming notes sheet */}
      <section className="lg:col-span-7" aria-label="Study notes output">
        <div className="flex min-h-[28rem] flex-col rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-7">
          {content ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div className="min-w-0">
                  <h2 className="truncate text-2xl font-semibold text-[var(--ink)]">
                    {activeTitle || 'Study notes'}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    {level} · {language}
                    {generating ? ' · Writing…' : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleCopy}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {copied ? 'Copied' : 'Copy'}
                  </button>

                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleSave}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                    {savedNotice ? 'Saved' : 'Save'}
                  </button>

                  <DownloadMenu
                    label="Download"
                    disabled={generating}
                    options={(() => {
                      const docTitle = activeTitle || topic || 'Study notes';
                      const base = slugifyFilename(docTitle, 'study-notes');
                      const meta = `${level} · ${language}`;
                      return [
                        {
                          id: 'pdf',
                          label: 'Document (PDF)',
                          ext: '.pdf',
                          onSelect: () => downloadPdf(`${base}.pdf`, docTitle, meta, content),
                        },
                        {
                          id: 'png',
                          label: 'Photo (PNG)',
                          ext: '.png',
                          onSelect: () => downloadDocumentAsImage(`${base}.png`, docTitle, meta, content, 'png'),
                        },
                        {
                          id: 'jpg',
                          label: 'Photo (JPG)',
                          ext: '.jpg',
                          onSelect: () => downloadDocumentAsImage(`${base}.jpg`, docTitle, meta, content, 'jpg'),
                        },
                        {
                          id: 'webp',
                          label: 'Photo (WebP)',
                          ext: '.webp',
                          onSelect: () => downloadDocumentAsImage(`${base}.webp`, docTitle, meta, content, 'webp'),
                        },
                        {
                          id: 'txt',
                          label: 'Plain Text',
                          ext: '.txt',
                          onSelect: () => downloadTextFile(`${base}.txt`, formatNotesAsText(docTitle, content, meta)),
                        },
                      ];
                    })()}
                  />

                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => onUseForQuiz(content)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--acc)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Turn into Quiz
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-5 flex-1 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--ink)]">
                {content}
              </div>
            </>
          ) : (
            <div className="my-auto flex flex-col items-start py-8">
              <FileText
                className="h-7 w-7 text-[var(--gold)]"
                aria-hidden="true"
              />
              <h2 className="mt-4 text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
                {generating
                  ? 'Drafting your study notes…'
                  : 'Your notes will appear here'}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--ink-muted)]">
                Pick any topic on the left—or tap a popular topic—to get structured summaries, definitions, examples, and revision bullets in English, Hindi, Hinglish, or other languages.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
