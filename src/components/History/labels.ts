import { DAY_MS } from "../../../electron/history"
import type { Grade } from "../../../electron/history"

export const GRADE_LABELS: Record<Grade, string> = {
  again: "No",
  hard: "With effort",
  good: "Yes",
  easy: "Easily"
}

export function describeDue(dueAt: number, now: number): string {
  if (dueAt <= now) return "due now"
  const days = Math.round((dueAt - now) / DAY_MS)
  if (days < 1) return "later today"
  return days === 1 ? "tomorrow" : `in ${days} days`
}
