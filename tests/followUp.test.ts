import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FOLLOW_UP_TURNS,
  MAX_QUESTION_LENGTH,
  buildApproachesPrompt,
  buildCoachingPrompt,
  parseCoachingResponse,
  buildFollowUpPrompt,
  parseApproachesResponse,
  splitAnswer
} from "../electron/followUp";

const problem = {
  problem_statement: "Return indices of two numbers adding to target.",
  constraints: "2 <= n <= 10^4",
  example_input: "[2,7,11,15], 9",
  example_output: "[0,1]"
};
const code = "def two_sum(nums, target):\n    return [0, 1]";

test("buildApproachesPrompt includes the problem, the current code, and the JSON shape", () => {
  const prompt = buildApproachesPrompt(problem, "python", code);
  assert.ok(prompt.includes(problem.problem_statement));
  assert.ok(prompt.includes(code));
  assert.ok(prompt.includes('"approaches"'));
  assert.ok(prompt.includes("complete python code"));
});

test("buildFollowUpPrompt carries recent history and caps the question length", () => {
  const history = Array.from({ length: MAX_FOLLOW_UP_TURNS + 2 }, (_, i) => ({
    question: `question-${i}`,
    answer: `answer-${i}`
  }));
  const prompt = buildFollowUpPrompt(problem, "python", code, history, "  why a hash map?  ");
  assert.ok(prompt.includes("QUESTION:\nwhy a hash map?\n"));
  assert.ok(!prompt.includes("question-0\n"));
  assert.ok(!prompt.includes("question-1\n"));
  assert.ok(prompt.includes("question-2\n"));
  assert.ok(prompt.includes(`answer-${MAX_FOLLOW_UP_TURNS + 1}`));

  const first = buildFollowUpPrompt(problem, "python", code, [], "x".repeat(MAX_QUESTION_LENGTH + 50));
  assert.ok(!first.includes("EARLIER QUESTIONS"));
  assert.ok(first.includes("x".repeat(MAX_QUESTION_LENGTH)));
  assert.ok(!first.includes("x".repeat(MAX_QUESTION_LENGTH + 1)));
});

test("buildFollowUpPrompt keeps array-valued examples as JSON", () => {
  const prompt = buildFollowUpPrompt(
    { problem_statement: "p", example_input: [[1, 2], [3]] as unknown as string },
    "python",
    code,
    [],
    "q"
  );
  assert.ok(prompt.includes("[[1,2],[3]]"));
});

test("parseApproachesResponse reads plain, fenced, and wrapped JSON and drops unusable items", () => {
  const payload = {
    approaches: [
      {
        name: "Brute force",
        idea: "Check every pair.",
        time_complexity: "O(n^2)",
        space_complexity: "O(1)",
        tradeoffs: "Simple.",
        code: "def a(): pass"
      },
      { name: "No code" },
      "junk",
      { name: "Hash map", code: "def b(): pass", time_complexity: 1 }
    ]
  };
  const json = JSON.stringify(payload);
  for (const content of [json, "```json\n" + json + "\n```", "Here you go:\n" + json + "\nDone."]) {
    const approaches = parseApproachesResponse(content);
    assert.deepEqual(approaches.map((a) => a.name), ["Brute force", "Hash map"]);
    assert.equal(approaches[0].time_complexity, "O(n^2)");
    assert.equal(approaches[1].time_complexity, "1");
    assert.equal(approaches[1].idea, "");
  }
  assert.deepEqual(parseApproachesResponse("not json"), []);
  assert.deepEqual(parseApproachesResponse('{"approaches": "none"}'), []);
  assert.deepEqual(parseApproachesResponse('{"approaches": [{"name": "x"'), []);
});

test("splitAnswer separates prose from fenced code", () => {
  assert.deepEqual(splitAnswer("Just text."), [{ type: "text", text: "Just text." }]);
  assert.deepEqual(
    splitAnswer("Use a set.\n```python\nseen = set()\n```\nThat is O(n)."),
    [
      { type: "text", text: "Use a set." },
      { type: "code", text: "seen = set()", language: "python" },
      { type: "text", text: "That is O(n)." }
    ]
  );
  assert.deepEqual(splitAnswer(""), []);
});

test("buildCoachingPrompt includes the problem, the reference solution, and the JSON shape", () => {
  const prompt = buildCoachingPrompt(problem, "python", code);
  assert.ok(prompt.includes(problem.problem_statement));
  assert.ok(prompt.includes(code));
  assert.ok(prompt.includes('"hints"'));
  assert.ok(prompt.includes('"talk_through"'));
});

test("parseCoachingResponse reads hints and the talk-through, and rejects responses without hints", () => {
  const fenced =
    "```json\n" +
    JSON.stringify({ hints: ["Look at pairs.", "  ", "Use a hash map."], talk_through: ["I would restate it."] }) +
    "\n```";
  assert.deepEqual(parseCoachingResponse(fenced), {
    hints: ["Look at pairs.", "Use a hash map."],
    talk_through: ["I would restate it."]
  });
  assert.deepEqual(parseCoachingResponse('Sure: {"hints": ["One hint."]}'), {
    hints: ["One hint."],
    talk_through: []
  });
  assert.equal(parseCoachingResponse('{"hints": [], "talk_through": ["x"]}'), null);
  assert.equal(parseCoachingResponse('{"hints": "not a list"}'), null);
  assert.equal(parseCoachingResponse("no json here"), null);
});
