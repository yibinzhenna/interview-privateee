import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { BENCHMARK_PROBLEMS } from "../benchmark/problems";
import {
  BENCHMARK_LANGUAGES,
  BenchmarkResult,
  answersMatch,
  buildCaseRunner,
  formatReport,
  median,
  percentile,
  scoreRun,
  summarize,
  toProblemInfo
} from "../benchmark/scoring";
import { runProgram } from "../electron/solutionVerifier";

const twoSum = BENCHMARK_PROBLEMS.find((problem) => problem.id === "two-sum")!;
const ran = (stdout: string, extra = {}) => ({ stdout, stderr: "", timedOut: false, exitCode: 0, ...extra });
const printed = (values: unknown[]) =>
  ran(`debug\n__BENCHMARK_RESULTS__${JSON.stringify(values.map((value) => ({ ok: true, value })))}\n`);

for (const value of ["-1", "0.5", "0", "abc", "", undefined]) {
  test(`the benchmark CLI rejects --concurrency ${JSON.stringify(value)} before running jobs`, () => {
    const args = [require.resolve("../benchmark/run"), "--mock", "--languages", "javascript", "--limit", "3", "--concurrency"];
    if (value !== undefined) args.push(value);
    const result = spawnSync(process.execPath, args, { encoding: "utf8" });

    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^--concurrency must be a positive integer\.\r?\n$/);
    assert.equal(result.stdout, "");
  });
}

test("the suite has at least 50 well-formed problems with unique ids", () => {
  assert.ok(BENCHMARK_PROBLEMS.length >= 50);
  assert.equal(new Set(BENCHMARK_PROBLEMS.map((problem) => problem.id)).size, BENCHMARK_PROBLEMS.length);
  for (const problem of BENCHMARK_PROBLEMS) {
    assert.ok(problem.cases.length >= 2, problem.id);
    for (const { args } of problem.cases) assert.equal(args.length, problem.params.length, problem.id);
  }
});

test("the prompt names the solve signature and the first case as the example", () => {
  const info = toProblemInfo(twoSum);
  assert.match(info.problem_statement, /`solve\(nums, target\)`/);
  assert.equal(info.example_input, "nums = [2,7,11,15], target = 9");
  assert.equal(info.example_output, "[0,1]");
});

test("answers are compared exactly, or ignoring order where the problem allows it", () => {
  assert.ok(answersMatch([1, 0], [0, 1], "unordered"));
  assert.ok(!answersMatch([1, 0], [0, 1], "exact"));
  assert.ok(answersMatch([["tan", "nat"], ["bat"]], [["bat"], ["nat", "tan"]], "nested-unordered"));
  assert.ok(!answersMatch([[2, 1]], [[1, 2]], "unordered"));
  assert.ok(!answersMatch([0, 1, 1], [0, 1], "unordered"));
  assert.ok(!answersMatch("1", 1, "exact"));
});

test("a run is scored from the last results line it printed", () => {
  assert.deepEqual(scoreRun(twoSum, printed([[1, 0], [1, 2], [0, 1]])), {
    passed: true,
    passedCases: 3,
    totalCases: 3,
    error: undefined
  });

  const wrong = scoreRun(twoSum, printed([[0, 1], [0, 2], [0, 1]]));
  assert.equal(wrong.passed, false);
  assert.equal(wrong.passedCases, 2);
  assert.match(wrong.error ?? "", /Case 2: expected \[1,2\], got \[0,2\]/);
});

test("crashes, timeouts, missing runtimes and short output all fail", () => {
  assert.match(scoreRun(twoSum, null).error ?? "", /No runtime/);
  assert.match(scoreRun(twoSum, ran("", { timedOut: true })).error ?? "", /Timed out/);
  assert.match(
    scoreRun(twoSum, ran("", { stderr: "Traceback\nNameError: name 'solve' is not defined", exitCode: 1 })).error ?? "",
    /NameError/
  );
  assert.equal(scoreRun(twoSum, printed([[0, 1]])).passed, false);
  const raised = scoreRun(
    twoSum,
    ran(`__BENCHMARK_RESULTS__${JSON.stringify([{ ok: false, error: "boom" }, { ok: true, value: [1, 2] }, { ok: true, value: [0, 1] }])}`)
  );
  assert.equal(raised.passedCases, 2);
  assert.match(raised.error ?? "", /Case 1: boom/);
});

test("models are ranked by pass rate, then by median latency", () => {
  const row = (target: string, passed: boolean, latencyMs: number, language = "python"): BenchmarkResult => ({
    target,
    language: language as BenchmarkResult["language"],
    problemId: "two-sum",
    difficulty: "easy",
    passed,
    latencyMs,
    error: passed ? undefined : "wrong answer"
  });
  const results = [
    row("slow", true, 900),
    row("slow", true, 700, "javascript"),
    row("weak", true, 10),
    row("weak", false, 10, "javascript"),
    row("fast", true, 100),
    row("fast", true, 300, "javascript")
  ];
  const summaries = summarize(results);
  assert.deepEqual(summaries.map((summary) => summary.target), ["fast", "slow", "weak"]);
  assert.equal(summaries[2].passRate, 0.5);
  assert.deepEqual(summaries[2].byLanguage, {
    python: { solved: 1, total: 1 },
    javascript: { solved: 0, total: 1 }
  });
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), 0);
  assert.equal(percentile([5, 1, 3], 0.9), 5);
  assert.equal(percentile([], 0.9), 0);

  const report = formatReport(summaries, results);
  assert.match(report, /\| fast \| 2\/2 \| 100\.0% \| 1\/1 \| 1\/1 \| 2\/2 \| 200 ms \| 300 ms \|/);
  assert.match(report, /- weak \/ javascript \/ two-sum: wrong answer/);
});

for (const language of BENCHMARK_LANGUAGES) {
  test(`every reference ${language} answer passes its own cases`, async (t) => {
    if (!(await runProgram(language, ""))) {
      t.skip(`no ${language} runtime installed`);
      return;
    }
    const failures: string[] = [];
    let next = 0;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (next < BENCHMARK_PROBLEMS.length) {
          const problem = BENCHMARK_PROBLEMS[next++];
          const output = await runProgram(
            language,
            `${problem.reference[language]}\n${buildCaseRunner(problem, language)}`,
            { timeoutMs: 20000 }
          );
          const score = scoreRun(problem, output);
          if (!score.passed) failures.push(`${problem.id}: ${score.error}`);
        }
      })
    );
    assert.deepEqual(failures, []);
  });
}

test("a Python answer written as a Solution class is still called", async (t) => {
  if (!(await runProgram("python", ""))) {
    t.skip("no python runtime installed");
    return;
  }
  const code = twoSum.reference.python
    .replace("def solve(nums, target):", "class Solution:\n  def solve(self, nums, target):")
    .replace(/\n {4}/g, "\n      ");
  const output = await runProgram("python", `${code}\n${buildCaseRunner(twoSum, "python")}`);
  assert.equal(scoreRun(twoSum, output).passed, true);
});
