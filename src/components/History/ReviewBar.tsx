// ReviewBar.tsx
// Lets the user grade how well they could solve the current problem, which schedules its next review.
import { useState } from "react"
import { GRADES } from "../../../electron/history"
import type { Grade } from "../../../electron/history"
import { GRADE_LABELS, describeDue } from "./labels"

const ReviewBar = () => {
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const grade = async (value: Grade) => {
    setSaving(true)
    try {
      const result = await window.electronAPI.gradeCurrentProblem(value)
      setMessage(
        result.success
          ? `Saved. Next review ${describeDue(result.data.dueAt, Date.now())}.`
          : result.error
      )
    } catch {
      setMessage("Could not save the review.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-1">
      <h2 className="text-[13px] font-medium text-white tracking-wide">
        Could you have solved this yourself?
      </h2>
      <div className="flex items-center gap-2">
        {GRADES.map((value) => (
          <button
            key={value}
            type="button"
            disabled={saving}
            onClick={() => grade(value)}
            className="text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"
          >
            {GRADE_LABELS[value]}
          </button>
        ))}
        {message && <span className="text-xs text-white/70">{message}</span>}
      </div>
    </div>
  )
}

export default ReviewBar
