// Failures the owner would want to know about leave a line in Pip's log instead of vanishing (2026-12-03: 77 places
// ignored errors; these were the ones that hid something real). Ignoring an error is still fine for clean-up and
// optional reads. Offline. Run: node test/silent-failures.test.js
import assert from "assert";
import fs from "fs";

const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
const SILENT = /\.catch\(\(\) => \{\}\)|\.on\("error", \(\) => \{\}\)/;

// Whole files where nothing may fail silently: opening things for you, /watch, VS Code's live view.
for (const f of ["launch.js", "watch.js", "vscode.js"]) assert.doesNotMatch(src(f), SILENT, `${f}: a failure is logged`);

// Single places in bigger files.
const lines = (f, re) => src(f).split(/\r?\n/).filter((l) => re.test(l));
for (const [f, re] of [
  ["wa.js", /refreshChat\(c, /],
  ["actions.js", /refreshChat\(c, 60\)/],
  ["dev.js", /removeWorktree\((?:i|id)\b/],
  ["laptop.js", /SetSuspendState/],
]) {
  const found = lines(f, re);
  assert.ok(found.length, `${f}: found the line`);
  for (const l of found) assert.doesNotMatch(l, SILENT, `${f}: ${l.trim()}`);
}

console.log("silent-failures.test.js passed");
process.exit(0);
