// CoachPanel.tsx
// Progressive hints and a talk-through script for the current problem.
import { useEffect, useRef, useState } from "react"
import type { Coaching } from "../../../electron/followUp"

const buttonClass =
  "text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"

const CoachPanel = ({
  code,
  autoLoad = false
}: {
  code: string
  autoLoad?: boolean
}) => {
  const [coaching, setCoaching] = useState<Coaching | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shownHints, setShownHints] = useState(1)
  const [showScript, setShowScript] = useState(false)
  const started = useRef(false)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await window.electronAPI.generateCoaching(code)
      if (result.success) {
        setCoaching(result.data)
      } else {
        setError(result.error)
      }
    } catch {
      setError("Could not get hints. Try again.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (autoLoad && !started.current) {
      started.current = true
      load()
    }
  }, [autoLoad])

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-medium text-white tracking-wide">
          Coach
        </h2>
        {!coaching && (
          <button type="button" onClick={load} disabled={loading} className={buttonClass}>
            {loading ? "Writing hints..." : error ? "Try again" : "Get hints"}
          </button>
        )}
      </div>
      {error && (
        <p className="text-xs text-red-400" role="alert">
          {error}
        </p>
      )}
      {coaching && (
        <div className="space-y-2 text-[13px] leading-[1.4] text-gray-100">
          <ol className="space-y-1 list-decimal list-inside">
            {coaching.hints.slice(0, shownHints).map((hint, index) => (
              <li key={index}>{hint}</li>
            ))}
          </ol>
          <div className="flex gap-2">
            {shownHints < coaching.hints.length && (
              <button
                type="button"
                onClick={() => setShownHints(shownHints + 1)}
                className={buttonClass}
              >
                Next hint ({shownHints}/{coaching.hints.length})
              </button>
            )}
            {coaching.talk_through.length > 0 && (
              <button
                type="button"
                onClick={() => setShowScript(!showScript)}
                className={buttonClass}
              >
                {showScript ? "Hide talk-through" : "Show talk-through"}
              </button>
            )}
          </div>
          {showScript && (
            <ol className="space-y-1 list-decimal list-inside rounded bg-white/5 border border-white/10 p-2">
              {coaching.talk_through.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}

export default CoachPanel
