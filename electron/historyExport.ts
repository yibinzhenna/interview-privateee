// historyExport.ts
// Turns the saved history into a Markdown document or an Anki import file.
// Pure functions, no Electron or file-system dependencies.
import type { HistoryEntry } from "./history";

export const EXPORT_FORMATS = ["markdown", "anki"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export function isExportFormat(value: unknown): value is ExportFormat {
  return typeof value === "string" && (EXPORT_FORMATS as readonly string[]).includes(value);
}

export const EXPORT_FILES: Record<ExportFormat, { name: string; extension: string; label: string }> = {
  markdown: { name: "interview-history.md", extension: "md", label: "Markdown" },
  anki: { name: "interview-history-anki.txt", extension: "txt", label: "Anki import file" }
};

function day(time: number): string {
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? "unknown" : date.toISOString().slice(0, 10);
}

/** A fence longer than any run of backticks in the code, so the code cannot close it. */
function fenceFor(code: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  return "`".repeat(Math.max(3, longest + 1));
}

function fenced(text: string, language = ""): string {
  const fence = fenceFor(text);
  return `${fence}${language.replace(/[^\w+#-]/g, "")}\n${text.replace(/\s+$/, "")}\n${fence}`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function historyToMarkdown(entries: HistoryEntry[], now: number): string {
  const parts = [
    `# Interview practice history`,
    `Exported ${day(now)}. ${entries.length} problem${entries.length === 1 ? "" : "s"}.`
  ];
  for (const entry of entries) {
    parts.push(`## ${oneLine(entry.title).replace(/^#+\s*/, "") || "Untitled problem"}`);
    parts.push(
      [
        `- Topics: ${entry.topics.join(", ") || "other"}`,
        `- Solved: ${day(entry.createdAt)}`,
        `- Reviews: ${entry.reviewCount} (${entry.struggles} with difficulty)`,
        `- Next review: ${day(entry.dueAt)}`
      ].join("\n")
    );
    parts.push(`### Problem`, fenced(entry.problem_statement, "text"));
    if (entry.constraints) parts.push(`### Constraints`, fenced(entry.constraints, "text"));
    if (entry.example_input || entry.example_output) {
      parts.push(
        `### Example`,
        fenced(
          `Input: ${entry.example_input ?? ""}\nOutput: ${entry.example_output ?? ""}`,
          "text"
        )
      );
    }
    parts.push(`### Solution (${oneLine(entry.language) || "code"})`, fenced(entry.code, entry.language));
  }
  return `${parts.join("\n\n")}\n`;
}

function html(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** One Anki field: HTML on a single line. A tab separates the fields, so tabs become entities. */
function field(markup: string): string {
  return markup.replace(/\r\n?/g, "\n").replace(/\n/g, "<br>").replace(/\t/g, "&#9;");
}

function pre(text: string): string {
  return `<pre style="text-align:left">${html(text.replace(/\s+$/, ""))}</pre>`;
}

function tag(topic: string): string {
  return topic.trim().replace(/\s+/g, "-").replace(/[^\w:-]/g, "");
}

/**
 * A text file for Anki's File > Import: one card per problem, with the problem on the front
 * and the solution on the back. The header lines tell Anki how to read it.
 */
export function historyToAnki(entries: HistoryEntry[]): string {
  const lines = ["#separator:tab", "#html:true", "#columns:Front\tBack\tTags", "#tags column:3"];
  for (const entry of entries) {
    const front = [`<b>${html(oneLine(entry.title))}</b>`, pre(entry.problem_statement)];
    if (entry.constraints) front.push(`<b>Constraints</b>`, pre(entry.constraints));
    if (entry.example_input || entry.example_output) {
      front.push(
        `<b>Example</b>`,
        pre(`Input: ${entry.example_input ?? ""}\nOutput: ${entry.example_output ?? ""}`)
      );
    }
    const back = [`<b>${html(oneLine(entry.language) || "Solution")}</b>`, pre(entry.code)];
    const tags = ["interview-coder", ...entry.topics.map(tag).filter(Boolean)];
    lines.push([field(front.join("")), field(back.join("")), tags.join(" ")].join("\t"));
  }
  return `${lines.join("\n")}\n`;
}

export function exportHistory(format: ExportFormat, entries: HistoryEntry[], now: number): string {
  return format === "anki" ? historyToAnki(entries) : historyToMarkdown(entries, now);
}
