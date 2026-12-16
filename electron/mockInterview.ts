// mockInterview.ts
// Prompts and parsers for a timed practice interview: the model sets a problem,
// plays the interviewer, and scores the session. Pure functions, no Electron dependencies.

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const INTERVIEW_MINUTES: Record<Difficulty, number> = { easy: 20, medium: 30, hard: 45 };

export interface MockProblem {
  title: string;
  statement: string;
  constraints: string;
  examples: string[];
}

export interface MockTurn {
  role: "candidate" | "interviewer";
  text: string;
}

export const SCORE_AREAS = [
  "problem_solving",
  "correctness",
  "complexity",
  "communication"
] as const;
export type ScoreArea = (typeof SCORE_AREAS)[number];

export const VERDICTS = ["strong hire", "hire", "lean hire", "lean no hire", "no hire"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface Scorecard {
  scores: Record<ScoreArea, number>;
  verdict: Verdict;
  summary: string;
  strengths: string[];
  improvements: string[];
}

export const MAX_TURN_LENGTH = 8000;
export const MAX_TURNS = 40;
const MAX_TOPIC_LENGTH = 80;

export function isDifficulty(value: unknown): value is Difficulty {
  return DIFFICULTIES.includes(value as Difficulty);
}

function text(value: unknown): string {
  if (value == null) return "";
  return (typeof value === "string" ? value : JSON.stringify(value)).trim();
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(text).filter(Boolean);
}

function parseJsonObject(content: string): Record<string, unknown> | null {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(content.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Drops malformed turns. Only live replies use a bounded transcript. */
export function sanitizeTurns(value: unknown, { fullTranscript = false } = {}): MockTurn[] {
  if (!Array.isArray(value)) return [];
  const valid = value.filter(
    (turn): turn is MockTurn =>
      (turn?.role === "candidate" || turn?.role === "interviewer") &&
      typeof turn.text === "string" &&
      turn.text.trim() !== ""
  );
  if (fullTranscript) return valid;
  return valid
    .slice(-MAX_TURNS)
    .map((turn) => ({ role: turn.role, text: turn.text.trim().slice(0, MAX_TURN_LENGTH) }));
}

/** Returns a usable problem from untrusted input, or null. */
export function sanitizeProblem(value: unknown): MockProblem | null {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const statement = text(raw.statement);
  if (!statement) return null;
  return {
    title: text(raw.title) || "Practice problem",
    statement,
    constraints: text(raw.constraints),
    examples: stringList(raw.examples)
  };
}

export function buildMockProblemPrompt(
  difficulty: Difficulty,
  topic: string,
  avoidTitles: string[]
): string {
  const about = topic.trim().slice(0, MAX_TOPIC_LENGTH);
  const avoid = avoidTitles.slice(-30).map((title) => `- ${title.slice(0, 100)}`);
  return `You are a software engineering interviewer. Set one ${difficulty} coding interview problem${about ? ` on the topic "${about}"` : ""} that takes about ${INTERVIEW_MINUTES[difficulty]} minutes.
${avoid.length ? `\nThe candidate has just practiced these, so pick something different:\n${avoid.join("\n")}\n` : ""}
Return ONLY a JSON object, with no markdown and no text around it, in this shape:
{"title": "short name", "statement": "the full problem statement", "constraints": "input limits, one per line", "examples": ["Input: ... Output: ...", "Input: ... Output: ..."]}

Rules:
- State the problem the way an interviewer would say it: clear, but leaving edge cases for the candidate to ask about.
- Give 2 examples.
- Do not include hints, the solution, or the name of the technique.`;
}

export function parseMockProblem(content: string): MockProblem | null {
  return sanitizeProblem(parseJsonObject(content));
}

function problemBlock(problem: MockProblem): string {
  return `PROBLEM: ${problem.title}
${problem.statement}

CONSTRAINTS:
${problem.constraints || "None given."}

EXAMPLES:
${problem.examples.join("\n") || "None given."}`;
}

function transcriptBlock(turns: MockTurn[]): string {
  return (
    turns
      .map((turn) => `${turn.role === "candidate" ? "CANDIDATE" : "INTERVIEWER"}: ${turn.text}`)
      .join("\n\n") || "(nothing said yet)"
  );
}

export function buildInterviewerPrompt(
  problem: MockProblem,
  turns: MockTurn[],
  language: string,
  minutesLeft: number
): string {
  return `You are a software engineering interviewer running a coding interview. The candidate writes ${language}. About ${Math.max(0, Math.round(minutesLeft))} minutes remain.

${problemBlock(problem)}

CONVERSATION SO FAR:
${transcriptBlock(turns)}

Reply to the candidate's last message as the interviewer, in at most 80 words.

Rules:
- Answer clarifying questions about the problem plainly.
- Never give the solution, the name of the technique, or corrected code. If the candidate is stuck or asks for help, give one small nudge.
- If the candidate describes an approach, ask about its time and space complexity or an edge case it may miss.
- If the candidate gives code, ask one follow-up: a bug you see stated as a failing input, how they would test it, or how it changes under a new constraint.
- Ask one thing at a time. Do not grade or praise.`;
}

export function buildScorecardPrompt(
  problem: MockProblem,
  turns: MockTurn[],
  language: string,
  minutesUsed: number,
  minutesAllowed: number
): string {
  return `You are a software engineering interviewer writing up a coding interview. The candidate wrote ${language} and used ${Math.round(minutesUsed)} of ${minutesAllowed} minutes.

${problemBlock(problem)}

FULL CONVERSATION:
${transcriptBlock(turns)}

Return ONLY a JSON object, with no markdown and no text around it, in this shape:
{"scores": {"problem_solving": 1, "correctness": 1, "complexity": 1, "communication": 1}, "verdict": "hire", "summary": "two sentences", "strengths": ["..."], "improvements": ["..."]}

Rules:
- Each score is an integer from 1 (poor) to 5 (excellent). Judge only what the candidate wrote; if they never gave working code, correctness is 1 or 2.
- "verdict" is one of: ${VERDICTS.join(", ")}.
- "strengths" and "improvements": 1 to 3 short, specific items each, quoting what the candidate did. Each improvement says what to do differently next time.
- Be honest and calibrated to a real interview. Do not inflate.`;
}

/** Parses the model's scorecard; returns null unless every area has a 1-5 score. */
export function parseScorecard(content: string): Scorecard | null {
  const parsed = parseJsonObject(content);
  const raw = (parsed?.scores ?? {}) as Record<string, unknown>;
  const scores = {} as Record<ScoreArea, number>;
  for (const area of SCORE_AREAS) {
    const value = raw[area];
    const score = Math.round(
      typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN
    );
    if (!(score >= 1 && score <= 5)) return null;
    scores[area] = score;
  }
  const verdict = text(parsed?.verdict).toLowerCase();
  const total = SCORE_AREAS.reduce((sum, area) => sum + scores[area], 0);
  return {
    scores,
    // A missing or unknown verdict is derived from the scores instead.
    verdict: VERDICTS.includes(verdict as Verdict)
      ? (verdict as Verdict)
      : VERDICTS[Math.min(4, Math.max(0, Math.floor((20 - total) / 3.5)))],
    summary: text(parsed?.summary),
    strengths: stringList(parsed?.strengths),
    improvements: stringList(parsed?.improvements)
  };
}

/** Whole seconds elapsed since startedAt, never negative. */
export function elapsedSeconds(startedAt: number, now: number): number {
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

/** Formats seconds as m:ss; negative values are over time. */
export function formatClock(seconds: number): string {
  const whole = Math.abs(Math.trunc(seconds));
  return `${seconds < 0 ? "-" : ""}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
