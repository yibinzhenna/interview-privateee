// MockInterviewPanel.tsx
// A timed practice interview: the model sets a problem, answers as the interviewer,
// and writes a scorecard at the end. The session lives in this component only.
import { useEffect, useRef, useState } from "react"
import {
  DIFFICULTIES,
  MAX_TURN_LENGTH,
  SCORE_AREAS,
  elapsedSeconds,
  formatClock
} from "../../../electron/mockInterview"
import type {
  Difficulty,
  MockProblem,
  MockTurn,
  ScoreArea,
  Scorecard
} from "../../../electron/mockInterview"

const buttonClass =
  "text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"
const inputClass =
  "rounded bg-black/50 border border-white/10 px-2 py-1 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/30"

const AREA_LABELS: Record<ScoreArea, string> = {
  problem_solving: "Problem solving",
  correctness: "Correctness",
  complexity: "Complexity analysis",
  communication: "Communication"
}

// Problems already set since the app started, so the next one is different.
// Kept outside the component, which is remounted when the user returns from a solution.
const seenTitles: string[] = []

interface Session {
  problem: MockProblem
  minutes: number
  startedAt: number
}

const MockInterviewPanel = () => {
  const [open, setOpen] = useState(false)
  const [difficulty, setDifficulty] = useState<Difficulty>("medium")
  const [topic, setTopic] = useState("")
  const [session, setSession] = useState<Session | null>(null)
  const [turns, setTurns] = useState<MockTurn[]>([])
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState<"starting" | "replying" | "scoring" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scorecard, setScorecard] = useState<Scorecard | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [finishedElapsed, setFinishedElapsed] = useState<number | null>(null)
  // Bumped when a session ends, so a reply that arrives afterwards is dropped.
  const sessionId = useRef(0)

  const running = session !== null && scorecard === null && finishedElapsed === null
  const draftText = draft.trim()
  const canFinish = draftText !== "" || turns.some((turn) => turn.role === "candidate")
  useEffect(() => {
    if (!running || !session) return
    const tick = () => setElapsed(elapsedSeconds(session.startedAt, Date.now()))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [running, session])

  const call = async <T,>(
    kind: NonNullable<typeof busy>,
    request: () => Promise<{ success: true; data: T } | { success: false; error: string }>,
    onData: (data: T) => void,
    onFail?: () => void
  ) => {
    const id = sessionId.current
    setBusy(kind)
    setError(null)
    try {
      const result = await request()
      if (id !== sessionId.current) return
      if (result.success) onData(result.data)
      else {
        setError(result.error)
        onFail?.()
      }
    } catch {
      if (id === sessionId.current) {
        setError("The request failed. Try again.")
        onFail?.()
      }
    } finally {
      if (id === sessionId.current) setBusy(null)
    }
  }

  const start = () =>
    call(
      "starting",
      () => window.electronAPI.startMockInterview(difficulty, topic, seenTitles),
      ({ problem, minutes }) => {
        seenTitles.push(problem.title)
        setSession({ problem, minutes, startedAt: Date.now() })
        setTurns([])
        setDraft("")
        setScorecard(null)
        setElapsed(0)
        setFinishedElapsed(null)
      }
    )

  const send = (event: React.FormEvent) => {
    event.preventDefault()
    if (!session || !draftText || busy) return
    const next: MockTurn[] = [...turns, { role: "candidate", text: draftText }]
    void call(
      "replying",
      () =>
        window.electronAPI.replyInMockInterview({
          problem: session.problem,
          turns: next,
          minutesLeft: session.minutes - elapsed / 60
        }),
      (reply) => {
        setTurns([...next, { role: "interviewer", text: reply }])
        setDraft("")
      }
    )
  }

  const finish = () => {
    if (!session || busy || !canFinish) return
    const finishedAt = Date.now()
    const used = elapsedSeconds(session.startedAt, finishedAt)
    const finalTurns: MockTurn[] = draftText
      ? [...turns, { role: "candidate", text: draftText }]
      : turns
    setFinishedElapsed(used)
    void call(
      "scoring",
      () =>
        window.electronAPI.scoreMockInterview({
          problem: session.problem,
          turns: finalTurns,
          minutesUsed: used / 60,
          minutesAllowed: session.minutes
        }),
      (result) => {
        setTurns(finalTurns)
        setDraft("")
        setScorecard(result)
      },
      () => {
        const pausedMs = Math.max(0, Date.now() - finishedAt)
        setSession((current) =>
          current ? { ...current, startedAt: current.startedAt + pausedMs } : current
        )
        setFinishedElapsed(null)
      }
    )
  }

  const leave = () => {
    sessionId.current += 1
    if (busy !== null) window.electronAPI.cancelMockInterview()
    setSession(null)
    setTurns([])
    setDraft("")
    setScorecard(null)
    setElapsed(0)
    setFinishedElapsed(null)
    setBusy(null)
    setError(null)
  }

  const displayElapsed = finishedElapsed ?? elapsed
  const remaining = session ? session.minutes * 60 - displayElapsed : 0

  return (
    <div className="mt-3 space-y-2 max-w-[600px] text-[13px] leading-[1.4] text-gray-100">
      <button type="button" onClick={() => setOpen(!open)} className={buttonClass}>
        {open ? "Hide mock interview" : "Mock interview"}
      </button>
      {open && !session && (
        <div className="space-y-2">
          <p className="text-xs text-white/60">
            The model sets a problem and plays the interviewer while a timer runs. Type your
            questions, your approach, and your code; you get a scorecard at the end.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="mock-difficulty" className="text-xs text-white/80">
              Difficulty
            </label>
            <select
              id="mock-difficulty"
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value as Difficulty)}
              className={inputClass}
            >
              {DIFFICULTIES.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
            <input
              aria-label="Topic (optional)"
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="Topic (optional), e.g. graphs"
              maxLength={80}
              className={inputClass}
            />
            <button type="button" onClick={start} disabled={busy !== null} className={buttonClass}>
              {busy === "starting" ? "Choosing a problem..." : "Start interview"}
            </button>
            {busy === "starting" && (
              <button type="button" onClick={leave} className={buttonClass}>
                Abandon
              </button>
            )}
          </div>
        </div>
      )}
      {open && session && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-white">{session.problem.title}</span>
            <span
              role="timer"
              className={`text-xs ${remaining < 0 ? "text-red-400" : "text-white/70"}`}
            >
              {scorecard
                ? `Used ${formatClock(displayElapsed)} of ${session.minutes}:00`
                : remaining < 0
                ? `Over time by ${formatClock(-remaining)}`
                : `${formatClock(remaining)} left`}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-xs">{session.problem.statement}</p>
          {session.problem.constraints && (
            <p className="whitespace-pre-wrap text-xs text-white/70">
              {session.problem.constraints}
            </p>
          )}
          {session.problem.examples.map((example, index) => (
            <pre key={index} className="whitespace-pre-wrap rounded bg-black/40 p-2 text-xs">
              {example}
            </pre>
          ))}
          {turns.length > 0 && (
            <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
              {turns.map((turn, index) => (
                <div key={index} className="text-xs">
                  <span className="text-white/50">
                    {turn.role === "candidate" ? "You" : "Interviewer"}
                  </span>
                  <pre className="whitespace-pre-wrap font-sans">{turn.text}</pre>
                </div>
              ))}
            </div>
          )}
          {!scorecard && (
            <form onSubmit={send} className="space-y-2">
              <textarea
                aria-label="Message to the interviewer"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                readOnly={busy === "scoring" || busy === "replying"}
                placeholder="Ask a clarifying question, explain your approach, or paste your code."
                maxLength={MAX_TURN_LENGTH}
                rows={5}
                className={`${inputClass} w-full font-mono`}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy !== null || !draftText}
                  className={buttonClass}
                >
                  {busy === "replying" ? "Interviewer is replying..." : "Send"}
                </button>
                <button
                  type="button"
                  onClick={finish}
                  disabled={busy !== null || !canFinish}
                  className={buttonClass}
                >
                  {busy === "scoring" ? "Writing the scorecard..." : "Finish and get scorecard"}
                </button>
                <button type="button" onClick={leave} className={buttonClass}>
                  Abandon
                </button>
              </div>
            </form>
          )}
          {scorecard && (
            <div className="space-y-2 rounded border border-white/10 p-2 text-xs">
              <div className="font-medium text-white">
                Scorecard: <span className="capitalize">{scorecard.verdict}</span>
              </div>
              {scorecard.summary && <p>{scorecard.summary}</p>}
              <ul>
                {SCORE_AREAS.map((area) => (
                  <li key={area}>
                    {AREA_LABELS[area]}: {scorecard.scores[area]}/5
                  </li>
                ))}
              </ul>
              {scorecard.strengths.length > 0 && (
                <div>
                  <div className="text-white/60">What went well</div>
                  <ul className="list-disc pl-4">
                    {scorecard.strengths.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {scorecard.improvements.length > 0 && (
                <div>
                  <div className="text-white/60">What to do differently</div>
                  <ul className="list-disc pl-4">
                    {scorecard.improvements.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              <button type="button" onClick={leave} className={buttonClass}>
                New interview
              </button>
            </div>
          )}
        </div>
      )}
      {open && error && (
        <p className="text-xs text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default MockInterviewPanel
