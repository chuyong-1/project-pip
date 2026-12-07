// Ask only for dangerous things (owner's choices on 2026-11-30): what still needs a yes, what runs straight away, and
// messages that go out when your own words ask to send. Offline: no AI, no WhatsApp. Run: node test/danger.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-danger-"));
const { needsYes, wantsSendNow, DANGER_RULES } = await import("../src/danger.js");

// 1. Still asks: power, money, logins, installs, settings, making things public, deleting/moving/overwriting files.
const yes = (action, target, said) => needsYes(action, target, { said });
for (const a of ["shutdown", "restart", "sleep"]) assert.ok(yes(a, null), a);
for (const t of [
  "pay my electricity bill on the BESCOM site",
  "buy the cheapest USB-C cable on Amazon and check out",
  "log in to my college portal and download the timetable",
  "reset my password on LeetCode",
  "install VLC",
  "uninstall Candy Crush",
  "winget upgrade everything",
  "turn off the firewall",
  "change the registry key for the taskbar",
  "push the code to GitHub",
  "make the repo public",
  "delete the old files in Downloads",
  "organise my downloads by type",
  "move all my photos to D:\\Pictures",
  "rename all the files in Documents\\Notes",
  "clean up my desktop",
  "Remove-Item C:\\Users\\me\\Documents -Recurse",
]) assert.ok(yes("task", t), `asks: ${t}`);
assert.ok(yes("open", "C:\\Users\\me\\Downloads\\VLC-setup.exe"), "an installer");
assert.ok(yes("open", "C:\\Users\\me\\Downloads\\tool.msi"));
assert.ok(yes("open", "ms-settings:display"), "Windows settings");
assert.ok(yes("open", "regedit"));
assert.ok(yes("open", "https://netbanking.hdfcbank.com"), "a bank");
assert.ok(yes("task", "check my scheduler", "check my scheduler and then pay the bill"), "your own words count too");

// 2. Runs straight away: opening apps, sites and files, building, reading, browsing, projects, self-fixes.
for (const [a, t] of [
  ["open", "spotify"],
  ["open", "https://www.youtube.com/results?search_query=Dota+2"],
  ["open", "vscode C:\\Users\\me\\Downloads\\os"],
  ["open", "C:\\Users\\me\\Desktop\\Tic Tac Toe\\run.bat"],
  ["task", "Make a snake game on the Desktop and open it"],
  ["task", "Read my Claude chats on claude.ai in Chrome and tell me what I asked about OS"],
  ["task", "what are the tabs open in my Chrome"],
  ["task", "Turn my volume off"],
  ["task", "add a delete button to the todo app"],
  ["task", "npm install and run the tests in C:\\Users\\me\\Projects\\site"],
  ["project", "carry on with study planner: add a login page"],
  ["dev", "Self-fix #7: the /week list skips Sundays"],
  ["team", "Put a team of 3 bots on one job"],
]) assert.equal(yes(a, t), null, `straight away: ${a} ${t}`);

// 3. The job itself carries the same list, so a step that turns dangerous halfway stops and asks.
for (const w of [/delete, move or rename/, /install/, /settings/, /pay, buy/, /sign in/, /push code/, /Shut down/]) assert.match(DANGER_RULES, w);
{
  const { plannerPrompt, builderPrompt } = await import("../src/jobs/run.js");
  const { projectPrompt } = await import("../src/jobs/project.js");
  const job = { id: 1, title: "make a snake game", instruction: "make a snake game", cwd: "C:/x" };
  const pj = { name: "snake", cwd: "C:/x", mode: "continue", instruction: "add a score" };
  for (const [what, p] of [
    ["planner", plannerPrompt(job)],
    ["builder", builderPrompt(job, "claude-sonnet", "1. do it")],
    ["project status", projectPrompt(pj, { status: true })],
    ["project work", projectPrompt(pj, { model: "claude-sonnet" })],
  ]) assert.ok(p.includes(DANGER_RULES), `the ${what} prompt carries DANGER_RULES`);
}

// 4. Through laptopAction: safe → runs now (no question); dangerous → the yes question names why.
const store = await import("../src/store.js");
const lc = await import("../src/laptop-control.js");
const ran = [];
lc.__setAutoRun((action, target) => (ran.push({ action, target }), `ran ${action}`));
store.setPending(null);
assert.equal(await lc.laptopAction("open", "spotify"), "ran open");
assert.equal(store.getPending(), null);
assert.equal(await lc.laptopAction("task", "make a snake game"), "ran task");
const q = await lc.laptopAction("task", "delete the old screenshots on my desktop");
assert.match(q, /needs your yes: deleting, moving or overwriting your files[\s\S]*Reply \*yes\*/);
assert.equal(store.getPending().type, "confirm_laptop");
assert.equal(ran.length, 2, "the dangerous one didn't run");
store.setPending(null);
assert.equal(await lc.laptopAction("lock", null), "ran lock", "lock goes through the test hook, never the real screen");
assert.match(await lc.laptopAction("shutdown", null), /needs your yes: a shutdown/);
store.setPending(null);
lc.__setAutoRun(null);
// In tests, nothing real runs even without the stub.
assert.match(await lc.laptopAction("open", "spotify"), /\(test\) would run open: spotify/);
assert.match(await lc.laptopAction("lock", null), /\(test\) would run lock/, "a test never locks the PC");
// Every other path ends in runLaptop too (/lock, /screenshot, an answered yes): same rule there.
for (const action of ["lock", "screenshot", "shutdown", "send_file", "cancel_shutdown"]) {
  assert.match(await lc.runLaptop(action, "x"), /\(test\) would run/, `runLaptop(${action}) does nothing real in a test`);
}

// 5. Sending: your own words ask to send → it goes out now; "draft"/"show me first"/"what should I say" keep a draft.
for (const t of ["tell Sam I'll be 10 min late", "message mom happy birthday", "reply to Ling: ok see you", "wish Arjun happy birthday", "let Priya know I'm on my way", "send it", "ask him if he's free tonight", "tell Sam I'll be there at 6pm"]) assert.ok(wantsSendNow(t), t);
for (const t of ["remind me to text mom happy birthday", "tell Sam tomorrow that I can't come", "message her at 6pm", "wish Arjun on friday", "text Ling in 10 min", "draft a reply to Sam", "what should I reply to Ling?", "write a message to mom but show me first", "don't send it yet, tell Sam I'm late", "give me ideas to reply to Arjun", "what did Ling say?", "did Sam reply?", "has mom texted me", "can you tell me what Priya said about the deadline?"]) {
  assert.ok(!wantsSendNow(t), `stays a draft / isn't a send: ${t}`);
}

// 6. Wiring: a draft the owner's words asked to send goes straight to the guarded send; forwarded content never.
const brain = fs.readFileSync(new URL("../src/brain.js", import.meta.url), "utf8");
assert.match(brain, /const sendNow = !forwarded && !voice && wantsSendNow\(lastUserText\)/, "never forwarded, never a voice note");
assert.match(fs.readFileSync(new URL("../src/core.js", import.meta.url), "utf8"), /route\(gate\.run, "whatsapp", \{ item, voice: true \}\)/);
const { draftCommand } = await import("../src/answers.js");
assert.match(await draftCommand("send it", { voice: true }), /has to be \*typed\*/, "a spoken send it doesn't send");
assert.match(await draftCommand("send #3", { voice: true }), /has to be \*typed\*/);
assert.match(brain, /actions\.draft\(d\.to, d\.text, \{ send: sendNow \}\)/);
assert.match(brain, /applyPlan\(plan, actions, userText, \{ forwarded, voice: Boolean\(hints\.voice\) \}\)/);
assert.match(brain, /if \(forwarded\) plan = limitForwarded\(plan\)/, "forwarded content still loses drafts and sends");
const { actions } = await import("../src/commands.js");
const index = await import("../src/messages.js");
index.rememberChat({ id: "sam1@c.us", name: "Sam Lee", isGroup: false, t: 1 });
const sent = await actions.draft("Sam Lee", "running late", { send: true });
assert.match(sent, /Draft #\d+ failed to send/, "it tried to send right away (no phone connected in tests)");
assert.doesNotMatch(sent, /Not sent yet/);
const kept = await actions.draft("Sam Lee", "running late");
assert.match(kept, /Not sent yet\. Say \*send it\*/, "without send it stays a draft");
// Two chats fit: it still asks which one, and your pick sends it.
index.rememberChat({ id: "sam2@c.us", name: "Sam Roy", isGroup: false, t: 1 });
store.setPending(null);
assert.match(await actions.draft("Sam", "on my way", { send: true }), /Which “Sam” do you mean\?/);
assert.equal(store.getPending().pick.then.send, true, "the pick remembers to send");
store.setPending(null);

// 7. Sonnet for actions: a laptop/projects message, or a WhatsApp send, is read by Sonnet; plain chat isn't.
const b = await import("../src/brain.js");
assert.ok(b.actionMessage(["laptop"], "open spotify"));
assert.ok(b.actionMessage(["projects"], "carry on with pixelscrive"));
assert.ok(b.actionMessage(["whatsapp"], "tell Sam I'm late"));
assert.ok(!b.actionMessage(["whatsapp"], "what did Ling say?"));
assert.ok(!b.actionMessage([], "why is the sky blue?"));
assert.ok(!b.actionMessage(["tasks"], "dentist thu 3pm"));
assert.ok(!b.actionMessage(["laptop"], "haha nice"), "small talk after an action stays on Haiku");
assert.ok(!b.actionMessage(["laptop"], "ok thanks"));
assert.ok(b.actionMessage(["laptop"], "open it"), "a short follow-up that acts is an action");
assert.ok(b.actionMessage(["laptop"], "try again"));

// Through the real message path (Claude is a stand-in): an action message goes to a waiting Sonnet, with no banner;
// small talk stays on the waiting Haiku.
{
  const { status } = await import("../src/ctx.js");
  status.whatsapp = "disconnected";
  const seen = [];
  const PLAN = { situation: null, message: "On it", add: [], update: [], complete: [], reopen: [], delete: [], drafts: [], edit_drafts: [], discard_drafts: [], send_drafts: [], laptop: [], remember: [], facts: [], forget: [], need_skills: [], search: null, read_chat: null, find_file: null, mail_question: null, save_file: null, project: null };
  b.__setAsk(async (system, prompt, schema, opts = {}) => (seen.push(opts), { ...PLAN }));
  const { route } = await import("../src/commands.js");
  const r1 = await route("open spotify and play my liked songs", "test");
  assert.equal(seen.at(-1).model, "sonnet", "an action → Sonnet");
  assert.equal(seen.at(-1).warm, true, "the waiting Sonnet, not a cold start");
  assert.doesNotMatch(r1, /Thought harder|Thought it through/, "no banner for Sonnet for actions");
  await route("haha nice", "test");
  assert.equal(seen.at(-1).model, undefined, "small talk stays on Haiku");
  b.__setAsk(null);
}
// The pre-started Claude for an acting area set is Sonnet; others stay Haiku.
assert.match(fs.readFileSync(new URL("../src/brain.js", import.meta.url), "utf8"), /acting\(l\) \? \{ model: SMART_MODEL \}/);
assert.match(fs.readFileSync(new URL("../src/claude-cli.js", import.meta.url), "utf8"), /"--model", model, "--effort"/);

// 8. Claude chats go through Chrome (owner's choice: "claude.ai in Chrome"); Claude Code stays a project.
for (const t of ["read my claude chats", "what did I ask in my chats on claude about OS", "show my claude history", "claude app chat history"]) assert.ok(b.WANTS_CHROME.test(t), t);
assert.ok(!b.WANTS_CHROME.test("status of my claude code project"));

// 9. A self-fix that changes what counts as dangerous waits for your "ship N".
const { safetyFiles } = await import("../src/dev.js");
assert.deepEqual(safetyFiles(["src/danger.js"]), ["src/danger.js"]);

console.log("danger.test.js passed");
process.exit(0);
