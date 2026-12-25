// Compact, high-speed anti-repetition engine for Mock Tests & PYQs.
// Ensures zero duplicate or near-duplicate stems inside a session and across recent attempts.

const HISTORY_KEY = 'ntq_seen_question_hashes_v1';
const MAX_STORED_HASHES = 4000;

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'in', 'on', 'at', 'of', 'to', 'for', 'with', 'by',
  'from', 'that', 'this', 'these', 'those', 'which', 'what', 'who', 'whom', 'whose',
  'when', 'where', 'why', 'how', 'an', 'a', 'and', 'or', 'not', 'but', 'if', 'then',
  'than', 'into', 'onto', 'upon', 'about', 'after', 'before', 'between', 'during',
  'under', 'over', 'following', 'statements', 'statement', 'consider', 'correct',
  'incorrect', 'choose', 'select', 'option', 'answer', 'given', 'below', 'true', 'false',
  'respect', 'reference', 'regarding', 'according', 'find', 'value', 'calculate', 'among',
]);

export const COGNITIVE_LENSES: string[] = [
  'Multi-statement evaluation (Consider I, II, III — how many/which are correct)',
  'Assertion-Reason causal trap testing subtle necessary vs sufficient conditions',
  'Applied numerical / quantitative calculation with unit, sign, or boundary traps',
  'Match-the-Following pairs combining 4 distinct sub-concepts or thinkers',
  'Exception, odd-one-out, and edge-case rule reversal',
  'Chronological ordering, sequence ranking, or directional hierarchy',
  'Comparative contrast between two easily confused theories, articles, or mechanisms',
  'Mini case-study / scenario diagnosis requiring 2-step synthesis',
  'Data / graph / table interpretation style analytical deduction',
  'Inverse problem: deduce the cause, author, reagent, or condition from the outcome',
  'Boundary / limiting case analysis under altered assumptions',
  'Direct policy / law / principle application to a realistic novel situation',
];

export function fnv1a32(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function normalizeStem(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stemTokens(text: string): Set<string> {
  const words = normalizeStem(text).split(' ');
  const set = new Set<string>();
  for (const w of words) {
    if (w.length >= 3 && !STOP_WORDS.has(w)) {
      set.add(w);
    }
  }
  return set;
}

export function stemHash(text: string): string {
  const norm = normalizeStem(text).slice(0, 220);
  return fnv1a32(norm);
}

export function loadSeenHashSet(): Set<string> {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function recordSeenHashes(stems: string[]): void {
  if (stems.length === 0) return;
  try {
    const existing = loadSeenHashSet();
    for (const stem of stems) {
      if (stem && stem.trim().length > 10) {
        existing.add(stemHash(stem));
      }
    }
    const list = Array.from(existing);
    const trimmed = list.length > MAX_STORED_HASHES ? list.slice(list.length - MAX_STORED_HASHES) : list;
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSeenHashHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSeenHashCount(): number {
  return loadSeenHashSet().size;
}

/**
 * Checks if a candidate question stem duplicates or closely rewords any stem in tokenList
 * using fast Jaccard overlap over significant content words.
 */
export function isNearDuplicate(
  candidateTokens: Set<string>,
  existingTokenLists: Set<string>[],
  threshold = 0.62,
): boolean {
  if (candidateTokens.size < 4) return false;
  for (const prev of existingTokenLists) {
    if (prev.size < 4) continue;
    // Quick size bound pruning: max possible Jaccard is min/max
    const minLen = Math.min(candidateTokens.size, prev.size);
    const maxLen = Math.max(candidateTokens.size, prev.size);
    if (minLen / maxLen < threshold) continue;

    let overlap = 0;
    const smaller = candidateTokens.size <= prev.size ? candidateTokens : prev;
    const larger = candidateTokens.size <= prev.size ? prev : candidateTokens;
    for (const w of smaller) {
      if (larger.has(w)) overlap += 1;
    }
    const union = candidateTokens.size + prev.size - overlap;
    if (union > 0 && overlap / union >= threshold) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic shard selector for a batch inside a mock test so every batch covers a
 * distinct syllabus sub-topic and cognitive questioning style with zero overlap.
 */
export function pickBatchShard(
  focusTopics: string[],
  testNumber: number,
  batchIndex: number,
): { shardTopic: string; cognitiveLens: string; seedTag: string } {
  const safeTopics = focusTopics.length > 0 ? focusTopics : ['Core Syllabus'];
  const topicIdx = (testNumber * 3 + batchIndex * 5) % safeTopics.length;
  // Pair a secondary topic when multiple exist to guarantee rich synthesis across large 75/100Q sets
  const secondIdx = (topicIdx + 1 + (batchIndex % Math.max(1, safeTopics.length - 1))) % safeTopics.length;
  const primary = safeTopics[topicIdx];
  const secondary = safeTopics[secondIdx];
  const shardTopic =
    safeTopics.length > 1 && primary !== secondary
      ? `${primary} (cross-linked with ${secondary})`
      : primary;

  const cognitiveLens = COGNITIVE_LENSES[(testNumber * 7 + batchIndex) % COGNITIVE_LENSES.length];
  const seedTag = `S${testNumber}-B${batchIndex + 1}-${fnv1a32(`${shardTopic}|${cognitiveLens}|${testNumber}|${batchIndex}`).slice(0, 5).toUpperCase()}`;

  return { shardTopic, cognitiveLens, seedTag };
}
