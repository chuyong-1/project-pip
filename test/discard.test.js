// "clear drafts" discards every waiting draft (mistake #2, 2026-11-13: Pip answered "I couldn't"), and a mistake can
// be marked fixed directly on its entry. Offline. Run: node test/discard.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-discard-"));
delete process.env.ANTHROPIC_API_KEY;
const store = await import("../src/store.js");
const { draftCommand } = await import("../src/answers.js");

// 1. Three drafts: two waiting, one already sent. "clear drafts" discards only the waiting ones, by name.
store.addDraft({ chatId: "1@c.us", toName: "Ling", text: "see you at 7" });
store.addDraft({ chatId: "2@c.us", toName: "Rahul", text: "got the notes?" });
store.addDraft({ chatId: "3@c.us", toName: "Sam", text: "old one" });
store.finishDraft(3, "sent");
const r = await draftCommand("clear drafts", {});
assert.match(r, /Discarded all 2 waiting drafts/);
assert.match(r, /#1 to Ling/);
assert.match(r, /Nothing was sent/);
const after = store.loadDrafts().drafts;
assert.ok(after.filter((d) => d.status === "pending").length === 0, "no waiting drafts left");
assert.equal(after.find((d) => d.id === 3).status, "sent", "the sent one is untouched");

// 2. Other wordings work; with nothing waiting they say so. The slash form keeps its old meaning (src/clear.js).
assert.match(await draftCommand("discard all", {}), /no drafts waiting/i);
assert.match(await draftCommand("delete the drafts", {}), /no drafts waiting/i);
assert.equal(await draftCommand("/clear drafts", {}), null, "'/clear drafts' still goes to the old sweep");
assert.equal(await draftCommand("discard the plan", {}), null, "unrelated words don't match");

// 3. A single discard still works, and one waiting draft reads naturally.
store.addDraft({ chatId: "1@c.us", toName: "Ling", text: "a" });
assert.match(await draftCommand("clear drafts", {}), /Discarded the waiting draft/);

// 4. mistakeStatus: an entry marked fixed directly counts as fixed; others stay open.
const { mistakeStatus } = await import("../src/learning.js");
const all = [{ id: 1, fixed: "lane triggers (c7c1f25)" }, { id: 2 }];
assert.deepEqual(mistakeStatus(1, [], all), { open: false, text: "fixed (lane triggers (c7c1f25))" });
assert.equal(mistakeStatus(2, [], all).open, true);

console.log("discard-all and fixed-marker tests passed");
