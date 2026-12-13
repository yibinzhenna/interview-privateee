import test from "node:test";
import assert from "node:assert/strict";
import {
  hasExamples,
  buildHarnessPrompt,
  extractCodeBlock,
  parseVerificationOutput,
  runProgram,
  verifyAndRepair
} from "../electron/solutionVerifier";

const problemInfo = {
  problem_statement: "Return the sum of two integers a and b.",
  example_input: "a = 1, b = 2\na = 5, b = 7",
  example_output: "3\n12"
};

const solution = (code: string) => ({
  code,
  thoughts: ["Add the numbers."],
  time_complexity: "O(1)",
  space_complexity: "O(1)"
});

const JS_HARNESS = [
  "const cases = [[1, 2, 3], [5, 7, 12]];",
  "cases.forEach(([a, b, expected], i) => {",
  "  let actual;",
  "  try { actual = add(a, b); } catch (e) { actual = String(e); }",
  "  console.log(actual === expected ? `EXAMPLE ${i + 1} PASS` : `EXAMPLE ${i + 1} FAIL expected=${expected} actual=${actual}`);",
  "});"
].join("\n");
const GOOD = "function add(a, b) { return a + b; }";
const BAD = "function add(a, b) { return a - b; }";

function fakeModel(repairWith: string) {
  const prompts: string[] = [];
  const complete = async (prompt: string) => {
    prompts.push(prompt);
    const code = prompt.startsWith("Write a test harness") ? JS_HARNESS : repairWith;
    return "```javascript\n" + code + "\n```";
  };
  return { prompts, complete };
}

test("extractCodeBlock returns the fenced code or the raw text", () => {
  assert.equal(extractCodeBlock("Here:\n```python\nprint(1)\n```\nDone"), "print(1)");
  assert.equal(extractCodeBlock("print(2)"), "print(2)");
});

test("parseVerificationOutput reads PASS and FAIL lines and ignores noise", () => {
  const results = parseVerificationOutput(
    "debug\nEXAMPLE 1 PASS\nEXAMPLE 2 FAIL expected=3 actual=4\n"
  );
  assert.deepEqual(results, [
    { index: 1, passed: true, detail: undefined },
    { index: 2, passed: false, detail: "expected=3 actual=4" }
  ]);
});

test("harness prompt contains the examples and the solution", () => {
  const prompt = buildHarnessPrompt(problemInfo, "javascript", GOOD);
  assert.ok(prompt.includes("a = 5, b = 7"));
  assert.ok(prompt.includes(GOOD));
});

test("a correct solution passes without repair", async () => {
  const model = fakeModel(GOOD);
  const result = await verifyAndRepair({
    problemInfo,
    language: "javascript",
    solution: solution(GOOD),
    complete: model.complete
  });
  assert.equal(result.verification.status, "passed");
  assert.equal(result.verification.passed, 2);
  assert.equal(result.verification.repairs, 0);
  assert.equal(model.prompts.length, 1);
  assert.equal(result.solution.code, GOOD);
});

test("a wrong solution is repaired and re-run", async () => {
  const model = fakeModel(GOOD);
  const result = await verifyAndRepair({
    problemInfo,
    language: "javascript",
    solution: solution(BAD),
    complete: model.complete
  });
  assert.equal(result.verification.status, "passed");
  assert.equal(result.verification.repairs, 1);
  assert.equal(result.solution.code, GOOD);
  assert.ok(model.prompts[1].includes("EXAMPLE 1 FAIL"));
  assert.ok(result.solution.thoughts.some((t) => t.includes("corrected")));
});

test("the original solution is kept when repairs do not fix it", async () => {
  const model = fakeModel("function add(a, b) { return a * b; }");
  const result = await verifyAndRepair({
    problemInfo,
    language: "javascript",
    solution: solution(BAD),
    complete: model.complete,
    maxRepairs: 1
  });
  assert.equal(result.verification.status, "failed");
  assert.equal(result.solution.code, BAD);
  assert.equal(result.verification.examples[0].detail, "expected=3 actual=-1");
});

test("unsupported languages and missing examples skip the model", async () => {
  const model = fakeModel(GOOD);
  const unsupported = await verifyAndRepair({
    problemInfo,
    language: "swift",
    solution: solution(GOOD),
    complete: model.complete
  });
  assert.equal(unsupported.verification.status, "unsupported");
  const noExamples = await verifyAndRepair({
    problemInfo: { problem_statement: "x" },
    language: "javascript",
    solution: solution(GOOD),
    complete: model.complete
  });
  assert.equal(noExamples.verification.status, "no-examples");
  assert.equal(model.prompts.length, 0);
});

test("a crash is reported as an error with the last stderr line", async () => {
  const model = fakeModel("function add( {");
  const result = await verifyAndRepair({
    problemInfo,
    language: "javascript",
    solution: solution("function add( {"),
    complete: model.complete,
    maxRepairs: 0
  });
  assert.equal(result.verification.status, "error");
  assert.ok(result.verification.message);
});

test("runProgram enforces the timeout and hides the parent environment", async () => {
  process.env.VERIFIER_SECRET = "leak";
  const env = await runProgram(
    "javascript",
    "console.log(process.env.VERIFIER_SECRET === undefined ? 'clean' : 'leaked')"
  );
  delete process.env.VERIFIER_SECRET;
  assert.equal(env?.stdout.trim(), "clean");

  const slow = await runProgram("javascript", "while (true) {}", { timeoutMs: 300 });
  assert.equal(slow?.timedOut, true);
});

test("numeric example values from extraction do not skip verification", async () => {
  const model = fakeModel(GOOD);
  const result = await verifyAndRepair({
    problemInfo: {
      problem_statement: "Add 1 and 2, then 5 and 7.",
      example_input: 12 as unknown as string,
      example_output: 3 as unknown as string
    },
    language: "javascript",
    solution: solution(GOOD),
    complete: model.complete
  });
  assert.equal(result.verification.status, "passed");
});

test("a run that hangs after a passing example is not reported as passed", async () => {
  const complete = async () =>
    "```javascript\nconsole.log('EXAMPLE 1 PASS');\nwhile (true) {}\n```";
  const result = await verifyAndRepair({
    problemInfo,
    language: "javascript",
    solution: solution(GOOD),
    complete,
    maxRepairs: 0,
    timeoutMs: 500
  });
  assert.equal(result.verification.status, "failed");
  assert.equal(result.verification.passed, 1);
  assert.ok(result.verification.message?.includes("timed out"));
});

test("code that reads stdin gets EOF instead of blocking", async () => {
  const started = Date.now();
  const output = await runProgram(
    "javascript",
    "const data = require('fs').readFileSync(0, 'utf8'); console.log('len=' + data.length);",
    { timeoutMs: 5000 }
  );
  assert.equal(output?.stdout.trim(), "len=0");
  assert.equal(output?.timedOut, false);
  assert.ok(Date.now() - started < 4000);
});

test("a repair replaces the explanation and complexity along with the code", async () => {
  const complete = async (prompt: string) =>
    prompt.startsWith("Write a test harness")
      ? "```javascript\n" + JS_HARNESS + "\n```"
      : "1. Code:\n```javascript\n" + GOOD + "\n```\n2. Your Thoughts:\n- Use addition instead.\n3. Time complexity: O(n) because of reasons. Really.\n4. Space complexity: O(n) because of storage. Really.";
  const result = await verifyAndRepair({
    problemInfo,
    language: "javascript",
    solution: solution(BAD),
    complete
  });
  assert.equal(result.solution.code, GOOD);
  assert.ok(result.solution.thoughts.includes("Use addition instead."));
  assert.ok(!result.solution.thoughts.includes("Add the numbers."));
  assert.ok(result.solution.time_complexity.startsWith("O(n)"));
  assert.ok(result.solution.space_complexity.startsWith("O(n)"));
});

test("nested array examples reach the model with their structure intact", async () => {
  const model = fakeModel(GOOD);
  await verifyAndRepair({
    problemInfo: {
      problem_statement: "Add pairs.",
      example_input: [[1, 2], [5, 7]] as unknown as string,
      example_output: [3, 12] as unknown as string
    },
    language: "javascript",
    solution: solution(GOOD),
    complete: model.complete
  });
  assert.ok(model.prompts[0].includes("[[1,2],[5,7]]"));
  assert.ok(model.prompts[0].includes("[3,12]"));
});

test("a typed question's inline example counts as an example", () => {
  const typed = (problem_statement: string) => ({
    problem_statement,
    constraints: "",
    example_input: "",
    example_output: ""
  });
  assert.equal(
    hasExamples(typed("Two Sum. For nums=[2,7,11,15], target=9, return [0,1].")),
    true
  );
  assert.equal(hasExamples(typed("Given an input array, return its sum.")), false);
  assert.equal(hasExamples(typed("Reverse a string.\nInput: abc\nOutput: cba")), true);
  assert.equal(hasExamples(typed("Given n >= 0 and k <= 9, return the output.")), false);
  assert.equal(hasExamples({ ...typed("x"), example_input: 0, example_output: 1 } as never), true);
});
