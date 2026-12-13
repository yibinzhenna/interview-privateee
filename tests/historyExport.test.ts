import test from "node:test";
import assert from "node:assert/strict";
import { createEntry } from "../electron/history";
import {
  exportHistory,
  historyToAnki,
  historyToMarkdown,
  isExportFormat
} from "../electron/historyExport";

const now = Date.UTC(2026, 0, 15);

function entry(statement: string, code: string, extra = {}) {
  const created = createEntry({ problem_statement: statement, ...extra }, "python", code, now, [
    "hash map",
    "two pointers"
  ]);
  assert.ok(created);
  return created;
}

const twoSum = entry("Two Sum. Return the indices.\nSecond line.", "def f(a):\n\treturn a < 1 & 2", {
  constraints: "1 <= n",
  example_input: "[1, 2]",
  example_output: "[0, 1]"
});

test("markdown export has a section per problem with its details and code", () => {
  const markdown = historyToMarkdown([twoSum], now);
  assert.match(markdown, /^# Interview practice history\n\nExported 2026-01-15\. 1 problem\./);
  assert.match(markdown, /## Two Sum\./);
  assert.match(markdown, /- Topics: hash map, two pointers/);
  assert.match(markdown, /- Next review: 2026-01-16/);
  assert.match(markdown, /### Constraints\n\n```text\n1 <= n\n```/);
  assert.match(markdown, /Input: \[1, 2\]\nOutput: \[0, 1\]/);
  assert.match(markdown, /### Solution \(python\)\n\n```python\ndef f\(a\):\n\treturn a < 1 & 2\n```/);
  assert.equal(historyToMarkdown([], now).includes("0 problems."), true);
});

test("markdown export uses a longer fence when the code contains backticks", () => {
  const markdown = historyToMarkdown([entry("Quote it", "s = '''```\n# Not a heading\n```'''")], now);
  assert.match(markdown, /````python\ns = '''```\n# Not a heading\n```'''\n````/);
});

test("markdown export keeps a multi-line title on one heading line", () => {
  const tricky = { ...twoSum, title: "## A\nB" };
  assert.match(historyToMarkdown([tricky], now), /\n## A B\n/);
});

test("anki export is one tab-separated line per problem with escaped HTML", () => {
  const lines = historyToAnki([twoSum, entry("Second <b>problem</b>", "x = 1")]).trimEnd().split("\n");
  assert.deepEqual(lines.slice(0, 4), [
    "#separator:tab",
    "#html:true",
    "#columns:Front\tBack\tTags",
    "#tags column:3"
  ]);
  assert.equal(lines.length, 6);
  const [front, back, tags] = lines[4].split("\t");
  assert.equal(lines[4].split("\t").length, 3);
  assert.match(front, /<b>Two Sum\.<\/b><pre[^>]*>Two Sum\. Return the indices\.<br>Second line\.<\/pre>/);
  assert.match(front, /<b>Constraints<\/b><pre[^>]*>1 &lt;= n<\/pre>/);
  assert.match(back, /def f\(a\):<br> {4}return a &lt; 1 &amp; 2/);
  assert.equal(tags, "interview-coder hash-map two-pointers");
  assert.match(lines[5], /Second &lt;b&gt;problem&lt;\/b&gt;/);
});

test("exportHistory picks the format, and unknown formats are rejected", () => {
  assert.match(exportHistory("anki", [twoSum], now), /^#separator:tab/);
  assert.match(exportHistory("markdown", [twoSum], now), /^# Interview/);
  assert.equal(isExportFormat("anki"), true);
  assert.equal(isExportFormat("pdf"), false);
  assert.equal(isExportFormat(undefined), false);
});
