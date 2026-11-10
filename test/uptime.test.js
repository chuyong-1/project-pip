// Pip staying on and answering faster (2026-11-10). Offline: no AI, no WhatsApp. Run: node test/uptime.test.js
// keepalive.ps1 itself is checked by hand with -DryRun (a scratch copy with a fake Pip): see the comments in it.
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-uptime-"));
const store = await import("../src/store.js");
const up = await import("../src/uptime.js");
const { PAGE_GONE } = await import("../src/watchdog.js");
const { favouriteLaneSets } = await import("../src/brain.js");
const { pickLanes } = await import("../src/skills.js");
const { skipsQueue } = await import("../src/commands.js");

const MIN = 60_000;
const write = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
const now = Date.now();

// 1. Coming back after being off.
assert.equal(up.previousDowntime(now), null, "first ever start: nothing to say");
write(up.HEARTBEAT, { at: now - 40 * MIN, pid: process.pid + 1 });
let down = up.previousDowntime(now, { bootAt: now - 600 * MIN });
assert.ok(down && down.from === now - 40 * MIN && /window was closed|froze/.test(down.why), JSON.stringify(down));
assert.ok(/laptop was off/.test(up.previousDowntime(now, { bootAt: now - 10 * MIN }).why), "booted after the last heartbeat");
write(up.EXIT_NOTE, { at: now - 39 * MIN, why: "WhatsApp disconnected (LOGOUT)" });
assert.equal(up.previousDowntime(now, { bootAt: now - 600 * MIN }).why, "WhatsApp disconnected (LOGOUT)", "a known reason wins");
write(up.HEARTBEAT, { at: now - 1 * MIN, pid: process.pid + 1 });
assert.equal(up.previousDowntime(now), null, "a quick restart for an update says nothing");
write(up.HEARTBEAT, { at: now - 40 * MIN, pid: process.pid });
assert.equal(up.previousDowntime(now), null, "same run: no downtime");

const text = up.describeDowntime({ from: now - 38 * MIN, to: now, why: "my window was closed, or I froze" }, ["send it", "remind me to call mom at 6pm"]);
assert.match(text, /I was off from (?:\d\d\/\d\d )?\d\d:\d\d to \d\d:\d\d \(38 min\)/); // a date is added across midnight
assert.match(text, /“send it”/);
assert.match(text, /I didn't do them/, "missed messages are listed, never run");
assert.ok(!/While I was off/.test(up.describeDowntime({ from: now - 5 * MIN, to: now, why: "x" })), "nothing missed: no list");

// 2. Starting clears a deliberate stop; quitting sets it.
up.noteExit("you quit", { stopped: true });
assert.ok(fs.existsSync(up.STOPPED));
const timer = up.startHeartbeat();
clearInterval(timer);
assert.ok(!fs.existsSync(up.STOPPED), "starting Pip means you want it on");
assert.equal(JSON.parse(fs.readFileSync(up.HEARTBEAT, "utf8")).pid, process.pid);

// 3. WhatsApp's page closing under Pip means restart.
assert.ok(PAGE_GONE.test("Attempted to use detached Frame '8634B0B22B9BB744E3A2D9CC68CBAA57'."));
assert.ok(PAGE_GONE.test("error: Protocol error (Runtime.callFunctionOn): Session closed. Most likely the page has been closed."));
assert.ok(!PAGE_GONE.test("TIMEOUT") && !PAGE_GONE.test("message not found"));

// 4. The area sets you use most stay warm (core + two).
assert.deepEqual(favouriteLaneSets(["whatsapp", "laptop", "laptop+whatsapp", "whatsapp", "laptop+whatsapp", "whatsapp", ""]), [["whatsapp"], ["laptop", "whatsapp"]]);
assert.deepEqual(favouriteLaneSets(["laptop", "whatsapp"]), [["whatsapp"], ["laptop"]], "ties: the more recent first");
assert.deepEqual(favouriteLaneSets([]), []);

// 5. File requests load the laptop and WhatsApp skills together (one Claude call instead of two).
for (const t of ["Send me my rrsume", "pull up machine learning", "Send me fosta time table", "where is my offer letter", "resume bhejo"]) {
  const l = pickLanes(t);
  assert.ok(l.includes("laptop") && l.includes("whatsapp"), `${t} → ${l}`);
}
assert.ok(!pickLanes("pull ml handout from whatsapp").includes("laptop"), "'from whatsapp' says where");
assert.ok(!pickLanes("pull up the report from my laptop").includes("whatsapp"), "'from my laptop' says where");
assert.ok(!pickLanes("send it").includes("laptop") && !pickLanes("tell sam i'm late").includes("laptop"), "drafts aren't file requests");

// 6. Quick lookups don't wait behind Claude; anything needing an answer from you stays in order.
for (const t of ["/jobs", "did ling reply?", "check whatsapp", "battery?", "take a screenshot", "remind me in 10 min to stretch"]) assert.ok(skipsQueue(t), t);
for (const t of ["tell sam i'm late", "send it", "yes", "make a snake game"]) assert.ok(!skipsQueue(t), t);
store.setPending({ question: "Send draft #1? (waiting for yes/no)", type: "confirm_send", draftId: 1 });
assert.ok(!skipsQueue("did ling reply?"), "while Pip waits for your yes/no, everything stays in order");
store.setPending(null);

console.log("All uptime and speed tests passed.");
