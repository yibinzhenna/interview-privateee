import test from "node:test";
import assert from "node:assert/strict";
import { OpenAI } from "openai";
import {
  buildDebugRequest,
  buildExtractionRequest,
  buildSinglePassRequest,
  buildSolutionRequest,
  canUseSinglePassSolve,
  createOpenAIClientOptions,
  detectImageMimeType,
  formatOpenAICompatibleError,
  parseSinglePassResponse,
  parseSolutionResponse,
  toImageDataUrl
} from "../electron/openaiRequestBuilder";

test("createOpenAIClientOptions sets DeepSeek baseURL and leaves OpenAI default unset", () => {
  const deepseekOpts = createOpenAIClientOptions("deepseek", "sk-deepseek-test-key-1234567890");
  assert.equal(deepseekOpts.apiKey, "sk-deepseek-test-key-1234567890");
  assert.equal(deepseekOpts.baseURL, "https://api.deepseek.com");
  assert.equal(deepseekOpts.timeout, 120000);
  assert.equal(deepseekOpts.maxRetries, 2);

  const openaiOpts = createOpenAIClientOptions("openai", "sk-openai-test-key-1234567890");
  assert.equal(openaiOpts.apiKey, "sk-openai-test-key-1234567890");
  assert.equal(openaiOpts.baseURL, undefined);

  assert.throws(() => createOpenAIClientOptions("gemini", "gem-key"), /not an OpenAI-compatible/);
  assert.throws(() => createOpenAIClientOptions("anthropic", "sk-ant-key"), /not an OpenAI-compatible/);
});

test("request builders produce valid OpenAI-compatible payloads for DeepSeek", () => {
  const extractionReq = buildExtractionRequest({
    provider: "deepseek",
    model: "deepseek-v4-pro", // should sanitize to vision-capable deepseek-flash
    language: "python",
    imageDataList: ["ZmFrZS1wbmc="]
  });
  assert.equal(extractionReq.model, "deepseek-flash");
  assert.equal(extractionReq.messages.length, 2);
  const userContent = extractionReq.messages[1].content;
  assert.ok(Array.isArray(userContent));
  assert.equal(userContent[1].type, "image_url");

  const solutionReq = buildSolutionRequest({
    provider: "deepseek",
    model: "deepseek-v4-pro",
    problemInfo: {
      problem_statement: "Given nums and target, return indices of two numbers that add up to target.",
      constraints: "2 <= nums.length <= 10^4"
    },
    language: "python"
  });
  assert.equal(solutionReq.model, "deepseek-v4-pro");
  assert.equal(solutionReq.messages.length, 2);
  assert.equal(typeof solutionReq.messages[1].content, "string");

  const debugReq = buildDebugRequest({
    provider: "deepseek",
    model: "deepseek-v4-pro", // should sanitize to vision-capable deepseek-flash
    problemInfo: { problem_statement: "Two Sum" },
    language: "python",
    imageDataList: ["ZmFrZS1kZWJ1Zw=="]
  });
  assert.equal(debugReq.model, "deepseek-flash");
});

test("OpenAI SDK client sends DeepSeek chat completion request to https://api.deepseek.com with mocked fetch", async () => {
  const capturedRequests: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];

  const mockFetch = async (
    input: string | URL | Request,
    init?: Parameters<typeof fetch>[1]
  ): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    capturedRequests.push({ url, headers, body });

    const mockCompletion = {
      id: "chatcmpl-mock-1",
      object: "chat.completion",
      created: 1730000000,
      model: String(body.model || "deepseek-v4-pro"),
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: [
              "```python",
              "def two_sum(nums, target):",
              "    seen = {}",
              "    for i, num in enumerate(nums):",
              "        if target - num in seen:",
              "            return [seen[target - num], i]",
              "        seen[num] = i",
              "```",
              "",
              "Thoughts:",
              "- Use a hash map to look up complements in O(1) time.",
              "",
              "Time complexity: O(n) because we iterate through the list once and perform O(1) dictionary lookups.",
              "Space complexity: O(n) because in the worst case we store all n elements in the hash map."
            ].join("\n")
          },
          finish_reason: "stop"
        }
      ]
    };

    return new Response(JSON.stringify(mockCompletion), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  const client = new OpenAI(
    createOpenAIClientOptions("deepseek", "sk-deepseek-mock-key-1234567890", {
      fetch: mockFetch as unknown as typeof fetch
    })
  );

  const req = buildSolutionRequest({
    provider: "deepseek",
    model: "deepseek-v4-pro",
    problemInfo: {
      problem_statement: "Return indices of two numbers in nums that add up to target."
    },
    language: "python"
  });

  const completion = await client.chat.completions.create(req);
  const parsed = parseSolutionResponse(completion.choices[0].message.content || "");

  assert.equal(capturedRequests.length, 1);
  assert.equal(capturedRequests[0].url, "https://api.deepseek.com/chat/completions");
  assert.equal(
    capturedRequests[0].headers.get("authorization"),
    "Bearer sk-deepseek-mock-key-1234567890"
  );
  assert.equal(capturedRequests[0].body.model, "deepseek-v4-pro");

  assert.match(parsed.code, /def two_sum/);
  assert.ok(parsed.thoughts.length >= 1);
  assert.match(parsed.time_complexity, /O\(n\)/);
  assert.match(parsed.space_complexity, /O\(n\)/);

  const noTrailingNewline = parseSolutionResponse(
    [
      "```python",
      "def max_sub_array(nums):",
      "    return max(nums)",
      "```",
      "Time complexity: O(n) because we scan once.",
      "Space complexity: O(1) because only scalar variables are used."
    ].join("\n")
  );
  assert.match(noTrailingNewline.space_complexity, /O\(1\)/);
});

test("formatOpenAICompatibleError produces clear DeepSeek error messages for 401/402/429/500", () => {
  assert.match(
    formatOpenAICompatibleError({ status: 401 }, "deepseek"),
    /Invalid DeepSeek API key.*DEEPSEEK_API_KEY/
  );
  assert.match(
    formatOpenAICompatibleError({ status: 402 }, "deepseek"),
    /insufficient balance/i
  );
  assert.match(
    formatOpenAICompatibleError({ status: 429 }, "deepseek"),
    /rate limit/i
  );
  assert.match(
    formatOpenAICompatibleError({ status: 500 }, "deepseek"),
    /DeepSeek server error/
  );
});

test("detectImageMimeType and toImageDataUrl handle JPEG and PNG payloads", () => {
  assert.equal(detectImageMimeType("/9j/4AAQSkZJRgABAQAAAQABAAD"), "image/jpeg");
  assert.equal(detectImageMimeType("iVBORw0KGgoAAAANSUhEUg=="), "image/png");
  assert.equal(
    toImageDataUrl("/9j/4AAQ"),
    "data:image/jpeg;base64,/9j/4AAQ"
  );
  assert.equal(
    toImageDataUrl("iVBORw0K"),
    "data:image/png;base64,iVBORw0K"
  );
  assert.equal(
    toImageDataUrl("data:image/jpeg;base64,/9j/4AAQ"),
    "data:image/jpeg;base64,/9j/4AAQ"
  );

  const jpegExtraction = buildExtractionRequest({
    provider: "deepseek",
    model: "deepseek-flash",
    language: "python",
    imageDataList: ["/9j/4AAQ"]
  });
  assert.deepEqual(jpegExtraction.response_format, { type: "json_object" });
  const content = jpegExtraction.messages[1].content;
  assert.ok(Array.isArray(content));
  assert.equal(content[1].type, "image_url");
  if (content[1].type === "image_url") {
    assert.equal(content[1].image_url.url, "data:image/jpeg;base64,/9j/4AAQ");
  }
});

test("single-pass solve eligibility, request building, and response parsing", () => {
  assert.equal(canUseSinglePassSolve("openai", "gpt-4o", "gpt-4o"), true);
  assert.equal(canUseSinglePassSolve("deepseek", "deepseek-flash", "deepseek-flash"), true);
  assert.equal(canUseSinglePassSolve("deepseek", "deepseek-flash", "deepseek-v4-pro"), false);
  assert.equal(canUseSinglePassSolve("gemini", "gemini-2.0-flash", "gemini-2.0-flash"), false);

  const req = buildSinglePassRequest({
    provider: "deepseek",
    model: "deepseek-flash",
    language: "python",
    imageDataList: ["/9j/4AAQ"]
  });
  assert.equal(req.model, "deepseek-flash");
  assert.deepEqual(req.response_format, { type: "json_object" });

  const parsed = parseSinglePassResponse(
    JSON.stringify({
      problem_statement: "Two Sum",
      constraints: "2 <= n <= 10^4",
      example_input: "[2,7,11,15], 9",
      example_output: "[0,1]",
      code: "def two_sum(nums, target):\n    return [0, 1]",
      thoughts: ["Use a hash map for O(1) lookup."],
      time_complexity: "O(n) because we traverse the array once.",
      space_complexity: "O(n) for storing seen numbers."
    })
  );
  assert.ok(parsed);
  assert.equal(parsed.problemInfo.problem_statement, "Two Sum");
  assert.match(parsed.solution.code, /def two_sum/);
  assert.equal(parsed.solution.thoughts.length, 1);

  const withBackticks = parseSinglePassResponse(
    JSON.stringify({
      problem_statement: "Format markdown",
      code: 'def wrap(s):\n    return "```" + s + "```"',
      thoughts: ["Preserve literal triple backticks in code strings."]
    })
  );
  assert.ok(withBackticks);
  assert.equal(
    withBackticks.solution.code,
    'def wrap(s):\n    return "```" + s + "```"'
  );

  assert.equal(parseSinglePassResponse("not valid json"), null);
  assert.equal(parseSinglePassResponse(JSON.stringify({ problem_statement: "Only statement" })), null);
});

test("OpenAI SDK streams solution chunks cleanly against mocked SSE endpoint", async () => {
  const sseChunks = [
    'data: {"id":"cmpl-1","object":"chat.completion.chunk","created":1730000000,"model":"deepseek-v4-pro","choices":[{"index":0,"delta":{"content":"```python\\ndef solve():\\n"},"finish_reason":null}]}\n\n',
    'data: {"id":"cmpl-1","object":"chat.completion.chunk","created":1730000000,"model":"deepseek-v4-pro","choices":[{"index":0,"delta":{"content":"    return 42\\n```\\nTime complexity: O(1).\\nSpace complexity: O(1)."},"finish_reason":"stop"}]}\n\n',
    "data: [DONE]\n\n"
  ].join("");

  const mockFetch = async (): Promise<Response> =>
    new Response(sseChunks, {
      status: 200,
      headers: { "content-type": "text/event-stream" }
    });

  const client = new OpenAI(
    createOpenAIClientOptions("deepseek", "sk-deepseek-stream-test-1234567890", {
      fetch: mockFetch as unknown as typeof fetch
    })
  );

  const req = buildSolutionRequest({
    provider: "deepseek",
    model: "deepseek-v4-pro",
    problemInfo: { problem_statement: "Return 42." },
    language: "python"
  });

  const stream = await client.chat.completions.create({ ...req, stream: true });
  let full = "";
  for await (const chunk of stream) {
    full += chunk.choices[0]?.delta?.content || "";
  }

  const parsed = parseSolutionResponse(full);
  assert.match(parsed.code, /return 42/);
  assert.match(parsed.time_complexity, /O\(1\)/);
  assert.match(parsed.space_complexity, /O\(1\)/);
});

test("parseSolutionResponse keeps numbered time and space complexity sections separate", () => {
  const parsed = parseSolutionResponse(
    "1. Code:\n```python\nx = 1\n```\n2. Your Thoughts:\n- One\n3. Time complexity: O(n) because one pass.\n4. Space complexity: O(1) because no extra storage."
  );
  assert.ok(parsed.time_complexity.startsWith("O(n)"));
  assert.ok(!/space/i.test(parsed.time_complexity));
  assert.ok(parsed.space_complexity.startsWith("O(1)"));
});

test("parseSolutionResponse consumes emphasis around section headings", () => {
  const layouts = [
    ["**Your Thoughts:**\n", "**Time complexity:** ", "**Space complexity:** "],
    ["**Thoughts**: ", "**Time complexity**: ", "*Space complexity*: "],
    ["### *Key Insights:*\n", "## **Complexity**\n### *Time complexity:* ", "### *Space complexity*\n"],
    ["2) __Reasoning:__\r\n", "3. __Time complexity__: ", "4) **Space complexity**: "],
    ["Approach:\n", "Time complexity: ", "Space complexity: "],
    ["Thoughts:\n", "Time complexity ", "Space complexity "]
  ];
  for (const [thoughtHeading, timeHeading, spaceHeading] of layouts) {
    const parsed = parseSolutionResponse(
      [
        "```python\n# Keep code intact\nprint('**Thoughts:**')\n```",
        `${thoughtHeading}* Use **a dictionary** and \`get\`.`,
        "**Retain this whole line.**",
        `${timeHeading}**O(n)** for one pass.\nTime complexity estimates depend on input.`,
        `${spaceHeading}O(1) because it uses *one* counter and \`get\`.`
      ].join("\n")
    );
    assert.deepEqual(
      parsed,
      {
        code: "# Keep code intact\nprint('**Thoughts:**')",
        thoughts: ["Use **a dictionary** and `get`.", "**Retain this whole line.**"],
        time_complexity: "**O(n)** for one pass.\nTime complexity estimates depend on input.",
        space_complexity: "O(1) because it uses *one* counter and `get`."
      },
      [thoughtHeading, timeHeading, spaceHeading].join(" / ")
    );
  }
});

test("parseSolutionResponse reads colonless complexity headings with formatted values or dash separators", () => {
  const formatted = parseSolutionResponse("Time complexity `O(n)`\n**Space complexity** — O(1) because no extra storage is used.");
  assert.equal(formatted.time_complexity, "`O(n)`");
  assert.equal(formatted.space_complexity, "— O(1) because no extra storage is used.");

  const dashed = parseSolutionResponse("Time complexity - O(n log n) because we sort.");
  assert.equal(dashed.time_complexity, "- O(n log n) because we sort.");
});

test("parseSolutionResponse keeps heading-like thoughts list items in the section", () => {
  const parsed = parseSolutionResponse([
    "2. **Your Thoughts:**",
    "- Sort the input.",
    "  - Approach: use two pointers.",
    "  1. Reasoning: each pointer only moves forward.",
    "- Stop when the pointers meet.",
    "3. **Time complexity:** O(n log n) because we sort first.",
    "4. **Space complexity:** O(1) because the sort is in place."
  ].join("\n"));
  assert.deepEqual(parsed.thoughts, [
    "Sort the input.",
    "Approach: use two pointers.",
    "Reasoning: each pointer only moves forward.",
    "Stop when the pointers meet."
  ]);
  assert.equal(parsed.time_complexity, "O(n log n) because we sort first.");
});

test("DeepSeek requests limit thinking so it cannot use up the whole answer budget", () => {
  const problemInfo = { problem_statement: "Two Sum" };
  const extraction = buildExtractionRequest({ provider: "deepseek", language: "python", imageDataList: [] });
  assert.equal(extraction.reasoning_effort as string, "none");
  assert.equal(extraction.max_tokens, 4000);

  const solving = [
    buildSolutionRequest({ provider: "deepseek", problemInfo, language: "python" }),
    buildSinglePassRequest({ provider: "deepseek", language: "python", imageDataList: [] }),
    buildDebugRequest({ provider: "deepseek", problemInfo, language: "python", imageDataList: [] })
  ];
  for (const request of solving) {
    assert.equal(request.reasoning_effort, "low");
    assert.equal(request.max_tokens, 16000);
  }

  for (const provider of ["openai", "custom"] as const) {
    const request = buildSolutionRequest({ provider, problemInfo, language: "python" });
    assert.equal(request.max_tokens, 4000);
    assert.equal("reasoning_effort" in request, false);
  }
});
