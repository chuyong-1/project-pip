// The job line is kept across restarts (owner's choice, 2026-11-16: "Depends on how long"; src/job-line.js, CLAUDE.md
// 2g). Offline: the engines are stand-ins, no job is really started. Run: node test/jobline.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-jobline-"));
delete process.env.ANTHROPIC_API_KEY;
const store = await import("../src/store.js");
const line = await import("../src/job-line.js");
const { route } = await import("../src/commands.js");
const { status } = await import("../src/ctx.js");
const lc = await import("../src/laptop-control.js");
const { COMMANDS } = await import("../src/command-list.js");
const { safetyFiles } = await import("../src/dev.js");
const { DOWN_NOTICE_MIN_MS } = await import("../src/uptime.js");
status.whatsapp = "disconnected";
const tick = () => new Promise((res) => setTimeout(res, 20));

// ---- what is saved, and when the line may carry on by itself ----
const now = Date.now();
assert.equal(line.carriesOn(now - 30_000, now), true, "back within 3 minutes: carries on");
assert.equal(line.carriesOn(now - DOWN_NOTICE_MIN_MS, now), false, "3 minutes or more: on hold");
assert.equal(line.carriesOn(now - 8 * 3_600_000, now), false, "off overnight: on hold");
assert.equal(line.carriesOn(null, now), false, "no telling how long: on hold");
assert.equal(line.carriesOn(undefined, now), false);
assert.equal(line.carriesOn(now + 60_000, now), false, "a clock that makes no sense: on hold");
assert.equal(line.savable({ task: "part 1", opts: { onEnd: () => {} } }), false, "a team's part isn't saved (the team lives in memory)");
assert.equal(line.savable({ task: "  ", opts: {} }), false);
const disk = line.forDisk({ task: "make a quiz", opts: { builder: "sol", chrome: "read", screen: false, planner: null, chain: 0, onEnd: null, extra: "x" } });
assert.deepEqual(Object.keys(disk.opts).sort(), ["builder", "chain", "chrome", "screen"], "only what startJob takes, nothing else");
assert.doesNotThrow(() => JSON.stringify(disk));

// ---- the line is written whenever it changes ----
const ran = [];
const gates = [];
lc.__setRunJob((job) => new Promise((resolve) => {
  ran.push(job);
  gates.push({ job, resolve });
}));
for (let i = 1; i <= lc.MAX_JOBS; i++) assert.match(lc.startJob(`working job ${i}`), /started/);
assert.deepEqual(line.savedLine(), [], "nothing waits yet");
assert.match(lc.startJob("make a snake game", { builder: "sol" }), /#1 in line/);
assert.match(lc.startJob("tidy my downloads"), /#2 in line/);
lc.queue.push({ task: "a team part", opts: { onEnd: () => {} } });
lc.startJob("sort my photos");
assert.deepEqual(line.savedLine().map((q) => q.task), ["make a snake game", "tidy my downloads", "sort my photos"], "saved in order, without the team's part");
assert.equal(line.savedLine()[0].opts.builder, "sol", "with the model you named");
assert.deepEqual(store.loadState().jobLine.map((q) => q.task), ["make a snake game", "tidy my downloads", "sort my photos"], "in Pip's state file");
lc.queue.splice(2, 1); // the team's part is gone again
// One job finishes: the first in line starts, and the saved line is one shorter.
gates[0].resolve("🛠️ Job #1 done: ok");
await tick();
assert.equal(ran.length, lc.MAX_JOBS + 1);
assert.equal(ran.at(-1).task, "make a snake game");
assert.deepEqual(line.savedLine().map((q) => q.task), ["tidy my downloads", "sort my photos"]);

// ---- Pip went off for a while (or can't tell): nothing starts, the jobs wait on hold for "/line go" ----
// "Restart": the jobs and the line in memory are gone; the state file still has the line.
const restart = async () => {
  for (const g of gates.splice(0)) g.resolve("stopped for the test");
  lc.queue.length = 0;
  await tick();
  for (const g of gates.splice(0)) g.resolve("stopped for the test");
  await tick();
  ran.length = 0;
};
const savedNow = store.loadState().jobLine;
await restart();
const put = (items) => store.saveState({ ...store.loadState(), jobLine: items });
put(savedNow);
lc.__reloadLine();
assert.equal(lc.jobs.size, 0);
let r = lc.resumeLine(null);
assert.match(r, /2 jobs were waiting in line when I went off[\s\S]*haven't started them/);
assert.match(r, /1\) tidy my downloads\n2\) sort my photos/);
assert.match(r, /\/line go[\s\S]*\/line drop/);
assert.equal(ran.length, 0, "nothing started by itself");
assert.equal(lc.jobs.size, 0);
assert.deepEqual(line.savedLine(), [], "no longer in the line…");
assert.deepEqual(line.heldLine().map((q) => q.task), ["tidy my downloads", "sort my photos"], "…but on hold");
assert.equal(lc.resumeLine(Date.now() - 1000), null, "only once per start");
assert.match(lc.listJobs(), /On hold since I was off:\* 2 jobs/);
assert.match(await route("/line", "test"), /On hold since I was off\*\n1\) tidy my downloads\n2\) sort my photos/);
assert.match(await route("/line maybe", "test"), /\/line go/);
assert.equal(ran.length, 0, "looking doesn't start anything");
// A new job you ask for meanwhile doesn't wipe the hold.
put([]);
assert.deepEqual(line.heldLine().length, 2);
// "/line go": your typed go-ahead starts them, as ordinary jobs.
r = await route("/line go", "test");
assert.match(r, /Started from the hold:\n1\) tidy my downloads\n {3}🛠️ \*Job #\d+ started\*/);
assert.equal(ran.length, 2);
assert.deepEqual(ran.map((j) => j.task), ["tidy my downloads", "sort my photos"]);
assert.deepEqual(line.heldLine(), []);
assert.match(await route("/line go", "test"), /No jobs are on hold/);

// "/line drop" forgets them; off overnight is a hold too.
await restart();
put([{ task: "email the report to my prof", opts: { chrome: "act", builder: "sol" } }]);
lc.__reloadLine();
r = lc.resumeLine(Date.now() - 9 * 3_600_000);
assert.match(r, /A job was waiting in line when I went off[\s\S]*haven't started it/);
assert.equal(ran.length, 0, "a Chrome job approved yesterday doesn't start today by itself");
assert.match(await route("/line drop", "test"), /Dropped the job on hold\. Nothing was started/);
assert.equal(ran.length, 0);
assert.deepEqual(line.heldLine(), []);
assert.match(await route("/line", "test"), /No jobs are waiting in line or on hold/);

// ---- back within 3 minutes (a crash): the line carries on by itself, and says so ----
await restart();
put([{ task: "make a snake game", opts: { builder: "sol" } }, { task: "tidy my downloads", opts: {} }, { task: "a", opts: {} }, { task: "b", opts: {} }].slice(0, lc.MAX_JOBS + 1));
lc.__reloadLine();
r = lc.resumeLine(Date.now() - 20_000);
assert.match(r, /I restarted, and the \d+ jobs that were waiting in line carry on/);
assert.match(r, /1\) make a snake game\n {3}🛠️ \*Job #\d+ started\*/);
assert.equal(ran.length, lc.MAX_JOBS, "as many as can work at once start…");
assert.equal(lc.queue.length, 1, "…and the rest wait in line again");
assert.equal(line.savedLine().length, 1, "still saved, for the next time");
assert.deepEqual(line.heldLine(), []);
// What was saved can't smuggle in a callback or an unknown setting.
await restart();
put([{ task: "x", opts: { builder: "sol", evil: true } }, { task: "y", opts: { onEnd: "not a function" } }, { task: 5 }, null, "text"]);
assert.deepEqual(line.savedLine().map((q) => [q.task, Object.keys(q.opts)]), [["x", ["builder"]]], "a hand-edited state file: only real entries, only known settings");
put([]);
lc.__reloadLine();
assert.equal(lc.resumeLine(Date.now()), null, "nothing saved: nothing to say");

// ---- the rest ----
assert.ok(COMMANDS.some((c) => c.cmd === "/line"));
assert.deepEqual(safetyFiles(["src/job-line.js"]), ["src/job-line.js"], "a self-fix that changes this waits for ship N");
const coreSrc = fs.readFileSync(new URL("../src/core.js", import.meta.url), "utf8");
assert.match(coreSrc, /const aliveAt = lastSeenAlive\(\);[\s\S]{0,200}resumeLine\(aliveAt\)/, "Pip brings the line back when it starts");
// start() calls resumeJobLine() (which reads lastSeenAlive) before startHeartbeat(), so it reads the last run's time.
const startBody = coreSrc.slice(coreSrc.indexOf("export function start() {"), coreSrc.indexOf("\n}\n", coreSrc.indexOf("export function start() {")));
assert.ok(startBody.indexOf("resumeJobLine();") > 0 && startBody.indexOf("resumeJobLine();") < startBody.indexOf("startHeartbeat();"), "read before this run's first heartbeat");
assert.match(coreSrc, /function resumeJobLine\(\) \{[\s\S]{0,400}const aliveAt = lastSeenAlive\(\);/);
lc.__setRunJob(null);

console.log("jobline.test.js passed");
process.exit(0);
