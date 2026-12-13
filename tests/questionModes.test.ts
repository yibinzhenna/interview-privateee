import assert from "node:assert/strict";
import test from "node:test";
import { buildExtractionRequest, buildSolutionRequest } from "../electron/openaiRequestBuilder";
import { createEntry } from "../electron/history";
import {
  MODE_SYSTEM_PROMPT,
  QUESTION_MODES,
  QUESTION_TYPES,
  answerLanguage,
  buildExtractionInstruction,
  buildModeSolutionPrompt,
  parseModeSolutionResponse,
  sanitizeQuestionType
} from "../electron/questionModes";

const question = {
  problem_statement: "Find the second highest salary.",
  constraints: "Employee(id, salary)",
  example_input: "1, 100",
  example_output: "null"
};

test("sanitizeQuestionType falls back to coding and answerLanguage follows the mode", () => {
  assert.deepEqual(QUESTION_TYPES, ["coding", "sql", "system_design", "behavioral"]);
  assert.equal(sanitizeQuestionType("sql"), "sql");
  assert.equal(sanitizeQuestionType("essay"), "coding");
  assert.equal(sanitizeQuestionType(undefined), "coding");
  assert.equal(answerLanguage("coding", "java"), "java");
  assert.equal(answerLanguage("sql", "java"), "sql");
  assert.equal(answerLanguage("system_design", "java"), "markdown");
});

test("coding keeps its own prompts and parser", () => {
  assert.equal(buildExtractionInstruction("coding"), null);
  assert.equal(buildModeSolutionPrompt("coding", question), null);
  assert.equal(parseModeSolutionResponse("coding", "anything"), null);
});

test("each other mode asks for its own sections and the same extraction fields", () => {
  for (const type of QUESTION_TYPES.filter((item) => item !== "coding")) {
    const { sections } = QUESTION_MODES[type];
    const instruction = buildExtractionInstruction(type);
    assert.match(instruction ?? "", /problem_statement, constraints, example_input, example_output/);
    const prompt = buildModeSolutionPrompt(type, question) ?? "";
    assert.ok(prompt.includes(question.problem_statement));
    for (const heading of [sections.answer, sections.points, ...sections.notes]) {
      assert.ok(prompt.includes(`${heading}:`), `${type} prompt is missing ${heading}`);
    }
  }
  assert.match(buildModeSolutionPrompt("sql", question) ?? "", /SAMPLE DATA:\n1, 100/);
  assert.doesNotMatch(buildModeSolutionPrompt("system_design", question) ?? "", /SAMPLE DATA/);
  assert.match(buildModeSolutionPrompt("behavioral", question) ?? "", /Do not invent/);
});

test("request builders use the mode's prompts when given and the coding ones otherwise", () => {
  const instruction = buildExtractionInstruction("system_design") ?? "";
  const extraction = buildExtractionRequest({
    provider: "openai",
    language: "markdown",
    imageDataList: [],
    instruction
  });
  assert.equal(extraction.messages[0].content, instruction);
  const coding = buildExtractionRequest({ provider: "openai", language: "python", imageDataList: [] });
  assert.match(String(coding.messages[0].content), /coding challenge interpreter/);

  const user = buildModeSolutionPrompt("sql", question) ?? "";
  const solution = buildSolutionRequest({
    provider: "openai",
    problemInfo: question,
    language: "sql",
    prompt: { system: MODE_SYSTEM_PROMPT, user }
  });
  assert.equal(solution.messages[0].content, MODE_SYSTEM_PROMPT);
  assert.equal(solution.messages[1].content, user);
  const codingSolution = buildSolutionRequest({
    provider: "openai",
    problemInfo: question,
    language: "python"
  });
  assert.match(String(codingSolution.messages[0].content), /coding interview assistant/);
});

test("parseModeSolutionResponse reads the answer block, bullets, and both notes", () => {
  const response = [
    "**Query:**",
    "```sql",
    "SELECT MAX(salary) FROM Employee",
    "WHERE salary < (SELECT MAX(salary) FROM Employee);",
    "```",
    "",
    "## How it works",
    "- The subquery finds the top salary.",
    "2. The outer query finds the best one below it.",
    "",
    "3. Performance and indexes: Two scans; an index on salary makes both cheap.",
    "",
    "Edge cases:",
    "Returns NULL when there is one salary.",
    "Ties count once."
  ].join("\n");
  assert.deepEqual(parseModeSolutionResponse("sql", response), {
    code: "SELECT MAX(salary) FROM Employee\nWHERE salary < (SELECT MAX(salary) FROM Employee);",
    thoughts: ["The subquery finds the top salary.", "The outer query finds the best one below it."],
    time_complexity: "Two scans; an index on salary makes both cheap.",
    space_complexity: "Returns NULL when there is one salary.\nTies count once."
  });
});

test("parseModeSolutionResponse copes with a missing fence and missing sections", () => {
  const unfenced = parseModeSolutionResponse(
    "system_design",
    "Design:\nClients -> API -> queue -> workers\n\nKey decisions:\n- Queue for bursts"
  );
  assert.equal(unfenced?.code, "Clients -> API -> queue -> workers");
  assert.deepEqual(unfenced?.thoughts, ["Queue for bursts"]);
  assert.equal(unfenced?.time_complexity, "");

  const bare = parseModeSolutionResponse("behavioral", "Just talk about a conflict.");
  assert.equal(bare?.code, "Just talk about a conflict.");
  assert.deepEqual(bare?.thoughts, []);
});

test("parseModeSolutionResponse keeps a note whose sentence starts like another heading", () => {
  const parsed = parseModeSolutionResponse(
    "sql",
    [
      "Query:",
      "```sql",
      "SELECT 1;",
      "```",
      "How it works:",
      "- One row.",
      "Performance and indexes:",
      "Constant time.",
      "Edge cases matter little here, so no index is needed.",
      "### Edge cases",
      "None."
    ].join("\n")
  );
  assert.equal(
    parsed?.time_complexity,
    "Constant time.\nEdge cases matter little here, so no index is needed."
  );
  assert.equal(parsed?.space_complexity, "None.");

  const windows = parseModeSolutionResponse(
    "sql",
    "Query:\r\n```sql\r\nSELECT 1;\r\n```\r\n## How it works ##\r\n- One row.\r\n" +
      "**Performance and indexes**\r\nConstant time.\r\n## Edge cases\r\nNone."
  );
  assert.deepEqual(windows?.thoughts, ["One row."]);
  assert.equal(windows?.time_complexity, "Constant time.");
  assert.equal(windows?.space_complexity, "None.");
});

test("history files a non-coding question under the given topic", () => {
  const entry = createEntry(question, "sql", "SELECT 1", 1, ["sql"]);
  assert.deepEqual(entry?.topics, ["sql"]);
  assert.notDeepEqual(createEntry(question, "sql", "SELECT 1", 1, [])?.topics, []);
});
