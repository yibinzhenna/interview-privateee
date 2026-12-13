// followUp.ts
// Prompts and parsers for exploring a finished solution: comparing approaches
// and asking follow-up questions. Pure functions, no Electron dependencies.
import type { ProblemInfo } from "./openaiRequestBuilder";

export interface Approach {
  name: string;
  idea: string;
  time_complexity: string;
  space_complexity: string;
  tradeoffs: string;
  code: string;
}

export interface FollowUpTurn {
  question: string;
  answer: string;
}

/** Progressive hints, weakest first, and a script for explaining the solution aloud. */
export interface Coaching {
  hints: string[];
  talk_through: string[];
}

export const MAX_FOLLOW_UP_TURNS = 6;
export const MAX_QUESTION_LENGTH = 2000;

function text(value: unknown): string {
  if (value == null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

function problemBlock(problemInfo: ProblemInfo, language: string, code: string): string {
  return `PROBLEM STATEMENT:
${text(problemInfo.problem_statement)}

CONSTRAINTS:
${text(problemInfo.constraints) || "No specific constraints provided."}

EXAMPLE INPUT:
${text(problemInfo.example_input) || "No example input provided."}

EXAMPLE OUTPUT:
${text(problemInfo.example_output) || "No example output provided."}

LANGUAGE: ${language}

CURRENT SOLUTION:
\`\`\`${language}
${code}
\`\`\``;
}

export function buildApproachesPrompt(
  problemInfo: ProblemInfo,
  language: string,
  code: string
): string {
  return `You are an expert coding interview coach. Compare the distinct ways to solve this problem, from the simplest brute force to the optimal one, so the candidate can explain how they got from one to the next.

${problemBlock(problemInfo, language, code)}

Return ONLY a JSON object, with no markdown and no text around it, in this shape:
{"approaches": [{"name": "Brute force", "idea": "one or two sentences on how it works", "time_complexity": "O(...) and why", "space_complexity": "O(...) and why", "tradeoffs": "when you would pick it and what it costs", "code": "complete ${language} code"}]}

Rules:
- Give 2 to 3 approaches that differ in algorithm, ordered from simplest to most efficient.
- If the current solution is already one of them, include it unchanged.
- Each "code" value must be a complete, runnable ${language} solution.`;
}

export function buildCoachingPrompt(
  problemInfo: ProblemInfo,
  language: string,
  code: string
): string {
  return `You are an expert coding interview coach. The candidate wants to solve this problem themselves. Using the reference solution below, write hints that lead them to it without giving it away, and a script for explaining it aloud to an interviewer.

${problemBlock(problemInfo, language, code)}

Return ONLY a JSON object, with no markdown and no text around it, in this shape:
{"hints": ["...", "...", "...", "..."], "talk_through": ["...", "..."]}

Rules:
- "hints": 3 to 4 hints, each one sentence, each revealing more than the one before. The first only points at what to notice in the problem. The last names the data structure or technique and the key step. No hint contains code.
- "talk_through": 4 to 6 short first-person sentences to say aloud, in order: restate the problem, ask about edge cases, describe the brute force and its cost, describe the better approach, state the complexity, name what to test.`;
}

export function buildFollowUpPrompt(
  problemInfo: ProblemInfo,
  language: string,
  code: string,
  history: FollowUpTurn[],
  question: string
): string {
  const earlier = history
    .slice(-MAX_FOLLOW_UP_TURNS)
    .map((turn) => `Q: ${turn.question}\nA: ${turn.answer}`)
    .join("\n\n");
  return `You are an expert coding interview coach. Answer the candidate's follow-up question about this problem and solution, the way a strong candidate would answer an interviewer.

${problemBlock(problemInfo, language, code)}
${earlier ? `\nEARLIER QUESTIONS:\n${earlier}\n` : ""}
QUESTION:
${question.trim().slice(0, MAX_QUESTION_LENGTH)}

Answer directly in at most 150 words. If the answer needs changed code, include the complete updated ${language} code in one fenced code block.`;
}

function stripFence(content: string): string {
  const fenced = content.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return fenced ? fenced[1] : content.trim();
}

function parseJsonObject(content: string): Record<string, unknown> | null {
  const body = stripFence(content);
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(body.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => text(item).trim()).filter(Boolean);
}

/** Parses the model's coaching JSON; returns null when it has no hints. */
export function parseCoachingResponse(content: string): Coaching | null {
  const parsed = parseJsonObject(content);
  const hints = stringList(parsed?.hints);
  if (hints.length === 0) return null;
  return { hints, talk_through: stringList(parsed?.talk_through) };
}

/** Parses the model's approaches JSON; returns [] when nothing usable is found. */
export function parseApproachesResponse(content: string): Approach[] {
  const list = parseJsonObject(content)?.approaches;
  if (!Array.isArray(list)) return [];
  const approaches: Approach[] = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const name = text(record.name).trim();
    const code = text(record.code).trim();
    if (!name || !code) continue;
    approaches.push({
      name,
      idea: text(record.idea).trim(),
      time_complexity: text(record.time_complexity).trim(),
      space_complexity: text(record.space_complexity).trim(),
      tradeoffs: text(record.tradeoffs).trim(),
      code
    });
  }
  return approaches;
}

export type AnswerPart =
  | { type: "text"; text: string }
  | { type: "code"; text: string; language: string };

/** Splits an answer into prose and fenced code so the UI can highlight the code. */
export function splitAnswer(answer: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  const fence = /```([\w+#-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(answer)) !== null) {
    const before = answer.slice(last, match.index).trim();
    if (before) parts.push({ type: "text", text: before });
    parts.push({ type: "code", text: match[2].trimEnd(), language: match[1] });
    last = match.index + match[0].length;
  }
  const rest = answer.slice(last).trim();
  if (rest) parts.push({ type: "text", text: rest });
  return parts;
}
