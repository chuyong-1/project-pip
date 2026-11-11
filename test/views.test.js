// Pip's screen (2026-11-11): friendly dates, tasks grouped by day, the Apps tab, the "Waiting for you" line, and the
// newer commands working in the terminal (they used to be refused as "Unknown command"). Offline, made-up data.
// Run: node test/views.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-views-"));
process.env.NODE_ENV = "production";
const store = await import("../src/store.js");
const React = (await import("react")).default;
const { render } = await import("ink-testing-library");
const { App, friendly, taskGroup } = await import("../src/tui.js");
const apps = await import("../src/apps.js");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (days, h, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(h, m, 0, 0);
  return store.formatLocal(d);
};

// 1. Friendly dates and groups.
const now = new Date(2026, 10, 11, 9, 0); // Wed 11 Nov
assert.equal(friendly("2026-11-11 23:59", now), "today 23:59");
assert.equal(friendly("2026-11-12 07:00", now), "tomorrow 07:00");
assert.equal(friendly("2026-11-10", now), "yesterday");
assert.equal(friendly("2026-11-15 09:00", now), "Sun 15 Nov 09:00");
assert.equal(friendly(null, now), "");
const g = (due) => taskGroup({ due }, now);
assert.equal(g("2026-11-10"), "Overdue");
assert.equal(g("2026-11-11 08:00"), "Overdue", "earlier today, with a time: overdue");
assert.equal(g("2026-11-11 23:59"), "Today");
assert.equal(g("2026-11-11"), "Today");
assert.equal(g("2026-11-12 07:00"), "Tomorrow");
assert.equal(g("2026-11-16"), "This week");
assert.equal(g("2026-12-01"), "Later");
assert.equal(g(null), "No date");

// 2. The real screen: Tasks grouped, Apps tab, the waiting line, ✓✓ in the drafts history.
store.addTasks([
  { title: "Submit ML assignment", due: at(0, 23, 59), remind_at: at(0, 20), priority: "high" },
  { title: "Dentist", due: at(1, 15), remind_at: at(1, 14, 30) },
  { title: "Old thing", due: at(-2, 9) },
]);
apps.addApp({ company: "Zomato", role: "SDE intern" });
apps.applyUpdate(1, "interview", at(2, 10));
const mia = store.addDraft({ chatId: "mia@c.us", toName: "Mia", text: "Happy birthday!" });
store.finishDraft(mia.id, "sent");
store.markDelivered(mia.id, at(0, 9, 12));
store.askPending({ question: "Send draft #9 to Sam? (waiting for yes/no)", type: "confirm_send", draftId: 9, prompt: "📤 Send draft #9 to Sam?" });

const app = render(React.createElement(App));
app.stdout.rows = 44;
app.stdout.emit("resize");
await wait(400);
const frame = () => app.lastFrame().replace(/\x1b\[[0-9;]*m/g, "");
assert.match(frame(), /❓ Waiting for you: Send draft #9 to Sam\? {2}· type yes or no/);
assert.doesNotMatch(frame(), / Apps 1 /, "Apps isn't in the Tab row any more (owner's choice, 2026-11-12): /apps opens it");

app.stdin.write("\t"); // Tasks
await wait(250);
let f = frame();
assert.match(f, /Overdue \(1\)[\s\S]*Old thing/);
assert.match(f, /Today \(1\)[\s\S]*Submit ML assignment {2}today 23:59 {2}⏰ 20:00/, "the reminder's time only, on the same day");
assert.match(f, /Tomorrow \(1\)[\s\S]*Dentist {2}tomorrow 15:00/);
assert.ok(f.indexOf("Overdue (") < f.indexOf("Today (") && f.indexOf("Today (") < f.indexOf("Tomorrow ("));
assert.match(f, /Today ▱ {2}0 of 1 done/, "today's progress bar");

app.stdin.write("\t"); // Drafts
await wait(250);
assert.match(frame(), /sent ✓✓ delivered today 09:12 {2}#\d+ → Mia/);

for (const ch of "/apps") app.stdin.write(ch); // Apps: opened by command now
await wait(50);
app.stdin.write("\r");
await wait(300);
f = frame();
assert.match(f, /Interview \(1\)/);
assert.match(f, /#1 Zomato · SDE intern {2}\w{3} \d+ \w{3} 10:00 {2}applied today/);

// 3. The newer commands work in the terminal (they used to flash "Unknown command").
app.stdin.write("\x1b"); // back to Chat
await wait(150);
for (const cmd of ["/week", "/apps", "/picks", "/quiet"]) {
  for (const ch of cmd) app.stdin.write(ch);
  await wait(50);
  app.stdin.write("\r");
  await wait(400);
  assert.doesNotMatch(frame(), /Unknown command/, `${cmd} is not refused`);
}
assert.match(frame(), /🤫 quiet/, "the status bar shows /quiet");
app.unmount();

console.log("screen view tests passed");
process.exit(0);
