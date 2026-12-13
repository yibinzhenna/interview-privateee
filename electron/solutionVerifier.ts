// Runs a generated solution against the problem's examples on the local machine
// and asks the model to repair it when an example fails.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSolutionResponse } from "./openaiRequestBuilder";
import type { FormattedSolution, ProblemInfo } from "./openaiRequestBuilder";
import { detectSandbox, wrapCommand } from "./sandbox";

export type VerificationStatus =
  | "passed"
  | "failed"
  | "error"
  | "unsupported"
  | "no-examples";

export interface ExampleResult {
  index: number;
  passed: boolean;
  detail?: string;
}

export interface VerificationResult {
  status: VerificationStatus;
  passed: number;
  total: number;
  repairs: number;
  examples: ExampleResult[];
  message?: string;
  /** Whether the code ran with no network and no writes outside its folder. */
  sandboxed?: boolean;
}

export interface RunOutput {
  stdout: string;
  stderr: string;
  timedOut: boolean;
  exitCode: number | null;
  sandboxed?: boolean;
}

interface Step {
  commands: string[];
  args: string[];
  /** Compile steps get a longer, fixed time limit. */
  compile?: boolean;
}

interface Runtime {
  /** The files to write: the solution and its harness, joined or side by side. */
  files: (code: string, harness: string) => { name: string; content: string }[];
  steps: (dir: string, files: string[]) => Step[];
  /** How the harness reaches the solution; null when it is appended to it. */
  separateHarness?: string;
}

const appended = (name: string) => (code: string, harness: string) => [
  { name, content: harness ? `${code}\n\n${harness}\n` : code }
];
const script = (ext: string, commands: string[], flags: string[] = []): Runtime => ({
  files: appended(`main${ext}`),
  steps: (dir) => [{ commands, args: [...flags, path.join(dir, `main${ext}`)] }]
});
const binary = (dir: string) => path.join(dir, process.platform === "win32" ? "main.exe" : "main");

/** The class a Java harness must define; unlikely to clash with a solution's class. */
export const JAVA_HARNESS_CLASS = "ExampleCheck";

function javaFileName(code: string): string {
  const match = code.match(
    /^\s*public\s+(?:(?:final|abstract|strictfp)\s+)*(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/m
  );
  return `${match ? match[1] : "Solution"}.java`;
}

// Go files must all start with the same package clause.
function goSource(code: string): string {
  return /^\s*package\s+\w+/m.test(code)
    ? code.replace(/^(\s*)package\s+\w+/m, "$1package main")
    : `package main\n\n${code}`;
}

// A standalone program already has an entry point; rename it so the harness can own main.
const OWN_MAIN: Record<string, { pattern: RegExp; renamed: string }> = {
  cpp: { pattern: /\bint\s+main\s*\(/, renamed: "int solution_main(" },
  golang: { pattern: /\bfunc\s+main\s*\(/, renamed: "func solutionMain(" }
};

// Index of the brace closing the first C++ block at or after `from`, skipping literals and comments.
function closingBrace(code: string, from: number): number {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const ch = code[i];
    if (ch === '"' && code[i - 1] === "R") {
      const paren = code.indexOf("(", i);
      const end = paren < 0 ? -1 : code.indexOf(`)${code.slice(i + 1, paren)}"`, paren);
      if (end < 0) return -1;
      i = end + paren - i;
    } else if (ch === '"') {
      for (i++; i < code.length && code[i] !== ch; i++) if (code[i] === "\\") i++;
    } else if (ch === "'" && (code[i + 1] === "\\" || code[i + 2] === "'")) {
      // Anything else is a digit separator, as in 1'000'000.
      for (i++; i < code.length && code[i] !== ch; i++) if (code[i] === "\\") i++;
    } else if (ch === "/" && code[i + 1] === "/") {
      while (i < code.length && code[i] !== "\n") i++;
    } else if (ch === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      i = end < 0 ? code.length : end + 1;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}" && --depth === 0) {
      return i;
    }
  }
  return -1;
}

function renameMain(language: string, code: string): string {
  const own = OWN_MAIN[language];
  const match = own?.pattern.exec(code);
  if (!own || !match) return code;
  let renamed = code;
  if (language === "cpp") {
    // Only the real main may fall off its end; as a plain function it needs a return.
    const close = closingBrace(code, match.index);
    if (close >= 0) renamed = `${code.slice(0, close)}\nreturn 0;\n${code.slice(close)}`;
  }
  return renamed.replace(own.pattern, own.renamed);
}

const RUNTIMES: Record<string, Runtime> = {
  python: script(".py", process.platform === "win32" ? ["python", "py"] : ["python3", "python"], ["-I"]),
  javascript: script(".js", ["node"]),
  ruby: script(".rb", ["ruby"]),
  cpp: {
    files: (code, harness) => appended("main.cpp")(harness ? renameMain("cpp", code) : code, harness),
    steps: (dir) => [
      {
        commands: ["g++", "clang++"],
        args: ["-std=c++17", "-O1", "-o", binary(dir), path.join(dir, "main.cpp")],
        compile: true
      },
      { commands: [binary(dir)], args: [] }
    ]
  },
  java: {
    files: (code, harness) => [
      { name: javaFileName(code), content: code },
      ...(harness ? [{ name: `${JAVA_HARNESS_CLASS}.java`, content: harness }] : [])
    ],
    steps: (dir, files) => [
      { commands: ["javac"], args: ["-nowarn", "-d", dir, ...files], compile: true },
      { commands: ["java"], args: ["-Xmx512m", "-cp", dir, JAVA_HARNESS_CLASS] }
    ],
    separateHarness: `The harness is compiled as a separate file next to the solution, in the same default package. It must be a complete file with its own imports and exactly one top-level class, "public class ${JAVA_HARNESS_CLASS}", holding the main method.`
  },
  golang: {
    files: (code, harness) => [
      { name: "solution.go", content: goSource(harness ? renameMain("golang", code) : code) },
      ...(harness ? [{ name: "harness.go", content: goSource(harness) }] : [])
    ],
    steps: (dir, files) => [
      { commands: ["go"], args: ["build", "-o", binary(dir), ...files], compile: true },
      { commands: [binary(dir)], args: [] }
    ],
    separateHarness: "The harness is compiled as a separate file in the same package main as the solution. It must be a complete file that starts with \"package main\", has its own imports, and defines func main()."
  }
};

/** The sentence telling the model where its harness goes for this language. */
export function harnessPlacement(language: string, code = ""): string {
  const own = OWN_MAIN[language];
  const renamed = own?.pattern.test(code)
    ? ` The solution's own main function is renamed before compiling: call it as ${own.renamed.replace(/^\w+\s+/, "")}).`
    : "";
  const separate = RUNTIMES[language]?.separateHarness;
  if (separate) return `${separate} Do not repeat or redefine the solution.${renamed}`;
  const main = language === "cpp" ? " It must define int main()." : "";
  return `The harness is appended to the end of the solution file and run as one program, so do not repeat or redefine the solution.${main}${renamed}`;
}

const COMPILE_TIMEOUT_MS = 60000;

export function isVerifiableLanguage(language: string): boolean {
  return Object.prototype.hasOwnProperty.call(RUNTIMES, language);
}

// Extraction JSON is not validated, so example values may be numbers or arrays.
export function exampleText(value: unknown): string {
  if (value == null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

// A typed question has no separate example fields; its examples are in the statement.
const INLINE_EXAMPLE = /(?:\bexamples?\b|\binput\s*:|(?<![<>=!])=(?!=)\s*[[{\d"'-])[\s\S]*?(?:\boutput\b|\breturns?\b|\bexpected\b|->|=>|→)/i;

export function hasExamples(problemInfo: ProblemInfo): boolean {
  const input = exampleText(problemInfo.example_input).trim();
  const output = exampleText(problemInfo.example_output).trim();
  if (input || output) return Boolean(input && output);
  return INLINE_EXAMPLE.test(exampleText(problemInfo.problem_statement));
}

export function extractCodeBlock(content: string): string {
  const match = content.match(/```(?:[\w+#-]*)[ \t]*\r?\n([\s\S]*?)```/);
  return (match ? match[1] : content).trim();
}

export function buildHarnessPrompt(
  problemInfo: ProblemInfo,
  language: string,
  code: string
): string {
  return `Write a test harness in ${language} for the solution below. ${harnessPlacement(language, code)}

PROBLEM STATEMENT:
${problemInfo.problem_statement}

EXAMPLE INPUT:
${exampleText(problemInfo.example_input).trim() || "(see the examples in the problem statement)"}

EXAMPLE OUTPUT:
${exampleText(problemInfo.example_output).trim() || "(see the examples in the problem statement)"}

SOLUTION:
\`\`\`${language}
${code}
\`\`\`

Rules:
- Test only the examples given above, with the expected values copied from the problem. Do not invent test cases.
- For each example print exactly one line: "EXAMPLE <n> PASS" or "EXAMPLE <n> FAIL expected=<expected> actual=<actual>", numbering from 1.
- Catch exceptions per example and report them as FAIL with the exception text as actual.
- Use only the standard library. Do not read files, use the network, or read stdin.
- If the solution is a standalone program that reads its input from stdin, the harness must replace stdin with each example's input and capture stdout before invoking the program's entry point.
- Return only the harness code in one fenced code block.`;
}

export function buildRepairPrompt(
  problemInfo: ProblemInfo,
  language: string,
  code: string,
  failureReport: string
): string {
  return `This ${language} solution fails the problem's own examples. Fix it.

PROBLEM STATEMENT:
${problemInfo.problem_statement}

CONSTRAINTS:
${problemInfo.constraints || "No specific constraints provided."}

EXAMPLE INPUT:
${problemInfo.example_input}

EXAMPLE OUTPUT:
${problemInfo.example_output}

CURRENT SOLUTION:
\`\`\`${language}
${code}
\`\`\`

TEST RUN OUTPUT:
${failureReport}

Keep the same function, class, and method names and signatures so the existing tests still call it.

Respond in this format:
1. Code: the corrected solution in one fenced code block
2. Your Thoughts: a list of key insights and reasoning behind the corrected approach
3. Time complexity: O(X) with a short explanation
4. Space complexity: O(X) with a short explanation`;
}

export function parseVerificationOutput(stdout: string): ExampleResult[] {
  const byIndex = new Map<number, ExampleResult>();
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.trim().match(/^EXAMPLE\s+(\d+)\s+(PASS|FAIL)\b\s*(.*)$/);
    if (!match) continue;
    const index = Number(match[1]);
    byIndex.set(index, {
      index,
      passed: match[2] === "PASS",
      detail: match[3] ? match[3].slice(0, 300) : undefined
    });
  }
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

function execOnce(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<RunOutput & { missing: boolean }> {
  return new Promise((resolve) => {
    const child = execFile(
      command,
      args,
      {
        cwd,
        // Keep API keys and other secrets out of the child process.
        env: {
          PATH: process.env.PATH || "",
          SystemRoot: process.env.SystemRoot || "",
          TEMP: cwd,
          TMP: cwd,
          TMPDIR: cwd,
          // The Go compiler needs a writable cache and must not download anything.
          GOCACHE: path.join(cwd, ".gocache"),
          GOPATH: path.join(cwd, ".gopath"),
          GOTOOLCHAIN: "local",
          GOFLAGS: "-mod=mod"
        },
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
        signal
      },
      (error, stdout, stderr) => {
        const err = error as (Error & { code?: string | number; killed?: boolean }) | null;
        resolve({
          stdout: String(stdout),
          stderr: String(stderr),
          timedOut: Boolean(err?.killed),
          exitCode: err ? (typeof err.code === "number" ? err.code : null) : 0,
          missing: err?.code === "ENOENT"
        });
      }
    );
    // Give stdin an immediate EOF so code that reads it cannot block the run.
    child.stdin?.end();
  });
}

async function onPath(command: string): Promise<boolean> {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    try {
      await fs.promises.access(path.join(dir, command), fs.constants.X_OK);
      return true;
    } catch {
      // keep looking
    }
  }
  return false;
}

export async function runProgram(
  language: string,
  source: string,
  options: { timeoutMs?: number; signal?: AbortSignal; harness?: string } = {}
): Promise<RunOutput | null> {
  const runtime = RUNTIMES[language];
  if (!runtime) return null;

  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "solution-check-"));
  try {
    const files: string[] = [];
    for (const { name, content } of runtime.files(source, options.harness ?? "")) {
      files.push(path.join(dir, name));
      await fs.promises.writeFile(path.join(dir, name), content, "utf8");
    }
    const sandbox = await detectSandbox();
    let last: RunOutput | null = null;
    for (const step of runtime.steps(dir, files)) {
      last = null;
      for (const name of step.commands) {
        const { command, args } = wrapCommand(sandbox, name, step.args, dir);
        // The sandbox tool itself always exists, so look the runtime up first.
        if (sandbox !== "none" && !path.isAbsolute(name) && !(await onPath(name))) continue;
        const { missing, ...result } = await execOnce(
          command,
          args,
          dir,
          step.compile ? COMPILE_TIMEOUT_MS : (options.timeoutMs ?? 10000),
          options.signal
        );
        if (missing) continue;
        last = { ...result, sandboxed: sandbox !== "none" };
        break;
      }
      // Stop at a missing tool or a failed compile; its output is the result.
      if (!last || last.exitCode !== 0 || last.timedOut) return last;
    }
    return last;
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface VerifyOptions {
  problemInfo: ProblemInfo;
  language: string;
  solution: FormattedSolution;
  complete: (prompt: string) => Promise<string>;
  run?: typeof runProgram;
  maxRepairs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
}

function summarize(
  examples: ExampleResult[],
  output: RunOutput,
  repairs: number
): VerificationResult {
  const passed = examples.filter((example) => example.passed).length;
  if (examples.length === 0) {
    return {
      status: "error",
      passed: 0,
      total: 0,
      repairs,
      examples,
      message: output.timedOut
        ? "The solution timed out on the examples."
        : (output.stderr.trim().split(/\r?\n/).pop() || "The test run produced no results.").slice(0, 300)
    };
  }
  // A run that timed out or crashed may have stopped before later examples.
  const incomplete = output.timedOut || output.exitCode !== 0;
  return {
    status: passed === examples.length && !incomplete ? "passed" : "failed",
    passed,
    total: examples.length,
    repairs,
    examples,
    message: incomplete
      ? output.timedOut
        ? "The run timed out before every example finished."
        : "The run crashed before every example finished."
      : undefined
  };
}

export async function verifyAndRepair(
  options: VerifyOptions
): Promise<{ solution: FormattedSolution; verification: VerificationResult }> {
  const { language, complete, signal } = options;
  const problemInfo: ProblemInfo = {
    ...options.problemInfo,
    example_input: exampleText(options.problemInfo.example_input),
    example_output: exampleText(options.problemInfo.example_output)
  };
  const run = options.run ?? runProgram;
  const maxRepairs = options.maxRepairs ?? 2;
  const empty = { passed: 0, total: 0, repairs: 0, examples: [] };
  let solution = options.solution;

  if (!isVerifiableLanguage(language)) {
    return {
      solution,
      verification: {
        ...empty,
        status: "unsupported",
        message: `Local checking is not available for ${language} yet.`
      }
    };
  }
  if (!hasExamples(problemInfo)) {
    return {
      solution,
      verification: {
        ...empty,
        status: "no-examples",
        message: "No examples were found in the problem to check against."
      }
    };
  }

  options.onStatus?.("Checking the solution against the examples...");
  const harness = extractCodeBlock(
    await complete(buildHarnessPrompt(problemInfo, language, solution.code))
  );

  let verification: VerificationResult = { ...empty, status: "error" };
  let firstVerification: VerificationResult | null = null;
  for (let repairs = 0; repairs <= maxRepairs; repairs++) {
    if (signal?.aborted) throw new Error("Processing was canceled by the user.");

    const output = await run(language, solution.code, {
      harness,
      timeoutMs: options.timeoutMs,
      signal
    });
    if (!output) {
      return {
        solution: options.solution,
        verification: {
          ...empty,
          status: "unsupported",
          message: `No ${language} runtime was found on this machine.`
        }
      };
    }

    verification = {
      ...summarize(parseVerificationOutput(output.stdout), output, repairs),
      sandboxed: Boolean(output.sandboxed)
    };
    firstVerification ??= verification;
    if (verification.status === "passed" || repairs === maxRepairs) break;

    options.onStatus?.(
      `An example failed. Repairing the solution (attempt ${repairs + 1} of ${maxRepairs})...`
    );
    const report = [output.stdout.trim(), output.stderr.trim()]
      .filter(Boolean)
      .join("\n")
      .slice(-3000) || (output.timedOut ? "Timed out." : "No output.");
    const response = await complete(
      buildRepairPrompt(problemInfo, language, solution.code, report)
    );
    const repaired = extractCodeBlock(response);
    if (!repaired || repaired === solution.code) break;
    // Take the explanation and complexity from the repair so they match the new code.
    const analysis = /time complexity/i.test(response)
      ? parseSolutionResponse(response)
      : null;
    solution = {
      ...solution,
      ...(analysis
        ? {
            thoughts: analysis.thoughts,
            time_complexity: analysis.time_complexity,
            space_complexity: analysis.space_complexity
          }
        : {}),
      code: repaired
    };
  }

  // Never replace the original with a repair that is still wrong.
  if (verification.status !== "passed" && solution !== options.solution) {
    solution = options.solution;
    verification = { ...(firstVerification ?? verification), repairs: verification.repairs };
  } else if (verification.repairs > 0) {
    solution = {
      ...solution,
      thoughts: [
        ...solution.thoughts,
        `The first version failed an example and was corrected (${verification.repairs} repair${verification.repairs > 1 ? "s" : ""}).`
      ]
    };
  }
  return { solution, verification };
}
