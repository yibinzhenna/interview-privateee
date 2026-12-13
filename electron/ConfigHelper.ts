// ConfigHelper.ts
import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import { EventEmitter } from "events"
import { OpenAI } from "openai"
import {
  APIProvider,
  PROVIDER_CONFIGS,
  ResolvedApiKey,
  SUPPORTED_PROVIDERS,
  getInvalidKeyFormatError,
  getMissingKeyError,
  isOpenAICompatibleProvider,
  isValidApiKeyFormatForProvider,
  isModelListResponse,
  isValidProvider,
  normalizeBaseUrl,
  resolveApiKey,
  resolveBaseUrl,
  sanitizeModelForStage
} from "./providers"
import {
  createOpenAIClientOptions,
  formatOpenAICompatibleError
} from "./openaiRequestBuilder"

import { sanitizeQuestionType } from "./questionModes"
import type { QuestionType } from "./questionModes"

export interface Config {
  apiKey: string;
  apiProvider: APIProvider;
  extractionModel: string;
  solutionModel: string;
  debuggingModel: string;
  language: string;
  opacity: number;
  verifySolutions: boolean;
  /** Hide the solution behind hints until the user asks to see it. */
  coachMode: boolean;
  /** Keep solved problems in a local file for review. */
  saveHistory: boolean;
  /** What kind of interview question the screenshots show. */
  questionType: QuestionType;
  /** Base URL for the "custom" provider, e.g. http://localhost:11434/v1 */
  customBaseUrl: string;
}

export class ConfigHelper extends EventEmitter {
  private configPath: string;
  private defaultConfig: Config = {
    apiKey: "",
    apiProvider: "gemini",
    extractionModel: PROVIDER_CONFIGS.gemini.defaultModels.extraction,
    solutionModel: PROVIDER_CONFIGS.gemini.defaultModels.solution,
    debuggingModel: PROVIDER_CONFIGS.gemini.defaultModels.debugging,
    language: "python",
    opacity: 1.0,
    verifySolutions: true,
    coachMode: false,
    saveHistory: true,
    questionType: "coding",
    customBaseUrl: ""
  };

  constructor() {
    super();
    try {
      this.configPath = path.join(app.getPath("userData"), "config.json");
      console.log("Config path:", this.configPath);
    } catch {
      console.warn("Could not access user data path, using fallback");
      this.configPath = path.join(process.cwd(), "config.json");
    }

    this.ensureConfigExists();
  }

  private ensureConfigExists(): void {
    try {
      if (!fs.existsSync(this.configPath)) {
        this.saveConfig(this.defaultConfig);
      }
    } catch (err) {
      console.error("Error ensuring config exists:", err);
    }
  }

  public loadConfig(): Config {
    try {
      if (fs.existsSync(this.configPath)) {
        const configData = fs.readFileSync(this.configPath, "utf8");
        const config = JSON.parse(configData) as Partial<Config>;

        const provider: APIProvider = isValidProvider(config.apiProvider)
          ? config.apiProvider
          : "gemini";

        const merged: Config = {
          ...this.defaultConfig,
          ...config,
          apiProvider: provider,
          customBaseUrl: normalizeBaseUrl(config.customBaseUrl),
          questionType: sanitizeQuestionType(config.questionType),
          extractionModel: sanitizeModelForStage(
            config.extractionModel,
            provider,
            "extraction"
          ),
          solutionModel: sanitizeModelForStage(
            config.solutionModel,
            provider,
            "solution"
          ),
          debuggingModel: sanitizeModelForStage(
            config.debuggingModel,
            provider,
            "debugging"
          )
        };

        return merged;
      }

      this.saveConfig(this.defaultConfig);
      return this.defaultConfig;
    } catch (err) {
      console.error("Error loading config:", err);
      return this.defaultConfig;
    }
  }

  public saveConfig(config: Config): void {
    try {
      const configDir = path.dirname(this.configPath);
      if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir, { recursive: true });
      }
      fs.writeFileSync(this.configPath, JSON.stringify(config, null, 2));
    } catch (err) {
      console.error("Error saving config:", err);
    }
  }

  public updateConfig(updates: Partial<Config>): Config {
    try {
      const currentConfig = this.loadConfig();
      let provider: APIProvider =
        updates.apiProvider && isValidProvider(updates.apiProvider)
          ? updates.apiProvider
          : currentConfig.apiProvider;

      // Auto-detect provider based on API key format if a new key is provided without explicit provider
      if (updates.apiKey && !updates.apiProvider) {
        const trimmedKey = updates.apiKey.trim();
        if (trimmedKey.startsWith("sk-ant-")) {
          provider = "anthropic";
          console.log("Auto-detected Anthropic API key format");
        } else if (trimmedKey.startsWith("sk-")) {
          provider =
            currentConfig.apiProvider === "deepseek" ? "deepseek" : "openai";
          console.log(`Using ${provider} API key format`);
        } else {
          provider = "gemini";
          console.log("Using Gemini API key format (default)");
        }
        updates.apiProvider = provider;
      }

      // If provider is changing, reset models to the configured defaults for that provider
      if (updates.apiProvider && updates.apiProvider !== currentConfig.apiProvider) {
        const defaults = PROVIDER_CONFIGS[provider].defaultModels;
        updates.extractionModel = updates.extractionModel || defaults.extraction;
        updates.solutionModel = updates.solutionModel || defaults.solution;
        updates.debuggingModel = updates.debuggingModel || defaults.debugging;
      }

      if (updates.extractionModel !== undefined) {
        updates.extractionModel = sanitizeModelForStage(
          updates.extractionModel,
          provider,
          "extraction"
        );
      }
      if (updates.solutionModel !== undefined) {
        updates.solutionModel = sanitizeModelForStage(
          updates.solutionModel,
          provider,
          "solution"
        );
      }
      if (updates.debuggingModel !== undefined) {
        updates.debuggingModel = sanitizeModelForStage(
          updates.debuggingModel,
          provider,
          "debugging"
        );
      }

      if (updates.customBaseUrl !== undefined) {
        updates.customBaseUrl = normalizeBaseUrl(updates.customBaseUrl);
      }

      const newConfig: Config = { ...currentConfig, ...updates, apiProvider: provider };
      this.saveConfig(newConfig);

      if (
        updates.apiKey !== undefined ||
        updates.apiProvider !== undefined ||
        updates.customBaseUrl !== undefined ||
        updates.extractionModel !== undefined ||
        updates.solutionModel !== undefined ||
        updates.debuggingModel !== undefined ||
        updates.language !== undefined
      ) {
        this.emit("config-updated", newConfig);
      }

      return newConfig;
    } catch (error) {
      console.error("Error updating config:", error);
      return this.defaultConfig;
    }
  }

  public getResolvedApiKey(provider?: APIProvider): ResolvedApiKey {
    const config = this.loadConfig();
    const targetProvider = provider || config.apiProvider;
    const configuredKey =
      targetProvider === config.apiProvider ? config.apiKey : "";
    return resolveApiKey(targetProvider, configuredKey);
  }

  public getBaseUrl(provider?: APIProvider): string | undefined {
    const config = this.loadConfig();
    return resolveBaseUrl(provider || config.apiProvider, config.customBaseUrl);
  }

  public getEnvKeyStatus(): Record<APIProvider, boolean> {
    const status = {} as Record<APIProvider, boolean>;
    for (const provider of SUPPORTED_PROVIDERS) {
      status[provider] = resolveApiKey(provider, "").source === "env";
    }
    return status;
  }

  public hasApiKey(): boolean {
    return this.getResolvedApiKey().apiKey.length > 0;
  }

  public isValidApiKeyFormat(apiKey: string, provider?: APIProvider): boolean {
    let targetProvider = provider;
    if (!targetProvider) {
      const trimmed = apiKey.trim();
      if (trimmed.startsWith("sk-ant-")) {
        targetProvider = "anthropic";
      } else if (trimmed.startsWith("sk-")) {
        targetProvider = "openai";
      } else {
        targetProvider = "gemini";
      }
    }

    return isValidApiKeyFormatForProvider(apiKey, targetProvider);
  }

  public getOpacity(): number {
    const config = this.loadConfig();
    return config.opacity !== undefined ? config.opacity : 1.0;
  }

  public setOpacity(opacity: number): void {
    const validOpacity = Math.min(1.0, Math.max(0.1, opacity));
    this.updateConfig({ opacity: validOpacity });
  }

  public getLanguage(): string {
    const config = this.loadConfig();
    return config.language || "python";
  }

  public setLanguage(language: string): void {
    this.updateConfig({ language });
  }

  public async testApiKey(
    apiKey: string,
    provider?: APIProvider,
    baseUrl?: string
  ): Promise<{ valid: boolean; error?: string }> {
    const config = this.loadConfig();
    const targetProvider: APIProvider =
      provider && isValidProvider(provider) ? provider : config.apiProvider;

    const resolvedKey =
      apiKey && apiKey.trim().length > 0
        ? apiKey.trim()
        : resolveApiKey(targetProvider, "").apiKey;

    if (!resolvedKey) {
      return { valid: false, error: getMissingKeyError(targetProvider) };
    }

    if (!isValidApiKeyFormatForProvider(resolvedKey, targetProvider)) {
      return { valid: false, error: getInvalidKeyFormatError(targetProvider) };
    }

    if (isOpenAICompatibleProvider(targetProvider)) {
      return this.testOpenAICompatibleKey(
        resolvedKey,
        targetProvider,
        resolveBaseUrl(targetProvider, baseUrl ?? config.customBaseUrl)
      );
    } else if (targetProvider === "gemini") {
      return this.testGeminiKey(resolvedKey);
    } else if (targetProvider === "anthropic") {
      return this.testAnthropicKey(resolvedKey);
    }

    return { valid: false, error: "Unknown API provider" };
  }

  private async testOpenAICompatibleKey(
    apiKey: string,
    provider: APIProvider,
    baseURL?: string
  ): Promise<{ valid: boolean; error?: string }> {
    try {
      const client = new OpenAI(
        createOpenAIClientOptions(provider, apiKey, baseURL ? { baseURL } : {})
      );
      if (PROVIDER_CONFIGS[provider].userDefinedEndpoint) {
        // Any web page answers 200; require an actual model list.
        const response = await client.models.list().asResponse();
        const body: unknown = await response.json().catch(() => null);
        if (!isModelListResponse(body)) {
          return {
            valid: false,
            error:
              "That URL answered, but not like an OpenAI-compatible API. Check that the base URL ends in /v1."
          };
        }
        return { valid: true };
      }
      await client.models.list();
      return { valid: true };
    } catch (error: unknown) {
      console.error(`${provider} API key test failed:`, error);
      return {
        valid: false,
        error: formatOpenAICompatibleError(error, provider)
      };
    }
  }

  private async testGeminiKey(
    apiKey: string
  ): Promise<{ valid: boolean; error?: string }> {
    try {
      if (apiKey && apiKey.trim().length >= 10) {
        return { valid: true };
      }
      return { valid: false, error: getInvalidKeyFormatError("gemini") };
    } catch (error: unknown) {
      console.error("Gemini API key test failed:", error);
      const message =
        error instanceof Error ? `Error: ${error.message}` : "Unknown error validating Gemini API key";
      return { valid: false, error: message };
    }
  }

  private async testAnthropicKey(
    apiKey: string
  ): Promise<{ valid: boolean; error?: string }> {
    try {
      if (isValidApiKeyFormatForProvider(apiKey, "anthropic")) {
        return { valid: true };
      }
      return { valid: false, error: getInvalidKeyFormatError("anthropic") };
    } catch (error: unknown) {
      console.error("Anthropic API key test failed:", error);
      const message =
        error instanceof Error ? `Error: ${error.message}` : "Unknown error validating Anthropic API key";
      return { valid: false, error: message };
    }
  }
}

export const configHelper = new ConfigHelper();
