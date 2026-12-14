import {
  QUESTION_MODES,
  QUESTION_TYPES,
  sanitizeQuestionType,
} from "../../../electron/questionModes";
import type { QuestionType } from "../../../electron/questionModes";
import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { useToast } from "../../contexts/toast";
import { SETTINGS_SAVED_EVENT } from "../../lib/settingsEvents";
import {
  APIProvider,
  ModelStage,
  DEFAULT_CUSTOM_BASE_URL,
  PROVIDER_CONFIGS,
  SUPPORTED_PROVIDERS,
  getInvalidKeyFormatError,
  getMissingKeyError,
  getModelsForStage,
  isOpenAICompatibleProvider,
  isValidApiKeyFormatForProvider,
  isUnencryptedRemoteUrl,
  isValidProvider,
  normalizeBaseUrl,
} from "../../../electron/providers";

type ModelCategory = {
  key: "extractionModel" | "solutionModel" | "debuggingModel";
  stage: ModelStage;
  title: string;
  description: string;
};

const modelCategories: ModelCategory[] = [
  {
    key: "extractionModel",
    stage: "extraction",
    title: "Problem Extraction",
    description: "Vision model used to analyze screenshots and extract problem details",
  },
  {
    key: "solutionModel",
    stage: "solution",
    title: "Solution Generation",
    description: "Model used to generate coding solutions",
  },
  {
    key: "debuggingModel",
    stage: "debugging",
    title: "Debugging",
    description: "Vision model used to debug and improve solutions from screenshots",
  },
];

const emptyEnvKeyStatus: Record<APIProvider, boolean> = {
  openai: false,
  gemini: false,
  anthropic: false,
  deepseek: false,
  custom: false,
};

interface SettingsDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface SettingsRadioGroupProps<Value extends string> {
  labelledBy: string;
  className: string;
  labelClassName: string;
  options: readonly { value: Value; label: string; description: string }[];
  value: Value;
  onChange: (value: Value) => void;
}

function SettingsRadioGroup<Value extends string>({
  labelledBy,
  className,
  labelClassName,
  options,
  value,
  onChange,
}: SettingsRadioGroupProps<Value>) {
  const tabStop = options.some((option) => option.value === value) ? value : options[0]?.value;

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={className}>
      {options.map((option, index) => {
        const selected = option.value === value;
        const descriptionId = `${labelledBy}-option-${index}`;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.label}
            aria-describedby={descriptionId}
            tabIndex={option.value === tabStop ? 0 : -1}
            className={`block w-full p-2 rounded-lg text-left cursor-pointer transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300 ${
              selected
                ? "bg-white/10 border border-white/20"
                : "bg-black/30 border border-white/5 hover:bg-white/5"
            }`}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              const { key } = event;
              const step =
                key === "ArrowRight" || key === "ArrowDown" ? 1 :
                key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
              if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

              event.preventDefault();
              const nextIndex = (index + step + options.length) % options.length;
              onChange(options[nextIndex].value);
              event.currentTarget.parentElement?.querySelectorAll("button")[nextIndex]?.focus();
            }}
          >
            <span className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full shrink-0 ${selected ? "bg-white" : "bg-white/20"}`} />
              <span>
                <span className={`block font-medium text-white ${labelClassName}`}>{option.label}</span>
                <span id={descriptionId} className="block text-xs text-white/60">{option.description}</span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

const providerOptions = SUPPORTED_PROVIDERS.map((providerId) => ({
  value: providerId,
  label: PROVIDER_CONFIGS[providerId].displayName,
  description: PROVIDER_CONFIGS[providerId].subtitle,
}));

export function SettingsDialog({ open: externalOpen, onOpenChange }: SettingsDialogProps) {
  const [open, setOpen] = useState(externalOpen || false);
  const [apiKey, setApiKey] = useState("");
  const [apiProvider, setApiProvider] = useState<APIProvider>("openai");
  const [savedProvider, setSavedProvider] = useState<APIProvider>("openai");
  const [savedApiKey, setSavedApiKey] = useState("");
  const [extractionModel, setExtractionModel] = useState(
    PROVIDER_CONFIGS.openai.defaultModels.extraction
  );
  const [solutionModel, setSolutionModel] = useState(
    PROVIDER_CONFIGS.openai.defaultModels.solution
  );
  const [debuggingModel, setDebuggingModel] = useState(
    PROVIDER_CONFIGS.openai.defaultModels.debugging
  );
  const [envApiKeys, setEnvApiKeys] =
    useState<Record<APIProvider, boolean>>(emptyEnvKeyStatus);
  const [verifySolutions, setVerifySolutions] = useState(true);
  const [coachMode, setCoachMode] = useState(false);
  const [saveHistory, setSaveHistory] = useState(true);
  const [questionType, setQuestionType] = useState<QuestionType>("coding");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveErrorRef = useRef<HTMLParagraphElement>(null);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [sandboxed, setSandboxed] = useState<boolean | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (externalOpen !== undefined) {
      setOpen(externalOpen);
    }
  }, [externalOpen]);

  useEffect(() => {
    // Keep the error and the Save button in view when the dialog is scrolled.
    saveErrorRef.current?.scrollIntoView({ block: "start" });
  }, [saveError]);

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen);
    if (onOpenChange && newOpen !== externalOpen) {
      onOpenChange(newOpen);
    }
  };

  useEffect(() => {
    if (open) {
      setIsLoading(true);
      setKeyError(null);
      setSaveError(null);

      window.electronAPI
        .getSandbox()
        .then((kind) => setSandboxed(kind !== "none"))
        .catch(() => setSandboxed(null));

      window.electronAPI
        .getConfig()
        .then((config) => {
          const provider: APIProvider = isValidProvider(config.apiProvider)
            ? config.apiProvider
            : "openai";
          const defaults = PROVIDER_CONFIGS[provider].defaultModels;

          const loadedKey = config.apiKey || "";
          setApiKey(loadedKey);
          setSavedApiKey(loadedKey);
          setApiProvider(provider);
          setSavedProvider(provider);
          setExtractionModel(config.extractionModel || defaults.extraction);
          setSolutionModel(config.solutionModel || defaults.solution);
          setDebuggingModel(config.debuggingModel || defaults.debugging);
          setVerifySolutions(config.verifySolutions !== false);
          setCoachMode(config.coachMode === true);
          setSaveHistory(config.saveHistory !== false);
          setQuestionType(sanitizeQuestionType(config.questionType));
          setCustomBaseUrl(config.customBaseUrl || "");
          setEnvApiKeys(config.envApiKeys || emptyEnvKeyStatus);
        })
        .catch((error: unknown) => {
          console.error("Failed to load config:", error);
          showToast("Error", "Failed to load settings", "error");
        })
        .finally(() => {
          setIsLoading(false);
        });
    }
  }, [open, showToast]);

  const handleProviderChange = (provider: APIProvider) => {
    if (provider === apiProvider) return;
    setApiProvider(provider);
    setKeyError(null);
    // Avoid sending another provider's stored key when switching providers
    setApiKey(provider === savedProvider ? savedApiKey : "");

    const defaults = PROVIDER_CONFIGS[provider].defaultModels;
    setExtractionModel(defaults.extraction);
    setSolutionModel(defaults.solution);
    setDebuggingModel(defaults.debugging);
  };

  const hasEnvKeyForProvider = envApiKeys[apiProvider];
  const providerConfig = PROVIDER_CONFIGS[apiProvider];
  const keyOptional = providerConfig.keyOptional === true;
  const usesCustomEndpoint = providerConfig.userDefinedEndpoint === true;
  const baseUrlError =
    usesCustomEndpoint && customBaseUrl.trim() && !normalizeBaseUrl(customBaseUrl)
      ? "Enter a URL starting with http:// or https://, for example http://localhost:11434/v1"
      : null;

  const handleTestKey = async () => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey && !hasEnvKeyForProvider && !keyOptional) {
      const msg = getMissingKeyError(apiProvider);
      setKeyError(msg);
      showToast("Missing API Key", msg, "error");
      return;
    }

    if (trimmedKey && !isValidApiKeyFormatForProvider(trimmedKey, apiProvider)) {
      const msg = getInvalidKeyFormatError(apiProvider);
      setKeyError(msg);
      showToast("Invalid API Key", msg, "error");
      return;
    }

    setIsTestingKey(true);
    setKeyError(null);
    try {
      const result = await window.electronAPI.validateApiKey(
        trimmedKey,
        apiProvider,
        usesCustomEndpoint ? customBaseUrl : undefined
      );
      if (result.valid) {
        showToast(
          usesCustomEndpoint ? "Connected" : "Key Verified",
          usesCustomEndpoint
            ? "The model server answered"
            : `${providerConfig.displayName} API key is valid`,
          "success"
        );
      } else {
        const msg =
          result.error ||
          (usesCustomEndpoint
            ? "The model server did not answer."
            : `Invalid ${providerConfig.displayName} API key.`);
        setKeyError(msg);
        showToast(usesCustomEndpoint ? "Connection Failed" : "Invalid API Key", msg, "error");
      }
    } catch (error) {
      console.error("Failed to validate API key:", error);
      const msg = usesCustomEndpoint
        ? "Failed to test the connection to the model server."
        : `Failed to validate ${providerConfig.displayName} API key.`;
      setKeyError(msg);
      showToast("Error", msg, "error");
    } finally {
      setIsTestingKey(false);
    }
  };

  const handleSave = async () => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey && !hasEnvKeyForProvider && !keyOptional) {
      const msg = getMissingKeyError(apiProvider);
      setKeyError(msg);
      showToast("Missing API Key", msg, "error");
      return;
    }

    if (trimmedKey && !isValidApiKeyFormatForProvider(trimmedKey, apiProvider)) {
      const msg = getInvalidKeyFormatError(apiProvider);
      setKeyError(msg);
      showToast("Invalid API Key", msg, "error");
      return;
    }

    setIsLoading(true);
    setKeyError(null);
    setSaveError(null);
    try {
      const result = await window.electronAPI.updateConfig({
        apiKey: trimmedKey,
        apiProvider,
        extractionModel,
        solutionModel,
        debuggingModel,
        verifySolutions,
        coachMode,
        saveHistory,
        questionType,
        ...(usesCustomEndpoint ? { customBaseUrl } : {}),
      });

      if (!result.success) {
        const msg = result.error ?? "Failed to save settings.";
        setSaveError(msg);
        showToast("Settings not saved", msg, "error");
        return;
      }
      handleOpenChange(false);
      // No reload: the parts of the window that depend on settings re-read them on this event.
      window.dispatchEvent(new Event(SETTINGS_SAVED_EVENT));
      showToast("Settings saved", "Your changes apply from the next question.", "success");
    } catch (error) {
      console.error("Failed to save settings:", error);
      showToast("Error", "Failed to save settings", "error");
    } finally {
      setIsLoading(false);
    }
  };

  const maskApiKey = (key: string) => {
    if (!key || key.length < 10) return "";
    return `${key.substring(0, 4)}...${key.substring(key.length - 4)}`;
  };

  const openExternalLink = (url: string) => {
    window.electronAPI.openLink(url);
  };

  const canSave =
    !isLoading &&
    !baseUrlError &&
    (apiKey.trim().length > 0 || hasEnvKeyForProvider || keyOptional);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-md bg-black border border-white/10 text-white settings-dialog"
        style={{
          position: "fixed",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width: "min(450px, 90vw)",
          height: "auto",
          minHeight: "400px",
          maxHeight: "90vh",
          overflowY: "auto",
          zIndex: 9999,
          margin: 0,
          padding: "20px",
          transition: "opacity 0.25s ease, transform 0.25s ease",
          animation: "fadeIn 0.25s ease forwards",
          opacity: 0.98,
        }}
      >
        <DialogHeader>
          <DialogTitle>API Settings</DialogTitle>
          <DialogDescription className="text-white/70">
            Configure your API key and model preferences. You'll need your own API key to use this application.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          {/* API Provider Selection */}
          <div className="space-y-2">
            <span id="settings-api-provider" className="text-sm font-medium text-white">API Provider</span>
            <SettingsRadioGroup
              labelledBy="settings-api-provider"
              className="grid grid-cols-2 gap-2"
              labelClassName="text-sm"
              options={providerOptions}
              value={apiProvider}
              onChange={handleProviderChange}
            />
          </div>

          {usesCustomEndpoint && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-white" htmlFor="customBaseUrl">
                Base URL
              </label>
              <Input
                id="customBaseUrl"
                type="text"
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder={DEFAULT_CUSTOM_BASE_URL}
                className="bg-black/50 border-white/10 text-white"
              />
              {baseUrlError && (
                <p className="text-xs text-red-400" role="alert">
                  {baseUrlError}
                </p>
              )}
              {isUnencryptedRemoteUrl(customBaseUrl) && (
                <p className="text-xs text-amber-400" role="alert">
                  This address uses http:// on another machine, so screenshots
                  and the API key travel unencrypted. Use https:// unless the
                  server is on a network you trust.
                </p>
              )}
              <p className="text-xs text-white/50">
                Any OpenAI-compatible server. Leave blank for Ollama on this
                computer ({DEFAULT_CUSTOM_BASE_URL}); LM Studio uses
                http://localhost:1234/v1. Screenshots are sent only to this URL.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-white" htmlFor="apiKey">
                {keyOptional ? "API Key (optional)" : `${providerConfig.displayName} API Key`}
              </label>
              {isOpenAICompatibleProvider(apiProvider) && (
                <button
                  type="button"
                  onClick={handleTestKey}
                  disabled={
                    isTestingKey ||
                    !!baseUrlError ||
                    (!apiKey.trim() && !hasEnvKeyForProvider && !keyOptional)
                  }
                  className="text-xs text-blue-400 hover:underline disabled:opacity-40 cursor-pointer"
                >
                  {isTestingKey
                    ? "Verifying..."
                    : usesCustomEndpoint
                    ? "Test Connection"
                    : "Verify Key"}
                </button>
              )}
            </div>
            <Input
              id="apiKey"
              type="password"
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                if (keyError) setKeyError(null);
              }}
              placeholder={providerConfig.keyPlaceholder}
              className="bg-black/50 border-white/10 text-white"
            />
            {keyError && (
              <p className="text-xs text-red-400" role="alert">
                {keyError}
              </p>
            )}
            {apiKey && (
              <p className="text-xs text-white/50">
                Current: {maskApiKey(apiKey)}
              </p>
            )}
            {!apiKey.trim() && hasEnvKeyForProvider && (
              <p className="text-xs text-emerald-400">
                Using {providerConfig.envVar} from environment (leave blank to keep using it).
              </p>
            )}
            {!usesCustomEndpoint && (<>
            <p className="text-xs text-white/50">
              Your API key is stored locally (or read from {providerConfig.envVar}) and never sent to any server except {providerConfig.displayName}.
            </p>
            <div className="mt-2 p-2 rounded-md bg-white/5 border border-white/10">
              <p className="text-xs text-white/80 mb-1">Don't have an API key?</p>
              <p className="text-xs text-white/60 mb-1">
                1. Create an account at{" "}
                <button
                  onClick={() => openExternalLink(providerConfig.signupUrl)}
                  className="text-blue-400 hover:underline cursor-pointer"
                >
                  {providerConfig.displayName}
                </button>
              </p>
              <p className="text-xs text-white/60 mb-1">
                2. Go to the{" "}
                <button
                  onClick={() => openExternalLink(providerConfig.apiKeysUrl)}
                  className="text-blue-400 hover:underline cursor-pointer"
                >
                  API Keys
                </button>{" "}
                section
              </p>
              <p className="text-xs text-white/60">
                3. Create a new API key and paste it here (or set {providerConfig.envVar})
              </p>
            </div>
            </>)}
          </div>

          <div className="space-y-2 mt-4">
            <label className="text-sm font-medium text-white mb-2 block">Keyboard Shortcuts</label>
            <div className="bg-black/30 border border-white/10 rounded-lg p-3">
              <div className="grid grid-cols-2 gap-y-2 text-xs">
                <div className="text-white/70">Toggle Visibility</div>
                <div className="text-white/90 font-mono">Ctrl+B / Cmd+B</div>

                <div className="text-white/70">Take Screenshot</div>
                <div className="text-white/90 font-mono">Ctrl+H / Cmd+H</div>

                <div className="text-white/70">Process Screenshots</div>
                <div className="text-white/90 font-mono">Ctrl+Enter / Cmd+Enter</div>

                <div className="text-white/70">Delete Last Screenshot</div>
                <div className="text-white/90 font-mono">Ctrl+L / Cmd+L</div>

                <div className="text-white/70">Reset View</div>
                <div className="text-white/90 font-mono">Ctrl+R / Cmd+R</div>

                <div className="text-white/70">Quit Application</div>
                <div className="text-white/90 font-mono">Ctrl+Q / Cmd+Q</div>

                <div className="text-white/70">Move Window</div>
                <div className="text-white/90 font-mono">Ctrl+Arrow Keys</div>

                <div className="text-white/70">Decrease Opacity</div>
                <div className="text-white/90 font-mono">Ctrl+[ / Cmd+[</div>

                <div className="text-white/70">Increase Opacity</div>
                <div className="text-white/90 font-mono">Ctrl+] / Cmd+]</div>

                <div className="text-white/70">Zoom Out</div>
                <div className="text-white/90 font-mono">Ctrl+- / Cmd+-</div>

                <div className="text-white/70">Reset Zoom</div>
                <div className="text-white/90 font-mono">Ctrl+0 / Cmd+0</div>

                <div className="text-white/70">Zoom In</div>
                <div className="text-white/90 font-mono">Ctrl+= / Cmd+=</div>
              </div>
            </div>
          </div>

          <div className="space-y-4 mt-4">
            <span className="text-sm font-medium text-white">AI Model Selection</span>
            <p className="text-xs text-white/60 -mt-3 mb-2">
              Select which models to use for each stage of the process
            </p>

            {modelCategories.map((category) => {
              const models = getModelsForStage(apiProvider, category.stage);
              const labelId = `settings-${category.key}`;
              const stageValue =
                category.key === "extractionModel"
                  ? extractionModel
                  : category.key === "solutionModel"
                  ? solutionModel
                  : debuggingModel;
              const setStageValue =
                category.key === "extractionModel"
                  ? setExtractionModel
                  : category.key === "solutionModel"
                  ? setSolutionModel
                  : setDebuggingModel;

              return (
                <div key={category.key} className="mb-4">
                  <span id={labelId} className="text-sm font-medium text-white mb-1 block">
                    {category.title}
                  </span>
                  <p className="text-xs text-white/60 mb-2">{category.description}</p>

                  {usesCustomEndpoint && (
                    <Input
                      type="text"
                      aria-label={`${category.title} model`}
                      value={stageValue}
                      onChange={(e) => setStageValue(e.target.value)}
                      placeholder={providerConfig.defaultModels[category.stage]}
                      className="bg-black/50 border-white/10 text-white"
                    />
                  )}

                  {models.length > 0 && (
                    <SettingsRadioGroup
                      labelledBy={labelId}
                      className="space-y-2"
                      labelClassName="text-xs"
                      options={models.map((model) => ({
                        value: model.id,
                        label: model.name,
                        description: model.description,
                      }))}
                      value={stageValue}
                      onChange={setStageValue}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="space-y-2 mt-4">
            <label
              htmlFor="question-type"
              className="block text-sm font-medium text-white"
            >
              Question type
            </label>
            <select
              id="question-type"
              value={questionType}
              onChange={(e) =>
                setQuestionType(sanitizeQuestionType(e.target.value))
              }
              className="bg-black/80 text-white/90 rounded px-2 py-1 text-sm outline-none border border-white/10 focus:border-white/20"
              style={{ WebkitAppearance: "menulist" }}
            >
              {QUESTION_TYPES.map((type) => (
                <option key={type} value={type} className="bg-black text-white">
                  {QUESTION_MODES[type].label}
                </option>
              ))}
            </select>
            <p className="text-xs text-white/60">
              {QUESTION_MODES[questionType].description}
            </p>
          </div>
          <label className="flex items-start gap-2 mt-4 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={verifySolutions}
              onChange={(e) => setVerifySolutions(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium text-white">
                Check solutions against the examples
              </span>
              <span className="block text-xs text-white/60">
                Runs the generated Python, JavaScript, Ruby, Java, C++, or Go code on this
                computer against the problem's examples and repairs it if one
                fails. Uses one to three extra model calls.
                {sandboxed === true &&
                  " On this computer the code runs in a sandbox: no network, and it cannot change your files."}
                {sandboxed === false &&
                  " On this computer the code is NOT sandboxed: it runs with your user account's access. Sandboxing needs macOS, or Linux with a working bubblewrap."}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 mt-4 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={coachMode}
              onChange={(e) => setCoachMode(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium text-white">
                Coach mode
              </span>
              <span className="block text-xs text-white/60">
                Hides the solution and shows hints one at a time, so you can
                solve the problem yourself. You can reveal the solution at any
                point. Uses one extra model call. Applies to coding questions
                only.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 mt-4 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={saveHistory}
              onChange={(e) => setSaveHistory(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium text-white">
                Save solved problems for review
              </span>
              <span className="block text-xs text-white/60">
                Keeps each problem and its solution in a file on this computer
                and schedules it for re-practice. Nothing is uploaded; you can
                delete the history from the History panel.
              </span>
            </span>
          </label>
        </div>
        {saveError && (
          <p ref={saveErrorRef} className="text-xs text-red-400" role="alert">
            {saveError}
          </p>
        )}
        <DialogFooter className="flex justify-between sm:justify-between">
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            className="border-white/10 hover:bg-white/5 text-white"
          >
            Cancel
          </Button>
          <Button
            className="px-4 py-3 bg-white text-black rounded-xl font-medium hover:bg-white/90 transition-colors"
            onClick={handleSave}
            disabled={!canSave}
          >
            {isLoading ? "Saving..." : "Save Settings"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
