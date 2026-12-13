import test from "node:test";
import assert from "node:assert/strict";
import {
  DAY_MS,
  MAX_HISTORY_ENTRIES,
  createEntry,
  detectTopics,
  dueEntries,
  isGrade,
  parseHistory,
  problemId,
  scheduleReview,
  titleFor,
  topicStats,
  upsertEntry
} from "../electron/history";

const now = 1_800_000_000_000;
const twoSum = {
  problem_statement: "Two Sum. Return indices of the two numbers that add up to target.\nMore detail."
};
const twoSumCode = "def two_sum(nums, target):\n    seen = {}\n    return []";

function entry(statement: string, code = "x = 1") {
  const created = createEntry({ problem_statement: statement }, "python", code, now);
  assert.ok(created);
  return created;
}

test("createEntry builds a titled, tagged entry due the next day and rejects empty input", () => {
  const created = entry(twoSum.problem_statement, twoSumCode);
  assert.equal(created.title, "Two Sum.");
  assert.deepEqual(created.topics, ["hash map"]);
  assert.equal(created.dueAt, now + DAY_MS);
  assert.equal(created.reviewCount, 0);
  const detailed = createEntry(
    { ...twoSum, constraints: "n <= 10^4", example_input: [[2, 7], 9] as unknown as string, example_output: " " },
    "python",
    twoSumCode,
    now
  );
  assert.equal(detailed?.constraints, "n <= 10^4");
  assert.equal(detailed?.example_input, "[[2,7],9]");
  assert.equal(detailed && "example_output" in detailed, false);
  assert.deepEqual(parseHistory(JSON.stringify([detailed])), [detailed]);
  assert.deepEqual(parseHistory(JSON.stringify([{ ...detailed, constraints: 5 }])), []);
  assert.equal(createEntry({ problem_statement: "  " }, "python", "x", now), null);
  assert.equal(createEntry(twoSum, "python", "  ", now), null);
});

test("problemId ignores case and whitespace, and titleFor shortens long first lines", () => {
  assert.equal(problemId("Two  Sum\n"), problemId("two sum"));
  assert.notEqual(problemId("two sum"), problemId("three sum"));
  assert.equal(titleFor("x".repeat(200)).length, 80);
  assert.equal(titleFor(""), "Untitled problem");
});

test("detectTopics tags common techniques and falls back to other", () => {
  assert.ok(detectTopics("Find the shortest path in a graph", "bfs(queue)").includes("graph"));
  assert.ok(detectTopics("Search a sorted array", "mid = (lo + hi) // 2").includes("binary search"));
  assert.deepEqual(detectTopics("Add two numbers", "return a + b"), ["other"]);
});

test("upsertEntry keeps the review schedule when a problem is solved again and caps the list", () => {
  const reviewed = scheduleReview(entry("Problem A"), "good", now);
  const again = { ...entry("Problem A", "y = 2"), createdAt: now + 5 };
  const merged = upsertEntry([entry("Problem B"), reviewed], again);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].code, "y = 2");
  assert.equal(merged[0].reviewCount, 1);
  assert.equal(merged[0].dueAt, reviewed.dueAt);

  const saved = { ...reviewed, constraints: "n <= 5", example_input: "old", example_output: "1" };
  assert.equal(upsertEntry([saved], again)[0].example_output, "1");
  const withDetails = upsertEntry([saved], { ...again, example_input: "new" });
  assert.equal(withDetails[0].constraints, "n <= 5");
  assert.equal(withDetails[0].example_input, "new");
  assert.equal(withDetails[0].example_output, undefined);

  const failing = upsertEntry(merged, entry("Problem A", "broken = 3"), true);
  assert.equal(failing[0].code, "y = 2");
  assert.equal(upsertEntry([], entry("Problem C", "broken = 3"), true)[0].code, "broken = 3");

  const many = Array.from({ length: MAX_HISTORY_ENTRIES }, (_, i) => entry(`Problem ${i}`));
  const capped = upsertEntry(many, entry("Newest"));
  assert.equal(capped.length, MAX_HISTORY_ENTRIES);
  assert.equal(capped[0].title, "Newest");
});

test("scheduleReview grows the interval on good grades and resets it on again", () => {
  const first = scheduleReview(entry("Problem A"), "good", now);
  assert.equal(first.intervalDays, 2);
  assert.equal(first.dueAt, now + 2 * DAY_MS);

  const second = scheduleReview(first, "good", now);
  assert.equal(second.intervalDays, 5);
  const easy = scheduleReview(second, "easy", now);
  assert.ok(easy.intervalDays > second.intervalDays * second.ease);
  assert.ok(easy.ease > second.ease);

  const hard = scheduleReview(second, "hard", now);
  assert.equal(hard.intervalDays, 6);
  assert.equal(hard.struggles, 1);

  const failed = scheduleReview(second, "again", now);
  assert.equal(failed.intervalDays, 0);
  assert.ok(failed.dueAt > now && failed.dueAt < now + DAY_MS);
  assert.equal(failed.struggles, 1);
  assert.equal(failed.lastGrade, "again");
  assert.equal(scheduleReview(failed, "good", now).intervalDays, 2);

  let worn = entry("Problem B");
  for (let i = 0; i < 20; i++) worn = scheduleReview(worn, "again", now);
  assert.equal(worn.ease, 1.3);
  let long = entry("Problem C");
  for (let i = 0; i < 30; i++) long = scheduleReview(long, "easy", now);
  assert.equal(long.intervalDays, 365);
});

test("dueEntries returns overdue problems, most overdue first", () => {
  const a = { ...entry("A"), dueAt: now - 10 };
  const b = { ...entry("B"), dueAt: now - 500 };
  const c = { ...entry("C"), dueAt: now + 10 };
  assert.deepEqual(dueEntries([a, b, c], now).map((item) => item.title), ["B", "A"]);
});

test("topicStats ranks the topic with the highest share of struggled reviews first", () => {
  const strong = { ...entry("A"), topics: ["graph"], reviewCount: 4, struggles: 0 };
  const weak = { ...entry("B"), topics: ["dynamic programming", "graph"], reviewCount: 2, struggles: 2 };
  const stats = topicStats([strong, weak]);
  assert.deepEqual(stats[0], { topic: "dynamic programming", problems: 1, reviews: 2, struggles: 2 });
  assert.deepEqual(stats[1], { topic: "graph", problems: 2, reviews: 6, struggles: 2 });
});

test("parseHistory drops malformed entries and isGrade validates grades", () => {
  const good = entry("A");
  assert.deepEqual(parseHistory(JSON.stringify([good, { id: "x" }, null, "text"])), [good]);
  assert.deepEqual(parseHistory("not json"), []);
  assert.deepEqual(parseHistory('{"id": 1}'), []);
  assert.ok(isGrade("good"));
  assert.ok(!isGrade("perfect"));
  assert.ok(!isGrade(3));
});
