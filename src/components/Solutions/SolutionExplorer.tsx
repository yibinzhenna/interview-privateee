// SolutionExplorer.tsx
// Compare approaches and ask follow-up questions about the finished solution.
import React, { useEffect, useState } from "react"
import { SyntaxHighlighter, dracula } from "../shared/CodeHighlighter"
import { splitAnswer } from "../../../electron/followUp"
import type { Approach, FollowUpTurn } from "../../../electron/followUp"

const codeStyle = {
  maxWidth: "100%",
  margin: 0,
  padding: "0.75rem",
  whiteSpace: "pre-wrap" as const,
  wordBreak: "break-all" as const,
  backgroundColor: "rgba(22, 27, 34, 0.5)"
}

const CodeBlock = ({ code, language }: { code: string; language: string }) => (
  <SyntaxHighlighter
    language={language === "golang" ? "go" : language}
    style={dracula}
    customStyle={codeStyle}
    wrapLongLines={true}
  >
    {code}
  </SyntaxHighlighter>
)

const SolutionExplorer = ({
  code,
  currentLanguage,
  showApproaches = true
}: {
  code: string
  currentLanguage: string
  showApproaches?: boolean
}) => {
  const [approaches, setApproaches] = useState<Approach[] | null>(null)
  const [approachesLoading, setApproachesLoading] = useState(false)
  const [approachesError, setApproachesError] = useState<string | null>(null)
  const [openApproach, setOpenApproach] = useState<number | null>(null)

  type StressResponse = Awaited<ReturnType<typeof window.electronAPI.stressTestSolution>>
  const [stress, setStress] = useState<Extract<StressResponse, { success: true }>["data"] | null>(null)
  const [stressLoading, setStressLoading] = useState(false)
  const [stressError, setStressError] = useState<string | null>(null)

  const [turns, setTurns] = useState<FollowUpTurn[]>([])
  const [question, setQuestion] = useState("")
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState<string | null>(null)

  const loadApproaches = async () => {
    setApproachesLoading(true)
    setApproachesError(null)
    try {
      const result = await window.electronAPI.generateApproaches(code)
      if (result.success) {
        setApproaches(result.data)
      } else {
        setApproachesError(result.error)
      }
    } catch {
      setApproachesError("Could not compare approaches. Try again.")
    } finally {
      setApproachesLoading(false)
    }
  }

  const [unsandboxed, setUnsandboxed] = useState(false)
  useEffect(() => {
    window.electronAPI
      .getSandbox()
      .then((kind) => setUnsandboxed(kind === "none"))
      .catch(() => undefined)
  }, [])

  const runStressTest = async () => {
    setStressLoading(true)
    setStressError(null)
    try {
      const result = await window.electronAPI.stressTestSolution(code)
      if (result.success) {
        setStress(result.data)
      } else {
        setStressError(result.error)
      }
    } catch {
      setStressError("Could not run the stress test. Try again.")
    } finally {
      setStressLoading(false)
    }
  }

  const ask = async (event: React.FormEvent) => {
    event.preventDefault()
    const asked = question.trim()
    if (!asked || asking) return
    setAsking(true)
    setAskError(null)
    try {
      const result = await window.electronAPI.askFollowUp({
        code,
        question: asked,
        history: turns
      })
      if (result.success) {
        setTurns((previous) => [...previous, { question: asked, answer: result.data }])
        // Keep a new draft typed while waiting for the answer.
        setQuestion((current) => (current.trim() === asked ? "" : current))
      } else {
        setAskError(result.error)
      }
    } catch {
      setAskError("Could not get an answer. Try again.")
    } finally {
      setAsking(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className={showApproaches ? "space-y-2" : "hidden"}>
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-medium text-white tracking-wide">
            Stress test
          </h2>
          <button
            type="button"
            onClick={runStressTest}
            disabled={stressLoading}
            className="text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"
          >
            {stressLoading ? "Testing..." : stress ? "Run again" : "Try random inputs"}
          </button>
        </div>
        {!stress && !stressError && (
          <p className="text-xs text-white/60">
            Compares this solution with a brute-force version on random small
            inputs, to catch bugs the examples miss. Uses one or two model calls.
            {unsandboxed &&
              " The test is model-written code and runs on this computer without a sandbox."}
          </p>
        )}
        {stressError && (
          <p className="text-xs text-red-400" role="alert">
            {stressError}
          </p>
        )}
        {stress && (
          <div className="rounded bg-white/5 border border-white/10 p-2 space-y-1 text-[13px] leading-[1.4] text-gray-100">
            {stress.status === "passed" && (
              <p className="text-green-400">
                Matched a brute-force version on {stress.cases} random inputs.
              </p>
            )}
            {stress.status === "failed" && stress.counterexample && (
              <>
                <p className="text-red-400">
                  Disagrees with a brute-force version on this input:
                </p>
                <p className="font-mono text-xs break-all">
                  <strong>Input:</strong> {stress.counterexample.input}
                </p>
                <p className="font-mono text-xs break-all">
                  <strong>Brute force:</strong> {stress.counterexample.expected}
                </p>
                <p className="font-mono text-xs break-all">
                  <strong>This solution:</strong> {stress.counterexample.actual}
                </p>
                {stress.fixedCode ? (
                  <>
                    <p>A corrected version that matches on every random input:</p>
                    <CodeBlock code={stress.fixedCode} language={currentLanguage} />
                  </>
                ) : (
                  <p className="text-xs text-white/60">
                    The brute-force version is model-written too, so check which
                    of the two is right.
                  </p>
                )}
              </>
            )}
            {(stress.status === "error" || stress.status === "unsupported") && (
              <p className="text-yellow-400">
                {stress.message || "The stress test could not run."}
              </p>
            )}
            {stress.sandboxed === false && stress.status !== "unsupported" && (
              <p className="text-xs opacity-60">Ran without a sandbox on this computer.</p>
            )}
          </div>
        )}
      </div>

      <div className={showApproaches ? "space-y-2" : "hidden"}>
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-medium text-white tracking-wide">
            Other approaches
          </h2>
          {!approaches && (
            <button
              type="button"
              onClick={loadApproaches}
              disabled={approachesLoading}
              className="text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"
            >
              {approachesLoading ? "Comparing..." : "Compare approaches"}
            </button>
          )}
        </div>
        {approachesError && (
          <p className="text-xs text-red-400" role="alert">
            {approachesError}
          </p>
        )}
        {approaches?.map((approach, index) => (
          <div
            key={index}
            className="rounded bg-white/5 border border-white/10 p-2 space-y-1 text-[13px] leading-[1.4] text-gray-100"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium text-white">
                {index + 1}. {approach.name}
              </p>
              <button
                type="button"
                onClick={() => setOpenApproach(openApproach === index ? null : index)}
                className="text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition shrink-0"
              >
                {openApproach === index ? "Hide code" : "Show code"}
              </button>
            </div>
            {approach.idea && <p>{approach.idea}</p>}
            {approach.time_complexity && (
              <p>
                <strong>Time:</strong> {approach.time_complexity}
              </p>
            )}
            {approach.space_complexity && (
              <p>
                <strong>Space:</strong> {approach.space_complexity}
              </p>
            )}
            {approach.tradeoffs && (
              <p>
                <strong>Trade-offs:</strong> {approach.tradeoffs}
              </p>
            )}
            {openApproach === index && (
              <CodeBlock code={approach.code} language={currentLanguage} />
            )}
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <h2 className="text-[13px] font-medium text-white tracking-wide">
          Ask a follow-up
        </h2>
        {turns.map((turn, index) => (
          <div key={index} className="space-y-1 text-[13px] leading-[1.4]">
            <p className="text-white font-medium">{turn.question}</p>
            {splitAnswer(turn.answer).map((part, partIndex) =>
              part.type === "code" ? (
                <CodeBlock
                  key={partIndex}
                  code={part.text}
                  language={part.language || currentLanguage}
                />
              ) : (
                <p key={partIndex} className="text-gray-100 whitespace-pre-wrap">
                  {part.text}
                </p>
              )
            )}
          </div>
        ))}
        {askError && (
          <p className="text-xs text-red-400" role="alert">
            {askError}
          </p>
        )}
        <form onSubmit={ask} className="flex gap-2">
          <input
            type="text"
            aria-label="Follow-up question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Why this approach? What if n is 10^9?"
            maxLength={2000}
            className="flex-1 rounded bg-black/50 border border-white/10 px-2 py-1 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/30"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"
          >
            {asking ? "Thinking..." : "Ask"}
          </button>
        </form>
      </div>
    </div>
  )
}

export default SolutionExplorer
