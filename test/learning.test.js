// /why notes and flagged mistakes (src/learning.js). No AI calls.
// Run: node test/learning.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-learning-"));
delete process.env.ANTHROPIC_API_KEY;
const L = await import("../src/learning.js");
const store = await import("../src/store.js");
const brain = await import("../src/brain.js");

// 1. Feedback words.
for (const [t, note] of [["👎", ""], ["wrong", ""], ["Wrong: I wanted it in VS Code", "I wanted it in VS Code"], ["that's wrong, open it in vscode", "open it in vscode"], ["not what I asked", ""], ["galat hai", ""]]) {
  assert.deepEqual(L.parseFeedback(t)?.note, note, t);
}
for (const t of ["wrong number called me", "what's wrong with my laptop", "hi pip", "wrongly sent", "not what I asked for in the email to rahul"]) {
  assert.equal(L.parseFeedback(t), null, t);
}
assert.equal(L.parseFeedback("wrong!")?.note, "");
assert.equal(L.parseFeedback("👎 should have opened vscode"), null, "👎 with words needs the colon too: '👎: …'");
assert.equal(L.parseFeedback("👎: should have opened vscode")?.note, "should have opened vscode");

// 2. Notes of how answers were made; /why describes the last one.
assert.match(L.describeTrace(null), /haven't answered/);
L.addTrace({ via: "claude", you: "status of study planner", areas: ["projects"], addedAreas: [], did: ["project: status “study planner”"], calls: [{ via: "pre-started", ms: 2100, in: 4400, out: 180 }], answer: "🔎 Checking…", ms: 2300 });
const why = L.describeTrace(L.lastTrace());
assert.match(why, /status of study planner/);
assert.match(why, /Areas I looked at: projects/);
assert.match(why, /1 call, 2\.1 s \(pre-started, 4,400 tokens in \/ 180 out\)/);
assert.match(why, /project: status/);

// 3. Flagging a mistake keeps the note of that answer.
const e = L.addFeedback(L.lastTrace(), "it should have checked StudyPlanner");
assert.equal(e.id, 1);
assert.equal(L.listFeedback()[0].trace.you, "status of study planner");
assert.equal(L.addFeedback(L.lastTrace()).id, 2);

// 4. Plans are described in a few words, with no message text.
assert.deepEqual(brain.describePlan({ add: [{}], drafts: [{ to: "Rahul", text: "SECRET" }], laptop: [{ action: "open", target: "vscode C:\\x" }], project: { action: "open", query: "pixel" } }),
  ["added 1 task", "drafted a message to Rahul", "laptop: open (vscode C:\\x)", "project: open “pixel”"]);
assert.ok(!JSON.stringify(brain.describePlan({ drafts: [{ to: "Rahul", text: "SECRET" }] })).includes("SECRET"));
assert.deepEqual(brain.describePlan({}), ["just replied"]);

// 5. /why and 👎 through the real command handler: they don't replace the note they talk about.
const { route } = await import("../src/commands.js");
L.addTrace({ via: "claude", you: "open the session on vscode", did: ["started a laptop job (after your yes)"] });
const shown = await route("/why", "terminal");
assert.match(shown, /open the session on vscode/);
assert.equal(L.lastTrace().you, "open the session on vscode", "/why doesn't add a note of its own");
const flagged = await route("wrong: open it in VS Code yourself", "terminal");
assert.match(flagged, /Noted as mistake #3/);
assert.equal(L.listFeedback().at(-1).note, "open it in VS Code yourself");
assert.equal(L.listFeedback().at(-1).trace.you, "open the session on vscode");
// While Pip waits for an answer, "wrong one" is that answer; 👎 still counts.
store.setPending({ question: "Which project? 1) a 2) b" });
assert.equal(await (await import("../src/commands.js")).command("wrong one"), null, "goes on to answer the question");
assert.match(await route("👎", "terminal"), /mistake #4/);
store.setPending(null);

console.log("All learning tests passed.");
process.exit(0);
