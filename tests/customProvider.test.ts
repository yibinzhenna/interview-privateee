import test from "node:test";
import assert from "node:assert/strict";
import { OpenAI } from "openai";
import {
  DEFAULT_CUSTOM_BASE_URL,
  PLACEHOLDER_API_KEY,
  SUPPORTED_PROVIDERS,
  getModelsForStage,
  isOpenAICompatibleProvider,
  isValidApiKeyFormatForProvider,
  isModelListResponse,
  isUnencryptedRemoteUrl,
  normalizeBaseUrl,
  resolveApiKey,
  resolveBaseUrl,
  sanitizeModelForStage
} from "../electron/providers";
import {
  canUseSinglePassSolve,
  createOpenAIClientOptions,
  formatOpenAICompatibleError
} from "../electron/openaiRequestBuilder";

test("custom provider is OpenAI-compatible, needs no key, and accepts any model id", () => {
  assert.ok(SUPPORTED_PROVIDERS.includes("custom"));
  assert.equal(isOpenAICompatibleProvider("custom"), true);
  assert.deepEqual(getModelsForStage("custom", "extraction"), []);

  assert.equal(sanitizeModelForStage("qwen2.5-coder:32b", "custom", "solution"), "qwen2.5-coder:32b");
  assert.equal(sanitizeModelForStage("  llava  ", "custom", "extraction"), "llava");
  assert.equal(sanitizeModelForStage("", "custom", "debugging"), "llama3.2-vision");
  assert.equal(sanitizeModelForStage(undefined, "custom", "solution"), "llama3.2-vision");
  // Built-in providers still reject unknown model ids.
  assert.equal(sanitizeModelForStage("qwen2.5-coder:32b", "openai", "solution"), "gpt-4o");

  assert.deepEqual(resolveApiKey("custom", "", {}), {
    apiKey: PLACEHOLDER_API_KEY,
    source: "none"
  });
  assert.deepEqual(resolveApiKey("custom", " abc ", {}), { apiKey: "abc", source: "settings" });
  assert.deepEqual(resolveApiKey("custom", "", { CUSTOM_LLM_API_KEY: "envkey" }), {
    apiKey: "envkey",
    source: "env"
  });
  assert.deepEqual(resolveApiKey("openai", "", {}), { apiKey: "", source: "none" });
  assert.equal(isValidApiKeyFormatForProvider("anything", "custom"), true);

  assert.equal(canUseSinglePassSolve("custom", "llava", "llava"), true);
  assert.equal(canUseSinglePassSolve("custom", "llava", "qwen2.5-coder"), false);
});

test("normalizeBaseUrl and resolveBaseUrl accept http(s) URLs only and fall back to Ollama", () => {
  assert.equal(normalizeBaseUrl(" http://localhost:1234/v1/ "), "http://localhost:1234/v1");
  assert.equal(normalizeBaseUrl("https://openrouter.ai/api/v1"), "https://openrouter.ai/api/v1");
  assert.equal(normalizeBaseUrl("localhost:11434"), "");
  assert.equal(normalizeBaseUrl("file:///etc/passwd"), "");
  assert.equal(normalizeBaseUrl("http://localhost:1234/v1?key=abc"), "");
  assert.equal(normalizeBaseUrl("http://localhost:1234/v1#frag"), "");
  assert.equal(normalizeBaseUrl(""), "");
  assert.equal(normalizeBaseUrl(undefined), "");
  assert.equal(normalizeBaseUrl(42), "");

  assert.equal(resolveBaseUrl("custom", ""), DEFAULT_CUSTOM_BASE_URL);
  assert.equal(resolveBaseUrl("custom", "not a url"), DEFAULT_CUSTOM_BASE_URL);
  assert.equal(resolveBaseUrl("custom", "http://10.0.0.5:8000/v1"), "http://10.0.0.5:8000/v1");
  // A custom URL never redirects a built-in provider.
  assert.equal(resolveBaseUrl("deepseek", "http://evil.example/v1"), "https://api.deepseek.com");
  assert.equal(resolveBaseUrl("openai", "http://evil.example/v1"), undefined);
});

test("OpenAI SDK sends custom-provider requests to the configured base URL", async () => {
  const urls: string[] = [];
  const mockFetch = async (input: Parameters<typeof fetch>[0]) => {
    urls.push(String(input));
    return new Response(
      JSON.stringify({
        id: "x",
        object: "chat.completion",
        created: 0,
        model: "llava",
        choices: [
          { index: 0, finish_reason: "stop", message: { role: "assistant", content: "ok" } }
        ]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const baseURL = resolveBaseUrl("custom", "http://localhost:1234/v1/");
  const client = new OpenAI(
    createOpenAIClientOptions("custom", resolveApiKey("custom", "", {}).apiKey, {
      baseURL,
      fetch: mockFetch as unknown as typeof fetch
    })
  );
  const res = await client.chat.completions.create({
    model: "llava",
    messages: [{ role: "user", content: "hi" }]
  });
  assert.equal(res.choices[0].message.content, "ok");
  assert.deepEqual(urls, ["http://localhost:1234/v1/chat/completions"]);

  const defaults = createOpenAIClientOptions("custom", "k");
  assert.equal(defaults.baseURL, DEFAULT_CUSTOM_BASE_URL);
});

test("custom provider errors point at the server and the model name", () => {
  assert.match(
    formatOpenAICompatibleError({ message: "Connection error." }, "custom"),
    /Could not reach the model server/
  );
  assert.match(
    formatOpenAICompatibleError({ cause: { code: "ECONNREFUSED" } }, "custom"),
    /Could not reach the model server/
  );
  assert.match(formatOpenAICompatibleError({ status: 404 }, "custom"), /model name/);
  assert.doesNotMatch(
    formatOpenAICompatibleError({ message: "Connection error." }, "openai"),
    /model server/
  );
});

test("isModelListResponse accepts model lists and rejects web pages and other JSON", () => {
  assert.equal(isModelListResponse({ object: "list", data: [{ id: "llava" }] }), true);
  assert.equal(isModelListResponse({ data: [] }), true);
  assert.equal(isModelListResponse(null), false);
  assert.equal(isModelListResponse("<html></html>"), false);
  assert.equal(isModelListResponse({ status: "ok" }), false);
});

test("isUnencryptedRemoteUrl flags http only for hosts other than this computer", () => {
  assert.equal(isUnencryptedRemoteUrl("http://192.168.1.20:11434/v1"), true);
  assert.equal(isUnencryptedRemoteUrl("http://example.com/v1"), true);
  assert.equal(isUnencryptedRemoteUrl("http://127.example.com/v1"), true);
  assert.equal(isUnencryptedRemoteUrl("http://localhost:11434/v1"), false);
  assert.equal(isUnencryptedRemoteUrl("http://127.0.0.1:1234/v1"), false);
  assert.equal(isUnencryptedRemoteUrl("http://[::1]:1234/v1"), false);
  assert.equal(isUnencryptedRemoteUrl("https://example.com/v1"), false);
  assert.equal(isUnencryptedRemoteUrl(""), false);
});
