/// <reference types="vite/client" />

import { ToastMessage } from "./components/ui/toast"

interface ImportMetaEnv {
  readonly NODE_ENV: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

interface ElectronAPI {
  updateContentDimensions: (dimensions: {
    width: number
    height: number
  }) => Promise<void>
  clearStore: () => Promise<{ success: boolean; error?: string }>
  getScreenshots: () => Promise<{
    success: boolean
    previews?: Array<{ path: string; preview: string }> | null
    error?: string
  }>
  deleteScreenshot: (
    path: string
  ) => Promise<{ success: boolean; error?: string }>
  onScreenshotTaken: (
    callback: (data: { path: string; preview: string }) => void
  ) => () => void
  onResetView: (callback: () => void) => () => void
  onSolutionStart: (callback: () => void) => () => void
  onSolutionStream: (
    callback: (data: { code: string }) => void
  ) => () => void
  onDebugStart: (callback: () => void) => () => void
  getHistory: () => Promise<import("../electron/history").HistoryEntry[]>
  gradeCurrentProblem: (grade: import("../electron/history").Grade) => Promise<
    | { success: true; data: import("../electron/history").HistoryEntry }
    | { success: false; error: string }
  >
  reviewHistoryEntry: (
    id: string,
    grade: import("../electron/history").Grade
  ) => Promise<
    | { success: true; data: import("../electron/history").HistoryEntry }
    | { success: false; error: string }
  >
  deleteHistoryEntry: (id: string) => Promise<{ success: boolean; error?: string }>
  clearHistory: () => Promise<{ success: boolean; error?: string }>
  generateCoaching: (code: string) => Promise<
    | { success: true; data: { hints: string[]; talk_through: string[] } }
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
  askFollowUp: (payload: {
    code: string
    question: string
    history: { question: string; answer: string }[]
  }) => Promise<
    { success: true; data: string } | { success: false; error: string }
  >
  onDebugSuccess: (callback: (data: any) => void) => () => void
  onSolutionError: (callback: (error: string) => void) => () => void
  onProcessingNoScreenshots: (callback: () => void) => () => void
  onProblemExtracted: (callback: (data: any) => void) => () => void
  onSolutionSuccess: (callback: (data: any) => void) => () => void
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
  // Add update-related methods
  startUpdate: () => Promise<{ success: boolean; error?: string }>
  installUpdate: () => void
  onUpdateAvailable: (callback: (info: any) => void) => () => void
  onUpdateDownloaded: (callback: (info: any) => void) => () => void
}

interface Window {
  electronAPI: ElectronAPI
  electron: {
    ipcRenderer: {
      on(channel: string, func: (...args: any[]) => void): void
      removeListener(channel: string, func: (...args: any[]) => void): void
    }
  }
  __LANGUAGE__: string
  __IS_INITIALIZED__: boolean
}
