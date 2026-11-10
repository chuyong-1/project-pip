// Deadlines from a syllabus or timetable, and /week (plan step 7, 2026-11-11). Offline, made-up documents.
// Run: node test/deadlines.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-deadlines-"));
const store = await import("../src/store.js");
const dl = await import("../src/deadlines.js");
const docsearch = await import("../src/docsearch.js");
const { command, isInstant } = await import("../src/commands.js");

const now = new Date(2026, 10, 11, 9, 0); // Wed 11 Nov 2026, 09:00

// 1. Dates in the usual Indian college formats, with titles from the same line (or the line above).
const syllabus = `CSE 301 Operating Systems — Course plan
Week 1: Introduction (3 Nov 2026)
Quiz 1 | 14/11/2026
Assignment 2 due 25/11/2026 11:59 pm
Mid-sem exam: 20th November
Lab record submission - Dec 2, 2026 by 5 pm
End sem examination
05-12-2026
Holiday: 2026-11-15
Submit report by Monday, 16 Nov
Old test 01/09/2026`;
const found = dl.findDeadlines(syllabus, now);
const got = Object.fromEntries(found.map((x) => [x.title, x.due]));
assert.equal(got["Quiz 1"], "2026-11-14");
assert.equal(got["Assignment 2"], "2026-11-25 23:59");
assert.equal(got["Mid-sem exam"], "2026-11-20", "no year: this year");
assert.equal(got["Lab record submission"], "2026-12-02 17:00");
assert.equal(got["End sem examination"], "2026-12-05", "date on its own line: title from the line above");
assert.equal(got["Submit report"], "2026-11-16");
assert.ok(!("Holiday" in got), "with deadline words in the document, other dates (holidays, lectures) are left out");
assert.ok(!found.some((x) => /Old test|Introduction/.test(x.title)), "past dates are left out");
assert.deepEqual(found.map((x) => x.due), [...found.map((x) => x.due)].sort(), "sorted by date");
// A plain timetable without deadline words: every upcoming date is kept.
assert.equal(dl.findDeadlines("Maths 12 Nov\nPhysics 13 Nov", now).length, 2);
// Formatting or odd characters from the document never reach a task title.
assert.equal(dl.findDeadlines("*Quiz* _3_ <b> 18/11/2026", now)[0].title, "Quiz 3 b");
assert.deepEqual(dl.findDeadlines("nothing here", now), []);

// 2. Reminders the evening before (or that morning if it's too late), none if both passed.
assert.equal(dl.reminderFor("2026-11-14", now), "2026-11-13 18:00");
assert.equal(dl.reminderFor("2026-11-12 10:00", new Date(2026, 10, 11, 19, 0)), "2026-11-12 08:00");
assert.equal(dl.reminderFor("2026-11-11", new Date(2026, 10, 11, 9, 0)), null);

// 3. Your answer: yes → all, "yes 1 3" → those, no → none; anything else isn't an answer.
assert.deepEqual(dl.parseDeadlinesAnswer("yes", 3), [0, 1, 2]);
assert.deepEqual(dl.parseDeadlinesAnswer("yes 1 3", 3), [0, 2]);
assert.deepEqual(dl.parseDeadlinesAnswer("add 2, 3", 3), [1, 2]);
assert.deepEqual(dl.parseDeadlinesAnswer("no", 3), []);
assert.equal(dl.parseDeadlinesAnswer("yes 9", 3), null);
assert.equal(dl.parseDeadlinesAnswer("what about the quiz?", 3), null);

// 4. What you say: "add my deadlines" and friends; a message with its own date is a normal task (Claude).
for (const yes of ["add my deadlines", "add the deadlines from this", "please add these exam dates", "deadlines add kar do", "put the assignments in my tasks"]) {
  assert.ok(dl.DEADLINES_ASK.test(yes), yes);
}
for (const no of ["what are my deadlines", "remind me about deadlines", "tell sam the dates"]) assert.ok(!dl.DEADLINES_ASK.test(no), no);

// 5. The whole flow through the real commands: file sent → "add my deadlines" → list → "yes 1 2" → 2 tasks.
//    (Uses the Python reader when it's set up on this PC; otherwise checks the "can't read" path.)
assert.match(await command("add my deadlines"), /Send me the syllabus or timetable first/);
const inbox = path.join(store.DATA_DIR, "inbox");
fs.mkdirSync(inbox, { recursive: true });
const file = path.join(inbox, "plan.txt");
const soon = (days) => store.formatLocal(new Date(Date.now() + days * 86_400_000), false).split("-").reverse().join("/"); // dd/mm/yyyy
fs.writeFileSync(file, `Quiz 1 ${soon(3)}\nAssignment 1 due ${soon(5)}\nProject viva ${soon(9)}`);
store.saveState({ ...store.loadState(), attachment: { path: file, name: "plan.txt", mimetype: "text/plain", at: Date.now() } });
assert.equal(await command("add exam on 20 nov"), null, "has its own date: a normal task request, for Claude");
if (docsearch.available()) {
  const list = await command("add my deadlines");
  assert.match(list, /I found 3 dates in plan\.txt:\*\n1\) Quiz 1 — /);
  assert.match(list, /Reply \*yes\* to add them all/);
  assert.equal(store.getPending().type, "confirm_deadlines");
  assert.equal(store.openTasks().length, 0, "nothing added before your yes");
  const done = await command("yes 1 3");
  assert.match(done, /Added 2 tasks/);
  assert.deepEqual(store.openTasks().map((t) => t.title), ["Quiz 1", "Project viva"]);
  assert.ok(store.openTasks().every((t) => t.remind_at), "each with a reminder");
  assert.equal(store.getPending(), null);
  // "no" adds nothing.
  await command("add my deadlines");
  assert.match(await command("no"), /didn't add them/);
  assert.equal(store.openTasks().length, 2);
} else {
  console.log("(Python helper not set up here: skipped reading the file)");
}
store.saveState({ ...store.loadState(), attachment: { path: file, name: "timetable.jpg", mimetype: "image/jpeg", at: Date.now() } });
assert.match(await command("add my deadlines"), /can't read dates from a photo yet/);

// 6. /week: the next 7 days by day, plus overdue; it's instant.
store.addTasks([{ title: "Old thing", due: store.formatLocal(new Date(Date.now() - 2 * 86_400_000), false) }, { title: "Far away", due: store.formatLocal(new Date(Date.now() + 30 * 86_400_000), false) }]);
const week = await command("/week");
assert.match(week, /Your next 7 days/);
assert.match(week, /\*Overdue\*\n.*Old thing/);
assert.doesNotMatch(week, /Far away/);
assert.ok(isInstant("/week"));
const empty = dl.weekText(new Date(2030, 0, 1));
assert.ok(/Nothing due|Overdue/.test(empty));

console.log("deadline tests passed");
