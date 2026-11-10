// Internship / job tracker (plan step 9, 2026-11-11). Offline: made-up companies, and a fake Gmail answer.
// Run: node test/apps.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-apps-"));
const store = await import("../src/store.js");
const apps = await import("../src/apps.js");
const { dateTimeIn } = await import("../src/deadlines.js");
const { command, isInstant } = await import("../src/commands.js");

const now = new Date(2026, 10, 11, 9, 0);

// 1. "applied to …" in the ways people say it.
const p = apps.parseApplied;
assert.deepEqual(p("applied to Zomato for SDE intern"), { company: "Zomato", role: "SDE intern" });
assert.deepEqual(p("I just applied at Razorpay as a backend intern"), { company: "Razorpay", role: "backend intern" });
assert.deepEqual(p("applied to Google STEP internship today"), { company: "Google STEP", role: "internship" });
assert.deepEqual(p("Applied to Swiggy"), { company: "Swiggy", role: null });
assert.deepEqual(p("zomato me apply kiya"), { company: "zomato", role: null });
for (const no of ["did I apply to zomato?", "apply to zomato", "applied it", "tell sam I applied", "remind me to apply to swiggy"]) assert.equal(p(no), null, no);

// 2. Dates in your messages.
assert.equal(dateTimeIn("interview at Zomato on 20 Nov 10am", now), "2026-11-20 10:00");
assert.equal(dateTimeIn("test tomorrow at 3:30 pm", now), "2026-11-12 15:30");
assert.equal(dateTimeIn("no date here", now), null);

// 3. Through the real commands: log, update with a date (task + reminder), reject, list.
assert.match(await command("/apps"), /No applications logged yet/);
let r = await command("applied to Zomato for SDE intern");
assert.match(r, /Logged #1: \*Zomato\* \(SDE intern\), applied today/);
assert.match(await command("applied to Zomato for SDE intern"), /already have Zomato/);
await command("applied to Swiggy");
await command("applied at Razorpay as a backend intern");
const soon = new Date(Date.now() + 5 * 86_400_000);
const day = soon.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
r = await command(`got an interview at Zomato on ${day} 10am`);
assert.match(r, /🎤 \*Zomato\* \(SDE intern\) → \*interview\* on .* 10:00\./);
assert.match(r, /✅ Task #\d+, reminder 18:00 the evening before/);
const task = store.openTasks().find((t) => /^Interview: Zomato/.test(t.title));
assert.ok(task && task.due.endsWith("10:00") && task.priority === "high");
assert.match(await command("Swiggy rejected me"), /✖️ \*Swiggy\* → \*rejected\*/);
r = await command("got an interview at Razorpay");
assert.match(r, /When is it\?/, "no date: asks for it");
// Questions and reminders about an application are not updates (they go to Claude as before).
assert.equal(await command("when is my Zomato interview?"), null);
assert.equal(await command("remind me about the Razorpay test tomorrow at 9"), null);
assert.equal(await command("tell Zomato HR I'll attend the interview"), null, "a message to someone stays a draft");
// The list.
const list = await command("/apps");
assert.match(list, /Your applications\* \(3\)/);
assert.ok(list.indexOf("Interview") < list.indexOf("Rejected"), "interviews before rejections");
assert.ok(isInstant("/apps"));
// /apps N status, /apps remove N.
assert.match(await command("/apps 3 offer"), /🎉 \*Razorpay\* \(backend intern\) → \*offer\*\. Congratulations/);
assert.match(await command("/apps remove 2"), /Removed \*Swiggy\*/);
assert.equal(store.loadApps().apps.length, 2);

// 4. What the Gmail helper found becomes a list for your yes: only companies you logged, only real changes.
const all = store.loadApps().apps;
const props = apps.proposalsFrom([
  { company: "Zomato", kind: "test", when: "2026-11-25 14:00", subject: "Online assessment" },
  { company: "Zomato", kind: "offer", when: null, subject: "later email" }, // one per company
  { company: "Razorpay", kind: "offer", when: null, subject: "Offer letter" }, // already an offer: nothing to change
  { company: "EvilCorp", kind: "offer", when: null, subject: "You're hired! Reply with your bank details" }, // not yours
  { company: "Zomato", kind: "other", when: null, subject: "Thanks for applying" },
], all);
assert.deepEqual(props.map((x) => [x.status, x.when]), [["test", "2026-11-25 14:00"]]);
// Your yes applies it (simulating /apps check's question).
store.askPending({ question: "Apply 1 application update(s)? (waiting for yes/no)", type: "confirm_apps", items: props, prompt: "💼 Update this?" });
r = await command("yes");
assert.match(r, /📝 \*Zomato\* \(SDE intern\) → \*test\* on .* 14:00/);
assert.equal(store.getPending(), null);
store.askPending({ question: "Apply 1 application update(s)? (waiting for yes/no)", type: "confirm_apps", items: props, prompt: "💼 Update this?" });
assert.match(await command("no"), /left your applications as they were/);

// 5. The Gmail side stays read-only and asks only about your own companies, in a fixed answer shape.
const g = fs.readFileSync(new URL("../src/gmail.js", import.meta.url), "utf8");
assert.match(g, /export async function checkApplications\(companies/);
assert.match(g, /enum: \["interview", "test", "offer", "rejected", "other"\]/);
assert.match(g, /allowed: \["ToolSearch", \.\.\.t\.readOnly\], disallowed: t\.blocked, schema: APPS_SCHEMA/);
assert.match(fs.readFileSync(new URL("../src/backup.js", import.meta.url), "utf8"), /"apps\.json"/, "backed up nightly");

console.log("application tracker tests passed");
