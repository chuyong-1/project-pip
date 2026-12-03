// Runs Pip's tests (npm test): every test/*.test.js, each in its own node process, JOBS at a time (2026-12-03: one after
// another took ~3 minutes; every test makes its own temp folder, and the ones that run git make their own repo there).
// Tests that measure time on a real screen or clock run on their own at the end (SERIAL), so a busy CPU can't squeeze
// them. PIP_TEST_JOBS=1 runs everything one after another as before. It keeps going after a failure, prints one line per file and the end of each failure's
// output, and exits 1 if anything failed. Before (review 2026-11-13) the files were chained with && in package.json:
// the first failure hid the rest, and ten files weren't run at all.
// Every test file runs unless it's on LIVE below with the reason: those talk to Claude, Codex, Gmail or WhatsApp, cost
// usage or depend on timing, so they run only with --live (npm run test:live). Anything else in test/ must be a
// known helper (HELPERS), so a new file can't be left out quietly.
//   node tools/run-tests.mjs            the offline tests
//   node tools/run-tests.mjs --live     those and the live ones
//   node tools/run-tests.mjs dev lanes  only the files whose names contain these words
// This file decides what "the tests pass" means for a self-fix, so changing it waits for "ship N" (src/dev.js).
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testDir = path.join(root, "test");

export const LIVE = {
  "evals.test.js": "real mistakes replayed against Claude Haiku (npm run evals)",
  "jobs-live.test.js": "runs real laptop jobs on your Claude plan",
  "laptop.test.js": "runs a real read-only Claude Code task on the laptop",
  "listening.test.js": "a conversation through Claude Haiku",
  "mail.test.js": "asks Claude Haiku (its offline Gmail checks are in gmail-filter.test.js)",
  "override.test.js": "send-it wording and /new through Claude Haiku",
  "speed.test.js": "times commands while a real Claude request runs",
  "subscription.test.js": "Claude through your subscription",
  "ui.test.js": "the terminal screen with one message to Claude Haiku",
};
export const HELPERS = {
  "gmail-probe.mjs": "a tool to try the Gmail connector by hand",
  "replay-feedback.js": "npm run feedback: replays your saved mistakes against Haiku",
};

// Run alone, after the others: they wait on a real screen, process or clock.
export const SERIAL = {
  "frontend.test.js": "types into the real terminal screen and waits for it to redraw",
  "engines-process.test.js": "time limits of a few hundred milliseconds on real programs",
  "parallel.test.js": "measures that things happen at the same time",
  "watchdog.test.js": "restarts and timers",
};
const JOBS = Math.max(1, Number(process.env.PIP_TEST_JOBS) || 4);

const TAIL = 25;
const TIMEOUT_MS = 10 * 60_000;

function runOne(file) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [path.join("test", file)], { cwd: root, env: process.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const keep = (d) => (out = (out + d).slice(-200_000));
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      out += `\n(stopped after ${TIMEOUT_MS / 60_000} minutes)`;
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => child.kill());
    }, TIMEOUT_MS);
    child.on("error", (e) => (clearTimeout(timer), resolve({ file, ok: false, ms: Date.now() - t0, out: String(e?.message || e) })));
    child.on("close", (code) => (clearTimeout(timer), resolve({ file, ok: code === 0, ms: Date.now() - t0, out })));
  });
}

export function plan(files, { live = false, only = [] } = {}) {
  const tests = files.filter((f) => f.endsWith(".test.js")).sort();
  const problems = [];
  for (const f of files.filter((f) => !f.endsWith(".test.js") && /\.(?:m?js|cjs)$/.test(f))) {
    if (!HELPERS[f]) problems.push(`test/${f} isn't a test file (*.test.js) or a known helper: rename it, or add it to HELPERS in tools/run-tests.mjs`);
  }
  for (const f of Object.keys({ ...LIVE, ...HELPERS })) if (!files.includes(f)) problems.push(`tools/run-tests.mjs lists test/${f}, which doesn't exist any more`);
  const picked = only.length ? tests.filter((f) => only.some((w) => f.includes(w))) : tests;
  return { run: picked.filter((f) => live || !LIVE[f]), skipped: picked.filter((f) => !live && LIVE[f]), problems };
}

async function main() {
  const args = process.argv.slice(2);
  const live = args.includes("--live");
  const only = args.filter((a) => !a.startsWith("--"));
  const { run, skipped, problems } = plan(fs.readdirSync(testDir), { live, only });
  const results = [];
  const t0 = Date.now();
  const one = async (file) => {
    const r = await runOne(file);
    results.push(r);
    console.log(`${r.ok ? "✅" : "❌"} ${file.padEnd(28)} ${String(r.ms).padStart(6)} ms`);
  };
  // JOBS at a time from the shared list, then the SERIAL ones alone.
  const queue = run.filter((f) => !SERIAL[f]);
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    while (queue.length) await one(queue.shift());
  }));
  for (const file of run.filter((f) => SERIAL[f])) await one(file);
  for (const f of skipped) console.log(`⏭️  ${f.padEnd(28)} live: ${LIVE[f]} (--live runs it)`);
  const failed = results.filter((r) => !r.ok);
  for (const r of failed) {
    const lines = r.out.split(/\r?\n/).filter((l) => l.trim() && !/^\s+at /.test(l));
    console.log(`\n──── ${r.file} failed. The end of its output:\n${lines.slice(-TAIL).join("\n")}`);
  }
  for (const p of problems) console.log(`\n⚠️ ${p}`);
  const total = Date.now() - t0;
  console.log(`\n${results.length - failed.length} of ${results.length} test files passed${skipped.length ? `, ${skipped.length} live ones skipped` : ""} (${Math.round(total / 1000)} s, ${JOBS} at a time).`);
  if (failed.length || problems.length || !results.length) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
