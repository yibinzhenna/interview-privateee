import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..", "..");

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

test("dead paywall and Supabase files are removed", () => {
  const forbiddenFiles = [
    "src/_pages/SubscribePage.tsx",
    "src/_pages/SubscribedApp.tsx",
    "src/lib/supabase.ts"
  ];

  for (const relPath of forbiddenFiles) {
    assert.equal(
      fs.existsSync(path.join(REPO_ROOT, relPath)),
      false,
      `Expected paywall/auth file to be deleted: ${relPath}`
    );
  }
});

test("package.json has no payment, paywall, or Supabase dependencies", () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")
  ) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  const allDeps = [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {})
  ];

  const forbiddenDepPatterns = [
    /supabase/i,
    /stripe/i,
    /paddle/i,
    /lemonsqueezy/i,
    /revenuecat/i
  ];

  for (const dep of allDeps) {
    for (const pattern of forbiddenDepPatterns) {
      assert.equal(
        pattern.test(dep),
        false,
        `Unexpected payment/paywall dependency in package.json: ${dep}`
      );
    }
  }
});

test("no subscription, credits, paywall, or Supabase gating exists in src/ or electron/", () => {
  const sourceFiles = [
    ...collectSourceFiles(path.join(REPO_ROOT, "src")),
    ...collectSourceFiles(path.join(REPO_ROOT, "electron")),
    path.join(REPO_ROOT, "env.d.ts")
  ].filter((filePath) => fs.existsSync(filePath));

  assert.ok(sourceFiles.length > 0, "Expected to scan app source files");

  const forbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
    { label: "Supabase reference", regex: /\bsupabase\b|VITE_SUPABASE_/i },
    { label: "Stripe reference", regex: /\bstripe\b/i },
    { label: "subscription portal/events", regex: /openSubscriptionPortal|open-subscription-portal|onSubscriptionUpdated|onSubscriptionPortalClosed|subscription-updated|subscription-portal-closed/ },
    { label: "SubscribePage / SubscribedApp", regex: /\bSubscribePage\b|\bSubscribedApp\b/ },
    { label: "credit gating/counters", regex: /__CREDITS__|OUT_OF_CREDITS|out-of-credits|onOutOfCredits|decrementCredits|decrement-credits|setInitialCredits|set-initial-credits|onCreditsUpdated|credits-updated|getCredits|credits\s*<=\s*0/ },
    { label: "paywall pricing copy", regex: /\$60\/month|need to subscribe/i }
  ];

  const violations: string[] = [];

  for (const filePath of sourceFiles) {
    const content = fs.readFileSync(filePath, "utf8");
    const relPath = path.relative(REPO_ROOT, filePath);
    for (const { label, regex } of forbiddenPatterns) {
      if (regex.test(content)) {
        violations.push(`${relPath}: matched forbidden pattern (${label})`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found paywall/subscription/credits gating:\n${violations.join("\n")}`
  );
});
