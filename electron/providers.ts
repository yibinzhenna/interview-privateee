// providers.ts
// Shared provider and model configuration (zero Electron/Node runtime dependencies
// so both main process, renderer UI, unit tests, and scripts can import it).

export type APIProvider = "openai" | "gemini" | "anthropic" | "deepseek" | "custom";

export type ModelStage = "extraction" | "solution" | "debugging";

export type KeySource = "settings" | "env" | "none";

export type ProviderClientType = "openai-compatible" | "gemini" | "anthropic";

export interface ProviderModelOption {
  id: string;
  name: string;
  description: string;
  supportsVision: boolean;
}

export interface ProviderConfig {
  id: APIProvider;
  displayName: string;
  subtitle: string;
  clientType: ProviderClientType;
  baseURL?: string;
  /** The user sets the base URL and types model ids (Ollama, LM Studio, ...). */
  userDefinedEndpoint?: boolean;
  /** Local servers usually need no key. */
  keyOptional?: boolean;
  envVar: string;
  keyPrefix?: string;
  keyPlaceholder: string;
  signupUrl: string;
  apiKeysUrl: string;
  defaultModels: Record<ModelStage, string>;
  models: ProviderModelOption[];
}

export interface ResolvedApiKey {
  apiKey: string;
  source: KeySource;
}

export const SUPPORTED_PROVIDERS: readonly APIProvider[] = [
  "openai",
  "gemini",
  "anthropic",
  "deepseek",
  "custom"
] as const;

export const DEFAULT_CUSTOM_BASE_URL = "http://localhost:11434/v1";
/** Sent when a key-optional provider has no key; the OpenAI SDK rejects an empty one. */
export const PLACEHOLDER_API_KEY = "not-needed";

export const PROVIDER_CONFIGS: Record<APIProvider, ProviderConfig> = {
  openai: {
    id: "openai",
    displayName: "OpenAI",
    subtitle: "GPT-4o models",
    clientType: "openai-compatible",
    envVar: "OPENAI_API_KEY",
    keyPrefix: "sk-",
    keyPlaceholder: "sk-...",
    signupUrl: "https://platform.openai.com/signup",
    apiKeysUrl: "https://platform.openai.com/api-keys",
    defaultModels: {
      extraction: "gpt-4o",
      solution: "gpt-4o",
      debugging: "gpt-4o"
    },
    models: [
      {
        id: "gpt-4o",
        name: "gpt-4o",
        description: "Strong overall performance for extraction, coding, and debugging",
        supportsVision: true
      },
      {
        id: "gpt-4o-mini",
        name: "gpt-4o-mini",
        description: "Faster, more cost-effective option",
        supportsVision: true
      }
    ]
  },
  gemini: {
    id: "gemini",
    displayName: "Gemini",
    subtitle: "Gemini models",
    clientType: "gemini",
    envVar: "GEMINI_API_KEY",
    keyPlaceholder: "Enter your Gemini API key",
    signupUrl: "https://aistudio.google.com/",
    apiKeysUrl: "https://aistudio.google.com/app/apikey",
    defaultModels: {
      extraction: "gemini-2.0-flash",
      solution: "gemini-2.0-flash",
      debugging: "gemini-2.0-flash"
    },
    models: [
      {
        id: "gemini-1.5-pro",
        name: "Gemini 1.5 Pro",
        description: "Strong overall performance for complex problems",
        supportsVision: true
      },
      {
        id: "gemini-2.0-flash",
        name: "Gemini 2.0 Flash",
        description: "Faster, more cost-effective option",
        supportsVision: true
      }
    ]
  },
  anthropic: {
    id: "anthropic",
    displayName: "Claude",
    subtitle: "Claude 3 models",
    clientType: "anthropic",
    envVar: "ANTHROPIC_API_KEY",
    keyPrefix: "sk-ant-",
    keyPlaceholder: "sk-ant-...",
    signupUrl: "https://console.anthropic.com/signup",
    apiKeysUrl: "https://console.anthropic.com/settings/keys",
    defaultModels: {
      extraction: "claude-3-7-sonnet-20250219",
      solution: "claude-3-7-sonnet-20250219",
      debugging: "claude-3-7-sonnet-20250219"
    },
    models: [
      {
        id: "claude-3-7-sonnet-20250219",
        name: "Claude 3.7 Sonnet",
        description: "Best overall performance for coding and extraction",
        supportsVision: true
      },
      {
        id: "claude-3-5-sonnet-20241022",
        name: "Claude 3.5 Sonnet",
        description: "Balanced performance and speed",
        supportsVision: true
      },
      {
        id: "claude-3-opus-20240229",
        name: "Claude 3 Opus",
        description: "Top-level intelligence, fluency, and understanding",
        supportsVision: true
      }
    ]
  },
  deepseek: {
    id: "deepseek",
    displayName: "DeepSeek",
    subtitle: "DeepSeek V4 models",
    clientType: "openai-compatible",
    baseURL: "https://api.deepseek.com",
    envVar: "DEEPSEEK_API_KEY",
    keyPrefix: "sk-",
    keyPlaceholder: "sk-... (or set DEEPSEEK_API_KEY)",
    signupUrl: "https://platform.deepseek.com/",
    apiKeysUrl: "https://platform.deepseek.com/api_keys",
    defaultModels: {
      extraction: "deepseek-flash",
      // Benchmarked: Flash solved 119/120 at a 4 s median, V4 Pro 120/120 at 19 s.
      solution: "deepseek-flash",
      debugging: "deepseek-flash"
    },
    models: [
      {
        id: "deepseek-flash",
        name: "DeepSeek Flash (V4.1)",
        description: "Fast multimodal model with native vision for screenshots and coding",
        supportsVision: true
      },
      {
        id: "deepseek-v4-pro",
        name: "DeepSeek V4 Pro",
        description: "Flagship reasoning & coding model (text-only; about 4x slower than Flash)",
        supportsVision: false
      }
    ]
  },
  custom: {
    id: "custom",
    displayName: "Local / Custom",
    subtitle: "Ollama, LM Studio, any OpenAI-compatible URL",
    clientType: "openai-compatible",
    baseURL: DEFAULT_CUSTOM_BASE_URL,
    userDefinedEndpoint: true,
    keyOptional: true,
    envVar: "CUSTOM_LLM_API_KEY",
    keyPlaceholder: "Optional (leave blank for Ollama / LM Studio)",
    signupUrl: "https://ollama.com/download",
    apiKeysUrl: "https://ollama.com/search?c=vision",
    defaultModels: {
      extraction: "llama3.2-vision",
      solution: "llama3.2-vision",
      debugging: "llama3.2-vision"
    },
    models: []
  }
};

export function isValidProvider(value: unknown): value is APIProvider {
  return (
    typeof value === "string" &&
    (SUPPORTED_PROVIDERS as readonly string[]).includes(value)
  );
}

export function getProviderConfig(provider: APIProvider): ProviderConfig {
  return PROVIDER_CONFIGS[provider];
}

export function isOpenAICompatibleProvider(provider: APIProvider): boolean {
  return PROVIDER_CONFIGS[provider].clientType === "openai-compatible";
}

export function stageRequiresVision(stage: ModelStage): boolean {
  return stage === "extraction" || stage === "debugging";
}

export function getModelsForStage(
  provider: APIProvider,
  stage: ModelStage
): ProviderModelOption[] {
  const config = PROVIDER_CONFIGS[provider];
  if (stageRequiresVision(stage)) {
    return config.models.filter((m) => m.supportsVision);
  }
  return config.models;
}

export function sanitizeModelForStage(
  model: string | undefined,
  provider: APIProvider,
  stage: ModelStage
): string {
  if (PROVIDER_CONFIGS[provider].userDefinedEndpoint) {
    return model?.trim() || PROVIDER_CONFIGS[provider].defaultModels[stage];
  }
  const allowedModels = getModelsForStage(provider, stage);
  if (model && allowedModels.some((m) => m.id === model)) {
    return model;
  }
  return PROVIDER_CONFIGS[provider].defaultModels[stage];
}

export function resolveApiKey(
  provider: APIProvider,
  configuredApiKey?: string,
  env: Record<string, string | undefined> = typeof process !== "undefined"
    ? process.env
    : {}
): ResolvedApiKey {
  const trimmedConfigured = configuredApiKey?.trim() || "";
  if (trimmedConfigured.length > 0) {
    return { apiKey: trimmedConfigured, source: "settings" };
  }

  const envVar = PROVIDER_CONFIGS[provider].envVar;
  const trimmedEnv = env[envVar]?.trim() || "";
  if (trimmedEnv.length > 0) {
    return { apiKey: trimmedEnv, source: "env" };
  }

  if (PROVIDER_CONFIGS[provider].keyOptional) {
    return { apiKey: PLACEHOLDER_API_KEY, source: "none" };
  }

  return { apiKey: "", source: "none" };
}

/** Returns the trimmed URL, or "" when it is not an http(s) URL. */
export function normalizeBaseUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().replace(/\/+$/, "");
  try {
    const url = new URL(trimmed);
    const isHttp = url.protocol === "http:" || url.protocol === "https:";
    // The SDK appends routes to the URL, so a query or fragment would swallow them.
    return isHttp && !url.search && !url.hash ? trimmed : "";
  } catch {
    return "";
  }
}

/** True for an http:// URL whose host is not this computer, where traffic is unencrypted. */
export function isUnencryptedRemoteUrl(value: unknown): boolean {
  const normalized = normalizeBaseUrl(value);
  if (!normalized) return false;
  const url = new URL(normalized);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const isLoopback =
    host === "localhost" || host === "::1" || /^127(\.\d{1,3}){3}$/.test(host);
  return url.protocol === "http:" && !isLoopback;
}

/** True when the body of GET /models looks like an OpenAI-compatible model list. */
export function isModelListResponse(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    Array.isArray((body as { data?: unknown }).data)
  );
}

export function resolveBaseUrl(
  provider: APIProvider,
  customBaseUrl?: string
): string | undefined {
  const cfg = PROVIDER_CONFIGS[provider];
  if (cfg.userDefinedEndpoint) {
    return normalizeBaseUrl(customBaseUrl) || cfg.baseURL;
  }
  return cfg.baseURL;
}

export function isValidApiKeyFormatForProvider(
  apiKey: string,
  provider: APIProvider
): boolean {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return false;
  }

  if (provider === "openai" || provider === "deepseek") {
    return /^sk-[a-zA-Z0-9_-]{20,}$/.test(trimmed);
  }
  if (provider === "anthropic") {
    return /^sk-ant-[a-zA-Z0-9_-]{20,}$/.test(trimmed);
  }
  if (provider === "gemini") {
    return trimmed.length >= 10;
  }
  if (provider === "custom") {
    return true;
  }
  return false;
}

export function getMissingKeyError(provider: APIProvider): string {
  const cfg = PROVIDER_CONFIGS[provider];
  return `${cfg.displayName} API key not configured. Enter your key in Settings or set the ${cfg.envVar} environment variable.`;
}

export function getInvalidKeyFormatError(provider: APIProvider): string {
  const cfg = PROVIDER_CONFIGS[provider];
  if (cfg.keyPrefix) {
    return `Invalid ${cfg.displayName} API key format. ${cfg.displayName} API keys start with '${cfg.keyPrefix}'.`;
  }
  return `Invalid ${cfg.displayName} API key format.`;
}
