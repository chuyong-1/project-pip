// Renders the terminal app at several window sizes and checks that every line fits the window and the whole screen
// fits its height (a line that's too long wraps and a screen that's too tall scrolls; both leave junk on screen).
// Also checks that a resize is picked up. Run: node test/layout.test.js   (no WhatsApp, no Claude)
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { EventEmitter } from "events";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-layout-"));
delete process.env.ANTHROPIC_API_KEY;
const React = (await import("react")).default;
const { render } = await import("ink");
const stringWidth = (await import("string-width")).default;
const stripAnsi = (await import("strip-ansi")).default;
const { App } = await import("../src/tui.js");
const { core } = await import("../src/core.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class FakeStdout extends EventEmitter {
  constructor(cols, rows) {
    super();
    this.columns = cols;
    this.rows = rows;
    this.isTTY = true;
    this.last = "";
  }
  write(s) {
    if (!s.startsWith("\x1b[2J")) this.last = s;
    return true;
  }
  getWindowSize() {
    return [this.columns, this.rows];
  }
}
class FakeStdin extends EventEmitter {
  isTTY = true;
  setRawMode() {}
  setEncoding() {}
  ref() {}
  unref() {}
  resume() {}
  pause() {}
  read() {
    return null;
  }
}

function check(out, cols, rows, label) {
  const lines = stripAnsi(out.last).replace(/\n$/, "").split("\n");
  const widest = Math.max(...lines.map((l) => stringWidth(l)));
  assert.ok(widest <= cols - 1, `${label}: a line is ${widest} wide in a ${cols}-column window`);
  assert.ok(lines.length <= rows - 1, `${label}: ${lines.length} lines in a ${rows}-row window`);
  return { lines, widest };
}

const sizes = [[105, 27], [80, 24], [60, 18], [45, 14], [160, 45], [120, 32]];
for (const [cols, rows] of sizes) {
  const out = new FakeStdout(cols, rows);
  const app = render(React.createElement(App), { stdout: out, stdin: new FakeStdin(), debug: true, patchConsole: false, exitOnCtrlC: false });
  await wait(400);
  check(out, cols, rows, `${cols}x${rows} start`);
  // A long bubble (like an error message) must wrap inside the window, not run off the edge.
  core.emit("draft", { id: 7, toName: "someone with a really quite long name so the bubble has to wrap onto more lines" });
  await wait(400);
  const { lines } = check(out, cols, rows, `${cols}x${rows} long bubble`);
  if (rows >= 22 && cols >= 50) assert.ok(lines.some((l) => l.includes("╭")), `${cols}x${rows}: bubble should be drawn`);
  console.log(`${cols}x${rows}: ok`);
  app.unmount();
}

// Two running jobs with progress bars: their lines must fit too (and show the bar).
{
  const { status } = await import("../src/ctx.js");
  status.jobs = [
    { id: 5, task: "x", state: "building", started: Date.now(), progress: "▓▓▓▓░░░░░░ ~40% · writing a-file-with-a-very-long-name-for-the-snake-game.html · 3 min" },
    { id: 6, task: "y", state: "starting", started: Date.now(), progress: null },
  ];
  for (const [cols, rows] of [[80, 24], [45, 14], [120, 32]]) {
    const o = new FakeStdout(cols, rows);
    const a = render(React.createElement(App), { stdout: o, stdin: new FakeStdin(), debug: true, patchConsole: false, exitOnCtrlC: false });
    await wait(400);
    const { lines } = check(o, cols, rows, `${cols}x${rows} with jobs`);
    assert.ok(lines.some((l) => l.includes("#5") && l.includes("▓")), `${cols}x${rows}: job progress line shown`);
    a.unmount();
  }
  status.jobs = [];
  console.log("Job progress lines: ok");
}

// Window shrinks without a resize event (Windows Terminal does this): the app must notice and redraw smaller.
const out = new FakeStdout(140, 40);
const app = render(React.createElement(App), { stdout: out, stdin: new FakeStdin(), debug: true, patchConsole: false, exitOnCtrlC: false });
await wait(400);
check(out, 140, 40, "before shrink");
const real = out.getWindowSize;
out.getWindowSize = () => [100, 26]; // the OS says smaller; stdout.columns still says 140
await wait(1200);
check(out, 100, 26, "after silent shrink");
out.getWindowSize = real;
app.unmount();
console.log("Silent resize: ok");
console.log("All layout tests passed.");
process.exit(0);
