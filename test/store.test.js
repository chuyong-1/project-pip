// Tests the task storage without WhatsApp or Claude. Run: npm test
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-test-"));
const store = await import("../src/store.js");

const [a, b] = store.addTasks([
  { title: "Buy milk", notes: null, due: null, remind_at: null, priority: null, category: "errands" },
  { title: "Dentist", notes: "Bring card", due: "2020-01-01 15:00", remind_at: null, priority: "high", category: null },
]);
assert.equal(a.id, 1);
assert.equal(a.priority, "normal");
assert.equal(b.id, 2);

// Past-due timed task fires a reminder exactly once
assert.deepEqual(store.takeDueReminders().map((t) => t.id), [2]);
assert.deepEqual(store.takeDueReminders(), []);

// Update keeps fields passed as null, and re-arms the reminder when due changes
store.updateTask(2, { title: null, due: "2020-01-02 09:30" });
const t2 = store.loadTasks().tasks.find((t) => t.id === 2);
assert.equal(t2.title, "Dentist");
assert.equal(t2.due, "2020-01-02 09:30");
assert.equal(t2.reminded, false);

store.setDone([1]);
assert.deepEqual(store.openTasks().map((t) => t.id), [2]);
store.deleteTasks([2]);
assert.equal(store.openTasks().length, 0);
assert.equal(store.loadTasks().nextId, 3);

assert.equal(store.parseLocal("2026-11-09 08:05").getHours(), 8);
assert.equal(store.parseLocal("nonsense"), null);
assert.match(store.taskListText([]), /No open tasks/);

store.rememberExchange("hi", "hello");
assert.equal(store.loadState().history.length, 1);

console.log("All store tests passed.");

// Nightly backup: copies the small data files into backups/<date>/ and keeps only 14 days.
{
  process.env.ASSISTANT_BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-backups-"));
  const { backupIfDue, BACKUP_DIR } = await import("../src/backup.js");
  for (let d = 1; d <= 15; d++) fs.mkdirSync(path.join(BACKUP_DIR, `2020-01-${String(d).padStart(2, "0")}`));
  const dir = backupIfDue();
  assert.ok(dir && fs.existsSync(path.join(dir, "tasks.json")), "today's backup has the tasks");
  assert.equal(backupIfDue(), null, "only once a day");
  assert.equal(fs.readdirSync(BACKUP_DIR).length, 14, "keeps 14 days");
  console.log("Backup tests passed.");
}
