// One table of real messages and everything code decides about each (src/intent.js): which skills load, whether it
// acts (Sonnet), sends now, gets Chrome or the screen, and needs a yes. Plus rules that must hold for every message.
// Offline: no AI, no WhatsApp. Run: node test/intent.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-intent-"));
delete process.env.PIP_ACTION_SONNET;
const { readIntent, lanesFor } = await import("../src/intent.js");
const brain = await import("../src/brain.js");

// [message, lanes that must load, action, sendNow, chrome ("read"/"act"/false), screen (false or apps), danger?]
const L = ["laptop"];
const TABLE = [
  ["open spotify", L, true, false, false, false, false],
  ["what is my graphics card and cpu", L, true, false, false, false, false],
  ["hey can you understand what my schedular does?", L, true, false, false, false, false],
  ["mute the volume", L, true, false, false, false, false],
  ["check my instagram", L, true, false, "read", false, false],
  ["go to claude and go the scheduled what do you see there", L, true, false, "read", false, false],
  ["what are the currrent tabs open on my google chrome", L, true, false, "read", false, false],
  ["use the claude desktop app and read my scheduled tasks", L, true, false, false, ["claude"], false],
  ["open youtube and play lofi", L, true, false, "read", false, false],
  ["tell Sam I'm late", ["whatsapp"], true, true, false, false, false],
  ["draft a reply to Ling", ["whatsapp"], false, false, false, false, false],
  ["what did Ling say?", ["whatsapp"], false, false, false, false, false],
  ["remind me to text mom at 6pm", ["tasks"], false, false, false, false, false],
  ["delete the old screenshots on my desktop", L, true, false, false, false, true],
  ["install VLC", L, true, false, false, false, true],
  ["pay my electricity bill online", L, true, false, "act", false, true],
  ["why is the sky blue?", [], false, false, false, false, false],
  ["haha nice", [], false, false, false, false, false],
];
for (const [text, lanes, action, sendNow, chrome, screen, danger] of TABLE) {
  const r = readIntent(text);
  for (const l of lanes) assert.ok(r.lanes.includes(l), `${text}: loads ${l} (got ${r.lanes})`);
  if (!lanes.length) assert.ok(!r.lanes.includes("laptop"), `${text}: no laptop skill`);
  assert.equal(r.action, action, `${text}: action`);
  assert.equal(r.sendNow, sendNow, `${text}: sendNow`);
  assert.equal(r.chrome, chrome, `${text}: chrome`);
  assert.deepEqual(r.screen, screen, `${text}: screen`);
  assert.equal(Boolean(r.danger), danger, `${text}: danger (${r.danger})`);
}

// Rules for every message in the table and more:
const MORE = ["send me my resume", "carry on with pixelscrive", "status of my laptop", "what's new on whatsapp", "use my mouse and open paint", "who texts me the most", "look up gate 2027 dates online", "transfer money to mom on paytm app"];
for (const text of [...TABLE.map((t) => t[0]), ...MORE]) {
  const r = readIntent(text);
  // 1. Anything that gets Chrome or the screen loads the laptop skill, and counts as an action (Sonnet).
  if (r.chrome || r.screen) assert.ok(r.lanes.includes("laptop") && r.action, `${text}: Chrome/screen → laptop skill and an action`);
  // 2. A send-now message is an action.
  if (r.sendNow) assert.ok(r.action, `${text}: a send is an action`);
  // 3. Forwarded content never acts, sends, or gets Chrome or the screen.
  const f = readIntent(text, {}, { forwarded: true });
  assert.ok(!f.action && !f.sendNow && !f.chrome && !f.screen && !f.danger, `${text}: forwarded is inert`);
}
// 4. The screen is never for WhatsApp, payments or banking, whatever the words.
assert.equal(readIntent("transfer money to mom on paytm app").screen, false);
assert.equal(readIntent("use my mouse and open whatsapp desktop app").screen, false);

// 5. brain.js re-exports the same functions (older imports keep working), and lanesFor is what handleMessage uses.
assert.equal(brain.WANTS_CHROME, (await import("../src/intent.js")).WANTS_CHROME);
assert.equal(brain.actionMessage, (await import("../src/intent.js")).actionMessage);
assert.match(fs.readFileSync(new URL("../src/brain.js", import.meta.url), "utf8"), /let lanes = lanesFor\(userText, \{/);
assert.deepEqual(lanesFor("check my instagram"), ["laptop"]);

// 6. A self-fix that changes how intent is read waits for "ship N".
const { safetyFiles } = await import("../src/dev.js");
assert.deepEqual(safetyFiles(["src/intent.js"]), ["src/intent.js"]);

console.log("intent.test.js passed");
process.exit(0);
