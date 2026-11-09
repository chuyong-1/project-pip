// Renders the terminal app off-screen and types into it, to check what you'd see. Run: node test/ui.test.js
// (Sends one tiny message to Claude Haiku.)
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-ui-"));
delete process.env.ANTHROPIC_API_KEY;
const React = (await import("react")).default;
const { render } = await import("ink-testing-library");
const { App } = await import("../src/tui.js");

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LEFT = "\u001B[D";

const { lastFrame, stdin, unmount } = render(React.createElement(App));
await wait(300);
const promptLine = () => strip(lastFrame()).split("\n").find((l) => l.includes("›")) || "";

// 1. Empty prompt: cursor before the hint (the hint used to come first and the cursor after it).
assert.match(promptLine(), /› {2}Tell Pip/, "cursor should be at the start, before the grey hint");

// 2. Editing in the middle with the arrow keys.
stdin.write("hello wrld");
await wait(50);
for (let i = 0; i < 3; i++) {
  stdin.write(LEFT);
  await wait(20);
}
stdin.write("o");
await wait(80);
assert.match(promptLine(), /hello world/, "typing after ←←← should insert in the middle");
stdin.write("\u0015"); // Ctrl+U clears
await wait(80);
assert.match(promptLine(), /Tell Pip/, "Ctrl+U should clear the line");

// 3. Pasted multi-line text keeps spaces between lines.
stdin.write("line one\nline two");
await wait(80);
assert.match(promptLine(), /line one line two/);
stdin.write("\u0015");
await wait(50);

// 4. A sent message shows up IMMEDIATELY (before Pip answers), then the answer replaces the "thinking" line.
stdin.write("in one word, what colour is the sky?");
await wait(30);
stdin.write("\r");
await wait(150);
let frame = strip(lastFrame());
assert.match(frame, /what colour is the sky\?/, "your message should be visible right away");
assert.match(frame, /queued|thinking/, "it should say Pip is on it");
console.log("Right after Enter:\n" + frame.split("\n").filter((l) => /you|sky|thinking|queued/.test(l)).join("\n"));

for (let i = 0; i < 60 && /thinking|queued/.test(strip(lastFrame())); i++) await wait(500);
frame = strip(lastFrame());
assert.doesNotMatch(frame, /queued|Pip is thinking/, "the waiting line should be gone once answered");
assert.equal((frame.match(/what colour is the sky\?/g) || []).length, 1, "the message should appear once, not twice");
console.log("\nAfter the answer:\n" + frame.split("\n").filter((l) => /you|sky|Pip|blue/i.test(l)).slice(0, 6).join("\n"));

// 5. Command replies land in the timeline in order.
stdin.write("/memory");
await wait(20);
stdin.write("\r");
await wait(300);
frame = strip(lastFrame());
console.log("FRAME AFTER /memory:\n" + frame);
assert.ok(frame.indexOf("/memory") > frame.indexOf("what colour is the sky?"), "command reply should come after the earlier chat");

unmount();
console.log("\nAll UI tests passed.");
process.exit(0);
