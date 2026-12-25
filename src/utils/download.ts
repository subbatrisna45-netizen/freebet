import { jsPDF } from 'jspdf';
import type { ExplainerVideoDoc, MockQuestion, PyqPaperDoc, QuizQuestion, TutorMessage } from '../types';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export type ImageExportFormat = 'png' | 'jpg' | 'webp';

export function slugifyFilename(name: string, fallback = 'study-pack'): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

function sanitizeDownloadFilename(filename: string, defaultExt?: string): string {
  const cleaned = (filename || 'study-pack')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'study-pack';
  if (defaultExt && !base.toLowerCase().endsWith(defaultExt.toLowerCase())) {
    return `${base}${defaultExt}`;
  }
  return base;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const safeName = sanitizeDownloadFilename(filename);
  const nav = navigator as Navigator & {
    msSaveOrOpenBlob?: (b: Blob, name?: string) => boolean;
  };
  if (typeof nav.msSaveOrOpenBlob === 'function') {
    nav.msSaveOrOpenBlob(blob, safeName);
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  // Click synchronously inside the user gesture so browsers and iframes do not block it.
  link.click();

  setTimeout(() => {
    if (link.parentNode) link.parentNode.removeChild(link);
  }, 150);
  // Keep object URL alive long enough for mobile browsers and large PDFs to finish saving.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60000);
}

/**
 * Saves a jsPDF instance reliably across desktop, mobile, and iframe environments
 * without jsPDF's internal setTimeout/detached-anchor saveAs().
 */
function saveJsPdf(doc: jsPDF, filename: string): { filename: string; size: number } {
  const safeName = sanitizeDownloadFilename(filename, '.pdf');
  let pdfBlob: Blob;
  try {
    const raw = doc.output('blob');
    pdfBlob = raw.type === 'application/pdf' ? raw : new Blob([raw], { type: 'application/pdf' });
  } catch {
    const ab = doc.output('arraybuffer');
    pdfBlob = new Blob([ab], { type: 'application/pdf' });
  }

  if (!pdfBlob || pdfBlob.size === 0) {
    throw new Error('Generated PDF was empty.');
  }
  triggerBlobDownload(pdfBlob, safeName);
  return { filename: safeName, size: pdfBlob.size };
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
): void {
  triggerBlobDownload(new Blob([content], { type: mimeType }), filename);
}

export function formatQuizAsText(
  title: string,
  questions: QuizQuestion[],
  includeAnswers = true,
): string {
  const lines: string[] = [
    title.trim() || 'Notes to Quiz — Practice Set',
    `Total Questions: ${questions.length}`,
    `Exported: ${new Date().toLocaleDateString()}`,
    '='.repeat(56),
    '',
  ];

  questions.forEach((item, idx) => {
    lines.push(`Q${idx + 1}. ${item.q}`);
    item.options.forEach((opt, optIdx) => {
      lines.push(`  ${LETTERS[optIdx] ?? optIdx + 1}) ${opt}`);
    });
    if (includeAnswers) {
      const letter = LETTERS[item.answer] ?? String(item.answer + 1);
      const ansText = item.options[item.answer] ?? '';
      lines.push(`  Answer: ${letter}) ${ansText}`);
      if (item.why) {
        lines.push(`  Explanation: ${item.why}`);
      }
    }
    lines.push('');
  });

  if (!includeAnswers) {
    lines.push('-'.repeat(56));
    lines.push('ANSWER KEY');
    questions.forEach((item, idx) => {
      const letter = LETTERS[item.answer] ?? String(item.answer + 1);
      lines.push(`Q${idx + 1}: ${letter}`);
    });
    lines.push('');
  }

  return lines.join('\n');
}

function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r?\n/g, ' ');
  return `"${normalized.replace(/"/g, '""')}"`;
}

export function formatQuizAsCsv(questions: QuizQuestion[]): string {
  const header = [
    'Question',
    'Option A',
    'Option B',
    'Option C',
    'Option D',
    'Correct Option',
    'Correct Answer',
    'Explanation',
  ].join(',');

  const rows = questions.map((item) => {
    const letter = LETTERS[item.answer] ?? String(item.answer + 1);
    const ansText = item.options[item.answer] ?? '';
    return [
      escapeCsvCell(item.q),
      escapeCsvCell(item.options[0] ?? ''),
      escapeCsvCell(item.options[1] ?? ''),
      escapeCsvCell(item.options[2] ?? ''),
      escapeCsvCell(item.options[3] ?? ''),
      escapeCsvCell(letter),
      escapeCsvCell(ansText),
      escapeCsvCell(item.why ?? ''),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

export function formatMockTestAsText(
  title: string,
  meta: string,
  questions: MockQuestion[],
  userAnswers?: Record<number, number>,
): string {
  const lines: string[] = [
    title.trim() || 'Competitive Exam Mock Test',
    meta,
    `Total Questions: ${questions.length}`,
    `Exported: ${new Date().toLocaleDateString()}`,
    '='.repeat(60),
    '',
  ];

  questions.forEach((item, idx) => {
    const typeTag = item.questionType ? ` [${item.questionType}]` : '';
    const topicTag = item.topic ? ` (${item.topic})` : '';
    lines.push(`Q${idx + 1}.${typeTag}${topicTag} ${item.q}`);
    item.options.forEach((opt, optIdx) => {
      const letter = LETTERS[optIdx] ?? String(optIdx + 1);
      const marker =
        optIdx === item.answer
          ? ' [CORRECT]'
          : userAnswers && userAnswers[idx] === optIdx
            ? ' [YOUR PICK - WRONG]'
            : '';
      lines.push(`  ${letter}) ${opt}${marker}`);
    });
    const correctLetter = LETTERS[item.answer] ?? String(item.answer + 1);
    lines.push(`  Right Answer (${correctLetter}): ${item.why}`);
    lines.push(`  Why the other options are wrong:`);
    item.options.forEach((_opt, optIdx) => {
      if (optIdx === item.answer) return;
      const letter = LETTERS[optIdx] ?? String(optIdx + 1);
      const reason = item.wrongReasons?.[optIdx] || 'Does not match the required condition.';
      lines.push(`    - Option ${letter} is wrong: ${reason}`);
    });
    lines.push('');
  });

  return lines.join('\n');
}

export function formatMockTestAsCsv(questions: MockQuestion[]): string {
  const header = [
    'Question',
    'Topic',
    'Type',
    'Option A',
    'Option B',
    'Option C',
    'Option D',
    'Correct Option',
    'Why Correct',
    'Why A Wrong',
    'Why B Wrong',
    'Why C Wrong',
    'Why D Wrong',
  ].join(',');

  const rows = questions.map((item) => {
    const letter = LETTERS[item.answer] ?? String(item.answer + 1);
    return [
      escapeCsvCell(item.q),
      escapeCsvCell(item.topic ?? ''),
      escapeCsvCell(item.questionType ?? ''),
      escapeCsvCell(item.options[0] ?? ''),
      escapeCsvCell(item.options[1] ?? ''),
      escapeCsvCell(item.options[2] ?? ''),
      escapeCsvCell(item.options[3] ?? ''),
      escapeCsvCell(letter),
      escapeCsvCell(item.why ?? ''),
      escapeCsvCell(item.wrongReasons?.[0] ?? ''),
      escapeCsvCell(item.wrongReasons?.[1] ?? ''),
      escapeCsvCell(item.wrongReasons?.[2] ?? ''),
      escapeCsvCell(item.wrongReasons?.[3] ?? ''),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

export function formatNotesAsText(
  title: string,
  content: string,
  meta?: string,
): string {
  return [
    title.trim() || 'Study Notes',
    ...(meta ? [meta] : []),
    `Exported: ${new Date().toLocaleDateString()}`,
    '='.repeat(56),
    '',
    content.trim(),
    '',
  ].join('\n');
}

export function formatPyqAsText(
  paper: PyqPaperDoc,
  bodyText: string,
): string {
  const sourceBlock =
    paper.sources.length > 0
      ? [
          '',
          '-'.repeat(56),
          'SOURCES',
          ...paper.sources.map((s) => `- ${s.title ? `${s.title}: ` : ''}${s.url}`),
        ]
      : [];

  return [
    paper.title,
    `${paper.paperType} · ${paper.language}`,
    `Exported: ${new Date().toLocaleDateString()}`,
    '='.repeat(56),
    '',
    bodyText.trim(),
    ...sourceBlock,
    '',
  ].join('\n');
}

export function formatTutorTranscript(messages: TutorMessage[]): string {
  const lines = [
    'AI Study Tutor — Chat Notes',
    `Exported: ${new Date().toLocaleDateString()}`,
    '='.repeat(56),
    '',
  ];
  for (const msg of messages) {
    lines.push(`${msg.role === 'user' ? 'You' : 'AI Tutor'}:`);
    lines.push(msg.text.trim());
    lines.push('');
  }
  return lines.join('\n');
}

export function formatVideoScript(doc: ExplainerVideoDoc): string {
  const lines = [
    doc.title,
    doc.subtitle,
    `Language: ${doc.language}`,
    `Scenes: ${doc.scenes.length}`,
    `Exported: ${new Date().toLocaleDateString()}`,
    '='.repeat(56),
    '',
  ];

  doc.scenes.forEach((scene, idx) => {
    lines.push(`Scene ${idx + 1}: ${scene.heading} (${scene.durationSec}s)`);
    if (scene.caption) lines.push(`Narration: ${scene.caption}`);
    scene.bullets.forEach((b) => lines.push(`  - ${b}`));
    if (scene.callout) lines.push(`Key Takeaway: ${scene.callout}`);
    lines.push('');
  });

  return lines.join('\n');
}

export function formatPyqQuestionsAsText(
  questions: QuizQuestion[],
  includeAnswers = true,
): string {
  const lines: string[] = [];
  questions.forEach((item, idx) => {
    lines.push(`Q${idx + 1}. ${item.q}`);
    item.options.forEach((opt, optIdx) => {
      lines.push(`${LETTERS[optIdx] ?? optIdx + 1}) ${opt}`);
    });
    if (includeAnswers) {
      const letter = LETTERS[item.answer] ?? String(item.answer + 1);
      lines.push(`Answer: ${letter}`);
      if (item.why) {
        lines.push(`Explanation: ${item.why}`);
      }
    }
    lines.push('');
  });
  return lines.join('\n').trim();
}

const COMPLEX_SCRIPT_RE = /[\u0370-\u03FF\u0400-\u1FFF\u2E80-\u9FFF\uAC00-\uD7AF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const RTL_SCRIPT_RE = /[\u0590-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const PDF_SYMBOL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[\u200B-\u200D\uFEFF]/g, ''],
  [/[\u2018\u2019\u201A\u2032]/g, "'"],
  [/[\u201C\u201D\u201E\u2033]/g, '"'],
  [/[\u2013\u2014\u2212]/g, '-'],
  [/\u2026/g, '...'],
  [/\u2022/g, '- '],
  [/\u00A0/g, ' '],
  [/\u20B9/g, 'Rs. '],
  [/\u2192|\u2794|\u27A1/g, '->'],
  [/\u2190/g, '<-'],
  [/\u2194/g, '<->'],
  [/\u21D2/g, '=>'],
  [/\u2264/g, '<='],
  [/\u2265/g, '>='],
  [/\u2260/g, '!='],
  [/\u2248/g, '~'],
  [/\u00D7/g, 'x'],
  [/\u00F7/g, '/'],
  [/\u221E/g, 'infinity'],
  [/\u221A/g, 'sqrt'],
  [/\u2211/g, 'sum'],
  [/\u222B/g, 'integral'],
  [/\u0394/g, 'Delta'],
  [/\u03C0/g, 'pi'],
  [/\u03B1/g, 'alpha'],
  [/\u03B2/g, 'beta'],
  [/\u03B3/g, 'gamma'],
  [/\u03B8/g, 'theta'],
  [/\u03BB/g, 'lambda'],
  [/\u03BC/g, 'mu'],
  [/\u03C3/g, 'sigma'],
  [/\u03A9/g, 'ohm'],
  [/[\u2713\u2714]/g, '[OK]'],
  [/[\u2717\u2718]/g, '[X]'],
];

function normalizePdfLatinText(input: string): string {
  let out = String(input ?? '');
  for (const [pattern, replacement] of PDF_SYMBOL_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  // Keep printable ASCII + WinAnsi Latin-1 characters; replace stray unsupported glyphs with space.
  return out.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, ' ');
}

function downloadUnicodeCanvasPdf(
  safeFilename: string,
  title: string,
  subtitle: string,
  bodyText: string,
): { filename: string; size: number; pages: number } {
  const pageW = 1240; // ~150 DPI A4 width
  const pageH = 1754; // ~150 DPI A4 height
  const marginX = 76;
  const maxWidth = pageW - marginX * 2;
  const lineHeight = 32;
  const headerH = 178;
  const topYOther = 82;
  const bottomLimit = pageH - 86;
  const bodyFontBase = '21px "Noto Sans Devanagari", "Noto Sans", "Nirmala UI", system-ui, -apple-system, sans-serif';
  const bodyFontBold = '700 21px "Noto Sans Devanagari", "Noto Sans", "Nirmala UI", system-ui, -apple-system, sans-serif';

  const pages: HTMLCanvasElement[] = [];

  const createPageCanvas = (pageIndex: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; startY: number } => {
    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas for PDF rendering.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageW, pageH);

    if (pageIndex === 0) {
      ctx.fillStyle = '#1d2547';
      ctx.fillRect(0, 0, pageW, headerH);
      ctx.fillStyle = '#c5962c';
      ctx.fillRect(0, headerH, pageW, 7);

      ctx.textAlign = 'left';
      ctx.direction = RTL_SCRIPT_RE.test(title) ? 'rtl' : 'ltr';
      const tx = RTL_SCRIPT_RE.test(title) ? pageW - marginX : marginX;
      ctx.fillStyle = '#f8f5ef';
      ctx.font = '700 34px "Noto Sans Devanagari", "Noto Sans", "Nirmala UI", system-ui, sans-serif';
      const tLines = wrapCanvasLines(ctx, title || 'Notes to Quiz', maxWidth).slice(0, 2);
      let ty = 64;
      for (const tl of tLines) {
        ctx.fillText(tl, tx, ty);
        ty += 42;
      }

      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#e0d7c6';
      ctx.font = '500 18px "Noto Sans Devanagari", "Noto Sans", "Nirmala UI", system-ui, sans-serif';
      const subLines = wrapCanvasLines(
        ctx,
        subtitle || `Generated ${new Date().toLocaleDateString()}`,
        maxWidth,
      ).slice(0, 1);
      ctx.fillText(subLines[0] ?? '', marginX, headerH - 22);

      return { canvas, ctx, startY: headerH + 56 };
    }

    return { canvas, ctx, startY: topYOther };
  };

  let current = createPageCanvas(0);
  pages.push(current.canvas);
  let y = current.startY;

  const paragraphs = bodyText.replace(/\r\n/g, '\n').split('\n');
  for (const rawPara of paragraphs) {
    if (!rawPara.trim()) {
      y += Math.round(lineHeight * 0.55);
      if (y > bottomLimit) {
        current = createPageCanvas(pages.length);
        pages.push(current.canvas);
        y = current.startY;
      }
      continue;
    }

    const trimmed = rawPara.trim();
    const isHeading = /^Q\d+\./.test(trimmed) || /^Scene \d+:/i.test(trimmed);
    const isAnswer = /^\s*(?:Answer|Ans|Correct(?:\s+Answer)?|Explanation|Solution|Key Takeaway|Narration|उत्तर|व्याख्या)\s*[:\-]/i.test(rawPara);
    const isRtl = RTL_SCRIPT_RE.test(rawPara);

    current.ctx.font = isHeading || isAnswer ? bodyFontBold : bodyFontBase;
    const wrapped = wrapCanvasLines(current.ctx, rawPara, maxWidth);

    for (const line of wrapped) {
      if (y > bottomLimit) {
        current = createPageCanvas(pages.length);
        pages.push(current.canvas);
        y = current.startY;
      }
      current.ctx.font = isHeading || isAnswer ? bodyFontBold : bodyFontBase;
      current.ctx.fillStyle = isAnswer ? '#1f4e39' : isHeading ? '#1d2547' : '#1c2030';
      current.ctx.direction = isRtl ? 'rtl' : 'ltr';
      current.ctx.textAlign = isRtl ? 'right' : 'left';
      current.ctx.fillText(line, isRtl ? pageW - marginX : marginX, y);
      y += lineHeight;
    }
  }

  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();
  const totalPages = pages.length;

  pages.forEach((canvas, idx) => {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#787e8c';
      ctx.font = '500 17px system-ui, -apple-system, sans-serif';
      ctx.fillText('Notes to Quiz', marginX, pageH - 36);
      ctx.textAlign = 'right';
      ctx.fillText(`Page ${idx + 1} of ${totalPages}`, pageW - marginX, pageH - 36);
    }

    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/jpeg', 0.88);
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
    // Release backing store early for large multi-page papers.
    canvas.width = 0;
    canvas.height = 0;
  });

  const saved = saveJsPdf(pdf, safeFilename);
  return { ...saved, pages: totalPages };
}

/**
 * Generates and downloads a real multi-page PDF document with scholarly indigo & gold styling.
 * Automatically uses high-DPI Unicode canvas pages for non-Latin scripts (Hindi, Tamil, Urdu, etc.)
 * and saves via synchronous Blob download so browsers and iframes never drop the file.
 */
export function downloadPdf(
  filename: string,
  title: string,
  subtitle: string,
  bodyText: string,
): { filename: string; size: number; pages: number } {
  const safeFilename = sanitizeDownloadFilename(filename, '.pdf');
  const cleanTitle = String(title ?? '').trim() || 'Notes to Quiz';
  const cleanSubtitle = String(subtitle ?? '').trim() || `Generated ${new Date().toLocaleDateString()}`;
  const cleanBody = String(bodyText ?? '').trim() || 'No content available to export.';

  // Route non-Latin scripts (Devanagari, Tamil, Telugu, Bengali, Urdu, etc.) through native browser text shaping.
  if (COMPLEX_SCRIPT_RE.test(`${cleanTitle}\n${cleanSubtitle}\n${cleanBody}`)) {
    return downloadUnicodeCanvasPdf(safeFilename, cleanTitle, cleanSubtitle, cleanBody);
  }

  const pdfTitle = normalizePdfLatinText(cleanTitle);
  const pdfSubtitle = normalizePdfLatinText(cleanSubtitle);
  const pdfBody = normalizePdfLatinText(cleanBody);

  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;
  const maxWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 54;

  // Header band on page 1
  doc.setFillColor(29, 37, 71);
  doc.rect(0, 0, pageWidth, 92, 'F');
  doc.setFillColor(197, 150, 44);
  doc.rect(0, 92, pageWidth, 4, 'F');

  doc.setTextColor(248, 245, 239);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  const titleLines = doc.splitTextToSize(pdfTitle, maxWidth) as string[];
  doc.text(titleLines.slice(0, 2), marginX, 36);

  doc.setTextColor(224, 215, 198);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const subLines = doc.splitTextToSize(pdfSubtitle, maxWidth) as string[];
  doc.text(subLines.slice(0, 1), marginX, 76);

  // Body lines with automatic pagination
  doc.setTextColor(28, 32, 48);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  const lineHeight = 15.5;
  let y = 120;

  const paragraphs = pdfBody.replace(/\r\n/g, '\n').split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      y += lineHeight * 0.55;
      if (y > bottomLimit) {
        doc.addPage();
        y = 48;
      }
      continue;
    }

    const isQuestionHeading = /^Q\d+\./.test(para.trim()) || /^Scene \d+:/i.test(para.trim());
    const isAnswer = /^\s*(?:Answer|Ans|Correct(?:\s+Answer)?|Explanation|Solution|Key Takeaway|Narration|Why)\s*[:\-]/i.test(para);

    doc.setFont('helvetica', isQuestionHeading || isAnswer ? 'bold' : 'normal');
    doc.setTextColor(isAnswer ? 31 : 28, isAnswer ? 68 : 32, isAnswer ? 52 : 48);

    const wrapped = doc.splitTextToSize(para, maxWidth) as string[];
    for (const line of wrapped) {
      if (y > bottomLimit) {
        doc.addPage();
        y = 48;
      }
      doc.text(line, marginX, y);
      y += lineHeight;
    }
    doc.setFont('helvetica', 'normal');
  }

  // Page numbers footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(8.5);
    doc.setTextColor(120, 126, 140);
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 26,
      { align: 'right' },
    );
    doc.text('Notes to Quiz', marginX, pageHeight - 26);
  }

  const saved = saveJsPdf(doc, safeFilename);
  return { ...saved, pages: totalPages };
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Renders any study document (Quiz, Notes, PYQ, Tutor Chat) as a crisp downloadable photo
 * in PNG, JPG, or WebP format.
 */
export function downloadDocumentAsImage(
  filename: string,
  title: string,
  subtitle: string,
  bodyText: string,
  format: ImageExportFormat,
): void {
  const width = 1200;
  const paddingX = 64;
  const maxWidth = width - paddingX * 2;
  const lineHeight = 32;
  const maxCanvasHeight = 14000;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return;

  mCtx.font = '400 21px system-ui, -apple-system, sans-serif';
  const renderedLines: Array<{ text: string; bold: boolean; accent?: boolean }> = [];
  for (const rawLine of bodyText.replace(/\r\n/g, '\n').split('\n')) {
    if (!rawLine.trim()) {
      renderedLines.push({ text: '', bold: false });
      continue;
    }
    const bold = /^Q\d+\./.test(rawLine.trim()) || /^Scene \d+:/i.test(rawLine.trim());
    const accent = /^\s*(?:Answer|Ans|Explanation|Key Takeaway)\s*:/i.test(rawLine);
    mCtx.font = `${bold || accent ? '600' : '400'} 21px system-ui, -apple-system, sans-serif`;
    for (const wrapped of wrapCanvasLines(mCtx, rawLine, maxWidth)) {
      renderedLines.push({ text: wrapped, bold: bold || accent, accent });
    }
  }

  const headerH = 168;
  const footerH = 68;
  const contentH = renderedLines.length * lineHeight;
  const height = Math.min(maxCanvasHeight, Math.max(720, headerH + 44 + contentH + footerH));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Warm paper background
  ctx.fillStyle = '#fbf9f4';
  ctx.fillRect(0, 0, width, height);

  // Scholarly indigo header band
  ctx.fillStyle = '#1d2547';
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = '#c5962c';
  ctx.fillRect(0, headerH, width, 6);

  ctx.fillStyle = '#f8f5ef';
  ctx.font = '700 38px Georgia, serif';
  const titleLines = wrapCanvasLines(ctx, title.trim() || 'Notes to Quiz', maxWidth).slice(0, 2);
  let ty = 68;
  for (const tl of titleLines) {
    ctx.fillText(tl, paddingX, ty);
    ty += 46;
  }

  ctx.fillStyle = '#dfd6c5';
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle || `Notes to Quiz · ${new Date().toLocaleDateString()}`, paddingX, headerH - 24);

  // Body text
  let y = headerH + 54;
  for (const row of renderedLines) {
    if (y > height - footerH) break;
    if (!row.text) {
      y += Math.round(lineHeight * 0.55);
      continue;
    }
    ctx.font = `${row.bold ? '600' : '400'} 21px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = row.accent ? '#1f5a3e' : row.bold ? '#1d2547' : '#262c3d';
    ctx.fillText(row.text, paddingX, y);
    y += lineHeight;
  }

  // Footer
  ctx.fillStyle = '#757d90';
  ctx.font = '500 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('Notes to Quiz', paddingX, height - 28);

  const mimeMap: Record<ImageExportFormat, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    webp: 'image/webp',
  };
  const mime = mimeMap[format];
  const ext = format === 'jpg' ? 'jpg' : format;
  const finalName = filename.replace(/\.[a-z0-9]+$/i, '') + `.${ext}`;

  canvas.toBlob(
    (blob) => {
      if (blob) triggerBlobDownload(blob, finalName);
    },
    mime,
    format === 'png' ? undefined : 0.92,
  );
}

/**
 * Exports a sanitized SVG diagram as SVG, PNG, JPG, WebP, or PDF.
 */
export function downloadDiagramInFormat(
  baseName: string,
  title: string,
  summary: string,
  svgMarkup: string,
  format: 'svg' | ImageExportFormat | 'pdf',
): void {
  const safeBase = slugifyFilename(baseName, 'study-diagram');
  if (format === 'svg') {
    downloadTextFile(`${safeBase}.svg`, svgMarkup, 'image/svg+xml;charset=utf-8');
    return;
  }

  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  const img = new Image();
  img.onload = () => {
    const w = 1920;
    const h = 1080;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    if (format === 'pdf') {
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'pt',
        format: 'a4',
      });
      const pw = pdf.internal.pageSize.getWidth();
      const ph = pdf.internal.pageSize.getHeight();
      pdf.setFillColor(29, 37, 71);
      pdf.rect(0, 0, pw, 54, 'F');
      pdf.setTextColor(248, 245, 239);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(15);
      pdf.text(title || baseName, 32, 34);

      const imgData = canvas.toDataURL('image/png');
      const availW = pw - 64;
      const availH = ph - (summary ? 132 : 96);
      const drawW = Math.min(availW, (availH * w) / h);
      const drawH = (drawW * h) / w;
      pdf.addImage(imgData, 'PNG', (pw - drawW) / 2, 70, drawW, drawH);

      if (summary) {
        pdf.setTextColor(65, 72, 92);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10);
        const lines = pdf.splitTextToSize(summary, availW) as string[];
        pdf.text(lines.slice(0, 2), 32, ph - 32);
      }
      saveJsPdf(pdf, `${safeBase}.pdf`);
      return;
    }

    const mimeMap: Record<ImageExportFormat, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      webp: 'image/webp',
    };
    canvas.toBlob(
      (blob) => {
        if (blob) triggerBlobDownload(blob, `${safeBase}.${format}`);
      },
      mimeMap[format],
      format === 'png' ? undefined : 0.92,
    );
  };
  img.src = svgDataUrl;
}
