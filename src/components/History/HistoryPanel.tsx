// HistoryPanel.tsx
// Saved problems: what is due for review, the weakest topics, and each stored solution.
import { useEffect, useState } from "react"
import { SyntaxHighlighter, dracula } from "../shared/CodeHighlighter"
import { GRADES, dueEntries, topicStats } from "../../../electron/history"
import type { Grade, HistoryEntry } from "../../../electron/history"
import type { ExportFormat } from "../../../electron/historyExport"
import { GRADE_LABELS, describeDue } from "./labels"

const buttonClass =
  "text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"
const PAGE_SIZE = 20
const MAX_TIMEOUT_MS = 2 ** 31 - 1

const HistoryPanel = () => {
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [now, setNow] = useState(Date.now)
  const [open, setOpen] = useState(false)
  const [confirmingDeleteAll, setConfirmingDeleteAll] = useState(false)
  const [openEntry, setOpenEntry] = useState<string | null>(null)
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [error, setError] = useState<string | null>(null)
  const [exported, setExported] = useState<string | null>(null)

  const exportTo = async (format: ExportFormat) => {
    setError(null)
    setExported(null)
    try {
      const result = await window.electronAPI.exportHistory(format)
      if (!result.success) setError(result.error || "Could not export your history.")
      else if (result.filePath) {
        setExported(
          `Saved ${result.count} problem${result.count === 1 ? "" : "s"} to ${result.filePath}` +
            (format === "anki" ? ". In Anki, use File > Import to add them as cards." : ".")
        )
      }
    } catch {
      setError("Could not export your history.")
    }
  }

  const load = async () => {
    try {
      const loaded = await window.electronAPI.getHistory()
      setNow(Date.now())
      setEntries(Array.isArray(loaded) ? loaded : [])
    } catch {
      setEntries([])
    }
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    if (entries.length === 0) setConfirmingDeleteAll(false)
  }, [entries.length])

  useEffect(() => {
    const nextDueAt = entries.reduce(
      (next, entry) => entry.dueAt > now ? Math.min(next, entry.dueAt) : next,
      Infinity
    )
    if (nextDueAt === Infinity) return

    const delay = Math.max(0, Math.min(nextDueAt - Date.now(), MAX_TIMEOUT_MS))
    const timer = window.setTimeout(() => setNow(Date.now()), delay)
    return () => window.clearTimeout(timer)
  }, [entries, now])

  const run = async (action: () => Promise<{ success: boolean; error?: string }>) => {
    setError(null)
    try {
      const result = await action()
      if (!result.success) setError(result.error || "Could not update your history.")
    } catch {
      setError("Could not update your history.")
    }
    await load()
  }

  const due = dueEntries(entries, now)
  const dueIds = new Set(due.map((entry) => entry.id))
  const ordered = [...due, ...entries.filter((entry) => !dueIds.has(entry.id))]
  const weakTopics = topicStats(entries)
    .filter((stat) => stat.struggles > 0)
    .slice(0, 3)

  if (entries.length === 0) return null

  return (
    <div className="mt-3 space-y-2 text-[13px] leading-[1.4] text-gray-100">
      <button
        type="button"
        onClick={() => {
          if (!open) load()
          else setConfirmingDeleteAll(false)
          setOpen(!open)
        }}
        className={buttonClass}
      >
        {open ? "Hide history" : `History (${due.length} due of ${entries.length})`}
      </button>
      {open && (
        <div className="rounded-md bg-black/60 p-3 space-y-2">
          {weakTopics.length > 0 && (
            <p>
              <strong className="text-white">Weakest topics:</strong>{" "}
              {weakTopics
                .map((stat) => `${stat.topic} (${stat.struggles} of ${stat.reviews} reviews missed)`)
                .join(", ")}
            </p>
          )}
          {error && (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          )}
          <div className="max-h-96 overflow-y-auto space-y-2">
            {ordered.slice(0, visible).map((entry) => (
              <div key={entry.id} className="rounded bg-white/5 border border-white/10 p-2 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-white">{entry.title}</p>
                  <span className="text-xs text-white/60 shrink-0">
                    {describeDue(entry.dueAt, now)}
                  </span>
                </div>
                <p className="text-xs text-white/60">{entry.topics.join(", ")}</p>
                {openEntry === entry.id && (
                  <>
                    <p className="whitespace-pre-wrap">{entry.problem_statement}</p>
                    {(
                      [
                        ["Constraints", entry.constraints],
                        ["Example input", entry.example_input],
                        ["Example output", entry.example_output]
                      ] as const
                    ).map(
                      ([label, value]) =>
                        value && (
                          <p key={label} className="whitespace-pre-wrap">
                            <strong className="text-white">{label}:</strong> {value}
                          </p>
                        )
                    )}
                    <SyntaxHighlighter
                      language={entry.language === "golang" ? "go" : entry.language}
                      style={dracula}
                      customStyle={{
                        margin: 0,
                        padding: "0.75rem",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-all",
                        backgroundColor: "rgba(22, 27, 34, 0.5)"
                      }}
                      wrapLongLines={true}
                    >
                      {entry.code}
                    </SyntaxHighlighter>
                  </>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOpenEntry(openEntry === entry.id ? null : entry.id)}
                    className={buttonClass}
                  >
                    {openEntry === entry.id ? "Hide solution" : "Show solution"}
                  </button>
                  <span className="text-xs text-white/60">Solved it yourself?</span>
                  {GRADES.map((grade: Grade) => (
                    <button
                      key={grade}
                      type="button"
                      onClick={() =>
                        run(() => window.electronAPI.reviewHistoryEntry(entry.id, grade))
                      }
                      className={buttonClass}
                    >
                      {GRADE_LABELS[grade]}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => run(() => window.electronAPI.deleteHistoryEntry(entry.id))}
                    className={buttonClass}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
          {ordered.length > visible && (
            <button
              type="button"
              onClick={() => setVisible(visible + PAGE_SIZE)}
              className={`${buttonClass} mr-2`}
            >
              Show more ({ordered.length - visible} hidden)
            </button>
          )}
          <button type="button" onClick={() => exportTo("markdown")} className={`${buttonClass} mr-2`}>
            Export as Markdown
          </button>
          <button type="button" onClick={() => exportTo("anki")} className={`${buttonClass} mr-2`}>
            Export for Anki
          </button>
          <button
            type="button"
            onClick={() => setConfirmingDeleteAll(!confirmingDeleteAll)}
            className={`${buttonClass} min-w-28${confirmingDeleteAll ? " mr-2" : ""}`}
          >
            {confirmingDeleteAll ? "Cancel" : "Delete all history"}
          </button>
          {confirmingDeleteAll && (
            <button
              type="button"
              onClick={() => {
                setConfirmingDeleteAll(false)
                run(() => window.electronAPI.clearHistory())
              }}
              className={buttonClass}
            >
              Confirm delete all
            </button>
          )}
          {exported && <p className="text-gray-300 break-all">{exported}</p>}
        </div>
      )}
    </div>
  )
}

export default HistoryPanel
