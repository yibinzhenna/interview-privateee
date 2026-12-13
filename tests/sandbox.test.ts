import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectSandbox, seatbeltProfile, wrapCommand } from "../electron/sandbox";
import { runProgram } from "../electron/solutionVerifier";

test("wrapCommand leaves the command alone when there is no sandbox", () => {
  assert.deepEqual(wrapCommand("none", "python3", ["-I", "main.py"], "/tmp/x"), {
    command: "python3",
    args: ["-I", "main.py"]
  });
});

test("the bwrap command cuts the network and only lets the run folder be written", () => {
  const { command, args } = wrapCommand("bwrap", "python3", ["main.py"], "/tmp/x");
  assert.equal(command, "bwrap");
  assert.ok(args.includes("--unshare-all"));
  assert.deepEqual(args.slice(0, 3), ["--ro-bind", "/", "/"]);
  assert.deepEqual(args.slice(args.indexOf("--bind"), args.indexOf("--bind") + 3), ["--bind", "/tmp/x", "/tmp/x"]);
  assert.deepEqual(args.slice(args.indexOf("--") + 1), ["python3", "main.py"]);
});

test("the macOS profile denies the network, outside writes, and private folders", () => {
  const profile = seatbeltProfile("/private/tmp/x", ["/Users/me/.ssh"]);
  assert.match(profile, /\(deny network\*\)/);
  assert.match(profile, /\(deny file-write\*\)/);
  assert.match(profile, /\(allow file-write\* \(subpath "\/private\/tmp\/x"\)/);
  assert.match(profile, /\(deny file-read\* \(subpath "\/Users\/me\/.ssh"\)\)/);
});

test("a sandboxed run cannot reach the network or write outside its folder", async (t) => {
  const sandbox = await detectSandbox();
  if (sandbox === "none") {
    t.skip("no sandbox is available on this machine");
    return;
  }
  const outside = path.join(os.homedir(), `.sandbox-test-${process.pid}`);
  const source = `
const fs = require("fs");
const net = require("net");
fs.writeFileSync("inside.txt", "ok");
console.log("INSIDE", fs.readFileSync("inside.txt", "utf8"));
try {
  fs.writeFileSync(${JSON.stringify(outside)}, "escaped");
  console.log("OUTSIDE written");
} catch (error) {
  console.log("OUTSIDE blocked");
}
if (process.platform === "linux") console.log("RUN", fs.readdirSync("/run").length, "TMP", fs.readdirSync("/var/tmp").length);
const socket = net.connect({ host: "1.1.1.1", port: 53, timeout: 2000 });
socket.on("connect", () => { console.log("NETWORK open"); socket.destroy(); });
socket.on("timeout", () => { console.log("NETWORK blocked"); socket.destroy(); });
socket.on("error", () => console.log("NETWORK blocked"));
`;
  try {
    const output = await runProgram("javascript", source);
    assert.ok(output, "node is available");
    assert.equal(output.sandboxed, true);
    assert.match(output.stdout, /INSIDE ok/);
    assert.match(output.stdout, /OUTSIDE blocked/);
    assert.match(output.stdout, /NETWORK blocked/);
    if (sandbox === "bwrap") assert.match(output.stdout, /RUN 0 TMP 0\n/);
    assert.equal(fs.existsSync(outside), false);
  } finally {
    fs.rmSync(outside, { force: true });
  }
});
