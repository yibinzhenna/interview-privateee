// HistoryStore.ts
// Keeps solved problems in a JSON file in the app's user-data folder. Nothing leaves this computer.
import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import {
  createEntry,
  parseHistory,
  problemId,
  scheduleReview,
  upsertEntry
} from "./history"
import type { Grade, HistoryEntry } from "./history"
import type { ProblemInfo } from "./openaiRequestBuilder"

export class HistoryStore {
  private filePath: string

  constructor() {
    let dir: string
    try {
      dir = app.getPath("userData")
    } catch {
      dir = process.cwd()
    }
    this.filePath = path.join(dir, "history.json")
  }

  public list(): HistoryEntry[] {
    try {
      return parseHistory(fs.readFileSync(this.filePath, "utf8"))
    } catch {
      return []
    }
  }

  private write(entries: HistoryEntry[]): void {
    const temporary = `${this.filePath}.tmp`
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    fs.writeFileSync(temporary, JSON.stringify(entries))
    fs.renameSync(temporary, this.filePath)
  }

  public save(
    problemInfo: ProblemInfo,
    language: string,
    code: string,
    failedExamples = false,
    topics?: string[]
  ): void {
    const entry = createEntry(problemInfo, language, code, Date.now(), topics)
    if (entry) this.write(upsertEntry(this.list(), entry, failedExamples))
  }

  public review(id: string, grade: Grade): HistoryEntry | null {
    const entries = this.list()
    const index = entries.findIndex((entry) => entry.id === id)
    if (index === -1) return null
    entries[index] = scheduleReview(entries[index], grade, Date.now())
    this.write(entries)
    return entries[index]
  }

  public reviewProblem(problemStatement: string, grade: Grade): HistoryEntry | null {
    return this.review(problemId(problemStatement), grade)
  }

  public remove(id: string): void {
    this.write(this.list().filter((entry) => entry.id !== id))
  }

  public clear(): void {
    fs.rmSync(this.filePath, { force: true })
  }
}

export const historyStore = new HistoryStore()
