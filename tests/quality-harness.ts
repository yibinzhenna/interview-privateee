// scripts/quality-harness.ts
// Runs the app's solve prompt for 5 standard LeetCode-style problems against
// DeepSeek (live when DEEPSEEK_API_KEY is set, otherwise mocked via custom fetch),
// executes each generated Python solution against test cases, and reports correctness + latency.

import { execFileSync } from "node:child_process";
import os from "node:os";
import { performance } from "node:perf_hooks";
import { OpenAI } from "openai";
import {
  ProblemInfo,
  buildSolutionRequest,
  createOpenAIClientOptions,
  parseSolutionResponse
} from "../electron/openaiRequestBuilder";
import { resolveApiKey } from "../electron/providers";

interface HarnessProblem {
  id: string;
  title: string;
  functionName: string;
  problemInfo: ProblemInfo;
  pythonTestRunner: string;
  mockResponse: string;
}

const PROBLEMS: HarnessProblem[] = [
  {
    id: "two-sum",
    title: "Two Sum",
    functionName: "two_sum",
    problemInfo: {
      problem_statement:
        "Given an array of integers nums and an integer target, write a Python function named `two_sum(nums, target)` that returns indices of the two numbers such that they add up to target.",
      constraints: "2 <= len(nums) <= 10^4; exactly one valid solution exists.",
      example_input: "nums = [2, 7, 11, 15], target = 9",
      example_output: "[0, 1]"
    },
    pythonTestRunner: `
assert sorted(two_sum([2, 7, 11, 15], 9)) == [0, 1]
assert sorted(two_sum([3, 2, 4], 6)) == [1, 2]
assert sorted(two_sum([3, 3], 6)) == [0, 1]
`,
    mockResponse: `\`\`\`python
def two_sum(nums, target):
    seen = {}
    for i, num in enumerate(nums):
        comp = target - num
        if comp in seen:
            return [seen[comp], i]
        seen[num] = i
    return []
\`\`\`

Thoughts:
- Store each value's index in a hash map as we scan once.
- Check if target - num was already seen in O(1) time.

Time complexity: O(n) because we traverse the list once with O(1) dictionary lookups. This is optimal since every element may need to be inspected.
Space complexity: O(n) because in the worst case we store up to n elements in the hash map. Additional memory grows linearly with input size.`
  },
  {
    id: "valid-parentheses",
    title: "Valid Parentheses",
    functionName: "is_valid",
    problemInfo: {
      problem_statement:
        "Given a string s containing just the characters '(', ')', '{', '}', '[' and ']', write a Python function named `is_valid(s)` that returns True if the input string is valid and False otherwise.",
      constraints: "1 <= len(s) <= 10^4",
      example_input: 's = "()[]{}"',
      example_output: "True"
    },
    pythonTestRunner: `
assert is_valid("()") is True
assert is_valid("()[]{}") is True
assert is_valid("(]") is False
assert is_valid("([)]") is False
assert is_valid("{[]}") is True
`,
    mockResponse: `\`\`\`python
def is_valid(s):
    pairs = {')': '(', ']': '[', '}': '{'}
    stack = []
    for ch in s:
        if ch in pairs:
            if not stack or stack.pop() != pairs[ch]:
                return False
        else:
            stack.append(ch)
    return not stack
\`\`\`

Thoughts:
- Use a stack to track open brackets in LIFO order.
- Match each closing bracket against the top of the stack.

Time complexity: O(n) because each character is pushed and popped at most once. This scales linearly with string length.
Space complexity: O(n) because in the worst case all characters are opening brackets stored on the stack. Memory usage grows linearly with input length.`
  },
  {
    id: "max-subarray",
    title: "Maximum Subarray",
    functionName: "max_sub_array",
    problemInfo: {
      problem_statement:
        "Given an integer array nums, write a Python function named `max_sub_array(nums)` that finds the contiguous subarray with the largest sum and returns its sum.",
      constraints: "1 <= len(nums) <= 10^5; -10^4 <= nums[i] <= 10^4",
      example_input: "nums = [-2,1,-3,4,-1,2,1,-5,4]",
      example_output: "6"
    },
    pythonTestRunner: `
assert max_sub_array([-2, 1, -3, 4, -1, 2, 1, -5, 4]) == 6
assert max_sub_array([1]) == 1
assert max_sub_array([5, 4, -1, 7, 8]) == 23
assert max_sub_array([-3, -2, -5]) == -2
`,
    mockResponse: `\`\`\`python
def max_sub_array(nums):
    best = cur = nums[0]
    for num in nums[1:]:
        cur = max(num, cur + num)
        best = max(best, cur)
    return best
\`\`\`

Thoughts:
- Apply Kadane's algorithm to track the maximum subarray ending at each index.
- Reset the running sum when starting fresh at the current element is better.

Time complexity: O(n) because we make a single pass through the array. Each element is processed in constant time.
Space complexity: O(1) because we only maintain two scalar variables regardless of input size. No extra data structures are allocated.`
  },
  {
    id: "best-time-buy-sell-stock",
    title: "Best Time to Buy and Sell Stock",
    functionName: "max_profit",
    problemInfo: {
      problem_statement:
        "Given an array prices where prices[i] is the price of a stock on day i, write a Python function named `max_profit(prices)` that returns the maximum profit from choosing a single day to buy and a future day to sell (or 0 if no profit is possible).",
      constraints: "1 <= len(prices) <= 10^5; 0 <= prices[i] <= 10^4",
      example_input: "prices = [7,1,5,3,6,4]",
      example_output: "5"
    },
    pythonTestRunner: `
assert max_profit([7, 1, 5, 3, 6, 4]) == 5
assert max_profit([7, 6, 4, 3, 1]) == 0
assert max_profit([2, 4, 1]) == 2
`,
    mockResponse: `\`\`\`python
def max_profit(prices):
    min_price = float("inf")
    best = 0
    for price in prices:
        if price < min_price:
            min_price = price
        elif price - min_price > best:
            best = price - min_price
    return best
\`\`\`

Thoughts:
- Track the lowest buying price seen so far while scanning left to right.
- Update maximum profit whenever selling at the current price beats the best profit.

Time complexity: O(n) because we iterate through the prices list once. Every day is evaluated in constant time.
Space complexity: O(1) because only two scalar variables are stored. Memory usage does not grow with input length.`
  },
  {
    id: "binary-search",
    title: "Binary Search",
    functionName: "binary_search",
    problemInfo: {
      problem_statement:
        "Given an array of integers nums sorted in ascending order and an integer target, write a Python function named `binary_search(nums, target)` that returns the index of target if it exists, otherwise -1.",
      constraints: "1 <= len(nums) <= 10^4; all integers in nums are unique; must run in O(log n).",
      example_input: "nums = [-1,0,3,5,9,12], target = 9",
      example_output: "4"
    },
    pythonTestRunner: `
assert binary_search([-1, 0, 3, 5, 9, 12], 9) == 4
assert binary_search([-1, 0, 3, 5, 9, 12], 2) == -1
assert binary_search([5], 5) == 0
assert binary_search([5], -5) == -1
`,
    mockResponse: `\`\`\`python
def binary_search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = lo + (hi - lo) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
\`\`\`

Thoughts:
- Maintain inclusive bounds [lo, hi] and halve the search space each iteration.
- Return mid on match or -1 when the interval becomes empty.

Time complexity: O(log n) because the search interval is cut in half on every iteration. At most ceil(log2(n)) comparisons are performed.
Space complexity: O(1) because the iterative search only stores pointer variables. No recursion stack is used.`
  }
];

function createMockFetch(mockContent: string): typeof fetch {
  return (async (
    _input: string | URL | Request,
    init?: Parameters<typeof fetch>[1]
  ) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as { model?: string }) : {};
    const payload = {
      id: "chatcmpl-harness-mock",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: body.model || "deepseek-v4-pro",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: mockContent },
          finish_reason: "stop"
        }
      ]
    };
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }) as unknown as typeof fetch;
}

function runPythonTests(code: string, testRunner: string): { passed: boolean; error?: string } {
  const script = `${code}\n\n${testRunner}\n`;
  const pythonBin = process.platform === "win32" ? "python" : "python3";
  try {
    // Strip environment variables (including DEEPSEEK_API_KEY) and use Python isolated mode (-I)
    execFileSync(pythonBin, ["-I", "-c", script], {
      cwd: os.tmpdir(),
      env: { PATH: process.env.PATH || "" },
      timeout: 5000,
      stdio: "pipe"
    });
    return { passed: true };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Python test execution failed";
    return { passed: false, error: message };
  }
}

async function main(): Promise<void> {
  const forceMock = process.argv.includes("--mock");
  const resolved = resolveApiKey("deepseek", "");
  const isLive = !forceMock && resolved.source === "env" && resolved.apiKey.length > 0;
  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-pro";

  console.log("=== DeepSeek Solve Quality Harness ===");
  console.log(
    `Mode: ${isLive ? "LIVE DeepSeek API (measured)" : "MOCKED HTTP (measured harness; live DeepSeek API NOT RUN — DEEPSEEK_API_KEY not set)"}`
  );
  console.log(`Model: ${model}`);
  console.log("");

  let passedCount = 0;
  let totalLatencyMs = 0;

  for (const problem of PROBLEMS) {
    const client = new OpenAI(
      createOpenAIClientOptions(
        "deepseek",
        isLive ? resolved.apiKey : "sk-mock-harness-key-12345678901234",
        isLive ? {} : { fetch: createMockFetch(problem.mockResponse) }
      )
    );

    const request = buildSolutionRequest({
      provider: "deepseek",
      model,
      problemInfo: problem.problemInfo,
      language: "python"
    });

    const start = performance.now();
    const completion = await client.chat.completions.create(request);
    const latencyMs = performance.now() - start;
    totalLatencyMs += latencyMs;

    const rawContent = completion.choices[0]?.message?.content || "";
    const parsed = parseSolutionResponse(rawContent);
    const testResult = runPythonTests(parsed.code, problem.pythonTestRunner);

    if (testResult.passed) {
      passedCount += 1;
    }

    console.log(
      `[${testResult.passed ? "PASS" : "FAIL"}] ${problem.title} (${problem.id}) — ${latencyMs.toFixed(1)} ms${testResult.error ? ` — ${testResult.error}` : ""}`
    );
  }

  const avgLatencyMs = totalLatencyMs / PROBLEMS.length;
  console.log("");
  console.log(
    `Summary (${isLive ? "live measured" : "mocked measured"}): ${passedCount}/${PROBLEMS.length} passed | avg latency: ${avgLatencyMs.toFixed(1)} ms | total: ${totalLatencyMs.toFixed(1)} ms`
  );
  if (!isLive) {
    console.log(
      "Live DeepSeek API: NOT RUN (set DEEPSEEK_API_KEY in environment to measure real API correctness and latency)."
    );
  }

  if (passedCount !== PROBLEMS.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Quality harness failed:", err);
  process.exitCode = 1;
});
