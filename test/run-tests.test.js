// The test runner (tools/run-tests.mjs): every test file runs unless it's a live one with a reason, and a stray or
// missing file is reported. Run: node test/run-tests.test.js
import assert from "assert";
import fs from "fs";
import { plan, LIVE, HELPERS, SERIAL } from "../tools/run-tests.mjs";

const files = fs.readdirSync(new URL(".", import.meta.url));
const p = plan(files);
assert.deepEqual(p.problems, [], "test/ matches the runner's lists");
assert.ok(p.run.includes("run-tests.test.js") && p.run.includes("dev.test.js") && p.run.includes("gmail-filter.test.js"));
assert.ok(!p.run.some((f) => LIVE[f]), "live tests only run with --live");
assert.equal(p.run.length + p.skipped.length, files.filter((f) => f.endsWith(".test.js")).length, "every test file runs or is skipped with a reason");
for (const [f, why] of Object.entries({ ...LIVE, ...HELPERS, ...SERIAL })) assert.ok(why.length > 10, `${f} has a reason`);
for (const f of Object.keys(SERIAL)) assert.ok(files.includes(f), `SERIAL lists test/${f}, which exists`);

assert.ok(plan(files, { live: true }).run.includes("evals.test.js"));
assert.deepEqual(plan(files, { only: ["lanes"] }).run, ["lanes.test.js"]);
assert.match(plan([...files, "helper.js"]).problems.join(), /helper\.js isn't a test file/, "a stray file in test/ is reported");
assert.match(plan(files.filter((f) => f !== "ui.test.js")).problems.join(), /ui\.test\.js, which doesn't exist/, "a listed file that's gone is reported");

console.log("All test-runner tests passed.");
