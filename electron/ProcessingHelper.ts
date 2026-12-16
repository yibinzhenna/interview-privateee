// ProcessingHelper.ts
import {
  buildGeminiTranscriptionBody,
  getTranscriptionRoute,
  normalizeQuestion,
  problemInfoFromQuestion,
  validateAudio
} from "./voice"
import fs from "node:fs"
import { ScreenshotHelper } from "./ScreenshotHelper"
import { IProcessingHelperDeps } from "./main"
import * as axios from "axios"
import { BrowserWindow } from "electron"
import { OpenAI, toFile } from "openai"
import { configHelper } from "./ConfigHelper"
import Anthropic from "@anthropic-ai/sdk"
import {
  getMissingKeyError,
  getProviderConfig,
  isOpenAICompatibleProvider
} from "./providers"
import {
  buildDebugRequest,
  buildExtractionRequest,
  buildSinglePassRequest,
  buildSolutionPrompt,
  buildSolutionRequest,
  canUseSinglePassSolve,
  createOpenAIClientOptions,
  detectImageMimeType,
  formatOpenAICompatibleError,
  parseSinglePassResponse,
  parseSolutionResponse
} from "./openaiRequestBuilder"
import { verifyAndRepair } from "./solutionVerifier"
import {
  createSseParser,
  createThrottledEmitter,
  extractStreamingCode,
  geminiTextFromPayload
} from "./streaming"
import type { FormattedSolution, ProblemInfo } from "./openaiRequestBuilder"
import {
  buildApproachesPrompt,
  buildCoachingPrompt,
  parseCoachingResponse,
  buildFollowUpPrompt,
  parseApproachesResponse
} from "./followUp"
import type { FollowUpTurn } from "./followUp"
import { stressTest } from "./stressTest"
import {
  INTERVIEW_MINUTES,
  buildInterviewerPrompt,
  buildMockProblemPrompt,
  buildScorecardPrompt,
  isDifficulty,
  parseMockProblem,
  parseScorecard,
  sanitizeProblem,
  sanitizeTurns
} from "./mockInterview"
import { historyStore } from "./HistoryStore"
import {
  MODE_SYSTEM_PROMPT,
  QUESTION_MODES,
  answerLanguage,
  buildExtractionInstruction,
  buildModeSolutionPrompt,
  parseModeSolutionResponse,
  sanitizeQuestionType
} from "./questionModes"
import { isGrade } from "./history"

// Interface for Gemini API requests
interface GeminiMessage {
  role: string;
  parts: Array<{
    text?: string;
    inlineData?: {
      mimeType: string;
      data: string;
    }
  }>;
}

interface GeminiResponse {
  candidates: Array<{
    content: {
      parts: Array<{
        text: string;
      }>;
    };
    finishReason: string;
  }>;
}
type RequestError = {
  status?: number;
  message?: string;
  response?: { status?: number };
};
export class ProcessingHelper {
  private deps: IProcessingHelperDeps
  private screenshotHelper: ScreenshotHelper | null
  private exploreAbortControllers = new Set<AbortController>()
  private mockInterviewAbortControllers = new Set<AbortController>()
  private solutionLanguage: string | null = null
  private openaiClient: OpenAI | null = null
  private geminiApiKey: string | null = null
  private anthropicClient: Anthropic | null = null

  // AbortControllers for API requests
  private currentProcessingAbortController: AbortController | null = null
  private currentExtraProcessingAbortController: AbortController | null = null

  constructor(deps: IProcessingHelperDeps) {
    this.deps = deps
    this.screenshotHelper = deps.getScreenshotHelper()
    
    // Initialize AI client based on config
    this.initializeAIClient();
    
    // Listen for config changes to re-initialize the AI client
    configHelper.on('config-updated', () => {
      this.initializeAIClient();
    });
  }
  
  /**
   * Initialize or reinitialize the AI client with current config
   */
  private initializeAIClient(): void {
    try {
      const config = configHelper.loadConfig();
      const resolvedKey = configHelper.getResolvedApiKey(config.apiProvider);
      const apiKey = resolvedKey.apiKey;
      const providerConfig = getProviderConfig(config.apiProvider);

      if (isOpenAICompatibleProvider(config.apiProvider)) {
        if (apiKey) {
          const baseURL = configHelper.getBaseUrl(config.apiProvider);
          this.openaiClient = new OpenAI(
            createOpenAIClientOptions(
              config.apiProvider,
              apiKey,
              // Local models can take minutes on CPU; streaming keeps the UI alive.
              providerConfig.userDefinedEndpoint
                ? { baseURL, timeout: 300000 }
                : {}
            )
          );
          this.geminiApiKey = null;
          this.anthropicClient = null;
          console.log(
            `${providerConfig.displayName} (OpenAI-compatible) client initialized successfully (source: ${resolvedKey.source})`
          );
        } else {
          this.openaiClient = null;
          this.geminiApiKey = null;
          this.anthropicClient = null;
          console.warn(
            `No API key available, ${providerConfig.displayName} client not initialized`
          );
        }
      } else if (config.apiProvider === "gemini") {
        this.openaiClient = null;
        this.anthropicClient = null;
        if (apiKey) {
          this.geminiApiKey = apiKey;
          console.log(
            `Gemini API key set successfully (source: ${resolvedKey.source})`
          );
        } else {
          this.geminiApiKey = null;
          console.warn("No API key available, Gemini client not initialized");
        }
      } else if (config.apiProvider === "anthropic") {
        this.openaiClient = null;
        this.geminiApiKey = null;
        if (apiKey) {
          this.anthropicClient = new Anthropic({
            apiKey,
            timeout: 60000,
            maxRetries: 2
          });
          console.log(
            `Anthropic client initialized successfully (source: ${resolvedKey.source})`
          );
        } else {
          this.anthropicClient = null;
          console.warn("No API key available, Anthropic client not initialized");
        }
      }
    } catch (error) {
      console.error("Failed to initialize AI client:", error);
      this.openaiClient = null;
      this.geminiApiKey = null;
      this.anthropicClient = null;
    }
  }

  private async waitForInitialization(
    mainWindow: BrowserWindow
  ): Promise<void> {
    let attempts = 0
    const maxAttempts = 50 // 5 seconds total

    while (attempts < maxAttempts) {
      const isInitialized = await mainWindow.webContents.executeJavaScript(
        "window.__IS_INITIALIZED__"
      )
      if (isInitialized) return
      await new Promise((resolve) => setTimeout(resolve, 100))
      attempts++
    }
    throw new Error("App failed to initialize after 5 seconds")
  }

  private async getLanguage(): Promise<string> {
    try {
      // Get language from config
      const config = configHelper.loadConfig();
      if (config.language) {
        return config.language;
      }
      
      // Fallback to window variable if config doesn't have language
      const mainWindow = this.deps.getMainWindow()
      if (mainWindow) {
        try {
          await this.waitForInitialization(mainWindow)
          const language = await mainWindow.webContents.executeJavaScript(
            "window.__LANGUAGE__"
          )

          if (
            typeof language === "string" &&
            language !== undefined &&
            language !== null
          ) {
            return language;
          }
        } catch (err) {
          console.warn("Could not get language from window", err);
        }
      }
      
      // Default fallback
      return "python";
    } catch (error) {
      console.error("Error getting language:", error)
      return "python"
    }
  }

  public async processScreenshots(): Promise<void> {
    const mainWindow = this.deps.getMainWindow()
    if (!mainWindow) return

    const config = configHelper.loadConfig();
    
    // First verify we have a valid AI client
    if (isOpenAICompatibleProvider(config.apiProvider) && !this.openaiClient) {
      this.initializeAIClient();
      
      if (!this.openaiClient) {
        console.error(`${getProviderConfig(config.apiProvider).displayName} client not initialized`);
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.API_KEY_INVALID
        );
        return;
      }
    } else if (config.apiProvider === "gemini" && !this.geminiApiKey) {
      this.initializeAIClient();
      
      if (!this.geminiApiKey) {
        console.error("Gemini API key not initialized");
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.API_KEY_INVALID
        );
        return;
      }
    } else if (config.apiProvider === "anthropic" && !this.anthropicClient) {
      // Add check for Anthropic client
      this.initializeAIClient();
      
      if (!this.anthropicClient) {
        console.error("Anthropic client not initialized");
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.API_KEY_INVALID
        );
        return;
      }
    }

    const view = this.deps.getView()
    console.log("Processing screenshots in view:", view)

    if (view === "queue") {
      // A solve is already running; starting another would swap the problem under it.
      if (this.currentProcessingAbortController) return

      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_START)
      const screenshotQueue = this.screenshotHelper?.getScreenshotQueue()
      console.log("Processing main queue screenshots:", screenshotQueue)
      
      // Check if the queue is empty
      if (!screenshotQueue || screenshotQueue.length === 0) {
        console.log("No screenshots found in queue");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        return;
      }

      // Check that files actually exist
      const existingScreenshots = screenshotQueue.filter(path => fs.existsSync(path));
      if (existingScreenshots.length === 0) {
        console.log("Screenshot files don't exist on disk");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        return;
      }

      try {
        // Initialize AbortController
        this.currentProcessingAbortController = new AbortController()
        const { signal } = this.currentProcessingAbortController

        const screenshots = await Promise.all(
          existingScreenshots.map(async (path) => {
            try {
              return {
                path,
                preview: await this.screenshotHelper?.getImagePreview(path),
                data: fs.readFileSync(path).toString('base64')
              };
            } catch (err) {
              console.error(`Error reading screenshot ${path}:`, err);
              return null;
            }
          })
        )

        // Filter out any nulls from failed screenshots
        const validScreenshots = screenshots.filter((s) => s !== null);
        
        if (validScreenshots.length === 0) {
          throw new Error("Failed to load screenshot data");
        }

        const result = await this.processScreenshotsHelper(validScreenshots, signal)

        if (!result.success) {
          console.log("Processing failed:", result.error)
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
            result.error || "Failed to process screenshots."
          )
          if (
            result.error?.includes("API Key") ||
            result.error?.includes("API key") ||
            result.error?.includes("insufficient balance")
          ) {
            mainWindow.webContents.send(
              this.deps.PROCESSING_EVENTS.API_KEY_INVALID
            )
          }
          // Reset view back to queue on error
          console.log("Resetting view to queue due to error")
          this.deps.setView("queue")
          return
        }

        // Only set view to solutions if processing succeeded
        console.log("Setting view to solutions after successful processing")
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.SOLUTION_SUCCESS,
          result.data
        )
        this.saveToHistory(result.data)
        this.deps.setView("solutions")
      } catch (caught) {
        const error = caught as RequestError;
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
          error
        )
        console.error("Processing error:", error)
        if (axios.isCancel(error)) {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
            "Processing was canceled by the user."
          )
        } else {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
            error.message || "Server error. Please try again."
          )
        }
        // Reset view back to queue on error
        console.log("Resetting view to queue due to error")
        this.deps.setView("queue")
      } finally {
        this.currentProcessingAbortController = null
      }
    } else {
      // view == 'solutions'
      const extraScreenshotQueue =
        this.screenshotHelper?.getExtraScreenshotQueue()
      console.log("Processing extra queue screenshots:", extraScreenshotQueue)
      
      // Check if the extra queue is empty
      if (!extraScreenshotQueue || extraScreenshotQueue.length === 0) {
        console.log("No extra screenshots found in queue");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        
        return;
      }

      // Check that files actually exist
      const existingExtraScreenshots = extraScreenshotQueue.filter(path => fs.existsSync(path));
      if (existingExtraScreenshots.length === 0) {
        console.log("Extra screenshot files don't exist on disk");
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        return;
      }
      
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.DEBUG_START)

      // Initialize AbortController
      this.currentExtraProcessingAbortController = new AbortController()
      const { signal } = this.currentExtraProcessingAbortController

      try {
        // Get all screenshots (both main and extra) for processing
        const allPaths = [
          ...(this.screenshotHelper?.getScreenshotQueue() ?? []),
          ...existingExtraScreenshots
        ];
        
        const screenshots = await Promise.all(
          allPaths.map(async (path) => {
            try {
              if (!fs.existsSync(path)) {
                console.warn(`Screenshot file does not exist: ${path}`);
                return null;
              }
              
              return {
                path,
                preview: await this.screenshotHelper?.getImagePreview(path),
                data: fs.readFileSync(path).toString('base64')
              };
            } catch (err) {
              console.error(`Error reading screenshot ${path}:`, err);
              return null;
            }
          })
        )
        
        // Filter out any nulls from failed screenshots
        const validScreenshots = screenshots.filter((s) => s !== null);
        
        if (validScreenshots.length === 0) {
          throw new Error("Failed to load screenshot data for debugging");
        }
        
        console.log(
          "Combined screenshots for processing:",
          validScreenshots.map((s) => s.path)
        )

        const result = await this.processExtraScreenshotsHelper(
          validScreenshots,
          signal
        )

        if (result.success) {
          this.deps.setHasDebugged(true)
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_SUCCESS,
            result.data
          )
        } else {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_ERROR,
            result.error
          )
        }
      } catch (caught) {
        const error = caught as RequestError;
        if (axios.isCancel(error)) {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_ERROR,
            "Extra processing was canceled by the user."
          )
        } else {
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.DEBUG_ERROR,
            error.message
          )
        }
      } finally {
        this.currentExtraProcessingAbortController = null
      }
    }
  }

  private async processScreenshotsHelper(
    screenshots: Array<{ path: string; data: string }>,
    signal: AbortSignal
  ) {
    try {
      const config = configHelper.loadConfig();
      const questionType = sanitizeQuestionType(config.questionType);
      const extractionInstruction = buildExtractionInstruction(questionType);
      const language = answerLanguage(questionType, await this.getLanguage());
      this.solutionLanguage = language;
      const mainWindow = this.deps.getMainWindow();
      
      // Step 1: Extract problem info using AI Vision API (OpenAI or Gemini)
      const imageDataList = screenshots.map(screenshot => screenshot.data);
      
      // Update the user on progress
      if (mainWindow) {
        mainWindow.webContents.send("processing-status", {
          message: "Analyzing problem from screenshots...",
          progress: 20
        });
      }

      let problemInfo;
      
      if (isOpenAICompatibleProvider(config.apiProvider)) {
        // Verify OpenAI-compatible client (OpenAI or DeepSeek)
        if (!this.openaiClient) {
          this.initializeAIClient();

          if (!this.openaiClient) {
            return {
              success: false,
              error: getMissingKeyError(config.apiProvider)
            };
          }
        }

        // Fast single-pass extract+solve when extraction & solution share the same vision model
        if (
          questionType === "coding" &&
          canUseSinglePassSolve(
            config.apiProvider,
            config.extractionModel,
            config.solutionModel
          )
        ) {
          const singlePassRequest = buildSinglePassRequest({
            provider: config.apiProvider,
            model: config.extractionModel,
            language,
            imageDataList
          });
          const singlePassStream =
            await this.openaiClient.chat.completions.create(
              { ...singlePassRequest, stream: true },
              { signal }
            );
          const singlePassStreamer = this.createSolutionStreamer();
          for await (const chunk of singlePassStream) {
            if (signal.aborted) {
              return { success: false, error: "Processing was canceled by the user." };
            }
            const delta = chunk.choices[0]?.delta?.content;
            if (delta) singlePassStreamer.add(delta);
          }
          if (signal.aborted) {
            return { success: false, error: "Processing was canceled by the user." };
          }
          const singlePassContent = singlePassStreamer.done();
          const parsedSinglePass = parseSinglePassResponse(singlePassContent);
          if (parsedSinglePass) {
            this.deps.setProblemInfo(parsedSinglePass.problemInfo);
            if (mainWindow) {
              mainWindow.webContents.send(
                this.deps.PROCESSING_EVENTS.PROBLEM_EXTRACTED,
                parsedSinglePass.problemInfo
              );
              mainWindow.webContents.send("processing-status", {
                message: "Solution generated in single pass.",
                progress: 100
              });
            }
            const verifiedSinglePass = await this.verifySolution(
              parsedSinglePass.solution,
              parsedSinglePass.problemInfo,
              language,
              signal
            );
            if (signal.aborted) {
              return { success: false, error: "Processing was canceled by the user." };
            }
            return { success: true, data: verifiedSinglePass };
          }
        }

        const extractionRequest = buildExtractionRequest({
          provider: config.apiProvider,
          model: config.extractionModel,
          language,
          imageDataList,
          instruction: extractionInstruction ?? undefined
        });

        // Send to OpenAI-compatible Vision API (OpenAI or DeepSeek Flash)
        const extractionResponse = await this.openaiClient.chat.completions.create(
          extractionRequest,
          { signal }
        );

        // Parse the response
        try {
          const responseText = extractionResponse.choices[0].message.content || "";
          // Handle when the model wraps JSON in markdown code blocks
          const jsonText = responseText.replace(/```json|```/g, "").trim();
          problemInfo = JSON.parse(jsonText);
        } catch (error) {
          console.error(
            `Error parsing ${getProviderConfig(config.apiProvider).displayName} response:`,
            error
          );
          return {
            success: false,
            error: "Failed to parse problem information. Please try again or use clearer screenshots."
          };
        }
      } else if (config.apiProvider === "gemini")  {
        // Use Gemini API
        if (!this.geminiApiKey) {
          return {
            success: false,
            error: "Gemini API key not configured. Please check your settings."
          };
        }

        try {
          // Create Gemini message structure
          const geminiMessages: GeminiMessage[] = [
            {
              role: "user",
              parts: [
                {
                  text: extractionInstruction ?? `You are a coding challenge interpreter. Analyze the screenshots of the coding problem and extract all relevant information. Return the information in JSON format with these fields: problem_statement, constraints, example_input, example_output. Just return the structured JSON without any other text. Preferred coding language we gonna use for this problem is ${language}.`
                },
                ...imageDataList.map(data => ({
                  inlineData: {
                    mimeType: detectImageMimeType(data),
                    data: data
                  }
                }))
              ]
            }
          ];

          // Make API request to Gemini
          const response = await axios.default.post(
            `https://generativelanguage.googleapis.com/v1beta/models/${config.extractionModel || "gemini-2.0-flash"}:generateContent?key=${this.geminiApiKey}`,
            {
              contents: geminiMessages,
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 4000
              }
            },
            { signal }
          );

          const responseData = response.data as GeminiResponse;
          
          if (!responseData.candidates || responseData.candidates.length === 0) {
            throw new Error("Empty response from Gemini API");
          }
          
          const responseText = responseData.candidates[0].content.parts[0].text;
          
          // Handle when Gemini might wrap the JSON in markdown code blocks
          const jsonText = responseText.replace(/```json|```/g, '').trim();
          problemInfo = JSON.parse(jsonText);
        } catch (error) {
          console.error("Error using Gemini API:", error);
          return {
            success: false,
            error: "Failed to process with Gemini API. Please check your API key or try again later."
          };
        }
      } else if (config.apiProvider === "anthropic") {
        if (!this.anthropicClient) {
          return {
            success: false,
            error: "Anthropic API key not configured. Please check your settings."
          };
        }

        try {
          const messages = [
            {
              role: "user" as const,
              content: [
                {
                  type: "text" as const,
                  text: extractionInstruction ?? `Extract the coding problem details from these screenshots. Return in JSON format with these fields: problem_statement, constraints, example_input, example_output. Preferred coding language is ${language}.`
                },
                ...imageDataList.map(data => ({
                  type: "image" as const,
                  source: {
                    type: "base64" as const,
                    media_type: detectImageMimeType(data),
                    data: data
                  }
                }))
              ]
            }
          ];

          const response = await this.anthropicClient.messages.create({
            model: config.extractionModel || "claude-3-7-sonnet-20250219",
            max_tokens: 4000,
            messages: messages,
            temperature: 0.2
          });

          const responseText = (response.content[0] as { type: 'text', text: string }).text;
          const jsonText = responseText.replace(/```json|```/g, '').trim();
          problemInfo = JSON.parse(jsonText);
        } catch (caught) {
          const error = caught as RequestError;
          console.error("Error using Anthropic API:", error);

          // Add specific handling for Claude's limitations
          if (error.status === 429) {
            return {
              success: false,
              error: "Claude API rate limit exceeded. Please wait a few minutes before trying again."
            };
          } else if (error.status === 413 || (error.message && error.message.includes("token"))) {
            return {
              success: false,
              error: "Your screenshots contain too much information for Claude to process. Switch to OpenAI or Gemini in settings which can handle larger inputs."
            };
          }

          return {
            success: false,
            error: "Failed to process with Anthropic API. Please check your API key or try again later."
          };
        }
      }
      
      // Update the user on progress
      if (mainWindow) {
        mainWindow.webContents.send("processing-status", {
          message: "Problem analyzed successfully. Preparing to generate solution...",
          progress: 40
        });
      }

      // Store problem info in AppState
      this.deps.setProblemInfo(problemInfo);

      // Send first success event
      if (mainWindow) {
        mainWindow.webContents.send(
          this.deps.PROCESSING_EVENTS.PROBLEM_EXTRACTED,
          problemInfo
        );

        // Generate solutions after successful extraction
        const solutionsResult = await this.generateSolutionsHelper(signal);
        if (solutionsResult.success) {
          // Clear any existing extra screenshots before transitioning to solutions view
          this.screenshotHelper?.clearExtraScreenshotQueue();
          
          // Final progress update
          mainWindow.webContents.send("processing-status", {
            message: "Solution generated successfully",
            progress: 100
          });
          
          mainWindow.webContents.send(
            this.deps.PROCESSING_EVENTS.SOLUTION_SUCCESS,
            solutionsResult.data
          );
          return { success: true, data: solutionsResult.data };
        } else {
          throw new Error(
            solutionsResult.error || "Failed to generate solutions"
          );
        }
      }

      return { success: false, error: "Failed to process screenshots" };
    } catch (caught) {
      const error = caught as RequestError;
      // If the request was cancelled, don't retry
      if (axios.isCancel(error)) {
        return {
          success: false,
          error: "Processing was canceled by the user."
        };
      }
      
      const config = configHelper.loadConfig();
      if (isOpenAICompatibleProvider(config.apiProvider)) {
        const status = error?.status ?? error?.response?.status;
        if (status === 401 || status === 402 || status === 429 || (status && status >= 500)) {
          return {
            success: false,
            error: formatOpenAICompatibleError(error, config.apiProvider)
          };
        }
      }

      console.error("API Error Details:", error);
      return { 
        success: false, 
        error: error.message || "Failed to process screenshots. Please try again." 
      };
    }
  }

  /** Sends the code written so far to the renderer while the model is still responding. */
  private createSolutionStreamer() {
    const mainWindow = this.deps.getMainWindow();
    let text = "";
    let lastCode = "";
    const emitter = createThrottledEmitter<string>((code) => {
      if (code && code !== lastCode) {
        lastCode = code;
        mainWindow?.webContents.send("solution-stream", { code });
      }
    }, 80);
    return {
      add: (delta: string) => {
        text += delta;
        emitter.push(extractStreamingCode(text));
      },
      done: () => {
        emitter.flush();
        return text;
      }
    };
  }

  private formatRequestError(error: unknown): string {
    const config = configHelper.loadConfig()
    return isOpenAICompatibleProvider(config.apiProvider)
      ? formatOpenAICompatibleError(error, config.apiProvider)
      : error instanceof Error
      ? error.message
      : "The model request failed."
  }

  /** Turns a WAV recording of a spoken question into text for the user to check. */
  public async transcribeAudio(
    audio: unknown
  ): Promise<{ success: true; data: string } | { success: false; error: string }> {
    const bytes = ArrayBuffer.isView(audio)
      ? Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength)
      : Buffer.alloc(0)
    const invalid = validateAudio(bytes.byteLength)
    if (invalid) return { success: false, error: invalid }

    const config = configHelper.loadConfig()
    const route = getTranscriptionRoute(config.apiProvider)
    if (route.kind === "unsupported") return { success: false, error: route.reason }

    this.initializeAIClient()
    const controller = new AbortController()
    this.exploreAbortControllers.add(controller)
    try {
      let text = ""
      if (route.kind === "openai") {
        if (!this.openaiClient) throw new Error(getMissingKeyError(config.apiProvider))
        const transcription = await this.openaiClient.audio.transcriptions.create(
          {
            file: await toFile(bytes, "question.wav", { type: "audio/wav" }),
            model: route.model
          },
          { signal: controller.signal }
        )
        text = transcription.text
      } else {
        if (!this.geminiApiKey) throw new Error("Gemini API key not configured.")
        const response = await axios.default.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${config.extractionModel || "gemini-2.0-flash"}:generateContent?key=${this.geminiApiKey}`,
          buildGeminiTranscriptionBody(bytes.toString("base64")),
          { signal: controller.signal }
        )
        text = (response.data as GeminiResponse).candidates?.[0]?.content?.parts?.[0]?.text || ""
      }
      const question = normalizeQuestion(text)
      return question
        ? { success: true, data: question }
        : { success: false, error: "No speech was recognized. Try again, closer to the microphone." }
    } catch (error) {
      if (controller.signal.aborted) return { success: false, error: "Canceled." }
      console.error("Transcription failed:", error)
      return { success: false, error: this.formatRequestError(error) }
    } finally {
      this.exploreAbortControllers.delete(controller)
    }
  }

  /** Solves a typed or dictated question, skipping the screenshot extraction step. */
  public async solveQuestion(
    question: unknown
  ): Promise<{ success: boolean; error?: string }> {
    const mainWindow = this.deps.getMainWindow()
    if (!mainWindow) return { success: false, error: "The app is still starting. Try again." }
    const problemInfo = problemInfoFromQuestion(normalizeQuestion(question))
    if (!problemInfo.problem_statement) {
      return { success: false, error: "Type or record a question first." }
    }
    if (this.deps.getView() !== "queue" || this.currentProcessingAbortController) {
      return { success: false, error: "Finish or reset the current problem first." }
    }

    const config = configHelper.loadConfig()
    this.initializeAIClient()
    const ready = isOpenAICompatibleProvider(config.apiProvider)
      ? this.openaiClient
      : config.apiProvider === "gemini"
      ? this.geminiApiKey
      : this.anthropicClient
    if (!ready) {
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.API_KEY_INVALID)
      return { success: false, error: getMissingKeyError(config.apiProvider) }
    }

    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_START, "question")
    const controller = new AbortController()
    this.currentProcessingAbortController = controller
    try {
      this.deps.setProblemInfo(problemInfo)
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.PROBLEM_EXTRACTED, problemInfo)
      const result = await this.generateSolutionsHelper(controller.signal)
      if (!result.success) {
        const error = result.error || "Failed to generate a solution."
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, error)
        this.deps.setView("queue")
        return { success: false, error }
      }
      this.screenshotHelper?.clearExtraScreenshotQueue()
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.SOLUTION_SUCCESS, result.data)
      this.saveToHistory(result.data)
      this.deps.setView("solutions")
      return { success: true }
    } finally {
      if (this.currentProcessingAbortController === controller) {
        this.currentProcessingAbortController = null
      }
    }
  }

  private async completeText(prompt: string, signal: AbortSignal): Promise<string> {
    const config = configHelper.loadConfig();
    if (isOpenAICompatibleProvider(config.apiProvider)) {
      if (!this.openaiClient) throw new Error(getMissingKeyError(config.apiProvider));
      const request = buildSolutionRequest({
        provider: config.apiProvider,
        model: config.solutionModel,
        problemInfo: { problem_statement: "" },
        language: ""
      });
      const response = await this.openaiClient.chat.completions.create(
        { ...request, messages: [{ role: "user", content: prompt }] },
        { signal }
      );
      return response.choices[0]?.message?.content || "";
    }
    if (config.apiProvider === "gemini") {
      if (!this.geminiApiKey) throw new Error("Gemini API key not configured.");
      const response = await axios.default.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${config.solutionModel || "gemini-2.0-flash"}:generateContent?key=${this.geminiApiKey}`,
        {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 4000 }
        },
        { signal }
      );
      return (response.data as GeminiResponse).candidates?.[0]?.content.parts[0].text || "";
    }
    if (!this.anthropicClient) throw new Error("Anthropic API key not configured.");
    const response = await this.anthropicClient.messages.create(
      {
        model: config.solutionModel || "claude-3-7-sonnet-20250219",
        max_tokens: 4000,
        temperature: 0.2,
        messages: [{ role: "user", content: prompt }]
      },
      { signal }
    );
    return (response.content[0] as { type: "text"; text: string }).text;
  }

  private async verifySolution<T extends FormattedSolution>(
    solution: T,
    problemInfo: ProblemInfo,
    language: string,
    signal: AbortSignal
  ) {
    if (!configHelper.loadConfig().verifySolutions) return solution;
    const mainWindow = this.deps.getMainWindow();
    try {
      const result = await verifyAndRepair({
        problemInfo,
        language,
        solution,
        signal,
        complete: (prompt) => this.completeText(prompt, signal),
        onStatus: (message) =>
          mainWindow?.webContents.send("processing-status", { message, progress: 90 })
      });
      return { ...solution, ...result.solution, verification: result.verification };
    } catch (error) {
      if (signal.aborted) throw error;
      console.error("Solution verification failed:", error);
      return solution;
    }
  }

  private async generateSolutionsHelper(signal: AbortSignal) {
    try {
      const problemInfo = this.deps.getProblemInfo();
      const config = configHelper.loadConfig();
      const questionType = sanitizeQuestionType(config.questionType);
      const language = answerLanguage(questionType, await this.getLanguage());
      this.solutionLanguage = language;
      const mainWindow = this.deps.getMainWindow();

      if (!problemInfo) {
        throw new Error("No problem info available");
      }

      // Update progress status
      if (mainWindow) {
        mainWindow.webContents.send("processing-status", {
          message: "Creating optimal solution with detailed explanations...",
          progress: 60
        });
      }

      // Create prompt for solution generation
      const modePrompt = buildModeSolutionPrompt(questionType, problemInfo);
      const promptText = modePrompt ?? buildSolutionPrompt(problemInfo, language);
      const systemText = modePrompt
        ? MODE_SYSTEM_PROMPT
        : "You are an expert coding interview assistant. Provide a clear, optimal solution with detailed explanations for this problem:";

      let responseContent = "";
      
      if (isOpenAICompatibleProvider(config.apiProvider)) {
        // OpenAI-compatible processing (OpenAI or DeepSeek)
        if (!this.openaiClient) {
          return {
            success: false,
            error: getMissingKeyError(config.apiProvider)
          };
        }

        const solutionRequest = buildSolutionRequest({
          provider: config.apiProvider,
          model: config.solutionModel,
          problemInfo,
          language,
          prompt: modePrompt ? { system: MODE_SYSTEM_PROMPT, user: modePrompt } : undefined
        });

        // Stream tokens to reduce time-to-first-token and emit incremental status
        const stream = await this.openaiClient.chat.completions.create(
          { ...solutionRequest, stream: true },
          { signal }
        );
        let lastProgressEmit = 0;
        let receivedChars = 0;
        const streamer = this.createSolutionStreamer();
        for await (const chunk of stream) {
          if (signal.aborted) {
            return {
              success: false,
              error: "Processing was canceled by the user."
            };
          }
          const delta = chunk.choices[0]?.delta?.content;
          if (delta) {
            responseContent += delta;
            streamer.add(delta);
            receivedChars += delta.length;
            const now = Date.now();
            if (mainWindow && now - lastProgressEmit >= 300) {
              lastProgressEmit = now;
              const progress = Math.min(95, 60 + Math.floor(receivedChars / 80));
              mainWindow.webContents.send("processing-status", {
                message: "Streaming solution...",
                progress
              });
            }
          }
        }
        if (signal.aborted) {
          return {
            success: false,
            error: "Processing was canceled by the user."
          };
        }
        streamer.done();
      } else if (config.apiProvider === "gemini")  {
        // Gemini processing
        if (!this.geminiApiKey) {
          return {
            success: false,
            error: "Gemini API key not configured. Please check your settings."
          };
        }
        
        try {
          // Create Gemini message structure
          const geminiMessages = [
            {
              role: "user",
              parts: [
                {
                  text: `${systemText}\n\n${promptText}`
                }
              ]
            }
          ];

          // Make API request to Gemini
          const response = await axios.default.post(
            `https://generativelanguage.googleapis.com/v1beta/models/${config.solutionModel || "gemini-2.0-flash"}:streamGenerateContent?alt=sse&key=${this.geminiApiKey}`,
            {
              contents: geminiMessages,
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 4000
              }
            },
            { signal, responseType: "stream" }
          );

          const streamer = this.createSolutionStreamer();
          const parseSse = createSseParser();
          const decoder = new TextDecoder();
          for await (const chunk of response.data as AsyncIterable<Uint8Array>) {
            if (signal.aborted) break;
            for (const payload of parseSse(decoder.decode(chunk, { stream: true }))) {
              const text = geminiTextFromPayload(payload);
              if (text) streamer.add(text);
            }
          }
          for (const payload of parseSse("\n")) {
            const text = geminiTextFromPayload(payload);
            if (text) streamer.add(text);
          }
          if (signal.aborted) {
            return { success: false, error: "Processing was canceled by the user." };
          }
          responseContent = streamer.done();

          if (!responseContent) {
            throw new Error("Empty response from Gemini API");
          }
        } catch (error) {
          console.error("Error using Gemini API for solution:", error);
          return {
            success: false,
            error: "Failed to generate solution with Gemini API. Please check your API key or try again later."
          };
        }
      } else if (config.apiProvider === "anthropic") {
        // Anthropic processing
        if (!this.anthropicClient) {
          return {
            success: false,
            error: "Anthropic API key not configured. Please check your settings."
          };
        }
        
        try {
          const messages = [
            {
              role: "user" as const,
              content: [
                {
                  type: "text" as const,
                  text: `${systemText}\n\n${promptText}`
                }
              ]
            }
          ];

          // Send to Anthropic API
          const stream = await this.anthropicClient.messages.create(
            {
              model: config.solutionModel || "claude-3-7-sonnet-20250219",
              max_tokens: 4000,
              messages: messages,
              temperature: 0.2,
              stream: true
            },
            { signal }
          );

          const streamer = this.createSolutionStreamer();
          for await (const event of stream) {
            if (signal.aborted) break;
            if (
              event.type === "content_block_delta" &&
              event.delta.type === "text_delta"
            ) {
              streamer.add(event.delta.text);
            }
          }
          if (signal.aborted) {
            return { success: false, error: "Processing was canceled by the user." };
          }
          responseContent = streamer.done();
        } catch (caught) {
          const error = caught as RequestError;
          console.error("Error using Anthropic API for solution:", error);

          // Add specific handling for Claude's limitations
          if (error.status === 429) {
            return {
              success: false,
              error: "Claude API rate limit exceeded. Please wait a few minutes before trying again."
            };
          } else if (error.status === 413 || (error.message && error.message.includes("token"))) {
            return {
              success: false,
              error: "Your screenshots contain too much information for Claude to process. Switch to OpenAI or Gemini in settings which can handle larger inputs."
            };
          }

          return {
            success: false,
            error: "Failed to generate solution with Anthropic API. Please check your API key or try again later."
          };
        }
      }
      
      if (!responseContent || !responseContent.trim()) {
        return {
          success: false,
          error: `Received an empty response from ${getProviderConfig(config.apiProvider).displayName}. Please try again.`
        };
      }

      // Only coding answers are code that can be run against the examples.
      const modeResponse = parseModeSolutionResponse(questionType, responseContent);
      const formattedResponse = {
        ...(modeResponse ??
          (await this.verifySolution(
            parseSolutionResponse(responseContent),
            problemInfo,
            language,
            signal
          ))),
        question_type: questionType
      };
      if (signal.aborted) {
        return { success: false, error: "Processing was canceled by the user." };
      }

      return { success: true, data: formattedResponse };
    } catch (caught) {
      const error = caught as RequestError;
      if (axios.isCancel(error)) {
        return {
          success: false,
          error: "Processing was canceled by the user."
        };
      }
      
      const config = configHelper.loadConfig();
      if (isOpenAICompatibleProvider(config.apiProvider)) {
        const status = error?.status ?? error?.response?.status;
        if (status === 401 || status === 402 || status === 429 || (status && status >= 500)) {
          return {
            success: false,
            error: formatOpenAICompatibleError(error, config.apiProvider)
          };
        }
      }
      
      console.error("Solution generation error:", error);
      return { success: false, error: error.message || "Failed to generate solution" };
    }
  }

  private async processExtraScreenshotsHelper(
    screenshots: Array<{ path: string; data: string }>,
    signal: AbortSignal
  ) {
    try {
      const problemInfo = this.deps.getProblemInfo();
      const language = await this.getLanguage();
      const config = configHelper.loadConfig();
      const mainWindow = this.deps.getMainWindow();

      if (!problemInfo) {
        throw new Error("No problem info available");
      }

      // Update progress status
      if (mainWindow) {
        mainWindow.webContents.send("processing-status", {
          message: "Processing debug screenshots...",
          progress: 30
        });
      }

      // Prepare the images for the API call
      const imageDataList = screenshots.map(screenshot => screenshot.data);
      
      let debugContent;
      
      if (isOpenAICompatibleProvider(config.apiProvider)) {
        if (!this.openaiClient) {
          return {
            success: false,
            error: getMissingKeyError(config.apiProvider)
          };
        }

        const debugRequest = buildDebugRequest({
          provider: config.apiProvider,
          model: config.debuggingModel,
          problemInfo,
          language,
          imageDataList
        });

        if (mainWindow) {
          mainWindow.webContents.send("processing-status", {
            message: `Analyzing code and generating debug feedback with ${getProviderConfig(config.apiProvider).displayName}...`,
            progress: 60
          });
        }

        const debugResponse = await this.openaiClient.chat.completions.create(
          debugRequest,
          { signal }
        );

        debugContent = debugResponse.choices[0].message.content || "";
      } else if (config.apiProvider === "gemini")  {
        if (!this.geminiApiKey) {
          return {
            success: false,
            error: "Gemini API key not configured. Please check your settings."
          };
        }
        
        try {
          const debugPrompt = `
You are a coding interview assistant helping debug and improve solutions. Analyze these screenshots which include either error messages, incorrect outputs, or test cases, and provide detailed debugging help.

I'm solving this coding problem: "${problemInfo.problem_statement}" in ${language}. I need help with debugging or improving my solution.

YOUR RESPONSE MUST FOLLOW THIS EXACT STRUCTURE WITH THESE SECTION HEADERS:
### Issues Identified
- List each issue as a bullet point with clear explanation

### Specific Improvements and Corrections
- List specific code changes needed as bullet points

### Optimizations
- List any performance optimizations if applicable

### Explanation of Changes Needed
Here provide a clear explanation of why the changes are needed

### Key Points
- Summary bullet points of the most important takeaways

If you include code examples, use proper markdown code blocks with language specification (e.g. \`\`\`java).
`;

          const geminiMessages = [
            {
              role: "user",
              parts: [
                { text: debugPrompt },
                ...imageDataList.map(data => ({
                  inlineData: {
                    mimeType: detectImageMimeType(data),
                    data: data
                  }
                }))
              ]
            }
          ];

          if (mainWindow) {
            mainWindow.webContents.send("processing-status", {
              message: "Analyzing code and generating debug feedback with Gemini...",
              progress: 60
            });
          }

          const response = await axios.default.post(
            `https://generativelanguage.googleapis.com/v1beta/models/${config.debuggingModel || "gemini-2.0-flash"}:generateContent?key=${this.geminiApiKey}`,
            {
              contents: geminiMessages,
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 4000
              }
            },
            { signal }
          );

          const responseData = response.data as GeminiResponse;
          
          if (!responseData.candidates || responseData.candidates.length === 0) {
            throw new Error("Empty response from Gemini API");
          }
          
          debugContent = responseData.candidates[0].content.parts[0].text;
        } catch (error) {
          console.error("Error using Gemini API for debugging:", error);
          return {
            success: false,
            error: "Failed to process debug request with Gemini API. Please check your API key or try again later."
          };
        }
      } else if (config.apiProvider === "anthropic") {
        if (!this.anthropicClient) {
          return {
            success: false,
            error: "Anthropic API key not configured. Please check your settings."
          };
        }
        
        try {
          const debugPrompt = `
You are a coding interview assistant helping debug and improve solutions. Analyze these screenshots which include either error messages, incorrect outputs, or test cases, and provide detailed debugging help.

I'm solving this coding problem: "${problemInfo.problem_statement}" in ${language}. I need help with debugging or improving my solution.

YOUR RESPONSE MUST FOLLOW THIS EXACT STRUCTURE WITH THESE SECTION HEADERS:
### Issues Identified
- List each issue as a bullet point with clear explanation

### Specific Improvements and Corrections
- List specific code changes needed as bullet points

### Optimizations
- List any performance optimizations if applicable

### Explanation of Changes Needed
Here provide a clear explanation of why the changes are needed

### Key Points
- Summary bullet points of the most important takeaways

If you include code examples, use proper markdown code blocks with language specification.
`;

          const messages = [
            {
              role: "user" as const,
              content: [
                {
                  type: "text" as const,
                  text: debugPrompt
                },
                ...imageDataList.map(data => ({
                  type: "image" as const,
                  source: {
                    type: "base64" as const,
                    media_type: detectImageMimeType(data), 
                    data: data
                  }
                }))
              ]
            }
          ];

          if (mainWindow) {
            mainWindow.webContents.send("processing-status", {
              message: "Analyzing code and generating debug feedback with Claude...",
              progress: 60
            });
          }

          const response = await this.anthropicClient.messages.create({
            model: config.debuggingModel || "claude-3-7-sonnet-20250219",
            max_tokens: 4000,
            messages: messages,
            temperature: 0.2
          });
          
          debugContent = (response.content[0] as { type: 'text', text: string }).text;
        } catch (caught) {
          const error = caught as RequestError;
          console.error("Error using Anthropic API for debugging:", error);
          
          // Add specific handling for Claude's limitations
          if (error.status === 429) {
            return {
              success: false,
              error: "Claude API rate limit exceeded. Please wait a few minutes before trying again."
            };
          } else if (error.status === 413 || (error.message && error.message.includes("token"))) {
            return {
              success: false,
              error: "Your screenshots contain too much information for Claude to process. Switch to OpenAI or Gemini in settings which can handle larger inputs."
            };
          }
          
          return {
            success: false,
            error: "Failed to process debug request with Anthropic API. Please check your API key or try again later."
          };
        }
      }
      
      
      if (!debugContent || !debugContent.trim()) {
        return {
          success: false,
          error: `Received an empty debug response from ${getProviderConfig(config.apiProvider).displayName}. Please try again.`
        };
      }

      if (mainWindow) {
        mainWindow.webContents.send("processing-status", {
          message: "Debug analysis complete",
          progress: 100
        });
      }

      let extractedCode = "// Debug mode - see analysis below";
      const codeMatch = debugContent.match(/```(?:[a-zA-Z]+)?([\s\S]*?)```/);
      if (codeMatch && codeMatch[1]) {
        extractedCode = codeMatch[1].trim();
      }

      let formattedDebugContent = debugContent;
      
      if (!debugContent.includes('# ') && !debugContent.includes('## ')) {
        formattedDebugContent = debugContent
          .replace(/issues identified|problems found|bugs found/i, '## Issues Identified')
          .replace(/code improvements|improvements|suggested changes/i, '## Code Improvements')
          .replace(/optimizations|performance improvements/i, '## Optimizations')
          .replace(/explanation|detailed analysis/i, '## Explanation');
      }

      const bulletPoints = formattedDebugContent.match(/(?:^|\n)[ ]*(?:[-*•]|\d+\.)[ ]+([^\n]+)/g);
      const thoughts = bulletPoints 
        ? bulletPoints.map(point => point.replace(/^[ ]*(?:[-*•]|\d+\.)[ ]+/, '').trim()).slice(0, 5)
        : ["Debug analysis based on your screenshots"];
      
      const response = {
        code: extractedCode,
        debug_analysis: formattedDebugContent,
        thoughts: thoughts,
        time_complexity: "N/A - Debug mode",
        space_complexity: "N/A - Debug mode"
      };

      return { success: true, data: response };
    } catch (caught) {
      const error = caught as RequestError;
      console.error("Debug processing error:", error);
      return { success: false, error: error.message || "Failed to process debug request" };
    }
  }

  private async exploreSolution<T>(
    code: string,
    run: (problemInfo: ProblemInfo, language: string, signal: AbortSignal) => Promise<T>
  ): Promise<{ success: true; data: T } | { success: false; error: string }> {
    const problemInfo = this.deps.getProblemInfo() as ProblemInfo | null
    if (!problemInfo || typeof code !== "string" || !code.trim()) {
      return { success: false, error: "Solve a problem first." }
    }
    this.initializeAIClient()
    const controller = new AbortController()
    this.exploreAbortControllers.add(controller)
    try {
      // The solution keeps the language it was written in, even if the setting changed since.
      const language = this.solutionLanguage ?? (await this.getLanguage())
      return { success: true, data: await run(problemInfo, language, controller.signal) }
    } catch (error) {
      if (controller.signal.aborted) {
        return { success: false, error: "Canceled." }
      }
      console.error("Solution follow-up failed:", error)
      return { success: false, error: this.formatRequestError(error) }
    } finally {
      this.exploreAbortControllers.delete(controller)
    }
  }

  public generateApproaches(code: string) {
    return this.exploreSolution(code, async (problemInfo, language, signal) => {
      const approaches = parseApproachesResponse(
        await this.completeText(buildApproachesPrompt(problemInfo, language, code), signal)
      )
      if (approaches.length < 2) {
        throw new Error("The model did not return approaches to compare. Try again.")
      }
      return approaches
    })
  }

  public stressTestSolution(code: string) {
    return this.exploreSolution(code, (problemInfo, language, signal) =>
      stressTest({
        problemInfo,
        language,
        code,
        complete: (prompt) => this.completeText(prompt, signal),
        signal
      })
    )
  }

  // Mock interviews keep their state in the window; each call here is one model request.
  private async mockInterviewRequest<T>(
    run: (language: string, signal: AbortSignal) => Promise<T>
  ): Promise<{ success: true; data: T } | { success: false; error: string }> {
    this.initializeAIClient()
    const controller = new AbortController()
    this.mockInterviewAbortControllers.add(controller)
    try {
      const language = await this.getLanguage()
      controller.signal.throwIfAborted()
      return { success: true, data: await run(language, controller.signal) }
    } catch (error) {
      if (controller.signal.aborted) return { success: false, error: "Canceled." }
      console.error("Mock interview request failed:", error)
      return { success: false, error: this.formatRequestError(error) }
    } finally {
      this.mockInterviewAbortControllers.delete(controller)
    }
  }

  public cancelMockInterview(): void {
    for (const controller of this.mockInterviewAbortControllers) controller.abort()
    this.mockInterviewAbortControllers.clear()
  }

  public startMockInterview(difficulty: unknown, topic: unknown, avoidTitles: unknown) {
    return this.mockInterviewRequest(async (_language, signal) => {
      const level = isDifficulty(difficulty) ? difficulty : "medium"
      // Only this run's earlier mock problems; saved history is never sent.
      const practiced = Array.isArray(avoidTitles)
        ? avoidTitles.filter((title): title is string => typeof title === "string")
        : []
      const problem = parseMockProblem(
        await this.completeText(
          buildMockProblemPrompt(level, typeof topic === "string" ? topic : "", practiced),
          signal
        )
      )
      if (!problem) throw new Error("The model did not return a problem. Try again.")
      return { problem, difficulty: level, minutes: INTERVIEW_MINUTES[level] }
    })
  }

  public replyInMockInterview(problem: unknown, turns: unknown, minutesLeft: unknown) {
    return this.mockInterviewRequest(async (language, signal) => {
      const asked = sanitizeProblem(problem)
      const said = sanitizeTurns(turns)
      if (!asked || said[said.length - 1]?.role !== "candidate") {
        throw new Error("Type a message to the interviewer first.")
      }
      const reply = (
        await this.completeText(
          buildInterviewerPrompt(asked, said, language, Number(minutesLeft) || 0),
          signal
        )
      ).trim()
      if (!reply) throw new Error("The model returned an empty reply. Try again.")
      return reply
    })
  }

  public scoreMockInterview(
    problem: unknown,
    turns: unknown,
    minutesUsed: unknown,
    minutesAllowed: unknown
  ) {
    return this.mockInterviewRequest(async (language, signal) => {
      const asked = sanitizeProblem(problem)
      const said = sanitizeTurns(turns)
      if (!asked || !said.some((turn) => turn.role === "candidate")) {
        throw new Error("Say something to the interviewer before asking for a scorecard.")
      }
      const scorecard = parseScorecard(
        await this.completeText(
          buildScorecardPrompt(
            asked,
            said,
            language,
            Number(minutesUsed) || 0,
            Number(minutesAllowed) || 0
          ),
          signal
        )
      )
      if (!scorecard) throw new Error("The model did not return a scorecard. Try again.")
      return scorecard
    })
  }

  private saveToHistory(solution: unknown): void {
    try {
      const { code, verification, question_type } = (solution ?? {}) as {
        code?: unknown
        verification?: { status?: string }
        question_type?: unknown
      }
      // Algorithm topics only apply to coding problems; other questions are filed by type.
      const questionType = sanitizeQuestionType(question_type)
      const topics =
        questionType === "coding" ? undefined : [QUESTION_MODES[questionType].label.toLowerCase()]
      const problemInfo = this.deps.getProblemInfo() as ProblemInfo | null
      if (!configHelper.loadConfig().saveHistory || !problemInfo || typeof code !== "string") return
      const failedExamples = verification?.status === "failed" || verification?.status === "error"
      historyStore.save(problemInfo, this.solutionLanguage ?? "", code, failedExamples, topics)
    } catch (error) {
      console.error("Could not save the problem to history:", error)
    }
  }

  /** Records how well the user could solve the current problem and schedules its next review. */
  public gradeCurrentProblem(grade: unknown) {
    const problemInfo = this.deps.getProblemInfo() as ProblemInfo | null
    if (!isGrade(grade) || typeof problemInfo?.problem_statement !== "string") {
      return { success: false as const, error: "Solve a problem first." }
    }
    try {
      const entry = historyStore.reviewProblem(problemInfo.problem_statement, grade)
      return entry
        ? { success: true as const, data: entry }
        : { success: false as const, error: "This problem is not saved in your history." }
    } catch (error) {
      console.error("Could not save the review:", error)
      return { success: false as const, error: "Could not save the review." }
    }
  }

  public generateCoaching(code: string) {
    return this.exploreSolution(code, async (problemInfo, language, signal) => {
      const coaching = parseCoachingResponse(
        await this.completeText(buildCoachingPrompt(problemInfo, language, code), signal)
      )
      if (!coaching) throw new Error("The model did not return any hints. Try again.")
      return coaching
    })
  }

  public askFollowUp(code: string, question: string, history: FollowUpTurn[]) {
    return this.exploreSolution(code, async (problemInfo, language, signal) => {
      if (typeof question !== "string" || !question.trim()) {
        throw new Error("Type a question first.")
      }
      const turns = (Array.isArray(history) ? history : []).filter(
        (turn) => typeof turn?.question === "string" && typeof turn?.answer === "string"
      )
      const answer = (
        await this.completeText(
          buildFollowUpPrompt(problemInfo, language, code, turns, question),
          signal
        )
      ).trim()
      if (!answer) throw new Error("The model returned an empty answer. Try again.")
      return answer
    })
  }

  public cancelOngoingRequests(): void {
    let wasCancelled = false

    this.cancelMockInterview()
    for (const controller of this.exploreAbortControllers) controller.abort()
    this.exploreAbortControllers.clear()

    if (this.currentProcessingAbortController) {
      this.currentProcessingAbortController.abort()
      this.currentProcessingAbortController = null
      wasCancelled = true
    }

    if (this.currentExtraProcessingAbortController) {
      this.currentExtraProcessingAbortController.abort()
      this.currentExtraProcessingAbortController = null
      wasCancelled = true
    }

    this.deps.setHasDebugged(false)

    this.deps.setProblemInfo(null)

    const mainWindow = this.deps.getMainWindow()
    if (wasCancelled && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS)
    }
  }
}
