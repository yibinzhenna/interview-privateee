// voice.ts
// Typed and spoken questions: limits, which providers can transcribe, and WAV encoding.
// Pure and free of Node APIs, so the renderer can import it too.
import { getProviderConfig } from "./providers";
import type { APIProvider } from "./providers";
import type { ProblemInfo } from "./openaiRequestBuilder";

export const MAX_QUESTION_LENGTH = 8000;
/** Recordings are 16 kHz mono 16-bit WAV, about 1.9 MB per minute. */
export const RECORDING_SAMPLE_RATE = 16000;
export const MAX_RECORDING_SECONDS = 180;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const WAV_HEADER_BYTES = 44;

export const TRANSCRIPTION_PROMPT =
  "Transcribe this recording of an interview question word for word. Return only the transcript, with no commentary. If there is no speech, return nothing.";

export type TranscriptionRoute =
  | { kind: "openai"; model: string }
  | { kind: "gemini" }
  | { kind: "unsupported"; reason: string };

/** How a recording is transcribed with the selected provider, if it can be. */
export function getTranscriptionRoute(provider: APIProvider): TranscriptionRoute {
  if (provider === "openai" || provider === "custom") {
    // Local servers that offer /audio/transcriptions conventionally accept this name too.
    return { kind: "openai", model: "whisper-1" };
  }
  if (provider === "gemini") return { kind: "gemini" };
  return {
    kind: "unsupported",
    reason: `${getProviderConfig(provider).displayName} cannot transcribe audio. Type the question instead, or switch to OpenAI, Gemini, or a custom server for voice input.`
  };
}

export function normalizeQuestion(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_QUESTION_LENGTH) : "";
}

/** A typed or spoken question has no screenshots to extract constraints or examples from. */
export function problemInfoFromQuestion(question: string): ProblemInfo {
  return {
    problem_statement: normalizeQuestion(question),
    constraints: "",
    example_input: "",
    example_output: ""
  };
}

export function validateAudio(byteLength: number): string | null {
  if (!Number.isFinite(byteLength) || byteLength <= WAV_HEADER_BYTES) {
    return "The recording is empty. Check your microphone and try again.";
  }
  if (byteLength > MAX_AUDIO_BYTES) {
    return "The recording is too long. Keep it under three minutes.";
  }
  return null;
}

/** Encodes mono samples in [-1, 1] as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2;
  const view = new DataView(new ArrayBuffer(WAV_HEADER_BYTES + dataBytes));
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(WAV_HEADER_BYTES + i * 2, Math.round(sample * 32767), true);
  }
  return new Uint8Array(view.buffer);
}

export function buildGeminiTranscriptionBody(audioBase64: string) {
  return {
    contents: [
      {
        role: "user",
        parts: [
          { text: TRANSCRIPTION_PROMPT },
          { inlineData: { mimeType: "audio/wav", data: audioBase64 } }
        ]
      }
    ],
    generationConfig: { temperature: 0, maxOutputTokens: 2000 }
  };
}
