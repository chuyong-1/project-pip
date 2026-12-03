// The run code all three engines share (src/engines/process.js), with a fake program (node) instead of an AI:
// events line by line, the last line without a newline, the end of stderr, the time limit, stop-by-you, the
// tripwire's kill, and the prompt on stdin. Offline. Run: node test/engines-process.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { runProcess } from "../src/engines/process.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pip-proc-"));
const fake = (name, code) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, code);
  return f;
};
const node = process.execPath;

// 1. Events in order, the last line without a newline, the prompt on stdin, stderr and the exit code.
const echo = fake("echo.cjs", `
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  process.stdout.write(JSON.stringify({ n: 1 }) + "\\n" + "not json\\n" + JSON.stringify({ n: 2 }) + "\\n");
  process.stderr.write("warning: something\\n");
  process.stdout.write(JSON.stringify({ n: 3, input }));
  process.exitCode = 4;
});`);
const seen = [];
const job = { children: new Set() };
const r = await runProcess({
  exe: node, args: [echo], input: "hello prompt", job, timeoutMs: 20_000,
  onEvent: (ev) => seen.push(ev),
  onClose: ({ code, stderr }) => ({ code, stderr }),
});
assert.deepEqual(seen.map((e) => e.n), [1, 2, 3], "every JSON line, in order, even the last one with no newline");
assert.equal(seen[2].input, "hello prompt", "the prompt goes on stdin");
assert.equal(r.code, 4);
assert.match(r.stderr, /warning: something/);
assert.equal(job.children.size, 0, "the finished program leaves the job's list");

// 2. onClose throwing fails the run with that error.
await assert.rejects(runProcess({ exe: node, args: [echo], input: "", timeoutMs: 20_000, onClose: () => { throw new Error("Codex stopped: x"); } }), /Codex stopped: x/);

// 3. The time limit ends the program (the whole tree) and says so.
const slow = fake("slow.cjs", "setTimeout(() => {}, 60_000);");
const killed = [];
await assert.rejects(
  runProcess({ exe: node, args: [slow], input: "", timeoutMs: 300, killFn: (c) => (killed.push(c.pid), c.kill()), onClose: () => "done" }),
  /time limit reached \(0 min\)/,
);
assert.equal(killed.length, 1, "killed once, through the tree-kill");

// 4. Stopped by the owner: "stopped by you", whatever the program said.
const job2 = { children: new Set(), cancelled: false };
const p = runProcess({ exe: node, args: [slow], input: "", job: job2, timeoutMs: 20_000, onClose: () => "done" });
await new Promise((ok) => setTimeout(ok, 200));
assert.equal(job2.children.size, 1, "a running program is in the job's list, so /stop can reach it");
job2.cancelled = true;
for (const c of job2.children) c.kill();
await assert.rejects(p, /stopped by you/);

// 5. The tripwire: an event handler can end the program at once (ctl.kill), and the run then ends.
const chatty = fake("chatty.cjs", `let i = 0; const t = setInterval(() => { process.stdout.write(JSON.stringify({ i: i++ }) + "\\n"); if (i > 200) clearInterval(t); }, 20);`);
let trips = 0;
const r5 = await runProcess({
  exe: node, args: [chatty], input: "", timeoutMs: 20_000, killFn: (c) => c.kill(),
  onEvent: (ev, ctl) => { if (ev.i === 2) { trips++; ctl.kill(); } },
  onClose: () => "ended",
});
assert.equal(r5, "ended");
assert.equal(trips, 1);

// 6. A program that can't start rejects (and doesn't hang).
await assert.rejects(runProcess({ exe: path.join(dir, "missing.exe"), args: [], input: "", timeoutMs: 5_000, onClose: () => "x" }));

// 7. All three engines use it, and no engine has its own taskkill any more.
for (const f of ["claude", "codex", "gemini"]) {
  const src = fs.readFileSync(new URL(`../src/engines/${f}.js`, import.meta.url), "utf8");
  assert.match(src, /runProcess\(\{/, `${f} uses runProcess`);
  assert.doesNotMatch(src, /taskkill/, `${f} has no taskkill of its own`);
}
for (const f of ["dev", "laptop-control"]) assert.doesNotMatch(fs.readFileSync(new URL(`../src/${f}.js`, import.meta.url), "utf8"), /"taskkill"/, `${f} uses kill.js`);

fs.rmSync(dir, { recursive: true, force: true });
console.log("engines-process.test.js passed");
process.exit(0);
