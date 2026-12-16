import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_TURNS,
  MAX_TURN_LENGTH,
  buildInterviewerPrompt,
  buildMockProblemPrompt,
  buildScorecardPrompt,
  elapsedSeconds,
  formatClock,
  isDifficulty,
  parseMockProblem,
  parseScorecard,
  sanitizeProblem,
  sanitizeTurns
} from "../electron/mockInterview";
import type { MockTurn } from "../electron/mockInterview";

const problem = {
  title: "Two sum",
  statement: "Return indices of two numbers adding to target.",
  constraints: "2 <= n <= 10^4",
  examples: ["Input: [2,7,11,15], 9 Output: [0,1]"]
};
const turns: MockTurn[] = [
  { role: "candidate", text: "Can the array be empty?" },
  { role: "interviewer", text: "No, it has at least two numbers." },
  { role: "candidate", text: "I'd use a hash map." }
];

test("the problem prompt keeps the most recent problems when the list is long", () => {
  const titles = Array.from({ length: 35 }, (_, index) => `Problem ${index + 1}.`);
  const prompt = buildMockProblemPrompt("easy", "", titles);
  assert.match(prompt, /- Problem 35\./);
  assert.match(prompt, /- Problem 6\./);
  assert.doesNotMatch(prompt, /- Problem 5\./);
});

test("the problem prompt names the difficulty, the topic, and problems to avoid", () => {
  const prompt = buildMockProblemPrompt("hard", "  graphs ", ["Two sum", "LRU cache"]);
  assert.match(prompt, /one hard coding interview problem on the topic "graphs"/);
  assert.match(prompt, /about 45 minutes/);
  assert.match(prompt, /- Two sum\n- LRU cache/);
  const plain = buildMockProblemPrompt("easy", "", []);
  assert.doesNotMatch(plain, /on the topic|just practiced/);
});

test("parseMockProblem reads plain and fenced JSON and rejects a missing statement", () => {
  assert.deepEqual(parseMockProblem(JSON.stringify(problem)), problem);
  assert.deepEqual(parseMockProblem("```json\n" + JSON.stringify(problem) + "\n```"), problem);
  assert.equal(parseMockProblem(JSON.stringify({ title: "x" })), null);
  assert.equal(parseMockProblem("Sorry, I cannot."), null);
  assert.deepEqual(sanitizeProblem({ statement: " s ", examples: "not a list" }), {
    title: "Practice problem",
    statement: "s",
    constraints: "",
    examples: []
  });
});

test("sanitizeTurns drops malformed turns, keeps the latest, and caps their length", () => {
  assert.deepEqual(sanitizeTurns("nope"), []);
  assert.deepEqual(
    sanitizeTurns([{ role: "system", text: "x" }, { role: "candidate", text: "  " }, null, turns[0]]),
    [turns[0]]
  );
  const many = Array.from({ length: MAX_TURNS + 5 }, (_, i) => ({
    role: "candidate" as const,
    text: `${i}` + "x".repeat(MAX_TURN_LENGTH)
  }));
  const kept = sanitizeTurns(many);
  assert.equal(kept.length, MAX_TURNS);
  assert.ok(kept[0].text.startsWith("5"));
  assert.equal(kept[0].text.length, MAX_TURN_LENGTH);
});

test("the interviewer prompt carries the problem, the conversation, and the time left", () => {
  const prompt = buildInterviewerPrompt(problem, turns, "python", 12.4);
  assert.match(prompt, /The candidate writes python\. About 12 minutes remain\./);
  assert.ok(prompt.includes(problem.statement));
  assert.ok(prompt.includes("CANDIDATE: Can the array be empty?"));
  assert.ok(prompt.includes("INTERVIEWER: No, it has at least two numbers."));
  assert.match(prompt, /Never give the solution/);
  assert.match(buildInterviewerPrompt(problem, turns, "python", -3), /About 0 minutes remain/);
});

test("the scorecard prompt carries the conversation, the time used, and the JSON shape", () => {
  const prompt = buildScorecardPrompt(problem, turns, "java", 17.6, 30);
  assert.match(prompt, /wrote java and used 18 of 30 minutes/);
  assert.ok(prompt.includes("CANDIDATE: I'd use a hash map."));
  assert.ok(prompt.includes('"problem_solving"'));
  assert.match(prompt, /strong hire, hire, lean hire, lean no hire, no hire/);
});

test("the scorecard prompt includes the opening solution and all 42 turns in order", () => {
  const transcript: MockTurn[] = Array.from({ length: 42 }, (_, index) => ({
    role: index % 2 === 0 ? "candidate" : "interviewer",
    text: index === 0 ? "def add(a, b):\n    return a + b" : `Turn ${index + 1}.`
  }));
  const prompt = buildScorecardPrompt(
    problem,
    sanitizeTurns(transcript, { fullTranscript: true }),
    "python",
    15,
    30
  );
  const expected = transcript.map(({ role, text }) => `${role.toUpperCase()}: ${text}`).join("\n\n");
  assert.ok(prompt.includes(`FULL CONVERSATION:\n${expected}\n\nReturn ONLY`),
    "the grading prompt should contain the opening code and every follow-up");
});

test("full transcript sanitization rejects malformed turns without truncating valid text", () => {
  const longTurn: MockTurn = { role: "interviewer", text: "x".repeat(MAX_TURN_LENGTH) + "?" };
  assert.deepEqual(sanitizeTurns([null, turns[0], { role: "other", text: "no" }, longTurn], {
    fullTranscript: true
  }), [turns[0], longTurn]);
});

test("parseScorecard needs a 1-5 score for every area and derives a missing verdict", () => {
  const scores = { problem_solving: 4, correctness: 5, complexity: 3, communication: 4 };
  assert.deepEqual(
    parseScorecard(
      JSON.stringify({
        scores,
        verdict: "Hire",
        summary: " Good. ",
        strengths: ["a", ""],
        improvements: ["b"]
      })
    ),
    { scores, verdict: "hire", summary: "Good.", strengths: ["a"], improvements: ["b"] }
  );
  assert.equal(parseScorecard(JSON.stringify({ scores: { ...scores, correctness: 9 } })), null);
  assert.equal(parseScorecard(JSON.stringify({ scores: { problem_solving: 3 } })), null);
  assert.equal(parseScorecard(JSON.stringify({ scores: { ...scores, correctness: true } })), null);
  assert.equal(parseScorecard(JSON.stringify({ scores: { ...scores, correctness: "" } })), null);
  assert.equal(
    parseScorecard(JSON.stringify({ scores: { ...scores, correctness: "4" } }))?.scores.correctness,
    4
  );
  assert.equal(parseScorecard("no json"), null);
  const all = (n: number) =>
    parseScorecard(
      JSON.stringify({
        scores: { problem_solving: n, correctness: n, complexity: n, communication: n },
        verdict: "great"
      })
    )?.verdict;
  assert.equal(all(5), "strong hire");
  assert.equal(all(4), "hire");
  assert.equal(all(3), "lean hire");
  assert.equal(all(2), "lean no hire");
  assert.equal(all(1), "no hire");
});

test("isDifficulty, elapsedSeconds, and formatClock", () => {
  assert.ok(isDifficulty("easy"));
  assert.ok(!isDifficulty("extreme"));
  assert.equal(elapsedSeconds(1000, 1000), 0);
  assert.equal(elapsedSeconds(1000, 999), 0);
  assert.equal(elapsedSeconds(1000, 5999), 4);
  assert.equal(elapsedSeconds(1000, 6000), 5);
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(1799), "29:59");
  assert.equal(formatClock(-65), "-1:05");
});
