import test from "node:test";
import assert from "node:assert/strict";
import {
  PROVIDER_CONFIGS,
  SUPPORTED_PROVIDERS,
  getInvalidKeyFormatError,
  getMissingKeyError,
  getModelsForStage,
  getProviderConfig,
  isOpenAICompatibleProvider,
  isValidApiKeyFormatForProvider,
  isValidProvider,
  resolveApiKey,
  sanitizeModelForStage
} from "../electron/providers";

test("DeepSeek provider config has expected OpenAI-compatible shape and verified V4 models", () => {
  assert.ok(SUPPORTED_PROVIDERS.includes("deepseek"));
  const cfg = getProviderConfig("deepseek");

  assert.equal(cfg.id, "deepseek");
  assert.equal(cfg.clientType, "openai-compatible");
  assert.equal(cfg.baseURL, "https://api.deepseek.com");
  assert.equal(cfg.envVar, "DEEPSEEK_API_KEY");
  assert.equal(cfg.defaultModels.extraction, "deepseek-flash");
  assert.equal(cfg.defaultModels.solution, "deepseek-v4-pro");
  assert.equal(cfg.defaultModels.debugging, "deepseek-flash");

  const modelIds = cfg.models.map((m) => m.id);
  assert.deepEqual(modelIds, ["deepseek-flash", "deepseek-v4-pro"]);
});

test("provider classification helpers distinguish OpenAI-compatible vs native providers", () => {
  assert.equal(isValidProvider("deepseek"), true);
  assert.equal(isValidProvider("openai"), true);
  assert.equal(isValidProvider("gemini"), true);
  assert.equal(isValidProvider("anthropic"), true);
  assert.equal(isValidProvider("unknown"), false);

  assert.equal(isOpenAICompatibleProvider("openai"), true);
  assert.equal(isOpenAICompatibleProvider("deepseek"), true);
  assert.equal(isOpenAICompatibleProvider("gemini"), false);
  assert.equal(isOpenAICompatibleProvider("anthropic"), false);
});

test("DeepSeek enforces vision-capable model for extraction and debugging stages", () => {
  const extractionModels = getModelsForStage("deepseek", "extraction").map((m) => m.id);
  const debuggingModels = getModelsForStage("deepseek", "debugging").map((m) => m.id);
  const solutionModels = getModelsForStage("deepseek", "solution").map((m) => m.id);

  assert.deepEqual(extractionModels, ["deepseek-flash"]);
  assert.deepEqual(debuggingModels, ["deepseek-flash"]);
  assert.deepEqual(solutionModels, ["deepseek-flash", "deepseek-v4-pro"]);

  // Text-only deepseek-v4-pro falls back to deepseek-flash for vision stages
  assert.equal(
    sanitizeModelForStage("deepseek-v4-pro", "deepseek", "extraction"),
    "deepseek-flash"
  );
  assert.equal(
    sanitizeModelForStage("deepseek-v4-pro", "deepseek", "debugging"),
    "deepseek-flash"
  );
  // Text-only deepseek-v4-pro is preserved for solution stage
  assert.equal(
    sanitizeModelForStage("deepseek-v4-pro", "deepseek", "solution"),
    "deepseek-v4-pro"
  );
  // Unknown/legacy model falls back to configured default for that stage
  assert.equal(
    sanitizeModelForStage("deepseek-chat", "deepseek", "solution"),
    PROVIDER_CONFIGS.deepseek.defaultModels.solution
  );
});

test("resolveApiKey prefers settings key, falls back to DEEPSEEK_API_KEY env var, or returns none", () => {
  const fromSettings = resolveApiKey("deepseek", "sk-settings-12345678901234567890", {
    DEEPSEEK_API_KEY: "sk-env-99999999999999999999"
  });
  assert.deepEqual(fromSettings, {
    apiKey: "sk-settings-12345678901234567890",
    source: "settings"
  });

  const fromEnv = resolveApiKey("deepseek", "   ", {
    DEEPSEEK_API_KEY: "sk-env-99999999999999999999"
  });
  assert.deepEqual(fromEnv, {
    apiKey: "sk-env-99999999999999999999",
    source: "env"
  });

  const none = resolveApiKey("deepseek", "", {});
  assert.deepEqual(none, { apiKey: "", source: "none" });
});

test("API key format validation and missing/invalid error messages are clear for DeepSeek", () => {
  assert.equal(
    isValidApiKeyFormatForProvider("sk-1234567890abcdef1234567890abcdef", "deepseek"),
    true
  );
  assert.equal(isValidApiKeyFormatForProvider("bad-key", "deepseek"), false);
  assert.equal(isValidApiKeyFormatForProvider("", "deepseek"), false);

  const missingMsg = getMissingKeyError("deepseek");
  assert.match(missingMsg, /DeepSeek/);
  assert.match(missingMsg, /DEEPSEEK_API_KEY/);

  const invalidMsg = getInvalidKeyFormatError("deepseek");
  assert.match(invalidMsg, /DeepSeek/);
  assert.match(invalidMsg, /sk-/);
});
