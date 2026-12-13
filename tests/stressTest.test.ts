import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStressPrompt,
  parseStressOutput,
  stressTest,
  STRESS_CASES
} from "../electron/stressTest";

const problemInfo = {
  problem_statement: "Return the largest sum of a contiguous non-empty subarray of nums.",
  constraints: "1 <= nums.length <= 10^5, -10^4 <= nums[i] <= 10^4"
};

// Wrong when every number is negative: it returns 0 instead of the largest one.
const BUGGY = `def max_subarray(nums):
    best = cur = 0
    for x in nums:
        cur = max(0, cur + x)
        best = max(best, cur)
    return best`;

const CORRECT = `def max_subarray(nums):
    best = cur = nums[0]
    for x in nums[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    return best`;

const HARNESS = `import json, random
def brute(nums):
    return max(sum(nums[i:j]) for i in range(len(nums)) for j in range(i + 1, len(nums) + 1))
rng = random.Random(12345)
n = 0
for _ in range(${STRESS_CASES}):
    nums = [rng.randint(-5, 5) for _ in range(rng.randint(1, 8))]
    expected = brute(list(nums))
    try:
        actual = max_subarray(list(nums))
    except Exception as e:
        actual = repr(e)
    n += 1
    if actual != expected:
        print("STRESS FAIL " + json.dumps({"input": str(nums), "expected": str(expected), "actual": str(actual)}))
        break
print("STRESS DONE", n)`;

const fence = (code: string) => "```python\n" + code + "\n```";

test("buildStressPrompt carries the problem, the constraints, the code, and the output protocol", () => {
  const prompt = buildStressPrompt(problemInfo, "python", BUGGY);
  assert.ok(prompt.includes(problemInfo.problem_statement));
  assert.ok(prompt.includes(problemInfo.constraints));
  assert.ok(prompt.includes("cur = max(0, cur + x)"));
  assert.ok(prompt.includes("STRESS FAIL"));
  assert.ok(prompt.includes("STRESS DONE"));
});

test("parseStressOutput reads the count and the first counterexample", () => {
  assert.deepEqual(parseStressOutput("noise\nSTRESS DONE 300\n"), {
    cases: 300,
    counterexample: undefined
  });
  const failed = parseStressOutput(
    'STRESS FAIL {"input": "[-1]", "expected": "-1", "actual": 0}\nSTRESS FAIL {"input": "x"}\nSTRESS DONE 4\n'
  );
  assert.equal(failed.cases, 4);
  assert.deepEqual(failed.counterexample, { input: "[-1]", expected: "-1", actual: "0" });
  assert.equal(parseStressOutput("STRESS FAIL not json").counterexample?.input, "not json");
  assert.equal(parseStressOutput("").cases, null);
});

test("a correct solution passes every random case", async (t) => {
  const result = await stressTest({
    problemInfo,
    language: "python",
    code: CORRECT,
    complete: async () => fence(HARNESS)
  });
  if (result.status === "unsupported") return t.skip("python is not installed");
  assert.equal(result.status, "passed");
  assert.equal(result.cases, STRESS_CASES);
});

test("a bug the examples miss is found, and a fix is kept only if it passes", async (t) => {
  const prompts: string[] = [];
  const complete = (fix: string) => async (prompt: string) => {
    prompts.push(prompt);
    return fence(prompt.includes("Write a randomized stress test") ? HARNESS : fix);
  };
  const result = await stressTest({
    problemInfo,
    language: "python",
    code: BUGGY,
    complete: complete(CORRECT)
  });
  if (result.status === "unsupported") return t.skip("python is not installed");
  assert.equal(result.status, "failed");
  assert.equal(result.counterexample?.actual, "0");
  assert.ok(Number(result.counterexample?.expected) < 0);
  assert.equal(result.fixedCode, CORRECT);
  assert.ok(prompts[1].includes(`FAILING INPUT: ${result.counterexample?.input}`));

  const stillWrong = await stressTest({
    problemInfo,
    language: "python",
    code: BUGGY,
    complete: complete(BUGGY.replace("best = cur = 0", "best = cur = 0  # same bug"))
  });
  assert.equal(stillWrong.status, "failed");
  assert.equal(stillWrong.fixedCode, undefined);
});

test("a fix whose run stops before the failing input is not shown as corrected", async () => {
  const outputs = [
    "",
    'STRESS FAIL {"input": "[-1]", "expected": "-1", "actual": "0"}\nSTRESS DONE 40\n',
    "STRESS DONE 12\n"
  ];
  const result = await stressTest({
    problemInfo,
    language: "python",
    code: BUGGY,
    complete: async () => fence(CORRECT),
    run: async () => ({ stdout: outputs.shift() ?? "", stderr: "", timedOut: false, exitCode: 0 })
  });
  assert.equal(result.status, "failed");
  assert.equal(result.fixedCode, undefined);
});

test("no model call is made when the language has no runtime here", async () => {
  let calls = 0;
  const result = await stressTest({
    problemInfo,
    language: "python",
    code: CORRECT,
    complete: async () => {
      calls++;
      return "";
    },
    run: async () => null
  });
  assert.equal(result.status, "unsupported");
  assert.equal(calls, 0);
});

test("a run that never reports a count is an error, not a pass", async () => {
  const run = async () => ({ stdout: "", stderr: "NameError: x", timedOut: false, exitCode: 1 });
  const result = await stressTest({
    problemInfo,
    language: "python",
    code: CORRECT,
    complete: async () => fence("x"),
    run
  });
  assert.equal(result.status, "error");
  assert.equal(result.message, "NameError: x");

  const unsupported = await stressTest({
    problemInfo,
    language: "swift",
    code: "struct A {}",
    complete: async () => ""
  });
  assert.equal(unsupported.status, "unsupported");
});
