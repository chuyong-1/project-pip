// Pip remembers your picks (plan step 5, 2026-11-10): "which Sam?" answered once is reused, with a note and a way to
// undo it. Offline, made-up chats. Run: node test/picks.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-picks-"));
const store = await import("../src/store.js");
const index = await import("../src/messages.js");
const picks = await import("../src/picks.js");
const { actions, command, skipsQueue } = await import("../src/commands.js");

// 1. Reading your answer to numbered options.
const names = ["Sam Lee", "Sam Roy", "Samira College"];
const c = (a) => picks.choose(a, names);
assert.equal(c("2"), 1);
assert.equal(c("#1"), 0);
assert.equal(c("the second one"), 1);
assert.equal(c("2nd"), 1);
assert.equal(c("dusra"), 1);
assert.equal(c("last"), 2);
assert.equal(c("Sam Roy"), 1);
assert.equal(c("roy"), 1, "part of a name, from the start of a word");
assert.equal(c("lee"), 0);
assert.equal(c("sam"), -1, "two or more fit: not a pick");
assert.equal(c("4"), -1);
assert.equal(c("oy"), -1, "not from the start of a word");
assert.equal(c("tell mom I'm late"), -1);

// 2. Drafting to "Sam" with two Sams: Pip asks; "2" finishes the draft by code and keeps the pick.
for (const [id, name] of [["sam1@c.us", "Sam Lee"], ["sam2@c.us", "Sam Roy"], ["mom@c.us", "Mom"]]) index.rememberChat({ id, name, isGroup: false, t: 1 });
store.setPending(null);
let r = await actions.draft("Sam", "running late");
assert.match(r, /Which “Sam” do you mean\?\n1\) Sam (Lee|Roy)\n2\) Sam (Lee|Roy)/);
const second = r.match(/2\) (Sam \w+)/)[1];
assert.equal(skipsQueue("2"), true, "answered by code: no wait behind Claude");
r = await command("2");
assert.match(r, new RegExp(`Draft #\\d+ to ${second}:\\*\\n“running late”`));
assert.match(r, /from now on “sam” means/);
assert.equal(store.getPending(), null);
assert.equal(store.loadDrafts().drafts.at(-1).toName, second);
assert.equal(store.loadDrafts().drafts.at(-1).status, "pending", "still only a draft: it needs your yes");

// 3. Next time "Sam" means that Sam, and Pip says so (no question).
r = await actions.draft("sam", "on my way");
assert.match(r, new RegExp(`Draft #\\d+ to ${second}`));
assert.match(r, new RegExp(`“sam” = ${second}, as last time \\(\\*/unpick sam\\* to choose again\\)`));
assert.equal(store.getPending(), null);

// 4. /picks lists them, /unpick forgets: then Pip asks again.
assert.match(await command("/picks"), new RegExp(`“sam” → ${second}`));
assert.match(await command("/unpick sam"), /Forgot: “sam”/);
assert.match(await actions.draft("Sam", "hi"), /Which “Sam”/);
assert.match(await command("/unpick nobody"), /No pick called/);
store.setPending(null);

// 5. An answer that isn't one of the options goes on to Claude as before, and the question stays.
await actions.draft("Sam", "hi");
assert.equal(await command("what time is it"), null);
assert.ok(store.getPending()?.pick);
store.setPending(null);

// 6. A yes/no waiting first: "2" is not taken as a pick (yes/no answers keep their order).
store.askPending({ question: "Send draft #1? (waiting for yes/no)", type: "confirm_send", draftId: 1, prompt: "📤 Send #1?" });
await actions.draft("Sam", "hi");
assert.equal(store.getPending().type, "confirm_send");
assert.equal(await command("2"), null);
store.setPending(null);

// 7. Where files go: "same" saves the file you just sent where your last PDF went (inside your user folder only).
const home = fs.mkdtempSync(path.join(os.homedir(), "pip-picks-test-"));
const folder = path.join(home, "College");
try {
  const inbox = path.join(store.DATA_DIR, "inbox");
  fs.mkdirSync(inbox, { recursive: true });
  const put = (name) => {
    const p = path.join(inbox, `${Date.now()}_${name}`);
    fs.writeFileSync(p, "pdf bytes");
    store.saveState({ ...store.loadState(), attachment: { path: p, name, mimetype: "application/pdf", at: Date.now() } });
  };
  put("notes1.pdf");
  assert.match(await actions.saveFile("ATTACHED", folder), /Saved \*notes1\.pdf\*/);
  assert.equal(picks.getPick("folder", "pdf").folder, folder);
  put("notes2.pdf");
  assert.match(await command("same"), /Saved \*notes2\.pdf\*/);
  assert.ok(fs.existsSync(path.join(folder, "notes2.pdf")));
  put("photo.jpg");
  assert.equal(await command("same"), null, "no JPG went anywhere before: Claude asks as usual");
  assert.match(await command("/picks"), /PDF files →/);
  assert.match(await command("/unpick pdf"), /Forgot: PDF files/);
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}

// 8. Only your own answers are kept: picks are saved only from your typed reply (command), never from chat text.
const src = fs.readFileSync(new URL("../src/picks.js", import.meta.url), "utf8");
assert.doesNotMatch(src, /messages\.js|wa\.js/);
assert.match(fs.readFileSync(new URL("../src/backup.js", import.meta.url), "utf8"), /"picks\.json"/, "backed up nightly");

console.log("picks tests passed");
