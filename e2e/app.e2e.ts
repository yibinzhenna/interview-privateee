import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import { createEntry } from "../electron/history";
import {
  FAKE_MODEL,
  FOLLOW_UP_ANSWER,
  INTERVIEWER_REPLY,
  MOCK_PROBLEM,
  SCORECARD,
  startFakeModelServer
} from "./fakeModelServer";

const repoRoot = path.resolve(__dirname, "..", "..");
const rejectedQuestion = "Find a path through the rejected graph.";

test("a typed question is solved, checked against its example, and answers a follow-up", async () => {
  const server = await startFakeModelServer((prompt) => prompt.includes(rejectedQuestion));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  const config = {
    apiKey: "",
    apiProvider: "custom",
    customBaseUrl: server.baseUrl,
    extractionModel: FAKE_MODEL,
    solutionModel: FAKE_MODEL,
    debuggingModel: FAKE_MODEL,
    language: "python",
    opacity: 1,
    verifySolutions: true,
    coachMode: false,
    saveHistory: true,
    questionType: "coding"
  };
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify(config));

  const saved = createEntry(
    { problem_statement: "Reverse a string." },
    "python",
    "def reverse(s):\n    return s[::-1]",
    Date.now()
  );
  fs.writeFileSync(path.join(home, "history.json"), JSON.stringify([saved]));

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !/_API_KEY$/.test(key)) env[key] = value;
  }
  const app = await electron.launch({
    args: [path.join(repoRoot, "dist-electron", "main.js"), "--no-sandbox"],
    cwd: repoRoot,
    env: {
      ...env,
      NODE_ENV: "production",
      INTERVIEW_CODER_DATA_DIR: home
    }
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(60_000);

    const exportPath = path.join(home, "cards.txt");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath });
    }, exportPath);
    await page.getByRole("button", { name: /^History \(/ }).click();
    await page.getByRole("button", { name: "Export for Anki" }).click();
    await page.getByText(/Saved 1 problem to .*cards\.txt/).waitFor();
    assert.match(fs.readFileSync(exportPath, "utf8"), /^#separator:tab\n[\s\S]*Reverse a string/);

    // Saving Settings keeps the window (and anything in progress) instead of reloading it.
    await page.evaluate(() => {
      (window as unknown as { __notReloaded?: boolean }).__notReloaded = true;
    });
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send("show-settings-dialog");
    });
    await page.getByText("API Key (optional)").waitFor();
    await page.getByRole("button", { name: "Save Settings" }).click();
    await page.getByText("Settings saved").first().waitFor();
    assert.equal(
      await page.evaluate(() => (window as unknown as { __notReloaded?: boolean }).__notReloaded),
      true,
      "saving settings did not reload the window"
    );

    await page.getByRole("button", { name: "Mock interview", exact: true }).click();
    await page.getByRole("button", { name: "Start interview" }).click();
    await page.getByText(MOCK_PROBLEM.statement).waitFor();
    await page.getByRole("timer").getByText(/^\d+:\d\d left$/).waitFor();
    await page.getByLabel("Message to the interviewer").fill("return max(a, b, c)");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page.getByText(INTERVIEWER_REPLY).waitFor();

    await page.locator("#typed-question").fill(rejectedQuestion);
    await page.getByRole("button", { name: "Solve", exact: true }).click();
    await page.getByRole("button", { name: "Solve", exact: true }).waitFor();
    assert.ok(server.prompts.some((prompt) => prompt.includes(rejectedQuestion)));
    assert.equal(
      await page.getByText(INTERVIEWER_REPLY).isVisible(),
      true,
      "typed Solve failure removed the mock interview transcript"
    );
    await page.getByText("return max(a, b, c)").waitFor();
    await page.getByRole("timer").getByText(/^\d+:\d\d left$/).waitFor();
    await page.getByRole("alert").filter({ hasText: "Test model rejected the question" }).waitFor();

    await page.getByRole("button", { name: "Finish and get scorecard" }).click();
    await page.getByText("Scorecard:").waitFor();
    await page.getByText("Correctness: 5/5").waitFor();
    await page.getByText(SCORECARD.improvements[0]).waitFor();
    assert.ok(
      server.prompts.some(
        (prompt) =>
          prompt.includes("writing up a coding interview") &&
          prompt.includes("CANDIDATE: return max(a, b, c)") &&
          prompt.includes(`INTERVIEWER: ${INTERVIEWER_REPLY}`)
      ),
      "the scorecard request carried the whole conversation"
    );
    await page.getByRole("button", { name: "Hide mock interview" }).click();

    await page.locator("#typed-question").fill("Add two numbers. Example: add(2, 3) returns 5.");
    await page.getByRole("button", { name: "Solve", exact: true }).click();

    await page.getByText("Passed 1/1 examples").waitFor();
    await page.getByText("return a + b").first().waitFor();

    await page.getByRole("button", { name: "Try random inputs" }).click();
    await page.getByText("Matched a brute-force version on 50 random inputs.").waitFor();

    await page.getByLabel("Follow-up question").fill("why is this fast?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.getByText(FOLLOW_UP_ANSWER).waitFor();

    assert.ok(
      server.prompts.some((prompt) => prompt.includes("Add two numbers")),
      "the typed question reached the model server"
    );
    assert.match(
      fs.readFileSync(path.join(home, "history.json"), "utf8"),
      /Add two numbers/,
      "history was saved in the test's own data directory"
    );
    assert.ok(
      server.prompts.some((prompt) => prompt.includes("Write a test harness")),
      "the solution was run against the example"
    );
  } finally {
    await app.close();
    await server.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
