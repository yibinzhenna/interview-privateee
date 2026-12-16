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

function parseClockSeconds(clock: string): number {
  const match = clock.match(/(\d+):(\d\d)/);
  assert.ok(match, `expected a clock value in ${JSON.stringify(clock)}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function launchApp(home: string) {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !/_API_KEY$/.test(key)) env[key] = value;
  }
  return electron.launch({
    args: [path.join(repoRoot, "dist-electron", "main.js"), "--no-sandbox"],
    cwd: repoRoot,
    env: {
      ...env,
      NODE_ENV: "production",
      INTERVIEW_CODER_DATA_DIR: home
    }
  });
}

test("Settings provider and model choices work from the keyboard", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ apiProvider: "openai" }));

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    const settings = page.getByRole("dialog", { name: "API Settings" });
    await settings.waitFor();

    const provider = settings.getByRole("radiogroup", { name: "API Provider" });
    const apiKey = settings.getByLabel("OpenAI API Key", { exact: true });
    await apiKey.focus();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await provider.getByRole("radio", { name: "OpenAI", checked: true })
      .evaluate((option) => option === document.activeElement && option.matches(":focus-visible")), true);

    await page.keyboard.press("ArrowLeft");
    assert.equal(await provider.getByRole("radio", { name: "Local / Custom", checked: true })
      .evaluate((option) => option === document.activeElement), true);
    await settings.getByLabel("Base URL").waitFor();
    assert.equal(await settings.getByRole("radiogroup", { name: "Problem Extraction" }).count(), 0);

    // Focus unchecked items directly to exercise activation separately from arrow selection.
    await provider.getByRole("radio", { name: "Gemini", checked: false }).focus();
    await page.keyboard.press("Enter");
    await provider.getByRole("radio", { name: "Gemini", checked: true }).waitFor();
    await provider.getByRole("radio", { name: "OpenAI", checked: false }).focus();
    await page.keyboard.press("Space");
    await provider.getByRole("radio", { name: "OpenAI", checked: true }).waitFor();
    await page.keyboard.press("Tab");
    assert.equal(await apiKey.evaluate((input) => input === document.activeElement), true);

    const extraction = settings.getByRole("radiogroup", { name: "Problem Extraction" });
    const solution = settings.getByRole("radiogroup", { name: "Solution Generation" });
    await settings.getByRole("button", { name: "API Keys", exact: true }).focus();
    await page.keyboard.press("Tab");
    assert.equal(await extraction.getByRole("radio", { name: "gpt-4o", exact: true, checked: true })
      .evaluate((option) => option === document.activeElement && option.matches(":focus-visible")), true);

    await page.keyboard.press("ArrowDown");
    assert.equal(await extraction.getByRole("radio", { name: "gpt-4o-mini", checked: true })
      .evaluate((option) => option === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await solution.getByRole("radio", { name: "gpt-4o", exact: true, checked: true })
      .evaluate((option) => option === document.activeElement), true);
    await page.keyboard.press("Shift+Tab");
    assert.equal(await extraction.getByRole("radio", { name: "gpt-4o-mini", checked: true })
      .evaluate((option) => option === document.activeElement), true);

    await extraction.getByRole("radio", { name: "gpt-4o", exact: true, checked: false }).focus();
    await page.keyboard.press("Enter");
    await extraction.getByRole("radio", { name: "gpt-4o", exact: true, checked: true }).waitFor();
    await extraction.getByRole("radio", { name: "gpt-4o-mini", checked: false }).focus();
    await page.keyboard.press("Space");
    await extraction.getByRole("radio", { name: "gpt-4o-mini", checked: true }).waitFor();
  } finally {
    await app.close();
  }
});

test("the workspace fits resized content and the title bar can quit the app", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({
    apiProvider: "custom",
    customBaseUrl: "http://127.0.0.1:1/v1"
  }));

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    const mockInterview = page.getByRole("button", { name: "Mock interview", exact: true });
    await mockInterview.waitFor();
    await page.getByRole("button", { name: "Minimize window", exact: true }).waitFor();
    const maximize = page.getByRole("button", { name: "Maximize window", exact: true });
    const titleBar = page.getByRole("banner");
    const dragRegion = () => titleBar.evaluate((bar) =>
      getComputedStyle(bar).getPropertyValue("-webkit-app-region")
    );
    await maximize.waitFor();
    assert.equal(await dragRegion(), "drag");

    if (process.platform === "win32") {
      await maximize.click();
      const restore = page.getByRole("button", { name: "Restore window", exact: true });
      await restore.waitFor();
      assert.notEqual(await dragRegion(), "drag");
      await restore.click();
      await maximize.waitFor();
      assert.equal(await dragRegion(), "drag");
    }

    const question = page.locator("#typed-question");
    const availableHeight = await app.evaluate(({ BrowserWindow, screen }) => {
      const bounds = BrowserWindow.getAllWindows()[0].getBounds();
      const area = screen.getDisplayMatching(bounds).workArea;
      return area.y + area.height - bounds.y;
    });
    const originalHeight = await page.evaluate(() => window.innerHeight);
    const buttonBottom = (await mockInterview.boundingBox())!;
    await question.evaluate((el, room) => {
      const height = el.getBoundingClientRect().height;
      el.style.height = `${Math.min(570, Math.floor(height + room - 24))}px`;
    }, availableHeight - buttonBottom.y - buttonBottom.height);
    await page.waitForFunction((height) => window.innerHeight > height, originalHeight);
    const { actionBottom, viewportBottom, scrollTop } = await mockInterview.evaluate((button) => {
      const viewport = button.closest("main")!;
      return {
        actionBottom: button.getBoundingClientRect().bottom,
        viewportBottom: viewport.getBoundingClientRect().bottom,
        scrollTop: viewport.scrollTop
      };
    });
    assert.ok(actionBottom <= viewportBottom, "The mock interview button should fit without scrolling");
    assert.equal(scrollTop, 0);

    if (process.platform === "linux") {
      const { top, bottom } = await app.evaluate(({ BrowserWindow, screen }) => {
        const window = BrowserWindow.getAllWindows()[0];
        const area = screen.getDisplayMatching(window.getBounds()).workArea;
        const top = area.y + Math.floor(area.height / 4);
        window.setPosition(area.x, top);
        return { top, bottom: area.y + area.height };
      });
      await question.evaluate((el) => { el.style.height = `${screen.availHeight * 2}px`; });
      await page.waitForFunction((height) => window.innerHeight === height, bottom - top);
      const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
      assert.equal(bounds.y, top);
      assert.equal(bounds.y + bounds.height, bottom);
      const scrolledActionBottom = await mockInterview.evaluate((button) => {
        const viewport = button.closest("main")!;
        viewport.scrollTop = viewport.scrollHeight;
        return button.getBoundingClientRect().bottom;
      });
      assert.ok(bounds.y + scrolledActionBottom <= bottom, "The bottom action should scroll into view on-screen");
    }

    await Promise.all([
      app.waitForEvent("close", { timeout: 5_000 }),
      page.getByRole("button", { name: "Close window", exact: true }).click()
    ]);
  } finally {
    await app.close();
  }
});

test("Settings preserves saved and edited model IDs across provider switches", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const configPath = path.join(home, "config.json");
  const savedModels = {
    extractionModel: "local-vision",
    solutionModel: "local-code",
    debuggingModel: "local-debug"
  };
  const editedModels = {
    extractionModel: "edited-vision",
    solutionModel: "edited-code",
    debuggingModel: "edited-debug"
  };
  fs.writeFileSync(configPath, JSON.stringify({ apiProvider: "custom", ...savedModels }));

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Mock interview", exact: true }).waitFor();
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send("show-settings-dialog");
    });
    const settings = page.getByRole("dialog", { name: "API Settings" });
    const provider = settings.getByRole("radiogroup", { name: "API Provider" });
    const openai = provider.getByRole("radio", { name: "OpenAI", exact: true });
    const custom = provider.getByRole("radio", { name: "Local / Custom" });
    const extraction = settings.getByLabel("Problem Extraction model");
    const solution = settings.getByLabel("Solution Generation model");
    const debugging = settings.getByLabel("Debugging model");
    const readModels = async () => ({
      extractionModel: await extraction.inputValue(),
      solutionModel: await solution.inputValue(),
      debuggingModel: await debugging.inputValue()
    });
    assert.deepEqual(await readModels(), savedModels);

    await openai.click();
    const openaiExtraction = settings.getByRole("radiogroup", { name: "Problem Extraction" });
    await openaiExtraction.getByRole("radio", { name: "gpt-4o", exact: true, checked: true }).waitFor();
    const openaiModel = openaiExtraction.getByRole("radio", { name: "gpt-4o-mini" });
    await openaiModel.click();
    await custom.click();
    const restoredSavedModels = await readModels();

    await extraction.fill(editedModels.extractionModel);
    await solution.fill(editedModels.solutionModel);
    await debugging.fill(editedModels.debuggingModel);
    await openai.click();
    const restoredOpenaiModel = await openaiModel.getAttribute("aria-checked");
    await custom.click();
    const restoredEditedModels = await readModels();

    await settings.getByRole("button", { name: "Save Settings" }).click();
    await page.getByText("Settings saved", { exact: true }).first().waitFor();
    const { apiProvider, extractionModel, solutionModel, debuggingModel } =
      JSON.parse(fs.readFileSync(configPath, "utf8"));
    assert.deepEqual({
      restoredSavedModels,
      restoredOpenaiModel,
      restoredEditedModels,
      savedConfig: { apiProvider, extractionModel, solutionModel, debuggingModel }
    }, {
      restoredSavedModels: savedModels,
      restoredOpenaiModel: "true",
      restoredEditedModels: editedModels,
      savedConfig: { apiProvider: "custom", ...editedModels }
    });
  } finally {
    await app.close();
  }
});

test("Settings reports a failed save and keeps the edits", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  const configPath = path.join(home, "config.json");
  fs.writeFileSync(configPath, JSON.stringify({
    apiProvider: "custom",
    customBaseUrl: "http://127.0.0.1:1/v1",
    questionType: "coding"
  }));
  fs.chmodSync(configPath, 0o444);
  t.after(() => {
    fs.chmodSync(configPath, 0o644);
    fs.rmSync(home, { recursive: true, force: true });
  });

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Mock interview", exact: true }).waitFor();
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send("show-settings-dialog");
    });
    const questionType = page.getByLabel("Question type");
    await questionType.selectOption("sql");
    await page.getByRole("button", { name: "Save Settings" }).click();

    const toastTitle = page.getByText(/^Settings (not )?saved$/).first();
    await toastTitle.waitFor();
    assert.equal(await toastTitle.textContent(), "Settings not saved");
    await page.getByRole("alert").filter({ hasText: "Could not write your settings to disk" }).waitFor();
    assert.equal(await questionType.inputValue(), "sql", "the dialog stays open with the edit");
    assert.equal(JSON.parse(fs.readFileSync(configPath, "utf8")).questionType, "coding");
  } finally {
    await app.close();
  }
});

test("History updates the due count while the app is idle", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({
    apiProvider: "custom",
    customBaseUrl: "http://127.0.0.1:1/v1"
  }));
  const saved = createEntry(
    { problem_statement: "Reverse a string." },
    "python",
    "def reverse(s):\n    return s[::-1]",
    Date.now()
  );
  assert.ok(saved);
  fs.writeFileSync(path.join(home, "history.json"), JSON.stringify([saved]));

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    await page.clock.install({ time: saved.createdAt });
    await page.clock.pauseAt(saved.dueAt - 1_000);
    await page.reload();

    await page.getByRole("button", { name: "History (0 due of 1)", exact: true }).waitFor();
    await page.clock.runFor(1_000);
    await page.getByRole("button", { name: "History (1 due of 1)", exact: true }).waitFor({ timeout: 5_000 });
  } finally {
    await app.close();
  }
});

test("deleting all saved history requires explicit confirmation", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({
    apiProvider: "custom",
    customBaseUrl: "http://127.0.0.1:1/v1"
  }));
  const saved = ["Reverse a string.", "Find the maximum."].map((problem_statement) =>
    createEntry({ problem_statement }, "python", "pass", Date.now())
  );
  const historyPath = path.join(home, "history.json");
  const savedHistory = JSON.stringify(saved);
  fs.writeFileSync(historyPath, savedHistory);

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    const showHistory = page.getByRole("button", { name: /^History \(/ });
    const hideHistory = page.getByRole("button", { name: "Hide history", exact: true });
    const deleteAll = page.getByRole("button", { name: "Delete all history", exact: true });
    const confirm = page.getByRole("button", { name: "Confirm delete all", exact: true });
    const cancel = page.getByRole("button", { name: "Cancel", exact: true });

    await showHistory.click();
    await deleteAll.click();
    await confirm.waitFor();
    await cancel.waitFor();
    assert.equal(fs.readFileSync(historyPath, "utf8"), savedHistory);

    await cancel.click();
    await deleteAll.waitFor();
    await confirm.waitFor({ state: "hidden" });
    assert.equal(fs.readFileSync(historyPath, "utf8"), savedHistory);

    await deleteAll.click();
    await hideHistory.click();
    await showHistory.click();
    await deleteAll.waitFor();
    await confirm.waitFor({ state: "hidden" });

    await deleteAll.click();
    await confirm.click();
    await hideHistory.waitFor({ state: "hidden" });
    assert.equal(fs.existsSync(historyPath), false);
    assert.equal(await showHistory.count(), 0);

    fs.writeFileSync(historyPath, savedHistory);
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler("clear-history");
      ipcMain.handle("clear-history", () => ({ success: false, error: "Could not update your history." }));
    });
    await page.reload();
    await showHistory.click();
    await deleteAll.click();
    await confirm.click();
    await page.getByRole("alert").filter({ hasText: "Could not update your history." }).waitFor();
    await deleteAll.waitFor();
    await confirm.waitFor({ state: "hidden" });
    assert.equal(fs.readFileSync(historyPath, "utf8"), savedHistory);
  } finally {
    await app.close();
  }
});

test("retrying a failed mock interview reply keeps one candidate turn", async (t) => {
  const message = "Can the inputs be negative?";
  const isReplyPrompt = (prompt: string) => prompt.includes("running a coding interview");
  let replyAttempts = 0;
  const server = await startFakeModelServer({
    shouldFail: (prompt) => isReplyPrompt(prompt) && ++replyAttempts === 1
  });
  t.after(() => server.close());
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({
    apiProvider: "custom",
    customBaseUrl: server.baseUrl,
    extractionModel: FAKE_MODEL,
    solutionModel: FAKE_MODEL
  }));

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Mock interview", exact: true }).click();
    await page.getByRole("button", { name: "Start interview" }).click();
    await page.getByText(MOCK_PROBLEM.statement).waitFor();

    const reply = page.getByLabel("Message to the interviewer");
    const send = page.getByRole("button", { name: "Send", exact: true });
    const candidateTurn = page.locator("pre").and(page.getByText(message, { exact: true }));
    await reply.fill(message);
    await send.click();
    await page.getByRole("alert").filter({ hasText: "Test model rejected the question" }).waitFor();
    const failedDraft = await reply.inputValue();
    const failedTranscriptTurns = await candidateTurn.count();

    // Reproduce re-entering the same message if the failed send cleared it.
    if (failedDraft === "") await reply.fill(message);
    await send.click();
    await page.getByText(INTERVIEWER_REPLY).waitFor();

    const replyPrompts = server.prompts.filter(isReplyPrompt);
    assert.deepEqual({
      failedDraft,
      failedTranscriptTurns,
      sentDraft: await reply.inputValue(),
      sentTranscriptTurns: await candidateTurn.count(),
      providerCandidateTurns: replyPrompts.map(
        (prompt) => prompt.split(`CANDIDATE: ${message}`).length - 1
      )
    }, {
      failedDraft: message,
      failedTranscriptTurns: 0,
      sentDraft: "",
      sentTranscriptTurns: 1,
      providerCandidateTurns: [1, 1]
    });
  } finally {
    await app.close();
  }
});

test("mock interview grading receives the full 42-turn transcript", async (t) => {
  const code = "def largest(a, b, c):\n    return max(a, b, c)";
  const messages = [
    code,
    ...Array.from({ length: 20 }, (_, i) => `Follow-up ${i + 1}: It takes constant time.`)
  ];
  const grade = (prompt: string) => prompt.includes(`CANDIDATE: ${code}`) ? SCORECARD : {
    ...SCORECARD,
    scores: { ...SCORECARD.scores, correctness: 1 },
    verdict: "no hire",
    summary: "No candidate code was included in the grading request.",
    strengths: ["Discussed time complexity."],
    improvements: ["Provide a working solution."]
  };
  const server = await startFakeModelServer({ scorecardForPrompt: grade });
  t.after(() => server.close());
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "interview-e2e-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({
    apiProvider: "custom",
    customBaseUrl: server.baseUrl,
    extractionModel: FAKE_MODEL,
    solutionModel: FAKE_MODEL
  }));

  const app = await launchApp(home);
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Mock interview", exact: true }).click();
    await page.getByRole("button", { name: "Start interview" }).click();
    await page.getByText(MOCK_PROBLEM.statement).waitFor();

    const reply = page.getByLabel("Message to the interviewer");
    const send = page.getByRole("button", { name: "Send", exact: true });
    const replies = page.getByText(INTERVIEWER_REPLY, { exact: true });
    for (const [index, message] of messages.entries()) {
      await reply.fill(message);
      await send.click();
      await replies.nth(index).waitFor();
    }
    assert.equal(await replies.count(), 21);
    await page.getByText(code, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Finish and get scorecard" }).click();
    await page.getByText("Scorecard:").waitFor();
    if (process.env.MOCK_GRADING_SCREENSHOT) {
      await page.getByText("Scorecard:").scrollIntoViewIfNeeded();
      await page.getByText("Correctness:", { exact: false }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: process.env.MOCK_GRADING_SCREENSHOT });
    }

    const prompt = server.prompts.find((item) => item.includes("writing up a coding interview"));
    const transcript = messages.map((message) => (
      `CANDIDATE: ${message}\n\nINTERVIEWER: ${INTERVIEWER_REPLY}`
    )).join("\n\n");
    assert.ok(prompt?.includes(`FULL CONVERSATION:\n${transcript}\n\nReturn ONLY`),
      "the grading request should contain the opening code and all 42 turns");
    await page.getByText("Correctness: 5/5").waitFor();
    await page.getByText(SCORECARD.strengths[0]).waitFor();
  } finally {
    await app.close();
  }
});

test("a typed question is solved, checked against its example, and answers a follow-up", async () => {
  const server = await startFakeModelServer({
    scorecardDelayMs: 3000,
    shouldFail: (prompt) => prompt.includes(rejectedQuestion)
  });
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

  const app = await launchApp(home);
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

    const draft = "It uses O(1) time and O(1) space.";
    await page.getByLabel("Message to the interviewer").fill(draft);
    const timer = page.getByRole("timer");
    const timerBeforeFinish = (await timer.textContent()) ?? "";
    const usedBeforeFinish = 30 * 60 - parseClockSeconds(timerBeforeFinish);
    await page.getByRole("button", { name: "Finish and get scorecard" }).click();
    await page.getByRole("button", { name: "Writing the scorecard..." }).waitFor();
    const timerAtScoringStart = (await timer.textContent()) ?? "";
    await page.waitForTimeout(1500);
    const timerDuringScoring = (await timer.textContent()) ?? "";
    assert.equal(
      timerDuringScoring,
      timerAtScoringStart,
      "the mock interview timer stays frozen while the model writes the scorecard"
    );
    await page.getByText("Scorecard:").waitFor();
    const timerOnScorecard = (await timer.textContent()) ?? "";
    const usedOnScorecard = parseClockSeconds(timerOnScorecard);
    assert.equal(
      usedOnScorecard,
      30 * 60 - parseClockSeconds(timerAtScoringStart),
      `scorecard time (${timerOnScorecard}) should match the frozen clock at Finish (${timerAtScoringStart})`
    );
    assert.ok(
      usedOnScorecard <= usedBeforeFinish + 1,
      `scorecard time (${timerOnScorecard}) should exclude the 3s grading delay (was ${timerBeforeFinish} before Finish)`
    );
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
    assert.ok(
      server.prompts.some(
        (prompt) =>
          prompt.includes("writing up a coding interview") &&
          prompt.includes(`INTERVIEWER: ${INTERVIEWER_REPLY}\n\nCANDIDATE: ${draft}`)
      ),
      "the scorecard request included the unsent draft as the final candidate turn"
    );
    await page.getByText(draft, { exact: true }).waitFor();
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
