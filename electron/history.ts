// history.ts
// Saved problems, spaced-repetition scheduling, and weak-topic stats.
// Pure functions, no Electron or file-system dependencies.
import type { ProblemInfo } from "./openaiRequestBuilder";

export type Grade = "again" | "hard" | "good" | "easy";
export const GRADES: Grade[] = ["again", "hard", "good", "easy"];

export interface HistoryEntry {
  id: string;
  title: string;
  problem_statement: string;
  constraints?: string;
  example_input?: string;
  example_output?: string;
  language: string;
  code: string;
  topics: string[];
  createdAt: number;
  /** Number of times the problem was graded. */
  reviewCount: number;
  /** Number of "again" or "hard" grades. */
  struggles: number;
  intervalDays: number;
  ease: number;
  dueAt: number;
  lastGrade?: Grade;
}

export interface TopicStat {
  topic: string;
  problems: number;
  reviews: number;
  struggles: number;
}

export const MAX_HISTORY_ENTRIES = 200;
export const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const START_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_INTERVAL_DAYS = 365;

const TOPIC_PATTERNS: [string, RegExp][] = [
  ["dynamic programming", /\bdp\b|dynamic programming|memo(ize|ization)?|lru_cache|\btabulation\b/i],
  ["binary search", /binary search|bisect|\bmid\s*=|lower_bound|upper_bound/i],
  ["two pointers", /two[- ]pointers?|\bleft\b[\s\S]{0,200}\bright\b/i],
  ["sliding window", /sliding window|\bwindow\b/i],
  ["hash map", /hash ?(map|table|set)|\bdict\(|defaultdict|Counter\(|new Map\(|new Set\(|unordered_(map|set)|HashMap|HashSet|=\s*\{\}/],
  ["graph", /\bgraph\b|\bbfs\b|\bdfs\b|adjacen|topological|dijkstra|union[- ]find/i],
  ["tree", /\btree\b|TreeNode|\broot\b|\bbst\b|\btrie\b/i],
  ["linked list", /linked list|ListNode|\.next\b/i],
  ["heap", /\bheap|priority[_ ]?queue|PriorityQueue/i],
  ["stack", /\bstack\b|parenthes/i],
  ["backtracking", /backtrack|permutation|combination|subsets?\b/i],
  ["sorting", /\bsort(ed|ing)?\b|\.sort\(/i],
  ["greedy", /\bgreedy\b/i],
  ["intervals", /\bintervals?\b/i],
  ["matrix", /\bmatrix\b|\bgrid\b/i],
  ["bit manipulation", /\bxor\b|bitwise|\bbitmask\b|<<|>>/i],
  ["string", /\bsubstring\b|\bpalindrome\b|\banagram\b/i]
];

/** Guesses the topics of a problem from its statement and solution, without a model call. */
export function detectTopics(problemStatement: string, code: string): string[] {
  const haystack = `${problemStatement}\n${code}`;
  const topics = TOPIC_PATTERNS.filter(([, pattern]) => pattern.test(haystack)).map(
    ([topic]) => topic
  );
  return topics.length > 0 ? topics.slice(0, 4) : ["other"];
}

function text(value: unknown): string | undefined {
  if (value == null) return undefined;
  const result = (typeof value === "string" ? value : JSON.stringify(value)).trim();
  return result || undefined;
}

const DETAIL_KEYS = ["constraints", "example_input", "example_output"] as const;

/** The constraints and examples that were extracted, as text. Missing ones are left out. */
function details(problemInfo: Pick<ProblemInfo, (typeof DETAIL_KEYS)[number]>): Partial<Pick<HistoryEntry, (typeof DETAIL_KEYS)[number]>> {
  const result: Partial<Pick<HistoryEntry, (typeof DETAIL_KEYS)[number]>> = {};
  for (const key of DETAIL_KEYS) {
    const value = text(problemInfo[key]);
    if (value) result[key] = value;
  }
  return result;
}

function normalize(statement: string): string {
  return statement.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Stable id for a problem, so solving it again updates the same entry (FNV-1a). */
export function problemId(problemStatement: string): string {
  let hash = 0x811c9dc5;
  for (const char of normalize(problemStatement)) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function titleFor(problemStatement: string): string {
  const line = problemStatement.trim().split(/\r?\n/)[0]?.trim() ?? "";
  const sentence = line.split(/(?<=[.?!])\s/)[0] || line;
  return sentence.length > 80 ? `${sentence.slice(0, 77)}...` : sentence || "Untitled problem";
}

export function createEntry(
  problemInfo: ProblemInfo,
  language: string,
  code: string,
  now: number,
  topics?: string[]
): HistoryEntry | null {
  const statement =
    typeof problemInfo?.problem_statement === "string" ? problemInfo.problem_statement.trim() : "";
  if (!statement || typeof code !== "string" || !code.trim()) return null;
  return {
    id: problemId(statement),
    title: titleFor(statement),
    problem_statement: statement,
    ...details(problemInfo),
    language,
    code,
    topics: topics?.length ? topics : detectTopics(statement, code),
    createdAt: now,
    reviewCount: 0,
    struggles: 0,
    intervalDays: 0,
    ease: START_EASE,
    dueAt: now + DAY_MS
  };
}

/**
 * Adds an entry, newest first. Solving a saved problem again keeps its review schedule,
 * and keeps the saved code too when the new code failed the examples.
 */
export function upsertEntry(
  entries: HistoryEntry[],
  entry: HistoryEntry,
  failedExamples = false
): HistoryEntry[] {
  const existing = entries.find((item) => item.id === entry.id);
  const merged: HistoryEntry = !existing
    ? entry
    : failedExamples
    ? existing
    : {
        ...existing,
        // The example input and output are a pair: a new half replaces both saved halves.
        ...(entry.example_input || entry.example_output
          ? { example_input: undefined, example_output: undefined }
          : {}),
        ...details(entry),
        language: entry.language,
        code: entry.code,
        topics: entry.topics
      };
  return [merged, ...entries.filter((item) => item.id !== entry.id)].slice(0, MAX_HISTORY_ENTRIES);
}

/** Simplified SM-2: the interval grows with each good review and resets on "again". */
export function scheduleReview(entry: HistoryEntry, grade: Grade, now: number): HistoryEntry {
  const first = entry.reviewCount === 0 || entry.intervalDays === 0;
  let ease = entry.ease;
  let intervalDays: number;
  if (grade === "again") {
    ease -= 0.2;
    intervalDays = 0;
  } else if (grade === "hard") {
    ease -= 0.15;
    intervalDays = first ? 1 : entry.intervalDays * 1.2;
  } else if (grade === "good") {
    intervalDays = first ? 2 : entry.intervalDays * ease;
  } else {
    ease += 0.15;
    intervalDays = first ? 4 : entry.intervalDays * ease * 1.3;
  }
  ease = Math.max(MIN_EASE, ease);
  intervalDays = Math.min(MAX_INTERVAL_DAYS, Math.round(intervalDays));
  return {
    ...entry,
    ease,
    intervalDays,
    reviewCount: entry.reviewCount + 1,
    struggles: entry.struggles + (grade === "again" || grade === "hard" ? 1 : 0),
    lastGrade: grade,
    dueAt: intervalDays === 0 ? now + RETRY_MS : now + intervalDays * DAY_MS
  };
}

/** Entries due for review, most overdue first. */
export function dueEntries(entries: HistoryEntry[], now: number): HistoryEntry[] {
  return entries.filter((entry) => entry.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
}

/** Per-topic totals, weakest topic first (highest share of struggled reviews). */
export function topicStats(entries: HistoryEntry[]): TopicStat[] {
  const stats = new Map<string, TopicStat>();
  for (const entry of entries) {
    for (const topic of entry.topics) {
      const stat = stats.get(topic) ?? { topic, problems: 0, reviews: 0, struggles: 0 };
      stat.problems += 1;
      stat.reviews += entry.reviewCount;
      stat.struggles += entry.struggles;
      stats.set(topic, stat);
    }
  }
  const rate = (stat: TopicStat) => (stat.reviews ? stat.struggles / stat.reviews : 0);
  return [...stats.values()].sort(
    (a, b) => rate(b) - rate(a) || b.struggles - a.struggles || b.problems - a.problems
  );
}

function isEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    ["id", "title", "problem_statement", "language", "code"].every(
      (key) => typeof entry[key] === "string"
    ) &&
    DETAIL_KEYS.every((key) => entry[key] === undefined || typeof entry[key] === "string") &&
    ["createdAt", "reviewCount", "struggles", "intervalDays", "ease", "dueAt"].every((key) =>
      Number.isFinite(entry[key])
    ) &&
    Array.isArray(entry.topics) &&
    entry.topics.every((topic) => typeof topic === "string")
  );
}

/** Reads a saved history file, dropping anything malformed. */
export function parseHistory(raw: string): HistoryEntry[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, MAX_HISTORY_ENTRIES) : [];
  } catch {
    return [];
  }
}

export function isGrade(value: unknown): value is Grade {
  return typeof value === "string" && (GRADES as string[]).includes(value);
}
