import http from "node:http";
import type { AddressInfo } from "node:net";

export const FAKE_MODEL = "fake-model";
export const FOLLOW_UP_ANSWER = "It adds the two numbers in constant time.";

const SOLUTION = [
  "```python",
  "def add(a, b):",
  "    return a + b",
  "```",
  "",
  "**Your Thoughts:**",
  "- Adding two numbers needs no extra data structure.",
  "",
  "**Time complexity:** O(1) because it is a single addition.",
  "**Space complexity:** O(1) because nothing is stored."
].join("\n");

const HARNESS = [
  "```python",
  "try:",
  "    actual = add(2, 3)",
  '    print("EXAMPLE 1 PASS" if actual == 5 else f"EXAMPLE 1 FAIL expected=5 actual={actual}")',
  "except Exception as error:",
  '    print(f"EXAMPLE 1 FAIL expected=5 actual={error}")',
  "```"
].join("\n");

const STRESS = [
  "```python",
  "import random",
  "rng = random.Random(12345)",
  "n = 0",
  "for _ in range(50):",
  "    a, b = rng.randint(-9, 9), rng.randint(-9, 9)",
  "    assert add(a, b) == sum([a, b])",
  "    n += 1",
  'print("STRESS DONE", n)',
  "```"
].join("\n");

export const MOCK_PROBLEM = {
  title: "Largest of three",
  statement: "Return the largest of three integers.",
  constraints: "-1000 <= a, b, c <= 1000",
  examples: ["Input: 1, 5, 3 Output: 5"]
};
export const INTERVIEWER_REPLY = "What is the time complexity of that?";
export const SCORECARD = {
  scores: { problem_solving: 4, correctness: 5, complexity: 3, communication: 4 },
  verdict: "hire",
  summary: "Solved it directly and explained the idea.",
  strengths: ["Used the built-in max correctly."],
  improvements: ["State the complexity before being asked."]
};

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part?.text === "string" ? part.text : ""))
    .join("\n");
}

function replyFor(prompt: string): string {
  if (prompt.includes("Write a test harness")) return HARNESS;
  if (prompt.includes("Write a randomized stress test")) return STRESS;
  if (prompt.includes("why is this fast")) return FOLLOW_UP_ANSWER;
  if (prompt.includes("Set one")) return JSON.stringify(MOCK_PROBLEM);
  if (prompt.includes("writing up a coding interview")) return JSON.stringify(SCORECARD);
  if (prompt.includes("running a coding interview")) return INTERVIEWER_REPLY;
  return SOLUTION;
}

export interface FakeModelServer {
  baseUrl: string;
  prompts: string[];
  close: () => Promise<void>;
}

export interface FakeModelServerOptions {
  scorecardDelayMs?: number;
  responseDelayMs?: (prompt: string) => number;
  shouldFail?: (prompt: string) => boolean;
  onResponseAborted?: (prompt: string) => void;
}

/** A local stand-in for an OpenAI-compatible model server, with canned answers. */
export async function startFakeModelServer(
  options: FakeModelServerOptions = {}
): Promise<FakeModelServer> {
  const scorecardDelayMs = options.scorecardDelayMs ?? 0;
  const prompts: string[] = [];
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url?.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: FAKE_MODEL, object: "model" }] }));
      return;
    }
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}") as {
        stream?: boolean;
        messages?: { content: unknown }[];
      };
      const prompt = (body.messages ?? []).map((m) => textOf(m.content)).join("\n");
      prompts.push(prompt);
      if (options.shouldFail?.(prompt)) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Test model rejected the question" } }));
        return;
      }
      const reply = replyFor(prompt);
      const delayMs = options.responseDelayMs?.(prompt) ??
        (prompt.includes("writing up a coding interview") ? scorecardDelayMs : 0);
      const sendReply = () => {
        const base = { id: "chatcmpl-fake", created: 0, model: FAKE_MODEL };
        if (!body.stream) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              ...base,
              object: "chat.completion",
              choices: [
                { index: 0, finish_reason: "stop", message: { role: "assistant", content: reply } }
              ]
            })
          );
          return;
        }
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (let i = 0; i < reply.length; i += 16) {
          const chunk = {
            ...base,
            object: "chat.completion.chunk",
            choices: [
              { index: 0, delta: { content: reply.slice(i, i + 16) }, finish_reason: null }
            ]
          };
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }
        res.end("data: [DONE]\n\n");
      };
      if (delayMs > 0) {
        const timer = setTimeout(sendReply, delayMs);
        res.once("close", () => {
          clearTimeout(timer);
          if (!res.writableFinished) options.onResponseAborted?.(prompt);
        });
      } else {
        sendReply();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    prompts,
    close: () => new Promise((resolve) => server.close(() => resolve()))
  };
}
