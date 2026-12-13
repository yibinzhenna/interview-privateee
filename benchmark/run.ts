// Runs every benchmark problem through each model with the app's own solve
// prompt, executes the answers locally, and prints a score per model.
//
//   npm run benchmark                                  every provider with a key in the environment
//   npm run benchmark -- --mock                        offline: reference answers, checks the suite itself
//   npm run benchmark -- --targets openai:gpt-4o,deepseek:deepseek-v4-pro
//   npm run benchmark -- --languages python --limit 10 --out results.json
//
// Keys come from OPENAI_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY,
// DEEPSEEK_API_KEY and CUSTOM_LLM_API_KEY. A custom server is only run when
// named in --targets; its URL comes from BENCHMARK_CUSTOM_BASE_URL.
// Generated code is run on this machine without a sandbox.

import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { OpenAI } from "openai";
import {
  buildSolutionPrompt,
  buildSolutionRequest,
  createOpenAIClientOptions,
  parseSolutionResponse
} from "../electron/openaiRequestBuilder";
import {
  APIProvider,
  SUPPORTED_PROVIDERS,
  getProviderConfig,
  isUnencryptedRemoteUrl,
  isValidProvider,
  resolveApiKey,
  resolveBaseUrl
} from "../electron/providers";
import { runProgram } from "../electron/solutionVerifier";
import { BENCHMARK_PROBLEMS, BenchmarkProblem } from "./problems";
import {
  BENCHMARK_LANGUAGES,
  BenchmarkLanguage,
  BenchmarkResult,
  buildCaseRunner,
  formatReport,
  isBenchmarkLanguage,
  scoreRun,
  summarize,
  toProblemInfo
} from "./scoring";

type Complete = (problem: BenchmarkProblem, language: BenchmarkLanguage) => Promise<string>;

interface Target {
  label: string;
  complete: Complete;
}

const SYSTEM_PROMPT =
  "You are an expert coding interview assistant. Provide clear, optimal solutions with detailed explanations.";

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
}

async function postJson<T>(url: string, headers: Record<string, string>, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

function liveTarget(provider: APIProvider, model: string, apiKey: string): Target {
  const config = getProviderConfig(provider);
  const label = `${provider}:${model}`;

  if (config.clientType === "openai-compatible") {
    const baseURL = resolveBaseUrl(provider, process.env.BENCHMARK_CUSTOM_BASE_URL);
    if (isUnencryptedRemoteUrl(baseURL)) {
      console.warn(`WARNING: ${label} uses plain http on another machine; prompts and any API key are sent unencrypted.`);
    }
    const client = new OpenAI(
      createOpenAIClientOptions(provider, apiKey, {
        baseURL,
        timeout: 120000
      })
    );
    return {
      label,
      complete: async (problem, language) => {
        const request = buildSolutionRequest({
          provider,
          model,
          problemInfo: toProblemInfo(problem),
          language
        });
        // The app only allows its listed models; the benchmark runs whichever one was named.
        const completion = await client.chat.completions.create({ ...request, model });
        return completion.choices[0]?.message?.content ?? "";
      }
    };
  }

  if (config.clientType === "gemini") {
    return {
      label,
      complete: async (problem, language) => {
        const data = await postJson<{ candidates?: { content?: { parts?: { text?: string }[] } }[] }>(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          { "x-goog-api-key": apiKey },
          {
            contents: [
              {
                role: "user",
                parts: [{ text: `${SYSTEM_PROMPT}\n\n${buildSolutionPrompt(toProblemInfo(problem), language)}` }]
              }
            ],
            generationConfig: { temperature: 0.2, maxOutputTokens: 4000 }
          }
        );
        const parts = data?.candidates?.[0]?.content?.parts ?? [];
        return parts.map((part) => part.text ?? "").join("");
      }
    };
  }

  return {
    label,
    complete: async (problem, language) => {
      const data = await postJson<{ content?: { type?: string; text?: string }[] }>(
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        {
          model,
          max_tokens: 4000,
          temperature: 0.2,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: buildSolutionPrompt(toProblemInfo(problem), language) }]
        }
      );
      const blocks = data?.content ?? [];
      return blocks.map((block) => (block.type === "text" ? block.text ?? "" : "")).join("");
    }
  };
}

const MOCK_TARGET: Target = {
  label: "mock:reference",
  complete: async (problem, language) =>
    `\`\`\`${language}\n${problem.reference[language]}\n\`\`\`\n\nThoughts:\n- Reference answer.\n\nTime complexity: O(n).\nSpace complexity: O(n).`
};

function resolveTargets(): { targets: Target[]; skipped: string[] } {
  const skipped: string[] = [];
  if (process.argv.includes("--mock")) return { targets: [MOCK_TARGET], skipped };

  const named = option("targets");
  const specs: { provider: APIProvider; model: string }[] = [];
  if (named) {
    for (const spec of named.split(",").map((part) => part.trim()).filter(Boolean)) {
      const colon = spec.indexOf(":");
      const provider = colon === -1 ? spec : spec.slice(0, colon);
      if (!isValidProvider(provider)) throw new Error(`Unknown provider in --targets: ${spec}`);
      const model = colon === -1 ? "" : spec.slice(colon + 1);
      specs.push({ provider, model: model || getProviderConfig(provider).defaultModels.solution });
    }
  } else {
    for (const provider of SUPPORTED_PROVIDERS) {
      if (provider === "custom") continue;
      specs.push({ provider, model: getProviderConfig(provider).defaultModels.solution });
    }
  }

  const targets: Target[] = [];
  for (const { provider, model } of specs) {
    const key = resolveApiKey(provider, "");
    if (!key.apiKey) {
      skipped.push(`${provider}:${model} (${getProviderConfig(provider).envVar} not set)`);
      continue;
    }
    targets.push(liveTarget(provider, model, key.apiKey));
  }
  return { targets, skipped };
}

async function runOne(
  target: Target,
  problem: BenchmarkProblem,
  language: BenchmarkLanguage
): Promise<BenchmarkResult> {
  const base = { target: target.label, language, problemId: problem.id, difficulty: problem.difficulty };
  const start = performance.now();
  let answer: string;
  try {
    answer = await target.complete(problem, language);
  } catch (error) {
    return {
      ...base,
      passed: false,
      latencyMs: performance.now() - start,
      error: `Request failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300)
    };
  }
  const latencyMs = performance.now() - start;
  const code = parseSolutionResponse(answer).code;
  const output = await runProgram(language, `${code}\n${buildCaseRunner(problem, language)}`, {
    timeoutMs: 10000
  });
  const score = scoreRun(problem, output);
  return { ...base, passed: score.passed, latencyMs, error: score.error };
}

async function inParallel<T, R>(items: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await work(items[index]);
      }
    })
  );
  return out;
}

async function main(): Promise<void> {
  const concurrencyAt = process.argv.indexOf("--concurrency");
  const width = concurrencyAt === -1 ? 4 : Number(process.argv[concurrencyAt + 1]);
  if (!Number.isInteger(width) || width <= 0) {
    console.error("--concurrency must be a positive integer.");
    process.exitCode = 1;
    return;
  }

  const requested = (option("languages") ?? BENCHMARK_LANGUAGES.join(","))
    .split(",")
    .map((language) => language.trim())
    .filter(Boolean);
  const unknown = requested.filter((language) => !isBenchmarkLanguage(language));
  if (unknown.length) throw new Error(`Unsupported benchmark language: ${unknown.join(", ")}`);

  // Without a runtime every answer would count as wrong, so leave the language out.
  const languages: string[] = [];
  for (const language of requested) {
    if ((await runProgram(language, ""))?.exitCode === 0) languages.push(language);
    else console.log(`NOT RUN: ${language} (no ${language} runtime installed)`);
  }

  const limit = Number(option("limit")) || BENCHMARK_PROBLEMS.length;
  const problems = BENCHMARK_PROBLEMS.slice(0, limit);
  const { targets, skipped } = resolveTargets();

  console.log(`Benchmark: ${problems.length} problems x ${languages.length} language(s)`);
  for (const entry of skipped) console.log(`NOT RUN: ${entry}`);
  if (languages.length === 0) {
    console.log("No language to run.");
    process.exitCode = 1;
    return;
  }
  if (targets.length === 0) {
    console.log("No model to run. Set a provider key, or pass --mock to check the suite offline.");
    process.exitCode = 1;
    return;
  }

  const results: BenchmarkResult[] = [];
  for (const target of targets) {
    const jobs = (languages as BenchmarkLanguage[]).flatMap((language) =>
      problems.map((problem) => ({ problem, language }))
    );
    const rows = await inParallel(jobs, width, ({ problem, language }) => runOne(target, problem, language));
    results.push(...rows);
    console.log(`MEASURED: ${target.label} solved ${rows.filter((row) => row.passed).length}/${rows.length}`);
  }

  const summaries = summarize(results);
  console.log(`\n${formatReport(summaries, results)}`);
  if (targets.length > 1) {
    console.log(`\nBest: ${summaries[0].target} (highest pass rate, then lowest median latency).`);
  }

  const out = option("out");
  if (out) {
    fs.writeFileSync(out, JSON.stringify({ summaries, results }, null, 2));
    console.log(`\nWrote ${out}`);
  }
  if (targets[0] === MOCK_TARGET && results.some((result) => !result.passed)) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Benchmark failed:", error);
  process.exitCode = 1;
});
