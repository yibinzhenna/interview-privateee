// QuestionBox.tsx
// Type or dictate an interview question and solve it without taking a screenshot.
import { useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import {
  MAX_QUESTION_LENGTH,
  MAX_RECORDING_SECONDS,
  RECORDING_SAMPLE_RATE,
  encodeWav
} from "../../../electron/voice"

const buttonClass =
  "text-xs text-white bg-white/10 hover:bg-white/20 rounded px-2 py-1 transition disabled:opacity-50"

// Survives the switch to the solution view, so a failed solve does not lose the question.
let draft = ""

/** Decodes a recording and re-encodes it as 16 kHz mono WAV, which every transcriber accepts. */
async function toWav(recording: Blob): Promise<Uint8Array> {
  const context = new OfflineAudioContext(1, 1, RECORDING_SAMPLE_RATE)
  const decoded = await context.decodeAudioData(await recording.arrayBuffer())
  const length = Math.min(decoded.length, MAX_RECORDING_SECONDS * RECORDING_SAMPLE_RATE)
  const mono = new Float32Array(length)
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const data = decoded.getChannelData(channel)
    for (let i = 0; i < length; i++) mono[i] += data[i] / decoded.numberOfChannels
  }
  return encodeWav(mono, RECORDING_SAMPLE_RATE)
}

const QuestionBox = () => {
  const [question, setQuestionState] = useState(draft)
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState<"transcribing" | "solving" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const timeoutRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const startingRef = useRef(false)
  // Bumped by a reset, so a recording or transcript from before it is dropped.
  const sessionRef = useRef(0)

  const setQuestion = (value: string) => {
    draft = value
    setQuestionState(value)
  }

  const stopRecording = () => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
    timeoutRef.current = null
    if (recorderRef.current?.state === "recording") recorderRef.current.stop()
  }

  useEffect(() => {
    mountedRef.current = true
    const removeResetListener = window.electronAPI.onResetView(() => {
      sessionRef.current += 1
      stopRecording()
      setQuestion("")
      setError(null)
    })
    return () => {
      mountedRef.current = false
      removeResetListener()
      stopRecording()
    }
  }, [])

  const transcribe = async (chunks: Blob[], mimeType: string, session: number) => {
    setBusy("transcribing")
    try {
      const wav = await toWav(new Blob(chunks, { type: mimeType }))
      const result = await window.electronAPI.transcribeAudio(wav)
      if (!mountedRef.current || session !== sessionRef.current) return
      if (result.success) {
        // Dictation adds to what is already typed, so a question can be spoken in parts.
        setQuestion(
          [draft.trim(), result.data].filter(Boolean).join(" ").slice(0, MAX_QUESTION_LENGTH)
        )
      } else {
        setError(result.error)
      }
    } catch {
      if (mountedRef.current && session === sessionRef.current) {
        setError("Could not read the recording. Try again.")
      }
    } finally {
      if (mountedRef.current) setBusy(null)
    }
  }

  const startRecording = async () => {
    // The permission prompt can stay open; a second click must not open a second stream.
    if (startingRef.current || recorderRef.current) return
    startingRef.current = true
    const session = sessionRef.current
    setError(null)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setError("Could not use the microphone. Allow microphone access for this app and try again.")
      return
    } finally {
      startingRef.current = false
    }
    const release = () => stream.getTracks().forEach((track) => track.stop())
    if (!mountedRef.current || session !== sessionRef.current) {
      release()
      return
    }
    try {
      const recorder = new MediaRecorder(stream)
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recorder.onstop = () => {
        release()
        recorderRef.current = null
        if (!mountedRef.current) return
        setRecording(false)
        if (session === sessionRef.current) void transcribe(chunks, recorder.mimeType, session)
      }
      recorderRef.current = recorder
      recorder.start()
      setRecording(true)
      timeoutRef.current = window.setTimeout(stopRecording, MAX_RECORDING_SECONDS * 1000)
    } catch {
      release()
      setError("Recording is not available on this computer.")
    }
  }

  const solve = async (event: FormEvent) => {
    event.preventDefault()
    const asked = question.trim()
    if (!asked || busy || recording) return
    setError(null)
    setBusy("solving")
    try {
      const result = await window.electronAPI.solveQuestion(asked)
      if (result.success) {
        if (draft.trim() === asked) draft = ""
        if (mountedRef.current) setQuestionState(draft)
      } else if (mountedRef.current) {
        setError(result.error || "Could not solve the question. Try again.")
      }
    } catch {
      if (mountedRef.current) setError("Could not solve the question. Try again.")
    } finally {
      if (mountedRef.current) setBusy(null)
    }
  }

  return (
    <form onSubmit={solve} className="mt-3 space-y-2 max-w-[600px]">
      <label
        htmlFor="typed-question"
        className="block text-[13px] font-medium text-white tracking-wide"
      >
        Or type or say the question
      </label>
      <textarea
        id="typed-question"
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        placeholder="Given an array of integers, return the indices of the two numbers that add up to a target."
        maxLength={MAX_QUESTION_LENGTH}
        rows={3}
        className="w-full rounded-lg bg-black/20 border border-white/[0.15] px-3 py-2 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-indigo-300/70"
      />
      {error && (
        <p className="text-xs text-red-400" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={recording ? stopRecording : startRecording}
          disabled={busy !== null}
          className={buttonClass}
        >
          {recording
            ? "Stop recording"
            : busy === "transcribing"
            ? "Transcribing..."
            : "Record question"}
        </button>
        <button
          type="submit"
          disabled={busy !== null || recording || !question.trim()}
          className={buttonClass}
        >
          {busy === "solving" ? "Solving..." : "Solve"}
        </button>
      </div>
    </form>
  )
}

export default QuestionBox
