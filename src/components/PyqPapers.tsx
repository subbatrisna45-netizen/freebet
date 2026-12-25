import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileSearch,
  Layers,
  ListChecks,
  Printer,
  Search,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { EXAM_FAMILIES, TOTAL_SUBJECT_COUNT } from '../data/mockCatalog';
import { BUILT_IN_PYQ_LIBRARY } from '../data/pyqLibrary';
import { DownloadMenu, type DownloadOption } from './DownloadMenu';
import { APP_LANGUAGES } from './SettingsModal';
import {
  downloadDocumentAsImage,
  downloadPdf,
  downloadTextFile,
  formatPyqAsText,
  formatPyqQuestionsAsText,
  formatQuizAsCsv,
  slugifyFilename,
} from '../utils/download';
import {
  buildPaperContentFromQuestions,
  downloadPyqMasterPdf,
  getUploadedPdfBlob,
  parsePyqCsvIntoQuestions,
  parsePyqJsonImport,
  parsePyqTextIntoQuestions,
  saveUploadedPdfBlob,
} from '../utils/pyqFileStore';
import { stemHash } from '../utils/questionUniqueness';
import type {
  AiQualityMode,
  AppSettings,
  PyqPaperDoc,
  PyqSource,
  QuizQuestion,
} from '../types';

interface PyqPapersProps {
  quality: AiQualityMode;
  settings?: AppSettings;
  savedPapers: PyqPaperDoc[];
  onSavePaper: (paper: PyqPaperDoc) => void;
  onSavePapersBulk?: (papers: PyqPaperDoc[]) => void;
  onDeletePaper: (id: string) => void;
  onPracticeQuestions: (questions: QuizQuestion[], title: string) => void;
}

const EXTRA_BOARD_EXAMS = [
  'CBSE Class 12',
  'CBSE Class 10',
  'ICSE / ISC Board',
  'University Exam',
];

const ALL_EXAM_OPTIONS = [
  ...EXAM_FAMILIES.map((e) => e.name),
  ...EXTRA_BOARD_EXAMS,
];

const QUICK_PRESETS: Array<{ label: string; exam: string; subject: string; count?: number }> = [
  { label: 'CUET PG Geography', exam: 'CUET PG', subject: 'Geography (HUQP08)', count: 25 },
  { label: 'CUET PG Pol. Sci', exam: 'CUET PG', subject: 'Political Science (HUQP18)', count: 25 },
  { label: 'CUET PG Economics', exam: 'CUET PG', subject: 'Economics (COQP10)', count: 25 },
  { label: 'CUET UG General', exam: 'CUET UG', subject: 'General Test', count: 25 },
  { label: 'NEET UG PCB', exam: 'NEET UG', subject: 'Full PCB Mock', count: 25 },
  { label: 'JEE Main PCM', exam: 'JEE Main', subject: 'Full PCM Mock (75Q Pattern)', count: 25 },
  { label: 'UPSC GS-1', exam: 'UPSC CSE Prelims', subject: 'GS Paper 1 Full (100Q)', count: 25 },
  { label: 'SSC CGL Tier-1', exam: 'SSC CGL / CHSL / CPO / MTS', subject: 'SSC CGL Tier-1 Full (100Q)', count: 25 },
  { label: 'UGC NET Geography', exam: 'UGC NET / JRF', subject: 'Paper 2 — Geography', count: 25 },
  { label: 'GATE CS & IT', exam: 'GATE', subject: 'CS & IT', count: 20 },
  { label: 'IBPS / SBI PO', exam: 'IBPS / SBI PO, Clerk & RBI', subject: 'IBPS / SBI PO Full (100Q)', count: 25 },
  { label: 'CBSE Class 12', exam: 'CBSE Class 12', subject: '', count: 20 },
];

const YEARS = [
  'All Years (2015–2025)',
  'Recent Years (2021–2025)',
  '2025',
  '2024',
  '2023',
  '2022',
  '2021',
  '2020',
  '2019',
  '2018',
  '2017',
  '2016',
  '2015',
];

const SHIFTS = [
  'All Shifts',
  'Morning Shift (Shift 1)',
  'Afternoon / Evening Shift (Shift 2)',
  'Paper 1',
  'Paper 2',
  'Tier-1',
  'Tier-2',
];

const PAPER_TYPES = [
  'Solved MCQ Paper',
  'Most Repeated Questions',
  'Full Exam Pattern Set',
  'Hardest Trend Questions',
];

const QUESTION_COUNTS = [10, 15, 20, 25, 30, 50, 75, 100];
const LETTERS = ['A', 'B', 'C', 'D'];

export function PyqPapers({
  quality,
  settings,
  savedPapers,
  onSavePaper,
  onSavePapersBulk,
  onDeletePaper,
  onPracticeQuestions,
}: PyqPapersProps) {
  const [exam, setExam] = useState('CUET PG');
  const [subject, setSubject] = useState('Geography (HUQP08)');
  const [year, setYear] = useState('All Years (2015–2025)');
  const [shift, setShift] = useState('All Shifts');
  const [paperType, setPaperType] = useState('Solved MCQ Paper');
  const [language, setLanguage] = useState(settings?.language || 'English');
  const [count, setCount] = useState<number>(25);

  const [activePaper, setActivePaper] = useState<PyqPaperDoc | null>(null);
  const [viewMode, setViewMode] = useState<'sheet' | 'interactive'>('sheet');
  const [interactivePicks, setInteractivePicks] = useState<Record<number, number>>({});
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [hideAnswers, setHideAnswers] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [libraryFilter, setLibraryFilter] = useState('');
  const [savedFilter, setSavedFilter] = useState('');
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState('');
  const [error, setError] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (settings?.language) setLanguage(settings.language);
  }, [settings?.language]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let activeUrl = '';
    let cancelled = false;

    if (activePaper?.hasUploadedFile) {
      getUploadedPdfBlob(activePaper.id)
        .then((blob) => {
          if (cancelled) return;
          if (blob) {
            activeUrl = URL.createObjectURL(blob);
            setUploadedPreviewUrl(activeUrl);
          } else {
            setUploadedPreviewUrl('');
          }
        })
        .catch(() => {
          if (!cancelled) setUploadedPreviewUrl('');
        });
    } else {
      setUploadedPreviewUrl('');
    }

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [activePaper?.id, activePaper?.hasUploadedFile]);

  const matchedFamily = useMemo(() => {
    const clean = exam.trim().toLowerCase();
    return EXAM_FAMILIES.find(
      (f) => f.name.toLowerCase() === clean || f.shortName.toLowerCase() === clean,
    );
  }, [exam]);

  const subjectSuggestions = useMemo(() => {
    if (!matchedFamily) return [];
    return matchedFamily.subjects.map((s) => s.name);
  }, [matchedFamily]);

  const filteredLibraryPapers = useMemo(() => {
    const q = libraryFilter.trim().toLowerCase();
    if (!q) return BUILT_IN_PYQ_LIBRARY;
    return BUILT_IN_PYQ_LIBRARY.filter((p) =>
      `${p.title} ${p.exam} ${p.subject} ${p.year}`.toLowerCase().includes(q),
    );
  }, [libraryFilter]);

  const filteredSavedPapers = useMemo(() => {
    const q = savedFilter.trim().toLowerCase();
    if (!q) return savedPapers;
    return savedPapers.filter((p) =>
      `${p.title} ${p.exam} ${p.subject} ${p.year} ${p.paperType}`.toLowerCase().includes(q),
    );
  }, [savedPapers, savedFilter]);

  const allCombinedPapers = useMemo(() => {
    const seen = new Set<string>();
    const out: PyqPaperDoc[] = [];
    for (const p of [...savedPapers, ...BUILT_IN_PYQ_LIBRARY]) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
    return out;
  }, [savedPapers]);

  async function generatePaper(override?: { exam?: string; subject?: string; count?: number }) {
    const cleanExam = (override?.exam ?? exam).trim();
    const cleanSubject = (override?.subject !== undefined ? override.subject : subject).trim();
    const desired = override?.count ?? count;

    if (cleanExam.length < 2) {
      setError('Choose or enter an exam name.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setExam(cleanExam);
    if (override?.subject !== undefined) setSubject(cleanSubject);
    if (override?.count !== undefined) setCount(desired);
    setError('');
    setCopied(false);
    setSavedNotice(false);
    setInteractivePicks({});
    setRevealedIds({});
    setLoading(true);
    setProgressText(`Searching & compiling ${desired} authentic PYQs for ${cleanExam}…`);

    const fam = EXAM_FAMILIES.find(
      (f) =>
        f.name.toLowerCase() === cleanExam.toLowerCase() ||
        f.shortName.toLowerCase() === cleanExam.toLowerCase(),
    );
    const subObj = fam?.subjects.find((s) => s.name.toLowerCase() === cleanSubject.toLowerCase());
    const topicPool =
      subObj?.focusTopics && subObj.focusTopics.length > 0
        ? subObj.focusTopics
        : [cleanSubject || 'Core Syllabus'];

    const batchSize = desired <= 25 ? desired : 20;
    const totalBatches = Math.ceil(desired / batchSize);

    const callBatch = async (bIdx: number, need: number, excludeList: string[]) => {
      const shardTopic = topicPool[bIdx % topicPool.length];
      const response = await fetch('/api/pyq/generate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        signal: controller.signal,
        body: JSON.stringify({
          exam: cleanExam,
          subject: cleanSubject,
          year,
          shift,
          paperType,
          language,
          count: Math.min(25, need),
          batchIndex: bIdx,
          shardTopic,
          excludeQuestions: excludeList,
          quality,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        title?: string;
        content?: string;
        questions?: QuizQuestion[];
        sources?: PyqSource[];
        error?: string;
      };
      if (!response.ok || !data.content) {
        throw new Error(data.error || 'Could not compile that paper right now. Please try again.');
      }
      return data;
    };

    try {
      const firstNeed = Math.min(batchSize, desired);
      const first = await callBatch(0, firstNeed, []);
      if (controller.signal.aborted) return;

      const seenHashes = new Set<string>();
      const allQuestions: QuizQuestion[] = [];
      const contentChunks: string[] = [first.content ?? ''];
      const sourceMap = new Map<string, PyqSource>();
      for (const s of first.sources ?? []) {
        if (s?.url) sourceMap.set(s.url, s);
      }

      const pushQuestions = (qs: QuizQuestion[]) => {
        for (const q of qs) {
          if (!q || typeof q.q !== 'string') continue;
          const h = stemHash(q.q);
          if (seenHashes.has(h)) continue;
          seenHashes.add(h);
          allQuestions.push(q);
        }
      };
      pushQuestions(Array.isArray(first.questions) ? first.questions : []);

      const paperBase: PyqPaperDoc = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        exam: cleanExam,
        subject: cleanSubject || 'Mixed Core Subjects',
        year: shift !== 'All Shifts' ? `${year} · ${shift}` : year,
        paperType,
        language,
        title:
          first.title ||
          `${cleanExam} — ${cleanSubject || 'Full Syllabus'} (${year}${shift !== 'All Shifts' ? ` · ${shift}` : ''})`,
        content: contentChunks.join('\n\n'),
        questions: [...allQuestions],
        sources: Array.from(sourceMap.values()),
        createdAt: Date.now(),
      };
      setActivePaper(paperBase);
      setHideAnswers(false);

      if (totalBatches > 1) {
        const excludeSnap = allQuestions.map((q) => q.q.slice(0, 140));
        for (let b = 1; b < totalBatches; b++) {
          if (controller.signal.aborted) break;
          setProgressText(`Compiled ${allQuestions.length} of ~${desired} questions — loading part ${b + 1} of ${totalBatches}…`);
          const need = Math.min(batchSize, desired - b * batchSize);
          try {
            const next = await callBatch(b, need, excludeSnap.slice(-60));
            if (controller.signal.aborted) break;
            if (next.content) contentChunks.push(next.content);
            pushQuestions(Array.isArray(next.questions) ? next.questions : []);
            for (const q of next.questions ?? []) {
              if (q?.q) excludeSnap.push(q.q.slice(0, 140));
            }
            setActivePaper({
              ...paperBase,
              content: contentChunks.join('\n\n'),
              questions: [...allQuestions],
              sources: Array.from(sourceMap.values()),
            });
          } catch {
            break;
          }
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Network error while compiling the paper. Please try again.',
        );
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
      setProgressText('');
    }
  }

  function formatDisplayText(text: string): string {
    if (!hideAnswers) return text;
    return formatDisplayTextForced(text);
  }

  async function handleCopy() {
    if (!activePaper) return;
    try {
      await navigator.clipboard.writeText(formatDisplayText(activePaper.content));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy to clipboard.');
    }
  }

  function handleSave() {
    if (!activePaper) return;
    onSavePaper(activePaper);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  }

  function getPaperExportBody(paper: PyqPaperDoc, stripAnswers: boolean): string {
    const raw = (paper.content || '').trim();
    if (raw) {
      return stripAnswers ? formatDisplayTextForced(raw) : raw;
    }
    if (paper.questions.length > 0) {
      return formatPyqQuestionsAsText(paper.questions, !stripAnswers);
    }
    return '';
  }

  function formatDisplayTextForced(text: string): string {
    return text
      .split(/\r?\n/)
      .filter((line) => !/^\s*(?:Answer|Ans|Correct(?:\s+Answer)?|Explanation|Solution|Reason|Why|उत्तर|व्याख्या)\s*[:\-]/i.test(line))
      .join('\n');
  }

  function flashNotice(msg: string) {
    setDownloadNotice(msg);
    setTimeout(() => setDownloadNotice(''), 4500);
  }

  function openPaper(paper: PyqPaperDoc) {
    setActivePaper(paper);
    setHideAnswers(false);
    setInteractivePicks({});
    setRevealedIds({});
    setViewMode('sheet');
    setError('');
  }

  function handleSaveAllBuiltIn() {
    setError('');
    if (onSavePapersBulk) {
      onSavePapersBulk(BUILT_IN_PYQ_LIBRARY);
    } else {
      BUILT_IN_PYQ_LIBRARY.forEach((p) => onSavePaper(p));
    }
    flashNotice(`Added all ${BUILT_IN_PYQ_LIBRARY.length} built-in PYQ papers to your Saved library.`);
  }

  function handleDownloadAllPdf() {
    setError('');
    try {
      const res = downloadPyqMasterPdf(
        allCombinedPapers,
        'All PYQ Solved Papers — Master Compendium',
      );
      flashNotice(`Downloaded ${res.filename} (${res.count} papers, ${res.pages} pages).`);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? `Could not build compendium PDF: ${err.message}`
          : 'Could not bundle the PYQ papers into a PDF.',
      );
    }
  }

  function handleDownloadAllJson() {
    setError('');
    const exportable = allCombinedPapers.filter((p) => !p.hasUploadedFile || p.content || p.questions.length > 0);
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Notes to Quiz',
      totalPapers: exportable.length,
      papers: exportable,
    };
    downloadTextFile(
      'all-pyq-papers-backup.json',
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    );
    flashNotice(`Downloaded backup bundle (${exportable.length} papers). Re-upload anytime.`);
  }

  async function handleDownloadUploadedOriginal(paper: PyqPaperDoc) {
    setError('');
    try {
      const blob = await getUploadedPdfBlob(paper.id);
      if (!blob) {
        setError('Uploaded file could not be found in browser storage.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = paper.uploadedFileName || `${slugifyFilename(paper.title, 'pyq-paper')}.pdf`;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 150);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      flashNotice(`Downloaded ${a.download}.`);
    } catch {
      setError('Could not download the uploaded file.');
    }
  }

  async function handleUploadFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError('');
    setUploadingFiles(true);
    const imported: PyqPaperDoc[] = [];
    const files = Array.from(fileList);

    try {
      for (const file of files) {
        const lowerName = file.name.toLowerCase();
        const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded PYQ Paper';

        if (lowerName.endsWith('.json')) {
          const text = await file.text();
          const papers = parsePyqJsonImport(text);
          imported.push(...papers);
        } else if (lowerName.endsWith('.csv')) {
          const text = await file.text();
          const qs = parsePyqCsvIntoQuestions(text);
          if (qs.length > 0) {
            imported.push({
              id: `csv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              exam: exam.trim() || 'Uploaded Exam',
              subject: subject.trim() || baseTitle,
              year: year || 'Uploaded',
              paperType: 'Uploaded CSV Paper',
              language,
              title: baseTitle,
              content: buildPaperContentFromQuestions(
                { exam: exam.trim() || 'Uploaded Exam', subject: baseTitle, year: year || 'Uploaded', paperType: 'Uploaded CSV Paper', total: qs.length },
                qs,
              ),
              questions: qs,
              sources: [],
              createdAt: Date.now(),
            });
          }
        } else if (lowerName.endsWith('.txt')) {
          const text = await file.text();
          const qs = parsePyqTextIntoQuestions(text);
          if (text.trim()) {
            imported.push({
              id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              exam: exam.trim() || 'Uploaded Exam',
              subject: subject.trim() || baseTitle,
              year: year || 'Uploaded',
              paperType: 'Uploaded Text Paper',
              language,
              title: baseTitle,
              content: text.trim(),
              questions: qs,
              sources: [],
              createdAt: Date.now(),
            });
          }
        } else if (
          lowerName.endsWith('.pdf') ||
          file.type === 'application/pdf' ||
          file.type.startsWith('image/')
        ) {
          const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          await saveUploadedPdfBlob(id, file);
          imported.push({
            id,
            exam: exam.trim() || 'Uploaded Paper',
            subject: subject.trim() || baseTitle,
            year: year || 'Uploaded',
            paperType: file.type.startsWith('image/') ? 'Uploaded Photo Paper' : 'Uploaded PDF Paper',
            language,
            title: baseTitle,
            content: '',
            questions: [],
            sources: [],
            createdAt: Date.now(),
            hasUploadedFile: true,
            uploadedFileName: file.name,
            uploadedMimeType: file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'image/png'),
          });
        }
      }

      if (imported.length === 0) {
        setError('No readable PYQ papers found. Upload .pdf, .json, .txt, .csv, or photo files.');
        return;
      }

      if (onSavePapersBulk) {
        onSavePapersBulk(imported);
      } else {
        imported.forEach((p) => onSavePaper(p));
      }
      openPaper(imported[0]);
      flashNotice(`Uploaded ${imported.length} PYQ ${imported.length === 1 ? 'paper' : 'papers'} into your app library.`);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? `Upload failed: ${err.message}`
          : 'Could not import the selected file(s).',
      );
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleExportPdf(paper: PyqPaperDoc, stripAnswers = false) {
    setError('');
    if (paper.hasUploadedFile) {
      void handleDownloadUploadedOriginal(paper);
      return;
    }
    try {
      const base = slugifyFilename(paper.title, 'pyq-paper');
      const suffix = stripAnswers ? '-questions' : '';
      const meta = `${paper.paperType} · ${paper.language}${stripAnswers ? ' · Questions only' : ''}`;
      const body = getPaperExportBody(paper, stripAnswers);
      if (!body) {
        setError('This paper has no question text to export yet.');
        return;
      }
      const res = downloadPdf(`${base}${suffix}.pdf`, paper.title, meta, body);
      flashNotice(`Downloaded ${res.filename} (${res.pages} ${res.pages === 1 ? 'page' : 'pages'}).`);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? `PDF download failed: ${err.message}`
          : 'Could not generate the PDF. Try Print -> Save as PDF as an alternative.',
      );
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      {/* Left column: Full exam catalog controls & saved papers */}
      <section className="space-y-5 lg:col-span-5 print:hidden" aria-label="Previous year paper controls">
        <div className="border-b-2 border-[var(--gold)] pb-3">
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
            Previous year papers
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)] tabular-nums">
            Covers all {EXAM_FAMILIES.length} competitive exam families, {TOTAL_SUBJECT_COUNT}+ subjects (including CUET PG Geography), board exams, shifts from 2015–2025, and 10 to 100-question marathons.
          </p>
        </div>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            generatePaper();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="pyq-exam" className="text-xs font-semibold text-[var(--ink)]">
              Exam name (choose any or type custom)
            </label>
            <input
              id="pyq-exam"
              list="pyq-exam-list"
              type="text"
              value={exam}
              disabled={loading}
              onChange={(e) => {
                const nextExam = e.target.value;
                setExam(nextExam);
                const fam = EXAM_FAMILIES.find(
                  (f) => f.name.toLowerCase() === nextExam.trim().toLowerCase() || f.shortName.toLowerCase() === nextExam.trim().toLowerCase(),
                );
                if (fam && fam.subjects.length > 0) {
                  setSubject(fam.subjects[0].name);
                }
              }}
              placeholder="e.g., CUET PG, CUET UG, NEET UG, JEE Main, UPSC, SSC"
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 transition-colors focus:border-[var(--gold)] focus:outline-none disabled:opacity-70"
            />
            <datalist id="pyq-exam-list">
              {ALL_EXAM_OPTIONS.map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pyq-subject" className="text-xs font-semibold text-[var(--ink)]">
              Subject / paper code {subjectSuggestions.length > 0 ? `(${subjectSuggestions.length} available)` : '(optional)'}
            </label>
            {subjectSuggestions.length > 0 ? (
              <select
                id="pyq-subject"
                value={subjectSuggestions.includes(subject) ? subject : '__custom__'}
                disabled={loading}
                onChange={(e) => {
                  setSubject(e.target.value === '__custom__' ? '' : e.target.value);
                }}
                className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
              >
                {subjectSuggestions.map((subName) => (
                  <option key={subName} value={subName}>
                    {subName}
                  </option>
                ))}
                <option value="__custom__">All / Mixed Subjects</option>
              </select>
            ) : (
              <input
                id="pyq-subject"
                type="text"
                value={subject}
                disabled={loading}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Geography (HUQP08), Biology, Indian Polity"
                className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 transition-colors focus:border-[var(--gold)] focus:outline-none disabled:opacity-70"
              />
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <select
              aria-label="Exam year"
              value={year}
              disabled={loading}
              onChange={(e) => setYear(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <select
              aria-label="Exam shift or session"
              value={shift}
              disabled={loading}
              onChange={(e) => setShift(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {SHIFTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <select
              aria-label="Paper format"
              value={paperType}
              disabled={loading}
              onChange={(e) => setPaperType(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {PAPER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              aria-label="Number of questions"
              value={count}
              disabled={loading}
              onChange={(e) => setCount(Number(e.target.value))}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {QUESTION_COUNTS.map((n) => (
                <option key={n} value={n}>
                  {n === 75 ? '75 Qs (Full)' : n === 100 ? '100 Qs (Mega)' : `${n} questions`}
                </option>
              ))}
            </select>

            <select
              aria-label="Paper language"
              value={language}
              disabled={loading}
              onChange={(e) => setLanguage(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {APP_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[var(--acc)] px-5 py-3 text-base font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:cursor-default disabled:opacity-80 whitespace-nowrap"
          >
            {loading ? 'Compiling PYQ paper…' : `Get ${count}-Q question paper`}
          </button>
        </form>

        {progressText && (
          <p role="status" className="text-xs font-medium text-[var(--ink-muted)]">
            {progressText}
          </p>
        )}

        {error && (
          <p role="status" className="text-sm font-medium text-[var(--no-ink)]">
            {error}
          </p>
        )}

        {/* Bulk Download & Upload PYQ Pack */}
        <div className="space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--ink)]">
              PYQ Bank · Download All & Upload
            </p>
            <span className="text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
              {allCombinedPapers.length} ready
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {BUILT_IN_PYQ_LIBRARY.length} built-in exam-pattern solved sets work offline instantly. Upload official NTA / UPSC / SSC PDFs, TXT, CSV, or JSON bundles into your app anytime.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.txt,.csv,.json,.png,.jpg,.jpeg,.webp"
            onChange={(e) => void handleUploadFiles(e.target.files)}
            className="hidden"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={handleDownloadAllPdf}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--acc)] px-2.5 py-1.5 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              All PDF
            </button>
            <button
              type="button"
              disabled={uploadingFiles}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-60 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {uploadingFiles ? 'Uploading…' : 'Upload PYQ'}
            </button>
            <button
              type="button"
              onClick={handleDownloadAllJson}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Backup JSON
            </button>
          </div>
          {downloadNotice && !activePaper && (
            <p role="status" className="text-xs font-medium text-[var(--ok-ink)]">
              {downloadNotice}
            </p>
          )}
        </div>

        {/* Built-in Offline PYQ Library */}
        <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
              <BookOpen className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              Built-in solved library ({BUILT_IN_PYQ_LIBRARY.length} papers · {BUILT_IN_PYQ_LIBRARY.reduce((s, p) => s + p.questions.length, 0)} Qs)
            </p>
            <button
              type="button"
              onClick={handleSaveAllBuiltIn}
              className="text-[11px] font-semibold text-[var(--gold)] hover:underline whitespace-nowrap"
            >
              Save all to library
            </button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={libraryFilter}
              onChange={(e) => setLibraryFilter(e.target.value)}
              placeholder="Search built-in exams (e.g., Geography, NEET, SSC)…"
              className="h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--card)] pl-8 pr-3 text-xs text-[var(--ink)] focus:border-[var(--gold)] focus:outline-none"
            />
          </div>
          <ul className="max-h-72 divide-y divide-[var(--line)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--card)]">
            {filteredLibraryPapers.map((paper) => (
              <li key={paper.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <button
                  type="button"
                  onClick={() => openPaper(paper)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-xs font-semibold text-[var(--ink)] hover:text-[var(--gold)]">
                    {paper.exam} — {paper.subject}
                  </p>
                  <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {paper.questions.length} solved Qs · Ready offline
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportPdf(paper, false)}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--card-subtle)] px-2 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--gold)] whitespace-nowrap"
                >
                  <FileDown className="h-3 w-3" aria-hidden="true" />
                  PDF
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* Quick AI presets */}
        <div className="space-y-2 border-t border-[var(--line)] pt-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">
            Generate fresh exam-pattern set
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={loading}
                onClick={() => generatePaper({ exam: preset.exam, subject: preset.subject, count: preset.count })}
                className="min-h-8 rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] hover:bg-[var(--card-subtle)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Saved & Uploaded papers with instant search */}
        {savedPapers.length > 0 && (
          <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
                Saved & uploaded ({savedPapers.length})
              </p>
              {savedPapers.length > 3 && (
                <div className="relative w-44">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                  <input
                    type="text"
                    value={savedFilter}
                    onChange={(e) => setSavedFilter(e.target.value)}
                    placeholder="Filter saved…"
                    className="h-8 w-full rounded-lg border border-[var(--line)] bg-[var(--card)] pl-8 pr-2 text-xs text-[var(--ink)] focus:border-[var(--gold)] focus:outline-none"
                  />
                </div>
              )}
            </div>
            <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
              {filteredSavedPapers.map((paper) => (
                <li
                  key={paper.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() => openPaper(paper)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-semibold text-[var(--ink)] hover:text-[var(--gold)]">
                      {paper.title}
                    </p>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {paper.paperType} · {paper.language}
                      {paper.questions.length > 0 ? ` · ${paper.questions.length} Qs` : ''}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <DownloadMenu
                      label="Export"
                      variant="subtle"
                      options={(() => {
                        const base = slugifyFilename(paper.title, 'pyq-paper');
                        const meta = `${paper.paperType} · ${paper.language}`;
                        const exportBody = getPaperExportBody(paper, false);
                        const opts: DownloadOption[] = [
                          {
                            id: 'pdf',
                            label: 'Paper (PDF)',
                            ext: '.pdf',
                            onSelect: () => handleExportPdf(paper, false),
                          },
                          {
                            id: 'png',
                            label: 'Photo (PNG)',
                            ext: '.png',
                            onSelect: () => downloadDocumentAsImage(`${base}.png`, paper.title, meta, exportBody, 'png'),
                          },
                          {
                            id: 'jpg',
                            label: 'Photo (JPG)',
                            ext: '.jpg',
                            onSelect: () => downloadDocumentAsImage(`${base}.jpg`, paper.title, meta, exportBody, 'jpg'),
                          },
                          {
                            id: 'webp',
                            label: 'Photo (WebP)',
                            ext: '.webp',
                            onSelect: () => downloadDocumentAsImage(`${base}.webp`, paper.title, meta, exportBody, 'webp'),
                          },
                          {
                            id: 'txt',
                            label: 'Plain Text',
                            ext: '.txt',
                            onSelect: () => downloadTextFile(`${base}.txt`, formatPyqAsText(paper, exportBody)),
                          },
                        ];
                        if (paper.questions.length > 0) {
                          opts.push({
                            id: 'csv',
                            label: 'MCQ Spreadsheet',
                            ext: '.csv',
                            onSelect: () =>
                              downloadTextFile(`${base}-mcqs.csv`, formatQuizAsCsv(paper.questions), 'text/csv;charset=utf-8'),
                          });
                        }
                        return opts;
                      })()}
                    />
                    <button
                      type="button"
                      onClick={() => onDeletePaper(paper.id)}
                      aria-label={`Delete ${paper.title}`}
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

      {/* Right column: Question paper sheet OR Interactive solved cards */}
      <section className="lg:col-span-7" aria-label="Question paper output">
        <div className="premium-card flex min-h-[30rem] flex-col rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-7">
          {activePaper ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div className="min-w-0">
                  <h2 className="text-2xl font-semibold text-[var(--ink)]">
                    {activePaper.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                    {activePaper.paperType} · {activePaper.language}
                    {activePaper.questions.length > 0
                      ? ` · ${activePaper.questions.length} interactive questions ready`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  {activePaper.questions.length > 0 && (
                    <div className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setViewMode('sheet')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                          viewMode === 'sheet'
                            ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Sheet
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('interactive')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                          viewMode === 'interactive'
                            ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <ListChecks className="h-3.5 w-3.5" />
                        Interactive
                      </button>
                    </div>
                  )}

                  {viewMode === 'sheet' && (
                    <button
                      type="button"
                      onClick={() => setHideAnswers((prev) => !prev)}
                      className="inline-flex min-h-9 items-center rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                    >
                      {hideAnswers ? 'Show answers' : 'Hide answers'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>

                  <button
                    type="button"
                    onClick={handleSave}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    {savedNotice ? 'Saved' : 'Save'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportPdf(activePaper, hideAnswers)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--acc)] px-3 py-1.5 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
                  >
                    <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                    PDF
                  </button>

                  <DownloadMenu
                    label="More"
                    options={(() => {
                      const base = slugifyFilename(activePaper.title, 'pyq-paper');
                      const suffix = hideAnswers ? '-questions' : '';
                      const body = getPaperExportBody(activePaper, hideAnswers);
                      const meta = `${activePaper.paperType} · ${activePaper.language}${hideAnswers ? ' · Questions only' : ''}`;
                      const opts: DownloadOption[] = [
                        {
                          id: 'pdf',
                          label: hideAnswers ? 'Questions Only (PDF)' : 'Solved Paper (PDF)',
                          ext: '.pdf',
                          onSelect: () => handleExportPdf(activePaper, hideAnswers),
                        },
                        {
                          id: 'png',
                          label: 'Photo (PNG)',
                          ext: '.png',
                          onSelect: () => downloadDocumentAsImage(`${base}${suffix}.png`, activePaper.title, meta, body, 'png'),
                        },
                        {
                          id: 'jpg',
                          label: 'Photo (JPG)',
                          ext: '.jpg',
                          onSelect: () => downloadDocumentAsImage(`${base}${suffix}.jpg`, activePaper.title, meta, body, 'jpg'),
                        },
                        {
                          id: 'webp',
                          label: 'Photo (WebP)',
                          ext: '.webp',
                          onSelect: () => downloadDocumentAsImage(`${base}${suffix}.webp`, activePaper.title, meta, body, 'webp'),
                        },
                        {
                          id: 'txt',
                          label: hideAnswers ? 'Questions Only' : 'Solved Paper',
                          ext: '.txt',
                          onSelect: () =>
                            downloadTextFile(`${base}${suffix}.txt`, formatPyqAsText(activePaper, body)),
                        },
                      ];
                      if (activePaper.questions.length > 0) {
                        opts.push({
                          id: 'csv',
                          label: 'MCQ Spreadsheet',
                          ext: '.csv',
                          onSelect: () =>
                            downloadTextFile(`${base}-mcqs.csv`, formatQuizAsCsv(activePaper.questions), 'text/csv;charset=utf-8'),
                        });
                        opts.push({
                          id: 'json',
                          label: 'Full Paper Data',
                          ext: '.json',
                          onSelect: () =>
                            downloadTextFile(
                              `${base}.json`,
                              JSON.stringify(activePaper, null, 2),
                              'application/json;charset=utf-8',
                            ),
                        });
                      }
                      return opts;
                    })()}
                  />

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print
                  </button>

                  {activePaper.questions.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onPracticeQuestions(activePaper.questions, activePaper.title)
                      }
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--acc)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] whitespace-nowrap shrink-0"
                    >
                      Practice as Quiz
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {(downloadNotice || error) && (
                <div
                  role="status"
                  className={`mt-3 rounded-lg border px-3 py-2 text-xs font-medium print:hidden ${
                    error
                      ? 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]'
                      : 'border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)]'
                  }`}
                >
                  {error || downloadNotice}
                </div>
              )}

              {activePaper.hasUploadedFile ? (
                <div className="mt-5 flex flex-1 flex-col gap-3">
                  {uploadedPreviewUrl ? (
                    activePaper.uploadedMimeType?.startsWith('image/') ? (
                      <img
                        src={uploadedPreviewUrl}
                        alt={activePaper.title}
                        className="max-h-[42rem] w-full rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] object-contain"
                      />
                    ) : (
                      <iframe
                        src={uploadedPreviewUrl}
                        title={activePaper.title}
                        className="min-h-[38rem] w-full flex-1 rounded-xl border border-[var(--line)] bg-white"
                      />
                    )
                  ) : (
                    <div className="my-auto rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-6 text-center text-sm text-[var(--ink-muted)]">
                      Preview unavailable in this browser view. Use the <strong>PDF</strong> button above to save the uploaded file directly.
                    </div>
                  )}
                  <p className="text-xs text-[var(--ink-muted)]">
                    Uploaded file: {activePaper.uploadedFileName || activePaper.title} (stored locally in your browser).
                  </p>
                </div>
              ) : viewMode === 'interactive' && activePaper.questions.length > 0 ? (
                <div className="mt-5 flex-1 space-y-4">
                  {activePaper.questions.map((q, idx) => {
                    const pick = interactivePicks[idx];
                    const show = typeof pick === 'number' || Boolean(revealedIds[idx]);
                    return (
                      <article
                        key={idx}
                        className="rounded-xl border border-[var(--line)] bg-[var(--card-subtle)]/60 p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="text-sm font-semibold leading-relaxed text-[var(--ink)] sm:text-[15px]">
                            <span className="mr-1.5 text-[var(--gold)] tabular-nums">Q{idx + 1}.</span>
                            {q.q}
                          </h3>
                          {!show && (
                            <button
                              type="button"
                              onClick={() => setRevealedIds((p) => ({ ...p, [idx]: true }))}
                              className="shrink-0 rounded-md border border-[var(--line)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-muted)] hover:border-[var(--gold)] hover:text-[var(--ink)]"
                            >
                              Show Answer
                            </button>
                          )}
                        </div>
                        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {q.options.map((opt, oIdx) => {
                            const isPicked = pick === oIdx;
                            const isRight = oIdx === q.answer;
                            let cls = 'border-[var(--line)] bg-[var(--card)] text-[var(--ink)] hover:border-[var(--gold)]';
                            if (show) {
                              if (isRight) cls = 'border-[var(--ok-border)] bg-[var(--ok)] text-[var(--ok-ink)] font-semibold';
                              else if (isPicked) cls = 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)] font-semibold';
                            }
                            return (
                              <button
                                key={oIdx}
                                type="button"
                                onClick={() => setInteractivePicks((p) => ({ ...p, [idx]: oIdx }))}
                                className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors sm:text-sm ${cls}`}
                              >
                                <span>
                                  <span className="font-semibold">{LETTERS[oIdx]}.</span> {opt}
                                </span>
                                {show && isRight && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
                                {show && isPicked && !isRight && <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                        {show && q.why && (
                          <p className="mt-3 rounded-lg border border-[var(--ok-border)] bg-[var(--ok)] px-3 py-2 text-xs leading-relaxed text-[var(--ok-ink)]">
                            <span className="font-semibold">Solution ({LETTERS[q.answer]}):</span> {q.why}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-5 flex-1 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--ink)]">
                  {formatDisplayText(activePaper.content)}
                </div>
              )}

              {activePaper.sources.length > 0 && (
                <div className="mt-6 border-t border-[var(--line)] pt-4">
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">
                    Search sources
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {activePaper.sources.map((src) => (
                      <li key={src.url}>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)]"
                        >
                          <span className="max-w-[14rem] truncate">
                            {src.title || new URL(src.url).hostname}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <div className="my-auto flex flex-col items-start py-8">
              <FileSearch className="h-7 w-7 text-[var(--gold)]" aria-hidden="true" />
              <h2 className="mt-4 text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
                {loading
                  ? 'Compiling previous year paper…'
                  : 'Your question paper will appear here'}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--ink-muted)]">
                Pick any exam and subject — including CUET PG Geography (HUQP08), CUET UG, NEET, JEE, UPSC, SSC, Banking, Railways, GATE, UGC NET, State PSC, or board exams — to get authentic PYQs from 2015–2025 with interactive solutions, PDF/photo exports, and one-click quiz mode.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
