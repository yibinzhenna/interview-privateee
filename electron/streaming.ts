// Helpers for showing a solution while the model is still writing it.

/** Splits a server-sent-events byte stream into the payloads of its `data:` lines. */
export function createSseParser(): (chunk: string) => string[] {
  let buffer = "";
  return (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    const payloads: string[] = [];
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload && payload !== "[DONE]") payloads.push(payload);
    }
    return payloads;
  };
}

/** Text carried by one Gemini `streamGenerateContent` SSE payload. */
export function geminiTextFromPayload(payload: string): string {
  try {
    const parsed = JSON.parse(payload) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    return (parsed.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("");
  } catch {
    return "";
  }
}

/** Decodes the value of a JSON string field from JSON that may be cut off mid-string. */
export function extractPartialJsonString(text: string, key: string): string {
  const start = text.match(new RegExp(`"${key}"\\s*:\\s*"`));
  if (!start || start.index === undefined) return "";
  let raw = "";
  let i = start.index + start[0].length;
  for (; i < text.length; i++) {
    const char = text[i];
    if (char === '"') break;
    if (char === "\\") {
      const next = text[i + 1];
      if (next === undefined) break;
      if (next === "u") {
        if (i + 5 >= text.length) break;
        raw += text.slice(i, i + 6);
        i += 5;
      } else {
        raw += char + next;
        i += 1;
      }
      continue;
    }
    raw += char;
  }
  // Models sometimes emit raw newlines or tabs inside JSON strings; escape them.
  let escaped = "";
  for (const char of raw) {
    const code = char.charCodeAt(0);
    escaped += code < 0x20 ? `\\u${code.toString(16).padStart(4, "0")}` : char;
  }
  try {
    return JSON.parse(`"${escaped}"`) as string;
  } catch {
    return "";
  }
}

/** The code written so far in a partial model response (markdown or single-pass JSON). */
export function extractStreamingCode(text: string): string {
  const fence = text.match(/```[\w+#-]*[ \t]*\r?\n/);
  if (fence && fence.index !== undefined && !/^\s*```(?:json)?\s*\{/.test(text)) {
    const rest = text.slice(fence.index + fence[0].length);
    const end = rest.indexOf("```");
    // Hold back a trailing partial fence so "``" never flashes in the preview.
    return (end === -1 ? rest.replace(/`{1,2}$/, "") : rest.slice(0, end)).trimEnd();
  }
  return extractPartialJsonString(text, "code").trimEnd();
}

/** Calls `emit` with the latest value at most once per interval; `flush` sends what is pending. */
export function createThrottledEmitter<T>(
  emit: (value: T) => void,
  intervalMs: number,
  now: () => number = Date.now
): { push: (value: T) => void; flush: () => void } {
  let last = -Infinity;
  let pending: { value: T } | null = null;
  return {
    push(value) {
      if (now() - last >= intervalMs) {
        last = now();
        pending = null;
        emit(value);
      } else {
        pending = { value };
      }
    },
    flush() {
      if (pending) {
        emit(pending.value);
        pending = null;
      }
    }
  };
}
