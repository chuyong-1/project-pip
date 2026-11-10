// Real misses from 2026-11-10 evening, offline. Run: node test/screen.test.js
//  - "open it" said the Tic Tac Toe folder was open in VS Code, but nothing opened (spaces in the path broke cmd).
//  - "why can i scroll infinitely": PgUp kept counting past the top of the chat.
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-screen-"));
const L = await import("../src/laptop.js");
const store = await import("../src/store.js");

// 1. VS Code gets one quoted command line, so paths with spaces (and & or brackets) survive cmd.
const line = L.vscodeCommandLine(["C:\\Users\\me\\Desktop\\Tic Tac Toe"], "C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\bin\\code.cmd");
assert.equal(line, '""C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\bin\\code.cmd" "C:\\Users\\me\\Desktop\\Tic Tac Toe""');
assert.ok(!L.vscodeCommandLine(['a"b']).includes('a"b'), "a stray quote can't break out");

// 2. When VS Code doesn't open, Pip says so instead of "Opened".
const dir = path.join(os.homedir(), `pip test ${Date.now()}`);
fs.mkdirSync(dir, { recursive: true });
try {
  L.__setVscodeLauncher(async () => ({ ok: false, why: "'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft' is not recognized" }));
  await assert.rejects(L.open(`vscode ${dir}`), /VS Code didn't open/);
  const opened = [];
  L.__setVscodeLauncher(async (args) => (opened.push(args), { ok: true }));
  assert.match(await L.open(`vscode ${dir}`), /Opened the whole pip test \d+ folder in VS Code/);
  assert.equal(opened[0][0], dir);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. PgUp stops at the top of the chat, so one PgDn starts coming back down right away.
{
  for (let i = 1; i <= 8; i++) store.rememberExchange(`message number ${i}`, `answer number ${i}`, "terminal", "pip", null, []);
  const React = (await import("react")).default;
  const { render } = await import("ink-testing-library");
  const { App } = await import("../src/tui.js");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const app = render(React.createElement(App));
  await wait(300);
  const frame = () => app.lastFrame().replace(/\x1b\[[0-9;]*m/g, "");
  assert.match(frame(), /answer number 8/, "starts at the newest");
  for (let i = 0; i < 30; i++) {
    app.stdin.write("\x1b[5~"); // PgUp, far more than needed
    await wait(15);
  }
  await wait(100);
  assert.match(frame(), /message number 1\b/, "PgUp reaches the top");
  const top = frame();
  app.stdin.write("\x1b[6~"); // one PgDn
  await wait(150);
  assert.notEqual(frame(), top, "one PgDn moves at once (before, it took as many PgDn as PgUp presses)");
  for (let i = 0; i < 6; i++) {
    app.stdin.write("\x1b[6~");
    await wait(15);
  }
  await wait(100);
  assert.match(frame(), /answer number 8/, "back at the newest");
  app.unmount();
}

console.log("All screen tests passed.");
process.exit(0);
