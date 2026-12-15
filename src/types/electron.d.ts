export interface SolvedSolution {
  code: string
  thoughts: string[]
  time_complexity: string
  space_complexity: string
  verification?: import("../../electron/solutionVerifier").VerificationResult
  question_type?: string
}

export interface DebugSolution {
  code?: string
  debug_analysis?: string
  thoughts?: string[]
  time_complexity?: string
  space_complexity?: string
}

export interface ElectronAPI {
  controlWindow: (action: "minimize" | "toggle-maximize" | "close") => void
  isWindowMaximized: () => Promise<boolean>
  onWindowMaximizedChanged: (callback: (maximized: boolean) => void) => () => void
  // Original methods
  updateContentDimensions: (dimensions: {
    width: number
    height: number
  }) => Promise<void>
  clearStore: () => Promise<{ success: boolean; error?: string }>
  getScreenshots: () => Promise<{ path: string; preview: string }[]>
  deleteScreenshot: (
    path: string
  ) => Promise<{ success: boolean; error?: string }>
  onScreenshotTaken: (
    callback: (data: { path: string; preview: string }) => void
  ) => () => void
  onResetView: (callback: () => void) => () => void
  onSolutionStart: (callback: (source?: "question") => void) => () => void
  onSolutionStream: (
    callback: (data: { code: string }) => void
  ) => () => void
  onDebugStart: (callback: () => void) => () => void
  getHistory: () => Promise<import("../../electron/history").HistoryEntry[]>
  gradeCurrentProblem: (grade: import("../../electron/history").Grade) => Promise<
    | { success: true; data: import("../../electron/history").HistoryEntry }
    | { success: false; error: string }
  >
  reviewHistoryEntry: (
    id: string,
    grade: import("../../electron/history").Grade
  ) => Promise<
    | { success: true; data: import("../../electron/history").HistoryEntry }
    | { success: false; error: string }
  >
  deleteHistoryEntry: (id: string) => Promise<{ success: boolean; error?: string }>
  clearHistory: () => Promise<{ success: boolean; error?: string }>
  exportHistory: (format: import("../../electron/historyExport").ExportFormat) => Promise<{
    success: boolean
    error?: string
    canceled?: boolean
    filePath?: string
    count?: number
  }>
  generateCoaching: (code: string) => Promise<
    | { success: true; data: { hints: string[]; talk_through: string[] } }
    | { success: false; error: string }
  >
  stressTestSolution: (code: string) => Promise<
    | {
        success: true
        data: {
          status: "passed" | "failed" | "error" | "unsupported"
          cases: number
          counterexample?: { input: string; expected: string; actual: string }
          fixedCode?: string
          message?: string
          sandboxed?: boolean
        }
      }
    | { success: false; error: string }
  >
  generateApproaches: (code: string) => Promise<
    | {
        success: true
        data: {
          name: string
          idea: string
          time_complexity: string
          space_complexity: string
          tradeoffs: string
          code: string
        }[]
      }
    | { success: false; error: string }
  >
  transcribeAudio: (
    audio: Uint8Array
  ) => Promise<{ success: true; data: string } | { success: false; error: string }>
  solveQuestion: (question: string) => Promise<{ success: boolean; error?: string }>
  startMockInterview: (
    difficulty: import("../../electron/mockInterview").Difficulty,
    topic: string,
    avoidTitles: string[]
  ) => Promise<
    | {
        success: true
        data: {
          problem: import("../../electron/mockInterview").MockProblem
          difficulty: import("../../electron/mockInterview").Difficulty
          minutes: number
        }
      }
    | { success: false; error: string }
  >
  replyInMockInterview: (payload: {
    problem: import("../../electron/mockInterview").MockProblem
    turns: import("../../electron/mockInterview").MockTurn[]
    minutesLeft: number
  }) => Promise<{ success: true; data: string } | { success: false; error: string }>
  scoreMockInterview: (payload: {
    problem: import("../../electron/mockInterview").MockProblem
    turns: import("../../electron/mockInterview").MockTurn[]
    minutesUsed: number
    minutesAllowed: number
  }) => Promise<
    | { success: true; data: import("../../electron/mockInterview").Scorecard }
    | { success: false; error: string }
  >
  askFollowUp: (payload: {
    code: string
    question: string
    history: { question: string; answer: string }[]
  }) => Promise<
    { success: true; data: string } | { success: false; error: string }
  >
  onDebugSuccess: (callback: (data: DebugSolution) => void) => () => void
  onSolutionError: (callback: (error: string) => void) => () => void
  onProcessingNoScreenshots: (callback: () => void) => () => void
  onProblemExtracted: (callback: (data: unknown) => void) => () => void
  onSolutionSuccess: (callback: (data: SolvedSolution | null) => void) => () => void
  onHistorySaveFailed: (callback: (error: string) => void) => () => void
  onUnauthorized: (callback: () => void) => () => void
  onDebugError: (callback: (error: string) => void) => () => void
  openExternal: (url: string) => void
  toggleMainWindow: () => Promise<{ success: boolean; error?: string }>
  triggerScreenshot: () => Promise<{ success: boolean; error?: string }>
  triggerProcessScreenshots: () => Promise<{ success: boolean; error?: string }>
  triggerReset: () => Promise<{ success: boolean; error?: string }>
  triggerMoveLeft: () => Promise<{ success: boolean; error?: string }>
  triggerMoveRight: () => Promise<{ success: boolean; error?: string }>
  triggerMoveUp: () => Promise<{ success: boolean; error?: string }>
  triggerMoveDown: () => Promise<{ success: boolean; error?: string }>
  startUpdate: () => Promise<{ success: boolean; error?: string }>
  installUpdate: () => void
  onUpdateAvailable: (callback: (info: unknown) => void) => () => void
  onUpdateDownloaded: (callback: (info: unknown) => void) => () => void

  openSettingsPortal: () => Promise<void>
  getPlatform: () => string
  getSandbox: () => Promise<"bwrap" | "sandbox-exec" | "none">
  
  // API & provider configuration methods
  getConfig: () => Promise<{
    apiKey: string
    apiProvider: "openai" | "gemini" | "anthropic" | "deepseek" | "custom"
    extractionModel: string
    solutionModel: string
    debuggingModel: string
    language?: string
    opacity?: number
    verifySolutions?: boolean
    coachMode?: boolean
    saveHistory?: boolean
    questionType?: import("../../electron/questionModes").QuestionType
    customBaseUrl?: string
    apiKeySource?: "settings" | "env" | "none"
    envApiKeys?: Record<"openai" | "gemini" | "anthropic" | "deepseek" | "custom", boolean>
  }>
  updateConfig: (config: {
    apiKey?: string
    apiProvider?: "openai" | "gemini" | "anthropic" | "deepseek" | "custom"
    extractionModel?: string
    solutionModel?: string
    debuggingModel?: string
    model?: string
    language?: string
    opacity?: number
    verifySolutions?: boolean
    coachMode?: boolean
    saveHistory?: boolean
    questionType?: import("../../electron/questionModes").QuestionType
    customBaseUrl?: string
  }) => Promise<{ success: boolean; error?: string }>
  checkApiKey: () => Promise<boolean>
  validateApiKey: (
    apiKey: string,
    provider?: "openai" | "gemini" | "anthropic" | "deepseek" | "custom",
    baseUrl?: string
  ) => Promise<{ valid: boolean; error?: string }>
  openLink: (url: string) => void
  onApiKeyInvalid: (callback: () => void) => () => void
  onShowSettings: (callback: () => void) => () => void
  onDeleteLastScreenshot: (callback: () => void) => () => void
  deleteLastScreenshot: () => Promise<{ success: boolean; error?: string }>
  removeListener: (eventName: string, callback: (...args: unknown[]) => void) => void
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
    electron: {
      ipcRenderer: {
        on: (channel: string, func: (...args: unknown[]) => void) => void
        removeListener: (
          channel: string,
          func: (...args: unknown[]) => void
        ) => void
      }
    }
    __LANGUAGE__: string
    __IS_INITIALIZED__: boolean
  }
}
