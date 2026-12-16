// ipcHandlers.ts

import fs from "node:fs"
import { app, dialog, ipcMain, shell } from "electron"
import { IIpcHandlerDeps } from "./main"
import { configHelper } from "./ConfigHelper"
import { APIProvider, isValidProvider } from "./providers"
import { historyStore } from "./HistoryStore"
import { isGrade } from "./history"
import { EXPORT_FILES, exportHistory, isExportFormat } from "./historyExport"
import { detectSandbox } from "./sandbox"

export function initializeIpcHandlers(deps: IIpcHandlerDeps): void {
  console.log("Initializing IPC handlers")

  ipcMain.handle("get-sandbox", () => detectSandbox())

  // Configuration handlers
  ipcMain.handle("get-config", () => {
    const config = configHelper.loadConfig();
    const resolved = configHelper.getResolvedApiKey(config.apiProvider);
    return {
      ...config,
      apiKeySource: resolved.source,
      envApiKeys: configHelper.getEnvKeyStatus()
    };
  })

  ipcMain.handle("update-config", (_event, updates) => {
    try {
      configHelper.updateConfig(updates);
      return { success: true };
    } catch (error) {
      console.error("Error saving config:", error);
      const reason = error instanceof Error ? error.message : String(error);
      return { success: false, error: `Could not write your settings to disk (${reason}).` };
    }
  })

  ipcMain.handle("check-api-key", () => {
    return configHelper.hasApiKey();
  })
  
  ipcMain.handle("validate-api-key", async (_event, apiKey: string, provider?: APIProvider, baseUrl?: string) => {
    const targetProvider = provider && isValidProvider(provider) ? provider : undefined;
    return configHelper.testApiKey(
      apiKey,
      targetProvider,
      typeof baseUrl === "string" ? baseUrl : undefined
    );
  })

  // Screenshot queue handlers
  ipcMain.handle("get-screenshot-queue", () => {
    return deps.getScreenshotQueue()
  })

  ipcMain.handle("get-extra-screenshot-queue", () => {
    return deps.getExtraScreenshotQueue()
  })

  ipcMain.handle("delete-screenshot", async (event, path: string) => {
    return deps.deleteScreenshot(path)
  })

  ipcMain.handle("get-image-preview", async (event, path: string) => {
    return deps.getImagePreview(path)
  })

  // Screenshot processing handlers
  ipcMain.handle("process-screenshots", async () => {
    // Check for API key before processing
    if (!configHelper.hasApiKey()) {
      const mainWindow = deps.getMainWindow();
      if (mainWindow) {
        mainWindow.webContents.send(deps.PROCESSING_EVENTS.API_KEY_INVALID);
      }
      return;
    }
    
    await deps.processingHelper?.processScreenshots()
  })

  ipcMain.on("window-control", (event, action: unknown) => {
    const window = deps.getMainWindow()
    if (!window || window.webContents !== event.sender) return

    switch (action) {
      case "minimize":
        window.minimize()
        break
      case "toggle-maximize":
        if (window.isMaximized()) window.unmaximize()
        else window.maximize()
        break
      case "close":
        app.quit()
        break
    }
  })

  ipcMain.handle("is-window-maximized", (event) => {
    const window = deps.getMainWindow()
    return window?.webContents === event.sender && window.isMaximized()
  })

  // Window dimension handlers
  ipcMain.handle(
    "update-content-dimensions",
    async (event, { width, height }: { width: number; height: number }) => {
      if (width && height) {
        deps.setWindowDimensions(width, height)
      }
    }
  )

  ipcMain.handle(
    "set-window-dimensions",
    (event, width: number, height: number) => {
      deps.setWindowDimensions(width, height)
    }
  )

  // Screenshot management handlers
  ipcMain.handle("get-screenshots", async () => {
    try {
      let previews = []
      const currentView = deps.getView()

      if (currentView === "queue") {
        const queue = deps.getScreenshotQueue()
        previews = await Promise.all(
          queue.map(async (path) => ({
            path,
            preview: await deps.getImagePreview(path)
          }))
        )
      } else {
        const extraQueue = deps.getExtraScreenshotQueue()
        previews = await Promise.all(
          extraQueue.map(async (path) => ({
            path,
            preview: await deps.getImagePreview(path)
          }))
        )
      }

      return previews
    } catch (error) {
      console.error("Error getting screenshots:", error)
      throw error
    }
  })

  // Screenshot trigger handlers
  ipcMain.handle("trigger-screenshot", async () => {
    const mainWindow = deps.getMainWindow()
    if (mainWindow) {
      try {
        const screenshotPath = await deps.takeScreenshot()
        const preview = await deps.getImagePreview(screenshotPath)
        mainWindow.webContents.send("screenshot-taken", {
          path: screenshotPath,
          preview
        })
        return { success: true }
      } catch (error) {
        console.error("Error triggering screenshot:", error)
        return { error: "Failed to trigger screenshot" }
      }
    }
    return { error: "No main window available" }
  })

  ipcMain.handle("take-screenshot", async () => {
    try {
      const screenshotPath = await deps.takeScreenshot()
      const preview = await deps.getImagePreview(screenshotPath)
      return { path: screenshotPath, preview }
    } catch (error) {
      console.error("Error taking screenshot:", error)
      return { error: "Failed to take screenshot" }
    }
  })

  // Auth-related handlers removed

  ipcMain.handle("open-external-url", (event, url: string) => {
    shell.openExternal(url)
  })
  
  // Open external URL handler
  ipcMain.handle("openLink", (event, url: string) => {
    try {
      console.log(`Opening external URL: ${url}`);
      shell.openExternal(url);
      return { success: true };
    } catch (error) {
      console.error(`Error opening URL ${url}:`, error);
      return { success: false, error: `Failed to open URL: ${error}` };
    }
  })

  // Settings portal handler
  ipcMain.handle("open-settings-portal", () => {
    const mainWindow = deps.getMainWindow();
    if (mainWindow) {
      mainWindow.webContents.send("show-settings-dialog");
      return { success: true };
    }
    return { success: false, error: "Main window not available" };
  })

  // Window management handlers
  ipcMain.handle("toggle-window", () => {
    try {
      deps.toggleMainWindow()
      return { success: true }
    } catch (error) {
      console.error("Error toggling window:", error)
      return { error: "Failed to toggle window" }
    }
  })

  ipcMain.handle("reset-queues", async () => {
    try {
      deps.clearQueues()
      return { success: true }
    } catch (error) {
      console.error("Error resetting queues:", error)
      return { error: "Failed to reset queues" }
    }
  })

  // Process screenshot handlers
  ipcMain.handle("trigger-process-screenshots", async () => {
    try {
      // Check for API key before processing
      if (!configHelper.hasApiKey()) {
        const mainWindow = deps.getMainWindow();
        if (mainWindow) {
          mainWindow.webContents.send(deps.PROCESSING_EVENTS.API_KEY_INVALID);
        }
        return { success: false, error: "API key required" };
      }
      
      await deps.processingHelper?.processScreenshots()
      return { success: true }
    } catch (error) {
      console.error("Error processing screenshots:", error)
      return { error: "Failed to process screenshots" }
    }
  })

  // Problem history handlers. The history is a local file; nothing is uploaded.
  const historyFailed = { success: false, error: "Could not update your history." }
  ipcMain.handle("get-history", () => historyStore.list())
  ipcMain.handle("grade-current-problem", (_event, grade: unknown) => {
    return deps.processingHelper?.gradeCurrentProblem(grade) ?? historyFailed
  })
  ipcMain.handle("review-history-entry", (_event, id: unknown, grade: unknown) => {
    try {
      const entry = typeof id === "string" && isGrade(grade) ? historyStore.review(id, grade) : null
      return entry ? { success: true, data: entry } : historyFailed
    } catch (error) {
      console.error("Could not save the review:", error)
      return historyFailed
    }
  })
  ipcMain.handle("delete-history-entry", (_event, id: unknown) => {
    try {
      if (typeof id === "string") historyStore.remove(id)
      return { success: true }
    } catch (error) {
      console.error("Could not delete the history entry:", error)
      return historyFailed
    }
  })
  // Writes the history to a file the user picks. Nothing is uploaded.
  ipcMain.handle("export-history", async (_event, format: unknown) => {
    const exportFailed = { success: false, error: "Could not export your history." }
    if (!isExportFormat(format)) return exportFailed
    try {
      const file = EXPORT_FILES[format]
      const options = {
        title: "Export history",
        defaultPath: file.name,
        filters: [{ name: file.label, extensions: [file.extension] }]
      }
      const mainWindow = deps.getMainWindow()
      const { canceled, filePath } = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options)
      if (canceled || !filePath) return { success: true, canceled: true }
      const entries = historyStore.list()
      fs.writeFileSync(filePath, exportHistory(format, entries, Date.now()))
      return { success: true, filePath, count: entries.length }
    } catch (error) {
      console.error("Could not export the history:", error)
      return exportFailed
    }
  })
  ipcMain.handle("clear-history", () => {
    try {
      historyStore.clear()
      return { success: true }
    } catch (error) {
      console.error("Could not clear the history:", error)
      return historyFailed
    }
  })

  // Solution exploration handlers
  const notReady = { success: false, error: "The app is still starting. Try again." }
  ipcMain.handle("generate-approaches", async (_event, code: string) => {
    return (await deps.processingHelper?.generateApproaches(code)) ?? notReady
  })

  ipcMain.handle("stress-test-solution", async (_event, code: string) => {
    return (await deps.processingHelper?.stressTestSolution(code)) ?? notReady
  })

  ipcMain.handle("generate-coaching", async (_event, code: string) => {
    return (await deps.processingHelper?.generateCoaching(code)) ?? notReady
  })

  ipcMain.handle(
    "ask-follow-up",
    async (
      _event,
      payload: {
        code: string
        question: string
        history: { question: string; answer: string }[]
      }
    ) => {
      return (
        (await deps.processingHelper?.askFollowUp(
          payload?.code,
          payload?.question,
          payload?.history
        )) ?? notReady
      )
    }
  )

  ipcMain.handle(
    "mock-interview-start",
    async (_event, difficulty: unknown, topic: unknown, avoidTitles: unknown) => {
      return (
        (await deps.processingHelper?.startMockInterview(difficulty, topic, avoidTitles)) ??
        notReady
      )
    }
  )

  ipcMain.handle(
    "mock-interview-reply",
    async (_event, payload: { problem?: unknown; turns?: unknown; minutesLeft?: unknown }) => {
      return (
        (await deps.processingHelper?.replyInMockInterview(
          payload?.problem,
          payload?.turns,
          payload?.minutesLeft
        )) ?? notReady
      )
    }
  )

  ipcMain.handle(
    "mock-interview-score",
    async (
      _event,
      payload: {
        problem?: unknown
        turns?: unknown
        minutesUsed?: unknown
        minutesAllowed?: unknown
      }
    ) => {
      return (
        (await deps.processingHelper?.scoreMockInterview(
          payload?.problem,
          payload?.turns,
          payload?.minutesUsed,
          payload?.minutesAllowed
        )) ?? notReady
      )
    }
  )

  ipcMain.on("mock-interview-cancel", (event) => {
    if (deps.getMainWindow()?.webContents !== event.sender) return
    deps.processingHelper?.cancelMockInterview()
  })

  ipcMain.handle("transcribe-audio", async (_event, audio: unknown) => {
    return (await deps.processingHelper?.transcribeAudio(audio)) ?? notReady
  })

  ipcMain.handle("solve-question", async (_event, question: unknown) => {
    return (await deps.processingHelper?.solveQuestion(question)) ?? notReady
  })

  // Reset handlers
  ipcMain.handle("trigger-reset", () => {
    try {
      // First cancel any ongoing requests
      deps.processingHelper?.cancelOngoingRequests()

      // Clear all queues immediately
      deps.clearQueues()

      // Reset view to queue
      deps.setView("queue")

      // Get main window and send reset events
      const mainWindow = deps.getMainWindow()
      if (mainWindow && !mainWindow.isDestroyed()) {
        // Send reset events in sequence
        mainWindow.webContents.send("reset-view")
        mainWindow.webContents.send("reset")
      }

      return { success: true }
    } catch (error) {
      console.error("Error triggering reset:", error)
      return { error: "Failed to trigger reset" }
    }
  })

  // Window movement handlers
  ipcMain.handle("trigger-move-left", () => {
    try {
      deps.moveWindowLeft()
      return { success: true }
    } catch (error) {
      console.error("Error moving window left:", error)
      return { error: "Failed to move window left" }
    }
  })

  ipcMain.handle("trigger-move-right", () => {
    try {
      deps.moveWindowRight()
      return { success: true }
    } catch (error) {
      console.error("Error moving window right:", error)
      return { error: "Failed to move window right" }
    }
  })

  ipcMain.handle("trigger-move-up", () => {
    try {
      deps.moveWindowUp()
      return { success: true }
    } catch (error) {
      console.error("Error moving window up:", error)
      return { error: "Failed to move window up" }
    }
  })

  ipcMain.handle("trigger-move-down", () => {
    try {
      deps.moveWindowDown()
      return { success: true }
    } catch (error) {
      console.error("Error moving window down:", error)
      return { error: "Failed to move window down" }
    }
  })
  
  // Delete last screenshot handler
  ipcMain.handle("delete-last-screenshot", async () => {
    try {
      const queue = deps.getView() === "queue" 
        ? deps.getScreenshotQueue() 
        : deps.getExtraScreenshotQueue()
      
      if (queue.length === 0) {
        return { success: false, error: "No screenshots to delete" }
      }
      
      // Get the last screenshot in the queue
      const lastScreenshot = queue[queue.length - 1]
      
      // Delete it
      const result = await deps.deleteScreenshot(lastScreenshot)
      
      // Notify the renderer about the change
      const mainWindow = deps.getMainWindow()
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("screenshot-deleted", { path: lastScreenshot })
      }
      
      return result
    } catch (error) {
      console.error("Error deleting last screenshot:", error)
      return { success: false, error: "Failed to delete last screenshot" }
    }
  })
}
