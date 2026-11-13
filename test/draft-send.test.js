// A yes sends exactly the text you were shown (review 2026-11-13): if the draft changed after Pip asked "Send draft
// #N?", nothing is sent and you see the new text. Offline: no WhatsApp. Run: node test/draft-send.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-draftsend-"));
const store = await import("../src/store.js");
const { sendDraftNow } = await import("../src/actions.js");
const { sendApprovedDraft } = await import("../src/whatsapp-guard.js");

// 1. The store: approving with the shown text only works while the draft still says that.
const a = store.addDraft({ chatId: "sam@c.us", toName: "Sam", text: "See you at 6" });
store.editDraft(a.id, "See you at 9");
assert.equal(store.approveDraft(a.id, "See you at 6"), null, "changed since you saw it: not approved");
assert.equal(store.getDraft(a.id).status, "pending");
const ok = store.approveDraft(a.id, "See you at 9");
assert.equal(ok.status, "approved");
assert.equal(ok.approvedText, "See you at 9");

// 2. sendDraftNow: a yes to the old text sends nothing and shows the new one.
const b = store.addDraft({ chatId: "sam@c.us", toName: "Sam", text: "Running late" });
store.editDraft(b.id, "Not coming, sorry");
const r = await sendDraftNow(b.id, { shown: "Running late" });
assert.ok(!r.ok && r.changed);
assert.match(r.text, /changed after I asked you/);
assert.match(r.text, /Not coming, sorry/);
assert.equal(store.getDraft(b.id).status, "pending", "still waiting: nothing sent");

// 3. The guard: a draft whose text moved on after approval is refused.
await assert.rejects(sendApprovedDraft({}, { ...ok, text: "something else" }), /changed after approval/);

// 4. The question Pip asks remembers the text it showed.
const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "commands.js"), "utf8");
assert.match(src, /type: "confirm_send", draftId: id, text: d\.text/);

console.log("All draft-send tests passed.");
