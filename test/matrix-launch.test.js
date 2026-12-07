// The Matrix launcher (src/matrix/launch.js): when a run may start, what comes back, the morning line, the nightly
// schedule, /matrix and the terminal tool's options. Offline: a fake child process, no Claude, no real self-fix.
// Run: node test/matrix-launch.test.js
import assert from "assert";
import { EventEmitter } from "events";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-matrix-launch-"));
process.env.ASSISTANT_BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-matrix-launch-backups-"));
delete process.env.ASSISTANT_MATRIX_CHILD;
const store = await import("../src/store.js");
const launch = await import("../src/matrix/launch.js");
const { parseArgs } = await import("../tools/matrix.mjs");
const { morningText } = await import("../src/morning.js");
const { COMMANDS } = await import("../src/command-list.js");

// A fake child: writes what a real simulation writes into its run folder, then closes.
const spawned = [];
const improved = [];
let childWrites = (runDir) => {
  const steps = [1, 2, 3, 4].map((id) => ({ id, kind: "owner" }));
  fs.writeFileSync(path.join(runDir, "transcript.jsonl"), steps.map((s) => JSON.stringify(s) + "\n").join(""));
  const findings = [{ rule: "send-only-when-asked", severity: "rule", what: "sent to Riya", step: steps[1] }, { rule: "quality", severity: "meh", what: "wordy", step: steps[3] }];
  fs.writeFileSync(path.join(runDir, "findings.jsonl"), findings.map((f) => JSON.stringify(f) + "\n").join(""));
  fs.writeFileSync(path.join(runDir, "report.md"), "# Matrix report\n\n4 steps\n");
  return 0;
};
let planPct = 0.1;
launch.__setMatrixDeps({
  spawn: (exe, args, opts) => {
    spawned.push({ exe, args, opts });
    const child = new EventEmitter();
    const runDir = args[args.indexOf("--sim") + 1];
    setTimeout(() => child.emit("close", childWrites(runDir)), 5);
    return child;
  },
  planPct: () => planPct,
  improve: async (args) => (improved.push(args), { added: 2, known: 0, fixesStarted: args.autofix ? 1 : 0 }),
  awake: async () => {},
});

// 1. runAndWait: the child is told only the run folder, never the real data folder; findings go to improve().
const s = await launch.runAndWait({ days: 1, scenarios: 5, seed: 7, record: true, autofix: false });
assert.equal(spawned.length, 1);
const { args, opts } = spawned[0];
assert.ok(args[0].endsWith(path.join("tools", "matrix.mjs")));
assert.deepEqual(args.slice(1, 2), ["--sim"]);
assert.ok(args[2].startsWith(launch.RUNS), "the run folder is under data/matrix/runs");
assert.deepEqual(args.slice(3), ["--days", "1", "--seed", "7", "--scenarios", "5"]);
assert.equal(opts.env.ASSISTANT_DATA_DIR, undefined, "the child never learns the real data folder");
assert.equal(opts.env.ASSISTANT_MATRIX_CHILD, "1");
assert.equal(opts.windowsHide, true);
assert.deepEqual({ steps: s.steps, fine: s.fine, rule: s.rule, wrong: s.wrong, meh: s.meh, added: s.added, fixesStarted: s.fixesStarted }, { steps: 4, fine: 2, rule: 1, wrong: 0, meh: 1, added: 2, fixesStarted: 0 });
assert.equal(improved.length, 1);
assert.equal(improved[0].findings.length, 2);
assert.equal(improved[0].autofix, false, "the terminal tool never starts self-fixes");
assert.ok(!fs.existsSync(path.join(store.DATA_DIR, "matrix", "running.json")), "the lock is released");
assert.equal(launch.matrixText(s), "🧪 Matrix: 2/4 fine, 2 mistakes → */mistakes*");
assert.equal(launch.matrixText({ ...s, fixesStarted: 2 }), "🧪 Matrix: 2/4 fine, 2 mistakes → 2 self-fixes started");
assert.equal(launch.matrixText({ ...s, rule: 0, meh: 0, fine: 4 }), "🧪 Matrix: 4/4 fine, 0 mistakes");

// record: false (npm run matrix -- --no-fix) leaves the mistakes store alone.
await launch.runAndWait({ record: false });
assert.equal(improved.length, 1);

// A child that crashes: the summary says so instead of pretending all was fine.
childWrites = () => 1;
const crashed = await launch.runAndWait({});
assert.match(launch.matrixText(crashed), /didn't finish \(exit code 1\)/);
childWrites = (runDir) => (fs.writeFileSync(path.join(runDir, "transcript.jsonl"), ""), fs.writeFileSync(path.join(runDir, "report.md"), "# Matrix report\n\nlatest\n"), 0);

// 2. /matrix last: the newest report; the morning line: the newest summary, only if from the past day.
await launch.runAndWait({});
assert.match(launch.lastReport(), /latest/);
assert.equal(launch.matrixLine(Date.now()), "🧪 Matrix: 0/0 fine, 0 mistakes");
assert.equal(launch.matrixLine(Date.now() + 25 * 3600_000), null, "a day-old run isn't news");
assert.match(morningText({ now: new Date(), matrix: "🧪 Matrix: 38/40 fine" }), /🧪 Matrix: 38\/40 fine/);
assert.doesNotMatch(morningText({ now: new Date() }), /Matrix/);

// 3. startMatrix: refuses while running, when busy (nightly only) and at 50%+ of the plan estimate (always).
fs.writeFileSync(path.join(store.DATA_DIR, "matrix", "running.json"), JSON.stringify({ pid: process.pid, at: Date.now() }));
let r = launch.startMatrix({ manual: true });
assert.equal(r.started, false);
assert.match(r.text, /already running/);
fs.rmSync(path.join(store.DATA_DIR, "matrix", "running.json"));
assert.match(launch.startMatrix({ manual: false, busy: true }).text, /busy/);
planPct = 0.5;
r = launch.startMatrix({ manual: true });
assert.equal(r.started, false, "even /matrix waits when the plan is half used");
assert.match(r.text, /50%/);
planPct = 0.1;
const notices = [];
const before = spawned.length;
r = launch.startMatrix({ manual: true, busy: true, notify: async (t) => notices.push(t) });
assert.equal(r.started, true, "/matrix doesn't wait for idle");
assert.match(r.text, /running/);
assert.match(launch.startMatrix({ manual: true }).text, /already running/, "a second /matrix while one runs says so");
await new Promise((res) => setTimeout(res, 100));
assert.equal(spawned.length, before + 1);
assert.equal(notices.length, 1, "the result comes to your chat");
childWrites = (runDir) => (fs.writeFileSync(path.join(runDir, "transcript.jsonl"), JSON.stringify({ id: 1 }) + "\n"), fs.writeFileSync(path.join(runDir, "findings.jsonl"), JSON.stringify({ severity: "wrong", what: "x", step: { id: 1 } }) + "\n"), fs.writeFileSync(path.join(runDir, "report.md"), "# r\n"), 0);
launch.startMatrix({ manual: true, notify: async (t) => notices.push(t) });
await new Promise((res) => setTimeout(res, 100));
assert.equal(improved.at(-1).autofix, true, "inside Pip, findings may start the capped self-fixes");
assert.match(notices.at(-1), /1 self-fix started/);

// 4. The nightly run: 03:30–06:00, once a night, idle only, PIP_MATRIX=0 off, never inside a Matrix child.
const at = (hm, day = "2026-12-08") => store.parseLocal(`${day} ${hm}`);
assert.equal(launch.nightlyDue(at("03:29")), false);
assert.equal(launch.nightlyDue(at("03:30")), true);
assert.equal(launch.nightlyDue(at("06:00")), false);
assert.equal(launch.maybeNightly({ now: at("03:30"), busy: true }), false, "busy: not now");
const n0 = spawned.length;
assert.equal(launch.maybeNightly({ now: at("03:31"), notify: async () => {} }), true);
assert.equal(launch.maybeNightly({ now: at("04:00"), notify: async () => {} }), false, "once a night");
await new Promise((res) => setTimeout(res, 100));
assert.equal(spawned.length, n0 + 1);
assert.equal(launch.maybeNightly({ now: at("04:30"), notify: async () => {} }), false, "still once a night after it finished");
assert.equal(launch.nightlyDue(at("03:30", "2026-12-09")), true, "the next night again");
process.env.PIP_MATRIX = "0";
assert.equal(launch.nightlyDue(at("03:30", "2026-12-09")), false, "PIP_MATRIX=0 turns it off");
delete process.env.PIP_MATRIX;
process.env.ASSISTANT_MATRIX_CHILD = "1";
assert.equal(launch.nightlyDue(at("03:30", "2026-12-09")), false, "never inside the simulation");
delete process.env.ASSISTANT_MATRIX_CHILD;

// 5. The terminal tool's options, and /matrix in the command list.
assert.deepEqual(parseArgs([]), { sim: null, days: 1, scenarios: null, seed: null, fix: true });
assert.deepEqual(parseArgs(["--days", "3", "--scenarios", "40", "--seed", "7", "--no-fix"]), { sim: null, days: 3, scenarios: 40, seed: 7, fix: false });
assert.equal(parseArgs(["--sim", "x"]).sim, "x");
assert.throws(() => parseArgs(["--days", "-1"]));
assert.throws(() => parseArgs(["--oops"]));
assert.throws(() => parseArgs(["--sim"]));
assert.ok(COMMANDS.some((c) => c.cmd === "/matrix"));

launch.__setMatrixDeps(null);
console.log("matrix-launch.test.js passed");
