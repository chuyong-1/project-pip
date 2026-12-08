// The morning message comes every day and says what matters (plan step 3, 2026-11-10). Offline, made-up data.
// Run: node test/morning.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-morning-"));
process.env.ASSISTANT_BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-morning-backups-"));
const store = await import("../src/store.js");
const { morningText, buildMorning } = await import("../src/morning.js");

const now = store.parseLocal("2026-11-11 08:00");
const task = (id, title, o = {}) => ({ id, title, priority: "normal", done: false, ...o });

// 1. Nothing on the list: it still comes, with the "Pip is OK" line (silence used to look like Pip being broken).
let t = morningText({ now, backupDay: "2026-11-11", weekPct: 0.09 });
assert.match(t, /Good morning!/);
assert.match(t, /Nothing on your list today/);
assert.match(t, /🟢 _Pip is OK: WhatsApp connected · backup done today · AI use this week ~9%_/);

// 2. Today, overdue and other tasks are split; long lists are cut with "+N more"; finished tasks don't show.
const tasks = [
  task(1, "Submit DBMS assignment", { due: "2026-11-11 17:00" }),
  task(2, "Call the dentist", { remind_at: "2026-11-11 10:00" }),
  task(3, "Pay hostel fee", { due: "2026-11-09" }),
  task(4, "Done already", { due: "2026-11-11", done: true }),
  ...Array.from({ length: 7 }, (_, i) => task(10 + i, `Someday ${i}`)),
];
t = morningText({ now, tasks, backupDay: "2026-11-10" });
const section = (name) => (t.split("\n\n").find((p) => p.startsWith(`*${name}*`)) || "");
assert.match(section("Today"), /Submit DBMS assignment/);
assert.match(section("Today"), /Call the dentist/);
assert.match(section("Overdue"), /Pay hostel fee/);
assert.doesNotMatch(section("Today"), /hostel/);
assert.doesNotMatch(t, /Done already/);
assert.match(section("Also open"), /…and 2 more \(\*\/tasks\*\)/);
assert.doesNotMatch(t, /Nothing on your list/);
assert.match(t, /backup done yesterday/);

// 3. Unsent drafts are named (who to, never another person's words), with how to send or drop them.
t = morningText({ now, drafts: [{ id: 3, toName: "Sam", text: "running late", status: "pending" }, { id: 4, toName: "Ling", text: "x", status: "sent" }], backupDay: "2026-11-11" });
assert.match(t, /📝 \*1 draft not sent:\* #3 to Sam\. Say \*send #N\*/);
assert.doesNotMatch(t, /Ling/);

// 4. Laptop jobs from the last day: waiting for you first, then running, then finished; older ones are left out.
const jobs = [
  { id: 7, task: "make a tic tac toe game", state: "done", at: "2026-11-10 22:00" },
  { id: 8, task: "tidy Downloads", state: "waiting for your answer", at: "2026-11-11 01:00" },
  { id: 6, task: "old job", state: "done", at: "2026-11-09 10:00" },
  { id: 9, task: "build the study planner", state: "failed", at: "2026-11-11 02:00" },
];
t = morningText({ now, jobs, backupDay: "2026-11-11" });
const jobPart = t.split("\n\n").find((p) => p.includes("Laptop jobs since yesterday"));
assert.ok(jobPart.indexOf("#8") < jobPart.indexOf("#7"), "waiting for your answer comes first");
assert.match(jobPart, /❓ #8 tidy Downloads: waiting for your answer \(\*#8 your answer\*\)/);
assert.match(jobPart, /✅ #7 make a tic tac toe game: done/);
assert.match(jobPart, /⚠️ #9 build the study planner: failed/);
assert.doesNotMatch(jobPart, /old job/);

// 5. Problems are said plainly: WhatsApp away, WhatsApp Web changed, backups stopped.
t = morningText({ now, whatsapp: "disconnected", waParts: "changed: downloading files may not work", backupDay: "2026-11-05" });
assert.match(t, /⚠️ \*Pip:\* WhatsApp is disconnected · WhatsApp Web changed: downloading files may not work · last backup was 2026-11-05/);
assert.match(morningText({ now }), /no backup yet/);

// 6. buildMorning reads Pip's own files, and the morning message never includes email.
store.addTasks([{ title: "Read chapter 4", due: "2026-11-11" }]);
fs.mkdirSync(path.join(process.env.ASSISTANT_BACKUP_DIR, "2026-11-11"));
t = buildMorning({ now });
assert.match(t, /\*Today\*\n.*Read chapter 4/);
assert.match(t, /backup done today/);
const src = fs.readFileSync(new URL("../src/morning.js", import.meta.url), "utf8");
const imports = src.split("\n").filter((l) => l.startsWith("import")).join("\n");
assert.doesNotMatch(imports, /gmail|messages\.js|wa\.js/i, "no email and no other people's chats in the morning message");

// 7. Wiring: every day (no more "only if there are open tasks"), kept if WhatsApp is away, and it waits up to
// 30 minutes for WhatsApp to connect.
const core = fs.readFileSync(new URL("../src/core.js", import.meta.url), "utf8");
assert.match(core, /buildMorning\(/);
assert.doesNotMatch(core, /if \(open\.length\)/);
assert.match(core, /const ready = status\.whatsapp === "ready";/);
assert.match(core, /late >= 0 && \(ready \|\| late >= 30\)/);
// The calendar is fetched in the background; the message waits up to 5 minutes for it, never longer (the tick never waits).
assert.match(core, /digestDue && \(cal\.ready \|\| late >= 5\) && claimToday\("lastDigest", now\)/);

console.log("morning tests passed");
