// Compares a solution with a brute-force version on random small inputs, to
// catch bugs that the problem's own examples miss.
import type { ProblemInfo } from "./openaiRequestBuilder";
import {
  exampleText,
  extractCodeBlock,
  isVerifiableLanguage,
  runProgram
} from "./solutionVerifier";

export interface Counterexample {
  input: string;
  expected: string;
  actual: string;
}

export interface StressResult {
  status: "passed" | "failed" | "error" | "unsupported";
  /** Random inputs on which the two versions were compared. */
  cases: number;
  counterexample?: Counterexample;
  /** A corrected solution that agrees with the brute-force version. */
  fixedCode?: string;
  message?: string;
  sandboxed?: boolean;
}

export const STRESS_CASES = 300;

export function buildStressPrompt(
  problemInfo: ProblemInfo,
  language: string,
  code: string
): string {
  return `Write a randomized stress test in ${language} for the solution below. Your code is appended to the end of the solution file and run as one program, so do not repeat or redefine the solution.

PROBLEM STATEMENT:
${problemInfo.problem_statement}

CONSTRAINTS:
${exampleText(problemInfo.constraints).trim() || "No specific constraints provided."}

SOLUTION:
\`\`\`${language}
${code}
\`\`\`

Write three things:
1. A brute-force reference, under a name the solution does not use. Make it the simplest obviously correct method (try everything), with no regard for speed, and do not reuse the solution's idea or call the solution.
2. A generator of random valid inputs using a random generator seeded with 12345. Keep inputs tiny (sizes 0 to 8, small values, respecting the constraints) so the brute force is fast, and include edge cases such as empty, single-element, duplicate, and negative values where the constraints allow them.
3. A loop over ${STRESS_CASES} generated inputs that stops after 5 seconds. Give each version its own deep copy of the input, and compare the results (ignoring order only if the problem says any order is accepted).

Output rules:
- On the first input where the results differ, or where the solution throws, print exactly one line "STRESS FAIL " followed by a JSON object on the same line: {"input": "...", "expected": "...", "actual": "..."}, where each value is a short string, expected is the brute-force result, and actual is the solution's result or its exception text. Then stop.
- At the very end, always print exactly one line "STRESS DONE <n>", where <n> is the number of inputs compared.
- If the problem has several valid answers, compare what makes an answer valid rather than the exact value.
- Use only the standard library. Do not read files, use the network, or read stdin.
- If the solution is a standalone program that reads its input from stdin, replace stdin with each generated input and capture stdout before invoking the program's entry point.
- Return only the appended code in one fenced code block.`;
}

export function buildStressRepairPrompt(
  problemInfo: ProblemInfo,
  language: string,
  code: string,
  counterexample: Counterexample
): string {
  return `This ${language} solution gives a different result from a brute-force version on the input below. Fix the solution.

PROBLEM STATEMENT:
${problemInfo.problem_statement}

CONSTRAINTS:
${exampleText(problemInfo.constraints).trim() || "No specific constraints provided."}

CURRENT SOLUTION:
\`\`\`${language}
${code}
\`\`\`

FAILING INPUT: ${counterexample.input}
BRUTE-FORCE RESULT: ${counterexample.expected}
SOLUTION RESULT: ${counterexample.actual}

Keep the same function, class, and method names and signatures. Return only the corrected solution in one fenced code block.`;
}

function short(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

export function parseStressOutput(stdout: string): {
  cases: number | null;
  counterexample?: Counterexample;
} {
  let cases: number | null = null;
  let counterexample: Counterexample | undefined;
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    const done = line.match(/^STRESS DONE (\d+)$/);
    if (done) cases = Number(done[1]);
    const fail = line.match(/^STRESS FAIL\s+(.*)$/);
    if (!fail || counterexample) continue;
    try {
      const parsed = JSON.parse(fail[1]) as Record<string, unknown>;
      counterexample = {
        input: short(parsed.input),
        expected: short(parsed.expected),
        actual: short(parsed.actual)
      };
    } catch {
      counterexample = { input: short(fail[1]), expected: "", actual: "" };
    }
  }
  return { cases, counterexample };
}

export interface StressOptions {
  problemInfo: ProblemInfo;
  language: string;
  code: string;
  complete: (prompt: string) => Promise<string>;
  run?: typeof runProgram;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export async function stressTest(options: StressOptions): Promise<StressResult> {
  const { problemInfo, language, code, complete, signal } = options;
  const run = options.run ?? runProgram;
  if (!isVerifiableLanguage(language)) {
    return {
      status: "unsupported",
      cases: 0,
      message: `Stress testing is not available for ${language} yet.`
    };
  }

  const missing: StressResult = {
    status: "unsupported",
    cases: 0,
    message: `No ${language} runtime was found on this machine.`
  };
  // Find out that nothing can run before paying for a model call.
  if (!(await run(language, "", { timeoutMs: options.timeoutMs ?? 20000, signal }))) {
    return missing;
  }

  const harness = extractCodeBlock(await complete(buildStressPrompt(problemInfo, language, code)));
  const attempt = async (candidate: string): Promise<StressResult> => {
    if (signal?.aborted) throw new Error("Processing was canceled by the user.");
    const output = await run(language, `${candidate}\n\n${harness}\n`, {
      timeoutMs: options.timeoutMs ?? 20000,
      signal
    });
    if (!output) return missing;
    const sandboxed = Boolean(output.sandboxed);
    const { cases, counterexample } = parseStressOutput(output.stdout);
    if (counterexample) {
      return { status: "failed", cases: cases ?? 0, counterexample, sandboxed };
    }
    // Without the final line the run stopped early, so nothing was proven.
    if (cases === null || cases === 0 || output.timedOut || output.exitCode !== 0) {
      return {
        status: "error",
        cases: cases ?? 0,
        sandboxed,
        message: output.timedOut
          ? "The stress test timed out."
          : (output.stderr.trim().split(/\r?\n/).pop() || "The stress test produced no result.").slice(0, 300)
      };
    }
    return { status: "passed", cases, sandboxed };
  };

  const first = await attempt(code);
  if (first.status !== "failed" || !first.counterexample) return first;

  const fixed = extractCodeBlock(
    await complete(buildStressRepairPrompt(problemInfo, language, code, first.counterexample))
  );
  if (!fixed || fixed === code) return first;
  const second = await attempt(fixed);
  // A fix only counts if its run got as far as the input that failed.
  const reachedFailure = second.cases >= STRESS_CASES || second.cases > first.cases;
  return second.status === "passed" && reachedFailure ? { ...first, fixedCode: fixed } : first;
}
