// Question types beyond coding problems: what to ask the model for and how to label its answer.

import type { FormattedSolution, ProblemInfo } from "./openaiRequestBuilder";

export type QuestionType = "coding" | "sql" | "system_design" | "behavioral";

export interface QuestionMode {
  id: QuestionType;
  label: string;
  description: string;
  /** Language of the answer block. `null` means the user's chosen coding language. */
  answerLanguage: string | null;
  /** Section titles shown in the app, in the order the model is asked for them. */
  sections: { answer: string; points: string; notes: [string, string] };
}

export const QUESTION_MODES: Record<QuestionType, QuestionMode> = {
  coding: {
    id: "coding",
    label: "Coding",
    description: "Algorithm and data-structure problems, solved in your chosen language.",
    answerLanguage: null,
    sections: { answer: "Solution", points: "My Thoughts", notes: ["Time", "Space"] }
  },
  sql: {
    id: "sql",
    label: "SQL",
    description: "Database questions, answered with one query and how it performs.",
    answerLanguage: "sql",
    sections: {
      answer: "Query",
      points: "How it works",
      notes: ["Performance and indexes", "Edge cases"]
    }
  },
  system_design: {
    id: "system_design",
    label: "System design",
    description: "Design questions, answered with requirements, components, and trade-offs.",
    answerLanguage: "markdown",
    sections: {
      answer: "Design",
      points: "Key decisions",
      notes: ["Scale estimates", "Bottlenecks and trade-offs"]
    }
  },
  behavioral: {
    id: "behavioral",
    label: "Behavioral",
    description: "Experience questions, answered as a structure to fill with your own story.",
    answerLanguage: "markdown",
    sections: {
      answer: "Answer outline (STAR)",
      points: "Points to emphasize",
      notes: ["Likely follow-up questions", "Pitfalls to avoid"]
    }
  }
};

export const QUESTION_TYPES = Object.keys(QUESTION_MODES) as QuestionType[];

export function sanitizeQuestionType(value: unknown): QuestionType {
  return typeof value === "string" && (QUESTION_TYPES as string[]).includes(value)
    ? (value as QuestionType)
    : "coding";
}

/** The language the answer is written in: the mode's own, or the user's coding language. */
export function answerLanguage(type: QuestionType, codingLanguage: string): string {
  return QUESTION_MODES[type].answerLanguage ?? codingLanguage;
}

const EXTRACTION_SUBJECT: Record<Exclude<QuestionType, "coding">, string> = {
  sql: "a SQL or database interview question. Put the question in problem_statement, the table schemas and rules in constraints, and any sample rows and expected result in example_input and example_output",
  system_design:
    "a system design interview question. Put the question in problem_statement and any stated requirements or scale numbers in constraints; leave example_input and example_output empty",
  behavioral:
    "a behavioral interview question. Put the question in problem_statement and any stated context about the role or company in constraints; leave example_input and example_output empty"
};

/**
 * Instruction for reading a non-coding question from screenshots.
 * Returns `null` for coding, which keeps its own extraction prompts.
 */
export function buildExtractionInstruction(type: QuestionType): string | null {
  if (type === "coding") return null;
  return `You are an interview question interpreter. The screenshots show ${EXTRACTION_SUBJECT[type]}. Return the information in JSON format with these string fields: problem_statement, constraints, example_input, example_output. Just return the structured JSON without any other text.`;
}

const ANSWER_REQUEST: Record<Exclude<QuestionType, "coding">, string> = {
  sql: "One correct, readable SQL query that answers the question. Use standard SQL unless the question names a dialect, and add short comments for non-obvious steps.",
  system_design:
    "A design an interviewer can follow, with these parts in order: functional requirements, non-functional requirements, API, data model, high-level components and how a request flows through them, and how it scales. Use short lines and plain-text lists.",
  behavioral:
    "An outline in STAR order (Situation, Task, Action, Result) that the candidate fills in with their own real experience. Say what each part should contain for this question and give sentence starters. Do not invent employers, projects, or numbers; mark every place the candidate must supply a fact with [your example]."
};

const POINTS_REQUEST: Record<Exclude<QuestionType, "coding">, string> = {
  sql: "the reasoning behind the query, one step per bullet",
  system_design: "the decisions that matter most and why you made them",
  behavioral: "what the interviewer is assessing and what a strong answer shows"
};

const NOTES_REQUEST: Record<Exclude<QuestionType, "coding">, [string, string]> = {
  sql: [
    "how the query performs on large tables and which indexes help",
    "NULLs, duplicates, ties, and empty tables, and how the query handles them"
  ],
  system_design: [
    "rough numbers for traffic, storage, and bandwidth, with the assumptions behind them",
    "what breaks first under load, and the alternatives you rejected"
  ],
  behavioral: [
    "three questions the interviewer is likely to ask next",
    "common mistakes in answering this question"
  ]
};

export const MODE_SYSTEM_PROMPT =
  "You are an expert interview coach. Answer clearly and concretely, in the exact format requested.";

/**
 * Prompt for answering a non-coding question.
 * Returns `null` for coding, which keeps `buildSolutionPrompt`.
 */
export function buildModeSolutionPrompt(
  type: QuestionType,
  problemInfo: ProblemInfo
): string | null {
  if (type === "coding") return null;
  const { sections, label, answerLanguage: language } = QUESTION_MODES[type];
  const [firstNote, secondNote] = NOTES_REQUEST[type];
  const examples =
    type === "sql"
      ? `
SAMPLE DATA:
${problemInfo.example_input || "None provided."}

EXPECTED RESULT:
${problemInfo.example_output || "None provided."}
`
      : "";
  return `
Answer the following ${label.toLowerCase()} interview question.

QUESTION:
${problemInfo.problem_statement}

DETAILS:
${problemInfo.constraints || "None provided."}
${examples}
Respond in exactly this format, with these four headings:

${sections.answer}:
\`\`\`${language}
${ANSWER_REQUEST[type]} Put the whole answer in this one block and do not use code fences inside it.
\`\`\`

${sections.points}:
- A bullet list of ${POINTS_REQUEST[type]}.

${sections.notes[0]}:
One short paragraph on ${firstNote}.

${sections.notes[1]}:
One short paragraph on ${secondNote}.
`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Text under `heading`, up to the next of `headings` or the end. A heading needs a colon
 * or its own line, so a sentence that merely starts with a heading's words is not one.
 */
function sectionText(content: string, heading: string, headings: string[]): string {
  const marker = (title: string) =>
    `(?:^|\\n)[ \\t]*(?:\\d+[.)][ \\t]*)?[#*_ \\t]*${escapeRegExp(title)}[*_ \\t]*(?::[*_ \\t]*|[#*_ \\t]*(?=\\r?\\n|$))`;
  const start = content.match(new RegExp(marker(heading), "i"));
  if (!start || start.index === undefined) return "";
  const rest = content.slice(start.index + start[0].length);
  const ends = headings
    .filter((title) => title !== heading)
    .map((title) => rest.search(new RegExp(marker(title), "i")))
    .filter((index) => index !== -1);
  return (ends.length ? rest.slice(0, Math.min(...ends)) : rest).trim();
}

function bulletLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
}

/**
 * Reads a response to `buildModeSolutionPrompt`. The two notes are carried in the
 * `time_complexity` and `space_complexity` fields, which the app labels per mode.
 * Returns `null` for coding, which keeps `parseSolutionResponse`.
 */
export function parseModeSolutionResponse(
  type: QuestionType,
  content: string
): FormattedSolution | null {
  if (type === "coding") return null;
  const { sections } = QUESTION_MODES[type];
  const headings = [sections.answer, sections.points, ...sections.notes];
  const fence = content.match(/```[\w+#-]*[ \t]*\r?\n([\s\S]*?)```/);
  const outside = fence ? content.replace(fence[0], "") : content;
  const answer = fence
    ? fence[1].trim()
    : sectionText(content, sections.answer, headings) || content.trim();
  const points = bulletLines(sectionText(outside, sections.points, headings));
  return {
    code: answer,
    thoughts: points,
    time_complexity: sectionText(outside, sections.notes[0], headings),
    space_complexity: sectionText(outside, sections.notes[1], headings)
  };
}
