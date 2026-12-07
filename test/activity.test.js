// What's going on (src/activity.js), cleaning the Dev tab (src/clear.js) and your exact words reaching a self-fix.
// Offline. Run: node test/activity.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { OWN_FOLDER } from "../src/seals.js"; // the real checkout, so this also holds when tests run in a copy

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-activity-"));
const store = await import("../src/store.js");
const activity = await import("../src/activity.js");
const { parseFast } = await import("../src/fastpath.js");
const dev = await import("../src/dev.js");
const { clearDev, clearCommand, DEV_CLEAN } = await import("../src/clear.js");
const { withWords } = await import("../src/laptop-control.js");

const now = new Date(2026, 10, 12, 16, 20).getTime();
const at = (min) => store.formatLocal(new Date(now - min * 60_000));
const src = {
  now,
  running: [{ id: 11, task: "organise my downloads", state: "running", started: now - 5 * 60_000, progress: "moving files · 4 min" }],
  queued: [{ task: "make a quiz app" }],
  finished: [
    { id: 10, task: "Check where the project my personal stands", state: "done", at: at(1) },
    { id: 8, task: "rename the photos", state: "waiting for your answer", at: at(30) },
    { id: 3, task: "too old", state: "done", at: at(24 * 60) },
  ],
  dev: [
    { id: 2, request: "clean the chat on dev also", title: "Add a way to clean the chat", state: "live", updated: now - 4 * 60_000 },
    { id: 1, request: "old fix", state: "live", updated: now - 48 * 3_600_000 },
  ],
  watch: { every: 30, endsAt: now + 2 * 3_600_000 },
  daily: [{ at: "09:00", text: "check whatsapp" }],
  drafts: [{ id: 7, toName: "Sam", created: at(10) }],
  pending: { question: "Send draft #7 to Sam? (waiting for yes/no)" },
};

// 1. The rows: what needs you first, then what's working, then what ended lately; old things left out.
const rows = activity.activityRows(src);
assert.deepEqual(rows.map((r) => `${r.kind}${r.id}`), ["question", "draft7", "job8", "job11", "job", "watch", "job10", "self-fix2", "daily"]);
assert.ok(!rows.some((r) => r.id === 3 || r.id === 1), "older than 12 hours: left out");
assert.equal(rows.find((r) => r.id === 8).next, "#8 your answer · /stop 8");

// 2. The CSV file (data/activity.csv): quoted where needed, rewritten only when it changes.
const csv = activity.toCsv([{ when: now, kind: "job", id: 4, what: 'make "x", then y', state: "done", next: "" }]);
assert.equal(csv, `updated,kind,id,what,state,next\n${store.formatLocal(new Date(now))},job,4,"make ""x"", then y",done,\n`);
activity.writeActivity(rows);
assert.match(fs.readFileSync(activity.CSV_FILE, "utf8"), /^updated,kind,id,what,state,next\n.*question/s);

// 3. "update?" four minutes after self-fix #2 went live (the real miss): answered from it, by code.
for (const t of ["update?", "any updates", "what's happening", "whats going on", "where are we", "is the fix live?", "did it finish?", "Whats the status"]) assert.equal(parseFast(t)?.kind, "jobs", t);
for (const t of ["what's up", "status", "update my resume", "hey how are you"]) assert.notEqual(parseFast(t)?.kind, "jobs", t);
const reply = activity.activityReply(activity.activityRows({ ...src, running: [], queued: [], finished: [src.finished[0]], watch: null, daily: [], drafts: [], pending: null }), now);
assert.match(reply, /^📋 \*What's going on\* \(16:20\)\n\n\*Finished lately\*\n• 🛠️ Job #10 Check where the project my personal stands · \*done\* \(16:19\)\n• 🔧 Self-fix #2 Add a way to clean the chat · \*live\* \(16:16\)\n   \/dev for details$/);
assert.equal(activity.activityReply([], now), null, "nothing going on: Claude works out what was meant");
assert.equal(activity.activityReply(activity.activityRows({ ...src, running: [], queued: [], finished: [], dev: [], watch: null, drafts: [], pending: null }), now), null, "only /daily routines: not an update");

// 4. What Claude sees: titles only in their own lanes (CLAUDE.md 4b); kind, number, state and time elsewhere.
const forLaptop = activity.activityContext(rows, { lanes: ["laptop"] });
assert.match(forLaptop, /16:16 · self-fix #2 · Add a way to clean the chat · live · next: \/dev for details/);
assert.doesNotMatch(forLaptop, /question|Send draft #7/, "the waiting question has its own block");
const forMail = activity.activityContext(rows, { lanes: ["gmail"] });
assert.match(forMail, /16:16 · self-fix #2 · live/);
assert.doesNotMatch(forMail, /clean the chat|organise|downloads|Sam/, "no titles or names outside their lanes");
assert.match(activity.activityContext(rows, { lanes: ["whatsapp"] }), /draft #7 · draft to Sam · not sent/);

// 5. Cleaning the Dev tab (owner's request, 2026-11-12): finished fixes are hidden, not deleted; open ones stay.
for (const d of [
  { id: 1, request: "a", state: "live" },
  { id: 2, request: "b", state: "dropped" },
  { id: 3, request: "c", state: "ready to ship" },
  { id: 4, request: "d", state: "waiting for your answer" },
  { id: 5, request: "e", state: "tests failed" },
]) dev.saveDevItem(d);
for (const t of ["/clear dev", "/clean dev", "clean the dev tab", "clear dev tab", "tidy up the dev tab"]) assert.ok(DEV_CLEAN.test(t), t);
assert.ok(!DEV_CLEAN.test("/clean"), "plain /clean stays the chat (except on the Dev tab, src/tui.js)");
assert.match(clearCommand("clean the dev tab"), /^🧹 Dev tab cleaned: 2 finished self-fixes hidden \(#1, #2\)\. 3 still open stay\. \*\/dev all\* shows everything\.$/);
assert.equal(dev.loadDev().items.length, 5, "nothing deleted (mistakes still know which fixes made them fixed)");
assert.match(clearDev(), /already clean: nothing finished to hide \(3 still open\)/);
const shown = dev.describeDev();
assert.doesNotMatch(shown, /#1 |#2 /);
assert.match(shown, /2 finished ones hidden \(\*\/dev all\* shows them\)/);
assert.match(dev.describeDev(undefined, 30, { all: true }), /#1 live/);

// 6. A self-fix made from your plain words carries those words too (the summary had dropped "on dev").
assert.equal(withWords("Add /clear dev", "/dev add /clear dev"), "Add /clear dev", "already contains the summary: unchanged");
assert.match(withWords("Add a way to clean the chat", "hey i want to add a feature where i can clean the chat on dev also"), /^Add a way to clean the chat\n\nThe owner's exact words \(if the summary above differs from them, go by these\): "hey i want to add a feature where i can clean the chat on dev also"$/);
assert.equal(withWords("x", null), "x");

// 7. "update?" → "update on which one?" (owner's request, 2026-11-13), then the details of the one you pick.
// (Real use on 2026-11-13: self-fix #3 showed twice, as the fix and as its job #11.)
store.addTasks([{ title: "Study HPC", due: "2026-11-12 01:00" }, { title: "Study ML" }]);
const src2 = {
  now,
  running: [],
  queued: [],
  finished: [
    { id: 11, task: "Self-fix #3: run several agents at once", state: "done", at: at(30) },
    { id: 10, task: "Check where the project my personal stands", state: "done", result: "Pip is your assistant; next: the Dev tab.", at: at(20) },
  ],
  dev: [{ id: 3, request: "run several agents at once while fixing", state: "live", issue: "Fixes ran one at a time.", fix: "Up to 3 run together.", tests: "lint ✅ · tests ✅", files: ["src/laptop.js"], updated: now - 25 * 60_000 }],
  watch: null,
  daily: [],
  drafts: [],
  pending: null,
};
const { askWhichUpdate, answerUpdatePick, parseUpdateOn, updateOn, detailFor } = activity;
let ask = askWhichUpdate(src2);
assert.match(ask, /^📋 \*Update on which one\?\*\n1\) 🛠️ Job #10 · Check where the project my personal stands · done\n2\) 🔧 Self-fix #3 · run several agents at once while fixing · live\n3\) ✅ Your tasks · 2 open, 1 overdue\nReply with the number, or \*all\*\.$/);
assert.doesNotMatch(ask, /Job #11/, "a self-fix's own job isn't listed twice");
let d = answerUpdatePick("2", src2);
assert.match(d, /^🔧 \*Self-fix #3\* · live \(\d\d:\d\d\)\n“run several agents at once while fixing”\n\*What was wrong:\* Fixes ran one at a time\.\n\*How it was fixed:\* Up to 3 run together\.\n\*Checks:\* lint ✅ · tests ✅\n\*Files:\* src\/laptop\.js$/);
assert.equal(answerUpdatePick("2", src2), null, "answered once");
askWhichUpdate(src2);
assert.match(answerUpdatePick("the job", src2), /^🛠️ \*Job #10\* · done.*\n“Check where.*”\n.*Result:\* Pip is your assistant/s);
askWhichUpdate(src2);
assert.equal((answerUpdatePick("all", src2).match(/^(?:🛠️|🔧|✅) \*/gm) || []).length, 3);
askWhichUpdate(src2);
assert.equal(answerUpdatePick("9", src2), null, "no such number: not taken as an answer");
assert.equal(answerUpdatePick("tell sam i'm late", src2), null, "an ordinary message isn't an answer");
assert.equal(answerUpdatePick("1", { ...src2, now: now + 11 * 60_000 }), null, "after 10 minutes the list is gone");
// A job result is shown to you, but not kept in Claude's copy.
const { forAi } = await import("../src/private.js");
assert.match(forAi(detailFor({ kind: "job", id: 10 }, src2)), /\[the result of job #10 — shown to the user, not included here\]/);
// Only one thing going on: straight to it.
store.saveState({ ...store.loadState(), updatePick: null });
const one = { ...src2, finished: [], dev: [src2.dev[0]] };
fs.writeFileSync(path.join(process.env.ASSISTANT_DATA_DIR, "tasks.json"), JSON.stringify({ tasks: [], nextId: 1 }));
assert.match(askWhichUpdate(one), /^🔧 \*Self-fix #3\* · live/);
assert.equal(askWhichUpdate({ ...one, dev: [] }), null, "nothing at all: Claude works out what was meant");
// "update on the job / the fix / my tasks / #3" skip the question (the real "update for task" too).
assert.deepEqual(parseUpdateOn("update on the job"), { kind: "job", id: "" });
assert.deepEqual(parseUpdateOn("update for task"), { kind: "tasks", id: "" });
assert.deepEqual(parseUpdateOn("any update on the fix?"), { kind: "self-fix", id: "" });
assert.deepEqual(parseUpdateOn("update on #3"), { kind: null, id: 3 });
assert.deepEqual(parseUpdateOn("how's job 11 going"), { kind: "job", id: 11 });
assert.equal(parseUpdateOn("update on"), null);
assert.equal(parseUpdateOn("update my resume"), null);
assert.equal(parseFast("update on the job").kind, "update_on");
assert.equal(parseFast("update?").kind, "jobs");
assert.match(updateOn({ kind: "self-fix", id: "" }, src2), /^🔧 \*Self-fix #3\*/);
assert.match(updateOn({ kind: null, id: 3 }, src2), /^🔧 \*Self-fix #3\*/);
assert.match(updateOn({ kind: "job", id: "" }, src2), /^🛠️ \*Job #10\*/);
assert.match(updateOn({ kind: "tasks", id: "" }, src2), /^✅ No open tasks\.|^✅ \*Your tasks\*/);
assert.equal(updateOn({ kind: "draft", id: "" }, src2), null);

// 8. A job that needs the web gets Chrome only from your own words (CLAUDE.md 2b). Real miss, 2026-11-13: "go to
// claude and go the scheduled…" had no web word, so job #13 ran without a browser and couldn't reach claude.ai.
const { WANTS_CHROME } = await import("../src/brain.js");
for (const t of ["hey pip go to claude and go the scheduled what do you see there", "open claude.ai and check my usage", "check leetcode for todays problem", "visit x.com", "open my portfolio website called kwok.dev", "use chrome"]) assert.ok(WANTS_CHROME.test(t), `chrome: ${t}`);
for (const t of ["open the claude code project", "build a website for my portfolio", "make a tic tac toe game", "fix the bug in index.js", "rename file.txt to notes.txt"]) assert.ok(!WANTS_CHROME.test(t), `no chrome: ${t}`);
// "use chrome" right after such a job: that job again, in Chrome (only when the last job says it lacked the web).
const { needsBrowser, NEEDS_BROWSER } = await import("../src/commands.js");
store.recordJob({ id: 13, task: "Open claude.ai and read the Scheduled section", state: "finished, but it reported a problem", result: "I couldn’t reach the Scheduled section: this session has no internet." });
assert.equal(needsBrowser()?.id, 13);
assert.equal(needsBrowser(Date.now() + 31 * 60_000), null, "only right after it");
store.recordJob({ id: 14, task: "make a game", state: "done", result: "Made it." });
assert.equal(needsBrowser(), null, "the newest job didn't need a browser");
assert.ok(NEEDS_BROWSER.test("no internet") && !NEEDS_BROWSER.test("Made it."));

// 9. Screen control for a job (owner's choice, 2026-11-13: "Full control, when I ask"): only from your own words
// naming a desktop app or the screen, never for WhatsApp or payments; the seal opens computer use only then.
const { wantsScreen } = await import("../src/brain.js");
for (const t of ["open the claude desktop app and check the scheduled tab", "go to the desktop claude and make a scheduled task for 9am", "use my mouse to close the popup", "open spotify app and play my liked songs"]) assert.ok(wantsScreen(t), `screen: ${t}`);
for (const t of ["open whatsapp desktop app and send hi to ling", "open the claude app and pay for max", "use my mouse to open my banking app", "make a tic tac toe game", "open claude.ai and check usage", "take a screenshot"]) assert.ok(!wantsScreen(t), `no screen: ${t}`);
const lp = await import("../src/laptop.js");
const plain = lp.codexSealArgs(false).join(" ");
const screenArgs = lp.codexSealArgs(false, { screen: true }).join(" ");
assert.match(plain, /--disable computer_use/);
assert.match(plain, /mcp_servers\.cua_repl=\{command="cmd\.exe", enabled=false\}/);
assert.match(plain, /mcp_servers\.node_repl=\{command="cmd\.exe", enabled=false\}/, "a plain job has no JavaScript tool");
assert.doesNotMatch(screenArgs, /--disable computer_use/);
assert.match(screenArgs, /--enable computer_use/);
assert.doesNotMatch(screenArgs, /mcp_servers\.node_repl=\{command="cmd\.exe", enabled=false\}/);
assert.match(screenArgs, /permissions\.pipjob\.filesystem=/, "the file seal stays");
assert.match(screenArgs, /web_search="disabled"/, "still no web search");
assert.doesNotMatch(screenArgs, /danger-full-access|dangerously/);

// 10. Job #14 (2026-11-13): computer use asks "Allow Codex to use Claude?" before each app, and `codex exec` can't
// answer, so it always counted as no. Screen jobs run through the app-server and Pip answers by code: yes only for the
// app your words named, never the never-list, never "always"; every other approval stays refused.
const { screenApps } = await import("../src/brain.js");
assert.deepEqual(screenApps("open the claude desktop app and check the scheduled tab"), ["claude"]);
assert.deepEqual(screenApps("go to the desktop claude and make a scheduled task"), ["claude"]);
assert.deepEqual(screenApps("open spotify app and play my liked songs"), ["spotify"]);
assert.deepEqual(screenApps("use my mouse to close the popup"), []);
const appAsk = (display, app) => ({ id: 7, method: "mcpServer/elicitation/request", params: { serverName: "node_repl", mode: "form", message: `Allow Codex to use ${display}?`,
  _meta: { connector_id: "computer-use", persist: ["session", "always"], tool_params: { app }, tool_params_display: [{ name: "app", display_name: "App", value: display }] } } });
const seen = [];
const note = (app, d) => seen.push([app, d.ok]);
assert.deepEqual(lp.answerServerRequest(appAsk("Claude", "Claude_pzs8sxrjxfjjc!Claude"), ["claude"], note), { result: { action: "accept", content: {} } }, "the app you named");
assert.equal(lp.answerServerRequest(appAsk("Microsoft Teams", "MSTeams_8wekyb3d8bbwe!MSTeams"), ["claude"], note).result.action, "decline", "an app you didn't name");
assert.equal(lp.answerServerRequest(appAsk("WhatsApp", "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"), ["whatsapp"], note).result.action, "decline", "WhatsApp never");
for (const [d, a] of [["Windows Terminal", "Microsoft.WindowsTerminal_8wekyb3d8bbwe!App"], ["Settings", "windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel"], ["Codex", "OpenAI.Codex!App"], ["Bitwarden", "bitwarden"], ["computer-audio", "computer-audio"]]) {
  assert.equal(lp.answerServerRequest(appAsk(d, a), [], note).result.action, "decline", `never: ${d}`);
}
assert.equal(lp.answerServerRequest(appAsk("Notepad", "notepad"), [], note).result.action, "accept", "no app named: any app but the never-list");
assert.ok(!JSON.stringify(lp.answerServerRequest(appAsk("Claude", "Claude"), ["claude"])).includes("always"), "never remembered for later");
assert.equal(lp.answerServerRequest({ id: 8, method: "mcpServer/elicitation/request", params: { _meta: { connector_id: "gmail" } } }, ["claude"]).result.action, "decline", "other MCP questions: no");
assert.deepEqual(lp.answerServerRequest({ id: 9, method: "item/commandExecution/requestApproval", params: {} }, ["claude"]), { result: { decision: "decline" } }, "commands: no");
assert.ok(lp.answerServerRequest({ id: 10, method: "item/tool/call", params: {} }, ["claude"]).error, "anything else: refused");
assert.deepEqual(seen.slice(0, 3), [["Claude", true], ["Microsoft Teams", false], ["WhatsApp", false]]);
// The laptop-job code: src/laptop.js and the files it was split into on 2026-11-16 (engines, agents, jobs…).
const lsrc = ["laptop.js", "agents.js", "vscode.js", "launch.js", ...["engines", "jobs"].flatMap((d) => fs.readdirSync(new URL(`../src/${d}/`, import.meta.url)).map((f) => `${d}/${f}`))]
  .map((f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")).join("\n");
assert.match(lsrc, /if \(job\?\.screen && !resume\) return codexAppRun/, "screen jobs go through the app-server");
// The approval policy lives in src/seals.js now (review 2026-11-13); the app-server run uses it.
assert.deepEqual(lp.CODEX_APP_APPROVAL, { granular: { mcp_elicitations: true, rules: false, sandbox_approval: false, skill_approval: false, request_permissions: false } });
assert.match(lsrc, /approvalPolicy: CODEX_APP_APPROVAL/);
assert.match(lsrc, /const args = codexAppArgs\(readOnly, \{ chrome: job\?\.chrome, cwd \}\)/);
assert.deepEqual(lp.codexAppArgs(false, { cwd: "C:/x" }), ["app-server", ...lp.codexSealArgs(false, { screen: true, cwd: "C:/x" })]);
assert.match(fs.readFileSync(new URL("../src/answers.js", import.meta.url), "utf8"), /chrome: i\.chrome, screen: i\.screen/, "a WhatsApp yes keeps screen control");

// 11. Real misses from 2026-11-13 evening: "Yea" wasn't a yes (so VS Code never opened os), "Job update?" listed
// stopped jobs next to the one working, and job #17's run.bat was silently never run.
const { YES, NO, YES_SEND } = await import("../src/answers.js");
for (const t of ["yea", "yeah", "yes!", "yess", "ya", "ok", "okk", "k", "sure", "yeah sure", "ok go ahead", "haan", "haan kar do", "👍", "yes please"]) assert.ok(YES.test(t), `yes: ${t}`);
for (const t of ["yes but change it", "maybe", "ha", "haha", "no", "yeah no", "why", "yes open whatsapp and send"]) assert.ok(!YES.test(t), `not a yes: ${t}`);
assert.ok(YES_SEND.test("yeah send it") && YES_SEND.test("send") && !YES_SEND.test("send it to sam instead"));
assert.ok(NO.test("nahi") && NO.test("nooo") && !NO.test("no wait, open it"));

const tmp = fs.mkdtempSync(path.join(os.homedir(), "pip-runtest-"));
try {
  const oldBat = path.join(tmp, "run.bat");
  fs.writeFileSync(oldBat, "@echo off\r\n");
  const past = new Date(Date.now() - 3_600_000);
  fs.utimesSync(oldBat, past, past);
  const since = Date.now() - 60_000;
  // birthtime can't be set back: a file made in this test counts as "made during the job" unless since is later.
  const later = Date.now() + 1000;
  const newBat = path.join(tmp, "fix.bat");
  fs.writeFileSync(newBat, "@echo off\r\n");
  const say = `Done.\nOPEN: ${oldBat}\nOPEN: ${newBat}\nOPEN: ${path.join(tmp, "setup.exe")}\nOPEN: C:\\Windows\\System32\\cmd.exe`;
  assert.deepEqual(lp.runRequested("build it", say, since), { run: [], ask: [] }, "nothing runs unless your task asked");
  const r1 = lp.runRequested("run the os file and test it", say, since);
  assert.deepEqual(r1.run, [], "both files were made after the job started: neither runs by itself");
  assert.deepEqual(r1.ask.sort(), [newBat, oldBat].sort(), "they're asked about instead");
  const r2 = lp.runRequested("open it", say, later);
  assert.deepEqual(r2.run.sort(), [newBat, oldBat].sort(), "files from before the job run in their own window");
  assert.ok(!r2.run.concat(r2.ask).some((p) => /setup\.exe|System32/i.test(p)), "never installers or files outside your home folder");
  assert.deepEqual(lp.runRequested("run it", `OPEN: ${path.join(OWN_FOLDER, "start.bat")}`, later), { run: [], ask: [] }, "never Pip's own folder");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
assert.deepEqual(lp.runArgs("C:\\a b\\run.bat"), ["/c", "start", "", "cmd", "/k", "C:\\a b\\run.bat"], "a window that stays open");
assert.deepEqual(lp.runArgs("C:\\a\\x.ps1"), ["/c", "start", "", "powershell", "-NoExit", "-File", "C:\\a\\x.ps1"]);
assert.ok(!lp.runArgs("C:/a/x.ps1").includes("Bypass"), "your scripts keep PowerShell's own script policy");
assert.match(fs.readFileSync(new URL("../src/laptop-control.js", import.meta.url), "utf8"), /job\.askToRun/, "a script the job changed is asked about, not run");

const { askWhichUpdate: whichUpdate } = await import("../src/activity.js");
const usrc = { now: Date.now(), running: [{ id: 16, task: "Look inside the os folder", state: "working", started: Date.now() - 60_000, progress: "found app.py" }],
  queued: [], finished: [{ id: 15, task: "Run tic tac toe", state: "stopped", at: store.formatLocal(new Date()) }, { id: 14, task: "Open the Claude app", state: "done", at: store.formatLocal(new Date()) }],
  dev: [], watch: null, daily: [], drafts: [], pending: null, tasks: [] };
assert.match(whichUpdate(usrc, { kind: "job" }), /Job #16\* · working now/, "'job update?' goes to the job that's working");
assert.match(whichUpdate(usrc), /Update on which one\?/, "plain 'update?' still asks which");

// 12. More from 2026-11-13: a .py runs with Python itself in a window that stays open (this laptop has no app set for
// .py files, so job #19's "opened" game was only Windows asking which app to use); the OPEN: path stays in the message
// so the file check sees it; "what is the status" right after opening a project goes to Claude (that project).
assert.equal(lp.pyCommand(String.raw`C:\a b\game.py`, String.raw`C:\Py\python.exe`), String.raw`/c start "" cmd /k ""C:\Py\python.exe" "C:\a b\game.py""`);
assert.equal(lp.pyCommand(String.raw`C:\x.py`, null), null, "no Python found: left to Windows");
assert.ok(lsrc.includes(String.raw`/\.pyw?$/i.test(p) && findPython() ? runForOwner(p)`), "a job's .py opens through Python");
assert.ok(lsrc.includes(String.raw`summary.replace(/^\s*OPEN:\s*`), "OPEN: lines become the path, not nothing");
const { fastPath } = await import("../src/commands.js");
store.saveState({ ...store.loadState(), lastProject: { name: "os", cwd: String.raw`C:\Users\x\Downloads\os`, at: Date.now(), opened: true } });
const { updateOptions: uo } = await import("../src/activity.js");
if (!uo().some((o) => o.active)) assert.equal(await fastPath("what is the status", "whatsapp"), null, "the current project's status: Claude answers");

console.log("All activity tests passed.");
