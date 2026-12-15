console.log("Preload script starting...")
import { contextBridge, ipcRenderer, shell } from "electron"

export const PROCESSING_EVENTS = {
  //global states
  UNAUTHORIZED: "procesing-unauthorized",
  NO_SCREENSHOTS: "processing-no-screenshots",
  API_KEY_INVALID: "api-key-invalid",

  //states for generating the initial solution
  INITIAL_START: "initial-start",
  PROBLEM_EXTRACTED: "problem-extracted",
  SOLUTION_SUCCESS: "solution-success",
  INITIAL_SOLUTION_ERROR: "solution-error",
  HISTORY_SAVE_FAILED: "history-save-failed",
  RESET: "reset",

  //states for processing the debugging
  DEBUG_START: "debug-start",
  DEBUG_SUCCESS: "debug-success",
  DEBUG_ERROR: "debug-error"
} as const

// At the top of the file
console.log("Preload script is running")

const electronAPI = {
  controlWindow: (action: "minimize" | "toggle-maximize" | "close") =>
    ipcRenderer.send("window-control", action),
  isWindowMaximized: (): Promise<boolean> =>
    ipcRenderer.invoke("is-window-maximized"),
  onWindowMaximizedChanged: (callback: (maximized: boolean) => void) => {
    const subscription = (_: unknown, maximized: boolean) => callback(maximized)
    ipcRenderer.on("window-maximized-changed", subscription)
    return () => ipcRenderer.removeListener("window-maximized-changed", subscription)
  },
  // Original methods
  openSettingsPortal: () => ipcRenderer.invoke("open-settings-portal"),
  updateContentDimensions: (dimensions: { width: number; height: number }) =>
    ipcRenderer.invoke("update-content-dimensions", dimensions),
  clearStore: () => ipcRenderer.invoke("clear-store"),
  getScreenshots: () => ipcRenderer.invoke("get-screenshots"),
  deleteScreenshot: (path: string) =>
    ipcRenderer.invoke("delete-screenshot", path),
  toggleMainWindow: async () => {
    console.log("toggleMainWindow called from preload")
    try {
      const result = await ipcRenderer.invoke("toggle-window")
      console.log("toggle-window result:", result)
      return result
    } catch (error) {
      console.error("Error in toggleMainWindow:", error)
      throw error
    }
  },
  // Event listeners
  onScreenshotTaken: (
    callback: (data: { path: string; preview: string }) => void
  ) => {
    const subscription = (_: unknown, data: { path: string; preview: string }) =>
      callback(data)
    ipcRenderer.on("screenshot-taken", subscription)
    return () => {
      ipcRenderer.removeListener("screenshot-taken", subscription)
    }
  },
  onResetView: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("reset-view", subscription)
    return () => {
      ipcRenderer.removeListener("reset-view", subscription)
    }
  },
  onSolutionStart: (callback: (source?: "question") => void) => {
    const subscription = (_: unknown, source?: "question") => callback(source)
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_START, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.INITIAL_START, subscription)
    }
  },
  onDebugStart: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.DEBUG_START, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.DEBUG_START, subscription)
    }
  },
  onDebugSuccess: (callback: (data: unknown) => void) => {
    ipcRenderer.on("debug-success", (_event, data) => callback(data))
    return () => {
      ipcRenderer.removeListener("debug-success", (_event, data) =>
        callback(data)
      )
    }
  },
  onDebugError: (callback: (error: string) => void) => {
    const subscription = (_: unknown, error: string) => callback(error)
    ipcRenderer.on(PROCESSING_EVENTS.DEBUG_ERROR, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.DEBUG_ERROR, subscription)
    }
  },
  onSolutionError: (callback: (error: string) => void) => {
    const subscription = (_: unknown, error: string) => callback(error)
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
        subscription
      )
    }
  },
  onProcessingNoScreenshots: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.NO_SCREENSHOTS, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.NO_SCREENSHOTS, subscription)
    }
  },
  onSolutionStream: (callback: (data: { code: string }) => void) => {
    const subscription = (_: unknown, data: { code: string }) => callback(data)
    ipcRenderer.on("solution-stream", subscription)
    return () => {
      ipcRenderer.removeListener("solution-stream", subscription)
    }
  },
  onProblemExtracted: (callback: (data: unknown) => void) => {
    const subscription = (_: unknown, data: unknown) => callback(data)
    ipcRenderer.on(PROCESSING_EVENTS.PROBLEM_EXTRACTED, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.PROBLEM_EXTRACTED,
        subscription
      )
    }
  },
  onSolutionSuccess: (callback: (data: unknown) => void) => {
    const subscription = (_: unknown, data: unknown) => callback(data)
    ipcRenderer.on(PROCESSING_EVENTS.SOLUTION_SUCCESS, subscription)
    return () => {
      ipcRenderer.removeListener(
        PROCESSING_EVENTS.SOLUTION_SUCCESS,
        subscription
      )
    }
  },
  onHistorySaveFailed: (callback: (error: string) => void) => {
    const subscription = (_: unknown, error: string) => callback(error)
    ipcRenderer.on(PROCESSING_EVENTS.HISTORY_SAVE_FAILED, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.HISTORY_SAVE_FAILED, subscription)
    }
  },
  onUnauthorized: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.UNAUTHORIZED, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.UNAUTHORIZED, subscription)
    }
  },
  // External URL handler
  openLink: (url: string) => shell.openExternal(url),
  triggerScreenshot: () => ipcRenderer.invoke("trigger-screenshot"),
  triggerProcessScreenshots: () =>
    ipcRenderer.invoke("trigger-process-screenshots"),
  triggerReset: () => ipcRenderer.invoke("trigger-reset"),
  triggerMoveLeft: () => ipcRenderer.invoke("trigger-move-left"),
  triggerMoveRight: () => ipcRenderer.invoke("trigger-move-right"),
  triggerMoveUp: () => ipcRenderer.invoke("trigger-move-up"),
  triggerMoveDown: () => ipcRenderer.invoke("trigger-move-down"),
  onReset: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.RESET, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.RESET, subscription)
    }
  },
  startUpdate: () => ipcRenderer.invoke("start-update"),
  installUpdate: () => ipcRenderer.invoke("install-update"),
  onUpdateAvailable: (callback: (info: unknown) => void) => {
    const subscription = (_: unknown, info: unknown) => callback(info)
    ipcRenderer.on("update-available", subscription)
    return () => {
      ipcRenderer.removeListener("update-available", subscription)
    }
  },
  onUpdateDownloaded: (callback: (info: unknown) => void) => {
    const subscription = (_: unknown, info: unknown) => callback(info)
    ipcRenderer.on("update-downloaded", subscription)
    return () => {
      ipcRenderer.removeListener("update-downloaded", subscription)
    }
  },
  getPlatform: () => process.platform,
  getSandbox: () => ipcRenderer.invoke("get-sandbox"),
  
  // API & provider configuration methods
  getConfig: () => ipcRenderer.invoke("get-config"),
  updateConfig: (config: {
    apiKey?: string
    apiProvider?: string
    extractionModel?: string
    solutionModel?: string
    debuggingModel?: string
    model?: string
    language?: string
    opacity?: number
    verifySolutions?: boolean
    coachMode?: boolean
    saveHistory?: boolean
    questionType?: "coding" | "sql" | "system_design" | "behavioral"
    customBaseUrl?: string
  }) => ipcRenderer.invoke("update-config", config),
  onShowSettings: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("show-settings-dialog", subscription)
    return () => {
      ipcRenderer.removeListener("show-settings-dialog", subscription)
    }
  },
  getHistory: () => ipcRenderer.invoke("get-history"),
  gradeCurrentProblem: (grade: string) =>
    ipcRenderer.invoke("grade-current-problem", grade),
  reviewHistoryEntry: (id: string, grade: string) =>
    ipcRenderer.invoke("review-history-entry", id, grade),
  deleteHistoryEntry: (id: string) =>
    ipcRenderer.invoke("delete-history-entry", id),
  clearHistory: () => ipcRenderer.invoke("clear-history"),
  exportHistory: (format: string) => ipcRenderer.invoke("export-history", format),
  generateCoaching: (code: string) =>
    ipcRenderer.invoke("generate-coaching", code),
  stressTestSolution: (code: string) =>
    ipcRenderer.invoke("stress-test-solution", code),
  generateApproaches: (code: string) =>
    ipcRenderer.invoke("generate-approaches", code),
  askFollowUp: (payload: {
    code: string
    question: string
    history: { question: string; answer: string }[]
  }) => ipcRenderer.invoke("ask-follow-up", payload),
  startMockInterview: (difficulty: string, topic: string, avoidTitles: string[]) =>
    ipcRenderer.invoke("mock-interview-start", difficulty, topic, avoidTitles),
  replyInMockInterview: (payload: unknown) =>
    ipcRenderer.invoke("mock-interview-reply", payload),
  scoreMockInterview: (payload: unknown) =>
    ipcRenderer.invoke("mock-interview-score", payload),
  transcribeAudio: (audio: Uint8Array) => ipcRenderer.invoke("transcribe-audio", audio),
  solveQuestion: (question: string) => ipcRenderer.invoke("solve-question", question),
  checkApiKey: () => ipcRenderer.invoke("check-api-key"),
  validateApiKey: (apiKey: string, provider?: string, baseUrl?: string) =>
    ipcRenderer.invoke("validate-api-key", apiKey, provider, baseUrl),
  openExternal: (url: string) => 
    ipcRenderer.invoke("openExternal", url),
  onApiKeyInvalid: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on(PROCESSING_EVENTS.API_KEY_INVALID, subscription)
    return () => {
      ipcRenderer.removeListener(PROCESSING_EVENTS.API_KEY_INVALID, subscription)
    }
  },
  removeListener: (eventName: string, callback: (...args: unknown[]) => void) => {
    ipcRenderer.removeListener(eventName, callback)
  },
  onDeleteLastScreenshot: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on("delete-last-screenshot", subscription)
    return () => {
      ipcRenderer.removeListener("delete-last-screenshot", subscription)
    }
  },
  deleteLastScreenshot: () => ipcRenderer.invoke("delete-last-screenshot")
}

// Before exposing the API
console.log(
  "About to expose electronAPI with methods:",
  Object.keys(electronAPI)
)

// Expose the API
contextBridge.exposeInMainWorld("electronAPI", electronAPI)

console.log("electronAPI exposed to window")

// Add this focus restoration handler
ipcRenderer.on("restore-focus", () => {
  // Try to focus the active element if it exists
  const activeElement = document.activeElement as HTMLElement
  if (activeElement && typeof activeElement.focus === "function") {
    activeElement.focus()
  }
})

// Remove auth-callback handling - no longer needed
