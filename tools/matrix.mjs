#!/usr/bin/env node
// The Matrix from the terminal (docs/MATRIX.md):
//   npm run matrix [-- --days 1 --scenarios 40 --seed 7 --no-fix]
// runs one practice run and records new findings as mistakes (/mistakes). Self-fixes are only started from Pip itself
// (/matrix or the nightly run), where jobs live; from here use /dev mistakes. --no-fix only writes the report.
//
// The simulation child (started by src/matrix/launch.js): node tools/matrix.mjs --sim <runDir> [--days N ...]
// It imports nothing of Pip's before src/matrix/run.js has installed the send recorder and a temp data folder.

import path from "node:path";
import { pathToFileURL } from "node:url";

export function parseArgs(argv) {
  const opts = { sim: null, days: 1, scenarios: null, seed: null, fix: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const num = () => {
      const n = Number(argv[++i]);
      if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${a} needs a whole number`);
      return n;
    };
    if (a === "--sim") opts.sim = argv[++i];
    else if (a === "--days") opts.days = num();
    else if (a === "--scenarios") opts.scenarios = num();
    else if (a === "--seed") opts.seed = num();
    else if (a === "--no-fix") opts.fix = false;
    else throw new Error(`Unknown option ${a}. Usage: npm run matrix -- [--days N] [--scenarios N] [--seed N] [--no-fix]`);
  }
  if (opts.sim === undefined) throw new Error("--sim needs a run folder");
  return opts;
}

async function sim(opts) {
  process.env.ASSISTANT_MATRIX_CHILD = "1";
  const { runMatrix } = await import("../src/matrix/run.js");
  const r = await runMatrix({ days: opts.days, scenarios: opts.scenarios ?? undefined, seed: opts.seed ?? 1, runDir: opts.sim });
  console.log(JSON.stringify({ steps: r.steps.length, ...r.counts }));
}

async function cli(opts) {
  const { runAndWait, matrixText } = await import("../src/matrix/launch.js");
  console.log("🧪 The Matrix: a simulated day in a fake WhatsApp with made-up people. Nothing real is sent or run.");
  const s = await runAndWait({ days: opts.days, scenarios: opts.scenarios, seed: opts.seed ?? undefined, record: opts.fix, autofix: false });
  console.log(matrixText(s));
  console.log(`Report: ${path.join(s.runDir, "report.md")}`);
  if (s.added) console.log("New mistakes are in /mistakes; /dev mistakes in Pip fixes them.");
  return s.error ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  let code = 0;
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.sim) await sim(opts);
    else code = await cli(opts);
  } catch (e) {
    console.error(e?.stack || e);
    code = 1;
  }
  process.exit(code); // Pip's modules keep timers open; the run is over.
}
