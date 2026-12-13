import test from "node:test";
import assert from "node:assert/strict";
import {
  createSseParser,
  createThrottledEmitter,
  extractPartialJsonString,
  extractStreamingCode,
  geminiTextFromPayload
} from "../electron/streaming";

test("SSE parser handles payloads split across chunks and skips [DONE]", () => {
  const feed = createSseParser();
  assert.deepEqual(feed('data: {"a"'), []);
  assert.deepEqual(feed(':1}\r\n\r\nevent: x\ndata: {"b":2}\n'), ['{"a":1}', '{"b":2}']);
  assert.deepEqual(feed("data: [DONE]\n\n"), []);
});

test("geminiTextFromPayload joins parts and tolerates bad JSON", () => {
  const payload = JSON.stringify({
    candidates: [{ content: { parts: [{ text: "def " }, { text: "f():" }] } }]
  });
  assert.equal(geminiTextFromPayload(payload), "def f():");
  assert.equal(geminiTextFromPayload("{oops"), "");
  assert.equal(geminiTextFromPayload("{}"), "");
});

test("extractStreamingCode returns the code written so far from markdown", () => {
  assert.equal(extractStreamingCode("1. Code:\n"), "");
  assert.equal(extractStreamingCode("1. Code:\n```python\ndef f():\n    ret"), "def f():\n    ret");
  assert.equal(extractStreamingCode("```python\nx = 1\n``"), "x = 1");
  assert.equal(
    extractStreamingCode("```python\nx = 1\n```\n2. Your Thoughts:\n- a"),
    "x = 1"
  );
});

test("extractStreamingCode decodes a cut-off single-pass JSON code field", () => {
  const full = JSON.stringify({
    problem_statement: "p",
    code: 'def f():\n\tprint("hi \u00e9")\n',
    thoughts: []
  });
  const codeStart = full.indexOf('"code"');
  for (let end = codeStart; end <= full.length; end++) {
    const partial = extractStreamingCode(full.slice(0, end));
    assert.ok('def f():\n\tprint("hi \u00e9")'.startsWith(partial), `prefix at ${end}`);
  }
  assert.equal(extractStreamingCode(full), 'def f():\n\tprint("hi \u00e9")');
  assert.equal(extractStreamingCode("```json\n" + full.slice(0, codeStart + 20)), "def f():");
  assert.equal(extractPartialJsonString('{"code": "a\\u00', "code"), "a");
});

test("throttled emitter sends the first value, drops intermediates, and flushes the last", () => {
  let time = 0;
  const seen: string[] = [];
  const emitter = createThrottledEmitter<string>((v) => seen.push(v), 100, () => time);
  emitter.push("a");
  time = 50;
  emitter.push("ab");
  emitter.push("abc");
  time = 120;
  emitter.push("abcd");
  time = 130;
  emitter.push("abcde");
  emitter.flush();
  emitter.flush();
  assert.deepEqual(seen, ["a", "abcd", "abcde"]);
});
