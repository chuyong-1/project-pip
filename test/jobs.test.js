// Job progress, checking job claims, and /resume. No AI calls.
// Run: node test/jobs.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-jobs-"));
const P = await import("../src/job-progress.js");
const store = await import("../src/store.js");

// 1. Progress bar and plain-words steps.
assert.equal(P.progressBar(0), "░░░░░░░░░░");
assert.equal(P.progressBar(0.4), "▓▓▓▓░░░░░░");
assert.equal(P.progressBar(1.5), "▓▓▓▓▓▓▓▓▓▓");
assert.equal(P.describeCommand(`powershell -Command "Set-Content -LiteralPath snake.html -Value '<html>'"`), "writing snake.html");
assert.equal(P.describeCommand("npm test"), "testing it");
assert.equal(P.describeCommand("python game.py"), "running game.py to check it");
assert.equal(P.describeCommand("Get-ChildItem C:\\Users"), "looking at the files");
assert.equal(P.firstSentence("I'll create the [folder](C:/x) first. Then the game."), "I'll create the folder first.");

// 2. The bar moves with steps (never 100% on guesses) and exactly with the job's own checklist.
const t = P.tracker(["planning", "building"]);
assert.equal(t.frac(), 0);
t.add({ step: "looking at the files" });
t.add({ step: "writing the plan" });
assert.ok(t.frac() > 0 && t.frac() < 0.5, "still in the planning half");
t.next();
assert.ok(t.frac() >= 0.5, "building starts at half way");
t.add({ todo: { done: 3, total: 4 }, step: "testing it" });
assert.ok(Math.abs(t.frac() - (0.5 + 0.5 * 0.75)) < 0.01, "checklist moves the bar exactly");
assert.match(t.line(), /^▓+░* \d+% · building: testing it · \d+ min$/);
const guess = P.tracker(["working"]);
for (let i = 0; i < 100; i++) guess.add({ step: `step ${i}` });
assert.ok(guess.frac() < 0.97 && guess.line().includes("~"), "a guessed bar says ~ and never claims done");

// 3. Checking claims against real files (paths with spaces too).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pip claims "));
const real = path.join(dir, "Tic Tac Toe", "game.html");
fs.mkdirSync(path.dirname(real), { recursive: true });
fs.writeFileSync(real, "<html></html>");
const fake = path.join(dir, "Tic Tac Toe", "missing.py");
const ok = P.checkClaims("make a game", `Done! Your game is at ${real}. Open it to play.`);
assert.ok(ok.ok && ok.there.length === 1 && /✅/.test(ok.text), ok.text);
const bad = P.checkClaims("make a game", `Built \`${fake}\` and [the page](${real.replace(/\\/g, "/")}).`);
assert.ok(!bad.ok && bad.missing[0] === fake && /Couldn't find/.test(bad.text), bad.text);
const silent = P.checkClaims("create a folder with a game", "All done, it works great!");
assert.ok(silent.ok && /couldn't double-check/i.test(silent.text), "no files named → says it couldn't check");
const touched = P.checkClaims("make a game", "All done.", [real]);
assert.match(touched.text, /changed 1 file \(game\.html\)/);
assert.equal(P.checkClaims("what's my battery", "It's at 80%.").text, "", "nothing to check for non-making jobs");

// 4. /resume: a fresh chat saves the conversation; resuming swaps it back, saving the current one first.
store.rememberExchange("plan my trip to goa", "Sure!", "terminal", "pip", null, ["tasks"]);
store.rememberExchange("add flights on friday", "Added.", "terminal", "pip", null, ["tasks"]);
store.saveSession(store.recentHistory(100));
store.trimHistory(0);
store.rememberExchange("hi pip", "Hey!", "terminal");
const list = store.listSessions();
assert.equal(list.length, 1);
assert.equal(list[0].title, "plan my trip to goa");
assert.equal(list[0].count, 2);
const back = store.resumeSession(list[0].id);
assert.equal(back.title, "plan my trip to goa");
assert.deepEqual(store.recentHistory(10).map((h) => h.you), ["plan my trip to goa", "add flights on friday"]);
assert.deepEqual(store.recentHistory(10)[0].lanes, ["tasks"], "area tags survive, so lanes stay sealed");
const after = store.listSessions();
assert.equal(after.length, 1, "the 'hi pip' chat was saved, the resumed one left the list");
assert.equal(after[0].title, "hi pip");
assert.equal(store.resumeSession("nope"), null);

// 5. Projects: the closest one to what you describe; the right model for each kind of session.
{
  const Pr = await import("../src/projects.js");
  const L = await import("../src/laptop.js");
  const proj = (name, engine, daysAgo = 1, extra = {}) => ({ name, cwd: `C:\\x\\${name}`, updated: Date.now() - daysAgo * 86_400_000, sessions: [{ engine, id: name, updated: 0, size: 1000, title: "" }], ...extra });
  const list = [proj("StudyPlanner", "claude"), proj("os", "claude"), proj("pixelscrive", "claude", 8), proj("problem", "codex", 5), proj("my personal", "claude", 0, { own: true })];
  const best = (q) => Pr.findProject(q, list).best?.name || null;
  assert.equal(best("study planer"), "StudyPlanner");
  assert.equal(best("the os one"), "os");
  assert.equal(best("pixel scribe"), "pixelscrive");
  assert.equal(best("pip"), "my personal");
  assert.equal(best("quantum toaster"), null, "nothing close → no guess");
  assert.equal(L.projectModel({ mode: "status", engine: "claude" }), "haiku", "status of a Claude project: cheapest");
  assert.equal(L.projectModel({ mode: "continue", engine: "claude" }), "sonnet");
  assert.equal(L.projectModel({ mode: "continue", engine: "claude" }, "opus"), "opus", "a model you name wins");
  assert.equal(L.projectModel({ mode: "continue", engine: "claude" }, "astra"), "sonnet", "a Codex model can't open a Claude session");
  if (L.findCodex()) assert.equal(L.projectModel({ mode: "status", engine: "codex" }), "sol");
  assert.match(Pr.newProjectFolder("Expense Tracker!", "in downloads"), /\\Downloads\\Expense-Tracker!?$|\\Downloads\\Expense-Tracker(-\d+)?$/);
  assert.match(Pr.newProjectFolder("a/b:c", ""), /\\Projects\\a-b-c|\\Projects\\a b c|\\Projects\\a-b-c(-\d+)?$/);
}

// 6. Real misses (2026-11-10): a job that says it failed is never headed "done"; VS Code opens are Pip's own job.
{
  assert.ok(P.reportsProblem("Found the folder and ran the VS Code command. It completed, but Windows reported an access error, so I couldn't confirm the folder appeared."));
  assert.ok(P.reportsProblem("The browser check timed out."));
  assert.ok(!P.reportsProblem("Built the game and tested it: all checks passed, no errors."));
  assert.ok(!P.reportsProblem("Created index.html. Double-click it to play."));
  const L = await import("../src/laptop.js");
  const home = os.homedir();
  assert.equal(L.vscodeTarget(`vscode ${home}`), home);
  assert.equal(L.vscodeTarget("youtube.com"), null, "other opens are unchanged");
  assert.throws(() => L.vscodeTarget("vscode C:\\Windows"), /inside your user folder/);
  assert.throws(() => L.vscodeTarget(`vscode ${path.join(home, "no-such-folder-pip-test")}`), /there's no/);
  const { describeLaptop } = await import("../src/laptop-control.js");
  assert.equal(describeLaptop("open", `vscode ${path.join(home, "Downloads", "pixelscrive")}`), "Open pixelscrive in VS Code");

  // VS Code gets the whole folder (owner, 2026-11-10): a sub-project opens its parent project / git repo.
  const Pr = await import("../src/projects.js");
  const root = fs.mkdtempSync(path.join(home, "Downloads", "pip-vscode-test-"));
  try {
    const sub = path.join(root, "app", "ocr");
    fs.mkdirSync(path.join(sub, "src"), { recursive: true });
    fs.writeFileSync(path.join(sub, "src", "main.py"), "print(1)\n");
    const list = [{ cwd: root }, { cwd: sub }];
    assert.equal(Pr.topFolder(sub, list), root, "parent project wins");
    assert.equal(Pr.topFolder(sub, [{ cwd: sub }]), sub, "nothing above: the folder itself");
    fs.mkdirSync(path.join(root, "app", ".git"));
    assert.equal(Pr.topFolder(sub, [{ cwd: sub }]), path.join(root, "app"), "git repo above it");
    assert.equal(Pr.topFolder(path.join(home, "Downloads"), []), path.join(home, "Downloads"), "never above Downloads");
    assert.ok(!Pr.topFolder(sub, []).toLowerCase().endsWith("\\downloads"), "never Downloads itself");

    // open(): whole folder; a file opens inside it.
    const launched = [];
    L.__setVscodeLauncher((args) => launched.push(args));
    const said = await L.open(`vscode ${path.join(sub, "src", "main.py")}`);
    assert.deepEqual(launched.at(-1), [path.join(root, "app"), path.join(sub, "src", "main.py")]);
    assert.match(said, /whole app folder in VS Code, at main\.py/);

    // Live view: folder first, then changed files inside it (not outside, not node_modules, each once).
    launched.length = 0;
    const live = L.liveVscode(sub);
    assert.deepEqual(launched[0], [path.join(root, "app")]);
    live.show("src/main.py");
    live.show(path.join(home, "elsewhere.txt"));
    live.show(path.join(root, "app", "node_modules", "x.js"));
    live.show("src/main.py");
    assert.equal(live.shown.size, 1);
    await new Promise((r) => setTimeout(r, 1200));
    assert.deepEqual(launched[1], [path.join(root, "app"), path.join(sub, "src", "main.py")]);
    process.env.PIP_VSCODE_LIVE = "0";
    assert.equal(L.liveVscode(sub), null, "can be switched off");
    delete process.env.PIP_VSCODE_LIVE;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  // Python for Codex jobs: the real python.exe, never py / python3 (real miss, 2026-11-10).
  if (L.findPython()) {
    assert.match(L.pythonNote(), /plain `python`/);
    assert.match(L.pythonNote(), /Don't use `py` or `python3`/);
  }
}

console.log("All job progress, claim-check, resume and project tests passed.");
