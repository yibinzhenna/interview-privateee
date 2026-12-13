// Pure helpers for the benchmark: build the prompt and the case runner for a
// problem, score what the run printed, and summarize results per model.

import type { ProblemInfo } from "../electron/openaiRequestBuilder";
import type { RunOutput } from "../electron/solutionVerifier";
import type { BenchmarkProblem, CompareMode } from "./problems";

export const BENCHMARK_LANGUAGES = ["python", "javascript"] as const;
export type BenchmarkLanguage = (typeof BENCHMARK_LANGUAGES)[number];

const RESULT_MARKER = "__BENCHMARK_RESULTS__";

export function isBenchmarkLanguage(value: string): value is BenchmarkLanguage {
  return (BENCHMARK_LANGUAGES as readonly string[]).includes(value);
}

export function toProblemInfo(problem: BenchmarkProblem): ProblemInfo {
  const first = problem.cases[0];
  const signature = `solve(${problem.params.join(", ")})`;
  return {
    problem_statement: `${problem.title}. ${problem.statement}\n\nWrite one top-level function named \`${signature}\` that returns the answer. Do not wrap it in a class, read input, or print output.`,
    constraints: problem.constraints,
    example_input: problem.params
      .map((name, i) => `${name} = ${JSON.stringify(first.args[i])}`)
      .join(", "),
    example_output: JSON.stringify(first.expected)
  };
}

/** Code appended to a solution: calls `solve` on every case and prints the results. */
export function buildCaseRunner(problem: BenchmarkProblem, language: BenchmarkLanguage): string {
  // A JSON string literal is also a valid Python and JavaScript string literal.
  const cases = JSON.stringify(JSON.stringify(problem.cases.map((c) => c.args)));
  if (language === "python") {
    return `
import json as _bench_json
if "solve" not in globals() and "Solution" in globals():
    solve = Solution().solve
_bench_out = []
for _bench_args in _bench_json.loads(${cases}):
    try:
        _bench_out.append({"ok": True, "value": solve(*_bench_args)})
    except Exception as _bench_error:
        _bench_out.append({"ok": False, "error": repr(_bench_error)[:200]})
print("\\n${RESULT_MARKER}" + _bench_json.dumps(_bench_out, default=list))
`;
  }
  return `
;(() => {
  const out = JSON.parse(${cases}).map((args) => {
    try {
      return { ok: true, value: solve(...args) };
    } catch (error) {
      return { ok: false, error: String(error).slice(0, 200) };
    }
  });
  console.log("\\n${RESULT_MARKER}" + JSON.stringify(out));
})();
`;
}

function canonical(value: unknown, depth: number): unknown {
  if (!Array.isArray(value) || depth === 0) return value;
  return value
    .map((item) => canonical(item, depth - 1))
    .map((item) => JSON.stringify(item))
    .sort()
    .map((item) => (item === undefined ? null : JSON.parse(item)));
}

export function answersMatch(actual: unknown, expected: unknown, mode: CompareMode): boolean {
  const depth = mode === "exact" ? 0 : mode === "unordered" ? 1 : 2;
  return JSON.stringify(canonical(actual, depth)) === JSON.stringify(canonical(expected, depth));
}

export interface ProblemScore {
  passed: boolean;
  passedCases: number;
  totalCases: number;
  error?: string;
}

/** `output` is null when no runtime for the language is installed. */
export function scoreRun(problem: BenchmarkProblem, output: RunOutput | null): ProblemScore {
  const totalCases = problem.cases.length;
  const fail = (error: string): ProblemScore => ({ passed: false, passedCases: 0, totalCases, error });
  if (!output) return fail("No runtime for this language is installed.");
  if (output.timedOut) return fail("Timed out.");

  const at = output.stdout.lastIndexOf(RESULT_MARKER);
  if (at === -1) {
    return fail((output.stderr.trim().split(/\r?\n/).pop() || "The run printed no results.").slice(0, 300));
  }
  let results: { ok?: boolean; value?: unknown; error?: string }[];
  try {
    results = JSON.parse(output.stdout.slice(at + RESULT_MARKER.length).split(/\r?\n/)[0]);
  } catch {
    return fail("The run printed unreadable results.");
  }
  if (!Array.isArray(results) || results.length !== totalCases) {
    return fail("The run printed the wrong number of results.");
  }

  let passedCases = 0;
  let error: string | undefined;
  results.forEach((result, i) => {
    const expected = problem.cases[i].expected;
    if (result?.ok && answersMatch(result.value, expected, problem.compare)) {
      passedCases += 1;
    } else if (!error) {
      error = result?.ok
        ? `Case ${i + 1}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(result.value)}`.slice(0, 300)
        : `Case ${i + 1}: ${result?.error ?? "no result"}`;
    }
  });
  return { passed: passedCases === totalCases, passedCases, totalCases, error };
}

export interface BenchmarkResult {
  target: string;
  language: BenchmarkLanguage;
  problemId: string;
  difficulty: BenchmarkProblem["difficulty"];
  passed: boolean;
  /** Time the model took to answer; excludes running the code. */
  latencyMs: number;
  error?: string;
}

export interface TargetSummary {
  target: string;
  solved: number;
  total: number;
  passRate: number;
  medianLatencyMs: number;
  p90LatencyMs: number;
  byLanguage: Record<string, { solved: number; total: number }>;
  byDifficulty: Record<string, { solved: number; total: number }>;
}

export function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function tally(results: BenchmarkResult[], key: (result: BenchmarkResult) => string) {
  const out: Record<string, { solved: number; total: number }> = {};
  for (const result of results) {
    const bucket = (out[key(result)] ??= { solved: 0, total: 0 });
    bucket.total += 1;
    if (result.passed) bucket.solved += 1;
  }
  return out;
}

/** One row per target, best first: highest pass rate, then lowest median latency. */
export function summarize(results: BenchmarkResult[]): TargetSummary[] {
  const targets = [...new Set(results.map((result) => result.target))];
  return targets
    .map((target) => {
      const rows = results.filter((result) => result.target === target);
      const solved = rows.filter((row) => row.passed).length;
      const latencies = rows.map((row) => row.latencyMs);
      return {
        target,
        solved,
        total: rows.length,
        passRate: rows.length ? solved / rows.length : 0,
        medianLatencyMs: median(latencies),
        p90LatencyMs: percentile(latencies, 0.9),
        byLanguage: tally(rows, (row) => row.language),
        byDifficulty: tally(rows, (row) => row.difficulty)
      };
    })
    .sort((a, b) => b.passRate - a.passRate || a.medianLatencyMs - b.medianLatencyMs);
}

export function formatReport(summaries: TargetSummary[], results: BenchmarkResult[]): string {
  const fraction = (bucket?: { solved: number; total: number }) =>
    bucket ? `${bucket.solved}/${bucket.total}` : "-";
  const languages = [...new Set(results.map((result) => result.language))];
  const difficulties = ["easy", "medium", "hard"].filter((level) =>
    results.some((result) => result.difficulty === level)
  );
  const header = ["Model", "Solved", "Pass rate", ...languages, ...difficulties, "Median", "p90"];
  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...summaries.map((summary) =>
      `| ${[
        summary.target,
        `${summary.solved}/${summary.total}`,
        `${(summary.passRate * 100).toFixed(1)}%`,
        ...languages.map((language) => fraction(summary.byLanguage[language])),
        ...difficulties.map((level) => fraction(summary.byDifficulty[level])),
        `${Math.round(summary.medianLatencyMs)} ms`,
        `${Math.round(summary.p90LatencyMs)} ms`
      ].join(" | ")} |`
    )
  ];
  const failures = results.filter((result) => !result.passed);
  if (failures.length) {
    lines.push("", "Failures:");
    for (const failure of failures) {
      lines.push(`- ${failure.target} / ${failure.language} / ${failure.problemId}: ${failure.error ?? "wrong answer"}`);
    }
  }
  return lines.join("\n");
}
