// Questions don't overwrite each other or get stuck (plan step 2, 2026-11-10). Offline, no WhatsApp: the sends here
// fail on purpose (no phone connected), which still shows which draft a "yes" went to. Run: node test/pending.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-pending-"));
const store = await import("../src/store.js");
const { command, fastPath, skipsQueue } = await import("../src/commands.js");
const { laptopAction } = await import("../src/laptop-control.js");
const { contextFor } = await import("../src/brain.js");

const ask = (p) => store.askPending(p);
const confirmSend = (id) => ({ question: `Send draft #${id}? (waiting for yes/no)`, type: "confirm_send", draftId: id, prompt: `📤 Send draft #${id}?` });
const which = { question: "Which Sam? Options: 1) Sam Lee, 2) Sam Roy", prompt: "🤔 Which Sam?" };

// 1. Two send questions in one answer: the first stays, the second waits its turn (it used to replace the first).
store.setPending(null);
assert.equal(ask(confirmSend(1)), true);
assert.equal(ask(confirmSend(2)), false);
assert.equal(store.getPending().draftId, 1);
assert.deepEqual(store.getPending().then.map((q) => q.draftId), [2]);
assert.equal(store.nextPending().draftId, 2);
assert.equal(store.nextPending(), null);

// 2. A yes/no question goes before a "which one?" question, whatever order they were asked in.
store.setPending(null);
ask(which);
assert.equal(ask(confirmSend(3)), true, "the yes/no is asked first");
assert.equal(store.getPending().draftId, 3);
assert.equal(store.getPending().then[0].question, which.question);

// 3. Dangerous laptop actions (src/danger.js: the rest run straight away) in the same answer still share ONE yes, and wait behind a send question asked first.
store.setPending(null);
ask(confirmSend(4));
const first = await laptopAction("open", "ms-settings:");
const second = await laptopAction("restart", null);
assert.match(first, /I'll ask about it after you answer/);
assert.match(second, /I'll ask about it after you answer/);
let p = store.getPending();
assert.equal(p.type, "confirm_send");
assert.equal(p.then.length, 1, "both laptop actions are one waiting question");
assert.equal(p.then[0].items.length, 2);
// Laptop first, then laptop again: still merged into the one being asked (the existing behaviour).
store.setPending(null);
await laptopAction("open", "ms-settings:");
const and = await laptopAction("task", "delete the old files in Desktop/demo");
assert.match(and, /One \*yes\* does all 2/);
assert.equal(store.getPending().items.length, 2);
assert.equal(store.getPending().then.length, 0);

// 4. Through the real yes/no handling: "yes" answers draft #A only, then Pip asks about draft #B.
store.setPending(null);
const a = store.addDraft({ chatId: "sam@c.us", toName: "Sam", text: "running late" });
const b = store.addDraft({ chatId: "ling@c.us", toName: "Ling", text: "see you at 6" });
ask({ ...confirmSend(a.id), prompt: `📤 Send draft #${a.id} to *Sam*?` });
ask({ ...confirmSend(b.id), prompt: `📤 Send draft #${b.id} to *Ling*?` });
let reply = await command("yes");
assert.match(reply, new RegExp(`Draft #${a.id}`), "the yes went to the first draft");
assert.match(reply, new RegExp(`Send draft #${b.id} to \\*Ling\\*\\?`), "and the second question is asked now");
assert.equal(store.getDraft(b.id).status, "pending", "the second draft was NOT sent by that yes");
assert.equal(store.getPending().draftId, b.id);
reply = await command("no");
assert.match(reply, new RegExp(`draft #${b.id} was not sent`));
assert.equal(store.getDraft(b.id).status, "pending");
assert.equal(store.getPending(), null);
// "no" to a laptop question moves on to the next one too.
store.setPending(null);
await laptopAction("open", "ms-settings:");
ask(which);
reply = await command("no");
assert.match(reply, /didn't do that[\s\S]*Which Sam/);

// 5. Questions run out: a yes/no after 10 minutes (with everything behind it), a "which one?" after 30.
const old = (min) => store.formatLocal(new Date(Date.now() - min * 60_000));
store.saveState({ ...store.loadState(), pending: { ...confirmSend(9), at: old(11), then: [which] } });
assert.equal(store.getPending(), null, "a late yes can't trigger anything");
assert.equal(await command("yes"), null, "and a plain yes then does nothing");
store.saveState({ ...store.loadState(), pending: { ...which, at: old(20) } });
assert.ok(store.getPending(), "a which-question 20 minutes old still waits");
store.saveState({ ...store.loadState(), pending: { ...which, at: old(31) } });
assert.equal(store.getPending(), null, "…but not after 30 minutes");

// 6. Quick lookups stay quick while a "which one?" waits, but never while a yes/no waits.
store.setPending(null);
ask(which);
assert.equal(skipsQueue("remind me in 10 min to stretch"), true);
assert.match(await fastPath("remind me in 10 min to stretch", "test"), /Stretch/);
assert.equal(store.getPending()?.question, which.question, "the which-question is still waiting");
store.setPending(null);
ask(confirmSend(1));
assert.equal(skipsQueue("remind me in 10 min to stretch"), false);
assert.equal(await fastPath("thanks", "test"), null);

// 7. Claude sees the questions waiting their turn too, but only in their own skill set.
store.setPending(null);
ask(confirmSend(1));
ask(which);
await laptopAction("open", "ms-settings:");
const wa = contextFor("hmm", { lanes: ["whatsapp"] });
assert.match(wa, /Send draft #1\?[\s\S]*\(asked next\) Which Sam/);
assert.doesNotMatch(wa, /Confirm on the laptop/, "a laptop question stays out of the WhatsApp skills");
assert.match(contextFor("hmm", { lanes: ["whatsapp", "laptop"] }), /\(asked next\) Confirm on the laptop/);
store.setPending(null);

console.log("pending tests passed");
