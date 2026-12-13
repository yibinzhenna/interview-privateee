import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_AUDIO_BYTES,
  MAX_QUESTION_LENGTH,
  MAX_RECORDING_SECONDS,
  RECORDING_SAMPLE_RATE,
  TRANSCRIPTION_PROMPT,
  WAV_HEADER_BYTES,
  buildGeminiTranscriptionBody,
  encodeWav,
  getTranscriptionRoute,
  normalizeQuestion,
  problemInfoFromQuestion,
  validateAudio
} from "../electron/voice";

test("getTranscriptionRoute picks a route per provider", () => {
  assert.deepEqual(getTranscriptionRoute("openai"), { kind: "openai", model: "whisper-1" });
  assert.deepEqual(getTranscriptionRoute("custom"), { kind: "openai", model: "whisper-1" });
  assert.deepEqual(getTranscriptionRoute("gemini"), { kind: "gemini" });
  for (const provider of ["deepseek", "anthropic"] as const) {
    const route = getTranscriptionRoute(provider);
    assert.equal(route.kind, "unsupported");
    assert.match(route.kind === "unsupported" ? route.reason : "", /Type the question instead/);
  }
});

test("normalizeQuestion trims, caps, and rejects non-strings", () => {
  assert.equal(normalizeQuestion("  two sum  "), "two sum");
  assert.equal(normalizeQuestion(42), "");
  assert.equal(normalizeQuestion("x".repeat(MAX_QUESTION_LENGTH + 5)).length, MAX_QUESTION_LENGTH);
  assert.deepEqual(problemInfoFromQuestion(" Reverse a linked list. "), {
    problem_statement: "Reverse a linked list.",
    constraints: "",
    example_input: "",
    example_output: ""
  });
});

test("validateAudio rejects empty and oversized recordings", () => {
  assert.match(validateAudio(0) ?? "", /empty/);
  assert.match(validateAudio(WAV_HEADER_BYTES) ?? "", /empty/);
  assert.match(validateAudio(Number.NaN) ?? "", /empty/);
  assert.match(validateAudio(MAX_AUDIO_BYTES + 1) ?? "", /too long/);
  assert.equal(validateAudio(1000), null);
});

test("the longest allowed recording fits within the upload limit", () => {
  const bytes = WAV_HEADER_BYTES + MAX_RECORDING_SECONDS * RECORDING_SAMPLE_RATE * 2;
  assert.equal(validateAudio(bytes), null);
});

test("encodeWav writes a 16-bit mono PCM header and clamps samples", () => {
  const wav = encodeWav(new Float32Array([0, 1, -1, 2, -2]), 16000);
  const view = new DataView(wav.buffer);
  const tag = (offset: number) => String.fromCharCode(...wav.subarray(offset, offset + 4));
  assert.equal(wav.length, WAV_HEADER_BYTES + 10);
  assert.equal(tag(0), "RIFF");
  assert.equal(view.getUint32(4, true), wav.length - 8);
  assert.equal(tag(8), "WAVE");
  assert.equal(tag(12), "fmt ");
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint32(28, true), 32000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(tag(36), "data");
  assert.equal(view.getUint32(40, true), 10);
  const samples = [0, 1, 2, 3, 4].map((i) => view.getInt16(WAV_HEADER_BYTES + i * 2, true));
  assert.deepEqual(samples, [0, 32767, -32767, 32767, -32767]);
});

test("buildGeminiTranscriptionBody sends the prompt with inline WAV audio", () => {
  const body = buildGeminiTranscriptionBody("QUJD");
  assert.deepEqual(body.contents[0].parts, [
    { text: TRANSCRIPTION_PROMPT },
    { inlineData: { mimeType: "audio/wav", data: "QUJD" } }
  ]);
});
