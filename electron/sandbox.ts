// Confines generated code: no network, and no writes outside its own folder.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type SandboxKind = "bwrap" | "sandbox-exec" | "none";

// Hidden from the sandboxed program even for reading.
const PRIVATE_DIRS = [".ssh", ".aws", ".gnupg", ".kube", ".docker", ".config/gcloud", ".netrc"];

function privatePaths(): string[] {
  const home = os.homedir();
  return PRIVATE_DIRS.map((name) => path.join(home, name)).filter((p) => fs.existsSync(p));
}

function realPath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

export function seatbeltProfile(dir: string, hidden: string[]): string {
  const quote = (p: string) => JSON.stringify(p);
  return [
    "(version 1)",
    "(allow default)",
    "(deny network*)",
    "(deny file-write*)",
    `(allow file-write* (subpath ${quote(dir)}) (regex #"^/dev/"))`,
    ...hidden.map((p) => `(deny file-read* (subpath ${quote(p)}))`)
  ].join("\n");
}

/** Rewrites a command so that it runs inside the given sandbox. */
export function wrapCommand(
  kind: SandboxKind,
  command: string,
  args: string[],
  dir: string
): { command: string; args: string[] } {
  if (kind === "bwrap") {
    const hide = privatePaths().flatMap((p) =>
      fs.statSync(p).isDirectory() ? ["--tmpfs", p] : ["--ro-bind", "/dev/null", p]
    );
    return {
      command: "bwrap",
      args: [
        "--ro-bind", "/", "/",
        "--dev", "/dev",
        "--proc", "/proc",
        // Sockets of host services (D-Bus, Docker, the display) live here.
        "--tmpfs", "/run",
        // NixOS keeps its system programs under /run.
        "--ro-bind-try", "/run/current-system", "/run/current-system",
        "--tmpfs", "/tmp",
        "--tmpfs", "/var/tmp",
        ...hide,
        "--bind", dir, dir,
        "--unshare-all",
        "--die-with-parent",
        "--new-session",
        "--chdir", dir,
        "--",
        command,
        ...args
      ]
    };
  }
  if (kind === "sandbox-exec") {
    const profile = seatbeltProfile(realPath(dir), privatePaths().map(realPath));
    return { command: "sandbox-exec", args: ["-p", profile, command, ...args] };
  }
  return { command, args };
}

function works(kind: SandboxKind): Promise<boolean> {
  const probe =
    process.platform === "darwin" ? "/usr/bin/true" : fs.existsSync("/bin/true") ? "/bin/true" : "true";
  const wrapped = wrapCommand(kind, probe, [], os.tmpdir());
  return new Promise((resolve) => {
    execFile(wrapped.command, wrapped.args, { timeout: 5000 }, (error) => resolve(!error));
  });
}

let detected: Promise<SandboxKind> | null = null;

/** The sandbox this machine can actually start, checked once by running it. */
export function detectSandbox(): Promise<SandboxKind> {
  detected ??= (async (): Promise<SandboxKind> => {
    if (process.env.INTERVIEW_CODER_NO_SANDBOX === "1") return "none";
    const candidate: SandboxKind =
      process.platform === "linux" ? "bwrap" : process.platform === "darwin" ? "sandbox-exec" : "none";
    return candidate !== "none" && (await works(candidate)) ? candidate : "none";
  })();
  return detected;
}
