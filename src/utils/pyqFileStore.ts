import type { PyqPaperDoc, QuizQuestion } from '../types';
import { downloadPdf, formatPyqQuestionsAsText, slugifyFilename } from './download';

const DB_NAME = 'notes-to-quiz-pyq-files';
const STORE_NAME = 'blobs';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open file storage.'));
  });
}

export async function saveUploadedPdfBlob(paperId: string, blob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, paperId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to store uploaded file.'));
    };
  });
}

export async function getUploadedPdfBlob(paperId: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(paperId);
    req.onsuccess = () => {
      db.close();
      resolve(req.result instanceof Blob ? req.result : null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Failed to read uploaded file.'));
    };
  });
}

export async function deleteUploadedPdfBlob(paperId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(paperId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignore cleanup errors if storage is unavailable
  }
}

export function buildPaperContentFromQuestions(
  header: { exam: string; subject: string; year: string; paperType: string; total: number; note?: string },
  questions: QuizQuestion[],
): string {
  const lines = [
    `${header.exam} — ${header.subject}`,
    `Year / Session: ${header.year}`,
    `Format: ${header.paperType} · Total Questions: ${header.total}`,
    ...(header.note ? [header.note] : []),
    '',
    formatPyqQuestionsAsText(questions, true),
  ];
  return lines.join('\n').trim();
}

export function parsePyqTextIntoQuestions(text: string): QuizQuestion[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const results: QuizQuestion[] = [];

  let qText = '';
  let options: string[] = [];
  let answer = -1;
  let why = '';

  const flush = () => {
    if (qText.trim() && options.length >= 2) {
      while (options.length < 4) options.push('—');
      const safeAns = answer >= 0 && answer < options.length ? answer : 0;
      results.push({
        q: qText.trim(),
        options: options.slice(0, 4).map((o) => o.trim()),
        answer: safeAns,
        why: why.trim() || 'Check the official answer key for the detailed solution.',
      });
    }
    qText = '';
    options = [];
    answer = -1;
    why = '';
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const qMatch = line.match(/^(?:Q(?:uestion)?\s*\d+[\.\):\-]\s*|\d+[\.\)]\s+)(.+)/i);
    if (qMatch && (options.length >= 2 || !qText)) {
      if (qText && options.length >= 2) flush();
      qText = qMatch[1].trim();
      continue;
    }

    const optMatch = line.match(/^\(?([A-Da-d])[\)\.\:\-]\s*(.+)/);
    if (optMatch && qText) {
      const idx = optMatch[1].toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < 4) {
        options[idx] = optMatch[2].trim();
      }
      continue;
    }

    const ansMatch = line.match(/^(?:Answer|Ans|Correct(?:\s+Answer)?|उत्तर)\s*[:\-]\s*\(?([A-Da-d1-4])/i);
    if (ansMatch && qText) {
      const token = ansMatch[1].toUpperCase();
      answer = /^[1-4]$/.test(token) ? Number(token) - 1 : token.charCodeAt(0) - 65;
      continue;
    }

    const expMatch = line.match(/^(?:Explanation|Solution|Reason|Why|व्याख्या)\s*[:\-]\s*(.+)/i);
    if (expMatch && qText) {
      why = expMatch[1].trim();
      continue;
    }

    if (why) {
      why += ` ${line}`;
    } else if (qText && options.length === 0) {
      qText += ` ${line}`;
    }
  }

  flush();
  return results;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

export function parsePyqCsvIntoQuestions(csvText: string): QuizQuestion[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idxQ = header.findIndex((h) => h.includes('question'));
  const idxA = header.findIndex((h) => h.includes('option a'));
  const idxB = header.findIndex((h) => h.includes('option b'));
  const idxC = header.findIndex((h) => h.includes('option c'));
  const idxD = header.findIndex((h) => h.includes('option d'));
  const idxAns = header.findIndex((h) => h.includes('correct option') || h === 'answer');
  const idxWhy = header.findIndex((h) => h.includes('explanation') || h.includes('why correct'));

  if (idxQ < 0 || idxA < 0 || idxB < 0) return [];

  const out: QuizQuestion[] = [];
  for (let r = 1; r < lines.length; r++) {
    const row = splitCsvLine(lines[r]);
    const q = (row[idxQ] ?? '').trim();
    const opts = [
      (row[idxA] ?? '').trim(),
      (row[idxB] ?? '').trim(),
      (idxC >= 0 ? row[idxC] : '')?.trim() || '—',
      (idxD >= 0 ? row[idxD] : '')?.trim() || '—',
    ];
    if (!q || !opts[0] || !opts[1]) continue;

    const rawAns = (idxAns >= 0 ? row[idxAns] : 'A')?.trim().toUpperCase();
    let answer = 0;
    if (/^[A-D]$/.test(rawAns)) answer = rawAns.charCodeAt(0) - 65;
    else if (/^[1-4]$/.test(rawAns)) answer = Number(rawAns) - 1;

    out.push({
      q,
      options: opts,
      answer,
      why: (idxWhy >= 0 ? row[idxWhy] : '')?.trim() || 'See official answer key.',
    });
  }
  return out;
}

function normalizeImportedPaper(raw: unknown, fallbackIndex = 0): PyqPaperDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : `Imported PYQ Paper ${fallbackIndex + 1}`;
  const exam = typeof obj.exam === 'string' && obj.exam.trim() ? obj.exam.trim() : 'Competitive Exam';
  const subject = typeof obj.subject === 'string' && obj.subject.trim() ? obj.subject.trim() : 'General';
  const year = typeof obj.year === 'string' && obj.year.trim() ? obj.year.trim() : 'Uploaded';
  const paperType = typeof obj.paperType === 'string' && obj.paperType.trim() ? obj.paperType.trim() : 'Uploaded Paper';
  const language = typeof obj.language === 'string' && obj.language.trim() ? obj.language.trim() : 'English';

  const questions: QuizQuestion[] = Array.isArray(obj.questions)
    ? obj.questions
        .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
        .map((q) => {
          const opts = Array.isArray(q.options)
            ? q.options.slice(0, 4).map((o) => String(o ?? ''))
            : [];
          while (opts.length < 4) opts.push('—');
          const rawAns = typeof q.answer === 'number' ? Math.floor(q.answer) : 0;
          return {
            q: String(q.q ?? '').trim(),
            options: opts,
            answer: Math.max(0, Math.min(3, rawAns)),
            why: String(q.why ?? '').trim() || 'Imported question.',
          };
        })
        .filter((q) => q.q.length > 0)
    : [];

  const content =
    typeof obj.content === 'string' && obj.content.trim()
      ? obj.content.trim()
      : questions.length > 0
        ? buildPaperContentFromQuestions({ exam, subject, year, paperType, total: questions.length }, questions)
        : '';

  if (!content && questions.length === 0) return null;

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? `imp-${obj.id.trim().slice(0, 40)}`
        : `imp-${Date.now()}-${fallbackIndex}-${Math.random().toString(36).slice(2, 6)}`,
    exam,
    subject,
    year,
    paperType,
    language,
    title,
    content,
    questions,
    sources: Array.isArray(obj.sources)
      ? obj.sources.filter(
          (s): s is { url: string; title?: string } =>
            Boolean(s && typeof s === 'object' && typeof (s as { url?: unknown }).url === 'string'),
        )
      : [],
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
  };
}

export function parsePyqJsonImport(rawText: string): PyqPaperDoc[] {
  const parsed = JSON.parse(rawText) as unknown;
  if (Array.isArray(parsed)) {
    return parsed
      .map((item, i) => normalizeImportedPaper(item, i))
      .filter((p): p is PyqPaperDoc => Boolean(p));
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.papers)) {
      return obj.papers
        .map((item, i) => normalizeImportedPaper(item, i))
        .filter((p): p is PyqPaperDoc => Boolean(p));
    }
    const single = normalizeImportedPaper(obj, 0);
    return single ? [single] : [];
  }
  return [];
}

/**
 * Combines multiple PYQ papers into a single multi-page Master Compendium PDF
 * with a Table of Contents, section dividers, and complete answer keys.
 */
export function downloadPyqMasterPdf(
  papers: PyqPaperDoc[],
  bundleTitle = 'All PYQ Solved Papers — Master Compendium',
): { filename: string; size: number; pages: number; count: number } {
  const validPapers = papers.filter(
    (p) => (p.content && p.content.trim().length > 0) || p.questions.length > 0,
  );
  if (validPapers.length === 0) {
    throw new Error('No text-based PYQ papers are available to bundle into a PDF.');
  }

  const tocLines = [
    'TABLE OF CONTENTS',
    '-'.repeat(48),
    ...validPapers.map(
      (p, i) => `${i + 1}. ${p.title} (${p.questions.length || 'Text'} Qs)`,
    ),
    '',
    '='.repeat(56),
    '',
  ];

  const sectionChunks = validPapers.map((paper, idx) => {
    const body =
      paper.content && paper.content.trim()
        ? paper.content.trim()
        : formatPyqQuestionsAsText(paper.questions, true);
    return [
      `PAPER ${idx + 1} OF ${validPapers.length}: ${paper.title}`,
      `${paper.exam} | ${paper.subject} | ${paper.year} | ${paper.language}`,
      '-'.repeat(56),
      '',
      body,
      '',
      '='.repeat(56),
      '',
    ].join('\n');
  });

  const fullText = [...tocLines, ...sectionChunks].join('\n');
  const subtitle = `${validPapers.length} papers combined · Exported ${new Date().toLocaleDateString()}`;
  const res = downloadPdf(`${slugifyFilename(bundleTitle, 'all-pyq-pack')}.pdf`, bundleTitle, subtitle, fullText);
  return { ...res, count: validPapers.length };
}
