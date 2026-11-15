// Things that used to fail quietly (review 2026-11-13): a damaged data file read as empty and was then overwritten;
// a job that hung held up every later message; a timed-out program left its children running.
// Offline. Run: node test/robust.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-robust-"));
process.env.ASSISTANT_DATA_DIR = path.join(root, "data");
process.env.ASSISTANT_BACKUP_DIR = path.join(root, "backups");
fs.mkdirSync(process.env.ASSISTANT_DATA_DIR, { recursive: true });
const json = await import("../src/store/json.js");
const data = (f) => path.join(process.env.ASSISTANT_DATA_DIR, f);

// 1. A damaged file is kept aside and the newest good backup comes back (a damaged backup is skipped).
fs.mkdirSync(path.join(root, "backups", "2026-11-11"), { recursive: true });
fs.mkdirSync(path.join(root, "backups", "2026-11-12"), { recursive: true });
fs.writeFileSync(path.join(root, "backups", "2026-11-11", "tasks.json"), JSON.stringify({ nextId: 3, tasks: [{ id: 1 }, { id: 2 }] }));
fs.writeFileSync(path.join(root, "backups", "2026-11-12", "tasks.json"), "{ half a fi");
fs.writeFileSync(data("tasks.json"), '{"nextId": 4, "tasks": [');
const got = json.readJson("tasks.json", { nextId: 1, tasks: [] });
assert.equal(got.tasks.length, 2, "the backup from 11-11 is back");
assert.equal(JSON.parse(fs.readFileSync(data("tasks.json"), "utf8")).tasks.length, 2);
const kept = fs.readdirSync(process.env.ASSISTANT_DATA_DIR).filter((f) => f.startsWith("tasks.json.damaged-"));
assert.equal(kept.length, 1, "the damaged one is kept");
assert.equal(fs.readFileSync(data(kept[0]), "utf8"), '{"nextId": 4, "tasks": [');
const told = json.takeDamaged();
assert.equal(told.length, 1);
assert.equal(told[0].restoredFrom, "2026-11-11");
assert.equal(json.takeDamaged().length, 0, "you're told once");

// 2. No good backup: that file starts afresh, but the damaged one is still kept.
fs.writeFileSync(data("drafts.json"), "not json");
assert.deepEqual(json.readJson("drafts.json", { nextId: 1, drafts: [] }), { nextId: 1, drafts: [] });
assert.ok(!fs.existsSync(data("drafts.json")), "nothing written over it");
assert.ok(fs.readdirSync(process.env.ASSISTANT_DATA_DIR).some((f) => f.startsWith("drafts.json.damaged-")));
assert.equal(json.takeDamaged()[0].restoredFrom, null);

// 3. A missing file is just the default, quietly.
assert.deepEqual(json.readJson("nothing.json", { a: 1 }), { a: 1 });
assert.equal(json.takeDamaged().length, 0);

// 4. A job that hangs doesn't hold up the line for good.
const { enqueue } = await import("../src/ctx.js");
const order = [];
enqueue(() => new Promise(() => order.push("stuck")), { stuckMs: 200 }).catch(() => {}); // never finishes
const next = enqueue(async () => order.push("next"));
await next;
assert.deepEqual(order, ["stuck", "next"], "the next message ran after the stuck one's time ran out");
// …and the time counts from when a job starts, not from when it was queued.
const t0 = Date.now();
await Promise.all([enqueue(() => new Promise((r) => setTimeout(r, 150)), { stuckMs: 1000 }), enqueue(() => new Promise((r) => setTimeout(r, 150)), { stuckMs: 100 })]);
assert.ok(Date.now() - t0 >= 280, "the second waited for the first to finish");

// 5. Stopping a program ends everything it started (Windows: taskkill /T).
const { killTree } = await import("../src/kill.js");
const calls = [];
const fakeSpawn = (cmd, args) => (calls.push([cmd, ...args]), { on: () => {} });
killTree({ pid: 4321, kill: () => calls.push(["kill"]) }, { spawnFn: fakeSpawn, platform: "win32" });
assert.deepEqual(calls, [["taskkill", "/pid", "4321", "/T", "/F"]]);
calls.length = 0;
killTree({ pid: 4321, kill: () => calls.push(["kill"]) }, { spawnFn: fakeSpawn, platform: "linux" });
assert.deepEqual(calls, [["kill"]]);
const src = (f) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", f), "utf8");
for (const f of ["laptop.js", "agents.js", "launch.js", "vscode.js", "engines/claude.js", "engines/codex.js", "engines/gemini.js", "jobs/run.js", "jobs/project.js", "jobs/selffix.js", "claude-cli.js", "web.js", "see.js", "gmail.js", "docsearch.js"]) assert.doesNotMatch(src(f), /\bchild\.kill\(\)/, `${f} stops whole process trees`);

fs.rmSync(root, { recursive: true, force: true });
console.log("All robustness tests passed.");
