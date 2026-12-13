import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import { FAKE_MODEL, FOLLOW_UP_ANSWER, startFakeModelServer } from "./fakeModelServer";

const repoRoot = path.resolve(__dirname, "..", "..");

test("a typed question is solved, checked against its example, and answers a follow-up", async () => {
  const server = await startFakeModelServer();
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
    assert.ok(
      fs.existsSync(path.join(home, "history.json")),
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
