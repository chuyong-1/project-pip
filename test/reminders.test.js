// Short replies to a reminder ("10m", "tmrw", "done") and the 9 pm "tomorrow" list (plan step 4, 2026-11-10).
// Offline, made-up tasks. Run: node test/reminders.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-reminders-"));
const store = await import("../src/store.js");
const r = await import("../src/reminders.js");
const { command, skipsQueue } = await import("../src/commands.js");
const { flushOutbox } = await import("../src/outbox.js");

// 1. What counts as a short reply (and what doesn't).
const p = r.parseReminderReply;
assert.deepEqual(p("10m"), { kind: "snooze", minutes: 10 });
assert.deepEqual(p("30 min"), { kind: "snooze", minutes: 30 });
assert.deepEqual(p("1h"), { kind: "snooze", minutes: 60 });
assert.deepEqual(p("2 hours later"), { kind: "snooze", minutes: 120 });
assert.deepEqual(p("snooze"), { kind: "snooze", minutes: 10 });
assert.deepEqual(p("Remind me in 15 mins"), { kind: "snooze", minutes: 15 });
assert.deepEqual(p("tmrw"), { kind: "tomorrow" });
assert.deepEqual(p("kal"), { kind: "tomorrow" });
assert.deepEqual(p("Done!"), { kind: "done", id: null });
assert.deepEqual(p("ho gaya"), { kind: "done", id: null });
assert.deepEqual(p("done #4"), { kind: "done", id: 4 });
for (const no of ["remind me in 10 min to stretch", "done with the essay, now what", "yes", "10", "tomorrow at 5 call mom", "send it", ""]) {
  assert.equal(p(no), null, `"${no}" is not a short reply`);
}

// 2. "10m" right after a reminder snoozes that task; the reminder fires again later.
const now = store.parseLocal("2026-11-10 09:00").getTime();
const [dentist] = store.addTasks([{ title: "Call the dentist", remind_at: "2026-11-10 09:00" }]);
assert.equal(store.takeDueReminders(new Date(now)).length, 1);
r.noteReminder([dentist.id], now);
assert.equal(r.isReminderReply("10m", now + 60_000), true);
let reply = r.answerReminder("10m", now + 60_000);
assert.match(reply, /remind you again at 09:11: \*#1\* Call the dentist/);
const t1 = store.loadTasks().tasks.find((t) => t.id === dentist.id);
assert.equal(t1.remind_at, "2026-11-10 09:11");
assert.equal(t1.reminded, false, "it will remind again");
assert.equal(r.answerReminder("10m", now + 2 * 60_000), null, "one short reply per reminder");

// 3. "tmrw" moves it to the same time tomorrow; "done" ticks it off.
store.takeDueReminders(store.parseLocal("2026-11-10 09:11"));
r.noteReminder([dentist.id], store.parseLocal("2026-11-10 09:11").getTime());
reply = r.answerReminder("tmrw", store.parseLocal("2026-11-10 09:15").getTime());
assert.match(reply, /tomorrow at 09:11/);
assert.equal(store.loadTasks().tasks.find((t) => t.id === dentist.id).remind_at, "2026-11-11 09:11");
r.noteReminder([dentist.id], now);
reply = r.answerReminder("done", now + 5 * 60_000);
assert.match(reply, /☑️ Done: #1 Call the dentist/);
assert.equal(store.loadTasks().tasks.find((t) => t.id === dentist.id).done, true);

// 4. Only within an hour, only for open tasks.
const [gym] = store.addTasks([{ title: "Gym", remind_at: "2026-11-10 18:00" }]);
const six = store.parseLocal("2026-11-10 18:00").getTime();
r.noteReminder([gym.id], six);
assert.equal(r.answerReminder("10m", six + 61 * 60_000), null, "too late: goes to Claude as usual");
assert.equal(r.isReminderReply("done", six + 30 * 60_000), true);
store.setDone([gym.id], true);
assert.equal(r.isReminderReply("done", six + 30 * 60_000), false, "already done");

// 5. Two reminders at once: "10m" snoozes both; "done" asks which; "done #N" picks one.
const [a, b] = store.addTasks([{ title: "Pay rent", remind_at: "2026-11-10 20:00" }, { title: "Water plants", remind_at: "2026-11-10 20:00" }]);
const eight = store.parseLocal("2026-11-10 20:00").getTime();
r.noteReminder([a.id], eight);
r.noteReminder([b.id], eight + 1000);
assert.match(r.answerReminder("done", eight + 60_000), /Which one\? \*done #\d+\* \(Pay rent\) or \*done #\d+\* \(Water plants\)/);
assert.match(r.answerReminder(`done #${b.id}`, eight + 60_000), /Done: #\d+ Water plants/);
assert.equal(store.loadTasks().tasks.find((t) => t.id === a.id).done, false);

// 6. Through the real command path, and it skips the line (instant, no AI); nothing happens without a reminder.
const [call] = store.addTasks([{ title: "Call mom", remind_at: store.formatLocal(new Date()) }]);
r.noteReminder([call.id]);
assert.equal(skipsQueue("1h"), true);
assert.match(await command("1h"), /remind you again/);
assert.equal(skipsQueue("1h"), false, "used up: back to normal");
assert.equal(await command("1h"), null);

// 7. A reminder sent late from the outbox starts its hour when you actually get it.
// (2 hours ago, not a fixed date: the outbox drops anything over 3 days old, so a fixed date broke this on 2026-11-13.)
const lateAt = store.formatLocal(new Date(Date.now() - 2 * 3_600_000));
const [late] = store.addTasks([{ title: "Submit form", remind_at: lateAt }]);
store.addOutbox("reminder", "⏰ Reminder: Submit form", store.parseLocal(lateAt).getTime(), { taskIds: [late.id] });
const back = Date.now();
await flushOutbox(async () => true, back);
assert.deepEqual(store.loadState().lastReminder.ids, [late.id]);
assert.equal(r.isReminderReply("done", back + 10 * 60_000), true);

// 8. The 9 pm list: tomorrow's tasks only, and nothing when tomorrow is empty.
const evening = store.parseLocal("2026-11-10 21:00");
const tomorrowBefore = r.tomorrowText(evening);
store.addTasks([{ title: "DBMS exam", due: "2026-11-11 10:00" }, { title: "Buy notebook", remind_at: "2026-11-11 18:00" }, { title: "Next week thing", due: "2026-11-17" }]);
const t = r.tomorrowText(evening);
assert.match(t, /🌙 \*Tomorrow, Wednesday 11 Nov\*/);
assert.match(t, /DBMS exam/);
assert.match(t, /Buy notebook/);
assert.doesNotMatch(t, /Next week thing/);
assert.equal(r.tomorrowText(store.parseLocal("2026-11-20 21:00")), null, "nothing on: no message");
assert.ok(tomorrowBefore === null || !/DBMS/.test(tomorrowBefore));

// 9. Wiring: reminders say how to answer and remember which task they were about; the evening list is on a timer.
const core = fs.readFileSync(new URL("../src/core.js", import.meta.url), "utf8");
assert.match(core, /\$\{REMINDER_HINT\}/);
assert.match(core, /noteReminder\(\[t\.id\]\)/);
assert.match(core, /keep: "reminder", meta: \{ taskIds: \[t\.id\] \}/);
assert.match(core, /tomorrowText\(now\)/);

console.log("reminder reply tests passed");
